# 법제처 위임법령 원본을 풀어 위임 관계(법률→시행령·시행규칙·자치법규 등)를 우리 조문에 연결하고, 규칙 인용과 대조하고, relations에 적재하는 스크립트
import argparse
import gzip
import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

import lawapi
from build_relations import PARSED, load, load_docs, norm
from parse_delegated import parse_delegated
from storage import LocalStorage, make_storage

OUT = PARSED / "relations_delegated.jsonl.gz"
RULE_ROWS = PARSED / "relations_rule.jsonl.gz"
CITE_KINDS = {"인용법령", "미상"}  # 법제처의 인용 링크. 적재하지 않고 규칙 인용과 대조만 한다
DST_SOURCE = {"위임자치법규": "ordin", "위임행정규칙": "admrul"}  # 그 밖의 위임구분(시행령·시행규칙 등)은 법령


def read_raw(list_date: str, workers: int = 8) -> list[str]:
    """위임법령 원본을 로컬 사본에서 읽고, 없으면 원격 저장소에서 받아 로컬에 둔다."""
    local = LocalStorage()
    items = json.loads(gzip.decompress(local.get(f"list/law/{list_date}.json.gz")))
    keys = [f"delegated/{sid}/{mst}.xml.gz" for sid, mst in (lawapi.version_keys("delegated", i) for i in items)]
    remote = None

    def get(key):
        nonlocal remote
        if not local.exists(key):
            remote = remote or make_storage("supabase")
            if not remote.exists(key):
                return None
            local.put(key, remote.get(key))
        return gzip.decompress(local.get(key)).decode("utf-8")

    with ThreadPoolExecutor(workers) as ex:
        return [t for t in ex.map(get, keys) if t]


def article_key(jo: int | None, branch: int) -> str | None:
    return f"{jo:04d}{branch:02d}" if jo else None


def build(raws: list[str], docs, stats: Counter, unresolved: Counter, unresolved_other: Counter | None = None,
          keysets=None):
    """(적재할 위임 행 목록, 법제처 인용 링크 목록) 을 돌려준다. keysets를 주면 조문 열쇠 목록을 docs에서 만들지 않는다."""
    by_mst = {(s, d["law"]["MST"]): d for s, d in docs}
    by_name = {}
    for s, d in docs:
        if d["law"].get("현행여부") != "N":
            by_name.setdefault((s, norm(d["law"]["법령명"])), d)
    law_by_id = {d["law"]["법령ID"]: d for s, d in docs if s == "law"}
    if keysets is None:
        keysets = {(s, d["law"]["MST"]): set(a["article_key"] for a in d["articles"]) for s, d in docs}

    unresolved_other = Counter() if unresolved_other is None else unresolved_other
    rows, cites, seen = [], [], set()
    for raw in raws:
        r = parse_delegated(raw)
        src = law_by_id.get(r["law"]["법령ID"])
        if src is None:
            stats["상위 법령 못 찾음"] += len(r["links"])
            continue
        if src["law"]["MST"] != r["law"]["MST"]:
            stats["법령 버전 다름(수집 뒤 개정)"] += 1
        src_mst = src["law"]["MST"]
        for ln in r["links"]:
            stats[f"링크 {ln['kind']}"] += 1
            sk = article_key(ln["src_jo"], ln["src_branch"])
            if sk not in keysets[("law", src_mst)]:
                stats["상위 조문 없음"] += 1
                continue
            dsrc = DST_SOURCE.get(ln["kind"], "law")
            dst = by_mst.get((dsrc, ln["dst_mst"])) or by_name.get((dsrc, norm(ln["dst_name"])))
            dk = article_key(ln["dst_jo"], ln["dst_branch"])
            if ln["kind"] in CITE_KINDS:
                cites.append((src_mst, sk, dst["law"]["MST"] if dst else None, dk, ln["dst_name"]))
                continue
            if dst is None:
                if dsrc != "law":
                    # 행정규칙·자치법규는 개발 세트만 넣어 둔 상태다. 전체 적재 때 연결된다.
                    stats[f"하위 {'자치법규' if dsrc == 'ordin' else '행정규칙'}가 개발 세트 밖"] += 1
                    unresolved_other[ln["dst_name"]] += 1
                else:
                    stats["하위 법령 못 찾음"] += 1
                    unresolved[ln["dst_name"]] += 1
                continue
            dmst = dst["law"]["MST"]
            found = dk if dk in keysets[(dsrc, dmst)] else None
            if dk and not found:
                stats["하위 조문 없음"] += 1
            key = (src_mst, sk, ln["src_part"], dsrc, dmst, found)
            if key in seen:
                continue  # 한 문장 안 링크 여러 개("대통령령", "정하는")가 같은 대상을 가리킨다
            seen.add(key)
            stats[f"위임 {ln['kind']}"] += 1
            title = f" 제{ln['dst_jo']}조" + (f"의{ln['dst_branch']}" if ln["dst_branch"] else "") if dk else ""
            rows.append({"src": ["law", src_mst, sk], "dst": [dsrc, dmst], "dst_key": found, "type": "위임",
                         "scope": "외부", "granularity": "조문" if dk else "법령", "mutatis": False,
                         "src_part": ln["src_part"], "dst_part": "", "dst_text": f"「{dst['law']['법령명']}」{title}",
                         "evidence": ln["line_text"][:300], "kind": ln["kind"]})
    return rows, cites


def compare(rows, cites, stats: Counter):
    """법제처 링크와 규칙 인용을 맞대어 본다. 위임은 하위 조문이 상위 조문을 인용("법 제3조에 따라")한 것과 짝이 된다."""
    rule = set()
    for line in gzip.open(RULE_ROWS, "rt", encoding="utf-8"):
        r = json.loads(line)
        if r["dst"] and r["dst_key"]:
            rule.add((r["src"][0], r["src"][1], r["src"][2], r["dst"][0], r["dst"][1], r["dst_key"]))
    hit = sum(1 for s, sk, d, dk, _ in cites if d and dk and ("law", s, sk, "law", d, dk) in rule)
    total = sum(1 for _, _, d, dk, _ in cites if d and dk)
    stats["대조: 법제처 조문 인용 링크(대상 확인됨)"] = total
    stats["대조: 그중 규칙 인용도 찾음"] = hit
    back = [r for r in rows if r["dst_key"] and r["dst"][0] == "law"]
    rhit = sum(1 for r in back if (r["dst"][0], r["dst"][1], r["dst_key"], "law", r["src"][1], r["src"][2]) in rule)
    stats["대조: 법령 간 조문 위임"] = len(back)
    stats["대조: 그중 하위 조문이 상위 조문을 인용한 것"] = rhit


def main():
    ap = argparse.ArgumentParser(description="법제처 위임법령으로 위임 관계 만들기")
    ap.add_argument("--list-date", default="20261114")
    ap.add_argument("--files", default="law=law.jsonl.gz,admrul=admrul_dev.jsonl.gz,ordin=ordin_dev.jsonl.gz")
    ap.add_argument("--load", action="store_true", help="relations 테이블에 적재")
    args = ap.parse_args()
    files = dict(x.split("=") for x in args.files.split(","))
    raws = read_raw(args.list_date)
    docs = load_docs(files, tables=False)  # 위임 링크는 조문 단위라 별표가 필요 없다
    stats, unresolved, other = Counter(), Counter(), Counter()
    stats["원본 수"] = len(raws)
    rows, cites = build(raws, docs, stats, unresolved, other)
    compare(rows, cites, stats)
    with gzip.open(OUT, "wt", encoding="utf-8") as out:
        for row in rows:
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {"집계": dict(stats), "못 찾은 하위 법령 상위": unresolved.most_common(40),
              "개발 세트 밖 하위 행정규칙·자치법규 상위": other.most_common(20)}
    (PARSED / "relations_delegated_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1),
                                                            encoding="utf-8")
    print(json.dumps(report["집계"], ensure_ascii=False, indent=1))
    print("못 찾은 하위 법령 상위:", unresolved.most_common(15))
    if args.load:
        load(OUT, list(files), method="API", types=("위임",))


if __name__ == "__main__":
    main()
