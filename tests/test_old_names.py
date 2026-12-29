# 옛 법령 이름이 남은 조문을 가려내는 규칙(old_names.py)을 확인하는 테스트
import sys
import unittest
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import old_names as on  # noqa: E402


def law(name, *addenda):
    return {"law": {"법령명": name}, "addenda": [{"공포일자": d, "내용": t} for d, t in addenda]}


def swap(head, a, b, when="공포한 날"):
    return f'부칙({head}) <제1호>\n제1조(시행일) 이 법은 {when}부터 시행한다.\n제2조 중 "「{a}」"을 "「{b}」"으로 한다.'


def ref(content, old, new, note="개칭 전 이름", promulgated=date(2025, 1, 1), key="000100"):
    return ("ordin", "1", "가 조례", "조례", "가시", promulgated, key, 1, 0, "목적", content, f"「{old}」 제3조", note, new)


class EffectiveTest(unittest.TestCase):
    def test_forms(self):
        f = lambda t, y="20260519": on.effective(y, f"부칙\n제1조(시행일) 이 법은 {t}부터 시행한다.")
        self.assertEqual(f("공포 후 6개월이 경과한 날"), date(2026, 11, 20))
        self.assertEqual(f("공포 후 1년이 경과한 날"), date(2027, 5, 20))
        self.assertEqual(f("공포후 30일이 경과한 날"), date(2026, 6, 19))
        self.assertEqual(f("공포 후 6개월이 경과한 날", "20250831"), date(2026, 3, 1))
        self.assertEqual(f("2027년 1월 1일"), date(2027, 1, 1))
        self.assertEqual(f("공포한 날"), date(2026, 5, 19))


class RenamedAtTest(unittest.TestCase):
    def test_chain_uses_first_rename_and_ignores_other_goal(self):
        ev = on.rename_events([law("새법", ("20200101", swap("중간법", "옛법", "중간법")), ("20240101", swap("새법", "중간법", "새법"))),
                               law("딴법", ("20100101", swap("딴법", "옛법", "딴법")))])
        self.assertEqual(on.renamed_at(ev, "옛법", "새법"), date(2020, 1, 1))
        self.assertEqual(on.renamed_at(ev, "중간법", "새법"), date(2024, 1, 1))
        self.assertEqual(on.renamed_at(ev, "옛법 시행령", "새법 시행령"), date(2020, 1, 1))
        self.assertEqual(on.renamed_at(ev, "옛법 시행 규칙", "새법 시행규칙"), date(2020, 1, 1))
        self.assertIsNone(on.renamed_at(ev, "모르는법", "새법"))

    def test_body_rename(self):
        self.assertEqual(on.renamed_at(on.rename_events([]), "대한민국 재향경우회법", "대한민국재향경찰회법"), date(2026, 11, 20))


class FindUseTest(unittest.TestCase):
    def test_skips_past_and_quoted(self):
        for t in ("종전의 「옛법」에 따라", "구 「옛법」 제3조", "“「옛법」 제4조”는 “「가시 규칙」”으로 본다", "「옛법」(법률 제1호로 개정되기 전의 것)", "옛법 제3조"):
            self.assertEqual(on.find_use(t, "옛법"), -1, t)

    def test_double_brackets_and_line_break(self):
        self.assertEqual(on.find_use("이 『옛법』 제3조", "옛법"), 2)
        self.assertEqual(on.find_use("이 「옛\n법」 제3조", "옛\n법"), 2)

    def test_real_use_after_skipped_one(self):
        t = "종전의 「옛법」에도 불구하고 「옛법」 제3조에 따른다"
        self.assertEqual(on.find_use(t, "옛법"), t.rindex("「옛법」"))


class MakeRowsTest(unittest.TestCase):
    ev = on.rename_events([law("새법", ("20240101", swap("새법", "옛법", "새법")))])

    def test_amended_after_and_context(self):
        r = on.make_rows([ref("이 조례는 「옛법」\n제3조에 따른다", "옛법", "새법")], self.ev)
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0][10:], ("옛법", "새법", date(2024, 1, 1), True, "이 조례는 「옛법」 제3조에 따른다"))
        self.assertFalse(on.make_rows([ref("「옛법」", "옛법", "새법", promulgated=date(2023, 1, 1))], self.ev)[0][13])

    def test_same_article_once(self):
        two = [ref("「옛법」과 「옛 법」", "옛법", "새법"), ref("「옛법」과 「옛 법」", "옛 법", "새법")]
        self.assertEqual(len(on.make_rows(two, self.ev)), 1)

    def test_broken_name_takes_common_shape(self):
        rows = [ref("「옛\n법」", "옛\n법", "새법", key="tbl:별표:000100"), ref("「옛 법」", "옛 법", "새법"), ref("「옛 법」", "옛 법", "새법", key="000200")]
        self.assertEqual([r[10] for r in on.make_rows(rows, self.ev)], ["옛 법"] * 3)

    def test_unmarked_needs_evidence(self):
        self.assertEqual(len(on.make_rows([ref("「옛법」", "옛법", "새법", note=None)], self.ev)), 1)
        self.assertEqual(on.make_rows([ref("「공공기관 법」", "공공기관 법", "공공기관의 법", note=None)], self.ev), [])
        self.assertEqual(on.make_rows([ref("「새 법」", "새 법", "새법")], self.ev), [])
        # 표시가 있으면 날짜를 몰라도 담되 '개정하고도 남음'으로 보지 않는다
        self.assertEqual(on.make_rows([ref("「헌법」", "헌법", "새법")], self.ev)[0][12:14], (None, False))


if __name__ == "__main__":
    unittest.main()
