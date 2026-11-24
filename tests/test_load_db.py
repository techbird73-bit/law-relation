# DB 적재용 행 변환(날짜, 구조 골격, 부칙 열쇠 중복 처리, 현행·연혁 판정)을 검증하는 테스트
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import load_db  # noqa: E402

PARSED = {
    "law": {"법령ID": "001656", "MST": "280000", "법령명": "지방자치법", "약칭": "", "법종구분": "법률",
            "소관부처": "행정안전부", "공포일자": "20260414", "시행일자": "20261215"},
    "articles": [{
        "article_key": "001500", "조": 15, "가지": 0, "제목": "", "위치": "제1장 총강", "본문": "제15조 머리\n1. 외교",
        "구조": [{"항": None, "내용": "", "줄": None, "호": [{"호": "1.", "내용": "1. 외교", "줄": 1, "목": []}]}],
        "삭제": False, "시행일자": "", "참고": "", "content_hash": "h1",
    }],
    "addenda": [
        {"공포일자": "20260414", "공포번호": "21544", "내용": "부칙 가"},
        {"공포일자": "20260414", "공포번호": "21544", "내용": "부칙 나"},
    ],
}


class LoadDbTest(unittest.TestCase):
    def test_to_date(self):
        self.assertEqual(load_db.to_date("20260414"), date(2026, 4, 14))
        self.assertIsNone(load_db.to_date(""))
        self.assertIsNone(load_db.to_date("00000000"))

    def test_law_row_status(self):
        # 시행일자(2026-12-15)가 오늘 뒤여도 현행 목록에서 온 판은 현행이다(단계 시행 법령)
        row = load_db.law_row("law", PARSED)
        self.assertEqual((row["status"], row["short_name"]), ("현행", None))
        self.assertEqual(row["raw_path"], "law/001656/280000.xml.gz")

    def test_eflaw_row_is_pending(self):
        row = load_db.law_row("eflaw", {**PARSED, "law": {**PARSED["law"], "MST": "280000_20261215"}}, "시행예정")
        self.assertEqual((row["status"], row["mst"], row["raw_path"]), ("시행예정", "280000_20261215", "eflaw/001656/280000_20261215.xml.gz"))

    def test_change_type(self):
        self.assertIsNone(load_db.law_row("law", PARSED)["change_type"])
        typed = {**PARSED, "law": {**PARSED["law"], "제개정구분": "일부개정"}}
        self.assertEqual(load_db.law_row("law", typed)["change_type"], "일부개정")

    def test_old_admrul_version_is_history(self):
        old = {**PARSED, "law": {**PARSED["law"], "현행여부": "N"}}
        self.assertEqual(load_db.law_row("admrul", old)["status"], "연혁")

    def test_skeleton_drops_text_keeps_line_numbers(self):
        sk = load_db.skeleton(PARSED["articles"][0]["구조"])
        self.assertEqual(sk, [{"항": None, "줄": None, "호": [{"호": "1.", "줄": 1, "목": []}]}])

    def test_article_rows_and_addendum_keys(self):
        rows = load_db.article_rows(7, PARSED)
        self.assertEqual(len(rows[0]), len(load_db.ARTICLE_COLS))
        self.assertEqual([r[1] for r in rows], ["001500", "add:20260414:21544", "add:20260414:21544:2"])
        self.assertEqual([r[8] for r in rows], [False, True, True])
        self.assertIsNone(rows[0][4])  # 빈 제목은 NULL


if __name__ == "__main__":
    unittest.main()
