# Supabase Storage에 보관한 원본을 로컬 data/raw로 복사하는 스크립트 (개발 세트만 또는 전체)
import argparse
import gzip
import json
from concurrent.futures import ThreadPoolExecutor

import lawapi
from storage import LocalStorage, make_storage

ID_FIELD = {"law": "법령ID", "admrul": "행정규칙ID", "ordin": "자치법규ID"}


def devset_ids(source: str) -> set[str] | None:
    """개발 세트의 ID 집합. 법령처럼 '전체'이면 None."""
    dev = json.loads((lawapi.PROJECT_ROOT / "devset" / "devset.json").read_text(encoding="utf-8"))
    ids = dev.get(source)
    return None if ids in (None, "전체") else set(ids)


def main():
    ap = argparse.ArgumentParser(description="원본을 로컬로 복사")
    ap.add_argument("--source", required=True, choices=list(ID_FIELD))
    ap.add_argument("--list-date", default="20261114")
    ap.add_argument("--all", action="store_true", help="개발 세트가 아니라 전체 복사")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()

    remote, local = make_storage("supabase"), LocalStorage()
    list_key = f"list/{args.source}/{args.list_date}.json.gz"
    raw_list = remote.get(list_key)
    local.put(list_key, raw_list)
    items = json.loads(gzip.decompress(raw_list))
    ids = None if args.all else devset_ids(args.source)
    keys = []
    for item in items:
        sid, mst = lawapi.version_keys(args.source, item)
        if ids is None or item.get(ID_FIELD[args.source]) in ids:
            keys.append(f"{args.source}/{sid}/{mst}.xml.gz")

    def copy(key: str) -> str:
        if local.exists(key):
            return "있음"
        if not remote.exists(key):
            return "원격없음"  # 아직 수집 전
        local.put(key, remote.get(key))
        return "복사"

    with ThreadPoolExecutor(args.workers) as ex:
        results = list(ex.map(copy, keys))
    counts = {r: results.count(r) for r in set(results)}
    print(f"{args.source}: 대상 {len(keys)}건 {counts}")


if __name__ == "__main__":
    main()
