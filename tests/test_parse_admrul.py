# 행정규칙 파서를 실제 응답 형식(조문형식, 비조문형식 번호 항목, 옛 조문 태그, 묶음 없는 부칙)으로 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import parse_admrul  # noqa: E402

INFO = """<행정규칙기본정보><행정규칙일련번호>2100000222810</행정규칙일련번호><행정규칙명>위원회 운영규정</행정규칙명>
<행정규칙종류>예규</행정규칙종류><발령일자>20230501</발령일자><발령번호>601</발령번호><제개정구분명>전부개정</제개정구분명>
<조문형식여부>{form}</조문형식여부><행정규칙ID>2047469</행정규칙ID><소관부처명>국립재활원</소관부처명><소관부처코드>1352000</소관부처코드>
<담당자명>홍길동</담당자명><전화번호>02-000-0000</전화번호><현행여부>Y</현행여부><시행일자>20230501</시행일자></행정규칙기본정보>"""

ARTICLES = f"""<AdmRulService>{INFO.format(form="Y")}
<조문내용><![CDATA[제1장  총  칙
]]></조문내용>
<조문내용><![CDATA[제1조(목적) 이 규정은 위원회 운영을 목적으로 한다.
]]></조문내용>
<조문내용><![CDATA[제2조(구성) ① 위원회는 5명 이상으로 구성한다.
  ② 위원장은 원장이 된다.
  1. 정기회의는 연 4회 개최한다.
    가. 분기별
  2. 임시회의는 수시로 개최한다.
]]></조문내용>
<조문내용><![CDATA[제2장 운영
]]></조문내용>
<조문내용><![CDATA[제3조의2(업무) 위원회는 다음 사항을 심의한다.
  1. 「환자안전법」 제11조에 따른 사항
<img id="6073308">
</img>
]]></조문내용>
<조문내용><![CDATA[제4조 삭제
]]></조문내용>
<부칙><부칙공포일자>20230501</부칙공포일자><부칙공포번호>601</부칙공포번호><부칙내용><![CDATA[부칙 <제601호,2023.5.1.>
이 규정은 발령한 날부터 시행한다.]]></부칙내용>
<부칙공포일자>20200101</부칙공포일자><부칙공포번호>100</부칙공포번호><부칙내용><![CDATA[부칙 <제100호>
이 규정은 2020년 1월 1일부터 시행한다.]]></부칙내용></부칙>
</AdmRulService>"""


def doc(form: str, body: str) -> str:
    return f"<AdmRulService>{INFO.format(form=form)}<조문내용><![CDATA[{body}]]></조문내용><부칙/></AdmRulService>"


class ArticleFormTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = parse_admrul.parse_admrul(ARTICLES)
        cls.by_key = {a["article_key"]: a for a in cls.r["articles"]}

    def test_meta_without_private_fields(self):
        law = self.r["law"]
        self.assertEqual((law["법령ID"], law["법종구분"], law["공포일자"], law["분할방식"]), ("2047469", "예규", "20230501", "조문"))
        flat = str(self.r)
        self.assertNotIn("홍길동", flat)
        self.assertNotIn("02-000-0000", flat)

    def test_keys_titles_locations(self):
        self.assertEqual(list(self.by_key), ["000100", "000200", "000302", "000400"])
        self.assertEqual(self.by_key["000302"]["제목"], "업무")
        self.assertEqual(self.by_key["000100"]["위치"], "제1장 총 칙")
        self.assertEqual(self.by_key["000302"]["위치"], "제2장 운영")
        self.assertTrue(self.by_key["000400"]["삭제"])

    def test_structure_from_line_marks(self):
        hangs = self.by_key["000200"]["구조"]
        self.assertEqual([(h["항"], h["줄"]) for h in hangs], [("①", 0), ("②", 1)])
        self.assertEqual([(o["호"], o["줄"]) for o in hangs[1]["호"]], [("1.", 2), ("2.", 4)])
        self.assertEqual(hangs[1]["호"][0]["목"][0]["목"], "가.")
        # 항 없이 호만 있으면 빈 항 아래에 둔다.
        h = self.by_key["000302"]["구조"][0]
        self.assertEqual((h["항"], h["줄"], h["호"][0]["줄"]), (None, None, 1))

    def test_date_in_authority_uses_department(self):
        x = ARTICLES.replace("<소관부처명>국립재활원</소관부처명>",
                             "<소관부처명>2026-03-03</소관부처명><상위부처명>해양수산부</상위부처명><담당부서기관명>동해어업관리단(운영지원과)</담당부서기관명>")
        self.assertEqual(parse_admrul.parse_admrul(x)["law"]["소관부처"], "동해어업관리단")
        self.assertEqual(parse_admrul.parse_admrul(x.replace("동해어업관리단(운영지원과)", ""))["law"]["소관부처"], "해양수산부")
        self.assertEqual(self.r["law"]["소관부처"], "국립재활원")

    def test_image_tags_removed(self):
        self.assertNotIn("img", self.by_key["000302"]["본문"])

    def test_addenda_paired_in_order(self):
        self.assertEqual([(b["공포일자"], b["공포번호"]) for b in self.r["addenda"]],
                         [("20230501", "601"), ("20200101", "100")])
        self.assertTrue(self.r["addenda"][1]["내용"].startswith("부칙 <제100호>"))


class ArticleEdgeTest(unittest.TestCase):
    @staticmethod
    def keys(*units):
        return [(a["article_key"], a["본문"]) for a in parse_admrul.parse_articles(list(units))]

    def test_sentence_starting_with_article_number_is_continuation(self):
        r = self.keys("제2조(신고) 신고하여야 한다.", "제2조의 신고가 있는 경우 기록한다.", "제8조 및 제9조의 규정은 준용한다.")
        self.assertEqual([k for k, _ in r], ["000200"])
        self.assertTrue(r[0][1].endswith("제8조 및 제9조의 규정은 준용한다."))
        self.assertEqual([k for k, _ in self.keys("제2조의2(특례) 특례를 둔다.")], ["000202"])

    def test_title_only_unit_dropped(self):
        r = self.keys("제1조 (목적)", "제1조(목적) 이 지침은 목적을 정한다.")
        self.assertEqual(r, [("000100", "제1조(목적) 이 지침은 목적을 정한다.")])

    def test_duplicate_numbers_in_source_get_suffix(self):
        r = self.keys("제9조 삭제", "제9조(해제) 해제한다.", "제9조(기타) 기타.")
        self.assertEqual([k for k, _ in r], ["000900", "000900_2", "000900_3"])

    def test_chapter_dash_article_numbers(self):
        r = self.keys("제1장 총칙", "제1-1조(목적) 이 규정은 「보험업법」에 따른다.", "제1-2조의2(정의) 정의한다.", "제7-3조 삭제")
        self.assertEqual([k for k, _ in r], ["001-001-00", "001-002-02", "007-003-00"])
        self.assertEqual([k for k, _ in self.keys("제2-1-3조 (작성기준) ① 작성한다.")], ["002-001-003-00"])
        arts = parse_admrul.parse_articles(["제7-3조 삭제"])
        self.assertTrue(arts[0]["삭제"])

    def test_many_articles_in_one_unit(self):
        unit = ("제1장 총칙\n제1조(목적) 목적을 정한다.\n제2조(정의) ① 정의한다.\n1. 첫째\n"
                "제1항 및 제2항은 준용한다.\n제2장 보칙\n제3조(위임) 위임한다.")
        arts = parse_admrul.parse_articles([unit])
        self.assertEqual([a["article_key"] for a in arts], ["000100", "000200", "000300"])
        self.assertEqual(arts[1]["위치"], "제1장 총칙")
        self.assertEqual(arts[2]["위치"], "제2장 보칙")
        self.assertTrue(arts[1]["본문"].endswith("제1항 및 제2항은 준용한다."))
        self.assertEqual([h["줄"] for h in arts[1]["구조"]], [0])

    def test_placeholder_only_document(self):
        r = parse_admrul.parse_admrul(doc("Y", "「가설공사 표준시방서」의 자세한 내용은 상단 메뉴 \"\"버튼을 이용하십시오."))
        self.assertEqual(r["articles"], [])

    def test_attachment_only_document(self):
        xml = f"""<AdmRulService>{INFO.format(form="N")}<조문내용><![CDATA[]]></조문내용>
        <첨부파일><첨부파일명>고시.hwp</첨부파일명><첨부파일링크>x</첨부파일링크></첨부파일></AdmRulService>"""
        r = parse_admrul.parse_admrul(xml)
        self.assertEqual((r["articles"], r["law"]["첨부파일수"]), ([], 1))


class ItemFormTest(unittest.TestCase):
    def test_roman_sections(self):
        r = parse_admrul.parse_admrul(doc("N", "Ⅰ. 개 요\n□ 목 적\n「야생생물 보호 및 관리에 관한 법률」에 의해\nⅡ. 허가기준\n  1. 공통사항\n  2. 개별사항"))
        arts = r["articles"]
        self.assertEqual(r["law"]["분할방식"], "항목")
        self.assertEqual([a["article_key"] for a in arts], ["i0001", "i0002"])
        self.assertEqual(arts[1]["제목"], "Ⅱ. 허가기준")
        self.assertIn("2. 개별사항", arts[1]["본문"])

    def test_numbered_sections_ignore_restarted_sublists(self):
        body = "사업 고시\n1. 사업의 명칭 : 공급관리소\n2. 사업의 개요\n  1. 세부 하나\n  2. 세부 둘\n3. 사업시행기간"
        arts = parse_admrul.parse_admrul(doc("N", body))["articles"]
        self.assertEqual([a["article_key"] for a in arts], ["i0000", "i0001", "i0002", "i0003"])
        self.assertEqual(arts[0]["본문"], "사업 고시")
        self.assertIn("2. 세부 둘", arts[2]["본문"])

    def test_no_markers_single_item(self):
        arts = parse_admrul.parse_admrul(doc("N", "공고합니다.\n자세한 내용은 붙임 참조"))["articles"]
        self.assertEqual([a["article_key"] for a in arts], ["i0000"])

    def test_flag_n_but_articles_inside(self):
        r = parse_admrul.parse_admrul(doc("N", "제1조(목적) 이 지침은 목적을 정한다."))
        self.assertEqual(r["law"]["분할방식"], "조문")
        self.assertEqual(r["articles"][0]["article_key"], "000100")

    def test_old_jo_tag(self):
        xml = f"""<AdmRulService>{INFO.format(form="N")}<조문><조문번호>0000</조문번호><조문제목>null</조문제목>
        <조문내용>1. 의전예우 지침을 발령한다.\n2. 일반 의전예우 지침\n  가. 상급기관 우선</조문내용></조문></AdmRulService>"""
        arts = parse_admrul.parse_admrul(xml)["articles"]
        self.assertEqual([a["article_key"] for a in arts], ["i0001", "i0002"])


if __name__ == "__main__":
    unittest.main()
