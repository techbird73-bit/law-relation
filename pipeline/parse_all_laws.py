# 보관한 법령 원본 전체를 조문 단위로 파싱해 한 파일로 모으고, 이상 사례를 집계하는 스크립트
import argparse
import gzip
import json
from collections import Counter

import lawapi
import parse_law
from storage import make_storage

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"


def line_numbers_ok(article: dict) -> bool:
    """항·호·목의 "줄"이 본문에서 그 내용의 첫 줄을 가리키는지 확인한다."""
    body = article["본문"].splitlines()
    for h in article["구조"]:
        items = ([h] if h["줄"] is not None else []) + h["호"] + [m for o in h["호"] for m in o["목"]]
        for it in items:
            first = (it["내용"].splitlines() or [""])[0]
            if it["줄"] >= len(body) or body[it["줄"]] != first:
                return False
    return True


def main():
    ap = argparse.ArgumentParser(description="법령 원본 전체 파싱")
    ap.add_argument("--storage", choices=["auto", "local", "supabase"], default="local")
    ap.add_argument("--list-date", default="20261114", help="사용할 목록 스냅숏 날짜")
    ap.add_argument("--source", choices=["law", "eflaw"], default="law", help="eflaw는 시행예정 법령(목록 nw=2)")
    args = ap.parse_args()
    OUT = PARSED / f"{args.source}.jsonl.gz"

    storage = make_storage(args.storage)
    items = json.loads(gzip.decompress(storage.get(f"list/{args.source}/{args.list_date}.json.gz")))
    stats, kinds, issues = Counter(), Counter(), []
    hashes = Counter()
    OUT.parent.mkdir(parents=True, exist_ok=True)

    with gzip.open(OUT, "wt", encoding="utf-8") as out:
        for item in items:
            sid, mst = lawapi.version_keys(args.source, item)
            key = f"{args.source}/{sid}/{mst}.xml.gz"
            try:
                parsed = parse_law.parse_law(gzip.decompress(storage.get(key)).decode("utf-8"))
            except Exception as e:
                stats["파싱실패"] += 1
                issues.append({"key": key, "문제": f"파싱 실패: {e}"})
                continue
            parsed["law"]["MST"] = mst  # eflaw는 "일련번호_시행일자"라 같은 버전의 시행일별 본문이 겹치지 않는다
            arts = parsed["articles"]
            stats["법령"] += 1
            stats["조문"] += len(arts)
            stats["삭제조문"] += sum(a["삭제"] for a in arts)
            stats["부칙"] += len(parsed["addenda"])
            kinds[parsed["law"]["법종구분"]] += 1
            if not arts:
                issues.append({"key": key, "법령": item.get("법령명한글"), "문제": "조문 0개"})
            dup = [k for k, n in Counter(a["article_key"] for a in arts).items() if n > 1]
            if dup:
                issues.append({"key": key, "법령": item.get("법령명한글"), "문제": f"같은 조문 번호 반복 {dup[:5]}"})
            bad_lines = [a["article_key"] for a in arts if not line_numbers_ok(a)]
            if bad_lines:
                issues.append({"key": key, "법령": item.get("법령명한글"), "문제": f"항·호·목 줄 번호 불일치 {bad_lines[:5]}"})
            for a in arts:
                if not a["삭제"]:
                    hashes[a["content_hash"]] += 1
                    if not a["제목"]:
                        stats["제목없는조문"] += 1
            out.write(json.dumps(parsed, ensure_ascii=False) + "\n")

    stats["서로다른내용"] = len(hashes)
    stats["여러곳에같은내용"] = sum(1 for n in hashes.values() if n > 1)
    report = {"집계": dict(stats), "법종구분": dict(kinds.most_common()), "이상사례": issues}
    (OUT.parent / f"{args.source}_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({"집계": dict(stats), "이상사례수": len(issues)}, ensure_ascii=False, indent=1))
    for i in issues[:10]:
        print(" -", i)
    print(f"결과: {OUT}")


if __name__ == "__main__":
    main()
