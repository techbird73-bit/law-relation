# 규칙 관계(인용·특례·위임·동반개정이력)를 현행 문서 전체로 다시 계산해 저장된 관계와 맞추는 월간 재계산기(7-3).
# 문서를 번호 범위 조각으로 나눠 조각마다 진행 상태를 남기고, 시간 제한에 걸리면 멈췄다가 다음 실행에서 이어 달린다.
# 기본은 비교만 한다(임시 표에서 맞춰 보고 매번 되돌림). --apply면 안전 규칙에 맞는 차이만 반영한다.
import argparse
import gzip
import json
import re
import sys
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

import lawapi

KST = timezone(timedelta(hours=9))
STATE = lawapi.PROJECT_ROOT / "data" / "state" / "full_recompute.json"
CHUNK = {"law": 1000, "admrul": 3000, "ordin": 5000}   # 인용·특례 조각 크기(문서 수)
LAW_CHUNK = 1000                                         # 위임·동반개정이력 조각 크기(법령 수)
SAMPLES = 20                                             # 종류별로 남길 차이 예시 수
MAX_CHANGE = 0.05                                        # 한 조각의 차이가 기존의 이 비율을 넘으면 적용하지 않고 보류
MIN_FOR_RATIO = 200                                      # 기존 관계가 이보다 적은 조각은 비율로 막지 않는다
ADD_KEY = re.compile(r"^add:(\d{8}):([^:]*)")
METHOD = {"cite": "규칙", "deleg": "API", "coamend": "규칙"}
# 종류별로 저장된 관계를 고르는 조건: 인용·특례·위임은 출발 조문이 조각 안, 동반개정이력은 대상(개정한 법령)이 조각 안
OLD_WHERE = {
    "cite": "r.type in ('인용', '특례') and r.method = '규칙' and sa.law_id = any(%s)",
    "deleg": "r.type = '위임' and r.method = 'API' and sa.law_id = any(%s)",
    "coamend": "r.type = '동반개정이력' and r.method = '규칙' and r.dst_law_id = any(%s)",
}
INSERT_COLS = ("src_article_id", "dst_article_id", "dst_law_id", "dst_text", "type", "scope", "granularity", "mutatis",
               "src_part", "dst_part", "method", "evidence", "dst_note")


def log(*a):
    print(datetime.now().strftime("%H:%M:%S"), *a, flush=True)


# ── 계획(문서 번호 범위) ─────────────────────────────────────────────────────
def make_plan(cur) -> list[dict]:
    """조각 목록을 문서 번호 범위로 만든다. 여러 날에 걸쳐 이어 달려도 매일 갱신으로 계획이 흔들리지 않게 범위를 저장해 쓴다.
    범위 안 문서는 실행할 때 현행인 것을 다시 고른다(그 사이 새 판으로 바뀐 문서는 새 번호라 다음 달에 잡힌다)."""
    plan = []
    for src in ("law", "admrul", "ordin"):
        ids = [i for (i,) in cur.execute("select id from laws where status = '현행' and source = %s order by id", (src,))]

        def ranges(size):
            for n, i in enumerate(range(0, len(ids), size), 1):
                part = ids[i:i + size]
                yield n, part[0], part[-1]
        plan += [{"id": f"cite:{src}:{n}", "kind": "cite", "source": src, "lo": lo, "hi": hi} for n, lo, hi in ranges(CHUNK[src])]
        if src == "law":
            for n, lo, hi in ranges(LAW_CHUNK):
                plan.append({"id": f"deleg:{n}", "kind": "deleg", "source": "law", "lo": lo, "hi": hi})
                plan.append({"id": f"coamend:{n}", "kind": "coamend", "source": "law", "lo": lo, "hi": hi})
    return plan


def chunk_ids(cur, c) -> list[int]:
    return [i for (i,) in cur.execute("select id from laws where status = '현행' and source = %s and id between %s and %s "
                                      "order by id", (c["source"], c["lo"], c["hi"]))]


# ── 계산 재료와 계산 ─────────────────────────────────────────────────────────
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


def compute(kind, docs_cat, keysets, targets, storage, stats) -> list[dict]:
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
        stats["위임법령 원본 없음"] += sum(r is None for r in got)
        rows, _ = build_delegations.build([r for r in got if r is not None], docs_cat, stats, Counter(), keysets=keysets)
        return rows
    law_keys = {mst: keys for (s, mst), keys in keysets.items() if s == "law"}
    return list(build_coamend.build(docs_cat, stats, targets=targets, keysets=law_keys))


def key_of(t):
    """비교 열쇠: (출발 조문, 대상 조문, 대상 문서, 유형, 범위, 단위, 준용, 출발 위치, 대상 위치, 표기, 비고). 빈 문자열 = NULL"""
    return tuple(None if v == "" else v for v in t)


def resolve_new(cur, rows: list[dict], method: str) -> dict:
    """매일 갱신의 insert_rows와 같은 방식으로 DB 번호를 붙인다. {비교 열쇠: [넣을 행(INSERT_COLS 순서), ...]}"""
    from daily_update import REL_COLS
    cur.execute(f"create temp table if not exists newrel ({', '.join(c + (' boolean' if c == 'mutatis' else ' text') for c in REL_COLS)})")
    cur.execute("truncate newrel")
    with cur.copy(f"copy newrel ({', '.join(REL_COLS)}) from stdin") as cp:
        for r in rows:
            dst = r.get("dst") or [None, None]
            cp.write_row((r["src"][0], r["src"][1], r["src"][2], dst[0], dst[1], r.get("dst_key"), r.get("dst_text"),
                          r["type"], r["scope"], r["granularity"], r["mutatis"], r.get("src_part") or None,
                          r.get("dst_part") or None, method, r.get("evidence"), r.get("dst_note")))
    out = {}
    for sa, da, dl, text, typ, scope, gran, mut, sp, dp, meth, evi, note in cur.execute(
            "select sa.id, da.id, dl.id, n.dst_text, n.type, n.scope, n.granularity, n.mutatis, n.src_part, n.dst_part, "
            "n.method, n.evidence, n.dst_note "
            "from newrel n join laws sl on sl.source = n.src_source and sl.mst = n.src_mst "
            "join articles sa on sa.law_id = sl.id and sa.article_key = n.src_key "
            "left join laws dl on dl.source = n.dst_source and dl.mst = n.dst_mst "
            "left join articles da on da.law_id = dl.id and da.article_key = n.dst_key"):
        k = key_of((sa, da, dl, typ, scope, gran, mut, sp, dp, text, note))
        out.setdefault(k, []).append((sa, da, dl, text, typ, scope, gran, mut, sp, dp, meth, evi, note))
    return out


def load_old(cur, kind, ids) -> dict:
    """저장된 관계 {비교 열쇠: [(관계 id, 대상 문서가 현행인가), ...]}"""
    out = {}
    for rid, cur_ok, *t in cur.execute(
            "select r.id, coalesce(dl.status = '현행', false), r.src_article_id, r.dst_article_id, r.dst_law_id, r.type, r.scope, "
            "r.granularity, r.mutatis, r.src_part, r.dst_part, r.dst_text, r.dst_note "
            "from relations r join articles sa on sa.id = r.src_article_id left join laws dl on dl.id = r.dst_law_id "
            f"where {OLD_WHERE[kind]}", (ids,)):
        out.setdefault(key_of(t), []).append((rid, cur_ok, t[2]))
    return out


def diff(new: dict, old: dict):
    """(같음 수, 새로 생긴 [(열쇠, 행)], 사라진 [(열쇠, 관계 id, 지워도 되는가)])"""
    same, add, gone = 0, [], []
    for k in new.keys() | old.keys():
        n, o = new.get(k, []), old.get(k, [])
        same += min(len(n), len(o))
        add += [(k, r) for r in n[len(o):]]
        # 지워도 되는 것: 기존 대상이 비었거나(예전 미수록·대상 미상을 이제 찾음) 대상이 더는 현행이 아님.
        # 현행 문서를 가리키는 기존 관계는 남긴다(개칭을 매일 갱신이 옮겨 둔 것일 수 있다)
        gone += [(k, rid, dst_law is None or not cur_ok) for rid, cur_ok, dst_law in o[len(n):]]
    return same, add, gone


def describe(cur, keys) -> list[str]:
    """차이 예시를 사람이 읽을 수 있게: 출발 문서·조문 → 대상 표기"""
    ids = list({k[0] for k in keys})
    names = dict(cur.execute("select a.id, l.name || ' ' || a.article_key from articles a join laws l on l.id = a.law_id "
                             "where a.id = any(%s)", (ids,)).fetchall()) if ids else {}
    return [f"{names.get(k[0], k[0])} → {k[3]} {k[9] or ''} {('(' + k[10] + ')') if k[10] else ''}".strip() for k in keys]


def systems_of(cur, article_ids: list[int], law_ids: list[int]) -> set[str]:
    """바뀐 관계에 걸린 법령 체계 이름(관계도 캐시를 다시 만들 대상)"""
    from daily_update import SUB
    rows = cur.execute("select distinct l.name from laws l where l.source = 'law' and (l.id = any(%s) or l.id in "
                       "(select law_id from articles where id = any(%s)))", (law_ids, article_ids)).fetchall()
    return {SUB.sub("", n) for (n,) in rows}


# ── 진행 상태(파일 또는 DB) ───────────────────────────────────────────────────
def load_state(conn, where: str) -> dict:
    if where == "db":
        row = conn.execute("select cursor from job_checkpoints where job = 'full_recompute'").fetchone()
        return (row[0] or {}) if row else {}
    p = Path(where)
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}


def save_state(conn, where: str, state: dict) -> None:
    if where == "db":
        conn.execute("insert into job_checkpoints (job, cursor, status) values ('full_recompute', %s, %s) "
                     "on conflict (job) do update set cursor = excluded.cursor, status = excluded.status, updated_at = now()",
                     (json.dumps(state, ensure_ascii=False), "완료" if state.get("finished") else "진행"))
        conn.commit()
        return
    p = Path(where)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(p)


def report(state: dict) -> None:
    print("\n── 저장된 관계와 비교(종류별) ──")
    for k in sorted(state.get("diff", {})):
        v = state["diff"][k]
        tot = v["same"] + v["del"]
        print(f"  {k}: 같음 {v['same']:,} · 새로 생김 {v['add']:,} · 사라짐 {v['del']:,}"
              f"(지울 수 있음 {v.get('del_ok', 0):,} · 남김 {v['del'] - v.get('del_ok', 0):,}) (기존 대비 {(v['del'] / tot * 100) if tot else 0:.2f}%)")
    if state.get("applied"):
        a = state["applied"]
        print(f"적용: 넣음 {a.get('넣음', 0):,} · 지움 {a.get('지움', 0):,} · 보류 조각 {len(state.get('held', []))}")
    print(f"조각 {len(state.get('done', []))}/{len(state.get('plan', []))} · 누적 계산 {state.get('secs', 0) / 60:.1f}분")


def main():
    ap = argparse.ArgumentParser(description="규칙 관계 전체 재계산(기본: 비교만)")
    ap.add_argument("--max-minutes", type=float, default=0, help="이 시간이 지나면 지금 조각을 마치고 멈춘다(0은 끝까지)")
    ap.add_argument("--state", default=str(STATE), help="진행 상태: 파일 경로 또는 db(job_checkpoints)")
    ap.add_argument("--reset", action="store_true", help="진행 상태를 지우고 처음부터")
    ap.add_argument("--monthly", action="store_true", help="이번 달 계획이 이미 끝났으면 아무것도 하지 않고, 지난달 것이면 새로 시작")
    ap.add_argument("--only", default="", help="이 조각 id 앞부분만(예: cite:law:1, deleg) — 시험용")
    ap.add_argument("--apply", action="store_true", help="안전 규칙에 맞는 차이를 실제로 반영한다")
    ap.add_argument("--rollback", action="store_true", help="--apply 코드를 돌리되 조각마다 되돌린다(적용 시험)")
    ap.add_argument("--storage", choices=["auto", "local", "supabase"], default="supabase")
    args = ap.parse_args()
    import psycopg
    from storage import make_storage

    t_start = time.monotonic()
    month = datetime.now(KST).strftime("%Y-%m")
    storage = make_storage(args.storage)
    db_url = lawapi.env("SUPABASE_DB_URL")
    with psycopg.connect(db_url, connect_timeout=15) as conn, psycopg.connect(db_url, connect_timeout=15) as side:
        conn.execute("set statement_timeout = 0")
        cur = conn.cursor()
        state = {} if args.reset else load_state(side, args.state)
        if args.monthly and state.get("month") != month:
            state = {}  # 지난달 계획은 버리고 이번 달 것을 새로 만든다
        if args.monthly and state.get("finished"):
            log(f"{month} 재계산은 이미 끝났다")
            return
        if not state:
            state = {"month": month, "plan": make_plan(cur), "done": [], "held": [], "diff": {}, "samples": {}, "stats": {},
                     "applied": {}, "systems": [], "secs": 0, "chunk_secs": {}, "mode": "적용" if args.apply else "비교",
                     "started": datetime.now(timezone.utc).isoformat()}
            conn.rollback()
        todo = [c for c in state["plan"] if c["id"] not in state["done"] and c["id"].startswith(args.only)]
        log(f"조각 {len(state['plan'])}개 중 남은 것 {len(todo)}개" + (f"(--only {args.only})" if args.only else "")
            + (" · 적용" + ("(되돌림 시험)" if args.rollback else "") if args.apply else " · 비교만"))
        if todo:
            t0 = time.monotonic()
            import build_aliases
            import build_relations
            from daily_update import catalog
            build_relations.RENAMED = build_aliases.renamed_from_db(cur)  # 매일 갱신과 같은 개칭 별칭표
            conn.rollback()
            docs_cat, keysets = catalog(cur)
            conn.rollback()
            log(f"준비(개칭 별칭 {len(build_relations.RENAMED):,}개, 문서 {len(docs_cat):,}) {time.monotonic() - t0:.0f}초")
        stats = Counter(state["stats"])
        systems = set(state["systems"])
        for c in todo:
            if args.max_minutes and time.monotonic() - t_start > args.max_minutes * 60:
                log("시간 제한에 걸려 멈춘다. 다시 실행하면 남은 조각부터 이어 간다")
                break
            t = time.monotonic()
            ids = chunk_ids(cur, c)
            targets = load_docs(cur, ids)
            new = resolve_new(cur, compute(c["kind"], docs_cat, keysets, targets, storage, stats), METHOD[c["kind"]])
            old = load_old(cur, c["kind"], ids)
            same, add, gone = diff(new, old)
            for typ in {k[3] for k in list(new) + list(old)}:
                d = state["diff"].setdefault(typ, {"same": 0, "add": 0, "del": 0, "del_ok": 0})
                d["same"] += sum(min(len(new.get(k, [])), len(old.get(k, []))) for k in new.keys() | old.keys() if k[3] == typ)
                d["add"] += sum(1 for k, _ in add if k[3] == typ)
                d["del"] += sum(1 for k, _, _ in gone if k[3] == typ)
                d["del_ok"] += sum(1 for k, _, ok in gone if k[3] == typ and ok)
                s = state["samples"].setdefault(typ, {"add": [], "del": []})
                for side_, ks in (("add", [k for k, _ in add if k[3] == typ]), ("del", [k for k, _, _ in gone if k[3] == typ])):
                    room = SAMPLES - len(s[side_])
                    if room > 0 and ks:
                        s[side_] += describe(cur, ks[:room])
            n_old = sum(len(v) for v in old.values())
            note = ""
            if args.apply:
                dels = [rid for _, rid, ok in gone if ok]
                if n_old >= MIN_FOR_RATIO and (len(add) + len(dels)) / n_old > MAX_CHANGE:
                    state["held"].append(c["id"])
                    note = f" · 보류(차이 {(len(add) + len(dels)) / n_old:.1%})"
                    conn.rollback()
                else:
                    if add:
                        with cur.copy(f"copy relations ({', '.join(INSERT_COLS)}) from stdin") as cp:
                            for _, row in add:
                                cp.write_row(row)
                    if dels:
                        cur.execute("delete from relations where id = any(%s)", (dels,))
                    changed_arts = [k[0] for k, _ in add] + [k[0] for k, _, ok in gone if ok]
                    changed_laws = [k[2] for k, _ in add if k[2]] + [k[2] for k, _, ok in gone if ok and k[2]]
                    systems |= systems_of(cur, changed_arts, changed_laws) if (add or dels) else set()
                    if args.rollback:
                        conn.rollback()
                        note = f" · 넣을 {len(add):,} · 지울 {len(dels):,}(되돌림)"
                    else:
                        conn.commit()
                        state["applied"]["넣음"] = state["applied"].get("넣음", 0) + len(add)
                        state["applied"]["지움"] = state["applied"].get("지움", 0) + len(dels)
                        note = f" · 넣음 {len(add):,} · 지움 {len(dels):,}"
            else:
                conn.rollback()  # 비교만: 임시 표까지 되돌린다
            secs = time.monotonic() - t
            state["done"].append(c["id"])
            state["chunk_secs"][c["id"]] = round(secs, 1)
            state["secs"] += secs
            state["stats"] = dict(stats)
            state["systems"] = sorted(systems)
            save_state(side, args.state, state)
            log(f"{c['id']}: 문서 {len(targets):,} · 계산 {sum(map(len, new.values())):,} · 저장 {n_old:,} · 같음 {same:,} · "
                f"새로 {len(add):,} · 사라짐 {len(gone):,}(지울 수 있음 {sum(ok for *_, ok in gone):,}){note} ({secs:.0f}초)")
        if len(state["done"]) == len(state["plan"]) and not state.get("finished"):
            if args.apply and not args.rollback and state["systems"]:
                from daily_update import rebuild_caches
                cache_stats = Counter()
                rebuild_caches(set(state["systems"]), cache_stats)
                state["stats"].update(cache_stats)
            state["finished"] = datetime.now(timezone.utc).isoformat()
            save_state(side, args.state, state)
    report(state)
    left = len(state["plan"]) - len(state["done"])
    if left:
        print(f"남은 조각 {left}개")
    elif args.apply and not args.rollback:
        import run_log
        run_log.record("full_recompute", datetime.fromisoformat(state["started"]), "완료",
                       {"넣음": state["applied"].get("넣음", 0), "지움": state["applied"].get("지움", 0),
                        "보류 조각": len(state["held"]), "걸린 초": round(state["secs"]), **{f"차이 {k}": v for k, v in state["diff"].items()}})
    sys.exit(0)


if __name__ == "__main__":
    main()
