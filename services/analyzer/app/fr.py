import json
import re
from pathlib import Path
from typing import Any

from spacy.symbols import ORTH

from .tokens import AnalyzedToken

_ELISIONS = {"l'", "j'", "d'", "qu'", "n'", "s'", "m'", "t'", "c'"}
_MONOSYLLABIC_E = {"le", "je", "ce", "de", "me", "te", "se", "ne", "que"}
_LIAISON_CLITICS = {"nous", "vous", "ils", "elles", "on", "les", "des", "en"}
_LIAISON_DETERMINERS = {
    "les",
    "des",
    "ces",
    "mes",
    "tes",
    "ses",
    "nos",
    "vos",
    "leurs",
    "aux",
    "un",
    "mon",
    "ton",
    "son",
    "aucun",
    "quels",
    "quelles",
}
_LIAISON_PREPOSITIONS = {"en", "dans", "chez", "sans", "sous", "très", "plus"}
_VOWEL_STARTS = set("aeiouyàâäéèêëîïôöùûüÿœ")
_VOWEL_GROUPS = re.compile(r"[aeiouyàâäéèêëîïôöùûüÿœ]+")


def _silent_letters(
    surface: str,
    pos: str,
    morph: dict[str, str],
    exceptions: dict[str, Any],
    plural_subject: bool = False,
    singular_subject: bool = False,
) -> list[int]:
    word = surface.lower()
    if not word or not word.isalpha():
        return []
    silent: set[int] = set()
    if word in exceptions.get("pronounced_final", []):
        return [0] if word.startswith("h") else []
    if word in exceptions.get("silent_letters", {}):
        silent.update(exceptions["silent_letters"][word])
        if word[0] == "h":
            silent.add(0)
        return sorted(silent)

    if word[0] == "h":
        silent.add(0)
    if word.endswith("ent") and not singular_subject and (
        plural_subject
        or (
            morph.get("VerbForm") == "Fin"
            and morph.get("Person") == "3"
            and morph.get("Number") == "Plur"
        )
    ):
        silent.update(range(len(word) - 3, len(word)))
    elif word.endswith("es") and len(word) > 3:
        silent.update((len(word) - 1, len(word) - 2))
    elif word.endswith("e") and len(word) > 1 and word not in _MONOSYLLABIC_E:
        silent.add(len(word) - 1)

    if word.endswith(("er", "ier")) and (
        pos in {"VERB", "NOUN", "PROPN", "ADJ"}
        and (pos != "VERB" or morph.get("VerbForm") == "Inf")
    ):
        silent.add(len(word) - 1)
    else:
        final = word[-1]
        if final in "sxztdpg":
            index = len(word) - 1
            while index >= 0 and word[index] in "sxztdpg":
                silent.add(index)
                index -= 1
    return sorted(silent)


def _starts_with_liaison_vowel(
    surface: str,
    exceptions: dict[str, Any],
) -> bool:
    word = surface.lower()
    h_aspire = exceptions.get("h_aspire", [])
    if word in h_aspire or (
        word.endswith(("s", "x")) and word[:-1] in h_aspire
    ):
        return False
    return bool(word) and (word[0] in _VOWEL_STARTS or word[0] == "h")


def _is_monosyllable(surface: str) -> bool:
    return len(_VOWEL_GROUPS.findall(surface.lower())) <= 1


def _has_plural_subject(token: Any) -> bool:
    if not token.text.lower().endswith("ent"):
        return False
    if token.morph.to_dict().get("VerbForm") not in {None, "Fin"}:
        return False

    for child in token.children:
        if child.dep_.split(":")[0] != "nsubj":
            continue
        child_lower = getattr(child, "lower_", child.text.lower())
        if child.morph.to_dict().get("Number") == "Plur" or child_lower in {
            "ils",
            "elles",
        }:
            return True

    if token.dep_ in {"amod", "advmod"}:
        head = token.head
        return (
            head.pos_ in {"NOUN", "PROPN"}
            and head.morph.to_dict().get("Number") == "Plur"
        )
    return False


def _has_singular_subject(token: Any, plural_subject: bool) -> bool:
    if plural_subject or not token.text.lower().endswith("ent"):
        return False
    if token.morph.to_dict().get("VerbForm") not in {None, "Fin"}:
        return False

    for child in token.children:
        if child.dep_.split(":")[0] != "nsubj":
            continue
        child_lower = getattr(child, "lower_", child.text.lower())
        if child.morph.to_dict().get("Number") == "Sing" or child_lower in {
            "il",
            "elle",
            "on",
        }:
            return True
    return False


def _can_liaison(surface: str, exceptions: dict[str, Any]) -> bool:
    word = surface.lower()
    if not word:
        return False
    if word[-1] in "sxztdnp":
        return word[-1] != "n" or (
            len(word) > 1 and word[-2] in _VOWEL_STARTS
        )
    return word.endswith("er") and word not in exceptions.get("pronounced_final", [])


def tokenize(
    text: str,
    nlp: Any,
    exceptions: dict[str, Any],
) -> list[AnalyzedToken]:
    doc = nlp(text)
    raw = list(doc)
    result: list[AnalyzedToken] = []
    for index, token in enumerate(raw):
        surface = token.text
        pos = token.pos_ or "X"
        morph = token.morph.to_dict()
        extras: dict[str, Any] = {}
        lower = surface.lower()
        if token.is_punct:
            extras["p"] = True
        if lower.replace("’", "'") in _ELISIONS:
            extras["join"] = True
        plural_subject = _has_plural_subject(token)
        singular_subject = _has_singular_subject(token, plural_subject)
        silent = _silent_letters(
            surface,
            pos,
            morph,
            exceptions,
            plural_subject=plural_subject,
            singular_subject=singular_subject,
        )
        if silent:
            extras["sil"] = silent
        next_token = raw[index + 1] if index + 1 < len(raw) else None
        if next_token is not None and next_token.is_punct:
            next_token = None
        if next_token is not None and _starts_with_liaison_vowel(
            next_token.text,
            exceptions,
        ):
            next_lower = next_token.text.lower()
            determiner_like = lower in _LIAISON_DETERMINERS or pos in {"DET", "NUM"}
            flat_name_misparse = (
                next_token.pos_ == "VERB"
                and next_token.dep_ == "flat:name"
                and next_token.head.i == token.i
            )
            mandatory = (
                (
                    determiner_like
                    and (
                        next_token.pos_ not in {"AUX", "VERB"}
                        or flat_name_misparse
                    )
                )
                or (
                    pos == "PRON"
                    and lower in _LIAISON_CLITICS
                    and next_token.pos_ in {"VERB", "AUX"}
                )
                or (
                    lower in {"nous", "vous", "ils", "elles", "on"}
                    and next_lower in {"en", "y"}
                )
                or (pos == "ADJ" and next_token.pos_ == "NOUN")
                or (
                    lower in _LIAISON_PREPOSITIONS
                    and _is_monosyllable(surface)
                )
                or (
                    lower == "quand"
                    and next_lower in {"il", "elle", "ils", "elles", "on", "en"}
                )
                or (lower == "tout" and next_lower == "à")
            )
            if (
                mandatory
                and _can_liaison(surface, exceptions)
                and lower != "est"
                and not lower.endswith("'")
            ):
                extras["li"] = True
        result.append(
            AnalyzedToken(
                s=surface,
                lemma=token.lemma_ or surface,
                pos=pos,
                morph=morph,
                tag=token.tag_,
                dep=token.dep_,
                extras=extras,
            )
        )
    return result


def configure_tokenizer(nlp: Any) -> None:
    for elision in _ELISIONS:
        for apostrophe in ("'", "’"):
            spelling = elision.replace("'", apostrophe)
            for variant in (spelling, spelling[0].upper() + spelling[1:]):
                nlp.tokenizer.add_special_case(variant, [{ORTH: variant}])


def load_exceptions(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))
