# 법령·행정규칙·자치법규의 목록과 본문 원본을 받아 저장소에 보관하는 수집기 (끊겨도 이어서 실행)
import argparse
import gzip
import json
import math
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from pathlib import Path

import lawapi
from storage import make_storage

SOURCES = {"law": "법령", "admrul": "행정규칙", "ordin": "자치법규", "delegated": "위임법령", "eflaw": "시행예정 법령"}
# 위임법령은 따로 목록이 없어 법령 목록을 그대로 쓴다.
LIST_SOURCE = {"delegated": "law"}
STATE_DIR = lawapi.PROJECT_ROOT / "data" / "state"
OC_PATTERN = re.compile(r"OC=[^&\"'<>\s]*")


def redact(text: str) -> str:
    """응답 속 링크에 들어 있는 인증키를 가린다. 원본을 공유 저장소에 둘 때 키가 새지 않게 한다."""
    return OC_PATTERN.sub("OC=***", text)


def strip_item(item: dict) -> dict:
    """목록 항목에서 인증키가 들어 있는 상세링크 필드를 뺀다."""
    return {k: v for k, v in item.items() if not k.endswith("상세링크")}


def body_key(source: str, item: dict) -> str:
    sid, mst = lawapi.version_keys(source, item)
    if not mst:
        raise ValueError(f"버전 일련번호가 없는 항목: {item}")
    return f"{source}/{sid or '_'}/{mst}.xml.gz"


# 목록 한 쪽이 실패하면 기다렸다 다시 묻는 간격(초). 2026-11-20 03:00 실행이 행정규칙 목록 150쪽에서 DNS 오류 한 번으로
# 통째로 멈췄다(lawapi.fetch의 재시도는 합쳐 3초뿐). 2026-12-06에는 법제처 DNS 장애가 9분을 넘겨 그때의 상한(약 9분)으로도
# 멈췄다. 합쳐 약 19분까지 기다린다
LIST_RETRY_WAITS = (10, 30, 60, 120, 300, 300, 300)
LIST_RETRIES: dict[str, int] = {}   # 대상별 목록 재시도 횟수(운영 대시보드에 남긴다)


def fetch_page_patient(fetch_page, source, page, waits=LIST_RETRY_WAITS, sleep=time.sleep):
    for wait in (*waits, None):
        try:
            return fetch_page(source, page)
        except lawapi.LawApiUnavailable as e:
            if wait is None:
                raise
            print(f"  [{SOURCES[source]}] 목록 {page}쪽 실패, {wait}초 뒤 다시: {e}", flush=True)
            LIST_RETRIES[source] = LIST_RETRIES.get(source, 0) + 1
            sleep(wait)


def collect_list(source, storage, fetch_page, today, save_every=50, sleep=time.sleep, workers=1) -> list[dict]:
    """목록 전체를 받아 날짜별 스냅숏으로 저장한다. 오늘 스냅숏이 있으면 그것을 쓴다.
    workers개 쪽을 동시에 받는다(2026-11-20: 자치법규 1,624쪽을 한 쪽씩 받느라 수집이 2시간 넘게 걸렸다).
    중간 저장(ckpt_key)은 원본과 같은 저장소에 둔다. 2026-12-06에 자치법규 1,537쪽까지 받고 멈췄는데, 중간 저장이
    실행 서버 로컬에만 있어 재실행이 1쪽부터 다시 받느라 1시간 41분이 더 걸렸다."""
    snap_key = f"list/{source}/{today}.json.gz"
    if storage.exists(snap_key):
        return json.loads(gzip.decompress(storage.get(snap_key)))

    ckpt_key = f"list/{source}/{today}.partial.json.gz"
    if storage.exists(ckpt_key):
        state = json.loads(gzip.decompress(storage.get(ckpt_key)))
        print(f"  [{SOURCES[source]}] 중간 저장에서 이어 받음: {state['next_page']}쪽부터", flush=True)
    else:
        state = {"next_page": 1, "total": None, "items": []}

    page = state["next_page"]
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        while True:
            # 전체 쪽수를 모르면(첫 쪽) 한 쪽만 받는다
            last = math.ceil(state["total"] / 100) if state["total"] is not None else page
            batch = list(range(page, max(page, min(page + workers - 1, last)) + 1))
            results = list(pool.map(lambda p: fetch_page_patient(fetch_page, source, p, sleep=sleep), batch))
            empty = False
            for total, items in results:
                state["total"] = total
                state["items"] += [strip_item(i) for i in items]
                empty = empty or not items
            before, page = page, page + len(batch)
            state["next_page"] = page
            if (page - 1) // save_every > (before - 1) // save_every:
                try:
                    storage.put(ckpt_key, gzip.compress(json.dumps(state, ensure_ascii=False).encode("utf-8")))
                except Exception as e:  # 중간 저장은 보조 기능이라 실패해도 수집은 이어 간다
                    print(f"  [{SOURCES[source]}] 중간 저장 실패(수집은 계속): {e}", flush=True)
                print(f"  [{SOURCES[source]}] 목록 {page - 1}/{math.ceil(total / 100)}쪽", flush=True)
            if empty or page > math.ceil(state["total"] / 100):
                break

    # 수집 도중 목록이 바뀌면 같은 항목이 두 번 올 수 있어 버전 일련번호로 중복을 없앤다.
    seen, unique = set(), []
    for item in state["items"]:
        mst = lawapi.version_keys(source, item)[1]
        if mst not in seen:
            seen.add(mst)
            unique.append(item)
    if len(unique) != state["total"]:
        print(f"  [{SOURCES[source]}] 주의: 전체 {state['total']:,}건인데 {len(unique):,}건을 받았습니다 (수집 중 목록 변동 가능)")

    storage.put(snap_key, gzip.compress(json.dumps(unique, ensure_ascii=False).encode("utf-8")))
    storage.delete(ckpt_key)
    return unique


def manifest_key(source: str) -> str:
    return f"manifest/{source}.json.gz"


def load_manifest(storage, source) -> set[str]:
    """이미 받은 본문 파일 목록. 원격 저장소에 19만 번 존재 여부를 묻지 않으려고 따로 둔다."""
    key = manifest_key(source)
    if not storage.exists(key):
        return set()
    return set(json.loads(gzip.decompress(storage.get(key))))


def save_manifest(storage, source, keys: set[str]) -> None:
    storage.put(manifest_key(source), gzip.compress(json.dumps(sorted(keys)).encode("utf-8")))


def fetch_one(source, item, storage, fetch_body) -> str:
    """본문 하나를 받아 저장하고 저장 경로를 돌려준다."""
    key = body_key(source, item)
    text = fetch_body(lawapi.body_params(source, item))
    # 깨진 XML이나 오류 응답, 기본정보가 없는 본문(없는 판 안내 등)은 저장하지 않는다. 목록 파일에 안 들어가니 다음 실행에서 다시 받는다
    lawapi.check_body(source, lawapi.parse_checked(text))
    storage.put(key, gzip.compress(redact(text).encode("utf-8")))
    return key


def collect_bodies(source, items, storage, fetch_body, workers=1, deadline=None, limit=0,
                   failed_log: Path | None = None, manifest_every=500) -> dict:
    """목록 파일에 없는 본문만 받는다. 목록 파일은 manifest_every건마다, 그리고 끝날 때 저장한다.

    갑자기 끊기면 마지막 저장 이후 받은 것(최대 manifest_every건)은 다음 실행에서 다시 받는다.
    """
    stats = {"저장": 0, "건너뜀": 0, "실패": 0, "중단": False}
    done_keys = load_manifest(storage, source)

    def run(item):
        try:
            return item, fetch_one(source, item, storage, fetch_body), None
        except Exception as e:  # 한 건이 실패해도 나머지는 계속 받는다
            return item, None, str(e)

    todo = []
    for item in items:
        if body_key(source, item) in done_keys:
            stats["건너뜀"] += 1
        else:
            todo.append(item)

    chunk = max(1, workers) * 4
    pos, last_report, last_saved = 0, 0, 0
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        while pos < len(todo):
            if (deadline and time.monotonic() > deadline) or (limit and stats["저장"] >= limit):
                stats["중단"] = True
                break
            size = min(chunk, limit - stats["저장"]) if limit else chunk
            batch, pos = todo[pos:pos + size], pos + size
            for item, key, error in pool.map(run, batch):
                if key:
                    stats["저장"] += 1
                    done_keys.add(key)
                else:
                    stats["실패"] += 1
                if error and failed_log:
                    failed_log.parent.mkdir(parents=True, exist_ok=True)
                    with failed_log.open("a", encoding="utf-8") as f:
                        f.write(json.dumps({"시각": datetime.now().isoformat(timespec="seconds"),
                                            "항목": item, "오류": error}, ensure_ascii=False) + "\n")
            done = stats["저장"] + stats["실패"]
            if done - last_report >= 500:
                last_report = done
                print(f"  [{SOURCES[source]}] 본문 저장 {stats['저장']:,} / 실패 {stats['실패']:,} / 남은 {len(todo) - pos:,}")
            if stats["저장"] - last_saved >= manifest_every:
                last_saved = stats["저장"]
                save_manifest(storage, source, done_keys)
    if stats["저장"] != last_saved:
        save_manifest(storage, source, done_keys)
    return stats


def main():
    ap = argparse.ArgumentParser(description="법제처 원본 수집기")
    ap.add_argument("--sources", default="law,admrul,ordin", help="쉼표로 구분: law, admrul, ordin, delegated, eflaw(시행예정 법령)")
    ap.add_argument("--list-date", default="", help="이 날짜(YYYYMMDD)의 목록 스냅숏을 쓴다. 비우면 오늘")
    ap.add_argument("--phase", choices=["all", "list", "bodies"], default="all")
    ap.add_argument("--workers", type=int, default=1, help="동시 요청 수. 법제처 차단 위험이 있어 작게 유지")
    ap.add_argument("--max-minutes", type=float, default=0, help="이 시간이 지나면 멈춤 (0은 제한 없음)")
    ap.add_argument("--limit", type=int, default=0, help="대상별 새로 저장할 최대 건수 (0은 제한 없음)")
    ap.add_argument("--storage", choices=["auto", "local", "supabase"], default="auto",
                    help="auto는 Supabase 설정이 있으면 Supabase, 없으면 로컬")
    ap.add_argument("--keep-awake", action="store_true",
                    help="Windows에서 이 프로그램이 도는 동안만 절전 진입을 막음 (끝나면 자동 해제)")
    args = ap.parse_args()

    if args.keep_awake and sys.platform == "win32":
        import ctypes
        ES_CONTINUOUS, ES_SYSTEM_REQUIRED = 0x80000000, 0x00000001
        ctypes.windll.kernel32.SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)

    oc = lawapi.load_oc()
    storage = make_storage(args.storage)
    print(f"저장소: {storage.name}")
    today = args.list_date or date.today().strftime("%Y%m%d")
    deadline = time.monotonic() + args.max_minutes * 60 if args.max_minutes else None

    def fetch_page(source, page):
        return lawapi.search_page(source, page, oc)

    def fetch_body(params):
        return lawapi.fetch("lawService.do", params, oc)

    summary = {}
    for source in args.sources.split(","):
        label = SOURCES[source]
        t_src = time.monotonic()
        print(f"[{label}] 목록 수집")
        items = collect_list(LIST_SOURCE.get(source, source), storage, fetch_page, today, workers=args.workers)
        print(f"[{label}] 목록 {len(items):,}건")
        summary[f"{label} 목록"] = len(items)
        summary[f"{label} 목록 분"] = round((time.monotonic() - t_src) / 60, 1)
        if args.phase == "list":
            continue
        stats = collect_bodies(source, items, storage, fetch_body, args.workers, deadline, args.limit,
                               STATE_DIR / f"failed_{source}.jsonl")
        print(f"[{label}] 본문: 저장 {stats['저장']:,}, 건너뜀 {stats['건너뜀']:,}, 실패 {stats['실패']:,}"
              + (" (시간·건수 제한으로 중단, 다시 실행하면 이어서 받음)" if stats["중단"] else ""))
        for k in ("저장", "건너뜀", "실패"):
            summary[f"{label} {k}"] = stats[k]
        if stats["중단"]:
            summary[f"{label} 중단"] = 1
        summary[f"{label} 분"] = round((time.monotonic() - t_src) / 60, 1)
        if deadline and time.monotonic() > deadline:
            break
    return summary


if __name__ == "__main__":
    import run_log
    started, t0 = datetime.now(timezone.utc), time.monotonic()
    result = {}
    try:
        result = main() or {}
    except SystemExit as e:
        if e.code not in (0, None):  # --help 같은 정상 종료는 남기지 않는다
            run_log.record("collect_raw", started, "실패", {"목록 재시도": dict(LIST_RETRIES)}, f"SystemExit: {e.code}")
        raise
    except BaseException as e:
        run_log.record("collect_raw", started, "실패", {"목록 재시도": dict(LIST_RETRIES)}, f"{type(e).__name__}: {e}")
        raise
    run_log.record("collect_raw", started, "완료",
                   {**result, "목록 재시도": dict(LIST_RETRIES), "걸린 초": round(time.monotonic() - t0)})
