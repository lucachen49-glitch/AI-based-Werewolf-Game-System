"""Classify the numeric spans missed by the baseline matcher without rewriting source text."""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path


SEAT_MARKERS = re.compile(
    r"投|投给|投給|改票|守|刀|查验|查驗|验|驗|出|推|怀疑|相信|信|关注|觀察|观察|留意|放逐|弃票|放棄|救|毒|带走|帶走|点名|點名|优先|優先|排|站|护|護|狼坑|金水"
)
COUNT_MARKERS = re.compile(r"票数|票型|得票|几票|多少票|总票|總票|一共|共计|共計|剩下|剩余|剩餘|人数|人數|几个|幾個")
ROUND_MARKERS = re.compile(r"第\s*$|轮|輪|天|夜|回合|次轮|次輪|首轮|首輪|次夜|首夜")
TIME_MARKERS = re.compile(r"分钟|分鐘|秒|小时|小時|年|月|日期|时间|時間")


def _nearby(context: str, value: str) -> str:
    """The baseline report contains a short context window. Keep it intact and normalize spaces."""
    return re.sub(r"\s+", " ", context or "").strip()


def classify(row: dict) -> dict:
    value = str(row.get("value", ""))
    context = _nearby(str(row.get("context", "")), value)
    number = int(value) if value.isdigit() else None
    before = context.split(value, 1)[0] if value in context else context
    after = context.split(value, 1)[1] if value in context else ""
    classification = "ambiguous"
    meaning = "unknown"
    confidence = "low"
    needs_review = True
    reason = "上下文窗口不足，无法仅凭数字确定语义"

    if TIME_MARKERS.search(context):
        classification, meaning, confidence, needs_review = "time_or_date", "ordinary_number", "high", False
        reason = "数字邻近时间、日期或时长单位"
    elif re.search(rf"第\s*{re.escape(value)}\s*(轮|輪|天|夜|回合)", context) or re.search(
        rf"{re.escape(value)}\s*(轮|輪|天|夜|回合)", context
    ):
        classification, meaning, confidence, needs_review = "round_or_day", "round", "high", False
        reason = "明确跟随轮次、天数或夜次单位"
    elif COUNT_MARKERS.search(context) or re.search(rf"{re.escape(value)}\s*(票|人|个|個)", context):
        classification, meaning, confidence, needs_review = "count_or_votes", "count", "medium", False
        reason = "明确出现在票数、人数或数量语境"
    elif (
        re.search(rf"{re.escape(value)}\s*(号|號)", context)
        or re.search(rf"(投|投给|投給|守|刀|查验|查驗|验|驗|出|推|怀疑|相信|信|关注|觀察|观察|留意|放逐|弃票|放棄|救|毒|带走|帶走|点名|點名|排|站|护|護)\s*{re.escape(value)}", context)
        or SEAT_MARKERS.search(before[-8:])
    ):
        classification, meaning, confidence, needs_review = "seat_reference", "seat", "high", False
        reason = "明确出现在玩家座位或行动目标语境"
    elif number is not None and 1 <= number <= 12 and not ROUND_MARKERS.search(after[:4]):
        classification, meaning, confidence, needs_review = "likely_seat_reference", "seat", "medium", True
        reason = "数值在本局座位范围内，但上下文未保留座位单位"

    return {
        **row,
        "raw_value": row.get("value"),
        "context": context,
        "classification": classification,
        "meaning": meaning,
        "confidence": confidence,
        "needs_review": needs_review,
        "reason": reason,
    }


def build_report(rows: list[dict]) -> dict:
    classified = [classify(row) for row in rows]
    summary = Counter((row["classification"], row["meaning"]) for row in classified)
    by_sample = {}
    for sample in sorted({row.get("sample", "unknown") for row in classified}):
        sample_rows = [row for row in classified if row.get("sample") == sample]
        by_sample[sample] = {
            "total": len(sample_rows),
            "needsReview": sum(row["needs_review"] for row in sample_rows),
            "classification": dict(Counter(row["classification"] for row in sample_rows)),
        }
    return {
        "schemaVersion": 1,
        "source": "output/zodiac-review/0/verified/unmatched.json",
        "total": len(classified),
        "summary": [
            {"classification": key[0], "meaning": key[1], "count": count}
            for key, count in sorted(summary.items())
        ],
        "needsReview": sum(row["needs_review"] for row in classified),
        "bySample": by_sample,
        "items": classified,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    rows = json.loads(args.source.read_text(encoding="utf-8-sig"))
    report = build_report(rows)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("total", "needsReview", "summary")}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
