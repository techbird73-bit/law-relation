# 매일 갱신 예비 실행이 오늘(목록 날짜) 이미 끝난 갱신을 다시 하지 않도록, 끝났는지 알려 주는 검사(GitHub 예약 지연·누락 대비)
import argparse
import json
import os
from datetime import datetime, timedelta, timezone

import lawapi


EARLIEST_HOUR = 5  # 한국시각 이 시각 전에 시작한 실행은 갱신하지 않는다


def already_done(cursor: dict | None, status: str | None, list_date: str) -> bool:
    """job_checkpoints 'daily_update' 줄이 같은 목록 날짜로 '완료'면 참."""
    return status == "완료" and bool(cursor) and cursor.get("list_date") == list_date


def too_early(now_kst: datetime) -> bool:
    """새벽(한국시각 05시 전) 실행이면 참. 그날 공포분이 법제처 목록에 아직 없어 '오늘 갱신 완료'만 차지하게 된다.
    12-16: GitHub이 늦춘 예약 실행이 00:12에 돌아 그날 갱신으로 기록되고, 06:00 실행이 건너뛰어 그날 법령·행정규칙이 빠졌다."""
    return now_kst.hour < EARLIEST_HOUR


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--list-date", required=True)
    args = ap.parse_args()
    if too_early(datetime.now(timezone(timedelta(hours=9)))):
        print(f"한국시각 {EARLIEST_HOUR}시 전 실행 → 건너뜀(그날 공포분이 아직 목록에 없음)", flush=True)
        write_output(True)
        return
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        row = conn.execute("select cursor, status from job_checkpoints where job = 'daily_update'").fetchone()
    done = already_done(row[0] if row else None, row[1] if row else None, args.list_date)
    print(f"{args.list_date} 매일 갱신 {'이미 끝남 → 건너뜀' if done else '아직 안 함 → 실행'}", flush=True)
    write_output(done)


def write_output(done: bool) -> None:
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write(f"done={'true' if done else 'false'}\n")


if __name__ == "__main__":
    main()
