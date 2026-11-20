# 감시기(watch.py)가 갱신 지연·응답 이상·AI 사용액을 문제로 잡는지 확인하는 테스트
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import watch  # noqa: E402

NOW = datetime(2026, 11, 21, 0, 0, tzinfo=timezone.utc)
OK = [("첫 화면", 200, 0.5, "")]


class JudgeTest(unittest.TestCase):
    def test_all_good(self):
        self.assertEqual(watch.judge(NOW, NOW - timedelta(hours=10), 1.0, OK), [])

    def test_stale_update(self):
        p = watch.judge(NOW, NOW - timedelta(hours=40), 1.0, OK)
        self.assertEqual(len(p), 1)
        self.assertIn("40시간", p[0])

    def test_no_record(self):
        self.assertEqual(len(watch.judge(NOW, None, 0, OK)), 1)

    def test_bad_or_slow_page(self):
        p = watch.judge(NOW, NOW, 0, [("a", 500, 1, ""), ("b", None, 30, "TimeoutError"), ("c", 200, 12, "")])
        self.assertEqual(len(p), 3)
        self.assertIn("TimeoutError", p[1])

    def test_ai_spend_near_cap(self):
        self.assertEqual(watch.judge(NOW, NOW, 15.9, OK), [])
        self.assertEqual(len(watch.judge(NOW, NOW, 16.0, OK)), 1)


if __name__ == "__main__":
    unittest.main()
