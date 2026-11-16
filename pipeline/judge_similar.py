# 유사제도·유사규정 후보 쌍을 Claude로 판정하는 스크립트. 시험 모드는 같은 표본을 Opus·Sonnet·Haiku로 판정해 거르기(Haiku)와 최종(Sonnet)의 품질을 Opus와 비교한다. 금액 상한을 넘으면 멈춘다
import argparse
import gzip
import json
import random
import threading
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor

import lawapi

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT_DIR = lawapi.PROJECT_ROOT / "data" / "llm"
CANDS = PARSED / "similar_candidates.jsonl.gz"
PROMPT_VERSION = "similar-v1"
# 100만 토큰당 (입력, 출력) 달러. Claude API 2026-11-03 기준(배치 아님)
PRICE = {"claude-opus-5-5": (4.0, 20.0), "claude-sonnet-5-5": (2.0, 10.0), "claude-haiku-5-5": (0.10, 0.50)}

INSTRUCTIONS = """당신은 법제처 법령 심사관입니다. 기준 조문 하나와 후보 조문 여러 개를 받아, 기준 조문을 개정할 때 각 후보 조문을 함께 검토해야 하는지 판정합니다.

## 유형
- 유사제도: 서로 인용하지 않지만 같은 종류의 제도(요건·절차·효과)를 정한 조문. 문장이 달라도 제도가 같으면 해당한다. 예: 식품위생법 제81조(청문)와 공중위생관리법 제12조(청문).
- 유사규정: 양벌규정, 벌칙 적용 시 공무원 의제, 권한의 위임·위탁, 비밀누설 금지처럼 여러 법령에 거의 같은 꼴로 들어가는 일반 조항끼리.
- 관계없음: 낱말이 비슷할 뿐 제도가 다르거나, 함께 검토할 이유가 없다.

## 필요도(유사제도·유사규정만)
- 상: 같은 대상·같은 행위를 두 조문이 함께 규율하거나 한쪽이 다른 쪽 기준을 전제로 한다. 한쪽만 고치면 모순·중복 의무·적용 공백이 생긴다.
- 중: 제도의 구조는 같고 대상만 다르다. 한쪽만 고치면 모순은 없지만 형평성 검토가 필요하다.
- 하: 같은 종류의 제도지만 목적·맥락이 달라 함께 고칠 가능성이 낮다. 유사규정은 기본 하.

## 규칙
- 근거는 두 조문에서 무엇이 같고 무엇이 다른지 40자 안으로 쓴다. 조문에 없는 내용을 지어내지 않는다.
- 관계없음이면 필요도와 근거를 빈 문자열로 둔다.
- 후보마다 하나씩 판정한다."""

# v2(2026-11-16): v1은 세 모델 모두 흔한 행정 조항을 상·중으로 올려 상·중 정밀도가 17~28%였다(블라인드 40쌍).
# 상·중을 "한쪽만 고치면 실제로 문제가 생기는 경우"로 좁히고, 하로 볼 흔한 조항을 유형으로 적는다.
# 예시는 시험 표본에 든 쌍을 쓰지 않는다(정답 유출 방지).
INSTRUCTIONS_V2 = """당신은 법제처 법령 심사관입니다. 기준 조문 하나와 후보 조문 여러 개를 받아, 기준 조문을 개정할 때 각 후보 조문을 함께 고칠지 검토해야 하는지 판정합니다. 대부분의 후보는 함께 고칠 필요가 없습니다. 확신이 없으면 낮은 쪽으로 판정합니다.

## 유형
- 유사제도: 서로 인용하지 않지만 같은 제도(요건·절차·효과)를 정한 조문.
- 유사규정: 양벌규정, 벌칙 적용 시 공무원 의제, 권한의 위임·위탁, 비밀누설 금지처럼 여러 법령에 거의 같은 꼴로 들어가는 일반 조항끼리.
- 관계없음: 낱말이나 조항 형식이 비슷할 뿐 제도가 다르거나, 함께 검토할 이유가 없다.

## 필요도(유사제도·유사규정만)
- 상: 같은 대상·같은 행위를 두 조문이 함께 규율하거나 한쪽이 다른 쪽 기준을 전제로 한다. 한쪽만 고치면 모순·중복 의무·적용 공백이 생긴다.
- 중: 같은 정책 결정(요건·기한·금액·자격·절차의 구체적 내용)을 대상만 달리 정했다. 한쪽의 기준을 바꾸면 다른 쪽도 맞추지 않을 때 형평 문제가 실제로 생긴다. 예: 식품 영업과 공중위생 영업의 청문 대상 처분, 내국인 주민등록과 외국인 등록의 신고 기한.
- 하: 같은 종류의 조항이지만 각 법의 목적에 따라 따로 정해도 문제가 없다. 다음 같은 흔한 조항끼리는 내용이 비슷해도 하로 본다.
  출연금·보조금·경비 지원 근거, 위원회·자문위원회 구성과 운영, 전문기관·지원기관 지정과 지정신청 서식, 종합계획·기본계획·시행계획 수립, 계획의 경미한 변경, 실태조사·통계, 자료 제출·협조 요청, 등록증·명의 대여 금지, 영업 양도·양수 신고, 등록사항 변경신고 서식, 지정·고시 절차, 재지정 준용, 국제협력, 시범사업, 연구개발·기반시설 지원, 기관장·보조기관 등 직제, 서식·도형 위임.
- 유사규정은 기본 하.

## 규칙
- 근거는 두 조문에서 무엇이 같고 무엇이 다른지 40자 안으로 쓴다. 조문에 없는 내용을 지어내지 않는다.
- 관계없음이면 필요도와 근거를 빈 문자열로 둔다.
- 후보마다 하나씩 판정한다."""
INSTRUCTIONS_V3 = """당신은 법제처 법령 심사관입니다. 기준 조문 하나와 후보 조문 여러 개를 받아, 기준 조문을 개정할 때 담당자가 각 후보 조문도 함께 고칠지 검토해야 하는지 판정합니다. 대부분의 후보는 함께 볼 필요가 없습니다. 확신이 없으면 낮은 쪽으로 판정합니다.

## 유형
- 유사제도: 서로 인용하지 않지만 같은 제도(요건·절차·효과)를 정한 조문.
- 유사규정: 양벌규정, 벌칙 적용 시 공무원 의제, 권한의 위임·위탁, 비밀누설 금지처럼 여러 법령에 거의 같은 꼴로 들어가는 일반 조항끼리.
- 관계없음: 낱말이나 조항 형식이 비슷할 뿐 제도가 다르거나, 함께 검토할 이유가 없다.

## 필요도(유사제도·유사규정만)
먼저 스스로 묻는다. "기준 조문만 고치고 이 후보를 그대로 두면, 실제로 모순·적용 공백·뚜렷한 불균형이 생기는가?" 아니라면 하다.
- 상: 같은 대상·같은 행위를 두 조문이 함께 규율한다. 또는 한쪽이 다른 쪽을 그대로 옮겨 적었거나(하위 규칙·지침, 다른 기관의 같은 규칙) 다른 쪽 기준을 전제로 한다. 한쪽만 고치면 곧바로 모순이 생긴다.
- 중: 같은 분야에서 같은 정책 결정(요건·기한·금액·자격·절차의 구체적 내용)을 대상만 달리 정했다. 두 조문의 대상이 서로 비교되는 관계(예: 식품 영업과 공중위생 영업, 국가 보조금과 지방 보조금의 같은 사유)여야 하고, 한쪽 기준을 바꾸면 다른 쪽도 맞추지 않을 때 형평 문제가 실제로 생겨야 한다.
- 하: 같은 종류의 조항이지만 각 법의 목적에 따라 따로 정해도 문제가 없다. 분야가 다른 법에서 절차의 뼈대만 비슷하면 하다. 다음 같은 흔한 조항끼리는 문장이 비슷해도 하로 본다.
  출연금·보조금·경비 지원 근거, 예산 확정 통지, 기금·여유금 운용, 위원회 구성과 운영, 위원장 직무와 직무대행, 위원 제척·기피·회피, 결격사유, 다른 법 준용 조항, 전문기관 지정, 종합계획·기본계획 수립, 실태조사·통계, 자료 제출·협조 요청, 정보 제공 요청, 교육훈련, 등록증·명의 대여 금지, 영업 양도·양수 신고, 서식·별표 위임, 국제협력, 시범사업, 직제·하부조직·한시정원, 공소시효, 준공검사·완료 공고.
- 유사규정은 기본 하.

## 규칙
- 기준 조문이 후보 법령의 다른 조문을 인용하거나 전제한다면, 이 후보 조문 자체가 그 대상인지 조문 번호로 확인한다. 다른 조문이면 이 후보는 상·중이 아니다.
- 근거는 두 조문에서 무엇이 같고 무엇이 다른지 40자 안으로 쓴다. 기한·금액 같은 숫자는 조문에 적힌 그대로 옮기고, 조문에 없는 내용을 지어내지 않는다.
- 관계없음이면 필요도와 근거를 빈 문자열로 둔다.
- 후보마다 하나씩 판정한다."""
PROMPTS = {"v1": ("similar-v1", INSTRUCTIONS), "v2": ("similar-v2", INSTRUCTIONS_V2), "v3": ("similar-v3", INSTRUCTIONS_V3)}

SCHEMA = {
    "type": "object",
    "properties": {"판정": {"type": "array", "items": {
        "type": "object",
        "properties": {"후보": {"type": "integer"},
                       "유형": {"type": "string", "enum": ["유사제도", "유사규정", "관계없음"]},
                       "필요도": {"type": "string", "enum": ["상", "중", "하", ""]},
                       "근거": {"type": "string"}},
        "required": ["후보", "유형", "필요도", "근거"], "additionalProperties": False}}},
    "required": ["판정"], "additionalProperties": False,
}


def out_path(model: str, prompt: str = "v1"):
    """시험 결과 파일. v1은 처음 파일 이름 그대로, 다른 지침은 이름 뒤에 버전을 붙인다."""
    return OUT_DIR / (f"test_{model}.jsonl" if prompt == "v1" else f"test_{model}_{prompt}.jsonl")


def request_params(model: str, user_text: str, prompt: str = "v1") -> dict:
    """모델별 설정. 거르기·최종(Haiku·Sonnet)은 생각을 끄고, Opus 5.5는 생각을 끌 수 없어 effort만 낮춘다."""
    p = {"model": model, "max_tokens": 4000, "system": PROMPTS[prompt][1],
         "messages": [{"role": "user", "content": user_text}],
         "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}}}
    if model == "claude-haiku-5-5":
        p["thinking"] = {"type": "disabled"}
    elif model == "claude-sonnet-5-5":
        p["thinking"] = {"type": "between_tools"}
    return p


def user_text(src: dict, cands: list[dict]) -> str:
    def block(label, a):
        return f"[{label}] 「{a['law']}」 {a['jo']} {a['title']}\n{a['text']}"
    return block("기준 조문", src) + "\n\n" + "\n\n".join(block(f"후보 {i}", c) for i, c in enumerate(cands, 1))


def load_texts(keys: set[tuple]) -> dict[tuple, dict]:
    """(source, MST, article_key) → 조문. 필요한 것만 읽는다."""
    out = {}
    for source in {k[0] for k in keys}:
        for line in gzip.open(PARSED / f"{source}.jsonl.gz", "rt", encoding="utf-8"):
            d = json.loads(line)
            mst = d["law"]["MST"]
            for a in d["articles"]:
                k = (source, mst, a["article_key"])
                if k in keys:
                    jo = f"제{a['조']}조" + (f"의{a['가지']}" if a["가지"] else "") if a["조"] else ""
                    out[k] = {"law": d["law"]["법령명"], "jo": jo, "title": f"({a['제목']})" if a["제목"] else "",
                              "text": a["본문"]}
    return out


def sample_requests(n_sources: int, seed: int = 7) -> list[dict]:
    """후보 파일에서 기준 조문을 유사도 구간별로 고르게 뽑는다(높은 구간에 실제 유사제도가 몰려 있어 구간마다 같은 수)."""
    bands = defaultdict(list)
    for line in gzip.open(CANDS, "rt", encoding="utf-8"):
        r = json.loads(line)
        top = r["cands"][0][0]
        band = "0.85 이상" if top >= 0.85 else "0.75~0.85" if top >= 0.75 else "0.70~0.75" if top >= 0.70 else None
        if band:
            bands[band].append(r)
    random.seed(seed)
    picked = []
    for band, rows in sorted(bands.items()):
        for r in random.sample(rows, min(len(rows), n_sources // len(bands))):
            picked.append({"band": band, "src": r["src"],
                           "cands": [c for c in r["cands"] if c[0] >= 0.70]})
    return picked


UNION = PARSED / "similar_candidates_union.jsonl.gz"


def sample_union(n_sources: int, seed: int = 11) -> list[dict]:
    """합집합 후보에서 원 조문을 무작위로 뽑는다(Haiku 통과율을 실제 분포로 재려고 구간을 나누지 않는다).
    카드 유사제도·유사규정의 원 조문은 따로 모두 넣는다(band='카드')."""
    from build_relations import norm
    card_src = set()
    for line in open(PARSED / "cards.jsonl", encoding="utf-8"):
        c = json.loads(line)
        if c["연관유형"] in ("유사제도", "유사규정"):
            card_src.add((norm(c["법령"]), f"{c['조']:04d}{c['가지']:02d}"))
    rows, cards = [], []
    for line in gzip.open(UNION, "rt", encoding="utf-8"):
        r = json.loads(line)
        rec = {"src": r["src"], "cands": [[c["본문"]] + c["key"] for c in r["cands"]],
               "출처": [c["출처"] for c in r["cands"]], "이름": [c["이름"] for c in r["cands"]]}
        (cards if (norm(r["src"][3]), r["src"][2]) in card_src else rows).append(rec)
    random.seed(seed)
    picked = [dict(r, band="무작위") for r in random.sample(rows, min(n_sources, len(rows)))]
    return picked + [dict(r, band="카드") for r in cards]


class Budget:
    def __init__(self, limit: float):
        self.limit, self.spent, self.lock = limit, 0.0, threading.Lock()

    def add(self, model: str, usage) -> float:
        pin, pout = PRICE[model]
        cost = (usage.input_tokens * pin + usage.output_tokens * pout) / 1e6
        with self.lock:
            self.spent += cost
            return self.spent


def judge_one(client, model: str, text: str, prompt: str = "v1"):
    """한 요청 판정. 반환: (판정 목록, usage, 실제 답한 모델, 거절 여부)."""
    import anthropic
    params = request_params(model, text, prompt)
    if model in ("claude-opus-5-5", "claude-sonnet-5-5"):
        # 거절 시 서버가 다른 모델로 다시 돌린다(Claude API 권장 기본값). 시험 비교에서는 다른 모델이 답한 것은 뺀다
        resp = client.beta.messages.create(betas=["server-side-fallback-2026-07-01"], fallbacks="default", **params)
    else:
        resp = client.messages.create(**params)
    if resp.stop_reason == "refusal":
        return [], resp.usage, resp.model, True
    text_out = next((b.text for b in resp.content if b.type == "text"), "")
    try:
        items = json.loads(text_out)["판정"]
    except (json.JSONDecodeError, KeyError):
        items = []
    return items, resp.usage, resp.model, False


def run_test(models: list[str], n_sources: int, limit: float, workers: int, dry_run: bool, union: bool = False,
             prompt: str = "v1"):
    import anthropic
    client = anthropic.Anthropic(api_key=lawapi.env("ANTHROPIC_API_KEY"))
    reqs = sample_union(n_sources) if union else sample_requests(n_sources)
    keys = {tuple(r["src"][:3]) for r in reqs} | {tuple(c[1:4]) for r in reqs for c in r["cands"]}
    texts = load_texts(keys)
    jobs = []
    for i, r in enumerate(reqs):
        src = texts.get(tuple(r["src"][:3]))
        cands = [texts[tuple(c[1:4])] for c in r["cands"] if tuple(c[1:4]) in texts]
        if src and cands:
            jobs.append((f"r{i:04d}", r, user_text(src, cands)))
    n_pairs = sum(len(r["cands"]) for _, r, _ in jobs)
    print(f"표본: 요청 {len(jobs)}, 후보 쌍 {n_pairs}", dict(Counter(r["band"] for _, r, _ in jobs)), flush=True)
    if dry_run:
        # 무료 토큰 세기로 입력 토큰을 재고 출력은 후보당 45토큰(+Opus 생각 150)으로 어림한다
        total = 0.0
        for model in models:
            tin = sum(client.messages.count_tokens(model=model, system=PROMPTS[prompt][1],
                                                   messages=[{"role": "user", "content": t}]).input_tokens for _, _, t in jobs)
            tout = n_pairs * 45 + (len(jobs) * 150 if model == "claude-opus-5-5" else 0)
            cost = (tin * PRICE[model][0] + tout * PRICE[model][1]) / 1e6
            total += cost
            print(f"  {model}: 입력 {tin:,}토큰, 출력 약 {tout:,}토큰 → 약 ${cost:.2f}", flush=True)
        print(f"  합계 약 ${total:.2f} (배치 아님)", flush=True)
        return
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    budget = Budget(limit)
    for model in models:
        path = out_path(model, prompt)
        done = {json.loads(l)["id"] for l in open(path, encoding="utf-8")} if path.exists() else set()
        lock = threading.Lock()

        def work(job):
            jid, r, text = job
            if jid in done or budget.spent >= budget.limit:
                return
            items, usage, served, refused = judge_one(client, model, text, prompt)
            spent = budget.add(model, usage)
            rec = {"id": jid, "model": model, "served": served, "refused": refused, "band": r["band"],
                   "src": r["src"][:3], "cands": [c[1:4] + [c[0]] for c in r["cands"]], "판정": items,
                   "출처": r.get("출처"), "이름유사도": r.get("이름"),
                   "usage": [usage.input_tokens, usage.output_tokens], "prompt": PROMPTS[prompt][0]}
            with lock, open(path, "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            if spent >= budget.limit:
                print(f"금액 상한 ${budget.limit} 도달 — 멈춤", flush=True)

        with ThreadPoolExecutor(workers) as ex:
            list(ex.map(work, jobs))
        print(f"{model} 끝, 누적 ${budget.spent:.2f}", flush=True)


def load_results(model: str, prompt: str = "v1") -> dict[tuple, dict]:
    """(요청 id, 후보 번호) → 판정. 다른 모델이 대신 답했거나 거절한 요청은 뺀다."""
    out = {}
    path = out_path(model, prompt)
    for line in open(path, encoding="utf-8"):
        r = json.loads(line)
        if r["refused"] or not r["served"].startswith(model):
            continue
        for it in r["판정"]:
            out[(r["id"], it["후보"])] = it
    return out


GRADE = {"상": 3, "중": 2, "하": 1}


def compare(ref: dict, other: dict, screen: dict | None = None) -> dict:
    """ref(Opus) 대비 other의 성적. screen이 있으면 screen이 관계없음으로 거른 쌍은 other도 관계없음으로 본다(거르기 방식 전체 성적)."""
    pos = lambda it: it and it["유형"] != "관계없음"  # noqa: E731
    keys = [k for k in ref if k in other and (screen is None or k in screen)]
    tp = fp = fn = tn = 0
    grade_exact = grade_near = graded = type_same = 0
    for k in keys:
        o = other[k] if screen is None or pos(screen.get(k)) else {"유형": "관계없음", "필요도": ""}
        r = ref[k]
        if pos(r) and pos(o):
            tp += 1
            type_same += r["유형"] == o["유형"]
            if r["필요도"] in GRADE and o["필요도"] in GRADE:
                graded += 1
                grade_exact += r["필요도"] == o["필요도"]
                grade_near += abs(GRADE[r["필요도"]] - GRADE[o["필요도"]]) <= 1
        elif pos(r):
            fn += 1
        elif pos(o):
            fp += 1
        else:
            tn += 1
    rate = lambda a, b: round(a / b, 3) if b else None  # noqa: E731
    return {"비교 쌍": len(keys), "Opus가 관계있다 본 쌍": tp + fn, "재현율": rate(tp, tp + fn), "정밀도": rate(tp, tp + fp),
            "유형 일치": rate(type_same, tp), "필요도 일치": rate(grade_exact, graded), "필요도 한 단계 안": rate(grade_near, graded)}


def _records(model: str, prompt: str = "v1") -> dict[str, dict]:
    return {json.loads(l)["id"]: json.loads(l) for l in open(out_path(model, prompt), encoding="utf-8")}


def report():
    ref = load_results("claude-opus-5-5")
    son = load_results("claude-sonnet-5-5")
    hai = load_results("claude-haiku-5-5")
    pos = lambda it: bool(it) and it["유형"] != "관계없음"  # noqa: E731
    recs = {m: _records(m) for m in PRICE}
    band = {rid: r["band"] for rid, r in recs["claude-opus-5-5"].items()}
    rand = {k: v for k, v in ref.items() if band.get(k[0]) == "무작위"}
    piped = compare(ref, son, screen=hai)
    upmid = [k for k, r in ref.items() if r.get("필요도") in ("상", "중") and k in hai]
    dropped = sum(1 for k in upmid if not pos(hai[k]))
    grades = [k for k in ref if pos(ref[k]) and k in son and pos(son[k]) and k in hai and pos(hai[k])]
    out = {"Haiku 단독 vs Opus": compare(ref, hai), "Sonnet 단독 vs Opus": compare(ref, son),
           "Haiku 거르기→Sonnet vs Opus": piped,
           "Haiku 통과 비율(무작위 표본, Sonnet으로 갈 몫)": round(sum(1 for k in rand if k in hai and pos(hai[k])) / max(1, len(rand)), 3),
           "Opus가 관계있다 본 비율(무작위 표본)": round(sum(1 for v in rand.values() if pos(v)) / max(1, len(rand)), 3),
           "Opus 상·중인데 Haiku가 버린 쌍": f"{dropped}/{len(upmid)}"}
    # 합격 기준(사용자 승인): 하나라도 못 미치면 Haiku 거르기→Sonnet 방식은 쓰지 않는다
    out["합격 기준"] = {
        "Opus 상·중을 Haiku가 버리는 비율 5% 이하": (dropped / max(1, len(upmid))) <= 0.05,
        "거르기→Sonnet 재현율 90% 이상": (piped["재현율"] or 0) >= 0.90,
        "거르기→Sonnet 정밀도 90% 이상": (piped["정밀도"] or 0) >= 0.90,
        "필요도 한 단계 안 90% 이상": (piped["필요도 한 단계 안"] or 0) >= 0.90,
        "필요도 정확히 일치 70% 이상": (piped["필요도 일치"] or 0) >= 0.70,
    }
    out["실제 금액"] = {m: round(sum((r["usage"][0] * PRICE[m][0] + r["usage"][1] * PRICE[m][1]) / 1e6 for r in recs[m].values()), 2)
                     for m in PRICE}
    # 의견이 갈린 쌍(Opus 판정 vs 거르기→Sonnet 최종): 사람이 원문으로 읽어 어느 쪽이 맞는지 본다
    diff = []
    for k, r in ref.items():
        final = son.get(k) if k in hai and pos(hai[k]) else {"유형": "관계없음", "필요도": "", "근거": ""}
        if final is None or (pos(r), r.get("필요도")) == (pos(final), final.get("필요도")):
            continue
        rec = recs["claude-opus-5-5"][k[0]]
        cand = rec["cands"][k[1] - 1] if 0 < k[1] <= len(rec["cands"]) else None
        diff.append({"id": k[0], "후보": k[1], "band": rec["band"], "원": rec["src"], "짝": cand,
                     "Opus": [r["유형"], r["필요도"], r["근거"]], "Haiku": [hai[k]["유형"], hai[k]["필요도"]] if k in hai else None,
                     "최종": [final["유형"], final["필요도"], final.get("근거", "")]})
    out["의견 갈린 쌍 수"] = len(diff)
    random.seed(5)
    (OUT_DIR / "test_disagreements.json").write_text(json.dumps(random.sample(diff, min(30, len(diff))), ensure_ascii=False, indent=1),
                                                     encoding="utf-8")
    (OUT_DIR / "test_report.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False, indent=1))


def main():
    ap = argparse.ArgumentParser(description="유사제도 후보 판정(시험: Opus·Sonnet·Haiku 비교)")
    ap.add_argument("--test", action="store_true")
    ap.add_argument("--dry-run", action="store_true", help="무료 토큰 세기로 시험 금액만 계산")
    ap.add_argument("--report", action="store_true")
    ap.add_argument("--sources", type=int, default=420, help="시험 기준 조문 수(구간 3개에 고르게)")
    ap.add_argument("--limit", type=float, default=12.0, help="이 금액(달러)에 닿으면 멈춤")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--models", default="claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5")
    ap.add_argument("--union", action="store_true", help="합집합 후보에서 무작위 표본 + 카드 원 조문")
    ap.add_argument("--prompt", default="v1", choices=sorted(PROMPTS), help="판정 지침 버전")
    args = ap.parse_args()
    if args.report:
        report()
    elif args.test:
        run_test(args.models.split(","), args.sources, args.limit, args.workers, args.dry_run, args.union, args.prompt)


if __name__ == "__main__":
    main()
