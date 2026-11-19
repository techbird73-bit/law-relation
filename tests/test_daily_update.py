# 매일 증분 갱신의 할 일 정하기(새 판·물러난 판·연혁)와 안전 장치를 시험한다
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))

import daily_update as du  # noqa: E402


def law(sid, mst):
    return {"법령ID": sid, "법령일련번호": mst}


def adm(sid, mst, state="현행"):
    return {"행정규칙ID": sid, "행정규칙일련번호": mst, "현행연혁구분": state}


class PlanTest(unittest.TestCase):
    def test_amended_law(self):
        # 법령 A가 개정돼 MST 10 → 11, B는 그대로, C는 폐지, D는 새로 생김
        items = [law("A", "11"), law("B", "20"), law("D", "40")]
        db = [(1, "A", "10", "현행"), (2, "B", "20", "현행"), (3, "C", "30", "현행")]
        p = du.plan("law", items, db)
        self.assertEqual([i["법령일련번호"] for i in p["insert"]], ["11", "40"])
        self.assertEqual(sorted(p["delete"]), [1, 3])
        self.assertEqual(p["to_history"], [])
        self.assertEqual(p["retired"], {1: "A", 3: "C"})

    def test_admrul_old_version_stays_as_history(self):
        # 행정규칙은 옛 판이 목록에 '연혁'으로 남는다 → 지우지 않고 상태만 바꾼다
        items = [adm("A", "10", "연혁"), adm("A", "11"), adm("B", "20", "연혁")]
        db = [(1, "A", "10", "현행"), (2, "B", "20", "연혁")]
        p = du.plan("admrul", items, db)
        self.assertEqual([i["행정규칙일련번호"] for i in p["insert"]], ["11"])
        self.assertEqual(p["delete"], [])
        self.assertEqual(p["to_history"], [1])
        self.assertEqual(p["retired"], {1: "A"})
        self.assertEqual(du.list_status("admrul", items[1]), "현행")

    def test_unfetched_body_keeps_old_version(self):
        items = [law("A", "11"), law("B", "21")]
        db = [(1, "A", "10", "현행"), (2, "B", "20", "현행")]
        p = du.plan("law", items, db)
        du.drop_unfetched(p, "law", [p["insert"][0]], db)  # A의 새 판 본문을 못 받았다
        self.assertEqual([i["법령일련번호"] for i in p["insert"]], ["21"])
        self.assertEqual(p["delete"], [2])
        self.assertEqual(p["retired"], {2: "B"})

    def test_mass_disappearance_stops(self):
        db = [(i, f"S{i}", str(i), "현행") for i in range(1000)]
        items = [law(f"S{i}", str(i)) for i in range(900)]  # 목록이 100건 덜 왔다
        p = du.plan("law", items, db)
        with self.assertRaises(SystemExit):
            du.check_sane("law", p, 1000)

    def test_amendments_do_not_count_as_loss(self):
        db = [(i, f"S{i}", str(i), "현행") for i in range(1000)]
        items = [law(f"S{i}", str(i + 5000)) for i in range(1000)]  # 모두 개정(극단): 순감소 0
        du.check_sane("law", du.plan("law", items, db), 1000)


if __name__ == "__main__":
    unittest.main()
