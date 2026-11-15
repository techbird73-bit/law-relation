# 자치법규 파서를 실제 응답 모양(장 제목 000000, 조문번호 열쇠, 머리 번호가 틀린 원문, 삭제 조문, 부칙)으로 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import parse_ordin  # noqa: E402

INFO = """<자치법규기본정보><자치법규ID>2023310</자치법규ID><자치법규일련번호>2006973</자치법규일련번호><공포일자>20241231</공포일자>
<공포번호>2909</공포번호><자치법규명><![CDATA[거창군 재난관리기금 운용 및 관리 조례]]></자치법규명><시행일자>20241231</시행일자>
<자치법규종류>C0001</자치법규종류><지자체기관명>경상남도 거창군</지자체기관명><담당부서명>안전총괄과</담당부서명>
<전화번호>055-000-0000</전화번호><제개정정보>일부개정</제개정정보></자치법규기본정보>"""


def jo(key: str, yn: str, title: str, body: str) -> str:
    return (f"<조 조문번호='{key}'><조문번호>{key}</조문번호><조문여부>{yn}</조문여부>"
            f"<조제목><![CDATA[{title}]]></조제목><조내용><![CDATA[{body}\n]]></조내용></조>")


DOC = f"""<LawService>{INFO}<조문>
{jo("000000", "N", "", "제 1 장  총 칙")}
{jo("000100", "Y", "목적", "제1조(목적) 이 조례는「재난 및 안전관리 기본법」제67조에 따른 기금 운용을 목적으로 한다.")}
{jo("000300", "Y", "기금의 운용ㆍ관리", "제3조(기금의 운용ㆍ관리) \n① 군수는 기금을 운용해야 한다.\n② 군수는 다음 각 호를 지킨다.\n1. 예치\n가. 금고")}
{jo("000000", "N", "", "제2장 위원회")}
{jo("000502", "Y", "", "제5조의2(위원회) 위원회를 둔다.")}
{jo("002700", "Y", "", "제27(시행규칙) 이 조례의 시행에 관하여 필요한 사항은 규칙으로 정한다.")}
{jo("001200", "Y", "", "삭제 <2024. 7. 26.>")}
{jo("000200", "Y", "", "제2조 삭제<2017.7.12.>")}
</조문><부칙><부칙공포일자>20241231</부칙공포일자><부칙공포번호>2909</부칙공포번호><부칙내용><![CDATA[부칙 이 조례는 공포한 날부터 시행한다.]]></부칙내용></부칙></LawService>"""


class OrdinTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.r = parse_ordin.parse_ordin(DOC)
        cls.by_key = {a["article_key"]: a for a in cls.r["articles"]}

    def test_meta_without_phone(self):
        law = self.r["law"]
        self.assertEqual((law["법령ID"], law["소관부처"], law["종류코드"], law["공포일자"]),
                         ("2023310", "경상남도 거창군", "C0001", "20241231"))
        self.assertNotIn("055-000-0000", str(self.r))

    def test_keys_from_article_number(self):
        self.assertEqual(list(self.by_key), ["000100", "000300", "000502", "002700", "001200", "000200"])
        self.assertEqual((self.by_key["000502"]["조"], self.by_key["000502"]["가지"]), (5, 2))

    def test_titles_and_locations(self):
        self.assertEqual(self.by_key["000300"]["제목"], "기금의 운용ㆍ관리")
        self.assertEqual(self.by_key["000502"]["제목"], "위원회")  # 조제목이 비면 머리에서 가져온다
        self.assertEqual(self.by_key["000100"]["위치"], "제 1 장 총 칙")
        self.assertEqual(self.by_key["000502"]["위치"], "제2장 위원회")

    def test_structure(self):
        hangs = self.by_key["000300"]["구조"]
        self.assertEqual([(h["항"], h["줄"]) for h in hangs], [("①", 1), ("②", 2)])
        self.assertEqual(hangs[1]["호"][0]["줄"], 3)
        self.assertEqual(hangs[1]["호"][0]["목"][0]["목"], "가.")

    def test_deleted(self):
        self.assertTrue(self.by_key["001200"]["삭제"])
        self.assertTrue(self.by_key["000200"]["삭제"])
        self.assertFalse(self.by_key["002700"]["삭제"])
        for head in ["삭 제 <2022. 12. 23.>", "<삭제, 2022.12.30.>", "제8조2 삭제 <2024. 9. 27.>"]:
            self.assertTrue(parse_ordin.DELETED_BARE.match(head), head)
        self.assertFalse(parse_ordin.DELETED_BARE.match("삭제된 조문의 효력은 다음과 같다."))

    def test_addenda(self):
        self.assertEqual([(b["공포일자"], b["공포번호"]) for b in self.r["addenda"]], [("20241231", "2909")])

    def test_next_article_inside_unit_is_split(self):
        body = "제12조(유물의 구입)\n① 구입한다.\n② 제15조에 따른 감정인이 감정한다.\n제13조(유물의 수증) ① 기증받을 수 있다.\n② 제1항에 따라 증서를 준다."
        doc = f"<LawService>{INFO}<조문>{jo('001200', 'Y', '유물의 구입', body)}</조문><부칙/></LawService>"
        arts = parse_ordin.parse_ordin(doc)["articles"]
        self.assertEqual([(a["article_key"], a["제목"]) for a in arts], [("001200", "유물의 구입"), ("001300", "유물의 수증")])
        self.assertTrue(arts[0]["본문"].endswith("감정인이 감정한다."))

    def test_whole_amendment_in_one_heading_unit(self):
        body = "○○ 조례 전부를 다음과 같이 개정한다.제1조(목적)\n이 조례는 목적을 정한다.\n제2조(정의)\n1. 용어를 정한다.\n제3조 삭제"
        doc = f"<LawService>{INFO}<조문>{jo('000000', 'N', '', body)}</조문><부칙/></LawService>"
        arts = parse_ordin.parse_ordin(doc)["articles"]
        self.assertEqual([a["article_key"] for a in arts], ["000000", "000100", "000200", "000300"])
        self.assertEqual(arts[2]["제목"], "정의")
        self.assertTrue(arts[3]["삭제"])

    def test_addendum_in_article_slot_moves_to_addenda(self):
        doc = f"<LawService>{INFO}<조문>{jo('006800', 'Y', '', '부칙 <제3022호, 2015.12.31.>')}</조문><부칙/></LawService>"
        r = parse_ordin.parse_ordin(doc)
        self.assertEqual((r["articles"], len(r["addenda"])), ([], 1))

    def test_duplicate_key_suffix(self):
        doc = f"<LawService>{INFO}<조문>{jo('000100', 'Y', '', '제1조 가')}{jo('000100', 'Y', '', '제1조 나')}</조문><부칙/></LawService>"
        keys = [a["article_key"] for a in parse_ordin.parse_ordin(doc)["articles"]]
        self.assertEqual(keys, ["000100", "000100_2"])


if __name__ == "__main__":
    unittest.main()
