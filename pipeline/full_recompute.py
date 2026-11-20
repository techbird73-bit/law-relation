# 규칙 관계(인용·특례·위임·동반개정이력)를 현행 문서 전체로 다시 계산해 저장된 관계와 비교하는 월간 재계산기(7-3).
# 문서를 조각으로 나눠 조각마다 진행 상태를 남기고, 시간 제한에 걸리면 멈췄다가 다음 실행에서 이어 달린다.
# 지금은 시험 모드만 있다: 임시 표에서 비교하고 매번 되돌려 운영 DB에는 아무것도 쓰지 않는다.
import argparse
import gzip
import hashlib
import json
import re
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import lawapi

STATE = lawapi.PROJECT_ROOT / "data" / "state" / "full_recompute.json"
CHUNK = {"law": 1000, "admrul": 3000, "ordin": 5000}   # 인용·특례 조각 크기(문서 수)
LAW_CHUNK = 1000                                         # 위임·동반개정이력 조각 크기(법령 수)
SAMPLES = 20                                             # 종류별로 남길 차이 예시 수
ADD_KEY = re.compile(r"^add:(\d{8}):([^:]*)")
CMP = ("src_article_id", "dst_article_id", "dst_law_id", "type", "scope", "granularity", "mutatis",
       "src_part", "dst_part", "dst_text", "dst_note")
# 종류별로 저장된 관계를 고르는 조건: 인용·특례·위임은 출발 조문이 조각 안, 동반개정이력은 대상(개정한 법령)이 조각 안
OLD_WHERE = {
    "cite": "r.type in ('인용', '특례') and r.method = '규칙' and sa.law_id = any(%s)",
    "deleg": "r.type = '위임' and r.method = 'API' and sa.law_id = any(%s)",
    "coamend": "r.type = '동반개정이력' and r.method = '규칙' and r.dst_law_id = any(%s)",
}


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


def make_plan(cur) -> list[dict]:
    """조각 목록. 문서 id 순서로 자르므로 같은 DB면 늘 같은 계획이 나온다."""
    plan = []
    for src in ("law", "admrul", "ordin"):
        ids = [i for (i,) in cur.execute("select id from laws where status = '현행' and source = %s order by id", (src,))]
        for n, i in enumerate(range(0, len(ids), CHUNK[src]), 1):
            plan.append({"id": f"cite:{src}:{n}", "kind": "cite", "source": src, "ids": ids[i:i + CHUNK[src]]})
        if src == "law":
            for n, i in enumerate(range(0, len(ids), LAW_CHUNK), 1):
                plan.append({"id": f"deleg:{n}", "kind": "deleg", "source": "law", "ids": ids[i:i + LAW_CHUNK]})
                plan.append({"id": f"coamend:{n}", "kind": "coamend", "source": "law", "ids": ids[i:i + LAW_CHUNK]})
    return plan


def plan_hash(plan) -> str:
    h = hashlib.sha1()
    for c in plan:
        h.update(c["id"].encode())
        h.update(str(len(c["ids"])).encode())
        h.update(str(c["ids"][0] if c["ids"] else "").encode())
    return h.hexdigest()[:12]


def load_docs(cur, ids: list[int]) -> list[tuple[str, dict]]:
    """조각 문서를 DB 조문으로 다시 만든다(원본 파싱 결과와 같은 모양: 본문·항호 구조·별표·부칙)."""
    laws = {i: (src, {"law": {"법령명": name, "약칭": short or "", "MST": mst, "법령ID": sid, "소관부처": auth or "",
                               "현행여부": "Y"}, "articles": [], "addenda": []})
            for i, src, sid, mst, name, short, auth in cur.execute(
                "select id, source, source_id, mst, name, short_name, authority from laws where id = any(%s)", (ids,))}
    for law_id, key, content, structure, is_add, is_del in cur.execute(
            "select law_id, article_key, content, structure, is_addendum, is_deleted from articles "
            "where law_id = any(%s) order by law_id, id", (ids,)):
        d = laws[law_id][1]
        if is_add:
            m = ADD_KEY.match(key)
            d["addenda"].append({"내용": content, "공포일자": m.group(1) if m else "", "공포번호": m.group(2) if m else ""})
        else:
            d["articles"].append({"article_key": key, "본문": content, "구조": structure or [], "삭제": is_del})
    return [laws[i] for i in ids if i in laws]


def compute(kind, cur, docs_cat, keysets, targets, storage, stats) -> list[dict]:
    """기존 매일 갱신과 같은 함수로 관계 행을 만든다."""
    import build_coamend
    import build_delegations
    import build_relations
    if kind == "cite":
        return list(build_relations.build(docs_cat, stats, Counter(), targets=targets, keysets=keysets))
    if kind == "deleg":
        # 위임법령 원본을 8개씩 동시에 받는다(하나씩 받으면 1,000건에 9분, 2026-11-21 시험)
        from concurrent.futures import ThreadPoolExecutor

        def fetch(d):
            key = f"delegated/{d['law']['법령ID']}/{d['law']['MST']}.xml.gz"
            return gzip.decompress(storage.get(key)).decode("utf-8") if storage.exists(key) else None
        with ThreadPoolExecutor(8) as ex:
            got = list(ex.map(fetch, [d for _, d in targets]))
        raws = [r for r in got if r is not None]
        stats["위임법령 원본 없음"] += sum(r is None for r in got)
        rows, _ = build_delegations.build(raws, docs_cat, stats, Counter(), keysets=keysets)
        return rows
    law_keys = {mst: keys for (s, mst), keys in keysets.items() if s == "law"}
    return list(build_coamend.build(docs_cat, stats, targets=targets, keysets=law_keys))


def norm_row(t):
    """비교용: 빈 문자열과 NULL을 같게 본다."""
    return tuple(None if v == "" else v for v in t)


def resolve_new(cur, rows: list[dict], method: str) -> Counter:
    """매일 갱신의 insert_rows와 같은 방식으로 DB 번호를 붙인다(넣지 않고 고르기만)."""
    from daily_update import REL_COLS
    cur.execute(f"create temp table if not exists newrel ({', '.join(c + (' boolean' if c == 'mutatis' else ' text') for c in REL_COLS)})")
    cur.execute("truncate newrel")
    with cur.copy(f"copy newrel ({', '.join(REL_COLS)}) from stdin") as cp:
        for r in rows:
            dst = r.get("dst") or [None, None]
            cp.write_row((r["src"][0], r["src"][1], r["src"][2], dst[0], dst[1], r.get("dst_key"), r.get("dst_text"),
                          r["type"], r["scope"], r["granularity"], r["mutatis"], r.get("src_part") or None,
                          r.get("dst_part") or None, method, r.get("evidence"), r.get("dst_note")))
    got = cur.execute(
        "select sa.id, da.id, dl.id, n.type, n.scope, n.granularity, n.mutatis, n.src_part, n.dst_part, n.dst_text, n.dst_note "
        "from newrel n join laws sl on sl.source = n.src_source and sl.mst = n.src_mst "
        "join articles sa on sa.law_id = sl.id and sa.article_key = n.src_key "
        "left join laws dl on dl.source = n.dst_source and dl.mst = n.dst_mst "
        "left join articles da on da.law_id = dl.id and da.article_key = n.dst_key").fetchall()
    return Counter(norm_row(t) for t in got)


def load_old(cur, kind, ids) -> Counter:
    got = cur.execute(
        "select r.src_article_id, r.dst_article_id, r.dst_law_id, r.type, r.scope, r.granularity, r.mutatis, "
        "r.src_part, r.dst_part, r.dst_text, r.dst_note from relations r join articles sa on sa.id = r.src_article_id "
        f"where {OLD_WHERE[kind]}", (ids,)).fetchall()
    return Counter(norm_row(t) for t in got)


def describe(cur, rows) -> list[str]:
    """차이 예시를 사람이 읽을 수 있게: 출발 문서·조문 → 대상 표기"""
    ids = list({r[0] for r in rows})
    names = dict(cur.execute("select a.id, l.name || ' ' || a.article_key from articles a join laws l on l.id = a.law_id "
                             "where a.id = any(%s)", (ids,)).fetchall()) if ids else {}
    return [f"{names.get(r[0], r[0])} → {r[3]} {r[9] or ''} {('(' + r[10] + ')') if r[10] else ''}".strip() for r in rows]


def load_state(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def save_state(path: Path, state: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


def report(state: dict) -> None:
    d = state.get("diff", {})
    print("\n── 저장된 관계와 비교(종류별) ──")
    for k in sorted(d):
        v = d[k]
        tot = v["same"] + v["del"]
        rate = (v["del"] / tot * 100) if tot else 0
        print(f"  {k}: 같음 {v['same']:,} · 새로 생김 {v['add']:,} · 사라짐 {v['del']:,} (기존 대비 {rate:.2f}%)")
    print(f"조각 {len(state.get('done', []))}/{state.get('n_chunks')} · 누적 계산 {state.get('secs', 0) / 60:.1f}분")


def main():
    ap = argparse.ArgumentParser(description="규칙 관계 전체 재계산(시험: 비교만)")
    ap.add_argument("--max-minutes", type=float, default=0, help="이 시간이 지나면 지금 조각을 마치고 멈춘다(0은 끝까지)")
    ap.add_argument("--state", default=str(STATE), help="진행 상태 파일(이어 달리기)")
    ap.add_argument("--reset", action="store_true", help="진행 상태를 지우고 처음부터")
    ap.add_argument("--only", default="", help="이 조각 id 앞부분만(예: cite:law, deleg, coamend:1) — 시험용")
    ap.add_argument("--storage", choices=["auto", "local", "supabase"], default="supabase")
    args = ap.parse_args()
    import psycopg
    from storage import make_storage

    t_start = time.monotonic()
    path = Path(args.state)
    state = {} if args.reset else load_state(path)
    storage = make_storage(args.storage)
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        cur = conn.cursor()
        plan = make_plan(cur)
        h = plan_hash(plan)
        if state and state.get("plan") != h:
            log(f"문서 구성이 바뀌어(계획 {state.get('plan')} → {h}) 처음부터 다시 한다")
            state = {}
        if not state:
            state = {"plan": h, "n_chunks": len(plan), "done": [], "diff": {}, "samples": {}, "stats": {}, "secs": 0,
                     "chunk_secs": {}, "started": datetime.now(timezone.utc).isoformat()}
        todo = [c for c in plan if c["id"] not in state["done"] and c["id"].startswith(args.only)]
        log(f"조각 {len(plan)}개 중 남은 것 {len(todo)}개" + (f"(--only {args.only})" if args.only else ""))
        if not todo:
            report(state)
            return
        t0 = time.monotonic()
        from daily_update import catalog
        docs_cat, keysets = catalog(cur)
        log(f"문서 목록·조문 열쇠 읽기 {time.monotonic() - t0:.0f}초 (문서 {len(docs_cat):,})")
        stats = Counter(state["stats"])
        for c in todo:
            if args.max_minutes and time.monotonic() - t_start > args.max_minutes * 60:
                log("시간 제한에 걸려 멈춘다. 다시 실행하면 남은 조각부터 이어 간다")
                break
            t = time.monotonic()
            targets = load_docs(cur, c["ids"])
            rows = compute(c["kind"], cur, docs_cat, keysets, targets, storage, stats)
            new = resolve_new(cur, rows, "API" if c["kind"] == "deleg" else "규칙")
            old = load_old(cur, c["kind"], c["ids"])
            conn.rollback()  # 임시 표까지 되돌린다. 운영 DB에는 아무것도 남기지 않는다
            add, gone = new - old, old - new
            same = sum((new & old).values())
            for typ in {r[3] for r in list(new) + list(old)}:
                d = state["diff"].setdefault(typ, {"same": 0, "add": 0, "del": 0})
                d["same"] += sum(n for r, n in (new & old).items() if r[3] == typ)
                d["add"] += sum(n for r, n in add.items() if r[3] == typ)
                d["del"] += sum(n for r, n in gone.items() if r[3] == typ)
                s = state["samples"].setdefault(typ, {"add": [], "del": []})
                for side, rows_ in (("add", add), ("del", gone)):
                    room = SAMPLES - len(s[side])
                    if room > 0:
                        picked = [r for r in rows_ if r[3] == typ][:room]
                        s[side] += describe(cur, picked)
                conn.rollback()
            secs = time.monotonic() - t
            state["done"].append(c["id"])
            state["chunk_secs"][c["id"]] = round(secs, 1)
            state["secs"] += secs
            state["stats"] = dict(stats)
            save_state(path, state)
            log(f"{c['id']}: 문서 {len(targets):,} · 계산 {sum(new.values()):,} · 저장 {sum(old.values()):,} · 같음 {same:,} · "
                f"새로 {sum(add.values()):,} · 사라짐 {sum(gone.values()):,} ({secs:.0f}초)")
    report(state)
    left = state["n_chunks"] - len(state["done"])
    if left:
        print(f"남은 조각 {left}개")
    sys.exit(0)


if __name__ == "__main__":
    main()
