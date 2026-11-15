# 개발용 표본 세트(법령 전체, 행정규칙 종류별 10%, 자치법규는 시도별 지자체 10% 통째로)를 고정 시드로 뽑는 스크립트
import argparse
import gzip
import json
import math
import random
from collections import Counter, defaultdict

import lawapi
from storage import make_storage

OUT = lawapi.PROJECT_ROOT / "devset" / "devset.json"


def _pick(group: list, rate: float, rng: random.Random) -> list:
    """한 묶음에서 rate 비율(올림, 최소 1개)을 뽑는다. 정렬 후 뽑아 실행마다 결과가 같다."""
    group = sorted(group)
    return rng.sample(group, max(1, math.ceil(len(group) * rate)))


def sample_admrul(items: list[dict], rate: float, seed: int) -> list[str]:
    """행정규칙ID를 종류(고시·훈령·예규 등)별로 rate만큼 뽑는다. 드문 종류도 최소 1건 들어간다."""
    rng = random.Random(seed)
    by_kind = defaultdict(set)
    for i in items:
        by_kind[i.get("행정규칙종류") or "기타"].add(i["행정규칙ID"])
    picked = []
    for kind in sorted(by_kind):
        picked += _pick(list(by_kind[kind]), rate, rng)
    return sorted(picked)


# 통합·개칭 전 기관명(실측: "(구)광주광역시", "(구)전라남도", "제주도교육청")을 지금 시도로 모은다.
SIDO_ALIAS = {"광주광역시": "전남광주통합특별시", "전라남도": "전남광주통합특별시", "제주도": "제주특별자치도"}


def sido(org: str) -> str:
    """지자체기관명의 첫 낱말이 시도다. 예: '강원특별자치도 평창군' → '강원특별자치도'.
    교육청과 '(구)' 기관은 따로 한 묶음이 되면 묶음마다 최소 1곳씩 뽑혀 비율이 부풀므로 해당 시도에 넣는다."""
    head = org.split()[0] if org.strip() else ""
    head = head.removeprefix("(구)").removesuffix("교육청")
    return SIDO_ALIAS.get(head, head)


def sample_ordin(items: list[dict], rate: float, seed: int) -> tuple[list[str], list[str]]:
    """시도마다 지자체기관을 rate만큼 골라, 고른 기관의 자치법규를 모두 넣는다. (기관 목록, 자치법규ID 목록)"""
    rng = random.Random(seed)
    orgs_by_sido = defaultdict(set)
    for i in items:
        orgs_by_sido[sido(i.get("지자체기관명", ""))].add(i.get("지자체기관명", ""))
    orgs = []
    for s in sorted(orgs_by_sido):
        orgs += _pick(list(orgs_by_sido[s]), rate, rng)
    chosen = set(orgs)
    ids = sorted({i["자치법규ID"] for i in items if i.get("지자체기관명", "") in chosen})
    return sorted(orgs), ids


def load_list(storage, source: str, date: str) -> list[dict]:
    return json.loads(gzip.decompress(storage.get(f"list/{source}/{date}.json.gz")))


def main():
    ap = argparse.ArgumentParser(description="개발용 표본 세트 만들기")
    ap.add_argument("--rate", type=float, default=0.10)
    ap.add_argument("--seed", type=int, default=20261115)
    ap.add_argument("--list-date", default="20261114")
    ap.add_argument("--storage", default="supabase", choices=["auto", "local", "supabase"])
    ap.add_argument("--sources", default="admrul,ordin", help="이번에 새로 뽑을 대상. 나머지는 기존 파일 값을 유지")
    args = ap.parse_args()

    storage = make_storage(args.storage)
    dev = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    dev.update({"설명": "법령은 전체, 행정규칙은 종류별 표본, 자치법규는 시도별로 고른 지자체의 전체. ID는 개정돼도 바뀌지 않는 ID",
                "seed": args.seed, "rate": args.rate, "list_date": args.list_date, "law": "전체"})
    for source in args.sources.split(","):
        items = load_list(storage, source, args.list_date)
        if source == "admrul":
            ids = sample_admrul(items, args.rate, args.seed)
            dev["admrul"] = ids
            total = len({i["행정규칙ID"] for i in items})
            kinds = Counter(i.get("행정규칙종류") for i in items if i["행정규칙ID"] in set(ids))
            print(f"행정규칙 {len(ids)} / {total} ({len(ids) / total:.1%}) 종류 {len(kinds)}개")
        elif source == "ordin":
            orgs, ids = sample_ordin(items, args.rate, args.seed)
            dev["ordin_orgs"], dev["ordin"] = orgs, ids
            total = len({i["자치법규ID"] for i in items})
            n_orgs = len({i.get("지자체기관명") for i in items})
            print(f"자치법규 {len(ids)} / {total} ({len(ids) / total:.1%}), 지자체 {len(orgs)} / {n_orgs}")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(dev, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"저장: {OUT}")


if __name__ == "__main__":
    main()
