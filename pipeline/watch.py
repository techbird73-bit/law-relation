# 매일 아침 갱신 지연·사이트 응답·AI 사용액을 확인하고 문제가 있으면 목록을 출력하고 실패로 끝나는 감시기(8-2)
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import lawapi

KST = timezone(timedelta(hours=9))
SITE = "https://kor-lawweave.app"  # 2026-11-21 새 도메인. 도메인·인증서 문제까지 함께 감시한다
STALE_HOURS = 36      # 매일 갱신 완료가 이보다 오래되면 경고(실행이 아예 안 된 날도 잡는다)
TIMEOUT = 10          # 화면·API 응답 한도(초)
AI_CAP = 20.0         # 월 AI 상한(달러), daily_update.AI_CAP과 같게
AI_WARN = 0.8         # 상한의 이 비율을 넘으면 경고
PAGES = [
    ("첫 화면", "/"),
    ("관계도 API(주민등록법)", "/api/graph?name=" + urllib.parse.quote("주민등록법")),
    ("문서 관계도 API(인천광역시 도시계획 조례)", "/api/graph?doc=ordin:2140009"),
]


def judge(now: datetime, last_done: datetime | None, spent: float, pages: list[tuple[str, int | None, float, str]]) -> list[str]:
    """확인 결과를 받아 문제 목록을 돌려준다. pages: (이름, 상태코드 또는 None, 걸린 초, 오류)"""
    problems = []
    if last_done is None:
        problems.append("매일 갱신 완료 기록이 없습니다")
    elif now - last_done > timedelta(hours=STALE_HOURS):
        hours = (now - last_done).total_seconds() / 3600
        problems.append(f"매일 갱신이 {hours:.0f}시간째 끝나지 않았습니다(마지막 완료 {last_done.astimezone(KST):%Y-%m-%d %H:%M})")
    for name, status, secs, err in pages:
        if status != 200:
            problems.append(f"{name} 응답 이상: {status or err}")
        elif secs > TIMEOUT:
            problems.append(f"{name} 응답이 느립니다({secs:.1f}초)")
    if spent >= AI_CAP * AI_WARN:
        problems.append(f"이번 달 AI 사용액 {spent:.2f}달러가 상한 {AI_CAP:.0f}달러의 {AI_WARN:.0%}를 넘었습니다")
    return problems


def fetch(path: str) -> tuple[int | None, float, str]:
    t = time.monotonic()
    try:
        req = urllib.request.Request(SITE + path, headers={"User-Agent": "law-relation-watch"})
        with urllib.request.urlopen(req, timeout=TIMEOUT * 3) as r:
            r.read()
            return r.status, time.monotonic() - t, ""
    except urllib.error.HTTPError as e:
        return e.code, time.monotonic() - t, ""
    except Exception as e:  # 연결 실패·시간 초과도 문제로 적는다
        return None, time.monotonic() - t, type(e).__name__


def main() -> None:
    import psycopg
    now = datetime.now(timezone.utc)
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        row = conn.execute("select updated_at from job_checkpoints where job = 'daily_update' and status = '완료'").fetchone()
        sp = conn.execute("select cursor from job_checkpoints where job = 'ai_spend'").fetchone()
    spent = float(((sp[0] if sp else None) or {}).get(now.astimezone(KST).strftime("%Y-%m"), 0))
    pages = []
    for name, path in PAGES:
        status, secs, err = fetch(path)
        print(f"{name}: {status or err}, {secs:.1f}초")
        pages.append((name, status, secs, err))
    last = row[0] if row else None
    print(f"마지막 갱신 완료: {last.astimezone(KST):%Y-%m-%d %H:%M}" if last else "마지막 갱신 완료: 없음")
    print(f"이번 달 AI 사용액: {spent:.2f}달러")
    problems = judge(now, last, spent, pages)
    for p in problems:
        print("문제:", p)
    import run_log
    run_log.record("watch", now, "경고" if problems else "정상",
                   {**{f"{name} 초": round(secs, 1) for name, _, secs, _ in pages},
                    **{f"{name} 응답": status or err for name, status, _, err in pages},
                    "문제": problems, "이번 달 AI 사용액(달러)": round(spent, 2)})
    if problems:
        sys.exit(1)
    print("이상 없음")


if __name__ == "__main__":
    main()
