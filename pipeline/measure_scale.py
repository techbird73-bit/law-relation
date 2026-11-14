# 법령·행정규칙·자치법규의 전체 건수와 표본 조문 수를 재서 전체 규모를 추정하는 스크립트
import argparse
import json
import math
import random
import statistics
from collections import Counter
from pathlib import Path

import lawapi

TARGETS = {"law": "법령(법률·시행령·시행규칙)", "admrul": "행정규칙", "ordin": "자치법규"}
DATA_DIR = lawapi.PROJECT_ROOT / "data"


def sample_items(target: str, total: int, n: int, oc: str, rng: random.Random) -> list[dict]:
    """무작위 페이지에서 항목을 하나씩 골라 표본을 만든다."""
    pages = max(1, math.ceil(total / 100))
    picked, tried = [], set()
    while len(picked) < n and len(tried) < pages:
        page = rng.randint(1, pages)
        if page in tried:
            continue
        tried.add(page)
        _, items = lawapi.search_page(target, page, oc)
        if items:
            picked.append(rng.choice(items))
    return picked


def measure_bodies(target: str, items: list[dict], oc: str) -> list[dict]:
    rows = []
    for item in items:
        params = lawapi.body_params(target, item)
        try:
            xml_text = lawapi.fetch("lawService.do", params, oc)
            if target == "law":
                count, chars = lawapi.count_law_articles(xml_text)
                method = "조문단위"
            else:
                count, chars, method = lawapi.count_text_articles(xml_text)
            form = lawapi.article_form_flag(xml_text) if target == "admrul" else None
        except Exception as e:  # 표본 하나가 실패해도 나머지로 추정한다
            rows.append({"params": params, "error": str(e)})
            continue
        rows.append({"params": params, "articles": count, "chars": chars, "method": method, "form": form})
    return rows


def summarize(total: int, rows: list[dict]) -> dict:
    ok = [r for r in rows if "articles" in r]
    if not ok:
        return {"표본성공": 0}
    arts = [r["articles"] for r in ok]
    chars = [r["chars"] for r in ok]
    mean_a = statistics.mean(arts)
    se_a = statistics.stdev(arts) / math.sqrt(len(arts)) if len(arts) > 1 else 0.0
    return {
        "표본성공": len(ok),
        "표본실패": len(rows) - len(ok),
        "건당평균조문수": round(mean_a, 1),
        "추정전체조문수": round(total * mean_a),
        "추정전체조문수_95%범위": [round(total * (mean_a - 1.96 * se_a)), round(total * (mean_a + 1.96 * se_a))],
        "건당평균글자수": round(statistics.mean(chars)),
        "추정전체글자수": round(total * statistics.mean(chars)),
        "세는방식": dict(Counter(r["method"] for r in ok)),
        # 행정규칙만: 제N조가 하나도 없는 문서 비율 (번호 항목 형식 고시·공고 등)
        "제N조없는문서비율": round(sum(1 for a in arts if a == 0) / len(arts), 3),
        "조문형식여부": dict(Counter(str(r.get("form")) for r in ok)),
    }


def main():
    ap = argparse.ArgumentParser(description="법제처 데이터 전체 규모 측정")
    ap.add_argument("--sample", type=int, default=30, help="대상별 본문 표본 수")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    oc = lawapi.load_oc()
    rng = random.Random(args.seed)
    DATA_DIR.mkdir(exist_ok=True)
    report = {}

    for target, label in TARGETS.items():
        print(f"[{label}] 전체 건수 조회 중")
        total, first_items = lawapi.search_page(target, 1, oc)
        entry = {"전체건수": total}

        if target == "law":
            # 법령은 5천 건 남짓이라 목록 전체를 받아 종류별 건수까지 센다.
            all_items = list(first_items)
            for page in range(2, math.ceil(total / 100) + 1):
                all_items += lawapi.search_page(target, page, oc)[1]
            entry["종류별건수"] = dict(Counter(lawapi.pick(i, "법령구분명") for i in all_items))
            (DATA_DIR / "law_list.json").write_text(json.dumps(all_items, ensure_ascii=False, indent=1), encoding="utf-8")
            sample = rng.sample(all_items, min(args.sample, len(all_items)))
        else:
            sample = sample_items(target, total, args.sample, oc, rng)

        print(f"[{label}] 전체 {total:,}건, 본문 표본 {len(sample)}건 측정 중")
        rows = measure_bodies(target, sample, oc)
        entry["요약"] = summarize(total, rows)
        entry["표본상세"] = rows
        report[target] = entry

    out = DATA_DIR / "scale_report.json"
    out.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")

    print("\n===== 규모 측정 결과 =====")
    grand = 0
    for target, label in TARGETS.items():
        s = report[target]["요약"]
        print(f"- {label}: {report[target]['전체건수']:,}건")
        if "종류별건수" in report[target]:
            print(f"    종류별: {report[target]['종류별건수']}")
        if s.get("표본성공"):
            grand += s["추정전체조문수"]
            lo, hi = s["추정전체조문수_95%범위"]
            print(f"    건당 평균 조문 {s['건당평균조문수']}개 → 추정 조문 {s['추정전체조문수']:,}개 (범위 {lo:,}~{hi:,})")
            print(f"    추정 글자 수 {s['추정전체글자수']:,}자, 세는 방식 {s['세는방식']}, 실패 {s['표본실패']}건")
            print(f"    제N조 없는 문서 비율 {s['제N조없는문서비율']:.1%}, 조문형식여부 {s['조문형식여부']}")
        else:
            print("    본문 표본 측정 실패 (활용신청 범위나 점검 여부 확인 필요)")
    print(f"- 전체 추정 조문 수: {grand:,}개")
    print(f"상세 결과: {out}")


if __name__ == "__main__":
    main()
