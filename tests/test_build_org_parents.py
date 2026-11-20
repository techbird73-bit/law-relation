# 소관부처코드로 '기관 → 상위 부처'를 묶는 규칙(build_org_parents.py)을 확인하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "pipeline"))
import build_org_parents as bo  # noqa: E402


class BuildTest(unittest.TestCase):
    def test_parent_by_main_code(self):
        rows = [("law", "국토교통부", "1613000")] * 50 + [("law", "국토교통부", "1482000")]  # 잘못 붙은 코드 하나
        rows += [("law", "기후에너지환경부", "1482000")] * 30
        rows += [("admrul", "국립환경과학원", "1482000")] * 5 + [("admrul", "국토지리정보원", "1613000")] * 3
        rows += [("admrul", "", "1613000"), ("admrul", "2026-03-03", "1613000")]
        got = bo.build(rows, {"국토교통부": 1500, "기후에너지환경부": 1300})
        self.assertEqual(got, {"국립환경과학원": "기후에너지환경부", "국토지리정보원": "국토교통부"})


if __name__ == "__main__":
    unittest.main()
