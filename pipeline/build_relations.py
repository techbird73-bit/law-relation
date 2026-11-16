# 파싱 결과의 모든 조문에서 인용·특례를 뽑아 대상 법령·조문에 연결하고, 통계를 내고, relations 테이블에 적재하는 스크립트
import argparse
import gzip
import json
import re
from collections import Counter, defaultdict

import lawapi
import parse_citations as pc

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT = PARSED / "relations_rule.jsonl.gz"
CIRCLED = {chr(0x2460 + i): i + 1 for i in range(20)} | {chr(0x3251 + i): 21 + i for i in range(15)}
SOURCE_RANK = {"law": 0, "ordin": 1, "admrul": 2}


def norm(name: str) -> str:
    """띄어쓰기·가운뎃점 차이를 무시한 이름 열쇠."""
    name = re.sub(r"\([一-鿿]+\)", "", name)  # 「선박평형수(船泊平衡水) 관리법」처럼 한자 병기
    return re.sub(r"[\s·ㆍ・]", "", name)


def load_docs(files: dict[str, str]) -> list[tuple[str, dict]]:
    docs = []
    for source, fname in files.items():
        for line in gzip.open(PARSED / fname, "rt", encoding="utf-8"):
            docs.append((source, json.loads(line)))
    return docs


def build_index(docs):
    """이름 → 후보 문서 목록. 현행 버전, 법령 > 자치법규 > 행정규칙 순으로 고른다."""
    index = defaultdict(list)
    for source, d in docs:
        law = d["law"]
        if law.get("현행여부") == "N":
            continue  # 행정규칙 옛 버전
        index[norm(law["법령명"])].append((source, d))
        if law.get("약칭"):
            index[norm(law["약칭"])].append((source, d))
    return index


def pick(cands, src_authority: str):
    """같은 이름이 여럿이면(예: 여러 지자체의 같은 이름 조례) 법령 → 같은 지자체 → 그 밖의 순서로 고른다."""
    def rank(c):
        source, d = c
        same = d["law"].get("소관부처") == src_authority
        return (SOURCE_RANK[source], 0 if same else 1)
    return min(cands, key=rank) if cands else None


def dst_text(c: dict) -> str:
    """화면에 보일 원문 표기. 대상 미상이면 원문에 쓰인 말("법 제56조") 그대로."""
    if c["law"] is None or c["level"] == "법령":
        return c["text"]
    if c["law"].startswith(pc.UNKNOWN):
        return f"{c['law'][1:]} {c['text']}"
    return f"「{c['law']}」 {c['text']}"


def src_part(article: dict, start: int) -> str:
    """인용이 나온 위치가 몇 항 몇 호인지."""
    line = article["본문"].count("\n", 0, start)
    label = ""
    for h in article.get("구조") or []:
        hline = h.get("줄")
        if hline is not None and hline > line:
            break
        hang = h.get("항")
        hl = f"제{CIRCLED.get(hang[0], hang)}항" if hang else ""
        ho_label = ""
        for o in h.get("호", []):
            if o.get("줄") is not None and o["줄"] <= line:
                ho_label = f"제{o['호'].rstrip('.')}호"
        label = hl + ho_label
    return label


def expand(keys: list[str], start: tuple[int, int], end: tuple[int, int]) -> list[str]:
    """범위 인용을 대상 법령에 실제로 있는 조문 열쇠로 펼친다(최대 60개)."""
    lo, hi = f"{start[0]:04d}{start[1]:02d}", f"{end[0]:04d}{end[1]:02d}"
    return [k for k in keys if len(k) == 6 and k.isdigit() and lo <= k <= hi][:60]


def build(docs, stats: Counter, unresolved: Counter):
    index = build_index(docs)
    known = lambda name: norm(name) in index  # noqa: E731
    keysets = {(s, d["law"]["MST"]): [a["article_key"] for a in d["articles"]] for s, d in docs}
    for source, d in docs:
        law = d["law"]
        if law.get("현행여부") == "N":
            continue
        aliases = pc.build_aliases(law["법령명"], d["articles"], known)
        self_ref = (source, law["MST"])
        for a in d["articles"]:
            for c in pc.extract(a["본문"], aliases, known):
                stats["인용 표기"] += 1
                if c["law"] is pc.SELF:
                    dst = self_ref
                else:
                    hit = pick(index.get(norm(c["law"]), []), law.get("소관부처", ""))
                    if c["law"].startswith(pc.UNKNOWN):
                        stats["약칭 미정의·대상 미상"] += 1
                    if hit is None:
                        stats["대상 법령 못 찾음"] += 1
                        if not c["law"].startswith(pc.UNKNOWN):
                            unresolved[c["law"]] += 1
                        if c["level"] == "법령":
                            continue  # 「○○ 기본계획」 같은 법령 아닌 이름일 수 있어 버린다
                        dst = None
                    else:
                        dst = (hit[0], hit[1]["law"]["MST"])
                scope = "내부" if dst == self_ref else "외부"
                base = {"src": [source, law["MST"], a["article_key"]], "type": c["type"], "scope": scope,
                        "granularity": c["level"], "mutatis": c["mutatis"], "src_part": src_part(a, c["start"]),
                        "dst_part": c["part"], "dst_text": dst_text(c),
                        "evidence": a["본문"][max(0, c["start"] - 40):c["start"] + len(c["text"]) + 40]}
                if dst is None or c["level"] == "법령":
                    yield dict(base, dst=None if dst is None else list(dst), dst_key=None)
                    stats[f"{scope} {c['level']}"] += 1
                    continue
                keys = keysets[dst]
                targets = (expand(keys, (c["jo"], c["branch"]), c["range_to"]) if c["range_to"]
                           else [f"{c['jo']:04d}{c['branch']:02d}"])
                for k in targets:
                    found = k in keys
                    if not found:
                        stats[f"{scope} 조문 없음"] += 1  # 옛 조문 번호 등. 화면에서 '인용 대상 확인 필요'로 보인다
                    if scope == "내부" and k == a["article_key"]:
                        continue  # 자기 조문 안의 항 인용
                    stats[f"{scope} 조문"] += 1
                    stats[c["type"]] += 1
                    yield dict(base, dst=list(dst), dst_key=k if found else None)


def load(rows_path, sources: list[str], method: str = "규칙", types: tuple[str, ...] = ("인용", "특례")):
    """rows_path의 관계를 넣는다. 같은 방법·유형의 기존 행은 먼저 지운다."""
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")  # 전체 자료(200만 행 이상)는 외래키 확인 때문에 기본 제한 시간을 넘는다. 이 연결에만 적용
        conn.execute("alter table relations add column if not exists dst_law_id bigint references laws(id) on delete cascade")
        conn.execute("alter table relations add column if not exists scope text")
        conn.execute("alter table relations add column if not exists granularity text")
        conn.execute("alter table relations add column if not exists mutatis boolean not null default false")
        law_ids = {(s, m): i for i, s, m in conn.execute("select id, source, mst from laws").fetchall()}
        art_ids = {(l, k): i for i, l, k in conn.execute(
            "select a.id, a.law_id, a.article_key from articles a join laws l on l.id = a.law_id "
            "where l.source = any(%s)", (sources,)).fetchall()}
        conn.execute("delete from relations where method = %s and type = any(%s)", (method, list(types)))
        cols = ("src_article_id", "dst_article_id", "dst_law_id", "dst_text", "type", "scope", "granularity", "mutatis",
                "src_part", "dst_part", "method", "evidence")
        n = skipped = 0
        with conn.cursor() as cur, cur.copy(f"copy relations ({', '.join(cols)}) from stdin") as cp:
            for line in gzip.open(rows_path, "rt", encoding="utf-8"):
                r = json.loads(line)
                src_law = law_ids.get(tuple(r["src"][:2]))
                src = art_ids.get((src_law, r["src"][2]))
                if src is None:
                    skipped += 1
                    continue
                dst_law = law_ids.get(tuple(r["dst"])) if r["dst"] else None
                dst = art_ids.get((dst_law, r["dst_key"])) if r["dst_key"] else None
                cp.write_row((src, dst, dst_law, r["dst_text"], r["type"], r["scope"], r["granularity"], r["mutatis"],
                              r["src_part"] or None, r["dst_part"] or None, method, r["evidence"]))
                n += 1
        conn.commit()
        print(f"DB 적재 {n}건 (원 조문을 DB에서 못 찾아 건너뜀 {skipped}건)")


def main():
    ap = argparse.ArgumentParser(description="규칙 기반 인용·특례 관계 만들기")
    ap.add_argument("--files", default="law=law.jsonl.gz,admrul=admrul_dev.jsonl.gz,ordin=ordin_dev.jsonl.gz")
    ap.add_argument("--load", action="store_true", help="relations 테이블에 적재")
    args = ap.parse_args()
    files = dict(x.split("=") for x in args.files.split(","))
    docs = load_docs(files)
    stats, unresolved = Counter(), Counter()
    with gzip.open(OUT, "wt", encoding="utf-8") as out:
        for row in build(docs, stats, unresolved):
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
    report = {"집계": dict(stats), "못 찾은 법령 이름 상위": unresolved.most_common(60)}
    (PARSED / "relations_rule_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(dict(stats), ensure_ascii=False, indent=1))
    print("못 찾은 이름 상위:", unresolved.most_common(25))
    if args.load:
        load(OUT, list(files))


if __name__ == "__main__":
    main()
