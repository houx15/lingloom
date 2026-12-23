"""Grammar-detector evals (SPEC §7.5): precision ≥ 0.95, recall ≥ 0.90.

Each item lists every gated grammar point present in the sentence. Only gated,
non-approximate detectors are scored, matching what generation gates on.

Usage: python evals/run_grammar.py [--lang ja|es|fr] [--report out.json] [--no-fail]
"""

import argparse
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from services.analyzer.app.analysis import Analyzer  # noqa: E402

LANGS = ("ja", "es", "fr")
MIN_PRECISION = 0.95
MIN_RECALL = 0.90


def gated_ids(analyzer: Analyzer, lang: str) -> set[str]:
    return {
        point["id"]
        for point in analyzer.catalog(lang)["points"]
        if point["gate"] and not point["approx"]
    }


def run(analyzer: Analyzer, lang: str) -> dict:
    data = json.loads(
        (ROOT / "evals" / lang / "grammar.json").read_text(encoding="utf-8")
    )
    items = data["items"]
    gated = gated_ids(analyzer, lang)
    all_ids = {point["id"] for point in analyzer.catalog(lang)["points"]}
    unknown = sorted({p for item in items for p in item["points"]} - all_ids)
    if unknown:
        raise SystemExit(f"{lang}: unknown point ids in dataset: {unknown}")

    texts = [item["s"] for item in items]
    results = []
    for i in range(0, len(texts), 20):
        results.extend(analyzer.analyze(lang, texts[i : i + 20])["sentences"])

    tp = fp = fn = 0
    fp_by_point: Counter[str] = Counter()
    fn_by_point: Counter[str] = Counter()
    misses = []
    for item, result in zip(items, results, strict=True):
        expected = set(item["points"]) & gated
        detected = {
            g["id"] for g in result["grammar"] if g["count"] > 0 and g["id"] in gated
        }
        tp += len(expected & detected)
        fp += len(detected - expected)
        fn += len(expected - detected)
        fp_by_point.update(detected - expected)
        fn_by_point.update(expected - detected)
        if expected != detected:
            misses.append(
                {
                    "s": item["s"],
                    "false_positive": sorted(detected - expected),
                    "false_negative": sorted(expected - detected),
                }
            )

    precision = tp / (tp + fp) if tp + fp else 1.0
    recall = tp / (tp + fn) if tp + fn else 1.0
    covered = {p for item in items for p in item["points"]} & gated
    return {
        "lang": lang,
        "sentences": len(items),
        "reviewed": data.get("reviewed", False),
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": precision,
        "recall": recall,
        "pass": precision >= MIN_PRECISION and recall >= MIN_RECALL,
        "gated_points": len(gated),
        "uncovered_points": sorted(gated - covered),
        "fp_by_point": dict(fp_by_point.most_common()),
        "fn_by_point": dict(fn_by_point.most_common()),
        "misses": misses,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--lang", choices=LANGS, action="append")
    parser.add_argument("--report")
    parser.add_argument("--no-fail", action="store_true")
    parser.add_argument("--show", type=int, default=15, help="misses to print per language")
    args = parser.parse_args()

    analyzer = Analyzer()
    reports = [run(analyzer, lang) for lang in (args.lang or LANGS)]
    for r in reports:
        status = "PASS" if r["pass"] else "FAIL"
        print(
            f"{r['lang']}: precision {r['precision']:.4f} (≥{MIN_PRECISION}) "
            f"recall {r['recall']:.4f} (≥{MIN_RECALL}) "
            f"tp={r['tp']} fp={r['fp']} fn={r['fn']} "
            f"n={r['sentences']} {status}"
        )
        if r["uncovered_points"]:
            print(f"  points with no positive example: {', '.join(r['uncovered_points'])}")
        for miss in r["misses"][: args.show]:
            print(
                f"  {miss['s']}  +{','.join(miss['false_positive']) or '-'} "
                f"-{','.join(miss['false_negative']) or '-'}"
            )

    if args.report:
        Path(args.report).write_text(
            json.dumps(reports, ensure_ascii=False, indent=2), encoding="utf-8"
        )
    if args.no_fail:
        return 0
    return 0 if all(r["pass"] for r in reports) else 1


if __name__ == "__main__":
    sys.exit(main())
