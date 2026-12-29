# 법령 부칙의 "「옛 이름」을 「새 이름」으로 한다"에서 개칭 별칭표(옛 이름 → 현행 법령)를 만드는 스크립트(7-1)
import argparse
import gzip
import json
import re
from collections import Counter, defaultdict

from build_relations import PARSED, norm

OUT = PARSED / "aliases.json"
DOMINANT = 5
HEAD = re.compile(r"^\s*부칙\s*\(([^)]+)\)")
# 제4조제1항 중 "「A」"을 각각 "「B」"으로 한다. 따옴표 안 첫 「」만 본다(뒤에 붙은 '에 따른 ○○특별회계' 같은 말은 무시)
SWAP = re.compile(r'"[^"「]*「([^」]+)」[^"]*"\s*[을를]\s*(?:각각\s*)?"[^"「]*「([^」]+)」[^"]*"\s*(?:으)?로\s*한다')


DECREE = re.compile(r"\s*시행(령|규칙)$")


def base(name: str) -> str:
    return norm(DECREE.sub("", name))


def renames(text: str, own: str) -> list[tuple[str, str]]:
    """부칙 하나에서 (옛 이름, 새 이름). 부칙을 낸 법(머리의 괄호, 없으면 이 문서 own)과 새 이름이 같은 체계일 때만
    개칭으로 본다(법률이 바뀌면 시행령 부칙이 따라 고치기도 한다). 다른 법이 인용을 바꾼 것(폐지된 법 대신 다른 법을
    가리키게 한 것 등)은 개칭이 아니라서 뺀다."""
    head = HEAD.match(text)
    me = base(head.group(1) if head else own)
    return [(a.strip(), b.strip()) for a, b in SWAP.findall(text)
            if base(b) == me and norm(a) != norm(b) and level(a) == level(b)]


def level(name: str) -> str:
    """법률·시행령·시행규칙 단계. 개칭은 같은 단계끼리만 본다(시행령 인용을 다른 법률로 바꾼 것은 조문 이관이다)."""
    m = DECREE.search(name)
    return m.group(1) if m else ""


def build(docs: list[dict]) -> tuple[list[dict], list[dict]]:
    """반환: (쓸 별칭, 갈라져서 쓰지 않는 옛 이름). docs는 현행 법령 파싱 결과."""
    current = {}
    for d in docs:
        current[norm(d["law"]["법령명"])] = d["law"]
        if d["law"].get("약칭"):
            current.setdefault(norm(d["law"]["약칭"]), d["law"])
    edges = defaultdict(lambda: defaultdict(list))   # 옛 열쇠 → 새 열쇠 → 근거
    names = {}
    for d in docs:
        for b in d["addenda"]:
            for a, n in renames(b["내용"], d["law"]["법령명"]):
                names.setdefault(norm(a), a)
                names.setdefault(norm(n), n)
                edges[norm(a)][norm(n)].append(f"{d['law']['법령명']} 부칙({b['공포일자']})")

    # 한 옛 이름이 여러 새 이름으로 바뀐 경우, 근거가 한쪽으로 크게 쏠리면(DOMINANT배 이상) 그쪽만 남긴다.
    # 예: 수질 및 수생태계 보전에 관한 법률 → 물환경보전법 548, 환경오염시설법 14(일부 조문만 옮겨 감).
    # 문화재보호법(72:20:20…)·부동산 가격공시 및 감정평가법(260:139)처럼 정말 나뉜 것은 그대로 갈라짐으로 둔다
    for old, outs in edges.items():
        top = sorted(outs.items(), key=lambda kv: -len(kv[1]))
        if len(top) > 1 and len(top[0][1]) >= DOMINANT * len(top[1][1]):
            edges[old] = defaultdict(list, {top[0][0]: top[0][1]})

    def resolve(key: str, seen=()) -> set[str]:
        """옛 이름을 따라가 현행 이름에 닿을 때까지(개칭이 여러 번이면 사슬)."""
        if key in current:
            return {key}
        out = set()
        for nxt in edges.get(key, {}):
            if nxt not in seen:
                out |= resolve(nxt, seen + (key,))
        return out

    # 법률이 개칭되면 그 시행령·시행규칙도 따라 바뀐다. 옛 이름 + 시행령 → 새 이름 + 시행령(현행에 있을 때만)
    # 옛 법률이 지금도 현행이면(일부 조문만 다른 법으로 옮긴 것) 따르지 않는다. 법률이 나뉘었으면 시행령도 후보가 여럿이 돼 갈라짐으로 남는다
    derived = defaultdict(lambda: defaultdict(list))
    for old in list(edges):
        if old in current:
            continue
        for end in resolve(old):   # 사슬(옛 → 중간 → 현행)이면 마지막 현행 이름의 시행령
            new_name = current[end]["법령명"]
            for suffix in (" 시행령", " 시행규칙"):
                o, n = norm(names[old] + suffix), norm(new_name + suffix)
                if n in current and o not in edges:
                    names.setdefault(o, names[old] + suffix)
                    derived[o][n].append("법률 개칭에서 따름: " + names[old])
    edges.update(derived)

    good, split = [], []
    for old in sorted(edges):
        if old in current:
            continue  # 지금도 쓰는 이름(같은 이름을 다시 쓴 경우 포함)은 별칭이 아니다
        ends = resolve(old)
        laws = {current[e]["법령ID"]: current[e] for e in ends}
        ev = sorted({x for v in edges[old].values() for x in v})[:3]
        if len(laws) == 1:
            law = next(iter(laws.values()))
            good.append({"옛 이름": names[old], "법령ID": law["법령ID"], "현행 이름": law["법령명"], "근거": ev})
        elif laws:
            split.append({"옛 이름": names[old], "후보": sorted(l["법령명"] for l in laws.values()), "근거": ev})
    return good, split


def renamed_from_history(cur, min_count: int = 2) -> dict[str, str]:
    """매일 갱신이 새 판으로 옮겨 온 기존 관계의 원문 표기(옛 이름)와 실제 대상(현행 법령) 쌍에서 개칭 이력을 얻는다.
    본문 개정으로만 이름을 바꿔 부칙에 "「A」를 「B」로 한다"가 없는 경우를 잡는다(대한민국재향경우회법 → 대한민국재향경찰회법).
    대상이 법령이고 하나뿐이며 min_count건 넘게 확인되고, 옛 이름이 지금 다른 현행 문서 이름이 아닐 때만 쓴다."""
    cur.execute("set local statement_timeout = 0")
    rows = cur.execute(
        "select substring(r.dst_text from '「([^」]+)」'), dl.name, count(*) from relations r join laws dl on dl.id = r.dst_law_id "
        "where r.type in ('인용', '특례') and dl.status = '현행' and dl.source = 'law' and r.dst_text like '「%%' group by 1, 2").fetchall()
    names = set()
    for n, s in cur.execute("select name, coalesce(short_name, '') from laws where status = '현행'"):
        names.add(norm(n))
        if s:
            names.add(norm(s))
    seen = defaultdict(Counter)
    for old, new, n in rows:
        if old and norm(old) not in names:
            seen[norm(old)][new] += n
    return {k: (next(iter(v)), True) for k, v in seen.items() if len(v) == 1 and sum(v.values()) >= min_count}


def law_docs(cur) -> list[dict]:
    """DB의 현행 법령 이름과 부칙을 build()가 받는 모양으로 읽는다."""
    docs = {i: {"law": {"법령명": name, "법령ID": sid, "약칭": short or ""}, "addenda": []}
            for i, name, sid, short in cur.execute("select id, name, source_id, short_name from laws where status = '현행' and source = 'law'")}
    for law_id, key, content in cur.execute(
            "select a.law_id, a.article_key, a.content from articles a join laws l on l.id = a.law_id "
            "where l.status = '현행' and l.source = 'law' and a.is_addendum"):
        m = re.match(r"add:(\d{8})", key)
        docs[law_id]["addenda"].append({"내용": content, "공포일자": m.group(1) if m else ""})
    return list(docs.values())


def renamed_from_db(cur, docs: list[dict] | None = None) -> dict[str, str]:
    """DB의 현행 법령 부칙(개칭 문장)과 기존 관계 이력으로 {옛 이름(norm): (현행 이름, 조문까지 이어도 되는가)}를 만든다
    (매일 갱신·월간 재계산용). 부칙에서 얻은 것은 법령 단위로만, 관계 이력에서 얻은 것은 조문까지 잇는다."""
    good, _ = build(law_docs(cur) if docs is None else docs)
    # 둘 다 있으면 이력 쪽(조문까지)을 따른다: 매일 갱신이 같은 번호로 옮겨 이미 맞게 이어 온 것이다
    return {**{norm(a["옛 이름"]): (a["현행 이름"], False) for a in good}, **renamed_from_history(cur)}


def main():
    ap = argparse.ArgumentParser(description="부칙에서 법령 개칭 별칭표를 만든다")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()
    docs = [json.loads(line) for line in gzip.open(PARSED / "law.jsonl.gz", "rt", encoding="utf-8")]
    good, split = build(docs)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump({"별칭": good, "갈라짐": split}, f, ensure_ascii=False, indent=1)
    print(f"별칭 {len(good):,}개, 갈라져서 뺀 옛 이름 {len(split):,}개 → {args.out}")


if __name__ == "__main__":
    main()
