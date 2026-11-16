# 위임 링크를 우리 조문에 잇는 로직(중복 제거, 없는 조문, 인용 링크는 대조용으로만)을 검증하는 테스트
import sys
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_delegations as bd  # noqa: E402


def doc(mst, lid, name, keys):
    return {"law": {"MST": mst, "법령ID": lid, "법령명": name}, "articles": [{"article_key": k} for k in keys]}


def link(jo, part, kind, mst, name, djo, text):
    tag = "위임자치법규" if kind == "위임자치법규" else "위임법령"
    head = "" if tag == "위임자치법규" else f"<위임법령일련번호>{mst}</위임법령일련번호><위임법령제목>{name}</위임법령제목>"
    inner = (f"<{tag}일련번호>{mst}</{tag}일련번호><{tag}제목>{name}</{tag}제목>" if tag == "위임자치법규"
             else f"<위임법령조문번호>{djo}</위임법령조문번호>")
    return (f"<위임조문정보><조정보><조문번호>{jo}</조문번호></조정보><위임정보><위임구분>{kind}</위임구분>{head}"
            f"<{tag}조문정보>{inner}<링크텍스트>{text}</링크텍스트><라인텍스트>문장</라인텍스트>"
            f"<조항호목>제{jo}조{part}</조항호목></{tag}조문정보></위임정보></위임조문정보>")


RAW = ("<lsDelegated><법령><법령정보><법령일련번호>10</법령일련번호><법령명>가법</법령명><법령ID>A</법령ID></법령정보>"
       + link(3, "제2항", "시행령", "20", "가법 시행령", 2, "대통령령")
       + link(3, "제2항", "시행령", "20", "가법 시행령", 2, "정하는")      # 같은 대상 → 하나로
       + link(3, "제1항", "시행령", "20", "가법 시행령", 9, "대통령령")    # 시행령에 없는 조문
       + link(3, "", "인용법령", "999", "나법", 5, "제5조")                 # 대조용
       + link(7, "", "시행령", "20", "가법 시행령", 2, "대통령령")          # 상위 조문 없음
       + link(3, "", "위임자치법규", "77", "어느시 조례", None, "조례로")   # 개발 세트 밖
       + "</법령></lsDelegated>")


class BuildTest(unittest.TestCase):
    def test_build(self):
        docs = [("law", doc("10", "A", "가법", ["000300"])), ("law", doc("20", "B", "가법 시행령", ["000200"])),
                ("law", doc("30", "C", "나법", ["000500"]))]
        stats = Counter()
        rows, cites = bd.build([RAW], docs, stats, Counter())
        self.assertEqual([(r["src"], r["src_part"], r["dst"], r["dst_key"]) for r in rows],
                         [(["law", "10", "000300"], "제2항", ["law", "20"], "000200"),
                          (["law", "10", "000300"], "제1항", ["law", "20"], None)])
        self.assertEqual(rows[0]["dst_text"], "「가법 시행령」 제2조")
        self.assertEqual(cites, [("10", "000300", "30", "000500", "나법")])  # 옛 MST(999)라도 이름으로 찾는다
        self.assertEqual((stats["상위 조문 없음"], stats["하위 조문 없음"], stats["하위 자치법규가 개발 세트 밖"]), (1, 1, 1))


if __name__ == "__main__":
    unittest.main()
