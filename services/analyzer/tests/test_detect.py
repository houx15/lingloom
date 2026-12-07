from services.analyzer.app.detect import find_grammar, point_count
from services.analyzer.app.tokens import AnalyzedToken


def token(
    s: str,
    lemma: str | None = None,
    pos: str = "X",
    morph: dict[str, str] | None = None,
    conj: str = "",
) -> AnalyzedToken:
    return AnalyzedToken(s, lemma or s, pos, morph or {}, conj)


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
