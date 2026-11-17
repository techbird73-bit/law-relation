# 유사제도 상·중 판정 쌍 중 '기관별 자체 운영 조항'(다른 기관이 자기 운영을 위해 같은 꼴로 둔 조항)을 Haiku 배치로 가려 필요도를 '하'로 내리는 스크립트
import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor

import lawapi
import judge_batch as jb
from judge_similar import user_text

OUT = jb.OUT_DIR / "boilerplate.jsonl"   # judge_key → 판별 결과. 같은 열쇠는 다시 묻지 않는다
VERSION = "boiler-v1"
TAG = "[기관 자체 운영 조항] "
SYSTEM = """당신은 법제처 법령 심사관입니다. 두 조문이 '기관별 자체 운영 조항'인지 판정합니다.

기관별 자체 운영 조항: 서로 다른 기관·단체(공제회, 연구원, 위원회, 각 부처와 소속기관 직제, 각 기관의 인사·보수·회계 규칙 등)가 자기 조직·인사·예산·내부 운영을 위해 거의 같은 꼴로 둔 조항. 한 기관이 고쳐도 다른 기관은 자기 사정에 따라 따로 정하면 된다.

다음은 기관별 자체 운영 조항이 아니다.
- 같은 제도를 법률·시행령·시행규칙·훈령·고시·지침이 나눠 정한 경우. 상위 규정을 하위 규정이 옮겨 적은 경우도 포함한다.
- 국가와 지방(국가공무원과 지방공무원, 국세와 지방세, 국가계약과 지방계약, 국가 보조금과 지방 보조금)처럼 짝을 맞춰 운영하는 병행 법령의 같은 조항.
- 국민·사업자·주민에게 적용되는 요건·절차·기한·금액·세율을 정한 조항.

판단이 어려우면 '아니다'로 한다. 근거는 30자 안으로 쓴다."""
SCHEMA = {"type": "object", "properties": {"기관자체조항": {"type": "boolean"}, "근거": {"type": "string"}},
          "required": ["기관자체조항", "근거"], "additionalProperties": False}
# v1은 결론을 근거보다 먼저 써서 근거와 결론이 어긋난 경우가 많았다. 다시 확인할 때는 근거를 먼저 쓰게 한다
RECHECK_VERSION = "boiler-v1b"
SCHEMA_RECHECK = {"type": "object", "properties": {"근거": {"type": "string"}, "기관자체조항": {"type": "boolean"}},
                  "required": ["근거", "기관자체조항"], "additionalProperties": False}


def targets(cache: dict, scope: str) -> list[dict]:
    """이번 범위 요청에 든 쌍 가운데 유사제도·유사규정 상·중 판정만."""
    reqs = [json.loads(l) for l in open(jb.OUT_DIR / f"requests_{scope}.jsonl", encoding="utf-8")]
    want = {(tuple(r["src"]), tuple(c["key"])) for r in reqs for c in r["cands"]}
    return [v for v in cache.values() if (tuple(v["src"]), tuple(v["dst"])) in want
            and v["result"]["유형"] != "관계없음" and v["result"]["필요도"] in ("상", "중")]


def pair_text(v, arts) -> str:
    return user_text(arts[tuple(v["src"])], [arts[tuple(v["dst"])]]).replace("[기준 조문]", "[조문 A]").replace("[후보 1]", "[조문 B]")


def params(text: str, schema: dict = SCHEMA) -> dict:
    return {"model": jb.MODEL, "max_tokens": 300, "system": SYSTEM, "thinking": {"type": "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": schema}},
            "messages": [{"role": "user", "content": text}]}


def parse(text: str):
    try:
        d = json.loads(text)
        return bool(d["기관자체조항"]), str(d["근거"])
    except (json.JSONDecodeError, KeyError, TypeError):
        return None


def read_out() -> dict:
    """judge_key → 최종 판별. 같은 열쇠가 여러 줄이면 v1과 다시 확인(v1b)이 모두 '예'일 때만 걸린 것으로 본다."""
    out = {}
    if not OUT.exists():
        return out
    for line in open(OUT, encoding="utf-8"):
        r = json.loads(line)
        prev = out.get(r["judge_key"])
        if prev and r["version"] == RECHECK_VERSION:
            r = dict(r, flag=prev["flag"] and r["flag"])
        out[r["judge_key"]] = r
    return out


def run(scope: str, limit: float, recheck: bool = False):
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request
    done = read_out()
    if recheck:  # v1에서 걸렸고 아직 다시 확인하지 않은 쌍
        version, schema = RECHECK_VERSION, SCHEMA_RECHECK
        cache = jb.read_cache()
        todo = [cache[k] for k, v in done.items() if v["flag"] and v["version"] == VERSION and k in cache]
    else:
        version, schema = VERSION, SCHEMA
        todo = [v for v in targets(jb.read_cache(), scope) if v["judge_key"] not in done]
    arts = jb.load_articles({tuple(v["src"]) for v in todo} | {tuple(v["dst"]) for v in todo})
    c = jb.client().with_options(timeout=900, max_retries=4)  # 6,000건 배치 제출은 기본 시간 제한을 넘을 수 있다
    sample = todo[:: max(1, len(todo) // 30)][:30]
    tin = sum(c.messages.count_tokens(model=jb.MODEL, system=SYSTEM, messages=[
        {"role": "user", "content": pair_text(v, arts)}]).input_tokens for v in sample) / max(1, len(sample))
    # 출력은 행안부 실측(배치 $2.65 / 22,504쌍)으로 요청당 약 140토큰. 처음 어림(45)은 실제의 3분의 1이었다
    est = len(todo) * (tin * jb.PRICE[0] + 140 * jb.PRICE[1]) / 1e6 * 0.5
    # 제출 상태를 배치마다 파일에 남긴다. 배치가 많으면 처리 중 요청 한도(429)에 걸리므로 기다렸다 이어서 낸다
    state_path = jb.OUT_DIR / f"batches_boiler_{scope}_{version}.json"
    state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {"batches": [], "next": 0}
    if state["next"] and state.get("total") != len(todo):
        print(f"대상 수가 처음 제출 때({state.get('total')})와 달라 이어서 낼 수 없다: {len(todo):,}", flush=True)
        return
    print(f"대상 {len(todo):,}쌍, 요청당 입력 약 {tin:,.0f}토큰 → 배치 금액 약 ${est:.2f}, 이미 제출 {state['next']:,}", flush=True)
    if not state["next"] and est > limit:
        print(f"상한 ${limit}를 넘어 제출하지 않는다", flush=True)
        return
    state["total"] = len(todo)
    import anthropic
    b = state["next"]
    while b < len(todo):
        part = todo[b:b + jb.BATCH_SIZE]
        try:
            batch = c.messages.batches.create(requests=[
                Request(custom_id=f"b{b + i:06d}", params=MessageCreateParamsNonStreaming(**params(pair_text(v, arts), schema)))
                for i, v in enumerate(part)])
        except anthropic.RateLimitError:
            print(f"처리 중 요청 한도, 15분 뒤 이어서 (누적 {b:,})", flush=True)
            time.sleep(900)
            continue
        state["batches"].append(batch.id)
        b = state["next"] = b + len(part)
        state_path.write_text(json.dumps(state), encoding="utf-8")
        print(f"배치 제출 {batch.id}: {len(part):,} (누적 {b:,})", flush=True)
    ids = state["batches"]
    for bid in ids:
        while (st := c.messages.batches.retrieve(bid)).processing_status != "ended":
            print(f"{bid}: 처리 중 {st.request_counts.processing:,}", flush=True)
            time.sleep(120)
    by_id = {f"b{i:06d}": v for i, v in enumerate(todo)}
    tok, retry, rows = [0, 0], [], []
    for bid in ids:
        for res in c.messages.batches.results(bid):
            v = by_id[res.custom_id]
            got = None
            if res.result.type == "succeeded":
                m = res.result.message
                tok[0] += m.usage.input_tokens
                tok[1] += m.usage.output_tokens
                got = parse(next((x.text for x in m.content if x.type == "text"), ""))
            if got is None:
                retry.append(v)
            else:
                rows.append({"judge_key": v["judge_key"], "version": version, "flag": got[0], "근거": got[1]})

    def one(v):
        r = c.messages.create(**params(pair_text(v, arts), schema))
        got = parse(next((x.text for x in r.content if x.type == "text"), ""))
        return v, got, (r.usage.input_tokens * jb.PRICE[0] + r.usage.output_tokens * jb.PRICE[1]) / 1e6

    extra = 0.0
    with ThreadPoolExecutor(8) as ex:
        for v, got, cost in ex.map(one, retry):
            extra += cost
            if got is not None:
                rows.append({"judge_key": v["judge_key"], "version": version, "flag": got[0], "근거": got[1]})
    with open(OUT, "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    bc = (tok[0] * jb.PRICE[0] + tok[1] * jb.PRICE[1]) / 1e6 * 0.5
    print(f"저장 {len(rows):,}, 기관 자체 조항 {sum(r['flag'] for r in rows):,}, 다시 묻기 {len(retry):,}, "
          f"금액 배치 ${bc:.2f} + 다시 묻기 ${extra:.2f}", flush=True)


def load_db():
    """걸린 쌍은 필요도를 '하'로 내리고 근거 앞에 표시를 붙인다. 다시 확인에서 풀린 쌍은 원래 필요도·근거로 되돌린다.
    표시가 붙었는지로 판단하므로 여러 번 돌려도 안전하다."""
    import psycopg
    out, cache = read_out(), jb.read_cache()
    on = [k for k, v in out.items() if v["flag"]]
    off = [(cache[k]["result"]["필요도"], k) for k, v in out.items() if not v["flag"] and k in cache]
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        n = conn.execute("update relations set necessity = '하', rationale = %s || coalesce(rationale, '') "
                         "where judge_key = any(%s) and coalesce(rationale, '') not like %s",
                         (TAG, on, TAG + "%")).rowcount
        # judge_key에 색인이 없어 한 행씩 고치면 행마다 표 전체를 훑는다. 배열로 묶어 한 번에 고친다
        back = conn.execute("update relations r set necessity = o.nec, rationale = substr(r.rationale, %s) "
                            "from unnest(%s::text[], %s::text[]) as o(nec, k) "
                            "where r.judge_key = o.k and r.rationale like %s",
                            (len(TAG) + 1, [x[0] for x in off], [x[1] for x in off], TAG + "%")).rowcount
        conn.commit()
    print(f"필요도 '하'로 내림: {n:,}행, 원래대로 되돌림: {back:,}행", flush=True)


def main():
    ap = argparse.ArgumentParser(description="유사제도 상·중 쌍에서 기관별 자체 운영 조항 가려 내리기")
    ap.add_argument("--scope", default="mois")
    ap.add_argument("--run", action="store_true")
    ap.add_argument("--load", action="store_true")
    ap.add_argument("--recheck", action="store_true", help="v1에서 걸린 쌍을 근거 먼저 쓰는 형식으로 다시 확인")
    ap.add_argument("--limit", type=float, default=3.0)
    args = ap.parse_args()
    if args.run or args.recheck:
        run(args.scope, args.limit, recheck=args.recheck)
    if args.load:
        load_db()


if __name__ == "__main__":
    main()
