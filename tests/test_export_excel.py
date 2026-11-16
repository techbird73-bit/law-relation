# 엑셀 내보내기의 조문 표기·연관유형·시트 이름·자치법규 접기·정렬과 파일 쓰기를 검증하는 테스트
import importlib.util
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import export_excel as ex  # noqa: E402


def rel(**kw):
    base = {"article_key": "000600", "jo": 6, "branch": 0, "title": "주민등록 대상자", "is_addendum": False,
            "type": "인용", "scope": "외부", "dst_text": "", "note": None, "incoming": False,
            "o_name": "재외동포의 출입국과 법적 지위에 관한 법률", "o_source": "law", "o_authority": "법무부",
            "o_jo": 2, "o_branch": 0, "o_part": "제1호"}
    base.update(kw)
    return base


class ExportExcelTest(unittest.TestCase):
    def test_labels(self):
        self.assertEqual(ex.jo_label(11, 2), "제11조의2")
        self.assertEqual(ex.jo_label(None, 0), "전문")
        self.assertEqual(ex.relation_label("인용", "외부", False), "인용")
        self.assertEqual(ex.relation_label("인용", "내부", True), "내부 피인용")
        self.assertEqual(ex.relation_label("특례", "외부", True), "특례")
        self.assertEqual(ex.relation_label("위임", "외부", True), "상위 위임")
        self.assertEqual(ex.relation_label("동반개정이력", "외부", True), "동반개정이력")
        self.assertEqual(ex.relation_label("유사제도", "외부", False, "중"), "유사제도(중)")
        self.assertEqual(ex.other_text("건축법", 11, 0, "제1항", "", None), "건축법 제11조제1항")
        self.assertEqual(ex.other_text("건축법", None, 0, None, "", None), "건축법")  # 법령 단위
        self.assertEqual(ex.other_text(None, None, 0, None, "「문화재보호법」 제5조", "미수록"), "「문화재보호법」 제5조 ※미수록")
        self.assertEqual(ex.other_text("건축법 시행령", 5, 0, "", "", "약칭 추정"), "건축법 시행령 제5조 ※추정")

    def test_sheet_names_follow_old_rule(self):
        self.assertEqual(ex.sheet_name("주민등록법", None, 2), "2.주민등록법")
        long = "공공기관의 운영에 관한 법률 시행령 아주 긴 이름입니다"
        self.assertEqual(ex.sheet_name(long, None, 3), "3.시행령")
        self.assertEqual(ex.sheet_name(long, "공공기관운영법 시행령", 3), "3.공공기관운영법 시행령")
        self.assertEqual(ex.kind_no("공공차관의도입및관리에관한법률시행령", "law"), 3)
        self.assertEqual(ex.kind_no("주민등록법 시행규칙", "law"), 4)

    def test_card_rows_fold_ordinances_and_order(self):
        rels = [rel(),
                rel(type="인용", incoming=True, o_name="서울특별시 중구 주민등록 조례", o_source="ordin", o_authority="서울특별시 중구"),
                rel(type="인용", incoming=True, o_name="부산광역시 주민등록 조례", o_source="ordin", o_authority="부산광역시"),
                rel(type="인용", incoming=True, o_name="주민등록법 시행령", o_authority="행정안전부", o_jo=3, o_part="")]
        main, ordin = ex.card_rows(rels, fold_ordin=True)
        self.assertEqual([r[4] for r in main], ["피인용", "인용", "자치법규"])  # 피인용이 먼저, 접은 줄은 끝
        self.assertEqual(main[-1][3:], ("자치법규 2건 ('자치법규' 시트)", "자치법규", "2개 지자체"))
        self.assertEqual(len(ordin), 2)
        nums, _ = ex.card_rows([rel(o_jo=24), rel(o_jo=7)], fold_ordin=True)
        self.assertEqual([r[3].split()[-1].split("(")[0] for r in nums], ["제7조", "제24조"])  # 숫자 순
        main2, ordin2 = ex.card_rows(rels, fold_ordin=False)
        self.assertEqual((len(main2), len(ordin2)), (4, 0))

    def test_same_target_rows_are_merged(self):
        # 위임과 그 역방향 인용, 같은 조문의 여러 항·호 인용은 한 줄로
        rels = [rel(type="위임", o_name="주민등록법 시행령", o_jo=2, o_part=""),
                rel(type="인용", incoming=True, o_name="주민등록법 시행령", o_jo=2, o_part="제1항"),
                rel(o_name="공직선거법", o_jo=15, o_part="제1항제1호", incoming=True),
                rel(o_name="공직선거법", o_jo=15, o_part="제2항제1호", incoming=True)]
        main, _ = ex.card_rows(rels, fold_ordin=True)
        self.assertEqual([(r[3], r[4]) for r in main],
                         [("공직선거법 제15조(제1항제1호, 제2항제1호)", "피인용"),
                          ("주민등록법 시행령 제2조(제1항)", "피인용·위임")])

    def test_whole_law_relations_come_first(self):
        # 조문 정보 없이 법령 단위로 걸린 관계(상위 법령이 조례에 위임)는 맨 위 '법령 전체' 묶음
        rels = [rel(), rel(article_key="", jo=None, title="", type="위임", incoming=True, whole=True,
                        o_name="건축법", o_authority="국토교통부", o_jo=11, o_part="")]
        main, _ = ex.card_rows(rels, fold_ordin=True)
        self.assertEqual([(r[1], r[3], r[4]) for r in main][0], ("법령 전체", "건축법 제11조", "상위 위임"))

    @unittest.skipUnless(importlib.util.find_spec("xlsxwriter"), "xlsxwriter 없음")
    def test_write_sheet_merges_article_cells(self):
        import xlsxwriter
        rows, _ = ex.card_rows([rel(), rel(o_name="출입국관리법", o_jo=31, o_part="")], fold_ordin=True)
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "t.xlsx"
            wb = xlsxwriter.Workbook(str(path))
            ex.write_sheet(wb, "2.주민등록법", "주민등록법", rows)
            wb.close()
            self.assertGreater(path.stat().st_size, 3000)


if __name__ == "__main__":
    unittest.main()
