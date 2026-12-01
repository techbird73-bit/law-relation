# 인용 추출기 TS 이식(web/lib/citeExtract.ts) 전수 대조용: 모든 파싱 조문에 Python extract()를 돌린 결과와 법령 이름 집합을 data/verify에 쓴다
import argparse
import gzip
import json
import time
from pathlib import Path

import lawapi
import parse_citations as pc
from build_relations import norm
from parse_tables import load_tables

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT = lawapi.PROJECT_ROOT / "data" / "verify"
FILES = [("law", "law.jsonl.gz"), ("admrul", "admrul.jsonl.gz"), ("ordin", "ordin.jsonl.gz"), ("eflaw", "eflaw.jsonl.gz")]
NAME_SOURCES = ("law", "admrul", "ordin")  # 이름 집합은 운영과 같이 현행 법령·행정규칙·자치법규로 만든다


def docs(fname: str, limit: int | None):
    with gzip.open(PARSED / fname, "rt", encoding="utf-8") as f:
        for i, line in enumerate(f):
            if limit is not None and i >= limit:
                return
            yield json.loads(line)


def cite_row(c: dict) -> list:
    return [c["law"], c["jo"], c["branch"], c["part"], list(c["range_to"]) if c["range_to"] else None, c["type"],
            c["mutatis"], c["level"], c["start"], c["text"], c["inferred"]]


def main():
    ap = argparse.ArgumentParser(description="Python 인용 추출 결과 전수 덤프")
    ap.add_argument("--sources", default="law,admrul,ordin,eflaw")
    ap.add_argument("--limit", type=int, help="파일마다 앞 N개 문서만(빠른 반복용)")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    sources = args.sources.split(",")

    names_path = OUT / "known.json"
    if not names_path.exists():
        t = time.time()
        keys = set()
        for source, fname in FILES:
            if source not in NAME_SOURCES:
                continue
            for d in docs(fname, None):
                law = d["law"]
                if law.get("현행여부") == "N":
                    continue
                keys.add(norm(law["법령명"]))
                if law.get("약칭"):
                    keys.add(norm(law["약칭"]))
        names_path.write_text(json.dumps(sorted(keys), ensure_ascii=False), encoding="utf-8")
        print(f"이름 집합 {len(keys):,}개 {time.time() - t:.0f}초", flush=True)
    keys = set(json.loads(names_path.read_text(encoding="utf-8")))
    known = lambda name: norm(name) in keys  # noqa: E731

    tables = load_tables({"law": "", "admrul": ""})
    for source, fname in FILES:
        if source not in sources:
            continue
        t, n_doc, n_art, n_cite = time.time(), 0, 0, 0
        alias_source = "law" if source == "eflaw" else source
        with gzip.open(OUT / f"py_{source}.jsonl.gz", "wt", encoding="utf-8", compresslevel=3) as out:
            for d in docs(fname, args.limit):
                law = d["law"]
                arts = d["articles"] + tables.get((source, law["MST"]), [])
                al = pc.build_aliases(law["법령명"], arts, known, alias_source)
                rows = []
                for a in arts:
                    cs = pc.extract(a["본문"], al, known)
                    rows.append([cite_row(c) for c in cs])
                    n_cite += len(cs)
                n_doc += 1
                n_art += len(arts)
                out.write(json.dumps({"mst": law["MST"], "n": len(arts),
                                      "al": [[k, v] for k, v in al.items() if not k.startswith("\x00")],
                                      "inf": sorted(al.get(pc.INFERRED, set())), "up": al.get(pc.UPPER),
                                      "r": rows}, ensure_ascii=False) + "\n")
        print(f"{source}: 문서 {n_doc:,} 조문 {n_art:,} 인용 {n_cite:,} {time.time() - t:.0f}초", flush=True)


if __name__ == "__main__":
    main()
