# 법령안편집기에서 내려받은 연관법령카드(hwpx)의 표를 행(조문|연관내용|연관법령|연관유형|연관소관부처)으로 읽어 정답셋 후보로 쓰는 스크립트
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import lawapi

OUT = lawapi.PROJECT_ROOT / "data" / "parsed" / "cards.jsonl"
HEADER = ("조문", "연관내용", "연관법령", "연관유형", "연관소관부처")
ART = re.compile(r"제\s*(\d+)\s*조(?:\s*의\s*(\d+))?")


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def table_rows(xml_bytes: bytes) -> list[list[str]]:
    """hwpx 본문(section*.xml)의 모든 표 행. 병합된 칸(rowSpan)은 위 칸 값을 이어받는다."""
    rows, carry = [], {}
    for tbl in (e for e in ET.fromstring(xml_bytes).iter() if _local(e.tag) == "tbl"):
        carry = {}
        for tr in (e for e in tbl if _local(e.tag) == "tr"):
            cells, col = [], 0
            for tc in (e for e in tr if _local(e.tag) == "tc"):
                while col in carry and carry[col][1] > 0:
                    cells.append(carry[col][0])
                    carry[col] = (carry[col][0], carry[col][1] - 1)
                    col += 1
                text = re.sub(r"\s+", " ", "".join(t.text or "" for t in tc.iter() if _local(t.tag) == "t")).strip()
                span = next((int(e.get("rowSpan", "1")) for e in tc.iter() if _local(e.tag) == "cellSpan"), 1)
                if span > 1:
                    carry[col] = (text, span - 1)
                cells.append(text)
                col += 1
            while col in carry and carry[col][1] > 0:
                cells.append(carry[col][0])
                carry[col] = (carry[col][0], carry[col][1] - 1)
                col += 1
            rows.append(cells)
    return rows


def read_card(path: Path) -> list[dict]:
    """카드 한 개 → [{법령, 조문, 조, 가지, 연관내용, 연관법령, 연관유형, 연관소관부처}]."""
    law = path.stem
    out = []
    with zipfile.ZipFile(path) as z:
        for name in sorted(n for n in z.namelist() if re.match(r"Contents/section\d+\.xml$", n)):
            for cells in table_rows(z.read(name)):
                if len(cells) < 5 or tuple(cells[:5]) == HEADER or not ART.search(cells[0]):
                    continue
                m = ART.search(cells[0])
                out.append({"법령": law, "조문": cells[0], "조": int(m.group(1)), "가지": int(m.group(2) or 0),
                            "연관내용": cells[1], "연관법령": cells[2], "연관유형": cells[3], "연관소관부처": cells[4]})
    return out


def main():
    paths = [Path(p) for p in sys.argv[1:]]
    rows = [r for p in paths for r in read_card(p)]
    OUT.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")
    from collections import Counter
    print(len(rows), Counter((r["법령"], r["연관유형"]) for r in rows).most_common())


if __name__ == "__main__":
    main()
