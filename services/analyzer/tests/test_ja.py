from pathlib import Path

from services.analyzer.app.ja import (
    _pos,
    load_overrides,
    ruby_segments,
    to_hiragana,
    tokenize,
)


class FakeMorph:
    def __init__(
        self,
        surface: str,
        parts: tuple[str, ...],
        reading: str,
        lemma: str | None = None,
        conjugation: str = "",
    ) -> None:
        self._surface = surface
        self._parts = parts
        self._reading = reading
        self._lemma = lemma or surface
        self._conjugation = conjugation

    def surface(self) -> str:
        return self._surface

    def part_of_speech(self) -> tuple[str, ...]:
        return self._parts

    def reading_form(self) -> str:
        return self._reading

    def dictionary_form(self) -> str:
        return self._lemma

class FakeSudachi:
    def __init__(self, values: list[FakeMorph]) -> None:
        self.values = values

    def tokenize(self, _text: str, _mode: object) -> list[FakeMorph]:
        return self.values


def test_ruby_alignment_handles_okurigana_and_kana_anchors() -> None:
    assert ruby_segments("食べ", "たべ") == [["食", "た"], ["べ"]]
    assert ruby_segments("お金", "おかね") == [["お"], ["金", "かね"]]
    assert ruby_segments("今日", "きょう") == [["今日", "きょう"]]
    assert ruby_segments("かな", "かな") is None
    assert ruby_segments("食べ", "たべる") == [["食べ", "たべる"]]


def test_reading_overrides_and_ambiguous_index() -> None:
    overrides = load_overrides(
        Path(__file__).parents[1] / "data" / "ja_reading_overrides.json"
    )
    values = [
        FakeMorph("今日", ("名詞", "一般"), "コンニチ"),
        FakeMorph("一日", ("名詞", "数詞"), "イチニチ"),
    ]
    tokens, ambiguous = tokenize("今日一日", FakeSudachi(values), overrides)

    assert tokens[0].extras["reading"] == "きょう"
    assert tokens[0].extras["ruby"] == [["今日", "きょう"]]
    assert tokens[1].extras["reading"] == "いちにち"
    assert ambiguous == [1]


def test_katakana_reading_is_converted_to_hiragana() -> None:
    assert to_hiragana("カタカナ・コーヒー") == "かたかな・こーひー"


def test_japanese_upos_mapping() -> None:
    assert _pos(("名詞", "固有名詞")) == "PROPN"
    assert _pos(("名詞", "数詞")) == "NUM"
    assert _pos(("名詞", "代名詞")) == "PRON"
    assert _pos(("動詞", "非自立可能")) == "VERB"
    assert _pos(("助詞", "接続助詞")) == "SCONJ"
    assert _pos(("助詞", "終助詞")) == "PART"
    assert _pos(("助動詞",)) == "AUX"
    assert _pos(("補助記号", "句点")) == "PUNCT"
