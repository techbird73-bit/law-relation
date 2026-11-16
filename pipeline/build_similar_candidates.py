# 임베딩으로 유사제도·유사규정 후보 쌍을 찾고(같은 법령체계·일반 조항·이미 인용·위임으로 이어진 쌍 제외), 유사도 기준별 쌍 수와 카드 정답의 유사도 분포를 내는 스크립트
import argparse
import gzip
import json
import re
from collections import Counter
from pathlib import Path

import lawapi
from build_relations import norm

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
EMB = lawapi.PROJECT_ROOT / "data" / "embeddings"
OUT = PARSED / "similar_candidates.jsonl.gz"
SUB = re.compile(r"\s*시행(령|규칙)$")
# 여러 법령에 같은 꼴로 들어가는 일반 조항. 유사제도 판정에서 빼고 유사규정은 규칙으로 따로 분류한다
GENERAL = re.compile(r"^(목적|정의|시행일|적용범위|다른 법률과의 관계|다른 법령과의 관계|벌칙|과태료|양벌규정|"
                     r"벌칙 적용에서(의)? 공무원 의제|권한의 위임|권한의 위임ㆍ위탁|업무의 위탁|규제의 재검토|수수료|"
                     r"민감정보 및 고유식별정보의 처리|고유식별정보의 처리)")
THRESHOLDS = (0.70, 0.75, 0.80, 0.85)
CARD_ART = re.compile(r"^(?P<name>.+?)\s*제\s*(?P<jo>\d+)\s*조(?:\s*의\s*(?P<br>\d+))?")


def is_general(title: str) -> bool:
    return bool(GENERAL.match(title or ""))


def group_key(source: str, name: str) -> str:
    """같은 법령체계(법률·시행령·시행규칙)를 묶는 열쇠. 행정규칙은 문서 하나가 체계 하나다."""
    return f"law:{norm(SUB.sub('', name))}" if source == "law" else f"{source}:{norm(name)}"


def load_embeddings(source: str):
    import numpy as np
    keys = [json.loads(l) for l in open(EMB / f"{source}_keys.jsonl", encoding="utf-8")]
    parts = sorted(EMB.glob(f"{source}_[0-9][0-9][0-9][0-9].npy"))
    vecs = np.concatenate([np.load(p) for p in parts])
    if len(vecs) != len(keys):
        raise RuntimeError(f"{source}: 벡터 {len(vecs)} ≠ 열쇠 {len(keys)} (임베딩이 덜 끝났다)")
    return keys, vecs


def linked_pairs() -> set[tuple]:
    """규칙·위임 관계로 이미 이어진 조문 쌍(양방향). 이런 쌍은 인용·위임으로 이미 보이므로 유사제도 판정에서 뺀다."""
    pairs = set()
    for name in ("relations_rule.jsonl.gz", "relations_delegated.jsonl.gz"):
        for line in gzip.open(PARSED / name, "rt", encoding="utf-8"):
            r = json.loads(line)
            if r["dst"] and r.get("dst_key"):
                a, b = (r["src"][1], r["src"][2]), (r["dst"][1], r["dst_key"])
                pairs.add((a, b))
                pairs.add((b, a))
    return pairs


def top_neighbors(src, cand, k: int, chunk: int = 1024):
    """정규화된 벡터의 내적(코사인)으로 원마다 상위 k개 후보. GPU가 있으면 GPU, 없으면 numpy."""
    import numpy as np
    try:
        import torch
        if not torch.cuda.is_available():
            raise ImportError
        c = torch.from_numpy(cand).cuda()
        sims, idxs = [], []
        for s in range(0, len(src), chunk):
            q = torch.from_numpy(src[s:s + chunk]).cuda()
            v, i = torch.topk(q @ c.T, k, dim=1)
            sims.append(v.float().cpu().numpy())
            idxs.append(i.cpu().numpy())
        return np.concatenate(sims), np.concatenate(idxs)
    except ImportError:
        m = src.astype(np.float32) @ cand.astype(np.float32).T
        idx = np.argsort(-m, axis=1)[:, :k]
        return np.take_along_axis(m, idx, axis=1), idx


def filter_candidates(src_keys, cand_keys, sims, idxs, linked: set, keep: int):
    """원마다 같은 체계·일반 조항·이미 이어진 쌍을 빼고 상위 keep개. 같은 쌍이 양쪽에서 나오면 한 번만 둔다."""
    seen, out = set(), []
    for si, row in enumerate(idxs):
        sk = src_keys[si]
        sg = group_key(sk[0], sk[3])
        kept = []
        for sim, ci in zip(sims[si], row):
            ck = cand_keys[ci]
            if group_key(ck[0], ck[3]) == sg or is_general(ck[4]):
                continue
            a, b = (sk[1], sk[2]), (ck[1], ck[2])
            if (a, b) in linked:
                continue
            pair = (a, b) if a <= b else (b, a)
            if pair in seen:
                continue
            seen.add(pair)
            kept.append((float(sim), ci))
            if len(kept) >= keep:
                break
        out.append(kept)
    return out


def count_by_threshold(kept: list[list[tuple]]) -> dict:
    stats = {}
    for t in THRESHOLDS:
        srcs = sum(1 for row in kept if row and row[0][0] >= t)
        pairs = sum(1 for row in kept for s, _ in row if s >= t)
        stats[f"유사도 {t:.2f} 이상"] = {"원 조문": srcs, "후보 쌍": pairs}
    return stats


def card_gold(src_keys, src_vecs, cand_keys, cand_vecs):
    """카드 유사제도·유사규정 행의 (원, 정답) 유사도. 기준을 어디에 둘지 정하는 근거."""
    import numpy as np
    sidx = {(norm(k[3]), k[2]): i for i, k in enumerate(src_keys)}
    cidx = {(norm(k[3]), k[2]): i for i, k in enumerate(cand_keys)}
    out = []
    for line in open(PARSED / "cards.jsonl", encoding="utf-8"):
        c = json.loads(line)
        if c["연관유형"] not in ("유사제도", "유사규정"):
            continue
        m = CARD_ART.match(c["연관법령"])
        si = sidx.get((norm(c["법령"]), f"{c['조']:04d}{c['가지']:02d}"))
        gi = cidx.get((norm(m.group("name")), f"{int(m.group('jo')):04d}{int(m.group('br') or 0):02d}")) if m else None
        if si is None or gi is None:
            continue
        sim = float(np.dot(src_vecs[si].astype(np.float32), cand_vecs[gi].astype(np.float32)))
        out.append({"유형": c["연관유형"], "원": f"{c['법령']} {c['조문']}", "정답": c["연관법령"], "유사도": round(sim, 3),
                    "원이 일반 조항": is_general(src_keys[si][4])})
    return out


def main():
    import numpy as np
    ap = argparse.ArgumentParser(description="임베딩으로 유사제도·유사규정 후보 찾기와 기준별 쌍 수")
    ap.add_argument("--k", type=int, default=30, help="원마다 먼저 뽑을 이웃 수(제외 후 keep개를 남기려고 넉넉히)")
    ap.add_argument("--keep", type=int, default=3)
    args = ap.parse_args()
    lk, lv = load_embeddings("law")
    ak, av = load_embeddings("admrul")
    cand_keys, cand_vecs = lk + ak, np.concatenate([lv, av])
    src_idx = [i for i, k in enumerate(lk) if not is_general(k[4])]
    src_keys, src_vecs = [lk[i] for i in src_idx], lv[src_idx]
    sims, idxs = top_neighbors(src_vecs, cand_vecs, args.k)
    kept = filter_candidates(src_keys, cand_keys, sims, idxs, linked_pairs(), args.keep)
    with gzip.open(OUT, "wt", encoding="utf-8") as w:
        for sk, row in zip(src_keys, kept):
            if row:
                w.write(json.dumps({"src": sk, "cands": [[round(s, 4)] + cand_keys[ci] for s, ci in row]}, ensure_ascii=False) + "\n")
    gold = card_gold(lk, lv, cand_keys, cand_vecs)
    report = {"원 조문(일반 조항 제외)": len(src_keys), "기준별": count_by_threshold(kept),
              "카드 정답 유사도": sorted(gold, key=lambda g: -g["유사도"]),
              "카드 정답 유사도 분포": dict(Counter(f"{int(g['유사도'] * 20) / 20:.2f}~" for g in gold))}
    (PARSED / "similar_candidates_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: v for k, v in report.items() if k != "카드 정답 유사도"}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
