# 옛 방식(TF-IDF 코사인 상위 5개, 같은 법령체계·정의·목적 조문 제외)을 재현해 연관법령카드의 유사제도·유사규정·유사개념을 얼마나 찾는지 재는 기준선 측정 스크립트
import argparse
import gzip
import json
import math
import re
from collections import Counter, defaultdict

import lawapi
from build_relations import norm

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
SUB = re.compile(r"\s*시행(령|규칙)$")
CARD_ART = re.compile(r"^(?P<name>.+?)\s*제\s*(?P<jo>\d+)\s*조(?:\s*의\s*(?P<br>\d+))?")
TYPES = ("유사제도", "유사규정", "유사개념")


def tokens(text: str) -> list[str]:
    """낱말 안 글자 2-gram. 옛 코드는 형태소 분석 명사를 썼지만 여기엔 분석기가 없어 대신한다(결과 해석 때 감안)."""
    out = []
    for w in re.findall(r"[가-힣]{2,}", text):
        out += [w[i:i + 2] for i in range(len(w) - 1)]
    return out


def build_index(arts: list[dict], max_df: float):
    df = Counter()
    vecs = []
    for a in arts:
        tf = Counter(tokens(a["text"]))
        vecs.append(tf)
        df.update(tf.keys())
    n = len(arts)
    idf = {t: math.log(n / c) for t, c in df.items() if c / n <= max_df}  # 너무 흔한 글자쌍은 뺀다(불용어 역할)
    postings = defaultdict(list)
    norms = []
    for i, tf in enumerate(vecs):
        w = {t: (1 + math.log(c)) * idf[t] for t, c in tf.items() if t in idf}
        norms.append(math.sqrt(sum(v * v for v in w.values())) or 1.0)
        for t, v in w.items():
            postings[t].append((i, v))
    return idf, postings, norms


def top_k(query: str, idf, postings, norms, k: int, allowed) -> list[int]:
    tf = Counter(tokens(query))
    q = {t: (1 + math.log(c)) * idf[t] for t, c in tf.items() if t in idf}
    qn = math.sqrt(sum(v * v for v in q.values())) or 1.0
    score = defaultdict(float)
    for t, qv in q.items():
        for i, v in postings[t]:
            score[i] += qv * v
    ranked = sorted(((s / (qn * norms[i]), i) for i, s in score.items() if allowed(i)), reverse=True)
    return [i for _, i in ranked[:k]]


def main():
    ap = argparse.ArgumentParser(description="TF-IDF 기준선(옛 방식)으로 카드 유사 유형 재현율 측정")
    ap.add_argument("--max-df", type=float, default=0.1)
    args = ap.parse_args()
    arts = []
    for line in gzip.open(PARSED / "law.jsonl.gz", "rt", encoding="utf-8"):
        d = json.loads(line)
        law = d["law"]["법령명"]
        for a in d["articles"]:
            if a.get("삭제") or not a["조"]:
                continue
            arts.append({"law": law, "group": norm(SUB.sub("", law)), "jo": a["조"], "br": a["가지"],
                         "title": a["제목"] or "", "text": (a["제목"] or "") + " " + a["본문"]})
    by_key = {(norm(a["law"]), a["jo"], a["br"]): i for i, a in enumerate(arts)}
    idf, postings, norms = build_index(arts, args.max_df)
    cards = [json.loads(l) for l in open(PARSED / "cards.jsonl", encoding="utf-8")]
    stats = defaultdict(Counter)
    examples = []
    for c in (c for c in cards if c["연관유형"] in TYPES):
        q = by_key.get((norm(c["법령"]), c["조"], c["가지"]))
        m = CARD_ART.match(c["연관법령"])
        g = by_key.get((norm(m.group("name")), int(m.group("jo")), int(m.group("br") or 0))) if m else None
        t = c["연관유형"]
        stats[t]["카드 행"] += 1
        if q is None or g is None:
            stats[t]["조문을 지금 법령에서 못 찾음(개칭·조문 이동)"] += 1
            continue
        grp = arts[q]["group"]
        # 옛 규칙: 같은 법령체계와 제목이 정의·목적인 조문은 후보에서 뺀다(유사개념은 정의 조항끼리라 정의를 남긴다)
        allowed = lambda i: arts[i]["group"] != grp and (t == "유사개념" or arts[i]["title"] not in ("정의", "목적"))  # noqa: E731
        ranked = top_k(arts[q]["text"], idf, postings, norms, 100, allowed)
        stats[t]["평가 대상"] += 1
        rank = ranked.index(g) + 1 if g in ranked else None
        for k in (5, 20, 100):
            stats[t][f"상위 {k} 안"] += bool(rank and rank <= k)
        if len(examples) < 12:
            examples.append((c["법령"], c["조문"], c["연관법령"], t, rank,
                             [f"{arts[i]['law']} 제{arts[i]['jo']}조" for i in ranked[:3]]))
    report = {"방법": "낱말 안 글자 2-gram TF-IDF 코사인(옛 코드는 명사 TF-IDF), 법령 조문 대상", "집계": {t: dict(v) for t, v in stats.items()},
              "예시(카드 행, 순위, 상위 3)": examples}
    (PARSED / "tfidf_baseline_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(report, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
