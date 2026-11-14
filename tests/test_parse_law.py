# 법령 조문 파서를 실제 법제처 응답에서 가져온 특이 사례(전문, 가지번호, 삭제, 항 없는 호, 부칙)로 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import parse_law  # noqa: E402

# 실제 응답 구조를 줄여 옮긴 것 (법령 본문은 저작권 보호 대상이 아님)
SAMPLE = """<법령>
<기본정보><법령ID>001656</법령ID><법령명_한글>지방자치법</법령명_한글><법령명약칭></법령명약칭>
<법종구분 법종구분코드="A0002">법률</법종구분><소관부처 소관부처코드="1741000">행정안전부</소관부처>
<공포일자>20260414</공포일자><시행일자>20261015</시행일자><제개정구분>일부개정</제개정구분></기본정보>
<조문>
<조문단위 조문키="0001000"><조문번호>1</조문번호><조문여부>전문</조문여부><조문내용>   제1장 총강(總綱)</조문내용></조문단위>
<조문단위 조문키="0001000"><조문번호>1</조문번호><조문여부>전문</조문여부><조문내용>제1절 총칙</조문내용></조문단위>
<조문단위 조문키="0001001"><조문번호>1</조문번호><조문여부>조문</조문여부><조문제목>목적</조문제목>
<조문시행일자>20261015</조문시행일자><조문내용>제1조(목적) 이 법은 지방자치단체의 종류와 조직을 정한다.</조문내용></조문단위>
<조문단위 조문키="0002000"><조문번호>2</조문번호><조문여부>전문</조문여부><조문내용>제2절 사무</조문내용></조문단위>
<조문단위 조문키="0015001"><조문번호>15</조문번호><조문여부>조문</조문여부><조문제목>국가사무의 처리 제한</조문제목>
<조문내용>제15조(국가사무의 처리 제한) 지방자치단체는 다음 각 호의 국가사무를 처리할 수 없다.</조문내용>
<항><호><호번호>1.</호번호><호내용>1. 외교, 국방 등 국가의 존립에 필요한 사무</호내용>
<목><목번호>가.</목번호><목내용>가. 외교</목내용></목></호></항></조문단위>
<조문단위 조문키="0011021"><조문번호>11</조문번호><조문가지번호>2</조문가지번호><조문여부>조문</조문여부>
<조문제목>(해직일이전 재직기간등에 대한 특례)</조문제목><조문내용>제11조의2(해직일이전 재직기간등에 대한 특례)</조문내용>
<항><항번호>①</항번호><항내용>①제11조제1항에 따라 특별채용된 공무원에게 적용한다.</항내용></항>
<항><항번호>②</항번호><항내용>②제1항은 준용한다.</항내용></항>
<조문참고자료>[본조신설 1990ㆍ8ㆍ28]</조문참고자료></조문단위>
<조문단위 조문키="0004001"><조문번호>4</조문번호><조문여부>조문</조문여부><조문내용>제4조 삭제 &lt;2016.2.3&gt;</조문내용></조문단위>
<조문단위 조문키="0005000"><조문번호>5</조문번호><조문여부>전문</조문여부><조문내용>제2장 지방자치단체의 사무</조문내용></조문단위>
<조문단위 조문키="0020001"><조문번호>20</조문번호><조문여부>조문</조문여부><조문내용>제20조(관할) 관할을 정한다.</조문내용></조문단위>
</조문>
<부칙><부칙단위><부칙공포일자>20260414</부칙공포일자><부칙공포번호>21544</부칙공포번호>
<부칙내용>  부칙 &lt;제21544호,2026.4.14.&gt;
  이 법은 공포 후 6개월이 경과한 날부터 시행한다.</부칙내용></부칙단위></부칙>
</법령>"""


class ParseLawTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = parse_law.parse_law(SAMPLE)
        cls.by_key = {a["article_key"]: a for a in cls.r["articles"]}

    def test_law_meta(self):
        law = self.r["law"]
        self.assertEqual((law["법령ID"], law["법령명"], law["법종구분"]), ("001656", "지방자치법", "법률"))
        self.assertEqual((law["소관부처"], law["소관부처코드"]), ("행정안전부", "1741000"))

    def test_only_real_articles_with_keys(self):
        self.assertEqual(list(self.by_key), ["000100", "001500", "001102", "000400", "002000"])

    def test_headings_become_location(self):
        self.assertEqual(self.by_key["000100"]["위치"], "제1장 총강(總綱) 제1절 총칙")
        self.assertEqual(self.by_key["001500"]["위치"], "제1장 총강(總綱) 제2절 사무")
        # 장이 바뀌면 이전 절 제목은 지워진다.
        self.assertEqual(self.by_key["002000"]["위치"], "제2장 지방자치단체의 사무")

    def test_ho_and_mok_without_hang_number(self):
        a = self.by_key["001500"]
        self.assertIsNone(a["구조"][0]["항"])
        self.assertEqual(a["구조"][0]["호"][0]["목"][0]["목"], "가.")
        self.assertEqual(a["본문"].splitlines()[1:], ["1. 외교, 국방 등 국가의 존립에 필요한 사무", "가. 외교"])

    def test_line_numbers_point_into_body(self):
        for a in self.r["articles"]:
            body = a["본문"].splitlines()
            for h in a["구조"]:
                items = ([h] if h["줄"] is not None else []) + h["호"] + [m for o in h["호"] for m in o["목"]]
                for it in items:
                    self.assertEqual(body[it["줄"]], it["내용"].splitlines()[0])
        self.assertEqual(self.by_key["001500"]["구조"][0]["호"][0]["줄"], 1)

    def test_branch_title_and_reference(self):
        a = self.by_key["001102"]
        self.assertEqual((a["조"], a["가지"]), (11, 2))
        self.assertEqual(a["제목"], "해직일이전 재직기간등에 대한 특례")
        self.assertEqual([h["항"] for h in a["구조"]], ["①", "②"])
        self.assertEqual(a["참고"], "[본조신설 1990ㆍ8ㆍ28]")

    def test_deleted_article(self):
        self.assertTrue(self.by_key["000400"]["삭제"])
        self.assertFalse(self.by_key["000100"]["삭제"])

    def test_content_hash_ignores_whitespace(self):
        self.assertEqual(parse_law.content_hash("제1조 가\n나"), parse_law.content_hash("제1조  가 나 "))
        self.assertNotEqual(parse_law.content_hash("제1조 가"), parse_law.content_hash("제1조 나"))

    def test_law_without_articles_keeps_body_sentence(self):
        xml = """<법령><기본정보><법령ID>000132</법령ID><법령명_한글>노동절 제정에 관한 법률</법령명_한글></기본정보>
        <조문><조문단위 조문키="0000000"><조문번호>0</조문번호><조문여부>전문</조문여부>
        <조문내용><![CDATA[5월 1일을 노동절로 하고, 이 날을 「근로기준법」에 따른 유급휴일로 한다.]]></조문내용></조문단위></조문></법령>"""
        arts = parse_law.parse_law(xml)["articles"]
        self.assertEqual(len(arts), 1)
        self.assertEqual(arts[0]["article_key"], "000000")
        self.assertIn("「근로기준법」", arts[0]["본문"])

    def test_extra_heading_levels_and_stray_text(self):
        xml = """<법령><기본정보><법령ID>1</법령ID></기본정보><조문>
        <조문단위><조문번호>0</조문번호><조문여부>전문</조문여부><조문내용>전문</조문내용></조문단위>
        <조문단위><조문번호>0</조문번호><조문여부>전문</조문여부><조문내용>유구한 역사와 전통에 빛나는 우리 대한국민은</조문내용></조문단위>
        <조문단위><조문번호>0</조문번호><조문여부>전문</조문여부><조문내용>1987년 10월 29일</조문내용></조문단위>
        <조문단위><조문번호>898</조문번호><조문여부>전문</조문여부><조문내용>제3관 파양(罷養) &lt;개정 2012.2.10&gt;</조문내용></조문단위>
        <조문단위><조문번호>898</조문번호><조문여부>전문</조문여부><조문내용>제1항 협의상 파양 &lt;개정 2012.2.10&gt;</조문내용></조문단위>
        <조문단위><조문번호>898</조문번호><조문여부>조문</조문여부><조문내용>제898조(협의상 파양) 협의하여 파양할 수 있다.</조문내용></조문단위>
        <조문단위><조문번호>338</조문번호><조문여부>전문</조문여부><조문내용>제1속 굴착면의 기울기 등</조문내용></조문단위>
        <조문단위><조문번호>4</조문번호><조문여부>전문</조문여부><조문내용>제1장의2 우정사업총괄기관의 장 &lt;개정 2010.4.12&gt;</조문내용></조문단위>
        <조문단위><조문번호>4</조문번호><조문여부>전문</조문여부><조문내용>제1항의 매수원은 배달증명으로 한다.</조문내용></조문단위>
        <조문단위><조문번호>4</조문번호><조문여부>조문</조문여부><조문내용>제4조 영 제10조에 규정된 농지</조문내용></조문단위>
        </조문></법령>"""
        arts = parse_law.parse_law(xml)["articles"]
        self.assertEqual([a["article_key"] for a in arts], ["000000", "089800", "000400"])
        self.assertEqual(arts[0]["본문"], "유구한 역사와 전통에 빛나는 우리 대한국민은\n1987년 10월 29일")
        self.assertEqual(arts[1]["위치"], "제3관 파양(罷養) <개정 2012.2.10> 제1항 협의상 파양 <개정 2012.2.10>")
        # 제목이 아닌 문장이 조문 뒤에 오면 앞 조문에 붙는다.
        self.assertTrue(arts[1]["본문"].endswith("제1항의 매수원은 배달증명으로 한다."))
        self.assertEqual(arts[1]["content_hash"], parse_law.content_hash(arts[1]["본문"]))
        # "제1장의2"는 장 제목이라 본문에 붙지 않고 위치가 된다.
        self.assertNotIn("우정사업총괄기관", arts[1]["본문"])
        self.assertEqual(arts[2]["위치"], "제1장의2 우정사업총괄기관의 장 <개정 2010.4.12>")

    def test_addenda(self):
        self.assertEqual(len(self.r["addenda"]), 1)
        self.assertEqual(self.r["addenda"][0]["공포번호"], "21544")
        self.assertTrue(self.r["addenda"][0]["내용"].startswith("부칙 <제21544호"))


if __name__ == "__main__":
    unittest.main()
