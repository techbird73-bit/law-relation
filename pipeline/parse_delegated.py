# 법제처 위임법령(lsDelegated) 응답을 조문 단위 링크(위임구분, 상위 조문, 하위 법령·조문, 링크 문구) 목록으로 푸는 파서
import re
import xml.etree.ElementTree as ET

PART_IN_SRC = re.compile(r"^제\s*\d+\s*조(?:\s*의\s*\d+)?")


def _int(text: str | None) -> int | None:
    text = (text or "").strip()
    return int(text) if text.isdigit() else None


def _fields(el: ET.Element) -> dict[str, str]:
    return {c.tag: (c.text or "").strip() for c in el}


def _ends(fields: dict[str, str], suffix: str, exclude: str = "") -> str:
    """태그 이름이 suffix로 끝나는 첫 값. 위임법령·위임자치법규·위임행정규칙이 접두어만 달라서다."""
    for k, v in fields.items():
        if k.endswith(suffix) and not (exclude and k.endswith(exclude)):
            return v
    return ""


def parse_delegated(xml_text: str) -> dict:
    """반환: {"law": {법령ID, MST, 법령명}, "links": [...]}.

    <위임정보> 안에는 '위임구분 → (위임법령일련번호, 위임법령제목) → 조문정보 여러 개' 묶음이 형제로 이어서
    여러 번 나올 수 있어(실측: 주민등록법 위임정보 72개에 위임구분 85개), 자식을 순서대로 읽어 묶음을 나눈다.
    전화번호는 넣지 않는다."""
    root = ET.fromstring(xml_text)
    info = root.find("법령/법령정보")
    law = {"법령ID": info.findtext("법령ID", "").strip(), "MST": info.findtext("법령일련번호", "").strip(),
           "법령명": info.findtext("법령명", "").strip()}
    links = []
    for unit in root.iterfind("법령/위임조문정보"):
        jo = unit.find("조정보")
        src_jo, src_br = _int(jo.findtext("조문번호")), _int(jo.findtext("조문가지번호")) or 0
        src_title = (jo.findtext("조문제목") or "").strip()
        for info_el in unit.iterfind("위임정보"):
            # 위임구분 머리 없이 조문정보만 오는 묶음이 있다(실측: 대상 법령을 비워 둔 인용 링크). '미상'으로 둔다.
            group = {"kind": "미상", "mst": "", "name": ""}
            for child in info_el:
                tag = child.tag
                if tag == "위임구분":
                    group = {"kind": (child.text or "").strip(), "mst": "", "name": ""}
                elif tag.endswith("조문정보"):
                    f = _fields(child)
                    part = f.get("조항호목", "")
                    links.append({
                        "kind": group["kind"],
                        "src_jo": src_jo, "src_branch": src_br, "src_title": src_title,
                        "src_part": PART_IN_SRC.sub("", part),  # "제3조제2항" → "제2항"
                        "src_location": part,
                        "dst_mst": _ends(f, "일련번호") or group["mst"],
                        "dst_name": _ends(f, "제목", exclude="조문제목") or group["name"],
                        "dst_jo": _int(_ends(f, "조문번호")),
                        "dst_branch": _int(_ends(f, "조문가지번호")) or 0,
                        "dst_title": _ends(f, "조문제목"),
                        "link_text": f.get("링크텍스트", ""), "line_text": f.get("라인텍스트", ""),
                    })
                elif tag.endswith("일련번호"):
                    group["mst"] = (child.text or "").strip()
                elif tag.endswith("제목"):
                    group["name"] = (child.text or "").strip()
    return {"law": law, "links": links}
