from pathlib import Path
from typing import Any

import pytest
import spacy

from services.analyzer.app.fr import (
    _can_liaison,
    _silent_letters,
    configure_tokenizer,
    load_exceptions,
    tokenize,
)

EXCEPTIONS = load_exceptions(
    Path(__file__).parents[1] / "data" / "fr_exceptions.json"
)


@pytest.mark.parametrize(
    ("word", "pos", "morph", "expected"),
    [
        ("le", "DET", {}, []),
        ("je", "PRON", {}, []),
        ("ce", "DET", {}, []),
        ("de", "ADP", {}, []),
        ("me", "PRON", {}, []),
        ("te", "PRON", {}, []),
        ("se", "PRON", {}, []),
        ("ne", "ADV", {}, []),
        ("que", "SCONJ", {}, []),
        ("table", "NOUN", {}, [4]),
        ("petit", "ADJ", {}, [4]),
        ("parlent", "VERB", {"VerbForm": "Fin", "Person": "3", "Number": "Plur"}, [4, 5, 6]),
        ("aiment", "VERB", {"VerbForm": "Fin", "Person": "3", "Number": "Plur"}, [3, 4, 5]),
        ("chat", "NOUN", {}, [3]),
        ("chats", "NOUN", {}, [3, 4]),
        ("beaucoup", "ADV", {}, [7]),
        ("trop", "ADV", {}, [3]),
        ("nez", "NOUN", {}, [2]),
        ("prix", "NOUN", {}, [3]),
        ("grand", "ADJ", {}, [4]),
        ("long", "ADJ", {}, [3]),
        ("est", "AUX", {}, [1, 2]),
        ("et", "CCONJ", {}, [1]),
        ("sept", "NUM", {}, [2]),
        ("huit", "NUM", {}, [0]),
        ("net", "ADJ", {}, []),
        ("chef", "NOUN", {}, []),
        ("sud", "NOUN", {}, []),
        ("zinc", "NOUN", {}, []),
        ("haricot", "NOUN", {}, [0, 6]),
        ("héros", "NOUN", {}, [0, 4]),
        ("heure", "NOUN", {}, [0, 4]),
        ("femme", "NOUN", {}, [4]),
        ("ami", "NOUN", {}, []),
        ("parler", "VERB", {"VerbForm": "Inf"}, [5]),
        ("quartier", "NOUN", {}, [7]),
        ("fleur", "NOUN", {}, []),
        ("avril", "NOUN", {}, []),
        ("porte", "NOUN", {}, [4]),
        ("elle", "PRON", {}, [3]),
        ("des", "DET", {}, [2]),
        ("écoles", "NOUN", {}, [4, 5]),
        ("croissants", "NOUN", {}, [8, 9]),
        ("suis", "AUX", {}, [3]),
        ("adorer", "VERB", {"VerbForm": "Inf"}, [5]),
        ("souris", "NOUN", {}, [5]),
        ("croissant", "NOUN", {}, [8]),
        ("homme", "NOUN", {}, [0, 4]),
        ("ils", "PRON", {}, [2]),
        ("mer", "NOUN", {}, []),
        ("fer", "NOUN", {}, []),
        ("cher", "ADJ", {}, []),
        ("hiver", "NOUN", {}, [0]),
        ("fier", "ADJ", {}, []),
        ("amer", "ADJ", {}, []),
        ("hier", "ADV", {}, [0]),
        ("ver", "NOUN", {}, []),
        ("enfer", "NOUN", {}, []),
        ("super", "ADJ", {}, []),
        ("blanc", "ADJ", {}, [4]),
        ("blancs", "ADJ", {}, [4, 5]),
        ("gentil", "ADJ", {}, [5]),
        ("gentils", "ADJ", {}, [5, 6]),
        ("franc", "ADJ", {}, [4]),
        ("tabac", "NOUN", {}, [4]),
        ("estomac", "NOUN", {}, [6]),
        ("porc", "NOUN", {}, [3]),
        ("banc", "NOUN", {}, [3]),
    ],
)
def test_french_silent_letter_rules(
    word: str,
    pos: str,
    morph: dict[str, str],
    expected: list[int],
) -> None:
    assert _silent_letters(word, pos, morph, EXCEPTIONS) == expected


class FakeMorph:
    def __init__(self, values: dict[str, str] | None = None) -> None:
        self.values = values or {}

    def to_dict(self) -> dict[str, str]:
        return self.values


class FakeToken:
    def __init__(
        self,
        text: str,
        pos: str,
        morph: dict[str, str] | None = None,
        is_punct: bool = False,
        dep: str = "",
        children: list[Any] | None = None,
        head: Any | None = None,
    ) -> None:
        self.text = text
        self.lower_ = text.lower()
        self.lemma_ = text
        self.pos_ = pos
        self.tag_ = ""
        self.dep_ = dep
        self.morph = FakeMorph(morph)
        self.is_punct = is_punct
        self.children = children or []
        self.head = head or self


class FakeNlp:
    def __init__(self, tokens: list[FakeToken]) -> None:
        self.tokens = tokens

    def __call__(self, _text: str) -> list[FakeToken]:
        return self.tokens


@pytest.mark.parametrize(
    ("tokens", "expected_li"),
    [
        ([FakeToken("les", "DET"), FakeToken("amis", "NOUN")], [0]),
        ([FakeToken("un", "DET"), FakeToken("homme", "NOUN")], [0]),
        ([FakeToken("les", "DET"), FakeToken("héros", "NOUN")], []),
        ([FakeToken("les", "DET"), FakeToken("haricots", "NOUN")], []),
        ([FakeToken("les", "DET"), FakeToken("hommes", "NOUN")], [0]),
        ([FakeToken("l'", "DET"), FakeToken("eau", "NOUN")], []),
        ([FakeToken("nous", "PRON"), FakeToken("avons", "AUX")], [0]),
        ([FakeToken("ils", "PRON"), FakeToken("sont", "AUX")], []),
        (
            [
                FakeToken("Les", "DET"),
                FakeToken("amis", "NOUN"),
                FakeToken("arrivent", "VERB"),
            ],
            [0],
        ),
        (
            [
                FakeToken("Je", "PRON"),
                FakeToken("les", "PRON"),
                FakeToken("ai", "AUX"),
                FakeToken("vus", "VERB"),
            ],
            [1],
        ),
        ([FakeToken("Ils", "PRON"), FakeToken("ont", "AUX")], [0]),
        ([FakeToken("petit", "ADJ"), FakeToken("enfant", "NOUN")], [0]),
        ([FakeToken("dans", "ADP"), FakeToken("un", "DET")], [0]),
        ([FakeToken("très", "ADV"), FakeToken("aimable", "ADJ")], [0]),
        ([FakeToken("bien", "ADV"), FakeToken("aimable", "ADJ")], []),
        (
            [
                FakeToken("les", "DET"),
                FakeToken(",", "PUNCT", is_punct=True),
                FakeToken("amis", "NOUN"),
            ],
            [],
        ),
        ([FakeToken("est", "AUX"), FakeToken("arrivé", "VERB")], []),
        ([FakeToken("tu", "PRON"), FakeToken("as", "AUX")], []),
        ([FakeToken("une", "DET"), FakeToken("amie", "NOUN")], []),
        ([FakeToken("cinq", "NUM"), FakeToken("heures", "NOUN")], []),
        ([FakeToken("Deux", "NUM"), FakeToken("enfants", "NOUN")], [0]),
        ([FakeToken("bonne", "ADJ"), FakeToken("idée", "NOUN")], []),
        ([FakeToken("meilleur", "ADJ"), FakeToken("ami", "NOUN")], []),
        ([FakeToken("aux", "ADV"), FakeToken("enfants", "NOUN")], [0]),
        ([FakeToken("nous", "PRON"), FakeToken("en", "PRON")], [0]),
        ([FakeToken("quand", "ADV"), FakeToken("il", "PRON")], [0]),
        (
            [
                FakeToken("tout", "ADV"),
                FakeToken("à", "ADP"),
                FakeToken("fait", "NOUN"),
            ],
            [0],
        ),
        ([FakeToken("sous", "ADP"), FakeToken("un", "DET")], [0]),
    ],
)
def test_mandatory_liaison_is_limited_to_required_contexts(
    tokens: list[FakeToken],
    expected_li: list[int],
) -> None:
    result = tokenize(" ".join(token.text for token in tokens), FakeNlp(tokens), EXCEPTIONS)
    assert [i for i, token in enumerate(result) if token.extras.get("li")] == expected_li


@pytest.mark.parametrize(
    "word",
    ["mer", "fer", "cher", "hiver", "fier", "amer", "hier", "ver", "enfer", "super"],
)
def test_pronounced_final_r_words_do_not_liaise(word: str) -> None:
    assert not _can_liaison(word, EXCEPTIONS)


def test_er_liaison_is_allowed_for_unlisted_words() -> None:
    assert _can_liaison("premier", EXCEPTIONS)


def test_elision_tokens_attach_to_the_following_word() -> None:
    nlp: Any = spacy.blank("fr")
    configure_tokenizer(nlp)
    result = tokenize("j'aime l'eau", nlp, EXCEPTIONS)

    assert [token.s for token in result] == ["j'", "aime", "l'", "eau"]
    assert result[0].extras["join"] is True
    assert result[2].extras["join"] is True


def test_typographic_apostrophe_elision_attaches_to_the_following_word() -> None:
    nlp: Any = spacy.blank("fr")
    configure_tokenizer(nlp)
    result = tokenize("n’aime pas", nlp, EXCEPTIONS)

    assert [token.s for token in result] == ["n’", "aime", "pas"]
    assert result[0].extras["join"] is True


def test_plural_subject_makes_ent_silent_even_with_incomplete_morphology() -> None:
    subject = FakeToken("étudiants", "NOUN", {"Number": "Plur"}, dep="nsubj")
    verb = FakeToken("lisent", "ADV", dep="ROOT", children=[subject])
    subject.head = verb
    result = tokenize("Les étudiants lisent", FakeNlp([subject, verb]), EXCEPTIONS)
    assert result[1].extras["sil"] == [3, 4, 5]

    plural_noun = FakeToken("filles", "NOUN", {"Number": "Plur"})
    misparsed_verb = FakeToken("chantent", "ADJ", dep="amod", head=plural_noun)
    result = tokenize(
        "Les filles chantent",
        FakeNlp([plural_noun, misparsed_verb]),
        EXCEPTIONS,
    )
    assert result[1].extras["sil"] == [5, 6, 7]


def test_singular_subject_vetoes_spacy_plural_ent_morphology() -> None:
    nlp: Any = spacy.load("fr_core_news_sm")
    cases = [
        ("Il ment souvent.", "ment", [3]),
        ("Elle sent bon.", "sent", [3]),
        ("Il vient souvent.", "vient", [4]),
        ("Ils mentent.", "mentent", [4, 5, 6]),
    ]
    for text, surface, expected in cases:
        result = tokenize(text, nlp, EXCEPTIONS)
        verb = next(token for token in result if token.s.lower() == surface)
        assert verb.extras["sil"] == expected


def test_son_liaison_distinguishes_noun_and_determiner_uses() -> None:
    nlp: Any = spacy.load("fr_core_news_sm")

    noun_use = tokenize("Ce son est fort.", nlp, EXCEPTIONS)
    noun = next(token for token in noun_use if token.s.lower() == "son")
    assert "li" not in noun.extras

    determiner_use = tokenize("Son ami arrive.", nlp, EXCEPTIONS)
    determiner = next(token for token in determiner_use if token.s.lower() == "son")
    assert determiner.extras["li"] is True

    proper_noun_misparse = tokenize("Ton idée est géniale.", nlp, EXCEPTIONS)
    ton = next(token for token in proper_noun_misparse if token.s.lower() == "ton")
    assert ton.extras["li"] is True
