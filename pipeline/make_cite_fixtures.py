# 인용 추출기 고정 시험 자료 만들기: 전수 덤프에서 까다로운 유형(범위·특례·준용·추정 약칭·대상 미상·같은 법 시행령·괄호 이어받기 등)의 조문을 골라 web/lib/fixtures/cite_cases.json에 쓴다
import gzip
import json
import re

import lawapi
import parse_citations as pc
from build_relations import norm

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
VERIFY = lawapi.PROJECT_ROOT / "data" / "verify"
OUT = lawapi.PROJECT_ROOT / "web" / "lib" / "fixtures" / "cite_cases.json"
PER = 4  # 유형마다 고를 조문 수
FILES = [("law", "law.jsonl.gz"), ("admrul", "admrul.jsonl.gz"), ("ordin", "ordin.jsonl.gz"), ("eflaw", "eflaw.jsonl.gz")]

# 유형 이름 → (조문 본문, Python 결과 행 목록)을 보고 해당하는지
TESTS = {
    "범위": lambda t, r: any(x[4] for x in r),
    "특례": lambda t, r: any(x[5] == "특례" for x in r),
    "준용": lambda t, r: any(x[6] for x in r),
    "추정 약칭": lambda t, r: any(x[10] for x in r),
    "대상 미상": lambda t, r: any(x[0] and x[0].startswith("?") for x in r),
    "같은 법 시행령": lambda t, r: re.search(r"같은\s*법\s*시행령\s*제", t) and any(x[0] and x[0].endswith("시행령") for x in r),
    "괄호 안 이어받기": lambda t, r: re.search(r"제\d+조\([^)]*제\d+조", t) and len(r) >= 3,
    "목까지": lambda t, r: any("목" in (x[3] or "") for x in r),
    "법령 단위": lambda t, r: any(x[7] == "법령" for x in r),
    "같은 조": lambda t, r: "같은 조" in t and len(r) >= 2,
    "범위 한정 약칭": lambda t, r: re.search(r"이하\s*이\s*[조항호목]에서", t) and r,
    "낫표 없는 법령 이름": lambda t, r: any(x[0] and f"「{x[0]}」" not in t and not x[0].startswith("?") and x[0] in t for x in r),
    "전각 숫자": lambda t, r: re.search(r"제\s*[０-９]", t) and r,
    "부칙 인용 건너뜀": lambda t, r: re.search(r"부\s*칙\s*제\d+조", t) and r,
    "동법 옛 표기": lambda t, r: re.search(r"(?<![가-힣])동\s*법", t) and r,
}


def small_doc(d) -> bool:
    """약칭 정의 조문까지 합쳐도 짧은 문서만 고른다(시험 자료를 작게)."""
    return sum(len(a["본문"]) for a in d["articles"] if a.get("article_key") == "000100"
               or re.search(r"이하\s*[“\"'‘]|이하\s*이\s*[장절]에서", a["본문"])) < 6000


def main():
    names = set(json.loads((VERIFY / "known.json").read_text(encoding="utf-8")))
    picked: dict[str, list] = {k: [] for k in TESTS}
    for source, fname in FILES:
        src = gzip.open(PARSED / fname, "rt", encoding="utf-8")
        for line in gzip.open(VERIFY / f"py_{source}.jsonl.gz", "rt", encoding="utf-8"):
            P = json.loads(line)
            d = json.loads(next(src))
            for i, a in enumerate(d["articles"]):
                r = P["r"][i]
                for k, f in TESTS.items():
                    if len(picked[k]) < PER and len(a["본문"]) < 3000 and small_doc(d) and f(a["본문"], r) and (source, P["mst"]) not in {(c[0], c[1]) for c in picked[k]}:
                        picked[k].append((source, P["mst"], d, i))
            if all(len(v) >= PER for v in picked.values()):
                break
    cases = []
    for k, items in picked.items():
        for source, mst, d, i in items:
            arts = d["articles"]
            # 시험에서는 이름 집합 전체 대신 이 문서가 묻는 이름만 쓴다. 같은 결과가 나오도록 줄인 집합으로 다시 계산한다
            asked = set()
            def known(n, asked=asked):
                asked.add(norm(n))
                return norm(n) in names
            alias_source = "law" if source == "eflaw" else source
            pc.extract(arts[i]["본문"], pc.build_aliases(d["law"]["법령명"], arts, known, alias_source), known)
            small = sorted(asked & names)
            kn = lambda n, s=set(small): norm(n) in s  # noqa: E731
            # 약칭은 문서 전체 조문에서 만들므로, 정의가 있는 조문만 남겨 자료를 줄인다
            keep = [a for j, a in enumerate(arts) if j == i or a.get("article_key") == "000100"
                    or re.search(r"이하\s*[“\"'‘]|이하\s*이\s*[장절]에서", a["본문"])]
            keep = [{"article_key": a.get("article_key"), "본문": a["본문"]} for a in keep]  # 추출에 쓰는 칸만
            al = pc.build_aliases(d["law"]["법령명"], keep, kn, alias_source)
            out = pc.extract(arts[i]["본문"], al, kn)
            cases.append({"kind": k, "source": alias_source, "name": d["law"]["법령명"], "articles": keep,
                          "target": [a["본문"] for a in keep].index(arts[i]["본문"]), "known": small,
                          "expected": [[c["law"], c["jo"], c["branch"], c["part"], list(c["range_to"]) if c["range_to"] else None,
                                        c["type"], c["mutatis"], c["level"], c["start"], c["text"], c["inferred"]] for c in out]})
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(cases, ensure_ascii=False, indent=0), encoding="utf-8")
    print({k: len(v) for k, v in picked.items()}, "→", OUT, f"{OUT.stat().st_size:,}바이트")


if __name__ == "__main__":
    main()
