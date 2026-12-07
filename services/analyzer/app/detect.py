import re
from typing import Any

from .tokens import AnalyzedToken


def _matches_value(actual: str, expected: Any) -> bool:
    if isinstance(expected, list):
        return any(actual.casefold() == value.casefold() for value in expected)
    return actual.casefold() == expected.casefold()


def _matches(matcher: dict[str, Any], token: AnalyzedToken) -> bool:
    if "s" in matcher and not _matches_value(token.s, matcher["s"]):
        return False
    if "lemma" in matcher and not _matches_value(token.lemma, matcher["lemma"]):
        return False
    if "pos" in matcher and not _matches_value(token.pos, matcher["pos"]):
        return False
    if "s_re" in matcher and re.fullmatch(
        matcher["s_re"],
        token.s,
        flags=re.IGNORECASE,
    ) is None:
        return False
    if "conj" in matcher and not token.conj.startswith(matcher["conj"]):
        return False
    for key, expected in matcher.get("morph", {}).items():
        if not _matches_value(token.morph.get(key, ""), expected):
            return False
    return True


def _match_pattern(
    pattern: list[dict[str, Any]],
    tokens: list[AnalyzedToken],
    start: int,
) -> list[int]:
    positions = [start]
    for matcher in pattern:
        next_positions: set[int] = set()
        for position in positions:
            if matcher.get("opt") is True:
                next_positions.add(position)
            max_gap = int(matcher.get("gap", 0))
            for gap in range(max_gap + 1):
                index = position + gap
                if index < len(tokens) and _matches(matcher, tokens[index]):
                    next_positions.add(index + 1)
        positions = sorted(next_positions)
        if not positions:
            break
    return positions


def point_count(
    detector: dict[str, Any],
    tokens: list[AnalyzedToken],
) -> int:
    alternatives = detector.get("any", [])
    exclusions = detector.get("not", [])
    count = 0
    cursor = 0
    while cursor < len(tokens):
        ends = [
            end
            for pattern in alternatives
            for end in _match_pattern(pattern, tokens, cursor)
        ]
        if ends and not any(
            _match_pattern(pattern, tokens, cursor)
            for pattern in exclusions
        ):
            count += 1
            cursor = max(ends)
        else:
            cursor += 1
    return count


def find_grammar(
    points: list[dict[str, Any]],
    tokens: list[AnalyzedToken],
) -> list[dict[str, Any]]:
    return [
        {"id": point["id"], "count": count}
        for point in points
        if (count := point_count(point["detector"], tokens)) > 0
    ]
