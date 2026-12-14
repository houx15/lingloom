import json
from pathlib import Path

from services.analyzer.app.detect import find_grammar, point_count
from services.analyzer.app.tokens import AnalyzedToken


def token(
    s: str,
    lemma: str | None = None,
    pos: str = "X",
    morph: dict[str, str] | None = None,
    conj: str = "",
    tag: str = "",
    ctype: str = "",
    dep: str = "",
) -> AnalyzedToken:
    return AnalyzedToken(
        s=s,
        lemma=lemma or s,
        pos=pos,
        morph=morph or {},
        conj=conj,
        tag=tag,
        ctype=ctype,
        dep=dep,
    )


def test_matcher_supports_internal_morphology_and_conjugation() -> None:
    tokens = [
        token("hablo", "hablar", "VERB", {"Tense": "Pres", "Person": "1"}, "連用形"),
        token("ahora", pos="ADV"),
    ]
    detector = {
        "any": [
            [
                {
                    "lemma": ["hablar", "comer"],
                    "pos": "VERB",
                    "morph": {"Tense": "Pres"},
                    "conj": "連用",
                }
            ]
        ]
    }

    assert point_count(detector, tokens) == 1
    assert "morph" not in tokens[0].public()
    assert "conj" not in tokens[0].public()
    assert "tag" not in tokens[0].public()
    assert "ctype" not in tokens[0].public()


def test_french_er_present_fallback_and_past_exclusions() -> None:
    root = Path(__file__).resolve().parents[3]
    points = json.loads(
        (root / "content" / "fr" / "grammar_points.json").read_text(encoding="utf-8")
    )
    detector = next(
        point["detector"] for point in points if point["id"] == "fr-04-er-present"
    )

    assert point_count(
        detector,
        [token("parle", "parler", "VERB", {"VerbForm": "Fin"})],
    ) == 1
    assert point_count(detector, [token("parle", "parler", "VERB")]) == 1
    assert point_count(
        detector,
        [token("parlée", "parler", "VERB", {"VerbForm": "Part"})],
    ) == 0
    assert point_count(
        detector,
        [
            token(
                "mangeaient",
                "manger",
                "VERB",
                {"Mood": "Ind", "Tense": "Pres", "VerbForm": "Fin"},
            )
        ],
    ) == 0
    for surface in ("visitais", "visita"):
        assert point_count(
            detector,
            [
                token(
                    surface,
                    "visiter",
                    "VERB",
                    {"Mood": "Ind", "Tense": "Pres", "VerbForm": "Fin"},
                )
            ],
        ) == 0
    assert point_count(
        detector,
        [
            token("payaient", "payer", "VERB"),
        ],
    ) == 0
    assert point_count(
        detector,
        [
            token(
                "paient",
                "payer",
                "VERB",
                {"Mood": "Ind", "Tense": "Pres", "VerbForm": "Fin"},
            )
        ],
    ) == 1
    assert point_count(
        detector,
        [
            token(
                "parlèrent",
                "parler",
                "VERB",
                {"Mood": "Ind", "VerbForm": "Fin"},
            )
        ],
    ) == 0


def test_matcher_supports_prefix_tags_conjugation_type_and_lemma_regex() -> None:
    tokens = [
        token(
            "食べ",
            "食べる",
            "VERB",
            conj="連用形-一般",
            tag="動詞-一般",
            ctype="一段-一般",
        )
    ]
    detector = {
        "any": [
            [
                {
                    "tag": "動詞",
                    "ctype": "一段",
                    "conj": "連用形",
                    "lemma_re": "食.*る",
                }
            ]
        ]
    }

    assert point_count(detector, tokens) == 1
    assert point_count({"any": [[{"tag": "形容詞"}]]}, tokens) == 0


def test_matcher_supports_dependency_prefixes() -> None:
    tokens = [token("sont", "être", "AUX", dep="aux:pass")]

    assert point_count({"any": [[{"dep": "aux"}]]}, tokens) == 1
    assert point_count({"any": [[{"dep": "cop"}]]}, tokens) == 0


def test_patterns_support_gaps_optional_matchers_and_exclusions() -> None:
    tokens = [
        token("I", pos="PRON"),
        token("really", pos="ADV"),
        token("like", "like", "VERB"),
        token("coffee", pos="NOUN"),
        token("tea", pos="NOUN"),
    ]
    detector = {
        "any": [
            [
                {"s": "I"},
                {"s": "really", "opt": True},
                {"lemma": "like", "gap": 1},
            ]
        ],
        "not": [[{"s": "I"}, {"s": "really"}]],
    }

    assert point_count({**detector, "not": []}, tokens) == 1
    assert point_count(detector, tokens) == 0
    detector["not"] = [[{"s": "like"}, {"s": "coffee"}]]
    assert point_count(detector, tokens) == 1
    assert point_count(
        {"any": [[{"s": "I"}, {"lemma": "like", "gap": 2}]]},
        tokens,
    ) == 1


def test_counts_non_overlapping_matches_for_each_point() -> None:
    points = [
        {
            "id": "es-01-ser",
            "detector": {"any": [[{"lemma": "ser"}]]},
        }
    ]
    tokens = [
        token("soy", "ser", "AUX"),
        token("amiga", pos="NOUN"),
        token("es", "ser", "AUX"),
    ]

    assert find_grammar(points, tokens) == [{"id": "es-01-ser", "count": 2}]
