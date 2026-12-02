# 개념차용 '정하는 조문' 고르기 TS 이식 대조용: DB 개념차용 (용어, 정하는 법률) 쌍을 뽑아 Python 규칙(concept_borrow)의 고른 조문을 data/verify/concept_pick_py.json에 쓴다
import json
import re
import sys

import psycopg

import lawapi
import concept_borrow as cb

N = int(sys.argv[1]) if len(sys.argv) > 1 else 200


def main():
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        conn.execute("select setseed(0.42)")
        pairs = conn.execute(
            "select distinct on (r.dst_text, dl.name) r.dst_text, dl.name from relations r join laws dl on dl.id = r.dst_law_id "
            "where r.type = '개념차용' and dl.source = 'law' and dl.status = '현행' and r.dst_text is not null "
            "order by r.dst_text, dl.name").fetchall()
        import random
        random.seed(42)
        pairs = random.sample(pairs, min(N, len(pairs)))
        res = cb.Resolver(conn)
        out = []
        for term, law in pairs:
            base = cb.base_name(law)
            st = cb.stems(term)
            cands = cb.candidates(res, term, law, top=3, outside=0)
            cands = [a for a in cands if cb.score_article(st, a[4], a[5]) > 0 or (cb.parts(term) and all(
                p in re.sub(r"\s+", "", a[5] or "") for p in cb.parts(term)))]
            if not cands:
                cands = res.title_starts(st[0])[:1]
            out.append({"term": term, "law": base, "pick": [a[0] for a in cands],
                        "scores": [cb.score_article(st, a[4], a[5]) for a in cands]})
    path = lawapi.PROJECT_ROOT / "data" / "verify" / "concept_pick_py.json"
    path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    print(f"쌍 {len(out)} → {path}")


if __name__ == "__main__":
    main()
