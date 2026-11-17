# 관계가 많은 법령 체계의 관계도 데이터를 미리 만들어 graph_cache 표에 gzip JSON으로 넣는 스크립트. 웹은 이 표를 먼저 본다
import argparse
import gzip
import json
import re
import time
from collections import Counter

import lawapi
from export_graph import build

SUB = re.compile(r"\s*시행(령|규칙)$")


def system_counts(conn) -> Counter:
    """법률 이름(체계) → 관계 수(나가는 것 + 들어오는 것)."""
    names = dict(conn.execute("select id, name from laws where status = '현행' and source = 'law'").fetchall())
    cnt = Counter()
    for col in ("src_article_id", "dst_article_id"):
        for lid, n in conn.execute(f"select a.law_id, count(*) from relations r join articles a on a.id = r.{col} group by a.law_id"):
            if lid in names:
                cnt[SUB.sub("", names[lid])] += n
    return cnt


def pack(data: dict) -> bytes:
    """웹 API와 같은 꼴(공백 없는 JSON)을 gzip으로."""
    return gzip.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 6)


def main():
    ap = argparse.ArgumentParser(description="관계가 많은 법령 체계의 관계도 데이터를 미리 만든다")
    ap.add_argument("--min", type=int, default=2000, help="관계가 이만큼 이상인 체계만")
    ap.add_argument("--law", action="append", help="이 법률만(여러 번 줄 수 있음)")
    ap.add_argument("--prune", action="store_true", help="대상이 아니게 된 체계의 저장분을 지운다")
    args = ap.parse_args()
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        if args.law:
            todo = args.law
        else:
            cnt = system_counts(conn)
            todo = [n for n, c in cnt.most_common() if c >= args.min]
        print(f"대상 체계 {len(todo):,}", flush=True)
        t0, total = time.time(), 0
        for i, name in enumerate(todo, 1):
            t = time.time()
            data = build(conn, name)
            if not data["laws"]:
                print(f"  건너뜀(현행 법령 없음): {name}", flush=True)
                continue
            blob = pack(data)
            total += len(blob)
            conn.execute("insert into graph_cache (name, data, n_edges) values (%s, %s, %s) "
                         "on conflict (name) do update set data = excluded.data, n_edges = excluded.n_edges, built_at = now()",
                         (name, blob, len(data["edges"])))
            conn.commit()
            if i % 20 == 0 or i == len(todo) or time.time() - t > 15:
                print(f"  {i:,}/{len(todo):,} {name}: 관계 {len(data['edges']):,}, {len(blob) / 1e3:,.0f}KB, {time.time() - t:.1f}s", flush=True)
        if args.prune and not args.law:
            n = conn.execute("delete from graph_cache where not (name = any(%s))", (todo,)).rowcount
            conn.commit()
            print(f"대상 밖 저장분 삭제 {n:,}", flush=True)
    print(f"끝: {time.time() - t0:.0f}s, 압축 합계 {total / 1e6:.1f}MB", flush=True)


if __name__ == "__main__":
    main()
