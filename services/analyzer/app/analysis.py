import json
from pathlib import Path
from typing import Any

import spacy

from . import es, fr, ja
from .detect import find_grammar

VERSION = "0.1.0"
_FILE = Path(__file__).resolve()
_CONTENT_ROOTS = tuple(
    parent / "content" for parent in _FILE.parents if (parent / "content").is_dir()
)


def _grammar_points_path(lang: str) -> Path:
    for root in _CONTENT_ROOTS:
        path = root / lang / "grammar_points.json"
        if path.exists():
            return path
    return _CONTENT_ROOTS[0] / lang / "grammar_points.json"


class Analyzer:
    def __init__(self) -> None:
        self._sudachi = ja.make_tokenizer()
        data = Path(__file__).resolve().parents[1] / "data"
        self._ja_overrides = ja.load_overrides(data / "ja_reading_overrides.json")
        self._fr_exceptions = fr.load_exceptions(data / "fr_exceptions.json")
        self._models = {
            "es": spacy.load("es_core_news_sm"),
            "fr": spacy.load("fr_core_news_sm"),
        }
        fr.configure_tokenizer(self._models["fr"])
        self._points = {
            lang: json.loads(_grammar_points_path(lang).read_text(encoding="utf-8"))
            for lang in ("ja", "es", "fr")
        }

    def analyze_sentence(self, lang: str, text: str) -> dict[str, Any]:
        if lang == "ja":
            tokens, ambiguous = ja.tokenize(
                text,
                self._sudachi,
                self._ja_overrides,
            )
        elif lang == "es":
            tokens = es.tokenize(text, self._models["es"])
            ambiguous = []
        else:
            tokens = fr.tokenize(
                text,
                self._models["fr"],
                self._fr_exceptions,
            )
            ambiguous = []
        return {
            "text": text,
            "tokens": [token.public() for token in tokens],
            "grammar": find_grammar(self._points[lang], tokens),
            "ambiguous": ambiguous,
        }

    def analyze(self, lang: str, sentences: list[str]) -> dict[str, Any]:
        return {
            "version": VERSION,
            "sentences": [
                self.analyze_sentence(lang, sentence) for sentence in sentences
            ],
        }

    def catalog(self, lang: str) -> dict[str, Any]:
        return {
            "version": VERSION,
            "points": [
                {
                    "id": point["id"],
                    "theme": point["theme"],
                    "name": point["name"],
                    "pattern": point["pattern"],
                    "gate": point.get("gate", True),
                    "approx": point.get("approx", False),
                    **(
                        {"includes": point["includes"]}
                        if "includes" in point
                        else {}
                    ),
                }
                for point in self._points[lang]
            ],
        }
