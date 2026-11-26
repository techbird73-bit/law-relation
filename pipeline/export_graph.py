# 법령 체계(법률·시행령·시행규칙) 하나의 조문과 관계를 관계 그래프 화면용 JSON으로 뽑는 스크립트. 자치법규 상대는 조문마다 한 묶음으로 접는다
import argparse
import json
from collections import defaultdict
from pathlib import Path

import lawapi
from export_excel import jo_label, system_members

OUT_DIR = lawapi.PROJECT_ROOT / "data" / "exports"
SNIP_OWN, SNIP_OTHER = 700, 260  # 본문 미리보기 글자 수(우리 조문, 상대 조문)

REL_SQL = """
select a.id, r.type, r.scope, r.granularity, r.necessity, r.method, r.dst_note, r.dst_text,
       coalesce(r.rationale, r.evidence), {incoming},
       oa.id, oa.article_key, oa.jo_no, oa.jo_branch, oa.title, left(oa.content, {snip}), length(oa.content) > {snip},
       ol.id, ol.name, ol.source, ol.authority, ol.kind, ol.source_id
from relations r
join articles a on a.id = r.{mine}
left join articles oa on oa.id = r.{other}
left join laws ol on ol.id = {other_law}
where a.law_id = any(%s)
"""
# 다른 문서의 조문이 이 법령을 개칭 전 옛 이름으로 적어 법령 단위로만 걸린 관계. 가상 조문 '옛 이름 인용'에 붙인다(web/lib/graph.ts의 OLD_NAME_SQL과 같다)
OLD_NAME_SQL = """
select -r.dst_law_id, r.type, r.scope, r.granularity, r.necessity, r.method, r.dst_note, r.dst_text,
       coalesce(r.rationale, r.evidence), true,
       oa.id, oa.article_key, oa.jo_no, oa.jo_branch, oa.title, left(oa.content, {snip}), length(oa.content) > {snip},
       ol.id, ol.name, ol.source, ol.authority, ol.kind, ol.source_id
from relations r
join articles oa on oa.id = r.src_article_id
join laws ol on ol.id = oa.law_id
where r.dst_article_id is null and r.dst_note = '개칭 전 이름' and r.dst_law_id = any(%s) and not (oa.law_id = any(%s))
"""
OLD_NAME_KEY = "oldname"
OLD_NAME_ART = {"label": "옛 이름 인용", "title": "정비 확인 대상",
                "text": "다른 법령·행정규칙·자치법규의 조문이 이 법령을 이름이 바뀌기 전의 옛 이름으로 적고 있습니다. "
                        "대개 '다른 법령과의 관계' 조항에 따라 새 이름으로 읽히지만, 가리키던 제도나 조문 번호가 바뀌었으면 "
                        "그대로 읽히지 않으니 정비가 필요한지 살펴야 합니다. 조문 번호가 바뀌었을 수 있어 법령 단위로 이었습니다."}
COLS = ("mine", "type", "scope", "granularity", "necessity", "method", "note", "dst_text", "evidence", "incoming",
        "o_id", "o_key", "o_jo", "o_branch", "o_title", "o_text", "o_cut", "o_law", "o_name", "o_source", "o_authority", "o_kind", "o_sid")


SNIP_PENDING = 1500  # 시행예정 본문 미리보기 글자 수
# 같은 법령(법령ID)의 시행예정본 조문 중 현행과 내용 지문값이 다른 것. 둘 다 삭제인 조문은 뺀다. web/lib/graph.ts의 PENDING_SQL과 같다
# 2026-11-20 점검: 법제처 시행예정 목록에는 낡은 판도 남는다. ① 시행일이 지난 판(이미 시행됐거나 새 판에 밀림) ② 같은 시행일에 더 늦게
# 공포된 판이 있는 옛 판 ③ 현행보다 먼저 공포된 판에서, 그 판 공포 뒤 현행에서 다시 바뀐 조문(그 판 본문에 뒤 개정이 빠져 있다)은 뺀다
PENDING_SQL = """
select h.id, p.effective_at::text, e.article_key, e.jo_no, e.jo_branch, e.title, left(e.content, %(snip)s),
       length(e.content) > %(snip)s, e.is_deleted
from laws h
join laws p on p.source = 'law' and p.status = '시행예정' and p.source_id = h.source_id
  and p.effective_at >= (now() at time zone 'Asia/Seoul')::date
  and not exists (select 1 from laws q where q.source = 'law' and q.status = '시행예정' and q.source_id = p.source_id
                  and q.effective_at = p.effective_at and q.promulgated_at > p.promulgated_at)
join articles e on e.law_id = p.id and not e.is_addendum and e.article_key not like 'tbl:%%'
left join articles c on c.law_id = h.id and c.article_key = e.article_key and not c.is_addendum
where h.id = any(%(ids)s) and c.content_hash is distinct from e.content_hash and not (coalesce(c.is_deleted, true) and e.is_deleted)
  and (p.promulgated_at >= h.promulgated_at or c.effective_at is null or c.effective_at <= p.promulgated_at)
order by p.effective_at, e.article_key
"""


def pending_changes(conn, law_ids, arts) -> tuple[dict, list]:
    """시행예정 내용. 현행 조문이 바뀌거나 없어지면 그 조문에(pending), 새로 생기는 조문은 따로(pending_new) 둔다."""
    pending, new = defaultdict(list), []
    for law_id, eff, key, jo, br, title, text, cut, deleted in conn.execute(PENDING_SQL, {"snip": SNIP_PENDING, "ids": law_ids}).fetchall():
        item = {"eff": eff, "text": text or "", **({"cut": True} if cut else {}), **({"deleted": True} if deleted else {})}
        if (law_id, key) in arts:
            pending[f"a:{law_id}:{key}"].append(item)
        elif not deleted:
            new.append({"law": law_id, "key": key, "label": label(key, jo, br), "title": title or "", **item})
    return dict(pending), new


def label(key, jo, branch) -> str:
    return jo_label(jo, branch or 0, key or "", False)


def relation_kind(r) -> str:
    """화면의 관계 종류. 방향이 있는 관계는 이 조문 쪽에서 본 이름."""
    t = r["type"]
    if t == "인용":
        return ("내부 " if r["scope"] == "내부" else "") + ("피인용" if r["incoming"] else "인용")
    if t == "위임":
        return "상위 위임" if r["incoming"] else "위임"
    if t == "특례":
        return "특례" if r["incoming"] else "특례(예외를 둠)"
    if t == "개념차용":  # 이 조문이 다른 법의 개념을 씀 / 다른 조문이 이 조문의 개념을 씀
        return "개념차용됨" if r["incoming"] else "개념차용"
    return t  # 유사제도·유사규정·동반개정이력


def build(conn, name: str) -> dict:
    members = system_members(conn, name)
    law_ids = [m[0] for m in members]
    own_auth = dict(conn.execute("select id, authority from laws where id = any(%s)", (law_ids,)).fetchall())
    laws = {m[0]: {"id": m[0], "name": m[1], "own": True, "source": m[3], "authority": own_auth.get(m[0]) or ""} for m in members}
    arts = {}
    for law_id, key, jo, br, title, content, deleted in conn.execute(
            "select law_id, article_key, jo_no, jo_branch, title, content, is_deleted from articles "
            "where law_id = any(%s) and not is_addendum order by law_id, article_key", (law_ids,)).fetchall():
        if deleted:
            continue
        arts[(law_id, key)] = {"law": law_id, "key": key, "label": label(key, jo, br), "title": title or "",
                               "text": (content or "")[:SNIP_OWN]}
        if len(content or "") > SNIP_OWN:
            arts[(law_id, key)]["cut"] = True  # 미리보기로 잘림. 화면은 이것이 있을 때만 전문을 받는다
    id_of = {}
    for aid, law_id, key in conn.execute("select id, law_id, article_key from articles where law_id = any(%s)", (law_ids,)).fetchall():
        id_of[aid] = (law_id, key)
    rows = []
    for incoming, mine, other, other_law in (("false", "src_article_id", "dst_article_id", "coalesce(oa.law_id, r.dst_law_id)"),
                                             ("true", "dst_article_id", "src_article_id", "oa.law_id")):
        sql = REL_SQL.format(incoming=incoming, mine=mine, other=other, other_law=other_law, snip=SNIP_OTHER)
        rows += [dict(zip(COLS, t)) for t in conn.execute(sql, (law_ids,)).fetchall()]
    old_rows = [dict(zip(COLS, t)) for t in conn.execute(OLD_NAME_SQL.format(snip=SNIP_OTHER), (law_ids, law_ids)).fetchall()]
    if old_rows:  # 관계가 있을 때만 목록 맨 위에 '옛 이름 인용'을 둔다
        top = {}
        for law_id in law_ids:
            if any(r["mine"] == -law_id for r in old_rows):
                id_of[-law_id] = (law_id, OLD_NAME_KEY)
                top[(law_id, OLD_NAME_KEY)] = {"law": law_id, "key": OLD_NAME_KEY, **OLD_NAME_ART}
        arts = {**top, **arts}
        rows += old_rows
    others, edges = {}, []
    ordin = defaultdict(lambda: {"count": 0, "docs": set(), "orgs": {}, "examples": []})
    ordin_docs = set()  # 서로 다른 자치법규 문서(웹 graph.ts와 같다)
    for r in rows:
        own = id_of.get(r["mine"])
        if own not in arts:
            continue
        kind = relation_kind(r)
        if r["o_source"] == "ordin":  # 자치법규는 조문마다 한 묶음(표준조례 묶음 방침)
            b = ordin[(own, kind)]
            b["count"] += 1
            if r["o_law"] is not None:
                b["docs"].add(r["o_law"])
                ordin_docs.add(r["o_law"])
            # 지자체마다 이어진 조례 조문 하나를 기억해 화면에서 그 본문을 열 수 있게 한다
            b["orgs"].setdefault(r["o_authority"], [r["o_law"], r["o_key"], f"{r['o_name']} {label(r['o_key'], r['o_jo'], r['o_branch'])}"] if r["o_key"] else None)
            if len(b["examples"]) < 6:
                b["examples"].append(f"{r['o_name']} {label(r['o_key'], r['o_jo'], r['o_branch'])}")
            continue
        if r["o_law"] is None:
            target = None
        elif r["o_law"] in laws and laws[r["o_law"]]["own"] and r["o_key"]:
            target = f"a:{r['o_law']}:{r['o_key']}"
        elif r["o_key"]:
            target = f"o:{r['o_id']}"
            others.setdefault(target, {"law": r["o_law"], "key": r["o_key"], "label": label(r["o_key"], r["o_jo"], r["o_branch"]),
                                       "title": r["o_title"] or "", "text": r["o_text"] or "",
                                       **({"cut": True} if r["o_cut"] else {})})
        else:
            target = f"l:{r['o_law']}"  # 법령 단위 관계
        if r["o_law"] is not None and r["o_law"] not in laws:
            laws[r["o_law"]] = {"id": r["o_law"], "name": r["o_name"], "own": False, "source": r["o_source"],
                                "authority": r["o_authority"], "kind": r["o_kind"], "sid": r["o_sid"]}  # sid: 행정규칙·자치법규 관계도 주소
        edges.append({"from": f"a:{own[0]}:{own[1]}", "to": target, "kind": kind, "necessity": r["necessity"],
                      "method": r["method"], "note": r["note"], "text": r["dst_text"],
                      "evidence": (r["evidence"] or "")[:400]})  # 웹 graph.ts와 같게(DB 최대 300자)
    bundles = [{"from": f"a:{own[0]}:{own[1]}", "kind": kind, "count": b["count"], "docs": len(b["docs"]), "orgs": len(b["orgs"]),
                "examples": b["examples"], "org_names": sorted(b["orgs"], key=str)[:40],
                "org_refs": [b["orgs"][o] for o in sorted(b["orgs"], key=str)[:40]]} for (own, kind), b in ordin.items()]
    pending, pending_new = pending_changes(conn, law_ids, arts)
    return {"system": name, "cut_marked": True, "laws": list(laws.values()),
            "articles": {f"a:{k[0]}:{k[1]}": v for k, v in arts.items()}, "others": others,
            "edges": edges, "ordin_bundles": bundles, "ordin_docs": len(ordin_docs), "pending": pending, "pending_new": pending_new}


TEMPLATE = lawapi.PROJECT_ROOT / "web" / "prototype" / "relation-graph.html"


def render_page(data: dict, path: Path) -> None:
    """시제품 템플릿에 데이터를 넣어 페이지 하나로 만든다. JSON 안의 '</'는 스크립트가 일찍 끝나지 않게 바꾼다."""
    html = TEMPLATE.read_text(encoding="utf-8")
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = html.replace("__TITLE__", f"{data['system']} 관계도").replace("__DATA__", payload)
    path.write_text(html, encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description="관계 그래프 화면용 JSON 내보내기")
    ap.add_argument("--law", default="주민등록법")
    ap.add_argument("--out", default="")
    ap.add_argument("--html", default="", help="이 경로에 시제품 페이지도 만든다")
    args = ap.parse_args()
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        data = build(conn, args.law)
    out = Path(args.out) if args.out else OUT_DIR / f"{args.law}_graph.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    from collections import Counter
    print(f"법령 {len(data['laws'])}, 우리 조문 {len(data['articles'])}, 상대 조문 {len(data['others'])}, "
          f"관계 {len(data['edges'])}, 자치법규 묶음 {len(data['ordin_bundles'])}, 크기 {out.stat().st_size / 1e6:.2f}MB")
    print(Counter(e["kind"] for e in data["edges"]).most_common())
    if args.html:
        render_page(data, Path(args.html))
        print("페이지:", args.html, f"{Path(args.html).stat().st_size / 1e6:.2f}MB")


if __name__ == "__main__":
    main()
