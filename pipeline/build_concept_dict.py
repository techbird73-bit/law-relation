# 개념차용 사전 만들기: DB의 개념차용 관계(조문까지 이은 것)를 '용어 → 정하는 조문 후보'로 묶고, 거르기에 쓰는 특징(쓰는 법령 수·대상 조문 수·필요도 하 비율·근거 강도)을 붙여 data/verify/concept_dict.json에 쓴다
import gzip
import json
import re
import time
from collections import Counter, defaultdict

import psycopg

import lawapi
from concept_borrow import SUB
from verify_concept_dict import STRENGTH, evidence

OUT = lawapi.PROJECT_ROOT / "data" / "verify"
WS = re.compile(r"\s+")


def base_law(name: str) -> str:
    return SUB.sub("", WS.sub("", name))


def main():
    t0 = time.time()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn:
        conn.execute("set statement_timeout = 0")
        rows = conn.execute(
            "select r.dst_text, r.necessity, r.dst_article_id, sa.law_id, sl.source, sl.mst, sa.article_key "
            "from relations r join articles sa on sa.id = r.src_article_id join laws sl on sl.id = sa.law_id "
            "where r.type = '개념차용' and r.dst_article_id is not null and sl.status = '현행'").fetchall()
        dst_ids = list({r[2] for r in rows})
        dst = {i: (lid, n, j, b, ti, c, k) for i, lid, n, j, b, ti, c, k in conn.execute(
            "select a.id, l.id, l.name, a.jo_no, a.jo_branch, a.title, a.content, a.article_key from articles a "
            "join laws l on l.id = a.law_id where a.id = any(%s)", (dst_ids,))}
    print(f"개념차용 {len(rows):,}행 {time.time() - t0:.0f}초", flush=True)

    by_term = defaultdict(lambda: {"names": Counter(), "src_laws": set(), "n": 0, "low": 0, "dst": Counter()})
    pairs = []
    for term, nec, did, src_law, s, mst, key in rows:
        k = WS.sub("", term)
        e = by_term[k]
        e["names"][term] += 1
        e["src_laws"].add(src_law)
        e["n"] += 1
        e["low"] += nec == "하"
        e["dst"][did] += 1
        pairs.append([s, mst, key, k])
    out = {}
    for k, e in by_term.items():
        name = e["names"].most_common(1)[0][0]
        ds = []
        for did, c in e["dst"].most_common():
            lid, n, j, b, ti, content, akey = dst[did]
            ds.append({"id": did, "law_id": lid, "law": n, "base": base_law(n), "key": akey, "jo": j, "br": b, "title": ti or "",
                       "n": c, "ev": STRENGTH[evidence(name, ti, content)]})
        out[k] = {"t": name, "n": e["n"], "src_laws": len(e["src_laws"]), "low": round(e["low"] / e["n"], 3), "dst": ds}
    (OUT / "concept_dict.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    with gzip.open(OUT / "concept_ai_pairs.json.gz", "wt", encoding="utf-8") as f:
        json.dump(pairs, f, ensure_ascii=False)
    print(f"사전 용어 {len(out):,}개, AI 쌍 {len(pairs):,} {time.time() - t0:.0f}초")


if __name__ == "__main__":
    main()
