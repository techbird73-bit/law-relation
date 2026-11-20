# 월간 재계산(full_recompute.py)이 무엇을 넣고 무엇을 지울지 정하는 규칙과, 개칭 별칭으로 옛 이름을 찾는지 확인하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_relations as br  # noqa: E402
import full_recompute as fr  # noqa: E402


def k(src, dst_law, text="「갑법」 제1조", note=None):
    return fr.key_of((src, None, dst_law, "인용", "외부", "조문", False, "", "", text, note))


class DiffTest(unittest.TestCase):
    def test_same_add_and_safe_delete(self):
        new = {k(1, 10): ["행1"], k(2, 20): ["행2"], k(3, None, note="미수록"): ["행3"]}
        old = {
            k(1, 10): [(101, True, 10)],             # 같음
            k(4, 30): [(104, True, 30)],             # 사라짐, 대상이 현행 → 남김(개칭을 매일 갱신이 옮겨 둔 것일 수 있다)
            k(5, 40): [(105, False, 40)],            # 사라짐, 대상이 현행 아님 → 지움
            k(6, None, note="미수록"): [(106, False, None)],  # 사라짐, 예전 미수록 → 지움
        }
        same, add, gone = fr.diff(new, old)
        self.assertEqual(same, 1)
        self.assertEqual(sorted(r for _, r in add), ["행2", "행3"])
        self.assertEqual(sorted((rid, ok) for _, rid, ok in gone), [(104, False), (105, True), (106, True)])

    def test_duplicates_counted_once_each(self):
        new = {k(1, 10): ["가", "나"]}
        old = {k(1, 10): [(101, True, 10), (102, True, 10), (103, True, 10)]}
        same, add, gone = fr.diff(new, old)
        self.assertEqual((same, len(add), len(gone)), (2, 0, 1))

    def test_empty_string_equals_null(self):
        self.assertEqual(fr.key_of(("", None, "a")), fr.key_of((None, None, "a")))


class RenamedTest(unittest.TestCase):
    def tearDown(self):
        br.RENAMED = {}

    def test_old_name_resolves_only_when_table_has_it(self):
        doc = ("law", {"law": {"법령명": "대한민국재향경찰회법", "약칭": "", "MST": "1", "현행여부": "Y"}, "articles": []})
        index = br.build_index([doc])
        cands, how = br.resolve_variant("대한민국재향경우회법", "law", {"법령명": "x"}, index, {})
        self.assertEqual(cands, [])
        br.RENAMED = {br.norm("대한민국재향경우회법"): ("대한민국재향경찰회법", True)}
        cands, how = br.resolve_variant("대한민국재향경우회법", "law", {"법령명": "x"}, index, {})
        self.assertEqual((cands, how), ([doc], "개칭 별칭"))
        br.RENAMED = {br.norm("대한민국재향경우회법"): ("대한민국재향경찰회법", False)}
        self.assertEqual(br.resolve_variant("대한민국재향경우회법", "law", {"법령명": "x"}, index, {})[1], br.RENAMED_WHOLE)

    def test_build_links_whole_law_for_addenda_alias(self):
        # 부칙에서 얻은 별칭(전부개정일 수 있음)은 조문 번호를 믿지 않고 법령 전체로 잇는다
        new_law = ("law", {"law": {"법령명": "민간임대주택에 관한 특별법", "약칭": "", "MST": "9", "현행여부": "Y"},
                           "articles": [{"article_key": "000200", "본문": "제2조(정의)", "구조": []}]})
        src = ("law", {"law": {"법령명": "갑법", "약칭": "", "MST": "1", "현행여부": "Y"},
                       "articles": [{"article_key": "000100", "본문": "「임대주택법」 제2조에 따른 임대주택", "구조": []}]})
        from collections import Counter
        br.RENAMED = {br.norm("임대주택법"): ("민간임대주택에 관한 특별법", False)}
        rows = list(br.build([new_law, src], Counter(), Counter(), targets=[src]))
        self.assertEqual([(r["dst"], r["dst_key"], r["granularity"], r["dst_note"]) for r in rows],
                         [(["law", "9"], None, "법령", "개칭 전 이름")])
        br.RENAMED = {br.norm("임대주택법"): ("민간임대주택에 관한 특별법", True)}
        rows = list(br.build([new_law, src], Counter(), Counter(), targets=[src]))
        self.assertEqual([(r["dst_key"], r["granularity"]) for r in rows], [("000200", "조문")])


if __name__ == "__main__":
    unittest.main()
