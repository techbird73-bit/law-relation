# 유사제도 후보 찾기의 일반 조항 판별·체계 열쇠·제외 규칙(같은 체계·이미 이어진 쌍·양쪽 중복)·기준별 집계를 작은 벡터로 검증하는 테스트
import importlib.util
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_similar_candidates as bs  # noqa: E402


@unittest.skipUnless(importlib.util.find_spec("numpy"), "numpy 없음")
class SimilarCandidatesTest(unittest.TestCase):
    def test_general_and_group(self):
        self.assertTrue(bs.is_general("벌칙 적용에서 공무원 의제"))
        self.assertTrue(bs.is_general("양벌규정"))
        self.assertFalse(bs.is_general("청문"))
        self.assertEqual(bs.group_key("law", "주민등록법 시행령"), bs.group_key("law", "주민등록법"))
        self.assertNotEqual(bs.group_key("admrul", "주민등록사무처리지침"), bs.group_key("law", "주민등록법"))

    def test_filter_rules(self):
        import numpy as np
        keys = [["law", "A", "001000", "식품위생법", "청문"],          # 0 원
                ["law", "A2", "000500", "식품위생법 시행령", "청문"],   # 1 같은 체계 → 뺌
                ["law", "B", "001200", "공중위생관리법", "청문"],        # 2 남김
                ["law", "C", "007700", "어느법", "양벌규정"],            # 3 일반 조항 → 뺌
                ["law", "D", "000300", "다른법", "청문 절차"]]           # 4 이미 인용으로 이어짐 → 뺌
        v = np.eye(5, dtype=np.float16)
        v[[1, 2, 3, 4]] = v[0] * 0.9 + 0.1  # 모두 원과 가깝게
        v = (v / np.linalg.norm(v.astype(np.float32), axis=1, keepdims=True)).astype(np.float16)
        sims, idxs = bs.top_neighbors(v[[0, 2]], v, 5)
        kept = bs.filter_candidates([keys[0], keys[2]], keys, sims, idxs, {(("A", "001000"), ("D", "000300"))}, 3)
        self.assertEqual([keys[ci][1] for _, ci in kept[0] if keys[ci][1] != "A"], ["B"])
        # 같은 쌍(A-B)이 B를 원으로 할 때 다시 나오지 않는다
        self.assertNotIn("A", [keys[ci][1] for _, ci in kept[1]])
        # 합집합: 본문 쪽 B, 이름 쪽 B·E → B는 '둘다', E는 '이름'. 같은 체계(A2)는 빠진다
        keys2 = keys + [["law", "E", "000900", "공중위생관리법 아닌 법", "등록사항 신고"]]
        body_side = [[(1.0, 0), (0.95, 1), (0.9, 2)]]
        name_side = [[(0.99, 1), (0.98, 2), (0.97, 5)]]
        got = bs.union_candidates([keys[0]], body_side, name_side, keys2, keys2, set(), 2)[0]
        self.assertEqual([(c["key"][1], c["출처"]) for c in got], [("B", "둘다"), ("E", "이름")])
        self.assertEqual((got[0]["본문"], got[0]["이름"]), (0.9, 0.98))
        stats = bs.count_by_threshold([[(0.9, 1), (0.72, 2)], [(0.6, 3)], []])
        self.assertEqual(stats["유사도 0.70 이상"], {"원 조문": 1, "후보 쌍": 2})
        self.assertEqual(stats["유사도 0.85 이상"], {"원 조문": 1, "후보 쌍": 1})


if __name__ == "__main__":
    unittest.main()
