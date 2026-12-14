from pathlib import Path

import pytest

from services.analyzer.app.ja import (
    _pos,
    load_overrides,
    ruby_segments,
    to_hiragana,
    tokenize,
)
from services.analyzer.app.ja_numbers import read_number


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


def _tokenize_morphs(
    *morphs: FakeMorph,
    overrides: dict[str, object] | None = None,
):
    return tokenize("", FakeSudachi(list(morphs)), overrides or {})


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

    tokens, ambiguous = _tokenize_morphs(
        FakeMorph("何人", ("名詞", "一般"), "ナニジン"),
        overrides=overrides,
    )
    assert tokens[0].extras["reading"] == "なんにん"
    assert ambiguous == [0]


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


def test_read_number_and_counter_readings() -> None:
    assert read_number("三百") == "さんびゃく"
    assert read_number("六百") == "ろっぴゃく"
    assert read_number("八千") == "はっせん"
    assert read_number("九千九百九十九") == "きゅうせんきゅうひゃくきゅうじゅうきゅう"

    tokens, _ = _tokenize_morphs(
        FakeMorph("一", ("名詞", "数詞"), "イチ"),
        FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ポン"),
    )
    assert [token.extras["reading"] for token in tokens] == ["いっ", "ぽん"]
    assert tokens[0].extras["ruby"] == [["一", "いっ"]]
    assert tokens[1].extras["ruby"] == [["本", "ぽん"]]

    tokens, _ = _tokenize_morphs(
        FakeMorph("三本", ("名詞", "固有名詞"), "ミモト")
    )
    assert tokens[0].extras["reading"] == "さんぼん"

    tokens, _ = _tokenize_morphs(
        FakeMorph("三本", ("名詞", "固有名詞"), "ミモト"),
        FakeMorph("さん", ("接尾辞", "名詞的", "一般", "*", "*", "*"), "サン"),
    )
    assert [token.extras["reading"] for token in tokens] == ["みもと", "さん"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("鉛筆", ("名詞", "一般"), "エンピツ"),
        FakeMorph("を", ("助詞", "格助詞"), "ヲ"),
        FakeMorph("三本", ("名詞", "固有名詞"), "ミモト"),
    )
    assert tokens[2].extras["reading"] == "さんぼん"

    tokens, _ = _tokenize_morphs(
        FakeMorph("一回", ("名詞", "一般"), "イチカイ")
    )
    assert tokens[0].extras["reading"] == "いっかい"

    cases = [
        (
            [
                FakeMorph("六", ("名詞", "数詞"), "ムイ"),
                FakeMorph("分", ("名詞", "接尾辞", "助数詞"), "フン"),
            ],
            ["ろっ", "ぷん"],
        ),
        (
            [
                FakeMorph("三", ("名詞", "数詞"), "サン"),
                FakeMorph("階", ("名詞", "接尾辞", "助数詞"), "カイ"),
            ],
            ["さん", "がい"],
        ),
        (
            [FakeMorph("三百", ("名詞", "数詞"), "ミモモ")],
            ["さんびゃく"],
        ),
        (
            [
                FakeMorph("百", ("名詞", "数詞"), "ヒャク"),
                FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ホン"),
            ],
            ["ひゃっ", "ぽん"],
        ),
        (
            [
                FakeMorph("三百", ("名詞", "数詞"), "サンビャク"),
                FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ホン"),
            ],
            ["さんびゃっ", "ぽん"],
        ),
        (
            [
                FakeMorph("百", ("名詞", "数詞"), "ヒャク"),
                FakeMorph("回", ("名詞", "接尾辞", "助数詞"), "カイ"),
            ],
            ["ひゃっ", "かい"],
        ),
        (
            [FakeMorph("千本", ("名詞", "固有名詞"), "センホン")],
            ["せんぼん"],
        ),
        (
            [
                FakeMorph("百", ("名詞", "数詞"), "ヒャク"),
                FakeMorph("分", ("名詞", "接尾辞", "助数詞"), "フン"),
            ],
            ["ひゃっ", "ぷん"],
        ),
        (
            [
                FakeMorph("千三", ("名詞", "数詞"), "センザン"),
                FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ホン"),
            ],
            ["せんさん", "ぼん"],
        ),
        (
            [
                FakeMorph("百六", ("名詞", "数詞"), "ヒャクロク"),
                FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ホン"),
            ],
            ["ひゃくろっ", "ぽん"],
        ),
        (
            [FakeMorph("八千", ("名詞", "数詞"), "ハチセン")],
            ["はっせん"],
        ),
        (
            [
                FakeMorph("四", ("名詞", "数詞"), "ヨン"),
                FakeMorph("月", ("名詞", "接尾辞", "助数詞"), "ガツ"),
                FakeMorph("一", ("名詞", "数詞"), "イチ"),
                FakeMorph("日", ("名詞", "接尾辞", "助数詞"), "ニチ"),
            ],
            ["し", "がつ", "つい", "たち"],
        ),
        (
            [
                FakeMorph("四", ("名詞", "数詞"), "ヨン"),
                FakeMorph("月", ("名詞", "接尾辞", "助数詞"), "ガツ"),
                FakeMorph("間", ("名詞", "一般"), "カン"),
            ],
            ["よん", "がつ", "かん"],
        ),
        (
            [
                FakeMorph("四", ("名詞", "数詞"), "ヨン"),
                FakeMorph("月", ("名詞", "接尾辞", "助数詞"), "ガツ"),
                FakeMorph("の", ("助詞", "格助詞"), "ノ"),
                FakeMorph("一", ("名詞", "数詞"), "イチ"),
                FakeMorph("日", ("名詞", "接尾辞", "助数詞"), "ニチ"),
            ],
            ["し", "がつ", "の", "つい", "たち"],
        ),
        (
            [
                FakeMorph("二十", ("名詞", "数詞"), "ニトウ"),
                FakeMorph("日", ("名詞", "接尾辞", "助数詞"), "カ"),
            ],
            ["はつ", "か"],
        ),
        (
            [
                FakeMorph("三", ("名詞", "数詞"), "ミッ"),
                FakeMorph(
                    "日間",
                    ("名詞", "普通名詞", "助数詞可能", "*", "*", "*"),
                    "カカン",
                ),
            ],
            ["みっ", "かかん"],
        ),
        (
            [
                FakeMorph("九十", ("名詞", "数詞"), "キュウジュウ"),
                FakeMorph("歳", ("接尾辞", "名詞的", "助数詞", "*", "*", "*"), "サイ"),
            ],
            ["きゅうじゅっ", "さい"],
        ),
        (
            [
                FakeMorph("九", ("名詞", "数詞"), "キュウ"),
                FakeMorph("時", ("名詞", "接尾辞", "助数詞"), "ジ"),
            ],
            ["く", "じ"],
        ),
        (
            [
                FakeMorph("四", ("名詞", "数詞"), "ヨン"),
                FakeMorph("時半", ("接尾辞", "名詞的", "助数詞", "*", "*", "*"), "ジハン"),
            ],
            ["よ", "じはん"],
        ),
        (
            [
                FakeMorph("九", ("名詞", "数詞"), "キュウ"),
                FakeMorph("時間", ("接尾辞", "名詞的", "助数詞", "*", "*", "*"), "ジカン"),
            ],
            ["く", "じかん"],
        ),
        (
            [
                FakeMorph("七", ("名詞", "数詞"), "ナナ"),
                FakeMorph("時", ("名詞", "接尾辞", "助数詞"), "ジ"),
            ],
            ["しち", "じ"],
        ),
        (
            [
                FakeMorph("六", ("名詞", "数詞"), "ムイ"),
                FakeMorph("つ", ("名詞", "接尾辞", "助数詞"), "ツ"),
            ],
            ["むっ", "つ"],
        ),
    ]
    for morphs, expected in cases:
        tokens, _ = _tokenize_morphs(*morphs)
        assert [token.extras["reading"] for token in tokens] == expected


def test_contextual_japanese_readings() -> None:
    tokens, _ = _tokenize_morphs(
        FakeMorph("何", ("名詞", "代名詞"), "ナン")
    )
    assert tokens[0].extras["reading"] == "なん"

    tokens, _ = _tokenize_morphs(
        FakeMorph("何", ("名詞", "代名詞"), "ナン"),
        FakeMorph("を", ("助詞", "格助詞"), "ヲ"),
    )
    assert [token.extras["reading"] for token in tokens] == ["なに", "を"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("何", ("名詞", "代名詞"), "ナン"),
        FakeMorph("で", ("助詞", "格助詞"), "デ"),
    )
    assert [token.extras["reading"] for token in tokens] == ["なん", "で"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("何", ("名詞", "代名詞"), "ナン"),
        FakeMorph("本", ("名詞", "接尾辞", "助数詞"), "ホン"),
    )
    assert [token.extras["reading"] for token in tokens] == ["なん", "ぼん"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("一", ("名詞", "数詞"), "イチ"),
        FakeMorph("年", ("名詞", "普通名詞", "助数詞可能", "*", "*", "*"), "ネン"),
        FakeMorph("中", ("接尾辞", "名詞的", "副詞可能", "*", "*", "*"), "チュウ"),
    )
    assert [token.extras["reading"] for token in tokens] == ["いち", "ねん", "じゅう"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("一", ("名詞", "数詞"), "イチ"),
        FakeMorph("日", ("名詞", "普通名詞", "助数詞可能", "*", "*", "*"), "ニチ"),
        FakeMorph("中", ("接尾辞", "名詞的", "副詞可能", "*", "*", "*"), "チュウ"),
    )
    assert [token.extras["reading"] for token in tokens] == ["いち", "にち", "じゅう"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("午前", ("名詞", "一般"), "ゴゼン"),
        FakeMorph("中", ("接尾辞", "名詞的", "副詞可能", "*", "*", "*"), "チュウ"),
    )
    assert tokens[1].extras["reading"] == "ちゅう"

    tokens, _ = _tokenize_morphs(
        FakeMorph("四", ("名詞", "数詞"), "ヨン"),
        FakeMorph("分", ("接尾辞", "名詞的", "サ変可能", "*", "*", "*"), "ブン"),
        FakeMorph("の", ("助詞", "格助詞"), "ノ"),
        FakeMorph("一", ("名詞", "数詞"), "イチ"),
    )
    assert [token.extras["reading"] for token in tokens] == ["よん", "ぶん", "の", "いち"]

    tokens, _ = _tokenize_morphs(
        FakeMorph("五", ("名詞", "数詞"), "ゴ"),
        FakeMorph("分", ("接尾辞", "名詞的", "サ変可能", "*", "*", "*"), "フン"),
        FakeMorph("の", ("助詞", "格助詞"), "ノ"),
        FakeMorph("休憩", ("名詞", "一般"), "キュウケイ"),
    )
    assert [token.extras["reading"] for token in tokens] == [
        "ご",
        "ふん",
        "の",
        "きゅうけい",
    ]

    tokens, _ = _tokenize_morphs(
        FakeMorph("四", ("名詞", "数詞"), "ヨン"),
        FakeMorph("分", ("接尾辞", "名詞的", "サ変可能", "*", "*", "*"), "フン"),
        FakeMorph("の", ("助詞", "格助詞"), "ノ"),
        FakeMorph("三", ("名詞", "数詞"), "サン"),
    )
    assert [token.extras["reading"] for token in tokens] == [
        "よん",
        "ぶん",
        "の",
        "さん",
    ]

    tokens, _ = _tokenize_morphs(
        FakeMorph("お腹", ("名詞", "一般"), "オナカ"),
        FakeMorph("が", ("助詞", "格助詞"), "ガ"),
        FakeMorph("空き", ("動詞", "一般"), "アキ"),
    )
    assert tokens[2].extras["reading"] == "すき"


def test_new_reading_overrides_cover_inflected_辛い() -> None:
    overrides = load_overrides(
        Path(__file__).parents[1] / "data" / "ja_reading_overrides.json"
    )
    tokens, ambiguous = _tokenize_morphs(
        FakeMorph("日本", ("名詞", "固有名詞"), "ニッポン"),
        FakeMorph("富士山", ("名詞", "固有名詞"), "フジヤマ"),
        FakeMorph("何時", ("名詞", "一般"), "イツ"),
        FakeMorph("十分", ("形状詞", "一般"), "ジュウブン"),
        overrides=overrides,
    )
    assert [token.extras["reading"] for token in tokens] == [
        "にほん",
        "ふじさん",
        "なんじ",
        "じゅうぶん",
    ]
    assert ambiguous == [3]

    tokens, ambiguous = _tokenize_morphs(
        FakeMorph("辛い", ("形容詞", "一般"), "ツライ"),
        overrides=overrides,
    )
    assert [token.extras["reading"] for token in tokens] == ["つらい"]
    assert ambiguous == [0]

    tokens, ambiguous = _tokenize_morphs(
        FakeMorph("辛く", ("形容詞", "一般"), "ツラク", "辛い"),
        FakeMorph("辛かっ", ("形容詞", "一般"), "ツラカッ", "辛い"),
        overrides=overrides,
    )
    assert [token.extras["reading"] for token in tokens] == ["つらく", "つらかっ"]
    assert ambiguous == [0, 1]


@pytest.mark.parametrize(
    ("number", "counter", "expected"),
    [
        ("三", "泊", "さんぱく"),
        ("三", "発", "さんぱつ"),
        ("何", "泊", "なんぱく"),
        ("何", "発", "なんぱつ"),
    ],
)
def test_泊_and_発_use_p_forms_after_three_and_何(
    number: str,
    counter: str,
    expected: str,
) -> None:
    number_reading = "ナン" if number == "何" else "サン"
    number_pos = ("名詞", "代名詞") if number == "何" else ("名詞", "数詞")
    counter_reading = "ハク" if counter == "泊" else "ハツ"
    tokens, _ = _tokenize_morphs(
        FakeMorph(number, number_pos, number_reading),
        FakeMorph(
            counter,
            ("名詞", "接尾辞", "助数詞"),
            counter_reading,
        ),
    )
    assert "".join(token.extras["reading"] for token in tokens) == expected


@pytest.mark.parametrize(
    ("number", "counter", "reading", "expected"),
    [
        ("十四", "時", "ジュウヨン", "じゅうよじ"),
        ("十九", "時", "ジュウキュウ", "じゅうくじ"),
        ("十七", "時", "ジュウナナ", "じゅうしちじ"),
        ("二十四", "時", "ニジュウヨン", "にじゅうよじ"),
        ("十四", "時半", "ジュウヨン", "じゅうよじはん"),
        ("十四", "時間", "ジュウヨン", "じゅうよじかん"),
        ("十四", "人", "ジュウヨン", "じゅうよにん"),
        ("十一", "人", "ジュウイチ", "じゅういちにん"),
        ("十四", "年", "ジュウヨン", "じゅうよねん"),
        ("十四", "円", "ジュウヨン", "じゅうよえん"),
    ],
)
def test_compound_numerals_use_special_counter_final_digits(
    number: str,
    counter: str,
    reading: str,
    expected: str,
) -> None:
    tokens, _ = _tokenize_morphs(
        FakeMorph(number, ("名詞", "数詞"), reading),
        FakeMorph(counter, ("名詞", "接尾辞", "助数詞"), "ジ"),
    )
    assert "".join(token.extras["reading"] for token in tokens) == expected
