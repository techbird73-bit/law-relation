# 행정규칙 본문 XML을 조문(조문형식) 또는 번호 항목(비조문형식)과 부칙으로 나누는 파서. 결과 모양은 법령 파서와 같다
import re
import xml.etree.ElementTree as ET

from parse_law import DELETED, HEADING, HEADING_LEVELS, _clean, _text, content_hash

# 조문 머리. "제7-1조", "제2-1-3조"처럼 장-(절-)조 번호를 쓰는 규정(실측: 보험업감독규정, 고압가스안전관리기준통합고시)도 받는다.
JO = r"제\s*(\d+(?:\s*-\s*\d+)*)\s*조(?:\s*의\s*(\d+))?"
ARTICLE = re.compile(r"^" + JO + r"(?:\s*\(([^)]*)\))?")
# "제2조의 신고가 있는 경우", "제8조 및 제9조의 규정은"처럼 조문 번호로 시작하는 이어지는 문장(실측)은 조문 머리가 아니다.
NOT_HEAD = re.compile(r"^" + JO + r"\s*(?:의(?!\s*\d)|및|부터|내지|에|와|과|ㆍ|·|,|~)")
HANG = re.compile(r"^[①-⑳㉑-㉟]")          # ①~⑳, ㉑~㉟
HANG_IN_HEAD = re.compile(r"^" + JO + r"(?:\s*\([^)]*\))?\s*[①-⑳]")
# 한 칸 안의 줄에서 장·절 제목을 알아볼 때는 짧고 조사로 이어지지 않는 편·장·절·관만 인정한다("제1항 및 제2항" 오인 방지).
LINE_HEADING = re.compile(r"^제\s*\d+\s*(편|장|절|관)(?:\s*의\s*\d+)?\s+(?!및|에|의)\S")
HO = re.compile(r"^\d+\.(?!\d)")                              # "1." (단, "1.1"은 아님)
MOK = re.compile(r"^[가-하]\.")
PLACEHOLDER = re.compile(r"자세한 내용은 .{0,40}버튼을 이용")
IMG = re.compile(r"<img[^>]*>\s*</img>|<img[^>]*/?>")
# 비조문형식 문서의 가장 바깥 번호. 앞에 있는 것이 더 상위다.
TOP_MARKERS = [
    ("로마", re.compile(r"^(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|(?:I|II|III|IV|V|VI|VII|VIII|IX|X)\.)")),
    ("장", re.compile(r"^제\s*\d+\s*장")),
    ("숫자", re.compile(r"^\d+\.(?!\d)")),
]


def _lines(text: str) -> list[str]:
    return _clean(IMG.sub("", text)).splitlines()


def text_structure(lines: list[str]) -> list[dict]:
    """줄 머리 기호(①, 1., 가.)로 항·호·목을 나눈다. "줄"은 본문에서의 줄 번호, "내용"은 그 줄 전체."""
    hangs: list[dict] = []
    cur_ho = None
    for i, line in enumerate(lines):
        if (i == 0 and HANG_IN_HEAD.match(line)) or (i > 0 and HANG.match(line)):
            label = re.search(r"[①-⑳㉑-㉟]", line).group(0)
            hangs.append({"항": label, "내용": line, "줄": i, "호": []})
            cur_ho = None
        elif i > 0 and HO.match(line):
            if not hangs:
                hangs.append({"항": None, "내용": "", "줄": None, "호": []})
            cur_ho = {"호": HO.match(line).group(0), "내용": line, "줄": i, "목": []}
            hangs[-1]["호"].append(cur_ho)
        elif i > 0 and MOK.match(line) and cur_ho is not None:
            cur_ho["목"].append({"목": MOK.match(line).group(0), "내용": line, "줄": i})
    return hangs


def is_article_head(line: str) -> bool:
    return bool(ARTICLE.match(line)) and not NOT_HEAD.match(line)


def _title_only(article: dict) -> bool:
    """'제1조 (목적)'처럼 머리와 제목만 있고 내용이 없는 조문인지."""
    body = article["본문"].strip()
    return "\n" not in body and ARTICLE.match(body).end() == len(body)


def _article(lines: list[str], location: str) -> dict:
    m = ARTICLE.match(lines[0])
    parts = [int(x) for x in re.split(r"\s*-\s*", m.group(1))]
    branch = int(m.group(2) or 0)
    # 장-조 번호(제7-1조)는 열쇠를 "007-001-00"(마지막은 가지번호) 꼴로 따로 만든다. 일반 조문(000702)과 섞이지 않게 하기 위해서다.
    key = "-".join(f"{p:03d}" for p in parts) + f"-{branch:02d}" if len(parts) > 1 else f"{parts[0]:04d}{branch:02d}"
    text = "\n".join(lines)
    return {
        "article_key": key, "조": parts[-1], "가지": branch,
        "제목": (m.group(3) or "").strip(), "위치": location, "본문": text, "구조": text_structure(lines),
        "삭제": bool(DELETED.match(re.sub(r"-\s*\d+", "", lines[0]))),
        "시행일자": "", "참고": "", "content_hash": content_hash(text),
    }


def _heading(line: str, single: bool):
    """장·절 제목이면 단계 이름을 돌려준다. single은 그 줄만 있는 칸인지."""
    if is_article_head(line):
        return None
    m = HEADING.match(line) if single else LINE_HEADING.match(line)
    return m.group(1) if m and (single or len(line) <= 40) else None


def parse_articles(units: list[str]) -> list[dict]:
    """조문 문장을 줄 단위로 훑어 장·절 제목은 위치로, '제N조' 줄에서 새 조문을 시작하고, 나머지 줄은 지금 조문에 붙인다.
    한 칸에 조문 여러 개가 통째로 오는 문서(비조문형식 표시)도 같은 방식으로 나눈다."""
    articles, headings, preamble = [], {}, []
    cur: list[str] | None = None
    location = ""

    def flush():
        nonlocal cur
        if cur:
            new = _article(cur, location)
            # 제목만 있는 칸 뒤에 같은 번호 조문이 다시 오면(실측) 제목만 있는 쪽을 버린다.
            if articles and articles[-1]["article_key"] == new["article_key"] and _title_only(articles[-1]):
                articles.pop()
            articles.append(new)
        cur = None

    for unit in units:
        lines = _lines(unit)
        for line in lines:
            level = _heading(line, len(lines) == 1)
            if level:
                flush()
                idx = HEADING_LEVELS.index(level)
                headings = {k: v for k, v in headings.items() if HEADING_LEVELS.index(k) < idx}
                headings[level] = re.sub(r"\s+", " ", line)  # "제1장  총  칙" → "제1장 총 칙"
            elif is_article_head(line):
                flush()
                location = " ".join(headings[k] for k in HEADING_LEVELS if k in headings)
                cur = [line]
            elif cur is not None:
                cur.append(line)
            elif articles:
                # 장 제목 뒤, 다음 조문 전에 온 문장은 앞 조문에 붙인다.
                prev = articles[-1]
                prev["본문"] += "\n" + line
                prev["content_hash"] = content_hash(prev["본문"])
            else:
                preamble.append(line)
    flush()
    # 원문 자체에 같은 조문 번호가 거듭 나오면(실측: 제35조 두 개) 두 번째부터 _2, _3을 붙여 DB 열쇠가 겹치지 않게 한다.
    seen: dict[str, int] = {}
    for a in articles:
        seen[a["article_key"]] = seen.get(a["article_key"], 0) + 1
        if seen[a["article_key"]] > 1:
            a["article_key"] += f"_{seen[a['article_key']]}"
    if preamble:
        text = "\n".join(preamble)
        articles.insert(0, {"article_key": "000000", "조": 0, "가지": 0, "제목": "", "위치": "", "본문": text,
                            "구조": [], "삭제": False, "시행일자": "", "참고": "", "content_hash": content_hash(text)})
    return articles


def _item(seq: int, lines: list[str]) -> dict:
    """비조문형식 문서의 번호 항목. 열쇠는 'i'+순번이라 '제N조'와 섞이지 않는다."""
    text = "\n".join(lines)
    return {"article_key": f"i{seq:04d}", "조": seq, "가지": 0, "제목": lines[0][:80], "위치": "", "본문": text,
            "구조": [], "삭제": False, "시행일자": "", "참고": "", "content_hash": content_hash(text)}


def parse_items(text: str) -> list[dict]:
    """비조문형식 본문을 가장 바깥 번호 단위로 자른다. 번호가 없으면 한 덩어리로 둔다."""
    lines = _lines(text)
    if not lines:
        return []
    kind = next((pat for _, pat in TOP_MARKERS if any(pat.match(l) for l in lines)), None)
    if kind is None:
        return [_item(0, lines)]
    items, cur, seq, expected = [], [], 0, 1
    for line in lines:
        if kind.match(line) and _next_number(kind, line, expected):
            if cur:
                items.append(_item(seq, cur))  # 첫 번호 앞의 머리말은 순번 0
            seq += 1
            expected += 1
            cur = [line]
        else:
            cur.append(line)
    if cur:
        items.append(_item(seq, cur))
    return items


def _next_number(kind, line: str, expected: int) -> bool:
    """숫자 번호는 하위 목록에서 1부터 다시 시작하므로, 바로 다음 번호일 때만 새 항목으로 본다."""
    if kind is not TOP_MARKERS[2][1]:
        return True
    return int(re.match(r"\d+", line).group(0)) == expected


def authority(info) -> str:
    """소관부처명. 원본에 기관 대신 날짜가 적힌 문서가 있어(2026-12-29 실측 2건: "2026-03-03", "2026-04-30") 그때는 담당부서의 기관 이름을 쓴다."""
    name = _text(info, "소관부처명")
    if re.fullmatch(r"[\d.\-\s]+", name):
        # "동해어업관리단(운영지원과)" → "동해어업관리단"
        return _text(info, "담당부서기관명").split("(")[0].strip() or _text(info, "상위부처명")
    return name


def parse_admrul(xml_text: str) -> dict:
    root = ET.fromstring(xml_text)
    info = root.find("행정규칙기본정보")
    form = _text(info, "조문형식여부")
    law = {
        "법령ID": _text(info, "행정규칙ID"), "법령명": _text(info, "행정규칙명"), "약칭": "",
        "법종구분": _text(info, "행정규칙종류"), "소관부처": authority(info),
        "소관부처코드": _text(info, "소관부처코드"), "공포일자": _text(info, "발령일자"),
        "시행일자": _text(info, "시행일자"), "제개정구분": _text(info, "제개정구분명"),
        "발령번호": _text(info, "발령번호"), "조문형식": form, "현행여부": _text(info, "현행여부"),
    }
    units = [el.text or "" for el in root.iter("조문내용")]
    # 조문형식 표시와 실제 내용이 다를 수 있어(실측: N인데 '제1조'로 시작) 내용으로 판단한다.
    # 칸의 첫 줄이 조문 머리이거나, 칸 안 어디든 조문 머리 줄이 2개 이상이면 조문형식이다(실측: 첫 줄이 "제1장"인 한 칸 문서).
    heads = [is_article_head(l) for u in units for l in _lines(u)]
    has_articles = any(is_article_head(l) for u in units for l in _lines(u)[:1]) or sum(heads) >= 2
    if has_articles:
        articles = parse_articles(units)
        mode = "조문"
    else:
        articles = parse_items("\n".join(units))
        mode = "항목"
    law["분할방식"] = mode
    # 본문 없이 첨부파일(한글·PDF)로만 올린 문서가 있다(실측 약 3%). 첨부파일 내용 추출은 나중 단계다.
    law["첨부파일수"] = len(root.findall("첨부파일/첨부파일명"))
    # "자세한 내용은 상단 메뉴 … 버튼을 이용하십시오"처럼 안내 문구만 있는 본문도 내용은 첨부파일에 있다(실측).
    if len(articles) == 1 and len(articles[0]["본문"]) < 300 and PLACEHOLDER.search(articles[0]["본문"]):
        articles = []

    return {"law": law, "articles": articles, "addenda": parse_addenda(root)}


def parse_addenda(root) -> list[dict]:
    """부칙은 공포일자·공포번호·내용이 묶음 없이 차례로 온다(행정규칙·자치법규 공통)."""
    addenda = []
    for b in root.iter("부칙"):
        dates = [(e.text or "").strip() for e in b.findall("부칙공포일자")]
        nums = [(e.text or "").strip() for e in b.findall("부칙공포번호")]
        bodies = [_clean(e.text or "") for e in b.findall("부칙내용")]
        for i, body in enumerate(bodies):
            if body:
                addenda.append({"공포일자": dates[i] if i < len(dates) else "",
                                "공포번호": nums[i] if i < len(nums) else "", "내용": body})
    return addenda
