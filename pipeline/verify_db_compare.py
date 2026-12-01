# 인용 대상 찾기 결과(Python = TS가 전수 대조로 같음을 확인한 것)를 운영 DB의 규칙 인용·특례 행과 비교한다. 파싱(11-16) 뒤 본문이 바뀌지 않은 조문만 비교
import gzip
import json
import random
import time
from collections import Counter, defaultdict

import psycopg

import lawapi
from parse_law import content_hash
from parse_tables import load_tables

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
VERIFY = lawapi.PROJECT_ROOT / "data" / "verify"
FILES = [("law", "law.jsonl.gz"), ("admrul", "admrul.jsonl.gz"), ("ordin", "ordin.jsonl.gz")]


def key(src, dst, dst_key, typ, scope, gran, mut, sp, dp, text, note):
    """비교 열쇠(근거 문장은 빼고). 빈 문자열은 NULL로 본다(DB 적재와 같게)."""
    e = lambda v: None if v == "" else v  # noqa: E731
    return (tuple(src), tuple(dst) if dst else None, dst_key, typ, scope, gran, bool(mut), e(sp), e(dp), text, note)


def main():
    t0 = time.time()
    # 1. 파싱 조문 해시(별표 포함)
    parsed_hash = {}
    tables = load_tables({"law": "", "admrul": ""})
    for source, fname in FILES:
        for line in gzip.open(PARSED / fname, "rt", encoding="utf-8"):
            d = json.loads(line)
            mst = d["law"]["MST"]
            for a in d["articles"]:
                parsed_hash[(source, mst, a["article_key"])] = a["content_hash"]
            for a in tables.get((source, mst), []):
                parsed_hash[(source, mst, a["article_key"])] = content_hash(a["본문"])
    print(f"파싱 조문 {len(parsed_hash):,} {time.time() - t0:.0f}초", flush=True)

    # 2. Python 결과
    py = defaultdict(Counter)
    for source, _ in FILES:
        for line in gzip.open(VERIFY / f"pyrel_{source}.jsonl.gz", "rt", encoding="utf-8"):
            r = json.loads(line)
            py[tuple(r["src"])][key(r["src"], r["dst"], r["dst_key"], r["type"], r["scope"], r["granularity"], r["mutatis"],
                                    r["src_part"], r["dst_part"], r["dst_text"], r["dst_note"])] += 1
    print(f"Python 관계가 있는 조문 {len(py):,} {time.time() - t0:.0f}초", flush=True)

    # 3. DB: 현행 조문 해시와 규칙 인용·특례 행
    db = defaultdict(Counter)
    same_articles = set()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn:
        conn.execute("set statement_timeout = 0")
        with conn.cursor(name="a") as cur:
            cur.itersize = 50000
            cur.execute("select l.source, l.mst, a.article_key, a.content_hash from articles a join laws l on l.id = a.law_id "
                        "where l.status = '현행' and l.source in ('law', 'admrul', 'ordin') and not a.is_addendum")
            n_db_art = 0
            for s, m, k, h in cur:
                n_db_art += 1
                if parsed_hash.get((s, m, k)) == h:
                    same_articles.add((s, m, k))
        print(f"DB 현행 조문 {n_db_art:,}, 그중 파싱과 본문 같은 것 {len(same_articles):,} {time.time() - t0:.0f}초", flush=True)
        with conn.cursor(name="r") as cur:
            cur.itersize = 50000
            cur.execute("select sl.source, sl.mst, sa.article_key, dl.source, dl.mst, da.article_key, r.type, r.scope, r.granularity, "
                        "r.mutatis, r.src_part, r.dst_part, r.dst_text, r.dst_note "
                        "from relations r join articles sa on sa.id = r.src_article_id join laws sl on sl.id = sa.law_id "
                        "left join articles da on da.id = r.dst_article_id "
                        "left join laws dl on dl.id = coalesce(da.law_id, r.dst_law_id) "
                        "where r.method = '규칙' and r.type in ('인용', '특례') and sl.status = '현행'")
            n_db_rel = 0
            for s, m, k, ds, dm, dk, typ, scope, gran, mut, sp, dp, text, note in cur:
                n_db_rel += 1
                src = (s, m, k)
                if src in same_articles:
                    db[src][key(src, (ds, dm) if ds else None, dk, typ, scope, gran, mut, sp, dp, text, note)] += 1
        print(f"DB 규칙 인용·특례 {n_db_rel:,} {time.time() - t0:.0f}초", flush=True)

    # 4. 본문이 같은 조문끼리 비교
    st = Counter()
    only_py, only_db = Counter(), Counter()
    ex = defaultdict(list)
    for src in same_articles:
        a, b = py.get(src, Counter()), db.get(src, Counter())
        both = a & b
        st["같음"] += sum(both.values())
        for k, n in (a - b).items():
            st["Python에만"] += n
            cat = (k[4], k[5], k[10])  # 범위·단위·비고
            only_py[cat] += n
            ex[("Python에만",) + cat].append(k)
        for k, n in (b - a).items():
            st["DB에만"] += n
            cat = (k[4], k[5], k[10])
            only_db[cat] += n
            ex[("DB에만",) + cat].append(k)
    total = st["같음"] + st["Python에만"] + st["DB에만"]
    rep = {"비교 조문": len(same_articles), "집계": dict(st), "일치율": st["같음"] / max(1, total),
           "Python에만(범위,단위,비고)": [[list(k), v] for k, v in only_py.most_common()],
           "DB에만(범위,단위,비고)": [[list(k), v] for k, v in only_db.most_common()],
           "사례": {" / ".join(map(str, k)): [list(map(lambda x: list(x) if isinstance(x, tuple) else x, r)) for r in random.Random(0).sample(v, min(8, len(v)))]
                  for k, v in ex.items()}}
    (VERIFY / "db_compare.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: rep[k] for k in ("비교 조문", "집계", "일치율")}, ensure_ascii=False))
    print("Python에만:", only_py.most_common(8))
    print("DB에만:", only_db.most_common(8))


if __name__ == "__main__":
    main()
