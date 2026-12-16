# 예비 실행 건너뛰기 판단(done_today.already_done)이 같은 날짜 '완료'만 참으로 보는지 확인하는 테스트
import sys
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import done_today  # noqa: E402


class AlreadyDoneTest(unittest.TestCase):
    def test_same_day_done(self):
        self.assertTrue(done_today.already_done({"list_date": "20261122"}, "완료", "20261122"))

    def test_yesterday(self):
        self.assertFalse(done_today.already_done({"list_date": "20261121"}, "완료", "20261122"))

    def test_not_done_or_missing(self):
        self.assertFalse(done_today.already_done({"list_date": "20261122"}, "실패", "20261122"))
        self.assertFalse(done_today.already_done(None, None, "20261122"))


class TooEarlyTest(unittest.TestCase):
    def test_after_midnight_is_too_early(self):
        self.assertTrue(done_today.too_early(datetime(2026, 12, 16, 0, 12)))
        self.assertTrue(done_today.too_early(datetime(2026, 12, 16, 4, 59)))

    def test_morning_runs(self):
        self.assertFalse(done_today.too_early(datetime(2026, 12, 16, 5, 0)))
        self.assertFalse(done_today.too_early(datetime(2026, 12, 16, 6, 0)))
        self.assertFalse(done_today.too_early(datetime(2026, 12, 16, 8, 13)))


if __name__ == "__main__":
    unittest.main()
