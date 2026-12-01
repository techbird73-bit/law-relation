# 인용 대상 찾기 TS 이식(web/lib/citeResolve.ts) 전수 대조용: 운영과 같은 DB 문서 목록·개칭 별칭표로 Python build()를 돌려 결과를 data/verify에 쓴다
import argparse
import gzip
import json
import time
from collections import Counter

import psycopg

import build_aliases
import build_relations
import lawapi
from daily_update import catalog
from parse_tables import load_tables

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT = lawapi.PROJECT_ROOT / "data" / "verify"
FILES = [("law", "law.jsonl.gz"), ("admrul", "admrul.jsonl.gz"), ("ordin", "ordin.jsonl.gz")]


def main():
    ap = argparse.ArgumentParser(description="Python 인용 대상 찾기 결과 전수 덤프")
    ap.add_argument("--sources", default="law,admrul,ordin")
    ap.add_argument("--limit", type=int)
    args = ap.parse_args()
    t = time.time()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn, conn.cursor() as cur:
        build_relations.RENAMED = build_aliases.renamed_from_db(cur)
        docs, keysets = catalog(cur)
    print(f"문서 목록 {len(docs):,} 개칭 별칭 {len(build_relations.RENAMED):,} {time.time() - t:.0f}초", flush=True)
    with gzip.open(OUT / "catalog.json.gz", "wt", encoding="utf-8") as f:
        json.dump({"docs": [[s, d["law"]["법령명"], d["law"]["약칭"], d["law"]["MST"], d["law"]["소관부처"]] for s, d in docs],
                   "keys": [[s, m, k] for (s, m), k in keysets.items()],
                   "renamed": [[k, v[0], v[1]] for k, v in build_relations.RENAMED.items()]}, f, ensure_ascii=False)
    tables = load_tables({"law": "", "admrul": ""})
    for source, fname in FILES:
        if source not in args.sources.split(","):
            continue
        t, cnt = time.time(), Counter()

        def targets(source=source, fname=fname, cnt=cnt):
            for i, line in enumerate(gzip.open(PARSED / fname, "rt", encoding="utf-8")):
                if args.limit is not None and i >= args.limit:
                    return
                d = json.loads(line)
                law = d["law"]
                # 파싱(11-16) 뒤 바뀐 판은 DB 목록에 없어 자기 조문 열쇠를 못 찾는다. 대조는 지금도 현행인 판만 한다(TS도 같은 조건)
                if law.get("현행여부") == "N" or (source, law["MST"]) not in keysets:
                    cnt["바뀌어 뺀 문서"] += 1
                    continue
                d["articles"] += tables.get((source, law["MST"]), [])
                cnt["문서"] += 1
                yield source, d

        with gzip.open(OUT / f"pyrel_{source}.jsonl.gz", "wt", encoding="utf-8", compresslevel=3) as out:
            for row in build_relations.build(docs, Counter(), Counter(), targets=targets(), keysets=keysets):
                cnt["관계"] += 1
                out.write(json.dumps(row, ensure_ascii=False) + "\n")
        print(f"{source}: {dict(cnt)} {time.time() - t:.0f}초", flush=True)


if __name__ == "__main__":
    main()
