# 실제 DB 데이터로 검색(기관 선택·검색어)부터 관계도까지 끝까지 확인하는 시험(개발 서버 http://localhost:3457 이 떠 있어야 한다)
# 정답은 웹 코드를 거치지 않고 현행 문서 전체를 파이썬으로 읽어 직접 센다. 실행: python tests/e2e_search.py [--seed N] [--graphs N]
import argparse
import html
import json
import os
import random
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import lawapi  # noqa: E402

BASE = os.environ.get("E2E_BASE", "http://localhost:3457")
PAGE = 60
PARENTS = json.loads((ROOT / "web" / "lib" / "orgParents.json").read_text(encoding="utf-8"))
SUCCESSORS = json.loads((ROOT / "web" / "lib" / "orgSuccessors.json").read_text(encoding="utf-8"))  # 옛 기관 → 지금 기관
SRC = ("law", "admrul", "ordin")


# ── 정답 계산(웹 코드와 따로) ─────────────────────────────────────────────
def base_name(n):
    return re.sub(r"\s*시행(령|규칙)$", "", n)


def split_local(a):
    if " " in a:
        w, s = a.split(" ", 1)
        return w, s
    if a.endswith("교육청"):
        return a[:-3], "교육청"
    return a, "본청"


def now_of(a):
    """문서에 적힌 소관 이름의 지금 기관(업무가 나뉘었으면 여럿)"""
    return SUCCESSORS.get(a, [a])


DOT = r"[·ㆍ‧․･・•˙]"


def words_of(q):
    """검색어의 단어별 정규식(대소문자·가운뎃점 종류 무시). 점만 있는 단어는 뺀다"""
    ws = dict.fromkeys(w for w in q.lower().split() if re.sub(DOT, "", w))
    return [re.compile("".join("." if re.match(DOT, ch) else re.escape(ch) for ch in w), re.S) for w in ws][:8]


def hits_of(ws, name, short=""):
    ns = [x.replace(" ", "").lower() for x in (name, short or "")]
    return sum(any(w.search(x) for x in ns) for w in ws)


class Truth:
    def __init__(self, rows):
        self.rows = rows  # (source, name, short, authority, kind, sid)
        self.central_auth = {r[3] for r in rows if r[0] != "ordin" and r[3]}
        self.local_auth = {r[3] for r in rows if r[0] == "ordin" and r[3]}

    def scope(self, g, a1, a2):
        if not a1 or g not in ("c", "l"):
            return None
        if g == "c":
            return {a for a in self.central_auth for n in now_of(a) if (n == a2 if a2 else PARENTS.get(n, n) == a1)}
        return {a for a in self.local_auth for n in now_of(a) if split_local(n)[0] == a1 and (not a2 or split_local(n)[1] == a2)}

    def names(self, q, g="", a1="", a2="", kind=""):
        """탭별 (단어가 모두 든 이름, 일부만 든 이름). 법령은 체계 이름이고 앞에 나온 체계는 뒤에서 뺀다"""
        sc = self.scope(g, a1, a2)
        ws = words_of(q)
        full, part = {s: [] for s in SRC}, {s: [] for s in SRC}
        if not ws and sc is None:
            return full, part
        for src, name, short, auth, k, sid in self.rows:
            if sc is not None and auth not in sc or src != "law" and kind and k != kind:
                continue
            h = hits_of(ws, name, short if src == "law" else "")
            if h == len(ws) or h:
                (full if h == len(ws) else part)[src].append(base_name(name) if src == "law" else name)
        full["law"] = set(full["law"])
        part["law"] = set(part["law"]) - full["law"]
        return full, part

    def count(self, q, g="", a1="", a2="", kind=""):
        return {s: len(v) for s, v in self.names(q, g, a1, a2, kind)[0].items()}


# ── 화면 읽기 ───────────────────────────────────────────────────────────
def get(url, timeout=120):
    t = time.time()
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace"), time.time() - t
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace"), time.time() - t


def text(s):
    return html.unescape(re.sub(r"<!-- -->|<[^>]+>", "", s)).strip()


def parse(page):
    tabs = {}
    for label, n in re.findall(r'<a [^>]*><b>(법령|행정규칙|자치법규)</b> <span class="n">([\d,]+)</span>', page):
        tabs[{"법령": "law", "행정규칙": "admrul", "자치법규": "ordin"}[label]] = int(n.replace(",", ""))
    cur = re.search(r'<a [^>]*aria-current="page"[^>]*><b>(법령|행정규칙|자치법규)</b>', page)
    hits, some = [], []
    cut = page.find('<h3 class="part-title">')  # 이 제목 뒤는 단어가 일부만 든 목록
    for ul in re.finditer(r'<ul class="hits">(.*?)</ul>', page, re.S):
        for li in re.findall(r"<li>(.*?)</li>", ul.group(1), re.S):
            a = re.search(r'<a href="([^"]+)"[^>]*>(.*?)</a>', li, re.S)
            subs = [text(x) for x in re.findall(r'<span class="sub">(.*?)</span>', li, re.S)]
            (some if 0 <= cut < ul.start() else hits).append((html.unescape(a.group(1)), text(a.group(2)), subs[0] if subs else ""))
    h2 = re.search(r'<h2 class="sec-title">(.*?)</h2>', page, re.S)
    return {"tabs": tabs, "cur": cur.group(1) if cur else None, "hits": hits, "some": some, "title": text(h2.group(1)) if h2 else "",
            "more": '<p class="more">' in page, "hint": [text(x) for x in re.findall(r'<p class="hint">(.*?)</p>', page, re.S)]}


def url_of(**p):
    return BASE + "/?" + urllib.parse.urlencode({k: v for k, v in p.items() if v})


# ── 시험 묶음 만들기 ──────────────────────────────────────────────────────
def make_cases(truth, rng):
    cases = []
    central = {n for a in truth.central_auth for n in now_of(a)}
    tops = sorted({PARENTS.get(a, a) for a in central})
    subs = sorted(a for a in central if a in PARENTS)
    locals_ = sorted({n for a in truth.local_auth for n in now_of(a)})
    wides = sorted({split_local(a)[0] for a in locals_})
    names = [r for r in truth.rows]
    for a1 in rng.sample(tops, 18):
        cases.append(dict(why="중앙 부처만", g="c", a1=a1))
    for a2 in rng.sample(subs, 12):
        cases.append(dict(why="중앙 소속기관", g="c", a1=PARENTS[a2], a2=a2))
    for w in wides:
        cases.append(dict(why="광역만(관할 전체)", g="l", a1=w))
    for a in rng.sample([a for a in locals_ if " " in a], 15):
        w, s = split_local(a)
        cases.append(dict(why="기초", g="l", a1=w, a2=s))
    for a in rng.sample([a for a in locals_ if a.endswith("교육청")], 6):
        w, s = split_local(a)
        cases.append(dict(why="교육청", g="l", a1=w, a2=s))
    for w in rng.sample(wides, 5):
        cases.append(dict(why="본청", g="l", a1=w, a2="본청"))
    # 실제 문서 이름에서 뽑은 검색어(기관 없이 / 기관과 함께)
    for i in range(30):
        src, name, short, auth, kind, sid = rng.choice(names)
        words = [w for w in re.split(r"[\s·ㆍ,()「」]+", name) if len(w) >= 2]
        if not words:
            continue
        w = rng.choice(words)
        q = w[: rng.randint(2, min(len(w), 6))]
        c = dict(why="실제 이름 검색어", q=q)
        if i % 3 == 1 and src != "ordin":
            n = now_of(auth)[0]
            c.update(why="검색어+그 문서의 부처", g="c", a1=PARENTS.get(n, n))
        elif i % 3 == 2 and src == "ordin":
            ww, ss = split_local(now_of(auth)[0])
            c.update(why="검색어+그 문서의 지자체", g="l", a1=ww, a2=ss if i % 2 else "")
        cases.append(c)
    for q in ["주차장", "개인정보", "보조금", "위원회", "수수료", "도시계획", "감리", "시행령", "민원", "정보통신망법", "조례", "규칙"]:
        cases.append(dict(why="자주 쓰는 검색어", q=q))
    # 정렬·종류·탭·더 보기
    cases += [
        dict(why="정렬 이름순", q="주차장", sort="name"), dict(why="정렬 공포일", q="보조금", sort="prom", t="ordin"),
        dict(why="정렬 시행일 오래된순", g="c", a1="법무부", sort="eff-asc", t="admrul"),
        dict(why="종류 거르기", q="위원회", t="admrul", kind="훈령"), dict(why="종류 거르기(조례)", g="l", a1="경기도", t="ordin", kind="조례"),
        dict(why="탭 지정", g="c", a1="국토교통부", t="admrul"), dict(why="더 보기 120", g="l", a1="부산광역시", n="120"),
        dict(why="더 보기 180", q="조례", t="ordin", n="180"),
    ]
    # 띄어 쓴 단어(모두 든 것 먼저, 일부만 든 것 뒤) · 가운뎃점 · 대소문자
    cases += [dict(why="여러 단어", q=q) for q in [
        "서울 주차장 조례", "개인정보 시행령", "보호법 개인정보", "개인정보 보호법", "주민 등록", "인공지능 기본법",
        "표시·광고", "표시ㆍ광고 공정화", "ai", "AI 조례", "김영란법", "없는말임 주차장", "없는말임 조례규칙심의회"]]
    cases += [
        dict(why="여러 단어·법령 탭 지정", q="서울 주차장 조례", t="law"), dict(why="여러 단어·행정규칙 탭", q="서울 주차장 조례", t="admrul"),
        dict(why="여러 단어·더 보기", q="서울 주차장 조례", t="ordin", n="120"), dict(why="여러 단어·정렬", q="서울 주차장 조례", t="ordin", n="120", sort="prom"),
        dict(why="여러 단어·종류", q="서울 주차장 조례", t="ordin", kind="규칙"), dict(why="여러 단어·기관", q="주차장 조례", g="l", a1="부산광역시"),
    ]
    return cases


def check_case(truth, c):
    p = {k: c.get(k, "") for k in ("q", "g", "a1", "a2", "t", "sort", "kind", "n")}
    url = url_of(**p)
    st, page, sec = get(url)
    errs = []
    if st != 200:
        return url, sec, [f"HTTP {st}"], None
    got = parse(page)
    scope = (p["q"], p["g"], p["a1"], p["a2"])
    full, part = truth.names(*scope)
    exp = {s: len(full[s]) for s in SRC}
    active = bool(p["q"].strip() or truth.scope(p["g"], p["a1"], p["a2"]) is not None)
    if not active:
        if got["tabs"]:
            errs.append("검색 조건이 없는데 결과가 나옴")
        return url, sec, errs, got
    for s in SRC:
        if got["tabs"].get(s) != exp[s]:
            errs.append(f"{s} 탭 {got['tabs'].get(s)} ≠ 정답 {exp[s]}")
    # 보이는 탭과 그 결과
    tab = {"법령": "law", "행정규칙": "admrul", "자치법규": "ordin"}.get(got["cur"])
    want_tab = p["t"] or next((s for s in SRC if exp[s]), None) or next((s for s in SRC if part[s]), "law")
    if tab != want_tab:
        errs.append(f"보이는 탭 {tab} ≠ 기대 {want_tab}")
    total = exp[tab] if tab else 0
    if tab and tab != "law" and p["kind"]:
        full, part = truth.names(*scope, p["kind"])
        total = len(full[tab])
    n = max(PAGE, (int(p["n"] or PAGE) // PAGE) * PAGE)
    if len(got["hits"]) != min(total, n):
        errs.append(f"목록 {len(got['hits'])}건 ≠ 기대 {min(total, n)}")
    # 뒤 목록은 앞 목록이 한 화면을 못 채울 때만 나온다
    left = len(part[tab]) if tab and total <= n else 0
    if len(got["some"]) != min(left, n - min(total, n)):
        errs.append(f"일부 단어 목록 {len(got['some'])}건 ≠ 기대 {min(left, n - min(total, n))}")
    if got["more"] != (total + left > n):
        errs.append(f"더 보기 버튼 {got['more']} ≠ 기대 {total + left > n}")
    sc = truth.scope(p["g"], p["a1"], p["a2"])
    ws = words_of(p["q"])
    rank = [hits_of(ws, name) for _, name, _ in got["some"]]
    if tab != "law" and not p["sort"] and rank != sorted(rank, reverse=True):
        errs.append("일부 단어 목록이 많이 맞은 순이 아님")
    if tab != "law" and any(not 0 < r < len(ws) for r in rank):
        errs.append("일부 단어 목록에 맞지 않는 이름")
    for href, name, sub in got["hits"]:
        auth = sub.split(" · ")[-1].split(" · ")[0] if tab != "law" else sub.split(" · ")[0]
        if sc is not None and tab != "law" and auth not in sc:
            errs.append(f"범위 밖 기관 {auth}: {name}"); break
        if tab != "law" and hits_of(ws, name) != len(ws):
            errs.append(f"검색어가 없는 이름: {name}"); break
        if p["kind"] and tab != "law" and not sub.startswith(p["kind"]):
            errs.append(f"종류가 다름: {name} ({sub})"); break
    if not total and not got["hint"]:
        errs.append("결과 0건인데 안내 문구 없음")
    return url, sec, errs, got


EDGE = [
    ("아무 조건 없음", {}),
    ("공백만", {"q": "   "}),
    ("기관 구분만(부처 없음)", {"g": "c"}),
    ("기관 구분만 + 검색어", {"g": "l", "q": "주차장"}),
    ("LIKE 특수문자 %", {"q": "%"}), ("LIKE 특수문자 _", {"q": "_"}), ("역슬래시", {"q": "\\"}),
    ("작은따옴표", {"q": "'; drop table laws; --"}), ("스크립트", {"q": "<script>alert(1)</script>"}),
    ("아주 긴 검색어", {"q": "가" * 500}),
    ("없는 부처", {"g": "c", "a1": "없는부"}), ("없는 광역", {"g": "l", "a1": "화성특별시"}),
    ("광역에 안 맞는 기초", {"g": "l", "a1": "서울특별시", "a2": "해운대구"}),
    ("중앙 구분에 지자체 이름", {"g": "c", "a1": "서울특별시"}), ("잘못된 구분값", {"g": "x", "a1": "법무부"}),
    ("잘못된 정렬", {"q": "주차장", "sort": "zzz"}), ("잘못된 탭", {"q": "주차장", "t": "zzz"}),
    ("음수 n", {"q": "주차장", "n": "-5"}), ("문자 n", {"q": "주차장", "n": "abc"}),
    ("같은 이름 두 번", {"q": ["주차장", "보조금"]}),
]


def run_edges(truth):
    rows = []
    for why, p in EDGE:
        url = BASE + "/?" + urllib.parse.urlencode(p, doseq=True)
        st, page, sec = get(url)
        got = parse(page) if st == 200 else None
        errs = [] if st == 200 else [f"HTTP {st}"]
        if got and "<script>alert(1)</script>" in page:
            errs.append("스크립트가 그대로 들어감")
        if got and why in ("아무 조건 없음", "공백만", "기관 구분만(부처 없음)") and got["tabs"]:
            errs.append("조건 없이 결과가 나옴")
        if got and why.startswith("없는") and sum(got["tabs"].values()):
            errs.append("없는 기관인데 결과가 있음")
        if got and why == "광역에 안 맞는 기초" and sum(got["tabs"].values()):
            errs.append("안 맞는 기초인데 결과가 있음")
        if got and why == "기관 구분만 + 검색어":
            exp = truth.count("주차장")
            if got["tabs"] != exp:
                errs.append(f"검색어만으로 찾아야 함 {got['tabs']} ≠ {exp}")
        rows.append((why, url, sec, errs))
    return rows


# ── 결과 → 관계도 ─────────────────────────────────────────────────────────
def check_graph(href, name, no_body):
    errs = []
    st, page, sec1 = get(BASE + href)  # 화면의 링크 주소는 이미 인코딩돼 있다
    if st != 200:
        return href, sec1, 0, [f"화면 HTTP {st}"]
    title = re.search(r"<title>(.*?)</title>", page, re.S)
    if not title or name not in html.unescape(title.group(1)):
        errs.append(f"제목에 이름 없음: {title.group(1) if title else None}")
    m = re.match(r"/law/(.+)$", href) or re.match(r"/doc/(admrul|ordin)/(\d+)$", href)
    q = f"name={urllib.parse.quote(urllib.parse.unquote(m.group(1)))}" if href.startswith("/law/") else f"doc={m.group(1)}:{m.group(2)}"
    st, body, sec2 = get(f"{BASE}/api/graph?{q}")
    if st != 200:
        return href, sec1 + sec2, 0, errs + [f"API HTTP {st}: {body[:120]}"]
    try:
        g = json.loads(body)
    except ValueError:
        return href, sec1 + sec2, 0, errs + ["API 응답이 JSON이 아님"]
    for k in ("laws", "articles", "edges"):
        if k not in g:
            errs.append(f"API에 {k} 없음")
    arts = g.get("articles", {})
    key = (m.group(1), m.group(2)) if not href.startswith("/law/") else None
    if not arts and not (key and key in no_body):
        errs.append("조문 0개(DB에는 본문 조문이 있음)")
    if arts and key and key in no_body:
        # 본문이 없어도 다른 문서가 통째로 가리키면 가상 조문 '문서 전체'만 생기고, 관계나 자치법규 묶음이 있어야 한다
        if set(k.rsplit(":", 1)[-1] for k in arts) != {"whole"}:
            errs.append("DB에 본문 조문이 없는데 '문서 전체' 말고 다른 조문이 있음")
        elif not (g.get("edges") or g.get("ordin_bundles")):
            errs.append("'문서 전체'만 있고 이어진 관계가 없음")
    ids = set(arts) | set(g.get("others", {}))
    bad = [e for e in g.get("edges", []) if e.get("from") not in ids and not str(e.get("from", "")).startswith(("l:", "o:"))]
    if bad:
        errs.append(f"출발 조문이 없는 관계 {len(bad)}개")
    return href, sec1 + sec2, len(g.get("edges", [])) + sum(b.get("count", 0) for b in g.get("ordin_bundles", [])), errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", type=int, default=20261121)
    ap.add_argument("--graphs", type=int, default=2, help="경우마다 관계도까지 따라갈 결과 수")
    args = ap.parse_args()
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as c:
        rows = c.execute("select source, name, coalesce(short_name, ''), coalesce(authority, ''), coalesce(kind, ''), source_id "
                         "from laws where status = '현행'").fetchall()
        # 법제처 원본에 본문 조문이 없는 문서(첨부파일만·부칙만). 관계도는 빈 대신 안내가 나와야 한다
        no_body = {(s, sid) for s, sid in c.execute(
            "select source, source_id from laws l where status = '현행' and source <> 'law' and not exists "
            "(select 1 from articles a where a.law_id = l.id and not a.is_addendum and not a.is_deleted)").fetchall()}
    truth = Truth(rows)
    rng = random.Random(args.seed)
    cases = make_cases(truth, rng)
    print(f"현행 문서 {len(rows):,}건, 시험 {len(cases)}개 + 경계 {len(EDGE)}개 (시드 {args.seed})", flush=True)

    fails, follow, times = [], [], []
    for i, c in enumerate(cases, 1):
        url, sec, errs, got = check_case(truth, c)
        times.append(sec)
        label = f"[{i:03}] {c['why']}: " + " ".join(f"{k}={c[k]}" for k in ("q", "g", "a1", "a2", "t", "sort", "kind", "n") if c.get(k))
        tabs = got["tabs"] if got else {}
        print(f"{'통과' if not errs else '실패'} {label} → {tabs} ({sec:.1f}초)" + ("".join(f"\n      - {e}" for e in errs)), flush=True)
        if errs:
            fails.append((label, errs))
        if got and got["hits"]:
            follow += rng.sample(got["hits"], min(args.graphs, len(got["hits"])))

    print("\n── 경계·예외 ──", flush=True)
    for why, url, sec, errs in run_edges(truth):
        print(f"{'통과' if not errs else '실패'} {why} ({sec:.1f}초)" + "".join(f"\n      - {e}" for e in errs), flush=True)
        if errs:
            fails.append((why, errs))

    # 본문 없는 문서도 몇 건 일부러 넣는다
    nb = sorted(no_body)
    follow += [(f"/doc/{s}/{sid}", next(r[1] for r in rows if r[0] == s and r[5] == sid)) for s, sid in rng.sample(nb, min(6, len(nb)))]
    seen, uniq = set(), []
    for h in follow:
        if h[0] not in seen:
            seen.add(h[0]); uniq.append(h)
    print(f"\n── 결과 → 관계도 {len(uniq)}개 ──", flush=True)
    gtimes = []
    with ThreadPoolExecutor(2) as ex:
        for href, sec, n_edges, errs in ex.map(lambda h: check_graph(h[0], h[1], no_body), uniq):
            gtimes.append(sec)
            name = urllib.parse.unquote(href)
            print(f"{'통과' if not errs else '실패'} {name} 관계 {n_edges:,}개 ({sec:.1f}초)" + "".join(f"\n      - {e}" for e in errs), flush=True)
            if errs:
                fails.append((name, errs))

    print(f"\n검색 응답: 평균 {sum(times)/len(times):.2f}초, 가장 느림 {max(times):.1f}초")
    if gtimes:
        print(f"관계도(화면+API): 평균 {sum(gtimes)/len(gtimes):.2f}초, 가장 느림 {max(gtimes):.1f}초")
    print(f"실패 {len(fails)}건")
    for label, errs in fails:
        print(" -", label, "|", "; ".join(errs))
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
