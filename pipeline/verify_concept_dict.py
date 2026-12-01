# 개념차용 사전 품질 전수 점검: 조문까지 이은 개념차용 관계 전부에 대해 대상 조문이 그 용어를 정한다는 근거(정의 문구·제목·본문 등장)가 얼마나 강한지 규칙으로 나누고, 약한 것은 사람이 볼 표본을 뽑는다
import csv
import json
import random
import re
import time
from collections import Counter, defaultdict

import psycopg

import lawapi
from concept_borrow import parts, stems

OUT = lawapi.PROJECT_ROOT / "data" / "verify"
WS = re.compile(r"\s+")
# 근거 등급: 강할수록 앞. 대상 조문 선택 규칙(concept_borrow.score_article)이 보는 것과 같은 단서를 쓴다
LEVELS = ["정의 문구", "제목이 용어로 시작", "제목에 용어", "본문에 용어", "본문에 줄기만", "본문에 구성 낱말만", "근거 없음"]
STRENGTH = {"정의 문구": "강", "제목이 용어로 시작": "강", "제목에 용어": "중", "본문에 용어": "중",
            "본문에 줄기만": "약", "본문에 구성 낱말만": "약", "근거 없음": "약"}


def evidence(term: str, title: str, content: str) -> str:
    st = stems(term)
    t, title, body = st[0], WS.sub("", title or ""), WS.sub("", content or "")
    for s in st:
        if re.search(r"[“\"‘']" + re.escape(s) + r"[”\"’']?(이)?란", body):
            return "정의 문구"
    if title.startswith(t):
        return "제목이 용어로 시작"
    if t in title:
        return "제목에 용어"
    if t in body:
        return "본문에 용어"
    if any(s in body or s in title for s in st[1:]):
        return "본문에 줄기만"
    if parts(term) and all(p in body for p in parts(term)):
        return "본문에 구성 낱말만"
    return "근거 없음"


def main():
    t0 = time.time()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn:
        conn.execute("set statement_timeout = 0")
        rows = conn.execute(
            "select r.dst_text, r.necessity, r.dst_article_id, sl.source, sl.name, sa.jo_no, sa.jo_branch "
            "from relations r join articles sa on sa.id = r.src_article_id join laws sl on sl.id = sa.law_id "
            "where r.type = '개념차용' and r.dst_article_id is not null").fetchall()
        dst_ids = list({r[2] for r in rows})
        dst = {i: (n, j, b, ti, c) for i, n, j, b, ti, c in conn.execute(
            "select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content from articles a join laws l on l.id = a.law_id "
            "where a.id = any(%s)", (dst_ids,))}
    print(f"개념차용(조문까지) {len(rows):,}행, 대상 조문 {len(dst):,}개 {time.time() - t0:.0f}초", flush=True)

    memo = {}
    by_level, by_level_nec, by_source = Counter(), Counter(), Counter()
    weak_terms = Counter()
    weak = []
    dictionary = defaultdict(Counter)  # 용어 → 대상 조문 → 행 수
    for term, nec, did, src_source, src_name, sj, sb in rows:
        d = dst.get(did)
        if d is None:
            by_level["대상 조문 없음(지워짐)"] += 1
            continue
        k = (term, did)
        if k not in memo:
            memo[k] = evidence(term, d[3], d[4])
        lv = memo[k]
        by_level[lv] += 1
        by_level_nec[(STRENGTH[lv], nec or "보통")] += 1
        by_source[(src_source, STRENGTH[lv])] += 1
        dictionary[WS.sub("", term)][did] += 1
        if STRENGTH[lv] == "약":
            weak_terms[term] += 1
            weak.append((term, lv, nec, src_source, src_name, sj, sb, did))

    # 같은 (용어, 대상 조문)은 한 번만 보도록 묶어서 표본을 뽑는다
    uniq = {}
    for w in weak:
        uniq.setdefault((w[0], w[7]), w)
    sample = random.Random(0).sample(list(uniq.values()), min(300, len(uniq)))
    with open(OUT / "concept_weak_sample.csv", "w", encoding="utf-8-sig", newline="") as f:
        cw = csv.writer(f)
        cw.writerow(["용어", "근거", "필요도", "쓰는 쪽 출처", "쓰는 법령", "쓰는 조", "대상 법령", "대상 조", "대상 제목", "대상 본문 앞부분", "판정(사람)"])
        for term, lv, nec, s, sn, sj, sb, did in sample:
            n, j, b, ti, c = dst[did]
            cw.writerow([term, lv, nec or "", s, sn, f"제{sj}조" + (f"의{sb}" if sb else ""), n, f"제{j}조" + (f"의{b}" if b else ""),
                         ti or "", WS.sub(" ", c or "")[:300], ""])

    total = sum(v for k, v in by_level.items() if k in STRENGTH)
    amb = {t: c for t, c in dictionary.items() if len(c) > 1}
    rep = {
        "행": len(rows), "대상 조문": len(dst),
        "근거 등급별": {k: [by_level[k], round(by_level[k] / total, 4)] for k in LEVELS} | {"대상 조문 없음(지워짐)": by_level["대상 조문 없음(지워짐)"]},
        "강도별": {s: sum(v for (st, _), v in by_level_nec.items() if st == s) for s in ("강", "중", "약")},
        "강도×필요도": {f"{a}/{b}": v for (a, b), v in sorted(by_level_nec.items())},
        "출처×강도": {f"{a}/{b}": v for (a, b), v in sorted(by_source.items())},
        "약한 근거 용어 상위": weak_terms.most_common(40),
        "사전": {"용어": len(dictionary), "대상이 여럿인 용어": len(amb),
               "대상 여럿 예": [[t, len(c), sum(c.values())] for t, c in sorted(amb.items(), key=lambda x: -sum(x[1].values()))[:20]]},
        "표본": f"concept_weak_sample.csv {len(sample)}건(약한 근거의 서로 다른 (용어, 대상) {len(uniq):,}개 중)",
    }
    (OUT / "concept_dict_report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: rep[k] for k in ("행", "근거 등급별", "강도별", "강도×필요도", "출처×강도", "표본")}, ensure_ascii=False, indent=1))
    print("약한 근거 용어 상위:", weak_terms.most_common(15))


if __name__ == "__main__":
    main()
