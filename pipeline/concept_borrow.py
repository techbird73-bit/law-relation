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


def params(text: str) -> dict:
    return {"model": jb.MODEL, "max_tokens": 600, "system": SYSTEM, "thinking": {"type": "disabled"},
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
            self.titles = self.conn.execute(
                "select a.id, l.name, a.jo_no, a.jo_branch, a.title, left(a.content, 200) from articles a join laws l on l.id = a.law_id "
                "where l.source = 'law' and l.status = '현행' and not a.is_addendum and not a.is_deleted "
                "and a.article_key not like 'tbl:%%' and a.title is not null").fetchall()
        t = re.sub(r"\s+", "", term)
        return [a for a in self.titles if re.sub(r"\s+", "", a[4]).startswith(t)]

    def system(self, law_name: str):
        base = SUB.sub("", re.sub(r"\s+", "", law_name.strip("「」 ")))
        if base in self.cache:
            return self.cache[base]
        ids = [lid for n in (base, base + "시행령", base + "시행규칙") for lid, _ in self.by_name.get(n, [])]
        arts = []
        if ids:
            arts = self.conn.execute(
                "select a.id, l.name, a.jo_no, a.jo_branch, a.title, a.content from articles a join laws l on l.id = a.law_id "
                "where a.law_id = any(%s) and not a.is_addendum and not a.is_deleted and a.article_key not like 'tbl:%%'",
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
    if arts:  # 법률은 찾았지만 정하는 조문이 다른 법령(하위 규정 등)에 있을 수 있다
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


def main():
    ap = argparse.ArgumentParser(description="개념 차용 관계 찾기(시범)")
    ap.add_argument("--pilot", type=int, default=0, help="이만큼 조문으로 1·2단계 시범")
    ap.add_argument("--verify", action="store_true", help="시범에서 나온 새 관계에 3단계(정하는 조문 고르기·필요도) 시범")
    ap.add_argument("--tag", default="v2", help="3단계 결과 파일 꼬리표")
    ap.add_argument("--seed", type=float, default=0.1117)
    ap.add_argument("--limit", type=float, default=0.3)
    args = ap.parse_args()
    t = time.time()
    if args.pilot:
        pilot(args.pilot, args.seed, args.limit)
    if args.verify:
        verify(args.limit, args.tag)
    print(f"{time.time() - t:.0f}s", flush=True)


if __name__ == "__main__":
    main()
