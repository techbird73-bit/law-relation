# 이름이 바뀐 법령을 아직 옛 이름으로 적은 현행 조문을 모아 정비 대상 목록(old_name_refs 표)을 다시 만드는 스크립트
import argparse
import json
import re
import time
from calendar import monthrange
from collections import Counter, defaultdict
from datetime import date, timedelta

import lawapi
from build_aliases import DECREE, DOMINANT, law_docs, renames
from build_relations import norm

# 부칙에 "「옛」을 「새」로 한다"가 없고 본문 개정으로만 바뀐 이름: (옛 이름, 새 이름, 공포일, 시행일).
# 대한민국재향경찰회법 부칙(2026.5.19) 제1조(공포 후 6개월)·제2조(명칭 변경 경과조치)에서 확인
BODY_RENAMES = [("대한민국재향경우회법", "대한민국재향경찰회법", "20260519", date(2026, 11, 20))]

# 관계 표에서 인용 표기의 첫 「」(또는 『』) 안 이름. db/schema.sql의 relations_named_idx와 글자까지 같아야 색인을 쓴다
NAME_EXPR = r"translate(split_part(translate(substr(r.dst_text, 2), '』', '」'), '」', 1), E' \n\r\t·ㆍ・', '')"
# "종전의 「옛 이름」", "구 「옛 이름」"은 일부러 옛 이름을 적은 것이다
PAST = re.compile(r"(종전의?|구|옛|개정\s*전의?|폐지된|\(구\)|舊)\s*$")
PAST_AFTER = re.compile(r"(으로|로)\s*(개정|폐지)되기\s*전")
# "「갑」은 “「을」”로 본다"처럼 따옴표 안에서 바꿔 읽는 문구
QUOTE = re.compile(r"[“\"‘']\s*$")
BEFORE, AFTER = 60, 110   # 화면에 보일 앞뒤 원문 글자 수
COLS = ("source", "source_id", "name", "kind", "authority", "promulgated_at", "article_key", "jo_no", "jo_branch", "title",
        "old_name", "new_name", "renamed_at", "amended_after", "context")


def effective(promulgated: str, text: str) -> date:
    """부칙의 시행일. "공포 후 6개월이 경과한 날"은 6개월 뒤의 다음 날이다(2026.5.19 공포 → 2026.11.20 시행). 못 읽으면 공포일."""
    d = date(int(promulgated[:4]), int(promulgated[4:6]), int(promulgated[6:8]))
    head = text[:400]
    m = re.search(r"공포\s*후\s*(\d+)\s*(일|개월|월|년)", head)
    if m:
        n = int(m[1])
        if m[2] == "일":
            return d + timedelta(days=n + 1)
        k = d.month - 1 + n * (12 if m[2] == "년" else 1)
        y, mo = d.year + k // 12, k % 12 + 1
        return date(y, mo, min(d.day, monthrange(y, mo)[1])) + timedelta(days=1)
    m = re.search(r"(?:법|영|규칙|규정)은\s*(\d{4})\s*년\s*(\d+)\s*월\s*(\d+)\s*일", head)
    return date(int(m[1]), int(m[2]), int(m[3])) if m else d


def rename_events(docs: list[dict]) -> dict[str, dict[str, tuple[str, date]]]:
    """{옛 이름(norm): {새 이름(norm): (공포일, 시행일)}}. 같은 개칭이 여러 부칙에 있으면 가장 먼저 공포된 것.
    한쪽으로 크게 쏠린 이름은 build_aliases.build()와 같은 기준으로 그쪽만 남긴다."""
    events, n = defaultdict(dict), Counter()
    for d in docs:
        for b in d["addenda"]:
            for a, new in renames(b["내용"], d["law"]["법령명"]):
                o, k, y = norm(a), norm(new), b["공포일자"]
                n[o, k] += 1
                if y and (k not in events[o] or y < events[o][k][0]):
                    events[o][k] = (y, effective(y, b["내용"]))
    for o, outs in events.items():
        top = sorted(outs, key=lambda k: -n[o, k])
        if len(top) > 1 and n[o, top[0]] >= DOMINANT * n[o, top[1]]:
            events[o] = {top[0]: outs[top[0]]}
    for old, new, y, eff in BODY_RENAMES:
        events[norm(old)] = {norm(new): (y, eff)}
    return dict(events)


def renamed_at(events: dict, old: str, new: str) -> date | None:
    """옛 이름이 바뀐 날(시행일). 현행 이름까지 실제로 이어지는 개칭만 본다. 시행령·시행규칙은 법률의 개칭을 따른다."""
    def reach(key, goal, seen=()):
        return key == goal or any(k not in seen and reach(k, goal, seen + (key,)) for k in events.get(key, {}))
    o1, g1 = norm(old), norm(new)
    for o, goal in ((o1, g1), (DECREE.sub("", o1), DECREE.sub("", g1))):
        hits = [v for k, v in events.get(o, {}).items() if o != goal and reach(k, goal, (o,))]
        if hits:
            return min(hits)[1]
    return None


def find_use(content: str, old: str) -> int:
    """본문에서 옛 이름을 실제 인용으로 적은 첫 자리. 종전 표현과 바꿔 읽기 문구뿐이거나 이름이 그대로 없으면 -1."""
    for m in re.finditer(f"[「『]{re.escape(old)}[」』]", content):
        i, end = m.span()
        before, after = content[max(0, i - 8):i], content[end:end + 80]
        if not (PAST.search(before) or QUOTE.search(before) or PAST_AFTER.search(after)):
            return i
    return -1


def make_rows(refs, events: dict) -> list[tuple]:
    """refs: (문서·조문 정보 10칸, 본문, 인용 표기, 표시, 현행 이름) → old_name_refs에 넣을 줄. 한 조문의 같은 옛 이름은 한 줄."""
    out = {}
    for *doc, content, dst_text, note, new in refs:
        old = re.split("[」』]", dst_text[1:], maxsplit=1)[0]
        source, sid, promulgated, key = doc[0], doc[1], doc[5], doc[6]
        when = renamed_at(events, old, new)
        # '개칭 전 이름' 표시가 없는 것은 약칭·오기일 수 있어, 개칭 근거가 있을 때만 담는다
        if norm(old) == norm(new) or (note != "개칭 전 이름" and not when):
            continue
        i = find_use(content, old)
        if i < 0 or (source, sid, key, norm(old)) in out:
            continue
        ctx = re.sub(r"\s+", " ", content[max(0, i - BEFORE):i + len(old) + 2 + AFTER]).strip()
        out[source, sid, key, norm(old)] = (*doc, old, new, when, bool(when and promulgated and promulgated > when), ctx)
    # 별표에서 줄이 바뀌어 끊긴 이름은 다른 조문에 가장 많이 적힌 모양으로 보인다
    shape = defaultdict(Counter)
    for r in out.values():
        shape[norm(r[10])][re.sub(r"\s*\n\s*", "", r[10])] += "\n" not in r[10]
    return [(*r[:10], shape[norm(r[10])].most_common(1)[0][0], *r[11:]) if "\n" in r[10] else r for r in out.values()]


def fetch(cur, events: dict):
    """옛 이름으로 적은 인용·특례 관계와 그 조문. 표시가 없는 것까지 찾으려고 이름으로 찾는다(relations_named_idx)."""
    names = set(events)
    for o in events:   # 시행령·시행규칙은 법률의 개칭을 따른다
        names |= {o + "시행령", o + "시행규칙"}
    # 지금도 쓰는 이름은 옛 이름이 아니다(일부 조문만 다른 법으로 옮긴 경우). 빼지 않으면 지방자치법 같은 인용 47만 건을 다 읽는다
    for n, s in cur.execute("select name, coalesce(short_name, '') from laws where status = '현행' and source = 'law'").fetchall():
        names -= {norm(n), norm(s)}
    cur.execute("set local enable_seqscan = off")   # 이름이 많으면 DB가 색인 대신 관계 표 전체(2.2GB)를 훑는다
    cur.execute("create temp table old_hits on commit drop as select r.src_article_id a, r.dst_text t, r.dst_note n, d.name new "
                f"from relations r join laws d on d.id = r.dst_law_id and d.status = '현행' and d.source = 'law' "
                f"where r.type in ('인용', '특례') and left(r.dst_text, 1) in ('「', '『') and {NAME_EXPR} = any(%s)", (sorted(names),))
    cur.execute("analyze old_hits")
    return cur.execute(
        "select l.source, l.source_id, l.name, l.kind, l.authority, l.promulgated_at, a.article_key, a.jo_no, a.jo_branch, a.title, "
        "a.content, h.t, h.n, h.new from old_hits h join articles a on a.id = h.a join laws l on l.id = a.law_id "
        "where l.status = '현행' and not a.is_addendum and not a.is_deleted order by l.id, a.id, h.n nulls last").fetchall()


def rebuild(conn, list_date: str, docs: list[dict] | None = None) -> int:
    """목록을 통째로 다시 만든다. 한 거래로 바꿔 끼우므로 도중에 실패하면 전날 목록이 그대로 남는다. 반환: 줄 수."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("set local statement_timeout = '5min'")
        events = rename_events(docs or law_docs(cur))
        rows = make_rows(fetch(cur, events), events)
        if not rows:
            raise RuntimeError("옛 이름 인용이 하나도 없다. 전날 목록을 그대로 둔다")
        cur.execute("delete from old_name_refs")
        with cur.copy(f"copy old_name_refs ({', '.join(COLS)}) from stdin") as cp:
            for r in rows:
                cp.write_row(r)
        cur.execute("insert into job_checkpoints (job, cursor, status) values ('old_name_refs', %s, '완료') on conflict (job) do update "
                    "set cursor = excluded.cursor, status = excluded.status, error = null, updated_at = now()",
                    (json.dumps({"list_date": list_date, "rows": len(rows)}),))
    return len(rows)


def main():
    ap = argparse.ArgumentParser(description="옛 이름이 남은 조문 목록을 다시 만든다")
    ap.add_argument("--list-date", required=True, help="자료 기준일(YYYYMMDD). 마지막으로 끝난 매일 갱신의 날짜")
    args = ap.parse_args()
    import psycopg
    t = time.time()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        n = rebuild(conn, args.list_date)
    print(f"옛 이름이 남은 조문 {n:,}곳, {time.time() - t:.0f}초")


if __name__ == "__main__":
    main()
