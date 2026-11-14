# 로컬에 있는 행정규칙 원본(개발 세트 또는 전체)을 파싱해 한 파일로 모으고, 이상 사례를 집계하는 스크립트
import argparse
import gzip
import json
import re
from collections import Counter

import lawapi
import parse_admrul
from parse_all_laws import line_numbers_ok
from storage import make_storage

OUT_DIR = lawapi.PROJECT_ROOT / "data" / "parsed"
INNER_ARTICLE = re.compile(r"^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*\(")
BIG_ITEM = 5000  # 이보다 긴 번호 항목은 너무 크게 잘린 것일 수 있다


def check(parsed: dict) -> list[str]:
    """한 문서의 이상 사례 목록."""
    arts, problems = parsed["articles"], []
    if not arts and not parsed["law"]["첨부파일수"]:
        problems.append("조문 0개")  # 첨부파일만 있는 문서는 이상 사례가 아니다(따로 센다)
    dup = [k for k, n in Counter(a["article_key"] for a in arts).items() if n > 1]
    if dup:
        problems.append(f"같은 열쇠 반복 {dup[:5]}")
    bad = [a["article_key"] for a in arts if not line_numbers_ok(a)]
    if bad:
        problems.append(f"줄 번호 불일치 {bad[:5]}")
    # 조문 본문 중간에 '제N조(' 줄이 있으면 두 조문이 붙은 것이다.
    merged = [a["article_key"] for a in arts
              if not a["article_key"].startswith("i") and any(INNER_ARTICLE.match(l) for l in a["본문"].splitlines()[1:])]
    if merged:
        problems.append(f"조문 안에 다른 조문 머리 {merged[:5]}")
    big = [a["article_key"] for a in arts if a["article_key"].startswith("i") and len(a["본문"]) > BIG_ITEM]
    if big:
        problems.append(f"{BIG_ITEM}자 넘는 항목 {len(big)}개")
    return problems


def main():
    ap = argparse.ArgumentParser(description="행정규칙 원본 파싱")
    ap.add_argument("--storage", default="local", choices=["auto", "local", "supabase"])
    ap.add_argument("--list-date", default="20261114")
    ap.add_argument("--all", action="store_true", help="개발 세트가 아니라 전체")
    args = ap.parse_args()

    storage = make_storage(args.storage)
    items = json.loads(gzip.decompress(storage.get(f"list/admrul/{args.list_date}.json.gz")))
    if not args.all:
        dev = set(json.loads((lawapi.PROJECT_ROOT / "devset" / "devset.json").read_text(encoding="utf-8"))["admrul"])
        items = [i for i in items if i["행정규칙ID"] in dev]
    out_path = OUT_DIR / ("admrul.jsonl.gz" if args.all else "admrul_dev.jsonl.gz")
    stats, modes, issues, kinds = Counter(), Counter(), [], Counter()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    with gzip.open(out_path, "wt", encoding="utf-8") as out:
        for item in items:
            sid, mst = lawapi.version_keys("admrul", item)
            key = f"admrul/{sid}/{mst}.xml.gz"
            if not storage.exists(key):
                stats["원본없음"] += 1
                continue
            try:
                parsed = parse_admrul.parse_admrul(gzip.decompress(storage.get(key)).decode("utf-8"))
            except Exception as e:
                stats["파싱실패"] += 1
                issues.append({"key": key, "문제": f"파싱 실패: {e}"})
                continue
            parsed["law"]["MST"] = mst
            law, arts = parsed["law"], parsed["articles"]
            stats["문서"] += 1
            stats["단위"] += len(arts)
            stats["부칙"] += len(parsed["addenda"])
            stats["첨부파일만"] += int(not arts and law["첨부파일수"] > 0)
            modes[f"표시{law['조문형식']}→{law['분할방식']}"] += 1
            kinds[(law["분할방식"], len(arts) if law["분할방식"] == "항목" and len(arts) < 3 else "3+")] += 1
            for p in check(parsed):
                issues.append({"key": key, "이름": law["법령명"], "문제": p})
            out.write(json.dumps(parsed, ensure_ascii=False) + "\n")

    report = {"집계": dict(stats), "형식": dict(modes), "항목수분포": {str(k): v for k, v in kinds.items()},
              "이상사례": issues}
    (OUT_DIR / out_path.name.replace(".jsonl.gz", "_report.json")).write_text(
        json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "이상사례"}, ensure_ascii=False, indent=1))
    print("이상 사례", len(issues), Counter(i["문제"].split(" [")[0].split(" ")[0] for i in issues).most_common())
    for i in issues[:12]:
        print(" -", i)


if __name__ == "__main__":
    main()
