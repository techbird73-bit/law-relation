# 유사제도·유사규정 본 판정(Haiku 배치)을 소관부처 범위로 돌리고, 판정을 재사용 열쇠로 저장해 다시 묻지 않으며, 관계있는 쌍을 relations에 적재하는 스크립트
import argparse
import gzip
import hashlib
import json
import random
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import lawapi
from build_relations import norm
from judge_similar import INSTRUCTIONS_V2, user_text

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
OUT_DIR = lawapi.PROJECT_ROOT / "data" / "llm"
CANDS = PARSED / "similar_candidates_union.jsonl.gz"
CACHE = OUT_DIR / "judgments.jsonl"   # 모든 판정(관계없음 포함). 같은 열쇠는 다시 묻지 않는다
MODEL = "claude-haiku-5-5"
PROMPT_VERSION = "similar-v2b"        # 지침 v2 + 후보 법령명 되돌려 받기(번호 어긋남 검사)
PRICE = (0.10, 0.50)                  # 100만 토큰당 입력·출력 달러(배치는 50%)
BATCH_SIZE = 6000

SCHEMA = {
    "type": "object",
    "properties": {"판정": {"type": "array", "items": {
        "type": "object",
        "properties": {"후보": {"type": "integer"},
                       "후보법령": {"type": "string"},
                       "유형": {"type": "string", "enum": ["유사제도", "유사규정", "관계없음"]},
                       "필요도": {"type": "string", "enum": ["상", "중", "하", ""]},
                       "근거": {"type": "string"}},
        "required": ["후보", "후보법령", "유형", "필요도", "근거"], "additionalProperties": False}}},
    "required": ["판정"], "additionalProperties": False,
}
INSTRUCTIONS = INSTRUCTIONS_V2 + "\n- 후보법령에는 그 후보 조문 머리의 「」 안 법령 이름을 그대로 옮겨 적는다."


def judge_key(h1: str, h2: str, prompt: str = PROMPT_VERSION, model: str = MODEL) -> str:
    """두 조문 지문값(순서 무관) + 지침 버전 + 모델. 조문이 안 바뀌면 같은 열쇠라 다시 묻지 않는다."""
    a, b = sorted([h1, h2])
    return hashlib.sha1(f"{a}|{b}|{prompt}|{model}".encode()).hexdigest()[:32]


def params(text: str) -> dict:
    return {"model": MODEL, "max_tokens": 3000, "system": INSTRUCTIONS, "thinking": {"type": "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            "messages": [{"role": "user", "content": text}]}


def load_articles(keys: set[tuple]) -> dict[tuple, dict]:
    """(source, MST, article_key) → {law, jo, title, text, hash}. 필요한 조문만 읽는다."""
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
                              "text": a["본문"], "hash": a["content_hash"]}
    return out


def law_authority() -> dict[str, str]:
    return {json.loads(l)["law"]["MST"]: json.loads(l)["law"].get("소관부처") or ""
            for l in gzip.open(PARSED / "law.jsonl.gz", "rt", encoding="utf-8")}


def select_pairs(rows, authority: str, auth: dict[str, str]):
    """범위 안 쌍. 원이 그 부처 법령이면 후보 전부, 아니면 후보 중 그 부처 법령만(같은 쌍은 후보 파일에서 한 원에만 있다).
    authority가 '*'이면 모든 부처 법령이 범위다."""
    def ours(key) -> bool:
        return key[0] == "law" and (authority == "*" or auth.get(key[1]) == authority)
    for r in rows:
        src = r["src"]
        mine = ours(src)
        cands = [c for c in r["cands"] if mine or ours(c["key"])]
        if cands:
            yield src, cands


def read_cache() -> dict[str, dict]:
    if not CACHE.exists():
        return {}
    return {json.loads(l)["judge_key"]: json.loads(l) for l in open(CACHE, encoding="utf-8")}


def build_requests(authority: str):
    auth = law_authority()
    rows = [json.loads(l) for l in gzip.open(CANDS, "rt", encoding="utf-8")]
    picked = list(select_pairs(rows, authority, auth))
    keys = {tuple(s[:3]) for s, _ in picked} | {tuple(c["key"][:3]) for _, cs in picked for c in cs}
    arts = load_articles(keys)
    cache = read_cache()
    reqs, skipped = [], 0
    for n, (src, cands) in enumerate(picked):
        s = arts.get(tuple(src[:3]))
        if not s:
            continue
        keep = []
        for c in cands:
            a = arts.get(tuple(c["key"][:3]))
            if not a:
                continue
            if judge_key(s["hash"], a["hash"]) in cache:
                skipped += 1
                continue
            keep.append({"key": c["key"][:3], "본문": c["본문"]})
        if keep:
            reqs.append({"id": f"r{n:06d}", "src": src[:3], "cands": keep})
    return reqs, arts, skipped


def request_text(req, arts) -> str:
    return user_text(arts[tuple(req["src"])], [arts[tuple(c["key"])] for c in req["cands"]])


def parse_result(req, arts, text_out: str, check_names: bool = True):
    """반환: (받아들인 판정 목록, 다시 물을 후보 위치 목록). 번호가 없거나 후보 법령명이 다르면 다시 묻는다."""
    try:
        items = {it["후보"]: it for it in json.loads(text_out)["판정"]}
    except (json.JSONDecodeError, KeyError, TypeError):
        items = {}
    good, retry = [], []
    for i, c in enumerate(req["cands"], 1):
        it = items.get(i)
        want = norm(arts[tuple(c["key"])]["law"])
        got = norm(it["후보법령"].strip("「」")) if it else ""
        if it and (not check_names or want == got or (len(got) >= 2 and (got in want or want in got))):
            good.append((i - 1, it))
        else:
            retry.append(i - 1)
    return good, retry


def cache_rows(req, arts, good, usage, prompt=PROMPT_VERSION):
    """판정 → 재사용 저장 행. 요청 토큰은 후보 수로 나눠 적는다."""
    s = arts[tuple(req["src"])]
    n = max(1, len(req["cands"]))
    for idx, it in good:
        c = req["cands"][idx]
        a = arts[tuple(c["key"])]
        yield {"judge_key": judge_key(s["hash"], a["hash"], prompt), "src": req["src"], "dst": c["key"],
               "src_hash": s["hash"], "dst_hash": a["hash"], "prompt": prompt, "model": MODEL, "본문유사도": c["본문"],
               "result": {"유형": it["유형"], "필요도": it["필요도"], "근거": it["근거"]},
               "tokens": [usage[0] // n, usage[1] // n]}


def client():
    import anthropic
    return anthropic.Anthropic(api_key=lawapi.env("ANTHROPIC_API_KEY"))


def estimate(reqs, arts, sample: int = 40) -> float:
    c = client()
    random.seed(4)
    pick = random.sample(reqs, min(sample, len(reqs)))
    tin = sum(c.messages.count_tokens(model=MODEL, system=INSTRUCTIONS,
                                      messages=[{"role": "user", "content": request_text(r, arts)}]).input_tokens
              for r in pick) / len(pick)
    n_pairs = sum(len(r["cands"]) for r in reqs)
    cost = (tin * len(reqs) * PRICE[0] + n_pairs * 55 * PRICE[1]) / 1e6 * 0.5
    print(f"요청 {len(reqs):,}, 쌍 {n_pairs:,}, 요청당 입력 약 {tin:,.0f}토큰 → 배치 금액 약 ${cost:.2f}", flush=True)
    return cost


def submit(scope: str, reqs, arts, limit: float):
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    state = OUT_DIR / f"batches_{scope}.json"
    if state.exists():
        print("이미 제출한 배치가 있다:", state, flush=True)
        return
    if estimate(reqs, arts) > limit:
        print(f"어림 금액이 상한 ${limit}를 넘어 제출하지 않는다", flush=True)
        return
    with open(OUT_DIR / f"requests_{scope}.jsonl", "w", encoding="utf-8") as f:
        for r in reqs:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    c = client()
    ids = []
    for b in range(0, len(reqs), BATCH_SIZE):
        batch = c.messages.batches.create(requests=[
            Request(custom_id=r["id"], params=MessageCreateParamsNonStreaming(**params(request_text(r, arts))))
            for r in reqs[b:b + BATCH_SIZE]])
        ids.append(batch.id)
        print(f"배치 제출 {batch.id}: 요청 {min(BATCH_SIZE, len(reqs) - b):,}", flush=True)
    state.write_text(json.dumps({"batches": ids, "prompt": PROMPT_VERSION}, ensure_ascii=False), encoding="utf-8")


def collect(scope: str, workers: int = 8):
    """배치를 기다렸다가 결과를 검사해 저장하고, 번호·법령명이 어긋난 후보는 하나씩 다시 묻는다."""
    c = client()
    state = json.loads((OUT_DIR / f"batches_{scope}.json").read_text(encoding="utf-8"))
    reqs = {json.loads(l)["id"]: json.loads(l) for l in open(OUT_DIR / f"requests_{scope}.jsonl", encoding="utf-8")}
    keys = {tuple(r["src"]) for r in reqs.values()} | {tuple(cd["key"]) for r in reqs.values() for cd in r["cands"]}
    arts = load_articles(keys)
    for bid in state["batches"]:
        while (b := c.messages.batches.retrieve(bid)).processing_status != "ended":
            print(f"{bid}: 처리 중 {b.request_counts.processing:,}", flush=True)
            time.sleep(120)
    done = set(read_cache())
    lock = threading.Lock()
    tin = tout = 0
    retry = []

    def save(rows):
        with lock, open(CACHE, "a", encoding="utf-8") as f:
            for row in rows:
                if row["judge_key"] not in done:
                    done.add(row["judge_key"])
                    f.write(json.dumps(row, ensure_ascii=False) + "\n")

    for bid in state["batches"]:
        for res in c.messages.batches.results(bid):
            req = reqs[res.custom_id]
            if res.result.type != "succeeded":
                retry += [(req, i) for i in range(len(req["cands"]))]
                continue
            msg = res.result.message
            tin += msg.usage.input_tokens
            tout += msg.usage.output_tokens
            good, bad = parse_result(req, arts, next((x.text for x in msg.content if x.type == "text"), ""))
            save(cache_rows(req, arts, good, (msg.usage.input_tokens, msg.usage.output_tokens)))
            retry += [(req, i) for i in bad]
    batch_cost = (tin * PRICE[0] + tout * PRICE[1]) / 1e6 * 0.5
    print(f"배치 결과 저장, 다시 물을 후보 {len(retry):,}, 배치 금액 ${batch_cost:.2f}", flush=True)
    cost = [0.0]

    def one(item):
        req, i = item
        single = dict(req, cands=[req["cands"][i]])
        resp = c.messages.create(**params(request_text(single, arts)))
        good, _ = parse_result(single, arts, next((x.text for x in resp.content if x.type == "text"), ""), check_names=False)
        save(cache_rows(single, arts, good, (resp.usage.input_tokens, resp.usage.output_tokens)))
        with lock:
            cost[0] += (resp.usage.input_tokens * PRICE[0] + resp.usage.output_tokens * PRICE[1]) / 1e6

    with ThreadPoolExecutor(workers) as ex:
        list(ex.map(one, retry))
    print(f"다시 묻기 금액 ${cost[0]:.2f}, 합계 약 ${batch_cost + cost[0]:.2f}", flush=True)


def relation_rows(cache: dict[str, dict]):
    """관계있는 판정만 relations 행으로. 관계없음은 재사용 저장에만 남긴다."""
    for row in cache.values():
        r = row["result"]
        if r["유형"] == "관계없음":
            continue
        yield row


def no_nul(s: str | None) -> str | None:
    """Postgres text·jsonb는 NUL 문자를 받지 않는다. 응답에 드물게 섞여(2026-11-17 다른 부처 판정 1건) 적재가 통째로 실패했다."""
    return s.replace("\x00", "").replace("\\u0000", "") if s else s  # 원문 NUL과 JSON 안의 \u0000 표기 둘 다


def load_db(scope: str):
    """이번 범위의 판정을 llm_judgments·relations에 넣는다. 같은 열쇠의 이전 행은 지우고 다시 넣어 여러 번 돌려도 안전하다."""
    import psycopg
    cache = read_cache()
    reqs = [json.loads(l) for l in open(OUT_DIR / f"requests_{scope}.jsonl", encoding="utf-8")]
    want = {(tuple(r["src"]), tuple(cd["key"])) for r in reqs for cd in r["cands"]}
    mine = {k: v for k, v in cache.items() if (tuple(v["src"]), tuple(v["dst"])) in want}
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        law_ids = {(s, m): i for i, s, m in conn.execute("select id, source, mst from laws").fetchall()}
        needed = {(law_ids.get(tuple(v["src"][:2])), v["src"][2]) for v in mine.values()} | \
                 {(law_ids.get(tuple(v["dst"][:2])), v["dst"][2]) for v in mine.values()}
        art_ids = {}
        for law_id, key, aid in conn.execute("select law_id, article_key, id from articles where law_id = any(%s)",
                                             (list({l for l, _ in needed if l}),)).fetchall():
            art_ids[(law_id, key)] = aid
        with conn.cursor() as cur:
            cur.execute("delete from relations where judge_key = any(%s)", (list(mine),))
            cur.execute("delete from llm_judgments where judge_key = any(%s)", (list(mine),))
            with cur.copy("copy llm_judgments (judge_key, src_hash, dst_hash, prompt_version, model, result, "
                          "input_tokens, output_tokens) from stdin") as cp:
                for k, v in mine.items():
                    cp.write_row((k, v["src_hash"], v["dst_hash"], v["prompt"], v["model"],
                                  no_nul(json.dumps(v["result"], ensure_ascii=False)), v["tokens"][0], v["tokens"][1]))
            n = 0
            with cur.copy("copy relations (src_article_id, dst_article_id, dst_law_id, dst_text, type, scope, granularity, "
                          "method, score, necessity, rationale, judge_key) from stdin") as cp:
                for v in relation_rows(mine):
                    sl, dl = law_ids.get(tuple(v["src"][:2])), law_ids.get(tuple(v["dst"][:2]))
                    s, d = art_ids.get((sl, v["src"][2])), art_ids.get((dl, v["dst"][2]))
                    if not s or not d:
                        continue
                    r = v["result"]
                    cp.write_row((s, d, dl, None, r["유형"], "외부", "조문", "LLM", v["본문유사도"],
                                  r["필요도"] or None, no_nul(r["근거"]) or None, v["judge_key"]))
                    n += 1
        conn.commit()
    print(f"적재: 판정 {len(mine):,}, 관계 {n:,}", flush=True)


def main():
    ap = argparse.ArgumentParser(description="유사제도·유사규정 본 판정(Haiku 배치, 소관부처 범위)")
    ap.add_argument("--authority", default="행정안전부")
    ap.add_argument("--scope", default="mois", help="상태·요청 파일 이름에 쓰는 짧은 범위 이름")
    ap.add_argument("--estimate", action="store_true")
    ap.add_argument("--submit", action="store_true")
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--load", action="store_true")
    ap.add_argument("--limit", type=float, default=30.0)
    args = ap.parse_args()
    if args.estimate or args.submit:
        reqs, arts, skipped = build_requests(args.authority)
        print(f"이미 판정해 건너뛴 쌍 {skipped:,}", flush=True)
        if args.estimate:
            estimate(reqs, arts)
        if args.submit:
            submit(args.scope, reqs, arts, args.limit)
    if args.collect:
        collect(args.scope)
    if args.load:
        load_db(args.scope)


if __name__ == "__main__":
    main()
