from dataclasses import dataclass, field
from typing import Any


CONTENT_POS = {"NOUN", "VERB", "ADJ", "ADV"}


@dataclass
class AnalyzedToken:
    s: str
    lemma: str
    pos: str
    morph: dict[str, str] = field(default_factory=dict)
    conj: str = ""
    tag: str = ""
    ctype: str = ""
    dep: str = ""
    extras: dict[str, Any] = field(default_factory=dict)

    @property
    def content(self) -> bool:
        return self.pos in CONTENT_POS

    def public(self) -> dict[str, Any]:
        return {
            "s": self.s,
            "lemma": self.lemma,
            "pos": self.pos,
            "content": self.content,
            **self.extras,
        }
