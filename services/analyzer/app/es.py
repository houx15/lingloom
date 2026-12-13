import re
from typing import Any

from .tokens import AnalyzedToken

_VOWELS = set("aeiouüáéíóú")
_STRONG = set("aeoáéó")
_ACCENTED_WEAK = set("íú")
_ONSET_CLUSTERS = {
    "pl", "pr", "bl", "br", "cl", "cr", "dr", "tr", "fl", "fr", "gl", "gr",
    "ch", "ll", "rr",
    "qu", "gu",
}
_NON_WORD = re.compile(r"^[^\wáéíóúüñ]+$", re.IGNORECASE)


def _is_vowel(char: str) -> bool:
    return char.lower() in _VOWELS


def _nuclei(word: str) -> list[tuple[int, int]]:
    vowels = [
        i
        for i, char in enumerate(word)
        if _is_vowel(char)
        and not (
            char.lower() == "u"
            and i > 0
            and (
                word[i - 1].lower() == "q"
                or (
                    word[i - 1].lower() == "g"
                    and i + 1 < len(word)
                    and word[i + 1].lower() in {"e", "é", "i", "í"}
                )
            )
        )
    ]
    nuclei: list[tuple[int, int]] = []
    i = 0
    while i < len(vowels):
        start = end = vowels[i]
        strong_count = int(word[start].lower() in _STRONG)
        j = i + 1
        while j < len(vowels) and vowels[j] == end + 1:
            char = word[vowels[j]].lower()
            if (
                char in _ACCENTED_WEAK
                or word[end].lower() in _ACCENTED_WEAK
                or (char in _STRONG and strong_count)
            ):
                break
            end = vowels[j]
            strong_count += int(char in _STRONG)
            j += 1
        nuclei.append((start, end + 1))
        i = j
    return nuclei


def _syllables(word: str) -> list[tuple[int, int]]:
    nuclei = _nuclei(word)
    if not nuclei:
        return [(0, len(word))]
    starts = [0]
    for (_, left_end), (right_start, _) in zip(nuclei, nuclei[1:]):
        cluster = word[left_end:right_start].lower()
        if len(cluster) >= 2 and cluster[-2:] in _ONSET_CLUSTERS:
            onset = 2
        else:
            onset = 1 if cluster else 0
        starts.append(right_start - onset)
    starts.append(len(word))
    return [(starts[i], starts[i + 1]) for i in range(len(starts) - 1)]


def stress_span(word: str) -> tuple[int, int] | None:
    if not word or _NON_WORD.fullmatch(word) or any(char.isdigit() for char in word):
        return None
    syllables = _syllables(word)
    if not syllables:
        return None
    accented = next(
        (i for i, char in enumerate(word) if char.lower() in "áéíóú"),
        None,
    )
    if accented is not None:
        stress = next(
            i for i, (start, end) in enumerate(syllables) if start <= accented < end
        )
    elif word[-1].lower() in "aeiouü" or (
        word[-1].lower() in "ns"
        and len(word) > 1
        and _is_vowel(word[-2])
    ):
        stress = max(0, len(syllables) - 2)
    else:
        stress = len(syllables) - 1
    return syllables[stress]


def tokenize(text: str, nlp: Any) -> list[AnalyzedToken]:
    result: list[AnalyzedToken] = []
    for token in nlp(text):
        surface = token.text
        pos = token.pos_ or "X"
        extras: dict[str, Any] = {}
        if token.is_punct:
            if surface not in {"¡", "¿"}:
                extras["p"] = True
            else:
                extras["join"] = True
        if pos != "PUNCT" and not token.like_num:
            stress = stress_span(surface)
            if stress is not None:
                extras["st"] = list(stress)
        result.append(
            AnalyzedToken(
                s=surface,
                lemma=token.lemma_ or surface,
                pos=pos,
                morph=token.morph.to_dict(),
                tag=token.tag_,
                dep=token.dep_,
                extras=extras,
            )
        )
    return result
