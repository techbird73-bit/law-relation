# 조문마다 일반화한 "제도 이름"을 Haiku 배치로 붙여 저장하는 스크립트. 제목을 되돌려 받아 묶음 번호 어긋남을 검사하고, 어긋난 조문은 하나씩 다시 묻는다. 제출 전 무료 토큰 세기로 금액을 어림해 상한을 넘으면 멈춘다
import argparse
import json
import random
import re
import time

import lawapi
from build_similar_candidates import EMB, is_general
from judge_similar import load_texts

OUT_DIR = lawapi.PROJECT_ROOT / "data" / "labels"
MODEL = "claude-haiku-5-5"
PRICE = (0.10, 0.50)  # 100만 토큰당 입력·출력 달러(배치는 이 값의 50%)
CHUNK = 10            # 한 요청에 묶는 조문 수
BATCH_SIZE = 6000     # 한 배치에 넣는 요청 수(256MB 제한 아래로)
PROMPT_VERSION = "inst-label-v1"

INSTR = """법령 조문마다 그 조문이 정한 '제도'의 이름을 붙입니다. 법령마다 다른 대상(주민, 외국인, 건축물, 정보시스템 등)을 빼고, 다른 법령의 같은 종류 제도와 같은 이름이 되도록 일반화합니다.
- 제도: 제도의 종류를 15자 안팎으로. 예: "등록사항 변경 신고", "감리", "청문", "실태조사", "본인 정보 열람 청구", "표준화", "거주지 이동 신고", "의견 수렴(공청회)".
- 제목: 각 조문 머리 [번호] 뒤 괄호 안에 적힌 조문 제목을 그대로 옮겨 적습니다. 제목이 없으면 "(제목 없음)".
조문마다 하나씩, 번호 순서대로 답합니다."""
SCHEMA = {"type": "object", "properties": {"라벨": {"type": "array", "items": {
    "type": "object", "properties": {"번호": {"type": "integer"}, "제목": {"type": "string"}, "제도": {"type": "string"}},
    "required": ["번호", "제목", "제도"], "additionalProperties": False}}}, "required": ["라벨"], "additionalProperties": False}


def squash(s: str) -> str:
    return re.sub(r"[\s()（）ㆍ·,]", "", s or "")


def title_ok(expected: str, got: str) -> bool:
    """되돌려 받은 제목이 그 조문의 제목인지. 띄어쓰기·괄호·가운뎃점은 무시하고, 한쪽이 다른 쪽을 품으면 맞다고 본다."""
    e, g = squash(expected) or "제목없음", squash(got) or "제목없음"
    return e == g or (len(e) >= 2 and (e in g or g in e))


def chunk_text(items: list[tuple[str, dict]]) -> str:
    return "\n\n".join(f"[{n}] 「{a['law']}」 {a['jo']} ({a['title'].strip('()') or '제목 없음'})\n{a['text']}"
                       for n, (_, a) in enumerate(items, 1))


def params(text: str) -> dict:
    return {"model": MODEL, "max_tokens": 1500, "system": INSTR, "thinking": {"type": "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            "messages": [{"role": "user", "content": text}]}


def parse_labels(items: list[tuple[str, dict]], text_out: str, check_title: bool = True) -> tuple[dict, list[str]]:
    """반환: (열쇠 → 제도 이름, 다시 물을 열쇠 목록). 번호가 없거나 제목이 안 맞으면 다시 묻는다.
    조문 하나만 물을 때는 번호가 어긋날 수 없어 제목 검사를 하지 않는다(제목을 줄이거나 바꿔 옮긴 것일 뿐)."""
    try:
        out = {it["번호"]: it for it in json.loads(text_out)["라벨"]}
    except (json.JSONDecodeError, KeyError, TypeError):
        out = {}
    good, retry = {}, []
    for n, (key, a) in enumerate(items, 1):
        it = out.get(n)
        if it and it["제도"].strip() and (not check_title or title_ok(a["title"].strip("()"), it["제목"])):
            good[key] = it["제도"].strip()
        else:
            retry.append(key)
    return good, retry


def targets(source: str) -> list[list]:
    """임베딩 열쇠 목록 순서 그대로, 일반 조항을 뺀 조문."""
    keys = [json.loads(l) for l in open(EMB / f"{source}_keys.jsonl", encoding="utf-8")]
    return [k for k in keys if not is_general(k[4])]


def build_chunks(source: str):
    keys = targets(source)
    texts = load_texts({tuple(k[:3]) for k in keys})
    items = [("|".join(k[:3]), texts[tuple(k[:3])]) for k in keys if tuple(k[:3]) in texts]
    return [items[i:i + CHUNK] for i in range(0, len(items), CHUNK)]


def client():
    import anthropic
    return anthropic.Anthropic(api_key=lawapi.env("ANTHROPIC_API_KEY"))


def estimate(chunks, sample: int = 40) -> float:
    """무료 토큰 세기로 표본 요청의 입력 토큰을 재고, 출력은 조문당 약 25토큰으로 어림해 배치 금액을 낸다."""
    c = client()
    random.seed(3)
    pick = random.sample(chunks, min(sample, len(chunks)))
    tin = sum(c.messages.count_tokens(model=MODEL, system=INSTR, messages=[{"role": "user", "content": chunk_text(ch)}]).input_tokens
              for ch in pick) / len(pick)
    n_items = sum(len(ch) for ch in chunks)
    cost = (tin * len(chunks) * PRICE[0] + n_items * 25 * PRICE[1]) / 1e6 * 0.5
    print(f"요청 {len(chunks):,}개(조문 {n_items:,}), 요청당 입력 약 {tin:,.0f}토큰 → 배치 금액 약 ${cost:.2f}", flush=True)
    return cost


def submit(source: str, chunks, limit: float):
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    state_path = OUT_DIR / f"{source}_batches.json"
    if state_path.exists():
        print("이미 제출한 배치가 있다:", state_path, flush=True)
        return
    if estimate(chunks) > limit:
        print(f"어림 금액이 상한 ${limit}를 넘어 제출하지 않는다", flush=True)
        return
    c = client()
    ids = []
    for b in range(0, len(chunks), BATCH_SIZE):
        reqs = [Request(custom_id=f"{source}-{i:06d}", params=MessageCreateParamsNonStreaming(**params(chunk_text(chunks[i]))))
                for i in range(b, min(b + BATCH_SIZE, len(chunks)))]
        batch = c.messages.batches.create(requests=reqs)
        ids.append(batch.id)
        print(f"배치 제출 {batch.id}: 요청 {len(reqs):,}", flush=True)
    state_path.write_text(json.dumps({"batches": ids, "prompt": PROMPT_VERSION}, ensure_ascii=False), encoding="utf-8")


def collect(source: str, chunks):
    """배치가 끝날 때까지 기다렸다가 결과를 받아 검사하고, 어긋난 조문은 하나씩 일반 호출로 다시 묻는다."""
    c = client()
    state = json.loads((OUT_DIR / f"{source}_batches.json").read_text(encoding="utf-8"))
    for bid in state["batches"]:
        while (b := c.messages.batches.retrieve(bid)).processing_status != "ended":
            print(f"{bid}: 처리 중 {b.request_counts.processing:,}", flush=True)
            time.sleep(120)
    labels, retry, tin, tout, failed = {}, [], 0, 0, 0
    for bid in state["batches"]:
        for r in c.messages.batches.results(bid):
            i = int(r.custom_id.split("-")[1])
            if r.result.type != "succeeded":
                failed += 1
                retry += [k for k, _ in chunks[i]]
                continue
            msg = r.result.message
            tin += msg.usage.input_tokens
            tout += msg.usage.output_tokens
            good, bad = parse_labels(chunks[i], next((x.text for x in msg.content if x.type == "text"), ""))
            labels.update(good)
            retry += bad
    batch_cost = (tin * PRICE[0] + tout * PRICE[1]) / 1e6 * 0.5
    print(f"배치 결과: 이름 {len(labels):,}, 다시 물을 조문 {len(retry):,}(실패 요청 {failed}), 배치 금액 ${batch_cost:.2f}", flush=True)
    path = OUT_DIR / f"{source}_labels.jsonl"
    done = {"|".join(json.loads(l)["key"]) for l in open(path, encoding="utf-8")} if path.exists() else set()
    with open(path, "a", encoding="utf-8") as f:  # 배치 결과를 먼저 저장한다(이어서 하기: 이미 있는 열쇠는 건너뜀)
        for key, name in labels.items():
            if key not in done:
                f.write(json.dumps({"key": key.split("|"), "제도": name, "prompt": PROMPT_VERSION}, ensure_ascii=False) + "\n")
                done.add(key)
    retry_items = [k for k in retry if k not in done]
    retry_cost = retry_once(c, path, retry_items, {k: a for ch in chunks for k, a in ch})
    print(f"저장 끝: 이름 {len(done) + 0:,}+다시 물은 것, 다시 묻기 금액 ${retry_cost:.2f}, 합계 약 ${batch_cost + retry_cost:.2f}", flush=True)


def retry_once(c, path, keys: list[str], by_key: dict, workers: int = 8) -> float:
    """조문 하나씩 일반 호출로 다시 묻는다(번호가 어긋날 수 없다). 병렬로 묻고 받는 즉시 파일에 덧붙인다."""
    import threading
    from concurrent.futures import ThreadPoolExecutor
    lock, cost, n = threading.Lock(), [0.0], [0]

    def one(key):
        resp = c.messages.create(**params(chunk_text([(key, by_key[key])])))
        good, _ = parse_labels([(key, by_key[key])], next((x.text for x in resp.content if x.type == "text"), ""), check_title=False)
        with lock:
            cost[0] += (resp.usage.input_tokens * PRICE[0] + resp.usage.output_tokens * PRICE[1]) / 1e6
            with open(path, "a", encoding="utf-8") as f:
                for k, name in good.items():
                    f.write(json.dumps({"key": k.split("|"), "제도": name, "prompt": PROMPT_VERSION}, ensure_ascii=False) + "\n")
            n[0] += 1
            if n[0] % 500 == 0:
                print(f"  다시 묻기 {n[0]:,}/{len(keys):,}, 금액 ${cost[0]:.2f}", flush=True)

    with ThreadPoolExecutor(workers) as ex:
        list(ex.map(one, keys))
    return cost[0]


def main():
    ap = argparse.ArgumentParser(description="조문 제도 이름 붙이기(Haiku 배치)")
    ap.add_argument("--source", default="law")
    ap.add_argument("--estimate", action="store_true")
    ap.add_argument("--submit", action="store_true")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--limit", type=float, default=12.0)
    args = ap.parse_args()
    chunks = build_chunks(args.source)
    if args.estimate:
        estimate(chunks)
    if args.submit:
        submit(args.source, chunks, args.limit)
    if args.collect:
        collect(args.source, chunks)


if __name__ == "__main__":
    main()
