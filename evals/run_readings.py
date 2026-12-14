"""Reading-annotation evals (SPEC AC-7.1, AC-7.2).

Usage: python evals/run_readings.py [--lang ja|es|fr] [--report out.json] [--no-fail]
"""

import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from services.analyzer.app.analysis import Analyzer  # noqa: E402
from services.analyzer.app.es import stress_span  # noqa: E402
from services.analyzer.app.ja import to_hiragana  # noqa: E402

THRESHOLDS = {"ja": 0.99, "es": 0.995, "fr": 0.97}
SMALL_KANA = set("ゃゅょぁぃぅぇぉゎ")
WORD = re.compile(r"[^\W\d_]+")


def load(path: str) -> list:
    return json.loads((ROOT / "evals" / path).read_text(encoding="utf-8"))["items"]


def morae(reading: str) -> list[str]:
    kana = re.sub(r"[^ぁ-ゖー]", "", to_hiragana(reading))
    result: list[str] = []
    for char in kana:
        if char in SMALL_KANA and result:
            result[-1] += char
        else:
            result.append(char)
    return result


def edit_distance(a: list[str], b: list[str]) -> int:
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


def analyze(analyzer: Analyzer, lang: str, texts: list[str]) -> list[list[dict]]:
    out: list[list[dict]] = []
    for i in range(0, len(texts), 20):
        out.extend(s["tokens"] for s in analyzer.analyze(lang, texts[i : i + 20])["sentences"])
    return out


def eval_ja(analyzer: Analyzer) -> dict:
    items = load("ja/readings.json")
    tokens = analyze(analyzer, "ja", [item["text"] for item in items])
    total = errors = 0
    misses = []
    for item, toks in zip(items, tokens):
        predicted = morae("".join(t.get("reading", t["s"]) for t in toks if not t.get("p")))
        best = min(
            ((edit_distance(predicted, morae(gold)), morae(gold)) for gold in item["reading"]),
            key=lambda pair: pair[0],
        )
        total += len(best[1])
        errors += best[0]
        if best[0]:
            misses.append({"text": item["text"], "expected": item["reading"][0], "actual": "".join(predicted)})
    return {"metric": "mora accuracy", "n": len(items), "units": total,
            "accuracy": 1 - errors / total, "misses": misses}


def eval_es(_: Analyzer) -> dict:
    items = load("es/stress.json")
    misses = []
    for marked in items:
        index = next(i for i, c in enumerate(marked) if c.isupper())
        word = marked.lower()
        span = stress_span(word)
        if span is None or not span[0] <= index < span[1]:
            misses.append({"word": word, "expected": marked,
                           "actual": None if span is None else word[: span[0]] + word[span[0] : span[1]].upper() + word[span[1] :]})
    return {"metric": "word accuracy", "n": len(items), "units": len(items),
            "accuracy": 1 - len(misses) / len(items), "misses": misses}


def parse_fr(marked: str) -> tuple[str, set[int], set[int]]:
    text, silent, liaison_ends = "", set(), set()
    inside = False
    for char in marked:
        if char == "[":
            inside = True
        elif char == "]":
            inside = False
        elif char == "‿":
            liaison_ends.add(len(text))
            text += " "
        else:
            if inside:
                silent.add(len(text))
            text += char
    return text, silent, liaison_ends


def eval_fr(analyzer: Analyzer) -> dict:
    items = load("fr/silent_liaison.json")
    parsed = [parse_fr(item) for item in items]
    tokens = analyze(analyzer, "fr", [text for text, _, _ in parsed])
    total = wrong = 0
    misses = []
    for marked, (text, gold_silent, gold_li), toks in zip(items, parsed, tokens):
        pred_silent: set[int] = set()
        pred_li: set[int] = set()
        cursor = 0
        for tok in toks:
            start = text.find(tok["s"], cursor)
            if start < 0:
                continue
            cursor = start + len(tok["s"])
            pred_silent.update(start + i for i in tok.get("sil", []))
            if tok.get("li"):
                pred_li.add(cursor)
        for match in WORD.finditer(text):
            span = set(range(match.start(), match.end()))
            total += 1
            if (gold_silent & span) != (pred_silent & span) or (
                (match.end() in gold_li) != (match.end() in pred_li)
            ):
                wrong += 1
                misses.append({"sentence": marked, "word": match.group(),
                               "expected_silent": sorted(i - match.start() for i in gold_silent & span),
                               "actual_silent": sorted(i - match.start() for i in pred_silent & span),
                               "expected_liaison": match.end() in gold_li,
                               "actual_liaison": match.end() in pred_li})
    return {"metric": "word accuracy (silent letters + liaison)", "n": len(items), "units": total,
            "accuracy": 1 - wrong / total, "misses": misses}


EVALS = {"ja": eval_ja, "es": eval_es, "fr": eval_fr}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=list(EVALS), action="append")
    parser.add_argument("--report")
    parser.add_argument("--no-fail", action="store_true")
    parser.add_argument("--show", type=int, default=15, help="misses to print per language")
    args = parser.parse_args()
    langs = args.lang or list(EVALS)
    analyzer = Analyzer()
    results = {}
    failed = False
    for lang in langs:
        result = EVALS[lang](analyzer)
        result["threshold"] = THRESHOLDS[lang]
        result["pass"] = result["accuracy"] >= THRESHOLDS[lang]
        failed |= not result["pass"]
        results[lang] = result
        status = "PASS" if result["pass"] else "FAIL"
        print(f"{lang}: {status} {result['metric']} {result['accuracy']:.4f} "
              f"(threshold {THRESHOLDS[lang]}, {result['n']} items, {len(result['misses'])} misses)")
        for miss in result["misses"][: args.show]:
            print("   ", json.dumps(miss, ensure_ascii=False))
    if args.report:
        Path(args.report).write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    return 1 if failed and not args.no_fail else 0


if __name__ == "__main__":
    sys.exit(main())
