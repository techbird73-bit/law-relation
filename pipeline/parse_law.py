# 법령 본문 XML을 조문(조·항·호·목 구조, 장·절 위치, 내용 지문값)과 부칙으로 나누는 파서
import hashlib
import re
import xml.etree.ElementTree as ET

DELETED = re.compile(r"^제\s*\d+\s*조(?:\s*의\s*\d+)?\s*삭제")
# 전문(조문여부=전문) 단위의 제목에서 편·장·절·관 단계를 알아낸다.
# 민법은 관 아래에 "제1항 협의상 파양" 같은 소제목을, 산업안전보건기준에 관한 규칙은 "제1속"을 쓴다(실측).
HEADING = re.compile(r"^제\s*\d+\s*(편|장|절|관|속|항)(?:\s*의\s*\d+)?\s")  # "제1장의2 보칙" 포함
HEADING_LEVELS = ["편", "장", "절", "관", "속", "항"]


def _text(el, tag: str) -> str:
    return (el.findtext(tag) or "").strip()


def _clean(s: str) -> str:
    """줄마다 앞뒤 공백을 지우고 빈 줄을 없앤다."""
    return "\n".join(line.strip() for line in s.splitlines() if line.strip())


def content_hash(text: str) -> str:
    """공백 차이는 무시한 내용 지문값. 같으면 임베딩·LLM 판정 결과를 다시 쓴다."""
    return hashlib.sha256(re.sub(r"\s+", " ", text).strip().encode("utf-8")).hexdigest()


def _structure(unit, start: int) -> tuple[list[dict], list[str]]:
    """항·호·목 구조와, 본문을 만들 줄 목록을 함께 돌려준다.
    "줄"은 본문(줄바꿈 기준)에서 그 항·호·목이 시작하는 줄 번호다. start는 조문 머리 다음 줄."""
    hangs, lines = [], []
    cur = start

    def add(item: dict) -> None:
        nonlocal cur
        item["줄"] = cur
        lines.append(item["내용"])
        cur += max(1, len(item["내용"].splitlines()))

    for hang in unit.findall("항"):
        h = {"항": _text(hang, "항번호") or None, "내용": _clean(_text(hang, "항내용")), "호": []}
        if h["내용"]:
            add(h)
        else:
            h["줄"] = None
        for ho in hang.findall("호"):
            o = {"호": _text(ho, "호번호"), "내용": _clean(_text(ho, "호내용")), "목": []}
            add(o)
            for mok in ho.findall("목"):
                m = {"목": _text(mok, "목번호"), "내용": _clean(_text(mok, "목내용"))}
                add(m)
                o["목"].append(m)
            h["호"].append(o)
        hangs.append(h)
    return hangs, lines


def parse_law(xml_text: str) -> dict:
    root = ET.fromstring(xml_text)
    info = root.find("기본정보")
    ministry = info.find("소관부처") if info is not None else None
    law = {
        "법령ID": _text(info, "법령ID"),
        "법령명": _text(info, "법령명_한글"),
        "약칭": _text(info, "법령명약칭"),
        "법종구분": _text(info, "법종구분"),
        "소관부처": (ministry.text or "").strip() if ministry is not None else "",
        "소관부처코드": ministry.get("소관부처코드", "") if ministry is not None else "",
        "공포일자": _text(info, "공포일자"),
        "시행일자": _text(info, "시행일자"),
        "제개정구분": _text(info, "제개정구분"),
    }

    articles, headings, preamble = [], {}, []
    for unit in root.iter("조문단위"):
        head = _clean(_text(unit, "조문내용"))
        if _text(unit, "조문여부") != "조문":
            # 편·장·절·관 제목. 상위 단계가 바뀌면 하위 단계 제목은 지운다.
            m = HEADING.match(head)
            if m:
                level = HEADING_LEVELS.index(m.group(1))
                headings = {k: v for k, v in headings.items() if HEADING_LEVELS.index(k) < level}
                headings[m.group(1)] = head
                continue
            # 제목이 아닌 문장. 이런 문장에도 법령 인용이 들어 있으므로 버리지 않는다.
            #  - 첫 조문 전: 헌법 전문(前文)이나 조문 없는 법령("5월 1일을 노동절로 하고, …") → 조문 번호 0으로 모은다.
            #  - 조문 뒤: 앞 조문의 이어지는 문장이 잘못 분류된 경우(오래된 시행세칙 실측) → 앞 조문에 붙인다.
            if not head or head == "전문":
                continue
            if articles:
                prev = articles[-1]
                prev["본문"] += "\n" + head
                prev["content_hash"] = content_hash(prev["본문"])
            else:
                preamble.append(head)
            continue
        jo = int(_text(unit, "조문번호") or 0)
        branch = int(_text(unit, "조문가지번호") or 0)
        hangs, lines = _structure(unit, max(1, len(head.splitlines())))
        text = "\n".join([head] + lines)
        articles.append({
            "article_key": f"{jo:04d}{branch:02d}",
            "조": jo,
            "가지": branch,
            "제목": _text(unit, "조문제목").strip("()"),
            "위치": " ".join(headings[k] for k in HEADING_LEVELS if k in headings),
            "본문": text,
            "구조": hangs,
            "삭제": bool(DELETED.match(head)),
            "시행일자": _text(unit, "조문시행일자"),
            "참고": _clean(_text(unit, "조문참고자료")),
            "content_hash": content_hash(text),
        })

    if preamble:
        text = "\n".join(preamble)
        articles.insert(0, {
            "article_key": "000000", "조": 0, "가지": 0, "제목": "", "위치": "", "본문": text, "구조": [],
            "삭제": False, "시행일자": "", "참고": "", "content_hash": content_hash(text),
        })

    addenda = [{
        "공포일자": _text(b, "부칙공포일자"),
        "공포번호": _text(b, "부칙공포번호"),
        "내용": _clean(_text(b, "부칙내용")),
    } for b in root.iter("부칙단위")]

    return {"law": law, "articles": articles, "addenda": addenda}
