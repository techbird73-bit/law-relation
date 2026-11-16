# 판정 스크립트의 모델별 요청 설정·입력 문구·Opus 대비 성적 계산(단독·거르기 방식)을 API 호출 없이 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import judge_similar as js  # noqa: E402


def j(t, g=""):
    return {"유형": t, "필요도": g, "근거": ""}


class JudgeSimilarTest(unittest.TestCase):
    def test_request_params(self):
        h = js.request_params("claude-haiku-5-5", "x")
        s = js.request_params("claude-sonnet-5-5", "x")
        o = js.request_params("claude-opus-5-5", "x")
        self.assertEqual(h["thinking"], {"type": "disabled"})
        self.assertEqual(s["thinking"], {"type": "between_tools"})
        self.assertNotIn("thinking", o)  # Opus 5.5는 생각을 끌 수 없다
        self.assertEqual(o["output_config"]["format"]["type"], "json_schema")
        self.assertEqual(o["output_config"]["effort"], "low")
        # v2 지침: 흔한 조항을 하로 보도록 적었고, 시험 표본 쌍을 예시로 쓰지 않는다
        v2 = js.request_params("claude-haiku-5-5", "x", "v2")["system"]
        self.assertIn("출연금", v2)
        for leaked in ("나무의사", "수의사", "고엽제", "재향군인회", "지뢰", "디지털융합의약품"):
            self.assertNotIn(leaked, v2)
        self.assertTrue(str(js.out_path("claude-haiku-5-5", "v2")).endswith("test_claude-haiku-5-5_v2.jsonl"))

    def test_user_text(self):
        a = {"law": "식품위생법", "jo": "제81조", "title": "(청문)", "text": "영업허가 취소 시 청문"}
        b = {"law": "공중위생관리법", "jo": "제12조", "title": "(청문)", "text": "영업정지 시 청문"}
        t = js.user_text(a, [b])
        self.assertIn("[기준 조문] 「식품위생법」 제81조 (청문)", t)
        self.assertIn("[후보 1] 「공중위생관리법」 제12조", t)

    def test_compare_and_screening(self):
        ref = {("r1", 1): j("유사제도", "중"), ("r1", 2): j("관계없음"), ("r2", 1): j("유사규정", "하"), ("r2", 2): j("유사제도", "상")}
        son = {("r1", 1): j("유사제도", "중"), ("r1", 2): j("유사제도", "하"), ("r2", 1): j("유사규정", "하"), ("r2", 2): j("유사제도", "중")}
        hai = {("r1", 1): j("유사제도", "하"), ("r1", 2): j("관계없음"), ("r2", 1): j("관계없음"), ("r2", 2): j("유사제도", "상")}
        alone = js.compare(ref, son)
        self.assertEqual((alone["재현율"], alone["정밀도"]), (1.0, 0.75))
        self.assertEqual((alone["필요도 일치"], alone["필요도 한 단계 안"]), (0.667, 1.0))
        piped = js.compare(ref, son, screen=hai)  # Haiku가 버린 r2-1은 놓침, r1-2는 걸러져 오탐이 사라짐
        self.assertEqual((piped["재현율"], piped["정밀도"]), (0.667, 1.0))


if __name__ == "__main__":
    unittest.main()
