# 인용 대상 이름 보완(정식 이름 별칭·표기 차이·같은 지자체 줄인 이름)과 못 찾음 표시(조약·미수록)를 검증하는 테스트
import sys
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_relations as br  # noqa: E402


def doc(name, body="", mst=None, authority=""):
    return {"law": {"법령명": name, "MST": mst or name, "소관부처": authority},
            "articles": [{"article_key": "000100", "본문": body, "구조": []},
                         {"article_key": "000300", "본문": "", "구조": []}]}


def run(docs):
    stats = Counter()
    rows = list(br.build(docs, stats, Counter()))
    return rows, stats


class BuildRelationsTest(unittest.TestCase):
    def test_manual_alias_and_spelling_variant(self):
        src = doc("어느 규정", "「헌법」 제3조와 「공공기관 운영에 관한 법률」 제3조에 따라")
        docs = [("admrul", src), ("law", doc("대한민국헌법")), ("law", doc("공공기관의 운영에 관한 법률"))]
        rows, stats = run(docs)
        self.assertEqual([r["dst"] for r in rows], [["law", "대한민국헌법"], ["law", "공공기관의 운영에 관한 법률"]])
        self.assertEqual(stats["이름 보완: 별칭"], 1)
        self.assertEqual(stats["이름 보완: 표기 차이"], 1)

    def test_loose_key_collision_is_not_linked(self):
        # 서로 다른 두 이름이 '의'를 빼면 같아지면 어느 쪽인지 모르므로 잇지 않는다
        src = doc("어느 규정", "「가나 관리 규정」 제3조")
        docs = [("admrul", src), ("admrul", doc("가나의 관리 규정")), ("admrul", doc("가나 관리의 규정"))]
        rows, _ = run(docs)
        self.assertEqual((rows[0]["dst"], rows[0]["dst_note"]), (None, "미수록"))

    def test_same_local_government_short_name(self):
        src = doc("청주시 수도급수 조례 시행규칙", "「수도급수 조례」(이하 “조례”라 한다) 제3조에서 정한 부과금")
        docs = [("ordin", src), ("ordin", doc("청주시 수도급수 조례")), ("ordin", doc("충주시 수도급수 조례"))]
        rows, stats = run(docs)
        self.assertEqual(rows[0]["dst"], ["ordin", "청주시 수도급수 조례"])
        self.assertEqual(stats["이름 보완: 같은 지자체 줄인 이름"], 1)

    def test_inferred_upper_law_is_marked(self):
        # 조례 제1조에서 밝힌 「건축법」으로 정의 없는 "법 제3조"를 잇고 '약칭 추정'으로 표시한다
        src = doc("평택시 건축 조례", "이 조례는 「건축법」에서 위임된 사항을 정한다.")
        src["articles"][1]["본문"] = "법 제3조에 따른 허가"
        rows, stats = run([("ordin", src), ("law", doc("건축법"))])
        r = [x for x in rows if x["granularity"] == "조문"][0]
        self.assertEqual((r["dst"], r["dst_key"], r["dst_note"]), (["law", "건축법"], "000300", "약칭 추정"))
        self.assertEqual(stats["약칭 추정으로 연결"], 1)

    def test_inferred_target_missing_is_unknown_not_unlisted(self):
        # 제1조의 「건축법」으로 "규칙 제6조"를 건축법 시행규칙이라 추정했는데 그런 문서가 없으면 '대상 미상'
        src = doc("평택시 건축 조례", "이 조례는 「건축법」에서 위임된 사항을 정한다.")
        src["articles"][1]["본문"] = "규칙 제6조에 따른 서식"
        rows, stats = run([("ordin", src), ("law", doc("건축법"))])
        r = [x for x in rows if x["granularity"] == "조문"][0]
        self.assertEqual((r["dst"], r["dst_note"]), (None, "대상 미상"))
        self.assertEqual(stats["약칭 추정했으나 대상 없음"], 1)

    def test_treaty_and_unlisted_notes(self):
        src = doc("어느 지침", "「아동의 권리에 관한 협약」에 따라, 「국가 정보보안 기본지침」 제3조, 「어느 기본계획」에 따른")
        rows, _ = run([("admrul", src)])
        # 조약은 법령 단위여도 남기고, 법령 단위로 못 찾은 다른 이름(기본계획 등)은 버린다
        self.assertEqual([(r["granularity"], r["dst_note"]) for r in rows], [("법령", "조약"), ("조문", "미수록")])


if __name__ == "__main__":
    unittest.main()
