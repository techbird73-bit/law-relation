# 법령 부칙의 "다른 법률의 개정"에서 동반개정 이력(X법 개정 때 함께 고친 Y법 제N조)을 뽑아 relations에 넣고, 규칙 인용의 재현율을 재는 스크립트
import argparse
import gzip
import json
import re
from collections import Counter

from build_relations import PARSED, build_index, build_loose_index, load, load_docs, loose, norm, pick

OUT = PARSED / "relations_coamend.jsonl.gz"
RULE_ROWS = PARSED / "relations_rule.jsonl.gz"
SECTION = re.compile(r"\((?:다른\s*법률|다른\s*법령|다른\s*법률\s*등)의\s*개정\)")
# "② 건축물의분양에관한법률 일부를 다음과 같이 개정한다." 항 번호(①, <23>)는 있을 수도 없을 수도 있다
ITEM = re.compile(r"(?:^|\n)\s*(?:[①-⑳㉑-㉟]|<\s*\d+\s*>)?\s*(?:법률\s*제\s*\d+\s*호\s*)?"
                  r"(?P<name>[^\n<>①-⑳]{2,100}?)\s*일부를\s*다음과\s*같이\s*개정한다\.?")
NEXT_ARTICLE = re.compile(r"\n\s*제\s*\d+\s*조(?:의\s*\d+)?\s*(?:\(|생략|삭제)")  # 부칙의 다음 조
LINE_ART = re.compile(r"^\s*제\s*(\d+)\s*조(?:\s*의\s*(\d+))?((?:\s*제\s*\d+\s*항)?(?:\s*제\s*\d+\s*호)?)")


def parse_items(text: str) -> list[dict]:
    """부칙 본문 하나에서 '다른 법률의 개정' 항목들. 반환: [{name, lines: [고친 줄…]}]."""
    out = []
    for sec in SECTION.finditer(text):
        body = text[sec.end():]
        stop = NEXT_ARTICLE.search(body)
        body = body[:stop.start()] if stop else body
        items = list(ITEM.finditer(body))
        for i, m in enumerate(items):
            chunk = body[m.end():items[i + 1].start() if i + 1 < len(items) else len(body)]
            name = m.group("name").strip()
            if "일부개정법률" in name or "전부개정법률" in name:
                continue  # 아직 시행 전인 개정법률을 고친 것. 현행 법령의 조문이 아니다
            out.append({"name": name, "lines": [ln.strip() for ln in chunk.split("\n") if LINE_ART.match(ln)]})
    return out


def build(docs, stats: Counter, targets=None, keysets=None):
    """targets를 주면 그 문서의 부칙만 본다. keysets(법령 MST → 조문 열쇠)를 주면 docs에서 만들지 않는다."""
    index, loose_index = build_index(docs), build_loose_index(docs)
    if keysets is None:
        keysets = {d["law"]["MST"]: set(a["article_key"] for a in d["articles"]) for s, d in docs}
    seen = set()
    for source, d in (docs if targets is None else targets):
        x = d["law"]
        for b in d["addenda"]:
            for item in parse_items(b["내용"]):
                stats["항목"] += 1
                if norm(item["name"]) == norm(x["법령명"]):
                    stats["다른 법이 이 법을 고친 부칙(그 법 쪽에서 셈)"] += 1
                    continue
                cands = index.get(norm(item["name"])) or loose_index.get(loose(item["name"]), [])
                hit = pick([c for c in cands if c[0] == "law"], "")
                if hit is None:
                    stats["고친 법령 못 찾음(개칭·폐지)"] += 1
                    continue
                y = hit[1]["law"]
                for ln in item["lines"]:
                    m = LINE_ART.match(ln)
                    key = f"{int(m.group(1)):04d}{int(m.group(2) or 0):02d}"
                    if key not in keysets[y["MST"]]:
                        stats["고친 조문이 지금은 없음(옛 번호)"] += 1
                        continue
                    k = (y["MST"], key, x["MST"], b["공포일자"])
                    if k in seen:
                        continue
                    seen.add(k)
                    stats["동반개정 쌍"] += 1
                    yield {"src": ["law", y["MST"], key], "dst": ["law", x["MST"]], "dst_key": None,
                           "type": "동반개정이력", "scope": "외부", "granularity": "법령", "mutatis": False,
                           "src_part": re.sub(r"\s+", "", m.group(3) or ""), "dst_part": b["공포일자"],
                           "dst_text": f"「{x['법령명']}」 개정 부칙({b['공포일자']})", "evidence": ln[:300],
                           "dst_note": None}


SUB = re.compile(r"\s*시행(령|규칙)$")


def kind_of(evidence: str, x_group: str) -> str:
    """고친 줄의 꼴. 인용형: 그 법령체계를 낫표로 인용한 문구를 고쳤다(규칙 인용으로 잡혀야 할 것).
    용어형: 낫표 없이 낱말만 바꿨다(정부조직 개편의 기관명 등 — 인용이 아니라 유사개념 쪽). 그 밖: 조문·호를 통째로 바꾸거나 신설."""
    names = [norm(SUB.sub("", n)) for n in re.findall(r"「([^」]+)」", evidence)]
    if x_group in names:
        return "인용형"
    if "「" not in evidence and re.search(r'중\s*".+?"[을를]\s*".+?"', evidence):
        return "용어형"
    return "그 밖(통째 교체·신설·다른 법 인용)"


def recall(rows: list[dict], since: str, stats: Counter, group_of: dict[str, str]):
    """동반개정 쌍(Y 조문 ↔ X 개정)을 정답으로 보고, 규칙 관계(인용·특례·위임)에 Y 조문 → X의 법령체계(법률·시행령·시행규칙)가
    있는지 잰다. 고친 줄이 그 체계를 인용한 '인용형'만 인용 재현율의 정답으로 센다. 옛 개정은 조문 번호가 바뀌었을 수 있어 since 이후만."""
    rule = set()
    for line in gzip.open(RULE_ROWS, "rt", encoding="utf-8"):
        r = json.loads(line)
        if r["dst"] and r["dst"][0] == "law":
            rule.add((r["src"][1], r["src"][2], group_of.get(r["dst"][1])))
    seen, missed = set(), []
    for r in rows:
        if r["dst_part"] < since:
            continue
        g = group_of[r["dst"][1]]
        k = (r["src"][1], r["src"][2], g)
        if k in seen:
            continue
        seen.add(k)
        kind = kind_of(r["evidence"], g)
        stats[f"정답셋({since} 이후) {kind}"] += 1
        if k in rule:
            stats[f"  그중 규칙 관계로 이어짐: {kind}"] += 1
        elif kind == "인용형":
            missed.append((r["src"][1], r["src"][2], r["dst"][1], r["evidence"]))
    return missed


def main():
    ap = argparse.ArgumentParser(description="부칙 '다른 법률의 개정'으로 동반개정 이력 만들기")
    ap.add_argument("--since", default="20200101", help="재현율을 셀 개정 공포일 하한")
    ap.add_argument("--load", action="store_true")
    args = ap.parse_args()
    docs = load_docs({"law": "law.jsonl.gz"}, tables=False)
    stats = Counter()
    rows = list(build(docs, stats))
    with gzip.open(OUT, "wt", encoding="utf-8") as out:
        for r in rows:
            out.write(json.dumps(r, ensure_ascii=False) + "\n")
    names = {d["law"]["MST"]: d["law"]["법령명"] for _, d in docs}
    group_of = {mst: norm(SUB.sub("", n)) for mst, n in names.items()}
    missed = recall(rows, args.since, stats, group_of)
    report = {"집계": dict(stats),
              "인용형인데 규칙 관계로 못 이은 쌍 예시": [(names[y], k, names[x], ev) for y, k, x, ev in missed[:60]]}
    (PARSED / "relations_coamend_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report["집계"], ensure_ascii=False, indent=1))
    if args.load:
        load(OUT, ["law"], method="규칙", types=("동반개정이력",))


if __name__ == "__main__":
    main()
