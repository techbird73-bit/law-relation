# 파싱한 법령·조문·부칙을 Supabase Postgres(laws, articles 테이블)에 적재하는 스크립트
import argparse
import gzip
import json
from datetime import date, datetime
from pathlib import Path

import lawapi
import parse_law

SCHEMA = lawapi.PROJECT_ROOT / "db" / "schema.sql"
PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
ARTICLE_COLS = ("law_id", "article_key", "jo_no", "jo_branch", "title", "location", "content", "structure",
                "is_addendum", "is_deleted", "effective_at", "note", "content_hash")


def to_date(s: str) -> date | None:
    try:
        return datetime.strptime(s, "%Y%m%d").date()
    except (TypeError, ValueError):
        return None


def skeleton(structure: list[dict]) -> list[dict]:
    """항·호·목 구조에서 원문("내용")을 빼고 번호와 줄 번호만 남긴다."""
    def strip(x):
        if isinstance(x, list):
            return [strip(i) for i in x]
        if isinstance(x, dict):
            return {k: strip(v) for k, v in x.items() if k != "내용"}
        return x
    return strip(structure)


def law_row(source: str, parsed: dict, status: str | None = None) -> dict:
    law = parsed["law"]
    effective = to_date(law["시행일자"])
    return {
        "source": source, "source_id": law["법령ID"], "mst": law["MST"], "name": law["법령명"],
        "short_name": law["약칭"] or None, "kind": law["법종구분"] or None, "authority": law["소관부처"] or None,
        "promulgated_at": to_date(law["공포일자"]), "effective_at": effective,
        "change_type": law.get("제개정구분") or None,
        # 행정규칙 목록에는 연혁(옛 버전)도 섞여 있어 현행여부=N이면 연혁으로 둔다.
        # 현행 목록에서 온 판은 시행일자가 오늘 뒤여도 현행이다. 단계 시행 법령(건축법 등)은 본문 시행일자에
        # 늦은 날짜가 적혀 있어, 날짜로 '시행예정'을 붙였더니 1,209개가 웹에서 빠졌다(2026-11-19)
        "status": status or ("연혁" if law.get("현행여부") == "N" else "현행"),
        "raw_path": f"{source}/{law['법령ID']}/{law['MST']}.xml.gz",
    }


def article_rows(law_id: int, parsed: dict) -> list[tuple]:
    rows = [(law_id, a["article_key"], a["조"], a["가지"], a["제목"] or None, a["위치"] or None, a["본문"],
             json.dumps(skeleton(a["구조"]), ensure_ascii=False) if a["구조"] else None,
             False, a["삭제"], to_date(a["시행일자"]), a["참고"] or None, a["content_hash"])
            for a in parsed["articles"]]
    # 부칙은 "add:공포일자:공포번호"로 구분한다. 같은 공포번호가 거듭 나오면 순번을 붙인다.
    seen: dict[str, int] = {}
    for b in parsed["addenda"]:
        base = f"add:{b['공포일자']}:{b['공포번호']}"
        seen[base] = seen.get(base, 0) + 1
        key = base if seen[base] == 1 else f"{base}:{seen[base]}"
        rows.append((law_id, key, None, 0, None, None, b["내용"], None, True, False, None, None,
                     parse_law.content_hash(b["내용"])))
    return rows


def apply_schema(conn) -> bool:
    """laws 테이블이 없을 때만 schema.sql 전체를 실행한다. 실행했으면 True."""
    if conn.execute("select to_regclass('public.laws')").fetchone()[0]:
        return False
    conn.execute(SCHEMA.read_text(encoding="utf-8"))
    conn.commit()
    return True


def load(conn, source: str, path: Path, batch: int = 300) -> dict:
    # 시행예정 법령(eflaw)은 source='law', status='시행예정'으로 넣는다. mst가 'MST_시행일자'라 현행본과 겹치지 않고,
    # 관계 계산은 파싱 파일(law·admrul·ordin)만 읽으므로 시행예정본은 관계에 들어가지 않는다
    status = "시행예정" if source == "eflaw" else None
    lines = gzip.open(path, "rt", encoding="utf-8").read().splitlines()
    docs = [json.loads(l) for l in lines]
    stats = {"법령": 0, "조문": 0, "부칙": 0}

    cols = ("source", "source_id", "mst", "name", "short_name", "kind", "authority",
            "promulgated_at", "effective_at", "status", "raw_path")
    upsert = (f"insert into laws ({', '.join(cols)}) values ({', '.join('%(' + c + ')s' for c in cols)}) "
              "on conflict (source, mst) do update set " +
              ", ".join(f"{c} = excluded.{c}" for c in cols[3:]) + ", fetched_at = now()")
    with conn.cursor() as cur:
        rows = [law_row(source, d, status) | ({"source": "law"} if status else {}) for d in docs]
        cur.executemany(upsert, rows)
        ids = dict(cur.execute("select mst, id from laws where source = %s", (rows[0]["source"],)).fetchall())
    conn.commit()

    for i in range(0, len(docs), batch):
        chunk = docs[i:i + batch]
        law_ids = [ids[d["law"]["MST"]] for d in chunk]
        with conn.cursor() as cur:
            # 다시 적재해도 중복되지 않도록 해당 법령의 조문을 지우고 새로 넣는다.
            cur.execute("delete from articles where law_id = any(%s)", (law_ids,))
            with cur.copy(f"copy articles ({', '.join(ARTICLE_COLS)}) from stdin") as cp:
                for law_id, d in zip(law_ids, chunk):
                    for row in article_rows(law_id, d):
                        cp.write_row(row)
                        stats["부칙" if row[8] else "조문"] += 1
        conn.commit()
        stats["법령"] += len(chunk)
        print(f"  {stats['법령']}/{len(docs)} 법령 적재", flush=True)
    return stats


def main():
    import psycopg
    ap = argparse.ArgumentParser(description="파싱 결과 DB 적재")
    ap.add_argument("--source", default="law", choices=["law", "admrul", "ordin", "eflaw"])
    ap.add_argument("--file", help="파싱 결과 파일 이름 (기본: {source}.jsonl.gz, 개발 세트는 admrul_dev.jsonl.gz)")
    args = ap.parse_args()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        if apply_schema(conn):
            print("schema.sql 적용 완료")
        stats = load(conn, args.source, PARSED / (args.file or f"{args.source}.jsonl.gz"))
        print("적재:", json.dumps(stats, ensure_ascii=False))
        db = conn.execute(
            "select count(*) filter (where not is_addendum), count(*) filter (where is_addendum) "
            "from articles a join laws l on l.id = a.law_id where l.source = %s and l.status = %s",
            ("law" if args.source == "eflaw" else args.source, "시행예정" if args.source == "eflaw" else "현행")).fetchone()
        print(f"DB 확인: 조문 {db[0]}개, 부칙 {db[1]}개")


if __name__ == "__main__":
    main()
