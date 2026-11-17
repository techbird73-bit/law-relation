# 본 판정 스크립트의 부처 범위 고르기·재사용 열쇠·판정 결과 검사(번호·법령명 어긋남)·적재 대상 거르기를 API 호출 없이 검증하는 테스트
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import judge_batch as jb  # noqa: E402


def cand(src, mst, key="000100", sim=0.8):
    return {"key": [src, mst, key, "법", "제목"], "본문": sim}


class JudgeBatchTest(unittest.TestCase):
    def test_select_pairs_by_authority(self):
        auth = {"M1": "행정안전부", "M2": "법무부", "M3": "행정안전부"}
        rows = [{"src": ["law", "M1", "000100"], "cands": [cand("law", "M2"), cand("admrul", "A1")]},   # 원이 행안부 → 전부
                {"src": ["law", "M2", "000200"], "cands": [cand("law", "M3"), cand("law", "M2", "000300")]},  # 행안부 후보만
                {"src": ["law", "M2", "000400"], "cands": [cand("law", "M2", "000500")]}]                # 관련 없음
        got = [(s[1], [c["key"][1] for c in cs]) for s, cs in jb.select_pairs(rows, "행정안전부", auth)]
        self.assertEqual(got, [("M1", ["M2", "A1"]), ("M2", ["M3"])])

    def test_judge_key_order_free(self):
        self.assertEqual(jb.judge_key("a", "b"), jb.judge_key("b", "a"))
        self.assertNotEqual(jb.judge_key("a", "b"), jb.judge_key("a", "b", prompt="other"))

    def test_parse_result_checks_number_and_law_name(self):
        arts = {("law", "S", "1"): {"law": "주민등록법"}, ("law", "A", "1"): {"law": "출입국관리법"},
                ("law", "B", "1"): {"law": "건축법"}}
        req = {"src": ["law", "S", "1"], "cands": [{"key": ["law", "A", "1"], "본문": 0.8}, {"key": ["law", "B", "1"], "본문": 0.7}]}
        out = json.dumps({"판정": [
            {"후보": 1, "후보법령": "출입국관리법", "유형": "유사제도", "필요도": "중", "근거": "등록 신고"},
            {"후보": 2, "후보법령": "출입국관리법", "유형": "관계없음", "필요도": "", "근거": ""}]}, ensure_ascii=False)  # 2번 어긋남
        good, retry = jb.parse_result(req, arts, out)
        self.assertEqual([i for i, _ in good], [0])
        self.assertEqual(retry, [1])
        self.assertEqual(jb.parse_result(req, arts, "깨짐")[1], [0, 1])
        # 하나씩 다시 물을 때는 법령명 검사를 하지 않는다
        single = {"src": req["src"], "cands": req["cands"][1:]}
        one = json.dumps({"판정": [{"후보": 1, "후보법령": "건축", "유형": "관계없음", "필요도": "", "근거": ""}]}, ensure_ascii=False)
        self.assertEqual(len(jb.parse_result(single, arts, one, check_names=False)[0]), 1)

    def test_relation_rows_skip_unrelated(self):
        cache = {"k1": {"result": {"유형": "유사제도", "필요도": "중", "근거": "x"}},
                 "k2": {"result": {"유형": "관계없음", "필요도": "", "근거": ""}}}
        self.assertEqual(len(list(jb.relation_rows(cache))), 1)


    def test_no_nul(self):
        self.assertEqual(jb.no_nul(json.dumps({"근거": "가\x00나"}, ensure_ascii=False)), '{"근거": "가나"}')
        self.assertEqual(jb.no_nul("가\x00나"), "가나")
        self.assertIsNone(jb.no_nul(None))

if __name__ == "__main__":
    unittest.main()
