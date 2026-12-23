# 법제처 응답 해석(목록 건수, 조문 수 세기) 로직을 검증하는 단위 테스트
import http.client
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import lawapi  # noqa: E402


class ParseSearchTest(unittest.TestCase):
    def test_law_list(self):
        xml = """<LawSearch><totalCnt>5432</totalCnt><page>1</page>
        <law id="1"><법령일련번호>270000</법령일련번호><법령명한글>지방자치법</법령명한글><법령구분명>법률</법령구분명></law>
        <law id="2"><법령일련번호>270001</법령일련번호><법령명한글>지방자치법 시행령</법령명한글><법령구분명>대통령령</법령구분명></law>
        </LawSearch>"""
        total, items = lawapi.parse_search(xml, "law")
        self.assertEqual(total, 5432)
        self.assertEqual(len(items), 2)
        self.assertEqual(items[1]["법령구분명"], "대통령령")
        self.assertEqual(lawapi.body_params("law", items[0]), {"target": "law", "MST": "270000"})

    def test_delegated_uses_law_id(self):
        item = {"법령ID": "001655", "법령일련번호": "268555"}
        self.assertEqual(lawapi.body_params("delegated", item), {"target": "lsDelegated", "ID": "001655"})
        self.assertEqual(lawapi.version_keys("delegated", item), ("001655", "268555"))

    def test_ordin_list_uses_law_tag(self):
        xml = """<OrdinSearch><totalCnt>150000</totalCnt>
        <law id="1"><자치법규일련번호>1589887</자치법규일련번호><자치법규명>서울특별시 조례</자치법규명></law>
        </OrdinSearch>"""
        total, items = lawapi.parse_search(xml, "ordin")
        self.assertEqual(total, 150000)
        self.assertEqual(lawapi.body_params("ordin", items[0])["MST"], "1589887")


    def test_eflaw_keys_include_effective_date(self):
        item = {"법령ID": "011349", "법령일련번호": "291317", "시행일자": "20270421"}
        self.assertEqual(lawapi.version_keys("eflaw", item), ("011349", "291317_20270421"))
        self.assertEqual(lawapi.body_params("eflaw", item), {"target": "eflaw", "MST": "291317", "efYd": "20270421"})

    def test_auth_error_is_not_zero_results(self):
        xml = """<Response><result>사용자 정보 검증에 실패하였습니다.</result>
        <msg>IP주소 및 도메인주소를 등록해 주세요.</msg></Response>"""
        with self.assertRaises(lawapi.LawApiUnavailable) as ctx:
            lawapi.parse_search(xml, "law")
        self.assertIn("검증에 실패", str(ctx.exception))


class CountArticlesTest(unittest.TestCase):
    def test_law_counts_only_real_articles(self):
        xml = """<법령><조문>
        <조문단위><조문여부>전문</조문여부><조문내용>제1장 총칙</조문내용></조문단위>
        <조문단위><조문여부>조문</조문여부><조문내용>제1조(목적) 이 법은</조문내용></조문단위>
        <조문단위><조문여부>조문</조문여부><조문내용>제2조(정의) 이 법에서</조문내용></조문단위>
        </조문></법령>"""
        count, chars = lawapi.count_law_articles(xml)
        self.assertEqual(count, 2)
        self.assertGreater(chars, 0)

    def test_text_articles_line_heads_only(self):
        # 줄 중간의 "제3조에 따라" 같은 인용은 세지 않아야 한다.
        xml = """<AdmRulService><조문내용>제1조(목적) 이 규정은 제3조에 따라 정한다.
제2조 (정의) 용어의 뜻은 다음과 같다.
제2조의2(적용) 법 제5조를 준용한다.
제 10 조(기타) 끝.</조문내용></AdmRulService>"""
        count, _, method = lawapi.count_text_articles(xml)
        self.assertEqual(count, 4)
        self.assertEqual(method, "조문태그")

    def test_article_form_flag(self):
        xml = "<AdmRulService><행정규칙기본정보><조문형식여부>N</조문형식여부></행정규칙기본정보></AdmRulService>"
        self.assertEqual(lawapi.article_form_flag(xml), "N")
        self.assertEqual(lawapi.article_form_flag("<AdmRulService/>"), "")

    def test_body_without_info_rejected(self):
        # 없는 판을 물으면 Response 형식이 아닌 안내 XML이 온다(2026-11-27 행정규칙)
        root = lawapi.parse_checked("<AdmRulService><Law>일치하는 행정규칙이 없습니다.</Law></AdmRulService>")
        with self.assertRaises(lawapi.BodyWithoutInfo) as cm:
            lawapi.check_body("admrul", root)
        self.assertIn("일치하는 행정규칙이 없습니다", str(cm.exception))
        ok = lawapi.parse_checked("<AdmRulService><행정규칙기본정보/></AdmRulService>")
        lawapi.check_body("admrul", ok)
        lawapi.check_body("law", lawapi.parse_checked("<법령><기본정보/></법령>"))
        lawapi.check_body("ordin", lawapi.parse_checked("<LawService><자치법규기본정보/></LawService>"))
        with self.assertRaises(lawapi.BodyWithoutInfo):
            lawapi.check_body("law", lawapi.parse_checked("<Law>일치하는 법령이 없습니다.</Law>"))
        lawapi.check_body("delegated", lawapi.parse_checked("<LawService/>"))  # 위임법령은 검사하지 않는다

    def test_text_articles_fallback_to_full_text(self):
        xml = "<OrdinService><조><본문>제1조(목적) 가.\n제2조(정의) 나.</본문></조></OrdinService>"
        count, _, method = lawapi.count_text_articles(xml)
        self.assertEqual(count, 2)
        self.assertEqual(method, "전체텍스트")


class FetchRetryTest(unittest.TestCase):
    def test_retries_when_response_is_cut(self):
        """2026-12-23: 응답 도중 끊김(IncompleteRead)은 OSError가 아니라서 재시도 없이 수집 전체가 멈췄다."""
        resp = mock.MagicMock()
        resp.__enter__.return_value.read.side_effect = [http.client.IncompleteRead(b""), b"<LawSearch/>"]
        with mock.patch.object(lawapi.urllib.request, "urlopen", return_value=resp):
            self.assertEqual(lawapi.fetch("lawSearch.do", {}, "test", delay=0), "<LawSearch/>")

    def test_always_cut_raises_unavailable(self):
        """끝까지 끊기면 LawApiUnavailable이어야 목록 수집이 더 기다렸다가 다시 묻는다."""
        resp = mock.MagicMock()
        resp.__enter__.return_value.read.side_effect = http.client.IncompleteRead(b"")
        with mock.patch.object(lawapi.urllib.request, "urlopen", return_value=resp) as opened:
            with self.assertRaises(lawapi.LawApiUnavailable):
                lawapi.fetch("lawSearch.do", {}, "test", delay=0)
        self.assertEqual(opened.call_count, 3)


if __name__ == "__main__":
    unittest.main()
