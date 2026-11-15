# 개발 세트 추출이 고정 시드로 재현되고, 드문 종류와 시도마다 최소 1개씩 들어가는지 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import make_devset  # noqa: E402

ADMRUL = [{"행정규칙ID": str(n), "행정규칙종류": "고시"} for n in range(100)] + \
         [{"행정규칙ID": "x1", "행정규칙종류": "지침"}]
ORGS = ["서울특별시"] + [f"서울특별시 {n}구" for n in range(25)] + ["세종특별자치시"]
ORDIN = [{"자치법규ID": f"{o}-{k}", "지자체기관명": o} for o in ORGS for k in range(3)]


class MakeDevsetTest(unittest.TestCase):
    def test_admrul_rate_rare_kind_and_reproducible(self):
        a = make_devset.sample_admrul(ADMRUL, 0.1, 1)
        self.assertEqual(len(a), 10 + 1)
        self.assertIn("x1", a)  # 1건뿐인 종류도 들어간다
        self.assertEqual(a, make_devset.sample_admrul(list(reversed(ADMRUL)), 0.1, 1))
        self.assertNotEqual(a, make_devset.sample_admrul(ADMRUL, 0.1, 2))

    def test_admrul_versions_counted_once(self):
        items = [{"행정규칙ID": "1", "행정규칙종류": "고시"}] * 5
        self.assertEqual(make_devset.sample_admrul(items, 0.1, 1), ["1"])

    def test_sido(self):
        self.assertEqual(make_devset.sido("강원특별자치도 평창군"), "강원특별자치도")
        self.assertEqual(make_devset.sido("세종특별자치시"), "세종특별자치시")
        # 교육청과 통합·개칭 전 기관은 해당 시도 묶음에 들어간다
        self.assertEqual(make_devset.sido("경기도교육청"), "경기도")
        self.assertEqual(make_devset.sido("(구)광주광역시교육청"), "전남광주통합특별시")
        self.assertEqual(make_devset.sido("제주도교육청"), "제주특별자치도")

    def test_ordin_whole_orgs_per_sido(self):
        orgs, ids = make_devset.sample_ordin(ORDIN, 0.1, 1)
        self.assertEqual(len(orgs), 3 + 1)  # 서울 26곳 중 3곳(올림) + 세종 1곳
        self.assertIn("세종특별자치시", orgs)
        self.assertEqual(len(ids), len(orgs) * 3)  # 고른 지자체의 자치법규는 모두 들어간다
        self.assertTrue(all(i.rsplit("-", 1)[0] in orgs for i in ids))


if __name__ == "__main__":
    unittest.main()
