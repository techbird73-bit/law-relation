# 수집·매일 갱신·아침 감시 실행 한 번을 run_log 표에 남기는 공용 함수(운영 대시보드 /admin용)
import json
import os
import re
from datetime import datetime

import lawapi


def where() -> str:
    return "Actions" if os.environ.get("GITHUB_ACTIONS") else "이 PC"


def record(job: str, started: datetime, status: str, stats: dict, error: str | None = None) -> None:
    """기록이 실패해도 본 작업 결과는 그대로 둔다. 오류 문구에 섞일 수 있는 연결 주소는 가린다."""
    url = lawapi.env("SUPABASE_DB_URL")
    if not url:
        return
    if error:
        error = re.sub(r"://[^@\s]+@", "://****@", error)[:500]
    import psycopg
    try:
        with psycopg.connect(url, connect_timeout=15) as conn:
            conn.execute("insert into run_log (job, started_at, status, stats, error) values (%s, %s, %s, %s, %s)",
                         (job, started, status, json.dumps({**stats, "실행 위치": where()}, ensure_ascii=False, default=str), error))
    except Exception as e:
        print(f"실행 기록 실패: {type(e).__name__}", flush=True)
