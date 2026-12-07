import json
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
LANGUAGE_FILES = {"ja": "ja.ts", "es": "es.ts", "fr": "fr.ts"}


@dataclass
class SampleToken:
    s: str
    annotations: dict[str, Any]


@dataclass
class SampleSentence:
    lang: str
    text: str
    tokens: list[SampleToken]


def _balanced(source: str, start: int, opening: str, closing: str) -> tuple[str, int]:
    depth = 0
    quote: str | None = None
    escaped = False
    for index in range(start, len(source)):
        char = source[index]
        if quote is not None:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == quote:
                quote = None
            continue
        if char in {'"', "'", "`"}:
            quote = char
        elif char == opening:
            depth += 1
        elif char == closing:
            depth -= 1
            if depth == 0:
                return source[start : index + 1], index + 1
    raise ValueError(f"Unclosed {opening} at offset {start}")


def _token_values(array_source: str) -> list[SampleToken]:
    result = []
    index = 0
    while index < len(array_source):
        start = array_source.find("{", index)
        if start < 0:
            break
        token_source, index = _balanced(array_source, start, "{", "}")
        surface_match = re.search(r'\bs\s*:\s*("(?:\\.|[^"\\])*")', token_source)
        if surface_match is None:
            continue
        surface = json.loads(surface_match.group(1))
        annotations: dict[str, Any] = {}
        for field in ("ruby", "st", "sil"):
            match = re.search(
                rf"\b{field}\s*:\s*(\[\[.*?\]\]|\[[^\]]*\])",
                token_source,
                re.DOTALL,
            )
            if match:
                annotations[field] = json.loads(match.group(1))
        if re.search(r"\bli\s*:\s*true\b", token_source):
            annotations["li"] = True
        if re.search(r"\bjoin\s*:\s*true\b", token_source):
            annotations["join"] = True
        if re.search(r"\bp\s*:\s*true\b", token_source):
            annotations["p"] = True
        result.append(SampleToken(surface, annotations))
    return result


def _source_samples(lang: str) -> list[SampleSentence]:
    source = (ROOT / "lib" / "content" / LANGUAGE_FILES[lang]).read_text(
        encoding="utf-8"
    )
    result = []
    for match in re.finditer(r"\btokens\s*:\s*\[", source):
        array_start = match.end() - 1
        array_source, _ = _balanced(source, array_start, "[", "]")
        tokens = _token_values(array_source)
        if not tokens:
            continue
        text = ""
        for index, token in enumerate(tokens):
            if lang != "ja" and index and not (
                tokens[index - 1].annotations.get("join")
                or token.annotations.get("p")
            ):
                text += " "
            text += token.s
        result.append(SampleSentence(lang, text, tokens))
    return result


def _spans(text: str, tokens: list[dict[str, Any]]) -> list[tuple[int, int] | None]:
    result: list[tuple[int, int] | None] = []
    cursor = 0
    for token in tokens:
        surface = token["s"]
        start = text.find(surface, cursor)
        if start < 0:
            result.append(None)
        else:
            end = start + len(surface)
            result.append((start, end))
            cursor = end
    return result


def _merge_kana(segments: list[list[str | None]]) -> list[list[str | None]]:
    merged: list[list[str | None]] = []
    for segment in segments:
        surface = segment[0]
        reading = segment[1] if len(segment) > 1 else None
        if merged and len(merged[-1]) == 1 and reading is None:
            merged[-1][0] += surface
        elif reading is None:
            merged.append([surface])
        else:
            merged.append([surface, reading])
    return merged


def _predicted_field(
    field: str,
    sentence_start: int,
    sentence_end: int,
    tokens: list[dict[str, Any]],
    spans: list[tuple[int, int] | None],
) -> Any:
    contained = [
        (token, span)
        for token, span in zip(tokens, spans)
        if span is not None
        and sentence_start <= span[0]
        and span[1] <= sentence_end
    ]
    if field == "ruby":
        segments: list[list[str | None]] = []
        for token, _ in contained:
            if "ruby" in token:
                segments.extend(token["ruby"])
            else:
                segments.append([token["s"], None])
        return _merge_kana(segments) if segments else None
    if field == "st":
        for token, span in contained:
            if "st" in token:
                return [span[0] - sentence_start + token["st"][0],
                        span[0] - sentence_start + token["st"][1]]
        return None
    if field == "sil":
        indexes = []
        for token, span in contained:
            indexes.extend(
                span[0] + index - sentence_start for index in token.get("sil", [])
            )
        return sorted(indexes)
    if field == "li":
        return any("li" in token for token, _ in contained)
    return None


def test_sample_annotation_agreement(analyzer) -> None:
    totals = {"ja": 0, "es": 0, "fr": 0}
    matches = {"ja": 0, "es": 0, "fr": 0}
    mismatches: list[dict[str, Any]] = []
    samples_by_lang = {lang: _source_samples(lang) for lang in LANGUAGE_FILES}
    for lang, samples in samples_by_lang.items():
        analyzed = analyzer.analyze(lang, [sample.text for sample in samples])[
            "sentences"
        ]
        for sample, result in zip(samples, analyzed):
            predicted_tokens = result["tokens"]
            predicted_spans = _spans(sample.text, predicted_tokens)
            prototype_spans = _spans(
                sample.text,
                [{"s": token.s} for token in sample.tokens],
            )
            for token, span in zip(sample.tokens, prototype_spans):
                if span is None:
                    if any(field in token.annotations for field in ("ruby", "st", "sil", "li")):
                        mismatches.append(
                            {
                                "lang": lang,
                                "text": sample.text,
                                "token": token.s,
                                "field": "alignment",
                                "expected": token.annotations,
                                "actual": None,
                            }
                        )
                    continue
                for field in ("ruby", "st", "sil", "li"):
                    if field not in token.annotations:
                        continue
                    if field in {"ruby", "st", "sil"}:
                        totals[lang] += 1
                    expected = token.annotations[field]
                    actual = _predicted_field(
                        field,
                        span[0],
                        span[1],
                        predicted_tokens,
                        predicted_spans,
                    )
                    if expected == actual:
                        if field in {"ruby", "st", "sil"}:
                            matches[lang] += 1
                    else:
                        mismatches.append(
                            {
                                "lang": lang,
                                "text": sample.text,
                                "token": token.s,
                                "field": field,
                                "expected": expected,
                                "actual": actual,
                            }
                        )

    output_path = Path(
        os.environ.get(
            "ANALYZER_MISMATCH_PATH",
            str(Path.home() / "lingloom-analyzer-annotation-mismatches.json"),
        )
    )
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(mismatches, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    rates = {
        lang: matches[lang] / totals[lang] if totals[lang] else 0
        for lang in totals
    }
    print(
        "Annotation agreement: "
        + ", ".join(f"{lang}={rates[lang]:.2%}" for lang in ("ja", "es", "fr"))
    )
    print(f"Annotation mismatch list: {output_path}")
    if mismatches:
        print(json.dumps(mismatches, ensure_ascii=False, indent=2))

    assert rates["ja"] >= 0.95, f"Japanese ruby agreement {rates['ja']:.2%}"
    assert rates["es"] >= 0.99, f"Spanish stress agreement {rates['es']:.2%}"
    assert rates["fr"] >= 0.90, f"French silent-letter agreement {rates['fr']:.2%}"
