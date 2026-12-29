# 매일 바뀐 법령·행정규칙·자치법규·시행예정 법령만 DB에 반영하고, 관계를 옮기거나 다시 계산하고, 관계도 캐시를 고치는 증분 갱신 스크립트
import argparse
import gzip
import json
import re
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import lawapi
import parse_admrul
import parse_law
import parse_ordin
from collect_raw import body_key, load_manifest, save_manifest
from load_db import ARTICLE_COLS, article_rows, law_row
from parse_tables import extract_tables

SOURCES = ("law", "admrul", "ordin")
PARSERS = {"law": parse_law.parse_law, "eflaw": parse_law.parse_law,
           "admrul": parse_admrul.parse_admrul, "ordin": parse_ordin.parse_ordin}
RECOMPUTED = ["인용", "특례", "위임"]   # 새 판 원문(위임은 위임법령 원본)에서 다시 계산하는 관계
JUDGED = ["유사제도", "유사규정"]        # 두 조문을 맞대어 판정한 관계. 한쪽 조문이 없어지면 버린다
MAX_NET_LOSS = 0.02                      # 하루에 현행본이 이 비율(또는 50건)보다 많이 줄면 목록이 덜 받아진 것으로 보고 멈춘다
AI_CAP = 20.0                            # 월 AI 사용 상한(달러, 2026-11-19 사용자 결정)
GENERIC_MIN = 300                        # 개념차용: 같은 용어가 이만큼 넘게 쓰이면 일반 용어로 보고 필요도 '하'
SUB = re.compile(r"\s*시행(령|규칙)$")
KST = timezone(timedelta(hours=9))


def log(*a):
    print(datetime.now(KST).strftime("%H:%M:%S"), *a, flush=True)


def list_status(source: str, item: dict) -> str:
    """목록 항목의 상태. 행정규칙 목록에는 연혁(옛 판)도 들어 있다."""
    return "연혁" if source == "admrul" and item.get("현행연혁구분") == "연혁" else "현행"


def plan(source: str, items: list[dict], db_rows: list[tuple]) -> dict:
    """오늘 목록과 DB를 맞대어 할 일을 정한다. db_rows: (id, source_id, mst, status).
    insert: 새로 넣을 목록 항목 / delete: 목록에서 사라진 판의 laws.id / to_history: 현행→연혁으로 바뀐 판의 id /
    retired: 현행에서 물러난 판 {id: source_id} (delete·to_history 가운데 현행이던 것)."""
    by_mst = {lawapi.version_keys(source, i)[1]: i for i in items}
    db = {mst: (i, sid, st) for i, sid, mst, st in db_rows}
    out = {"insert": [by_mst[m] for m in by_mst if m not in db],
           "delete": [db[m][0] for m in db if m not in by_mst],
           "to_history": [db[m][0] for m in db if m in by_mst and db[m][2] == "현행" and list_status(source, by_mst[m]) == "연혁"],
           "retired": {}}
    for m, (i, sid, st) in db.items():
        if st == "현행" and (m not in by_mst or list_status(source, by_mst[m]) == "연혁"):
            out["retired"][i] = sid
    return out


def drop_unfetched(p: dict, source: str, missing: list[dict], db_rows: list[tuple]) -> None:
    """본문을 못 받은 새 판은 넣지 않고, 같은 문서ID의 옛 판도 그대로 둔다(다음 날 다시 시도)."""
    sids = {lawapi.version_keys(source, i)[0] for i in missing}
    keep = {i for i, sid, _, _ in db_rows if sid in sids}
    miss = {id(i) for i in missing}
    p["insert"] = [i for i in p["insert"] if id(i) not in miss]
    p["delete"] = [i for i in p["delete"] if i not in keep]
    p["to_history"] = [i for i in p["to_history"] if i not in keep]
    p["retired"] = {i: s for i, s in p["retired"].items() if i not in keep}


def check_sane(source: str, p: dict, n_current: int) -> None:
    """현행본이 무더기로 사라지면(목록 받기 실패 등) 지우지 않고 멈춘다. 개정은 물러남과 새 판이 짝을 이뤄 순감소가 없다."""
    added = sum(1 for i in p["insert"] if list_status(source, i) == "현행")
    loss = len(p["retired"]) - added
    if loss > max(50, n_current * MAX_NET_LOSS):
        raise SystemExit(f"[{source}] 현행본이 하루에 {loss:,}건 줄어든다(현행 {n_current:,}). 목록이 덜 받아진 것으로 보고 멈춘다")


def parse_item(source: str, item: dict, storage, bad: list | None = None):
    """(파싱 결과, 별표 목록). 본문이 없거나 기본정보가 없는 본문이면 None.
    기본정보가 없는 본문은 그 저장 경로를 bad에 담는다(목록 파일에서 빼서 다음 수집 때 다시 받게)."""
    key = body_key(source, item)
    if not storage.exists(key):
        return None
    xml = gzip.decompress(storage.get(key)).decode("utf-8")
    try:
        lawapi.check_body(source, lawapi.parse_checked(xml))
    except lawapi.LawApiUnavailable as e:
        # 수집 단계 검사가 생기기 전에 저장된 본문(2026-11-27 행정규칙). 하루치 갱신 전체를 멈추지 않고 이 판만 미룬다
        log(f"[{source}] 본문 이상, 다음에 다시 받음: {key} ({e})")
        if bad is not None:
            bad.append(key)
        return None
    parsed = PARSERS[source](xml)
    parsed["law"]["MST"] = lawapi.version_keys(source, item)[1]
    # 제개정구분은 목록 값을 쓴다(자치법규 본문은 다른 항목에 다르게 적혀 있다)
    parsed["law"]["제개정구분"] = item.get("제개정구분명") or parsed["law"].get("제개정구분", "")
    if source == "ordin":
        parsed["law"]["법종구분"] = item.get("자치법규종류", "")
    tables = extract_tables(xml) if source in ("law", "admrul") else []
    return parsed, tables


def forget_bodies(storage, source: str, keys: list[str], dry_run: bool, stats: Counter) -> None:
    """이상한 본문을 목록 파일(manifest)에서 빼서 다음 수집 때 다시 받게 한다."""
    if not keys:
        return
    stats[f"{source} 본문 이상(다시 받음)"] += len(keys)
    if dry_run:
        return
    done = load_manifest(storage, source)
    save_manifest(storage, source, done - set(keys))


def insert_doc(cur, source: str, parsed: dict, tables: list[dict], status: str) -> int:
    """laws 한 행과 그 조문·부칙·별표를 넣고 laws.id를 돌려준다. 시행예정(eflaw)은 source='law'로 넣는다."""
    row = law_row(source, parsed, status) | ({"source": "law"} if source == "eflaw" else {})
    cols = list(row)
    law_id = cur.execute(
        f"insert into laws ({', '.join(cols)}) values ({', '.join('%(' + c + ')s' for c in cols)}) "
        "on conflict (source, mst) do update set " + ", ".join(f"{c} = excluded.{c}" for c in cols[3:]) +
        ", fetched_at = now() returning id", row).fetchone()[0]
    cur.execute("delete from articles where law_id = %s", (law_id,))
    with cur.copy(f"copy articles ({', '.join(ARTICLE_COLS)}) from stdin") as cp:
        for r in article_rows(law_id, parsed):
            cp.write_row(r)
        for t in tables:
            cp.write_row((law_id, t["article_key"], None, 0, t["제목"] or None, None, t["본문"], None,
                          False, False, None, None, parse_law.content_hash(t["본문"])))
    return law_id


def affected_systems(cur, law_ids: list[int]) -> set[str]:
    """이 법령들의 조문과 관계로 이어진 현행 법령(법률·시행령·시행규칙)의 체계 이름. 관계도 캐시를 다시 만들 대상이다."""
    if not law_ids:
        return set()
    rows = cur.execute(
        "with na as (select id from articles where law_id = any(%s)) "
        "select distinct l.name from ("
        " select a.law_id from relations r join articles a on a.id = r.dst_article_id where r.src_article_id in (select id from na)"
        " union select r.dst_law_id from relations r where r.src_article_id in (select id from na) and r.dst_law_id is not null"
        " union select a.law_id from relations r join articles a on a.id = r.src_article_id where r.dst_article_id in (select id from na)"
        " union select unnest(%s::bigint[])) x(law_id) join laws l on l.id = x.law_id where l.source = 'law'",
        (law_ids, law_ids)).fetchall()
    return {SUB.sub("", n) for (n,) in rows}


def repoint(cur, retired: dict[int, tuple[str, str]], new_by_sid: dict[tuple[str, str], int], stats: Counter) -> None:
    """물러난 판(retired: id → (source, source_id))을 가리키던 관계를 같은 문서ID 새 판의 같은 조문으로 옮긴다.
    옛 판에서 나가던 관계 중 다시 계산할 것(인용·특례·위임, 내용이 바뀐 조문의 개념차용)은 지운다."""
    cur.execute("create temp table lmap (old_law bigint primary key, new_law bigint) on commit drop")
    with cur.copy("copy lmap from stdin") as cp:
        for old, key in retired.items():
            cp.write_row((old, new_by_sid.get(key)))
    cur.execute("create temp table amap on commit drop as "
                "select o.id old_id, n.id new_id, m.new_law, coalesce(o.content_hash = n.content_hash, false) same "
                "from lmap m join articles o on o.law_id = m.old_law "
                "left join articles n on n.law_id = m.new_law and n.article_key = o.article_key")
    cur.execute("create index on amap (old_id)")
    cur.execute("create index on amap (new_id)")
    cur.execute("analyze amap")

    def run(label, sql, *args):
        stats[label] += cur.execute(sql, args).rowcount

    # 옛 판에서 나가는 관계
    run("관계 지움: 옛 판에서 다시 계산할 것", "delete from relations r using amap m where r.src_article_id = m.old_id "
        "and (m.new_id is null or r.type = any(%s) or (r.type = '개념차용' and not m.same))", RECOMPUTED)
    run("관계 지움: 옛 판 부칙에서 나온 동반개정이력", "delete from relations r using lmap m "
        "where r.dst_law_id = m.old_law and r.type = '동반개정이력' and r.dst_article_id is null")
    run("관계 옮김: 원 조문", "update relations r set src_article_id = m.new_id from amap m where r.src_article_id = m.old_id")
    # 옛 판으로 들어오는 관계
    run("관계 지움: 판정 상대 조문 없어짐", "delete from relations r using amap m where r.dst_article_id = m.old_id "
        "and m.new_id is null and r.type = any(%s)", JUDGED)
    run("관계 옮김: 대상 조문", "update relations r set dst_article_id = m.new_id, dst_law_id = m.new_law "
        "from amap m where r.dst_article_id = m.old_id and m.new_id is not null")
    run("관계 옮김: 대상 조문 없어져 법령 단위로", "update relations r set dst_article_id = null, dst_law_id = m.new_law "
        "from amap m where r.dst_article_id = m.old_id and m.new_id is null and m.new_law is not null")
    run("관계 옮김: 법령 단위 대상", "update relations r set dst_law_id = m.new_law from lmap m "
        "where r.dst_law_id = m.old_law and r.dst_article_id is null and m.new_law is not null")
    # 새 판이 없는 폐지: 조문 인용은 '미수록'으로 남기고 나머지는 옛 판을 지울 때 함께 지워진다
    run("관계 남김: 폐지된 대상(미수록)", "update relations r set dst_article_id = null, dst_law_id = null, dst_note = '미수록' "
        "from amap m where r.dst_article_id = m.old_id and m.new_law is null and r.type in ('인용', '특례') and r.granularity = '조문'")
    run("관계 남김: 폐지된 대상(미수록)", "update relations r set dst_law_id = null, dst_note = '미수록' from lmap m "
        "where r.dst_law_id = m.old_law and r.dst_article_id is null and m.new_law is null "
        "and r.type in ('인용', '특례') and r.granularity = '조문'")
    # 연혁으로 남는 판(행정규칙)은 행이 지워지지 않으므로 남은 관계를 직접 지운다
    run("관계 지움: 연혁이 된 판", "delete from relations r using amap m where r.src_article_id = m.old_id")
    run("관계 지움: 연혁이 된 판", "delete from relations r using amap m where r.dst_article_id = m.old_id")
    run("관계 지움: 연혁이 된 판", "delete from relations r using lmap m where r.dst_law_id = m.old_law and r.dst_article_id is null")


def catalog(cur):
    """기존 build 함수가 쓰는 가벼운 문서 목록(이름·약칭·소관·MST)과 (source, MST) → 조문 열쇠 목록. 현행만."""
    laws = cur.execute("select id, source, source_id, mst, name, short_name, authority from laws "
                       "where status = '현행' and source = any(%s)", (list(SOURCES),)).fetchall()
    keys = defaultdict(list)
    for law_id, key in cur.execute("select a.law_id, a.article_key from articles a join laws l on l.id = a.law_id "
                                   "where l.status = '현행' and l.source = any(%s)", (list(SOURCES),)):
        keys[law_id].append(key)
    docs, keysets = [], {}
    for law_id, source, sid, mst, name, short, auth in laws:
        docs.append((source, {"law": {"법령명": name, "약칭": short or "", "MST": mst, "법령ID": sid,
                                      "소관부처": auth or "", "현행여부": "Y"}, "articles": [], "addenda": []}))
        keysets[(source, mst)] = sorted(keys.get(law_id, []))
    return docs, keysets


REL_COLS = ("src_source", "src_mst", "src_key", "dst_source", "dst_mst", "dst_key", "dst_text", "type", "scope",
            "granularity", "mutatis", "src_part", "dst_part", "method", "evidence", "dst_note")


def insert_rows(cur, rows: list[dict], method: str) -> int:
    """build 함수가 내는 행(src=[source, MST, 열쇠], dst=[source, MST])을 DB id로 바꿔 넣는다."""
    cur.execute(f"create temp table if not exists newrel ({', '.join(c + (' boolean' if c == 'mutatis' else ' text') for c in REL_COLS)}) on commit drop")
    cur.execute("truncate newrel")
    with cur.copy(f"copy newrel ({', '.join(REL_COLS)}) from stdin") as cp:
        for r in rows:
            dst = r.get("dst") or [None, None]
            cp.write_row((r["src"][0], r["src"][1], r["src"][2], dst[0], dst[1], r.get("dst_key"), r.get("dst_text"),
                          r["type"], r["scope"], r["granularity"], r["mutatis"], r.get("src_part") or None,
                          r.get("dst_part") or None, method, r.get("evidence"), r.get("dst_note")))
    return cur.execute(
        "insert into relations (src_article_id, dst_article_id, dst_law_id, dst_text, type, scope, granularity, mutatis, "
        "src_part, dst_part, method, evidence, dst_note) "
        "select sa.id, da.id, dl.id, n.dst_text, n.type, n.scope, n.granularity, n.mutatis, n.src_part, n.dst_part, "
        "n.method, n.evidence, n.dst_note from newrel n "
        "join laws sl on sl.source = n.src_source and sl.mst = n.src_mst "
        "join articles sa on sa.law_id = sl.id and sa.article_key = n.src_key "
        "left join laws dl on dl.source = n.dst_source and dl.mst = n.dst_mst "
        "left join articles da on da.law_id = dl.id and da.article_key = n.dst_key").rowcount


def rule_relations(cur, targets: list[tuple[str, dict]], storage, stats: Counter) -> list[dict] | None:
    """새 판의 인용·특례, 새 법령 판의 위임(위임법령 원본)·동반개정이력(부칙)을 기존 함수로 계산해 넣는다.
    반환: 읽어 둔 현행 법령 부칙(정비 목록에서 다시 쓴다). 새 판이 없으면 None."""
    import build_coamend
    import build_delegations
    import build_relations
    if not targets:
        return None
    import build_aliases
    law_docs = build_aliases.law_docs(cur)
    build_relations.RENAMED = build_aliases.renamed_from_db(cur, law_docs)  # 개칭 전 옛 이름으로 인용한 것도 잇는다(7-1)
    stats["개칭 별칭"] = len(build_relations.RENAMED)
    docs, keysets = catalog(cur)
    unresolved = Counter()
    rows = list(build_relations.build(docs, stats, unresolved, targets=targets, keysets=keysets))
    stats["넣음: 인용·특례"] += insert_rows(cur, rows, "규칙")

    laws = [d for s, d in targets if s == "law"]
    raws = []
    for d in laws:
        key = f"delegated/{d['law']['법령ID']}/{d['law']['MST']}.xml.gz"
        if storage.exists(key):
            raws.append(gzip.decompress(storage.get(key)).decode("utf-8"))
        else:
            stats["위임법령 원본 없음"] += 1
    rows, _ = build_delegations.build(raws, docs, stats, Counter(), keysets=keysets)
    stats["넣음: 위임"] += insert_rows(cur, rows, "API")

    law_keys = {mst: keys for (s, mst), keys in keysets.items() if s == "law"}
    rows = list(build_coamend.build(docs, stats, targets=[("law", d) for d in laws], keysets=law_keys))
    stats["넣음: 동반개정이력"] += insert_rows(cur, rows, "규칙")
    return law_docs


# ── AI 사용액(월 상한) ──────────────────────────────────────────────────────────────
def spend_get(conn, month: str) -> float:
    row = conn.execute("select cursor from job_checkpoints where job = 'ai_spend'").fetchone()
    return float((row[0] or {}).get(month, 0)) if row else 0.0


def spend_add(conn, month: str, amount: float) -> None:
    """본 트랜잭션과 따로(자동 커밋 연결로) 적는다. 갱신이 실패해 되돌려져도 쓴 돈은 남아야 한다."""
    conn.execute("insert into job_checkpoints (job, cursor, status) values ('ai_spend', jsonb_build_object(%s::text, %s::float8), '기록') "
                 "on conflict (job) do update set cursor = coalesce(job_checkpoints.cursor, '{}'::jsonb) || "
                 "jsonb_build_object(%s::text, coalesce((job_checkpoints.cursor->>%s)::float8, 0) + %s::float8), updated_at = now()",
                 (month, amount, month, month, amount))


def queue_get(conn) -> list[int]:
    row = conn.execute("select cursor from job_checkpoints where job = 'concept_queue'").fetchone()
    return list((row[0] or {}).get("ids", [])) if row else []


def queue_set(conn, ids: list[int]) -> None:
    conn.execute("insert into job_checkpoints (job, cursor, status) values ('concept_queue', %s, '대기') "
                 "on conflict (job) do update set cursor = excluded.cursor, updated_at = now()",
                 (json.dumps({"ids": ids}),))


def concept_relations(conn, side, new_ids: list[int], stats: Counter, cap: float, use_ai: bool) -> None:
    """내용이 바뀌었거나 새로 생긴 법령·행정규칙 조문에서 개념차용을 AI로 뽑아 넣는다. 상한에 닿으면 남은 조문을 다음으로 미룬다.
    conn은 본 트랜잭션, side는 사용액·대기열을 적는 자동 커밋 연결."""
    import concept_borrow as cb
    import judge_batch as jb
    queued = queue_get(side)
    rows = conn.execute(
        "select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content, l.source from articles a join laws l on l.id = a.law_id "
        "where l.status = '현행' and l.source in ('law', 'admrul') "
        "and (a.law_id = any(%s) or a.id = any(%s)) and not a.is_addendum and not a.is_deleted "
        "and a.article_key not like 'tbl:%%' and length(a.content) > 80 "
        "and not exists (select 1 from amap m where m.new_id = a.id and m.same) order by a.id",
        (new_ids, queued)).fetchall()
    todo = [{"id": r[0], "law": r[1], "label": cb.jo_label(r[2], r[3]), "title": r[4], "content": r[5], "source": r[6]} for r in rows]
    stats["개념차용 물을 조문"] = len(todo)
    if not todo:
        queue_set(side, [])
        return
    if not use_ai:
        queue_set(side, [a["id"] for a in todo])
        stats["개념차용 미룸(AI 끔)"] = len(todo)
        return
    month = datetime.now(KST).strftime("%Y-%m")
    client = jb.client().with_options(max_retries=4)

    def ask(a):
        cb.set_source(a["source"])  # 행정규칙은 지침 덧붙임이 다르다(같은 실행 안에서 출처별로 나눠 부른다)
        try:
            r = client.messages.create(**cb.full_params(cb.article_text(a)))
        except Exception as e:  # API 장애는 그 조문만 다음으로 미룬다
            return a, None, 0.0, str(e)
        cost = (r.usage.input_tokens * jb.PRICE[0] + r.usage.output_tokens * jb.PRICE[1]) / 1e6
        try:
            items = json.loads(next((x.text for x in r.content if x.type == "text"), ""))["항목"]
        except (json.JSONDecodeError, KeyError, TypeError):
            items = []
        return a, items, cost, None

    got, left, spent = [], [], spend_get(side, month)
    for source in ("law", "admrul"):
        part = [a for a in todo if a["source"] == source]
        for s in range(0, len(part), 40):
            chunk = part[s:s + 40]
            if spent >= cap:
                left += [a["id"] for a in chunk]
                continue
            with ThreadPoolExecutor(4) as ex:
                res = list(ex.map(ask, chunk))
            cost = sum(c for _, _, c, _ in res)
            spent += cost
            spend_add(side, month, cost)
            for a, items, _, err in res:
                if err:
                    left.append(a["id"])
                    stats["개념차용 AI 오류"] += 1
                else:
                    got += [{"src": {k: a[k] for k in ("id", "law", "label", "title")}, **it} for it in items]
    cb.set_source("law")
    queue_set(side, left)
    stats["개념차용 미룸(상한·오류)"] = len(left)
    stats["AI 이번 달 사용액(달러)"] = round(spent, 4)

    items = cb.new_items(got, conn)
    terms = list({it["용어"] for it in items})
    used = dict(conn.execute("select dst_text, count(*) from relations where type = '개념차용' and dst_text = any(%s) "
                             "group by 1", (terms,)).fetchall()) if terms else {}
    rows = cb.rows_from_items(conn, items, lambda it: used.get(it["용어"], 0) >= GENERIC_MIN)
    with conn.cursor() as cur, cur.copy("copy relations (src_article_id, dst_article_id, dst_law_id, dst_text, type, scope, "
                                        "granularity, method, necessity, rationale, dst_note) from stdin") as cp:
        for s, d, dl, term, nec, why in rows:
            cp.write_row((s, d, dl, term, "개념차용", "외부", "조문" if d else "법령", "LLM", nec, why, "조문 추정" if d else None))
    stats["넣음: 개념차용"] += len(rows)


CACHE_WORKERS = 3  # 2026-11-20: 캐시 590개를 연결 하나로 차례로 만드느라 59분 걸렸다. DB만 쓰니 법제처 제한과 무관


def rebuild_caches(names: set[str], stats: Counter, workers: int = CACHE_WORKERS) -> None:
    """캐시가 있는 체계만 다시 만든다. 캐시가 없는 체계는 웹이 그때그때 만든다. 연결 workers개로 나눠 동시에 만든다."""
    import threading
    import psycopg
    from build_graph_cache import pack
    from export_graph import build
    db_url = lawapi.env("SUPABASE_DB_URL")
    with psycopg.connect(db_url, connect_timeout=15) as conn:
        cached = sorted(n for (n,) in conn.execute("select name from graph_cache where name = any(%s)", (sorted(names),)))
    lock, done = threading.Lock(), [0]

    def run(part: list[str]) -> None:
        with psycopg.connect(db_url, connect_timeout=15) as conn:
            conn.execute("set statement_timeout = 0")
            for name in part:
                data = build(conn, name)
                if not data["laws"]:
                    conn.execute("delete from graph_cache where name = %s", (name,))
                    key = "관계도 캐시 지움(현행 법령 없음)"
                else:
                    conn.execute("update graph_cache set data = %s, n_edges = %s, built_at = now() where name = %s",
                                 (pack(data), len(data["edges"]), name))
                    key = "관계도 캐시 다시 만듦"
                conn.commit()
                with lock:
                    stats[key] += 1
                    done[0] += 1
                    if done[0] % 20 == 0:
                        log(f"관계도 캐시 {done[0]}/{len(cached)}")

    with ThreadPoolExecutor(max(1, workers)) as ex:
        list(ex.map(run, [cached[i::workers] for i in range(workers)]))


def main(stats: Counter):
    ap = argparse.ArgumentParser(description="매일 증분 갱신")
    ap.add_argument("--list-date", default=datetime.now(KST).strftime("%Y%m%d"), help="쓸 목록 스냅숏 날짜(수집과 같게)")
    ap.add_argument("--storage", choices=["auto", "local", "supabase"], default="supabase")
    ap.add_argument("--dry-run", action="store_true", help="끝까지 계산하고 DB는 되돌린다(AI·캐시는 하지 않음)")
    ap.add_argument("--no-ai", action="store_true", help="개념차용 AI를 묻지 않고 대상 조문을 대기열에 둔다")
    ap.add_argument("--cap", type=float, default=AI_CAP, help="월 AI 사용 상한(달러)")
    args = ap.parse_args()
    import psycopg
    from storage import make_storage

    t0 = time.time()
    storage = make_storage(args.storage)
    lists = {}
    for s in SOURCES + ("eflaw",):
        key = f"list/{s}/{args.list_date}.json.gz"
        if not storage.exists(key):
            raise SystemExit(f"{key}가 없다. 수집(collect_raw.py)을 먼저 끝내야 한다")
        lists[s] = json.loads(gzip.decompress(storage.get(key)))

    db_url = lawapi.env("SUPABASE_DB_URL")
    with psycopg.connect(db_url, connect_timeout=15) as conn, psycopg.connect(db_url, connect_timeout=15, autocommit=True) as side:
        conn.execute("set statement_timeout = 0")
        cur = conn.cursor()
        plans, db_by_source, docs = {}, {}, []   # docs: (source, parsed, tables, status)
        for s in SOURCES:
            db_rows = cur.execute("select id, source_id, mst, status from laws where source = %s and status <> '시행예정'", (s,)).fetchall()
            p = plan(s, lists[s], db_rows)
            missing, bad = [], []
            with ThreadPoolExecutor(8) as ex:  # 저장소에서 하나씩 받으면 자치법규 600건에 6분 걸렸다
                parsed_all = list(ex.map(lambda it: parse_item(s, it, storage, bad), p["insert"]))
            forget_bodies(storage, s, bad, args.dry_run, stats)
            for item, got in zip(p["insert"], parsed_all):
                if got is None:
                    missing.append(item)
                else:
                    docs.append((s, got[0], got[1], list_status(s, item)))
            drop_unfetched(p, s, missing, db_rows)
            check_sane(s, p, sum(1 for r in db_rows if r[3] == "현행"))
            plans[s], db_by_source[s] = p, {r[0]: r for r in db_rows}
            stats[f"{s} 새 판"], stats[f"{s} 물러난 현행본"], stats[f"{s} 본문 없음(다음에)"] = len(p["insert"]), len(p["retired"]), len(missing)
            log(f"[{s}] 새 판 {len(p['insert']):,}, 물러난 현행본 {len(p['retired']):,}, 지울 판 {len(p['delete']):,}, "
                f"연혁으로 {len(p['to_history']):,}, 본문 없음 {len(missing):,}")

        retired = {i: (s, sid) for s in SOURCES for i, sid in plans[s]["retired"].items()}
        systems = affected_systems(cur, list(retired))  # 옛 판과 이어졌던 체계(지우기 전에 센다)

        new_ids, new_by_sid, targets = [], {}, []
        for s, parsed, tables, status in docs:
            law_id = insert_doc(cur, s, parsed, tables, status)
            if status == "현행":
                new_ids.append(law_id)
                new_by_sid[(s, parsed["law"]["법령ID"])] = law_id
                targets.append((s, dict(parsed, articles=parsed["articles"] + tables)))
        log(f"새 판 적재 {len(docs):,}")

        repoint(cur, retired, new_by_sid, stats)
        dead = [i for s in SOURCES for i in plans[s]["delete"]]
        stats["옛 판 지움"] = cur.execute("delete from laws where id = any(%s)", (dead,)).rowcount
        stats["연혁으로 바꿈"] = cur.execute("update laws set status = '연혁' where id = any(%s)",
                                         ([i for s in SOURCES for i in plans[s]["to_history"]],)).rowcount
        log("관계 옮기기·옛 판 지우기 끝")

        law_docs = rule_relations(cur, targets, storage, stats)
        log("규칙 관계 계산 끝")
        if not args.dry_run:
            concept_relations(conn, side, new_ids, stats, args.cap, not args.no_ai)
            log("개념차용 끝")

        # 시행예정 법령: 새 것을 넣고, 시행돼 목록에서 빠진 것을 지운다(관계는 없다)
        pend = dict(cur.execute("select mst, id from laws where source = 'law' and status = '시행예정'").fetchall())
        eitems = {lawapi.version_keys("eflaw", i)[1]: i for i in lists["eflaw"]}
        for mst, item in eitems.items():
            if mst not in pend:
                bad = []
                got = parse_item("eflaw", item, storage, bad)
                forget_bodies(storage, "eflaw", bad, args.dry_run, stats)
                if got:
                    insert_doc(cur, "eflaw", got[0], [], "시행예정")
                    stats["시행예정 넣음"] += 1
                    systems.add(SUB.sub("", got[0]["law"]["법령명"]))
        gone = [i for m, i in pend.items() if m not in eitems]
        for (n,) in cur.execute("select name from laws where id = any(%s)", (gone,)).fetchall():
            systems.add(SUB.sub("", n))
        stats["시행예정 지움"] = cur.execute("delete from laws where id = any(%s)", (gone,)).rowcount

        systems |= affected_systems(cur, new_ids)
        stats["영향받은 체계"] = len(systems)
        if args.dry_run:
            conn.rollback()
            log("시험 실행이라 DB를 되돌렸다")
        else:
            conn.commit()
            side.execute("insert into job_checkpoints (job, cursor, status) values ('daily_update', %s, '완료') "
                         "on conflict (job) do update set cursor = excluded.cursor, status = excluded.status, error = null, updated_at = now()",
                         (json.dumps({"list_date": args.list_date, **stats}, ensure_ascii=False),))
    if args.dry_run:
        stats["시험 실행"] = 1
    else:
        rebuild_caches(systems, stats)
        try:
            overview(stats)
        except Exception as e:  # 현황 집계가 실패해도 갱신은 끝난 것이다
            log(f"현황 집계 실패: {type(e).__name__}")
        old_name_list(args.list_date, law_docs, stats)
    stats["걸린 초"] = round(time.time() - t0)
    log(f"끝 {time.time() - t0:.0f}s")
    print(json.dumps(dict(stats), ensure_ascii=False, indent=1))


def old_name_list(list_date: str, law_docs: list[dict] | None, stats: Counter) -> None:
    """기관별 정비 대상 목록(옛 이름이 남은 조문)을 다시 만든다. 실패해도 갱신은 끝난 것이고 화면에는 전날 목록이 남는다."""
    t = time.time()
    try:
        import psycopg
        import old_names
        with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
            stats["옛 이름이 남은 조문"] = old_names.rebuild(conn, list_date, law_docs)
        log(f"옛 이름 목록 {stats['옛 이름이 남은 조문']:,}곳 {time.time() - t:.0f}s")
    except Exception as e:
        stats["옛 이름 목록 실패"] = 1
        log(f"옛 이름 목록 실패(전날 목록을 그대로 둔다): {type(e).__name__}")


def overview(stats: Counter) -> None:
    """DB 전체 관계 현황을 세어 stats에 남긴다(운영 대시보드용). 600만 행을 한 번 훑어 10~20초 걸려 화면에서 세지 않는다."""
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        rows = conn.execute("select type, count(*), count(*) filter (where dst_note = '미수록'), "
                            "count(*) filter (where dst_article_id is null) from relations group by 1").fetchall()
    for t, n, unlisted, whole in rows:
        stats[f"현황 관계: {t}"] = n
        stats["현황 관계 합계"] += n
        stats["현황 미수록"] += unlisted
        stats["현황 법령 단위 관계"] += whole


if __name__ == "__main__":
    import run_log
    started, run_stats = datetime.now(timezone.utc), Counter()
    try:
        main(run_stats)
    except BaseException as e:
        if not run_stats.get("시험 실행"):
            run_log.record("daily_update", started, "실패", dict(run_stats), f"{type(e).__name__}: {e}")
        raise
    if not run_stats.get("시험 실행"):
        run_log.record("daily_update", started, "완료", dict(run_stats))
