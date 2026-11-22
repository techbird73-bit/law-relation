# 매일 갱신 예비 실행이 오늘(목록 날짜) 이미 끝난 갱신을 다시 하지 않도록, 끝났는지 알려 주는 검사(GitHub 예약 지연·누락 대비)
import argparse
import json
import os

import lawapi


def already_done(cursor: dict | None, status: str | None, list_date: str) -> bool:
    """job_checkpoints 'daily_update' 줄이 같은 목록 날짜로 '완료'면 참."""
    return status == "완료" and bool(cursor) and cursor.get("list_date") == list_date


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-date", required=True)
    args = ap.parse_args()
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        row = conn.execute("select cursor, status from job_checkpoints where job = 'daily_update'").fetchone()
    done = already_done(row[0] if row else None, row[1] if row else None, args.list_date)
    print(f"{args.list_date} 매일 갱신 {'이미 끝남 → 건너뜀' if done else '아직 안 함 → 실행'}", flush=True)
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"done={'true' if done else 'false'}\n")


if __name__ == "__main__":
    main()
