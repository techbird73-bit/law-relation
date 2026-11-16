# 부칙 '다른 법률의 개정' 항목 나누기(항 번호·생략·시행 전 개정법률 제외)와 동반개정 쌍 만들기를 실제 부칙 문장으로 검증하는 테스트
import sys
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import build_coamend as bc  # noqa: E402

# 「건축법」 2008.3.21. 부칙 일부(실측)
TEXT = """제12조(다른 법령과의 관계) 생략
제13조(다른 법률의 개정) ① 건설기술관리법 일부를 다음과 같이 개정한다.
제40조 중 "제21조"를 "제25조"로 한다.
② 건축물의분양에관한법률 일부를 다음과 같이 개정한다.
제3조제1항 각 호 외의 부분 중 "건축법 제8조"를 "「건축법」 제11조"로 하고, 같은 항 제1호 중 "건축법 제73조"를 "「건축법」 제84조"로 한다.
제4조제1항제1호 중 "건축법 제16조"를 "「건축법」 제21조"로 한다.
⑤ 법률 제8667호 경제자유구역의지정및운영에관한법률 일부개정법률 일부를 다음과 같이 개정한다.
제11조제1항제37호 중 "동법 제8조"를 "같은 법 제11조"로 한다.
제14조(다른 법령과의 관계) 이 법 시행 당시 다른 법령에서 종전의 「건축법」을 인용한 경우에는 이 법을 인용한 것으로 본다."""


def doc(name, mst, keys, addenda=()):
    return ("law", {"law": {"법령명": name, "MST": mst, "소관부처": ""},
                    "articles": [{"article_key": k, "본문": "", "구조": []} for k in keys],
                    "addenda": [{"공포일자": d, "내용": t} for d, t in addenda]})


class CoamendTest(unittest.TestCase):
    def test_parse_items(self):
        items = bc.parse_items(TEXT)
        self.assertEqual([i["name"] for i in items], ["건설기술관리법", "건축물의분양에관한법률"])  # 시행 전 개정법률은 뺌
        self.assertEqual(len(items[1]["lines"]), 2)
        self.assertTrue(items[1]["lines"][0].startswith("제3조제1항"))

    def test_build_pairs(self):
        docs = [doc("건축법", "B", ["001100"], [("20080321", TEXT)]),
                doc("건축물의 분양에 관한 법률", "S", ["000300", "000400"]),
                doc("건설기술 진흥법", "C", ["004000"])]  # 개칭돼 옛 이름으로는 못 찾는다
        stats = Counter()
        rows = list(bc.build(docs, stats))
        self.assertEqual([(r["src"], r["dst"], r["src_part"], r["dst_part"]) for r in rows],
                         [(["law", "S", "000300"], ["law", "B"], "제1항", "20080321"),
                          (["law", "S", "000400"], ["law", "B"], "제1항제1호", "20080321")])
        self.assertEqual(stats["고친 법령 못 찾음(개칭·폐지)"], 1)

    def test_kind_of_change_line(self):
        g = bc.norm("수산업법")
        self.assertEqual(bc.kind_of('제4조제1항제3호 중 "「수산업법」 제41조"를 "「수산업법」 제40조"로 한다.', g), "인용형")
        self.assertEqual(bc.kind_of('제6조제3항 중 "환경부장관"을 "기후에너지환경부장관"으로 한다.', bc.norm("정부조직법")), "용어형")
        self.assertTrue(bc.kind_of("제8조제2항 각 호를 다음과 같이 한다.", g).startswith("그 밖"))

    def test_amendment_of_this_law_by_other_law_is_skipped(self):
        # 다른 법의 개정 부칙이 이 법을 고친 항목("건축법 일부를…", 나머지 생략)은 그 법 쪽 원본에서 센다
        text = "제10조(다른 법률의 개정) ① 건축법 일부를 다음과 같이 개정한다.\n제10조제2항 중 \"가\"를 \"나\"로 한다.\n② 부터 <23> 까지 생략"
        stats = Counter()
        rows = list(bc.build([doc("건축법", "B", ["001000"], [("20080328", text)])], stats))
        self.assertEqual(rows, [])
        self.assertEqual(stats["다른 법이 이 법을 고친 부칙(그 법 쪽에서 셈)"], 1)


if __name__ == "__main__":
    unittest.main()
