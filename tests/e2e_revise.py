# 정비 화면(/revise)의 숫자·목록·엑셀을 실제 DB와 맞대는 시험(서버가 떠 있어야 한다). 정답은 웹 코드를 거치지 않고 표를 직접 세어 얻는다
# 실행: E2E_BASE=http://localhost:3458 python tests/e2e_revise.py
import io
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor

from e2e_search import BASE, PARENTS, get, now_of, split_local
import lawapi


def squash(s):
    return re.sub(r"[\s·ㆍ・]", "", s)


def load():
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as c:
        c.read_only = True
        refs = c.execute("select source, source_id, name, authority, article_key, old_name, amended_after from old_name_refs").fetchall()
        orgs = c.execute("select distinct source, authority from laws where status = '현행' and coalesce(authority, '') <> ''").fetchall()
        # 목록에 남은 문서가 지금도 현행이고, 본문에 그 이름이 실제로 있는지
        stale = c.execute("select count(*) from old_name_refs o where not exists (select 1 from laws l where l.source = o.source "
                          "and l.source_id = o.source_id and l.status = '현행')").fetchone()[0]
    return refs, orgs, stale


def scopes_of(source, a):
    """[(구분, 상위, 하위)]. 옛 기관 이름은 지금 기관으로 보고, 업무가 나뉘었으면 여럿이다"""
    if source == "ordin":
        return [("l", *split_local(n)) for n in now_of(a)]
    return [("c", PARENTS.get(n, n), n if n in PARENTS else "") for n in now_of(a)]


def page(**p):
    code, body = get(f"{BASE}/revise?{urllib.parse.urlencode({k: v for k, v in p.items() if v})}")[:2]
    return code, body


def numbers(body):
    dds = re.findall(r"<dd>(.*?)</dd>", body)
    return tuple(int(re.sub(r"\D", "", re.sub(r"<!--.*?-->|<[^>]+>", "", d)) or 0) for d in dds)


def want(rows):
    docs = {r[:2] for r in rows}
    return len(docs), len(rows), len({r[:2] for r in rows if r[6]})


def main():
    t0, bad = time.time(), []
    refs, orgs, stale = load()
    tree = {}
    for s, a in orgs:
        for g, top, sub in scopes_of(s, a):
            tree.setdefault((g, top), set()).add(sub)
    by = {}
    for r in refs:
        for g, top, sub in scopes_of(r[0], r[3] or ""):
            by.setdefault((g, top), []).append((sub, r))
    lost = [r for r in refs if not r[3]]
    print(f"목록 {len(refs):,}곳, 기관 {len(tree)}곳(상위), 소관이 빈 줄 {len(lost)}, 현행이 아닌 문서 {stale}")
    if stale:
        bad.append(f"현행이 아닌 문서 {stale}")
    cases = [(g, top, "", [r for _, r in by.get((g, top), [])]) for g, top in tree]
    rng = random.Random(20261229)
    subs = [(g, top, s, [r for x, r in by.get((g, top), []) if x == s]) for (g, top), ss in tree.items() for s in ss if s]
    cases += rng.sample(subs, min(60, len(subs)))

    def check(c):
        g, a1, a2, rows = c
        code, body = page(g=g, a1=a1, a2=a2)
        n = numbers(body)
        shown = len(re.findall(r'class="revise-doc"', body))
        if code != 200 or n != want(rows) or shown != min(40, want(rows)[0]):
            return f"{g} {a1} {a2}: 화면 {n} 문서 {shown}, 정답 {want(rows)}"
    with ThreadPoolExecutor(6) as ex:
        bad += [x for x in ex.map(check, cases) if x]
    code, body = page()
    if numbers(body) != want(refs):
        bad.append(f"전국 {numbers(body)} != {want(refs)}")
    print(f"기관 {len(cases)}곳 + 전국 합계 {time.time() - t0:.0f}초")

    # 거르기와 엑셀: 화면의 '곳' 수, 정답, 엑셀 줄 수가 모두 같아야 한다
    for g, a1, a2, rows in rng.sample([c for c in cases if len(c[3]) > 20], 8):
        old, src, only = rng.choice(rows)[5], rng.choice(["", rows[0][0]]), rng.random() < .5
        for f in ({}, {"old": old}, {"src": src, "only": "1" if only else ""}):
            exp = [r for r in rows if (not f.get("old") or squash(r[5]) == squash(old)) and (not f.get("src") or r[0] == src) and (not f.get("only") or r[6])]
            q = {k: v for k, v in dict(g=g, a1=a1, a2=a2, **f).items() if v}
            m = re.search(r"엑셀 내려받기 \((.*?)곳\)", re.sub(r"<!--.*?-->", "", page(**q)[1]))
            got = int(m[1].replace(",", "")) if m else None
            try:
                x = urllib.request.urlopen(f"{BASE}/api/revise?{urllib.parse.urlencode(q)}", timeout=60).read()
                n = zipfile.ZipFile(io.BytesIO(x)).read("xl/worksheets/sheet1.xml").count(b"<row ") - 3  # 제목·안내·머리줄
            except urllib.error.HTTPError as e:
                n = 0 if e.code == 404 else f"오류 {e.code}"
            if not (got == len(exp) == n):
                bad.append(f"{a1} {f}: 화면 {got} 정답 {len(exp)} 엑셀 {n}")
    for q in ({"g": "c", "a1": "없는기관"}, {"g": "x", "a1": "행정안전부"}, {"g": "c", "a1": "행정안전부", "old": "없는 이름", "src": "xx", "n": "-5"}):
        if page(**q)[0] != 200:
            bad.append(f"이상한 주소 {q}")
    print(f"전체 {time.time() - t0:.0f}초, 어긋남 {len(bad)}건")
    for b in bad[:30]:
        print(" -", b)
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
