# 자치법규(조례·규칙) 본문 XML을 조문(항·호·목 구조, 장·절 위치)과 부칙으로 나누는 파서. 결과 모양은 법령 파서와 같다
import re
import xml.etree.ElementTree as ET

from parse_admrul import LINE_HEADING, _lines, is_article_head, parse_addenda, text_structure
from parse_law import DELETED, HEADING, HEADING_LEVELS, _text, content_hash

# 머리 줄이 "삭제 <2024. 7. 26.>", "삭 제 <…>", "<삭제, 2022.12.30.>", "제8조2 삭제"뿐인 조문(실측)도 삭제로 본다.
DELETED_BARE = re.compile(r"^(?:제\s*\d+\s*조\S*\s*)?[<〈]?\s*삭\s*제[^가-힣]*$")
TITLE_IN_HEAD = re.compile(r"^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*\(([^)]*)\)")
# 칸 안에서 새 조문을 알아보는 머리: "제13조(제목)" 또는 "제13조 삭제". 괄호나 삭제가 있어야 이어지는 문장("제13조에 따라")과 헷갈리지 않는다.
INNER_HEAD = re.compile(r"^제\s*(\d+)\s*조(?:\s*의\s*(\d+))?\s*(?:\(|삭제)")
# 전부개정 조례는 "…전부를 다음과 같이 개정한다.제1조(목적)"처럼 한 줄에 붙어 온다(실측).
GLUED_HEAD = re.compile(r"(다\.)\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?\s*\()")
ADDENDUM_HEAD = re.compile(r"^부\s*칙")


def _inner_key(line: str) -> str | None:
    m = INNER_HEAD.match(line)
    if not m or not is_article_head(line):
        return None
    return f"{int(m.group(1)):04d}{int(m.group(2) or 0):02d}"


def _article(key: str, title: str, lines: list[str], location: str) -> dict:
    """조문 하나. 열쇠는 XML의 조문번호(예: 000502 = 제5조의2)를 그대로 쓴다. 본문 머리 번호가 틀린 원문(실측: "제27(시행규칙)")이 있어서다."""
    text = "\n".join(lines)
    head = lines[0] if lines else ""
    if not title:
        m = TITLE_IN_HEAD.match(head)
        title = m.group(1).strip() if m else ""
    return {
        "article_key": key, "조": int(key[:4]), "가지": int(key[4:]),
        "제목": title, "위치": location, "본문": text, "구조": text_structure(lines),
        "삭제": bool(DELETED.match(head) or DELETED_BARE.match(head)),
        "시행일자": "", "참고": "", "content_hash": content_hash(text),
    }


def parse_ordin(xml_text: str) -> dict:
    root = ET.fromstring(xml_text)
    info = root.find("자치법규기본정보")
    # 담당부서 전화번호는 넣지 않는다. 법종구분(조례·규칙 등 이름)은 목록 값으로 채운다(XML에는 C0001 같은 코드만 있다).
    law = {
        "법령ID": _text(info, "자치법규ID"), "법령명": _text(info, "자치법규명"), "약칭": "",
        "법종구분": "", "종류코드": _text(info, "자치법규종류"), "소관부처": _text(info, "지자체기관명"),
        "소관부처코드": "", "공포일자": _text(info, "공포일자"), "시행일자": _text(info, "시행일자"),
        "제개정구분": _text(info, "제개정정보"), "공포번호": _text(info, "공포번호"),
        "담당부서": _text(info, "담당부서명"),
        # 조문 없이 별표(서식 등)만 있는 규칙이 있다(실측). 별표 내용 처리는 나중 단계다.
        "별표수": len(root.findall("별표/별표단위")),
    }

    articles, headings, preamble, extra_addenda = [], {}, [], []
    location = ""

    def set_heading(line: str, single: bool) -> bool:
        """편·장·절 제목이면 위치를 바꾸고 True. 상위 단계가 바뀌면 하위 단계 제목은 지운다."""
        nonlocal headings, location
        head = re.sub(r"\s+", " ", line)  # "제 1 장 총 칙" → 한 칸 띄어쓰기
        m = HEADING.match(head) if single else LINE_HEADING.match(head)
        if not m or is_article_head(head) or (not single and len(head) > 40):
            return False
        idx = HEADING_LEVELS.index(m.group(1))
        headings = {k: v for k, v in headings.items() if HEADING_LEVELS.index(k) < idx}
        headings[m.group(1)] = head
        location = " ".join(headings[k] for k in HEADING_LEVELS if k in headings)
        return True

    for jo in root.iterfind("조문/조"):
        lines = _lines(GLUED_HEAD.sub(r"\1\n\2", jo.findtext("조내용") or ""))
        if not lines:
            continue
        if _text(jo, "조문여부") != "Y":
            # 보통은 장·절 제목 한 줄이다. 전부개정 조례처럼 조문 전체가 이 칸에 들어 있으면 줄 단위로 나눈다.
            if len(lines) == 1 and set_heading(lines[0], True):
                continue
            cur = None
            for line in lines:
                key = _inner_key(line)
                if key:
                    if cur:
                        articles.append(_article(cur[0], "", cur[1], location))
                    cur = (key, [line])
                elif set_heading(line, False):
                    if cur:
                        articles.append(_article(cur[0], "", cur[1], location))
                    cur = None
                elif cur:
                    cur[1].append(line)
                else:
                    preamble.append(line)
            if cur:
                articles.append(_article(cur[0], "", cur[1], location))
            continue
        if ADDENDUM_HEAD.match(lines[0]):
            # 조문 자리에 부칙이 들어간 원문(실측)은 부칙으로 옮긴다.
            extra_addenda.append({"공포일자": "", "공포번호": "", "내용": "\n".join(lines)})
            continue
        key = _text(jo, "조문번호")
        if not re.fullmatch(r"\d{6}", key):
            key = "000000"
        # 한 칸 안에 다음 조문이 붙어 온 원문(실측: 제12조 칸에 제13조)은 나눈다. 뒤 조문 열쇠는 본문 머리 번호로 만든다.
        chunks, cur_key, cur_lines, title = [], key, [lines[0]], _text(jo, "조제목")
        for line in lines[1:]:
            k = _inner_key(line)
            if k and k != cur_key:
                chunks.append((cur_key, cur_lines))
                cur_key, cur_lines = k, [line]
            else:
                cur_lines.append(line)
        chunks.append((cur_key, cur_lines))
        for i, (k, ls) in enumerate(chunks):
            articles.append(_article(k, title if i == 0 else "", ls, location))

    # 같은 조문번호가 원문에 거듭 나오면 두 번째부터 _2, _3을 붙인다(행정규칙과 같은 규칙).
    seen: dict[str, int] = {}
    for a in articles:
        seen[a["article_key"]] = seen.get(a["article_key"], 0) + 1
        if seen[a["article_key"]] > 1:
            a["article_key"] += f"_{seen[a['article_key']]}"
    if preamble:
        # 전부개정 조례의 "…전부를 다음과 같이 개정한다." 같은 머리말
        text = "\n".join(preamble)
        articles.insert(0, {"article_key": "000000", "조": 0, "가지": 0, "제목": "", "위치": "", "본문": text,
                            "구조": [], "삭제": False, "시행일자": "", "참고": "", "content_hash": content_hash(text)})
    return {"law": law, "articles": articles, "addenda": parse_addenda(root) + extra_addenda}
