# 부칙 개칭 문장에서 별칭표를 만드는 규칙(build_aliases.py)을 확인하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_aliases as ba  # noqa: E402


def law(name, lid, addenda=()):
    return {"law": {"법령명": name, "법령ID": lid}, "addenda": [{"공포일자": "20260101", "내용": t} for t in addenda]}


def swap(head, a, b):
    return f'부칙({head}) <제1호>\n제2조(다른 법률의 개정) ① 갑법 일부를 다음과 같이 개정한다.\n제1조 중 "「{a}」"을 "「{b}」"으로 한다.'


class RenamesTest(unittest.TestCase):
    def test_only_when_issuing_law_is_new_name(self):
        self.assertEqual(ba.renames(swap("새법", "옛법", "새법"), "갑법"), [("옛법", "새법")])
        # 다른 법이 인용을 바꾼 것은 개칭이 아니다
        self.assertEqual(ba.renames(swap("딴법", "옛법", "새법"), "갑법"), [])

    def test_decree_addenda_and_own_addenda(self):
        self.assertEqual(ba.renames(swap("새법 시행령", "옛법", "새법"), "갑법"), [("옛법", "새법")])
        own = '부칙 <제1호>\n제1조 중 "「옛법」"을 "「새법」"으로 한다.'
        self.assertEqual(ba.renames(own, "새법 시행령"), [("옛법", "새법")])

    def test_same_level_only(self):
        self.assertEqual(ba.renames(swap("새법", "옛법 시행령", "새법"), "갑법"), [])


class BuildTest(unittest.TestCase):
    def test_chain_dominance_split_and_decree(self):
        docs = [
            law("새법", "1", [swap("중간법", "옛법", "중간법"), swap("새법", "중간법", "새법")]),
            law("새법 시행령", "2"),
            law("큰법", "3", [swap("큰법", "쏠린법", "큰법")] * 5),
            law("작은법", "4", [swap("작은법", "쏠린법", "작은법")]),
            law("가법", "5", [swap("가법", "나뉜법", "가법")]),
            law("나법", "6", [swap("나법", "나뉜법", "나법")]),
            law("남은법", "7", [swap("다른법", "남은법", "다른법")]),
            law("다른법", "8"),
            law("남은법 시행령", "9"),
            law("다른법 시행령", "10"),
        ]
        good, split = ba.build(docs)
        got = {a["옛 이름"]: a["현행 이름"] for a in good}
        self.assertEqual(got["옛법"], "새법")             # 사슬
        self.assertEqual(got["중간법"], "새법")
        self.assertEqual(got["옛법 시행령"], "새법 시행령")  # 법률 개칭에서 따름
        self.assertEqual(got["쏠린법"], "큰법")           # 5:1 쏠림
        self.assertEqual([s["옛 이름"] for s in split], ["나뉜법"])
        self.assertNotIn("남은법", got)                   # 지금도 현행인 이름은 별칭이 아니다
        self.assertNotIn("남은법 시행령", got)


if __name__ == "__main__":
    unittest.main()
