# 별표 추출(열쇠·제목·본문 정리·껍데기 제외·중복 열쇠)과 표기, 별표 안 인용이 관계로 잡히는지 검증하는 테스트
import sys
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_relations as br  # noqa: E402
import parse_tables as pt  # noqa: E402

XML = """<법령><법령정보><법령ID>001</법령ID></법령정보>
<별표><별표단위 별표키="000100E"><별표번호>0001</별표번호><별표가지번호>00</별표가지번호><별표구분>별표</별표구분>
<별표제목>과태료의 부과기준(제50조 관련)</별표제목>
<별표내용><![CDATA[■ 어느 법 시행령 [별표 1]
┌──────────┬──────┐
│ 위반행위      │ 근거 법조문 │
│ 가. 신고를 하지 않은 경우 │ 법 제40조제1항 │
└──────────┴──────┘]]></별표내용></별표단위>
<별표단위><별표번호>0001</별표번호><별표가지번호>02</별표가지번호><별표구분>서식</별표구분><별표제목>신청서</별표제목>
<별표내용>짧음</별표내용></별표단위>
<별표단위><별표번호>0001</별표번호><별표가지번호>00</별표가지번호><별표구분>별표</별표구분><별표제목>중복</별표제목>
<별표내용>같은 번호로 거듭 나온 별표의 본문입니다. 「건축법」 제11조에 따른 허가 대상을 정한다.</별표내용></별표단위>
</별표></법령>"""


class ParseTablesTest(unittest.TestCase):
    def test_extract(self):
        ts = pt.extract_tables(XML)
        self.assertEqual([t["article_key"] for t in ts], ["tbl:별표:000100", "tbl:별표:000100-2"])  # 껍데기 서식은 뺌
        self.assertEqual(ts[0]["제목"], "과태료의 부과기준(제50조 관련)")
        self.assertNotIn("│", ts[0]["본문"])
        self.assertIn("가. 신고를 하지 않은 경우 법 제40조제1항", ts[0]["본문"])  # 표 문자를 지우고 띄어쓰기 하나로
        self.assertEqual(pt.table_label("tbl:별표:000102"), "[별표 1의2]")
        self.assertEqual(pt.table_label("tbl:서식:000300-2"), "[서식 3]")

    def test_citations_in_tables_become_relations(self):
        # 시행령 별표의 "법 제40조제1항"은 상위 법 제40조로 잇는다(시행령의 "법" 관례)
        tables = pt.extract_tables(XML)
        dec = {"law": {"법령명": "어느법 시행령", "MST": "2", "소관부처": ""},
               "articles": [{"article_key": "005000", "본문": "과태료 부과기준은 별표 1과 같다.", "구조": []}] + tables}
        law = {"law": {"법령명": "어느법", "MST": "1", "소관부처": ""},
               "articles": [{"article_key": "004000", "본문": "", "구조": []}]}
        rows = list(br.build([("law", dec), ("law", law), ("law", {"law": {"법령명": "건축법", "MST": "3", "소관부처": ""},
                                                                  "articles": [{"article_key": "001100", "본문": "", "구조": []}]})],
                             Counter(), Counter()))
        got = {(r["src"][2], tuple(r["dst"] or ()), r["dst_key"]) for r in rows if r["granularity"] == "조문"}
        self.assertIn(("tbl:별표:000100", ("law", "1"), "004000"), got)
        self.assertIn(("tbl:별표:000100-2", ("law", "3"), "001100"), got)


if __name__ == "__main__":
    unittest.main()
