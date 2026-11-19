# 개념 차용 관계 찾기: 조문이 법령 이름 없이 쓰는 '다른 법률이 정하는 용어'를 Haiku로 뽑고, 그 법률 체계에서 용어를 정하는 조문을 무료 검색으로 찾는다
import argparse
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

import lawapi
import judge_batch as jb

OUT_DIR = lawapi.PROJECT_ROOT / "data" / "llm"
VERSION = "concept-v1"
SYSTEM = """당신은 법제처 법령 심사관입니다. 조문 하나를 받아, 그 조문이 쓰는 용어 가운데 '다른 법률이 뜻·요건·절차를 정하는 법률 개념'을 찾습니다. 그 법률이 바뀌면 이 조문도 고쳐야 할 수 있는 용어가 대상입니다.

대상: 다른 법률에 근거한 절차·처분·결정·신분·자격·기관·제도·기간 등. 예: 공소제기·불기소처분(형사소송법), 체납처분(국세징수법), 개인회생(채무자 회생 및 파산에 관한 법률), 장기요양등급(노인장기요양보험법).

빼는 것
- 조문 안에서 「」로 법령 이름을 적어 인용한 법령의 용어. 이미 인용 관계로 잡힌다.
- 이 조문이 속한 법령(같은 법률·시행령·시행규칙) 안에서 정하는 용어.
- 여러 법에 두루 쓰이는 일반 행정 용어(허가, 신고, 과태료, 행정처분, 공무원, 법인, 청문 등)와 일상어.
- 그 용어를 정하는 법률을 확실히 모르면 빼라. 지어내지 않는다.

정하는법률은 시행령·시행규칙이 아닌 법률의 정식 이름으로 쓴다. 해당이 없으면 빈 목록을 낸다. 근거는 25자 안으로 쓴다."""
SCHEMA = {"type": "object", "properties": {"항목": {"type": "array", "items": {
    "type": "object", "properties": {"용어": {"type": "string"}, "정하는법률": {"type": "string"},
                                     "확신": {"type": "string", "enum": ["상", "중", "하"]}, "근거": {"type": "string"}},
    "required": ["용어", "정하는법률", "확신", "근거"], "additionalProperties": False}}},
    "required": ["항목"], "additionalProperties": False}
SUB = re.compile(r"\s*시행(령|규칙)$")
# 행정규칙 조문용 덧붙임(2026-11-17 사용자 결정: 행정규칙끼리는 빼고 상위 법령이 정하는 개념만)
ADMRUL_EXTRA = """

이번 조문은 행정규칙(고시·훈령·예규 등)의 조문입니다. 정하는법률은 법률만 대상으로 하고, 다른 행정규칙이나 지침이 정하는 용어는 빼라."""
SOURCE = "law"  # 'law' 법령 조문, 'admrul' 행정규칙 조문. --source로 바꾼다


def system_prompt() -> str:
    return SYSTEM + (ADMRUL_EXTRA if SOURCE == "admrul" else "")


def params(text: str) -> dict:
    return {"model": jb.MODEL, "max_tokens": 600, "system": system_prompt(), "thinking": {"type": "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            "messages": [{"role": "user", "content": text}]}


def article_text(a: dict) -> str:
    return f"[법령] {a['law']}\n[조문] {a['label']} {a['title'] or ''}\n{a['content']}"


def jo_label(jo, br) -> str:
    return f"제{jo}조" + (f"의{br}" if br else "") if jo else "전문"


def stems(term: str) -> list[str]:
    """용어와 그 줄기. '불송치결정' → ['불송치결정', '불송치'], '불기소처분' → ['불기소처분', '불기소']."""
    t = re.sub(r"\s+", "", term)
    out = [t]
    for suf in ("결정", "처분", "절차", "제도", "명령", "신청"):
        if t.endswith(suf) and len(t) - len(suf) >= 2:
            out.append(t[: -len(suf)])
    return out


def score_article(term_stems: list[str], title: str, content: str) -> int:
    """용어를 정하는 조문일수록 높게. 정의('…'이란/란) > 제목이 용어로 시작 > 제목에 포함 > 본문 등장.
    시범에서 제목에 용어가 들어간 아무 조문(예: 지상권자의 갱신청구권)을 고르는 일이 많아 정의·제목 시작을 더 무겁게 둔다."""
    title, body = re.sub(r"\s+", "", title or ""), re.sub(r"\s+", "", content or "")
    s = 0
    for i, t in enumerate(term_stems):
        w = 1 if i == 0 else 0.6
        if re.search(r"[“\"‘']" + re.escape(t) + r"[”\"’']?(이)?란", body):
            s += 20 * w
        if title.startswith(t):
            s += 15 * w
        elif t in title:
            s += 8 * w
        if t in title and re.search(r"의의|정의|종류|요건", title):
            s += 5 * w
        s += min(body.count(t), 5) * w
    return int(s * 10)


class Resolver:
    """법률 이름 → 체계 조문, 용어 → 정하는 조문 후보."""

    def __init__(self, conn):
        self.conn = conn
        rows = conn.execute("select id, name from laws where status = '현행' and source = 'law'").fetchall()
        self.by_name = {}
        for lid, name in rows:
            self.by_name.setdefault(re.sub(r"\s+", "", name), []).append((lid, name))
        self.cache = {}
        self.titles = None

    def title_starts(self, term: str) -> list:
        """모든 현행 법률·시행령·시행규칙에서 제목이 용어로 시작하는 조문(처음 부를 때 제목만 한 번 읽는다)."""
        if self.titles is None:
            rows = self.conn.execute(
                "select a.id, l.name, a.jo_no, a.jo_branch, a.title, left(a.content, 200) from articles a join laws l on l.id = a.law_id "
                "where l.source = 'law' and l.status = '현행' and not a.is_addendum and not a.is_deleted "
                "and a.article_key not like 'tbl:%%' and a.title is not null order by a.id").fetchall()  # 순서를 고정해야 돌릴 때마다 같은 후보를 고른다
            # 공백 뺀 제목은 한 번만 만들고, 같은 용어는 다시 훑지 않는다(행정규칙 적재에서 용어마다 수십만 제목을 훑어 17시간 넘게 걸렸다)
            self.titles = [(re.sub(r"\s+", "", a[4]), a) for a in rows]
            self.starts = {}
        t = re.sub(r"\s+", "", term)
        if t not in self.starts:
            self.starts[t] = [a for nt, a in self.titles if nt.startswith(t)]
        return self.starts[t]

    def system(self, law_name: str):
        base = SUB.sub("", re.sub(r"\s+", "", law_name.strip("「」 ")))
        if base in self.cache:
            return self.cache[base]
        ids = [lid for n in (base, base + "시행령", base + "시행규칙") for lid, _ in self.by_name.get(n, [])]
        arts = []
        if ids:
            arts = self.conn.execute(
                "select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content from articles a join laws l on l.id = a.law_id "
                "where a.law_id = any(%s) and not a.is_addendum and not a.is_deleted and a.article_key not like 'tbl:%%' order by a.id",
                (ids,)).fetchall()
        self.cache[base] = arts
        return arts

    def find(self, term: str, law_name: str, top: int = 3):
        arts = self.system(law_name)
        if not arts:
            return None  # 법률을 못 찾음
        st = stems(term)
        scored = sorted(((score_article(st, a[4], a[5]), a) for a in arts), key=lambda x: -x[0])
        return [{"id": a[0], "law": a[1], "jo": jo_label(a[2], a[3]), "title": a[4] or "", "score": s}
                for s, a in scored[:top] if s > 0]


def pilot(n: int, seed: float, limit: float):
    import psycopg
    c = jb.client()
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        base_sql = ("select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content from articles a join laws l on l.id = a.law_id "
                    "where l.source = 'law' and l.status = '현행' and not a.is_addendum and not a.is_deleted "
                    "and a.article_key not like 'tbl:%%' and length(a.content) > 80")
        must = conn.execute(base_sql + " and l.name = '전자정부법' and a.jo_no = 42 and a.jo_branch = 0").fetchall()
        conn.execute("select setseed(%s)", (seed,))
        rnd = conn.execute(base_sql + " and a.id <> all(%s) order by random() limit %s", ([m[0] for m in must], n - len(must))).fetchall()
        arts = [{"id": r[0], "law": r[1], "label": jo_label(r[2], r[3]), "title": r[4], "content": r[5]} for r in must + rnd]
        print(f"시범 조문 {len(arts)}", flush=True)

        def one(a):
            r = c.messages.create(**params(article_text(a)))
            text = next((x.text for x in r.content if x.type == "text"), "")
            try:
                items = json.loads(text)["항목"]
            except (json.JSONDecodeError, KeyError, TypeError):
                items = None
            return a, items, (r.usage.input_tokens * jb.PRICE[0] + r.usage.output_tokens * jb.PRICE[1]) / 1e6

        spent, out = 0.0, []
        with ThreadPoolExecutor(8) as ex:
            for a, items, cost in ex.map(one, arts):
                spent += cost
                out.append((a, items))
                if spent > limit:
                    print(f"상한 ${limit} 넘음, 멈춤", flush=True)
                    break
        res = Resolver(conn)
        rows = []
        for a, items in out:
            for it in items or []:
                found = res.find(it["용어"], it["정하는법률"])
                rows.append({"src": {k: a[k] for k in ("id", "law", "label", "title")}, **it, "찾은조문": found})
    path = OUT_DIR / "concept_pilot.jsonl"
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    has = sum(1 for _, items in out if items)
    bad = sum(1 for _, items in out if items is None)
    print(f"금액 ${spent:.3f}, 용어가 나온 조문 {has}/{len(out)}, 응답 깨짐 {bad}, 용어 {len(rows)}, "
          f"법률 못 찾음 {sum(r['찾은조문'] is None for r in rows)}, 조문 못 찾음 {sum(r['찾은조문'] == [] for r in rows)}", flush=True)
    print("저장:", path, flush=True)


def base_name(name: str) -> str:
    return SUB.sub("", re.sub(r"\s+", "", name.strip("「」 ")))


def new_items(rows: list[dict], conn) -> list[dict]:
    """자기 법령 용어, 본문에 「법률」로 이미 적힌 것, 원 조문과 그 법률 사이에 이미 관계가 있는 것을 뺀다."""
    rest = [r for r in rows if base_name(r["정하는법률"]) != base_name(r["src"]["law"])]
    ids = list({r["src"]["id"] for r in rest})
    content = dict(conn.execute("select id, content from articles where id = any(%s)", (ids,)).fetchall())
    rel: dict[int, set] = {}
    for sid, name in conn.execute(
            "select x.a, ol.name from ("
            " select r.src_article_id a, coalesce(oa.law_id, r.dst_law_id) l from relations r left join articles oa on oa.id = r.dst_article_id"
            " where r.src_article_id = any(%s)"
            " union all select r.dst_article_id, oa.law_id from relations r join articles oa on oa.id = r.src_article_id"
            " where r.dst_article_id = any(%s)) x join laws ol on ol.id = x.l", (ids, ids)):
        rel.setdefault(sid, set()).add(base_name(name))
    out = []
    for r in rest:
        if "「" + r["정하는법률"].strip("「」 ") in content[r["src"]["id"]] or base_name(r["정하는법률"]) in rel.get(r["src"]["id"], set()):
            continue
        out.append({**r, "src_text": content[r["src"]["id"]]})
    return out


VERIFY_VERSION = "concept-verify-v1"
VERIFY_SYSTEM = """당신은 법제처 법령 심사관입니다. [쓰는 조문]이 법령 이름을 적지 않고 다른 법률의 용어를 쓰고 있습니다. [후보 조문] 목록은 그 용어를 정한다고 추정한 법률 체계(법률·시행령·시행규칙)의 조문 제목과 앞부분입니다.

1. 그 용어의 뜻·요건·절차를 직접 정하는 조문을 후보에서 하나 고른다. 정의 조항, 그 제도를 처음 두는 조문(예: '○○의 의의', '○○의 설정')을 우선한다. 맞는 조문이 없으면 0.
2. 필요도: 정하는 조문이 바뀌면 쓰는 조문도 고쳐야 하는 정도.
- 상: 쓰는 조문이 그 용어의 요건·절차·효과를 그대로 전제한다(예: 공소제기·불기소처분 날을 기준으로 통지 시점을 정함).
- 중: 그 용어를 대상·요건의 일부로 쓰지만, 정하는 조문이 바뀌어도 쓰는 조문의 뜻은 대체로 유지된다.
- 하: 일반적인 낱말로 지나가듯 쓴다.
- 관계없음: 그 용어가 이 법률이 정하는 개념이 아니거나, 쓰는 조문에서 다른 뜻으로 쓰인다.
근거는 40자 안으로 쓰고, 조문에 없는 내용을 지어내지 않는다."""
VERIFY_SCHEMA = {"type": "object", "properties": {"후보": {"type": "integer"}, "필요도": {"type": "string", "enum": ["상", "중", "하", "관계없음"]},
                                                  "근거": {"type": "string"}},
                 "required": ["후보", "필요도", "근거"], "additionalProperties": False}


def parts(term: str) -> list[str]:
    """네 글자 한자어 합성어를 두 낱말로. '공소제기' → ['공소', '제기']. 본문에 낱말이 떨어져 나오는 조문(공소는 검사가 제기하여)을 잡는다."""
    t = re.sub(r"\s+", "", term)
    return [t[:2], t[2:]] if len(t) == 4 else []


def candidates(res: "Resolver", term: str, law: str, top: int = 25, outside: int = 5) -> list:
    """정하는 조문 후보.
    v1(15개, 용어·줄기가 그대로 나오는 조문만)은 제목에 용어가 없는 정답(국가소추주의 제246조 등)을 놓쳤다.
    v2: 구성 낱말이 함께 나오는 조문에 점수를 더하고 25개로 늘리며, 다른 법령에서 제목이 용어로 시작하는 조문을 몇 개 더한다."""
    arts = res.system(law)
    st, ps = stems(term), parts(term)

    def score(a):
        s = score_article(st, a[4], a[5])
        body = re.sub(r"\s+", "", a[5] or "")
        if ps and all(p in body for p in ps):
            s += 30 + (20 if re.search(re.escape(ps[0]) + r"[은는이가을를의에]", body) else 0)
        return s

    # v3: '목적' 조문은 용어를 정하지 않는데, v2에서 맞는 후보가 없을 때 모델이 목적 조문을 고르는 일이 있어 뺀다
    arts_ok = [a for a in arts if (a[4] or "") != "목적"]
    scored = sorted(((score(a), i, a) for i, a in enumerate(arts_ok)), key=lambda x: (-x[0], x[1]))
    picked = [a for s, _, a in scored if s > 0][:top]
    for a in arts_ok:
        if len(picked) >= top:
            break
        if a not in picked and (a[4] or "") == "정의":
            picked.append(a)
    if arts and outside:  # 법률은 찾았지만 정하는 조문이 다른 법령(하위 규정 등)에 있을 수 있다
        own = {a[0] for a in arts}
        picked += [a for a in res.title_starts(st[0]) if a[0] not in own][:outside]
    return picked


def verify_text(it: dict, cands: list) -> str:
    lines = [f"[쓰는 조문] 「{it['src']['law']}」 {it['src']['label']} {it['src']['title'] or ''}\n{it['src_text'][:900]}",
             f"[용어] {it['용어']} (정하는 법률로 추정: {it['정하는법률']})", "[후보 조문]"]
    for i, a in enumerate(cands, 1):
        body = re.sub(r"\s+", " ", a[5] or "")[:110]
        lines.append(f"{i}. 「{a[1]}」 {jo_label(a[2], a[3])} {a[4] or ''} — {body}")
    return "\n".join(lines)


def verify(limit: float, tag: str = "v2"):
    import psycopg
    c = jb.client()
    rows = [json.loads(l) for l in open(OUT_DIR / "concept_pilot.jsonl", encoding="utf-8")]
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        items = new_items(rows, conn)
        res = Resolver(conn)
        work = [(it, candidates(res, it["용어"], it["정하는법률"])) for it in items]
    work = [(it, cs) for it, cs in work if cs]
    print(f"확인할 항목 {len(work)} (새 관계 {len(items)}, 법률을 못 찾은 것 제외)", flush=True)

    def one(w):
        it, cs = w
        r = c.messages.create(model=jb.MODEL, max_tokens=300, system=VERIFY_SYSTEM, thinking={"type": "disabled"},
                              output_config={"effort": "low", "format": {"type": "json_schema", "schema": VERIFY_SCHEMA}},
                              messages=[{"role": "user", "content": verify_text(it, cs)}])
        text = next((x.text for x in r.content if x.type == "text"), "")
        try:
            got = json.loads(text)
        except json.JSONDecodeError:
            got = None
        return it, cs, got, (r.usage.input_tokens * jb.PRICE[0] + r.usage.output_tokens * jb.PRICE[1]) / 1e6

    spent, out = 0.0, []
    with ThreadPoolExecutor(8) as ex:
        for it, cs, got, cost in ex.map(one, work):
            spent += cost
            pick = cs[got["후보"] - 1] if got and 1 <= got["후보"] <= len(cs) else None
            out.append({"src": it["src"], "용어": it["용어"], "정하는법률": it["정하는법률"], "확신": it["확신"],
                        "판정": got, "고른조문": {"id": pick[0], "law": pick[1], "jo": jo_label(pick[2], pick[3]), "title": pick[4]} if pick else None})
            if spent > limit:
                print(f"상한 ${limit} 넘음, 멈춤", flush=True)
                break
    path = OUT_DIR / f"concept_pilot_verified_{tag}.jsonl"
    with open(path, "w", encoding="utf-8") as f:
        for r in out:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    from collections import Counter
    print(f"금액 ${spent:.3f}, 필요도 {Counter((r['판정'] or {}).get('필요도', '깨짐') for r in out).most_common()}, "
          f"조문 고름 {sum(1 for r in out if r['고른조문'])}/{len(out)}", flush=True)
    print("저장:", path, flush=True)


# ── 전체 실행(법률 단위, 2026-11-17 사용자 결정) ──────────────────────────────────────────────
# 1단계(용어·정하는 법률)만 배치로 묻고, 조문은 무료 점수로 상위 후보를 붙여 '추정'으로 둔다.
# 시범에서 조문 하나 고르기는 5할 안팎으로 불안정해 3단계(AI 조문 고르기)는 뺐다.
TERMS = OUT_DIR / "concept_terms.jsonl"        # 조문 id → 1단계 결과. 같은 id는 다시 묻지 않는다
STATE = OUT_DIR / "batches_concept.json"


def set_source(src: str):
    """행정규칙은 결과·배치 상태 파일을 따로 둔다. 정하는 조문 찾기(Resolver)는 그대로 법령만 본다."""
    global SOURCE, TERMS, STATE
    SOURCE = src
    if src != "law":
        TERMS = OUT_DIR / f"concept_terms_{src}.jsonl"
        STATE = OUT_DIR / f"batches_concept_{src}.json"
TAG = "[개념차용·조문 추정] "


def full_params(text: str) -> dict:
    p = params(text)
    p["max_tokens"] = 1000  # 시범에서 600으로 13/300이 잘렸다
    return p


def all_articles(conn) -> list[dict]:
    rows = conn.execute(
        "select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content from articles a join laws l on l.id = a.law_id "
        "where l.source = %s and l.status = '현행' and not a.is_addendum and not a.is_deleted "
        "and a.article_key not like 'tbl:%%' and length(a.content) > 80 order by a.id", (SOURCE,)).fetchall()
    return [{"id": r[0], "law": r[1], "label": jo_label(r[2], r[3]), "title": r[4], "content": r[5]} for r in rows]


def done_ids() -> set:
    return {json.loads(l)["id"] for l in open(TERMS, encoding="utf-8")} if TERMS.exists() else set()


def submit(limit: float):
    import psycopg
    from anthropic.types.message_create_params import MessageCreateParamsNonStreaming
    from anthropic.types.messages.batch_create_params import Request
    # 제출 상태를 배치마다 저장한다. 중간에 끊기면(2026-11-17 첫 실행이 두 번째 배치에서 시간 초과) 다음 실행이 이어서 보낸다
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {"batches": [], "next": 0, "version": VERSION}
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        arts = all_articles(conn)
    seen = done_ids()
    todo = [a for a in arts if a["id"] not in seen]
    if state.get("total") and state["total"] != len(todo):
        print(f"대상 수가 처음 제출 때({state['total']:,})와 달라 이어서 보낼 수 없다: {len(todo):,}", flush=True)
        return
    c = jb.client().with_options(timeout=900, max_retries=4)
    sample = todo[:: max(1, len(todo) // 40)][:40]
    tin = sum(c.messages.count_tokens(model=jb.MODEL, system=system_prompt(), messages=[
        {"role": "user", "content": article_text(a)}]).input_tokens for a in sample) / max(1, len(sample))
    est = len(todo) * (tin * jb.PRICE[0] + 110 * jb.PRICE[1]) / 1e6 * 0.5
    print(f"대상 조문 {len(todo):,}, 요청당 입력 약 {tin:,.0f}토큰 → 배치 금액 약 ${est:.2f}, 이미 제출 {state['next']:,}", flush=True)
    if est > limit:
        print(f"상한 ${limit}를 넘어 제출하지 않는다", flush=True)
        return
    state["total"] = len(todo)
    for b in range(state["next"], len(todo), jb.BATCH_SIZE):
        part = todo[b:b + jb.BATCH_SIZE]
        batch = c.messages.batches.create(requests=[
            Request(custom_id=f"a{a['id']}", params=MessageCreateParamsNonStreaming(**full_params(article_text(a)))) for a in part])
        state["batches"].append(batch.id)
        state["next"] = b + len(part)
        STATE.write_text(json.dumps(state), encoding="utf-8")
        print(f"배치 제출 {batch.id}: {len(part):,} (누적 {state['next']:,})", flush=True)


def collect():
    """배치를 기다렸다가 결과를 저장한다. 깨진 응답은 바로 호출로 한 번 더 묻는다."""
    import psycopg
    c = jb.client()
    ids = json.loads(STATE.read_text(encoding="utf-8"))["batches"]
    for bid in ids:
        while (st := c.messages.batches.retrieve(bid)).processing_status != "ended":
            print(f"{bid}: 처리 중 {st.request_counts.processing:,}", flush=True)
            time.sleep(180)
    seen, tok, retry, rows = done_ids(), [0, 0], [], []
    for bid in ids:
        for res in c.messages.batches.results(bid):
            aid = int(res.custom_id[1:])
            if aid in seen:
                continue
            items = None
            if res.result.type == "succeeded":
                m = res.result.message
                tok[0] += m.usage.input_tokens
                tok[1] += m.usage.output_tokens
                try:
                    items = json.loads(next((x.text for x in m.content if x.type == "text"), ""))["항목"]
                except (json.JSONDecodeError, KeyError, TypeError):
                    items = None
            if items is None:
                retry.append(aid)
            else:
                rows.append({"id": aid, "version": VERSION, "항목": items})
    extra = 0.0
    if retry:
        with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
            arts = {a["id"]: a for a in all_articles(conn) if a["id"] in set(retry)}

        def one(aid):
            r = c.messages.create(**full_params(article_text(arts[aid])))
            try:
                items = json.loads(next((x.text for x in r.content if x.type == "text"), ""))["항목"]
            except (json.JSONDecodeError, KeyError, TypeError):
                items = []
            return aid, items, (r.usage.input_tokens * jb.PRICE[0] + r.usage.output_tokens * jb.PRICE[1]) / 1e6

        with ThreadPoolExecutor(8) as ex:
            for aid, items, cost in ex.map(one, [a for a in retry if a in arts]):
                extra += cost
                rows.append({"id": aid, "version": VERSION, "항목": items})
    with open(TERMS, "a", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    bc = (tok[0] * jb.PRICE[0] + tok[1] * jb.PRICE[1]) / 1e6 * 0.5
    print(f"저장 {len(rows):,}, 다시 묻기 {len(retry):,}, 금액 배치 ${bc:.2f} + 다시 묻기 ${extra:.2f}", flush=True)


def relation_rows(conn, generic_min: int = 300):
    """1단계 결과 → 관계 행. 자기 법령 용어·본문에 「법률」이 이미 있는 것·이미 그 법률과 관계가 있는 것은 뺀다.
    정하는 조문은 그 법률 체계에서 점수 1위(없으면 다른 법령에서 제목이 용어로 시작하는 조문)를 '추정'으로 둔다.
    같은 (용어, 법률)이 아주 많은 조문에 나오면(일반 용어) 필요도를 '하'로 둔다."""
    from collections import Counter
    terms = [json.loads(l) for l in open(TERMS, encoding="utf-8")]
    arts = {a["id"]: a for a in all_articles(conn)}
    items = [{"src": {k: arts[t["id"]][k] for k in ("id", "law", "label", "title")}, **it}
             for t in terms if t["id"] in arts for it in t["항목"]]
    items = new_items(items, conn)
    freq = Counter((re.sub(r"\s+", "", it["용어"]), base_name(it["정하는법률"])) for it in items)
    return rows_from_items(conn, items, lambda it: freq[(re.sub(r"\s+", "", it["용어"]), base_name(it["정하는법률"]))] >= generic_min)


def rows_from_items(conn, items: list[dict], is_generic) -> list[tuple]:
    """new_items를 거친 용어 항목 → 관계 행. is_generic(항목)이 참이면 일반 용어로 보고 필요도를 '하'로 둔다."""
    res = Resolver(conn)
    law_id = {re.sub(r"\s+", "", n): i for i, n in conn.execute(
        "select id, name from laws where status = '현행' and source = 'law'").fetchall()}
    out, seen, memo = [], set(), {}
    for it in items:
        base = base_name(it["정하는법률"])
        if base not in law_id:
            continue  # 정하는 법률을 못 찾음(지어낸 이름 등)
        st = stems(it["용어"])
        # 후보는 (용어, 정하는 법률)로만 정해진다. 같은 쌍이 여러 조문에 나오므로 한 번만 계산한다
        mk = (it["용어"], it["정하는법률"])
        if mk not in memo:
            cands = candidates(res, it["용어"], it["정하는법률"], top=3, outside=0)
            cands = [a for a in cands if score_article(st, a[4], a[5]) > 0 or (parts(it["용어"]) and all(
                p in re.sub(r"\s+", "", a[5] or "") for p in parts(it["용어"])))]
            if not cands:
                cands = res.title_starts(st[0])[:1]
            memo[mk] = cands
        cands = memo[mk]
        dst = cands[0] if cands else None
        key = (it["src"]["id"], dst[0] if dst else None, base)
        if key in seen:
            continue
        seen.add(key)
        dst_law = law_id.get(re.sub(r"\s+", "", dst[1])) if dst else law_id[base]
        others = ", ".join(f"{a[1]} {jo_label(a[2], a[3])}({a[4] or ''})" for a in cands[1:3])
        nec = "하" if it["확신"] == "하" or is_generic(it) else None
        out.append((it["src"]["id"], dst[0] if dst else None, dst_law, jb.no_nul(it["용어"]), nec,
                    jb.no_nul(TAG + it["근거"] + (f" / 다른 후보: {others}" if others else ""))))
    return out


def load():
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        rows = relation_rows(conn)
        with conn.cursor() as cur:
            # 이번 출처(법령/행정규칙) 조문에서 나온 개념차용만 지우고 다시 넣는다
            cur.execute("delete from relations r using articles a, laws l where r.type = '개념차용' "
                        "and a.id = r.src_article_id and l.id = a.law_id and l.source = %s", (SOURCE,))
            with cur.copy("copy relations (src_article_id, dst_article_id, dst_law_id, dst_text, type, scope, granularity, "
                          "method, necessity, rationale, dst_note) from stdin") as cp:
                for s, d, dl, term, nec, why in rows:
                    cp.write_row((s, d, dl, term, "개념차용", "외부", "조문" if d else "법령", "LLM", nec, why, "조문 추정" if d else None))
        conn.commit()
    from collections import Counter
    print(f"개념차용 적재 {len(rows):,}행, 필요도 {Counter(r[4] for r in rows).most_common()}, "
          f"조문까지 {sum(1 for r in rows if r[1]):,}", flush=True)


def main():
    ap = argparse.ArgumentParser(description="개념 차용 관계 찾기")
    ap.add_argument("--pilot", type=int, default=0, help="이만큼 조문으로 1·2단계 시범")
    ap.add_argument("--verify", action="store_true", help="시범에서 나온 새 관계에 3단계(정하는 조문 고르기·필요도) 시범")
    ap.add_argument("--tag", default="v2", help="3단계 결과 파일 꼬리표")
    ap.add_argument("--submit", action="store_true", help="전체 조문 1단계 배치 제출")
    ap.add_argument("--collect", action="store_true", help="배치 결과 저장")
    ap.add_argument("--load", action="store_true", help="relations에 개념차용 관계 적재")
    ap.add_argument("--source", choices=["law", "admrul"], default="law", help="쓰는 조문 출처(admrul은 행정규칙)")
    ap.add_argument("--seed", type=float, default=0.1117)
    ap.add_argument("--limit", type=float, default=0.3)
    args = ap.parse_args()
    set_source(args.source)
    t = time.time()
    if args.pilot:
        pilot(args.pilot, args.seed, args.limit)
    if args.verify:
        verify(args.limit, args.tag)
    if args.submit:
        submit(args.limit)
    if args.collect:
        collect()
    if args.load:
        load()
    print(f"{time.time() - t:.0f}s", flush=True)


if __name__ == "__main__":
    main()
