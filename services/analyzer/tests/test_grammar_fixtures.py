import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
THEME_COUNTS = {"ja": 28, "es": 24, "fr": 24}


@pytest.mark.parametrize("lang", ["ja", "es", "fr"])
def test_catalog_covers_every_theme_and_declares_each_point(lang: str) -> None:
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


@pytest.mark.parametrize("lang", ["ja", "es", "fr"])
def test_grammar_fixture_sentences(lang: str, analyzer) -> None:
    fixtures = json.loads(
        (ROOT / "content" / lang / "grammar_tests.json").read_text(encoding="utf-8")
    )
    points = json.loads(
        (ROOT / "content" / lang / "grammar_points.json").read_text(encoding="utf-8")
    )
    point_ids = {point["id"] for point in points}
    failures: list[str] = []

    assert set(fixtures) == point_ids
    for point_id, cases in fixtures.items():
        assert len(cases["pos"]) >= 5
        assert len(cases["neg"]) >= 5
        for sentence in cases["pos"]:
            result = analyzer.analyze(lang, [sentence])["sentences"][0]["grammar"]
            count = next(
                (item["count"] for item in result if item["id"] == point_id),
                0,
            )
            if count < 1:
                failures.append(f"{point_id} positive did not match: {sentence}")
        for sentence in cases["neg"]:
            result = analyzer.analyze(lang, [sentence])["sentences"][0]["grammar"]
            count = next(
                (item["count"] for item in result if item["id"] == point_id),
                0,
            )
            if count:
                failures.append(f"{point_id} negative matched ({count}): {sentence}")

    assert not failures, "\n".join(failures)
