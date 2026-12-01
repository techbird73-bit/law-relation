# 개정안 분석 실제 개정 검증용 자료: 운영 DB에서 현행 판과 시행예정 판의 본문이 다른 조문(실제 공포된 개정)을 모으고, 두 판의 조문 목록과 그 조문의 기존 관계(위임·들어오는 인용·개념차용)를 data/verify/amend_cases.json.gz에 쓴다
import gzip
import json
import time
from collections import defaultdict

import psycopg

import lawapi

OUT = lawapi.PROJECT_ROOT / "data" / "verify" / "amend_cases.json.gz"
REL = ("select r.id, r.type, r.src_part, r.dst_part, r.dst_text, r.evidence, ol.source, ol.source_id, ol.name, oa.article_key, oa.jo_no, oa.jo_branch, oa.title, {side} "
       "from relations r {join} where {cond}")


def main():
    t0 = time.time()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn:
        conn.execute("set statement_timeout = 0")
        pairs = conn.execute(
            "select c.id, c.mst, c.name, c.authority, c.source_id, e.id, e.mst from laws e join laws c "
            "on c.source = e.source and c.source_id = e.source_id and c.status = '현행' "
            "where e.status = '시행예정' and e.source = 'law' "
            # 현행보다 먼저 공포된 시행예정 판은 낡은 판(옛 본문이 남은 것)이라 실제 개정이 아니다
            "and e.promulgated_at > c.promulgated_at order by e.mst").fetchall()
        arts = defaultdict(list)
        ids = [p[0] for p in pairs] + [p[5] for p in pairs]
        for lid, aid, key, content, h in conn.execute(
                "select law_id, id, article_key, content, content_hash from articles where law_id = any(%s) and not is_addendum "
                "order by law_id, article_key", (ids,)):
            arts[lid].append((aid, key, content, h))
        cases, changed_ids = [], {}
        for cid, cmst, name, auth, sid, eid, emst in pairs:
            cur = {k: (a, c, h) for a, k, c, h in arts[cid]}
            ch = [(cur[k][0], k, c) for a, k, c, h in arts[eid] if k in cur and cur[k][2] != h and not k.startswith("tbl:")]
            if not ch:
                continue
            for aid, k, _ in ch:
                changed_ids[aid] = (sid, k)
            cases.append({"cur": {"mst": cmst, "name": name, "authority": auth or "", "source_id": sid,
                                  "articles": [[k, c] for _, k, c, _ in arts[cid]]},
                          "ef": {"mst": emst, "articles": [[k, c] for _, k, c, _ in arts[eid]]},
                          "changed": [{"id": aid, "key": k, "new": c} for aid, k, c in ch]})
        print(f"법령 짝 {len(pairs):,}, 바뀐 조문이 있는 짝 {len(cases):,}, 바뀐 조문 {len(changed_ids):,} {time.time() - t0:.0f}초", flush=True)

        aids = list(changed_ids)
        rels = defaultdict(lambda: defaultdict(list))
        specs = {
            "outDeleg": ("join articles oa on oa.id = r.dst_article_id join laws ol on ol.id = oa.law_id", "r.src_article_id = any(%s) and r.type = '위임'", "r.src_article_id"),
            "inCites": ("join articles oa on oa.id = r.src_article_id join laws ol on ol.id = oa.law_id", "r.dst_article_id = any(%s) and r.type in ('인용', '특례')", "r.dst_article_id"),
            "outConcept": ("join articles oa on oa.id = r.dst_article_id join laws ol on ol.id = oa.law_id", "r.src_article_id = any(%s) and r.type = '개념차용'", "r.src_article_id"),
            "inConcept": ("join articles oa on oa.id = r.src_article_id join laws ol on ol.id = oa.law_id", "r.dst_article_id = any(%s) and r.type = '개념차용'", "r.dst_article_id"),
        }
        for name_, (join, cond, side) in specs.items():
            for rid, typ, sp, dp, dt, ev, os_, osid, oname, okey, jo, br, title, me in conn.execute(
                    REL.format(join=join, cond=cond, side=side), (aids,)):
                rels[me][name_].append({"id": rid, "type": typ, "src_part": sp, "dst_part": dp, "dst_text": dt, "evidence": ev,
                                        "other": {"source": os_, "source_id": osid, "law": oname, "key": okey, "jo": jo, "br": br, "title": title}})
        # 들어오는 관계의 출발 조문이 같은 시행예정 개정에서 함께 바뀌었는지(점검 표시 적중 판단용)
        co = {f"{sid}|{k}" for sid, k in changed_ids.values()}
        for c in cases:
            for x in c["changed"]:
                x["rels"] = rels.get(x["id"], {})
    with gzip.open(OUT, "wt", encoding="utf-8") as f:
        json.dump({"cases": cases, "co_changed": sorted(co)}, f, ensure_ascii=False)
    print(f"저장 {OUT} {time.time() - t0:.0f}초")


if __name__ == "__main__":
    main()
