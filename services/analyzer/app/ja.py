import json
import re
import threading
from pathlib import Path
from typing import Any

from sudachipy import dictionary, tokenizer

from .ja_numbers import rewrite_readings
from .tokens import AnalyzedToken

_KANA = re.compile(r"[\u3040-\u309f\u30a0-\u30ffー]+")
_KANJI = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff々〆ヵヶ]")
_KATAKANA = re.compile(r"[\u30a1-\u30f6]")
_SUDACHI_LOCK = threading.Lock()


def make_tokenizer() -> Any:
    return dictionary.Dictionary().tokenizer()


def to_hiragana(value: str) -> str:
    return "".join(
        chr(ord(char) - 0x60) if _KATAKANA.fullmatch(char) else char
        for char in value
    )


def ruby_segments(surface: str, reading: str) -> list[list[str | None]] | None:
    if not _KANJI.search(surface):
        return None

    segments: list[list[str | None]] = []
    reading_offset = 0
    surface_offset = 0
    for match in _KANA.finditer(surface):
        kanji_run = surface[surface_offset : match.start()]
        anchor = to_hiragana(match.group())
        anchor_at = reading.find(anchor, reading_offset)
        if anchor_at < 0:
            return [[surface, reading]]
        if kanji_run:
            kanji_reading = reading[reading_offset:anchor_at]
            if not kanji_reading:
                return [[surface, reading]]
            segments.append([kanji_run, kanji_reading])
        segments.append([match.group()])
        reading_offset = anchor_at + len(anchor)
        surface_offset = match.end()

    trailing_kanji = surface[surface_offset:]
    if trailing_kanji:
        trailing_reading = reading[reading_offset:]
        if not trailing_reading:
            return [[surface, reading]]
        segments.append([trailing_kanji, trailing_reading])
        reading_offset = len(reading)
    if reading_offset != len(reading):
        return [[surface, reading]]
    return segments or [[surface, reading]]


def _pos(parts: tuple[str, ...]) -> str:
    head = parts[0] if parts else ""
    sub = parts[1] if len(parts) > 1 else ""
    if head == "名詞":
        if sub == "固有名詞":
            return "PROPN"
        if sub == "数詞":
            return "NUM"
        if sub == "代名詞":
            return "PRON"
        return "NOUN"
    if head == "代名詞":
        return "PRON"
    if head == "動詞":
        return "VERB"
    if head in {"形容詞", "形状詞"}:
        return "ADJ"
    if head == "副詞":
        return "ADV"
    if head == "助詞":
        if sub == "終助詞":
            return "PART"
        if sub == "接続助詞":
            return "SCONJ"
        return "ADP"
    if head == "助動詞":
        return "AUX"
    if head == "連体詞":
        return "DET"
    if head == "接続詞":
        return "CCONJ"
    if head == "感動詞":
        return "INTJ"
    if head in {"補助記号", "記号"}:
        return "PUNCT"
    return "X"


def tokenize(
    text: str,
    sudachi: Any,
    overrides: dict[str, Any],
) -> tuple[list[AnalyzedToken], list[int]]:
    result: list[AnalyzedToken] = []
    ambiguous: list[int] = []
    with _SUDACHI_LOCK:
        morphs = [
            (
                morph.surface(),
                tuple(morph.part_of_speech()),
                morph.reading_form(),
                morph.dictionary_form(),
            )
            for morph in sudachi.tokenize(text, tokenizer.Tokenizer.SplitMode.C)
        ]
    morph_overrides: list[Any] = []
    readings: list[str] = []
    for surface, _, reading_form, dictionary_form in morphs:
        override = overrides.get(surface)
        if override is None and dictionary_form != surface:
            lemma_override = overrides.get(dictionary_form)
            if isinstance(lemma_override, dict) and lemma_override.get("ambiguous"):
                override = lemma_override
        morph_overrides.append(override)
        sudachi_reading = to_hiragana(
            reading_form if reading_form and reading_form != "*" else surface
        )
        override_readings = (
            override["readings"] if isinstance(override, dict) else []
        )
        ambiguous_override = (
            isinstance(override, dict) and override.get("ambiguous")
        )
        reading = override_readings[0] if isinstance(override, dict) else override
        if reading is None:
            reading = sudachi_reading
        inflected_adjective = (
            isinstance(override, dict)
            and surface != dictionary_form
            and dictionary_form.endswith("い")
            and surface.startswith(dictionary_form[:-1])
        )
        if inflected_adjective:
            suffix = to_hiragana(surface[len(dictionary_form) - 1 :])
            if suffix:
                inflected_readings = [
                    f"{option[:-1]}{suffix}" if option.endswith("い") else option
                    for option in override_readings
                ]
                reading = (
                    sudachi_reading
                    if ambiguous_override and sudachi_reading in inflected_readings
                    else inflected_readings[0]
                )
        elif ambiguous_override and sudachi_reading in override_readings:
            reading = sudachi_reading
        readings.append(reading)

    readings = rewrite_readings(morphs, readings, morph_overrides)
    for index, (surface, parts, _, dictionary_form) in enumerate(morphs):
        pos = _pos(parts)
        override = morph_overrides[index]
        reading = readings[index]
        extras: dict[str, Any] = {}
        extras["reading"] = reading
        if pos == "PUNCT":
            extras["p"] = True
        if _KANJI.search(surface):
            ruby = ruby_segments(surface, reading)
            if ruby:
                extras["ruby"] = ruby
        if isinstance(override, dict) and override.get("ambiguous"):
            ambiguous.append(len(result))
        conjugation = parts[5] if len(parts) > 5 else ""
        tag = "-".join(part for part in parts[:4] if part and part != "*")
        conjugation_type = parts[4] if len(parts) > 4 and parts[4] != "*" else ""
        result.append(
            AnalyzedToken(
                s=surface,
                lemma=dictionary_form or surface,
                pos=pos,
                morph={"SudachiPOS": "|".join(parts)},
                conj=conjugation,
                tag=tag,
                ctype=conjugation_type,
                extras=extras,
            )
        )
    return result, ambiguous


def load_overrides(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))
