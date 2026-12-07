import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
THEME_COUNTS = {"ja": 28, "es": 24, "fr": 24}


@pytest.mark.parametrize("lang", ["ja", "es", "fr"])
def test_catalog_covers_every_theme_and_declares_each_point(lang: str, analyzer) -> None:
    points = json.loads(
        (ROOT / "content" / lang / "grammar_points.json").read_text(encoding="utf-8")
    )

    assert {point["theme"] for point in points} == set(
        range(1, THEME_COUNTS[lang] + 1)
    )
    for point in points:
        assert point["id"].startswith(f"{lang}-{point['theme']:02}-")
        assert set(point) >= {
            "id",
            "theme",
            "name",
            "pattern",
            "prerequisites",
            "detector",
        }
        assert set(point["name"]) == {"zh", "en"}
        assert isinstance(point["prerequisites"], list)
        assert point["detector"]["any"]
        if "gate" in point:
            assert isinstance(point["gate"], bool)
        if "includes" in point:
            assert isinstance(point["includes"], list)
            assert set(point["includes"]) <= {item["id"] for item in points}
    catalog = {point["id"]: point for point in analyzer.catalog(lang)["points"]}
    for point in points:
        assert catalog[point["id"]].get("includes") == point.get("includes")


@pytest.mark.parametrize("lang", ["ja", "es", "fr"])
def test_grammar_fixture_sentences(lang: str, analyzer) -> None:
    fixtures = json.loads(
        (ROOT / "content" / lang / "grammar_tests.json").read_text(encoding="utf-8")
    )
    points = json.loads(
        (ROOT / "content" / lang / "grammar_points.json").read_text(encoding="utf-8")
    )
    point_ids = {point["id"] for point in points}
    gated_ids = {
        point["id"]
        for point in points
        if not point.get("approx") and point.get("gate", True)
    }
    point_by_id = {point["id"]: point for point in points}
    texts = {
        value["s"] if isinstance(value, dict) else value
        for cases in fixtures.values()
        for key in ("pos", "neg")
        for value in cases[key]
    }
    text_list = sorted(texts)
    analyses = {}
    for start in range(0, len(texts), 32):
        batch = text_list[start : start + 32]
        results = analyzer.analyze(lang, batch)["sentences"]
        analyses.update(zip(batch, results, strict=True))
    failures: list[str] = []

    assert set(fixtures) == point_ids
    for point_id, cases in fixtures.items():
        assert len(cases["pos"]) >= 5
        assert len(cases["neg"]) >= 5
        assert (
            sum(
                isinstance(negative, dict) and negative.get("near") is True
                for negative in cases["neg"]
            )
            >= 3
        ), f"{point_id} needs at least three marked near-miss negatives"
        for positive in cases["pos"]:
            sentence = positive["s"] if isinstance(positive, dict) else positive
            also = positive.get("also", []) if isinstance(positive, dict) else []
            assert set(also) <= point_ids
            grammar = analyses[sentence]["grammar"]
            detected = {
                item["id"] for item in grammar if item["count"] > 0 and item["id"] in gated_ids
            }
            expected = ({point_id} | set(also)) & gated_ids
            if point_id in gated_ids and detected != expected:
                failures.append(
                    f"{point_id} exact set {sorted(detected)} != {sorted(expected)}: {sentence}"
                )
            count = next(
                (item["count"] for item in grammar if item["id"] == point_id),
                0,
            )
            if count < 1:
                failures.append(f"{point_id} positive did not match: {sentence}")
        for negative in cases["neg"]:
            if point_id not in gated_ids:
                continue
            sentence = negative
            sentence = sentence["s"] if isinstance(sentence, dict) else sentence
            result = analyses[sentence]["grammar"]
            count = next(
                (item["count"] for item in result if item["id"] == point_id),
                0,
            )
            if count:
                failures.append(f"{point_id} negative matched ({count}): {sentence}")

    for point_id, cases in fixtures.items():
        for positive in cases["pos"]:
            sentence = positive["s"] if isinstance(positive, dict) else positive
            also = positive.get("also", []) if isinstance(positive, dict) else []
            allowed = ({point_id} | set(also)) & gated_ids
            detected = {
                item["id"]
                for item in analyses[sentence]["grammar"]
                if item["count"] > 0 and item["id"] in gated_ids
            }
            unexpected = detected - allowed
            if unexpected:
                failures.append(
                    f"{sentence} unexpected detector fires {sorted(unexpected)}; "
                    f"allowed {sorted(allowed)}"
                )

    assert not failures, "\n".join(failures)
