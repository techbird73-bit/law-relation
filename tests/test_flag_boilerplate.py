# 기관 자체 운영 조항 판별의 대상 고르기·응답 해석·요청 꼴을 검증하는 테스트
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import flag_boilerplate as fb  # noqa: E402


def judged(k, src, dst, kind="유사제도", nec="중"):
    return {"judge_key": k, "src": src, "dst": dst, "result": {"유형": kind, "필요도": nec, "근거": ""}}


class FlagBoilerplateTest(unittest.TestCase):
    def test_targets_only_high_and_mid_in_scope(self):
        cache = {"a": judged("a", ["law", "1", "000100"], ["law", "2", "000100"], nec="상"),
                 "b": judged("b", ["law", "1", "000100"], ["law", "3", "000100"], nec="하"),
                 "c": judged("c", ["law", "1", "000100"], ["law", "4", "000100"], kind="관계없음", nec=""),
                 "d": judged("d", ["law", "9", "000100"], ["law", "2", "000100"])}
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)
            (p / "requests_t.jsonl").write_text(json.dumps({"src": ["law", "1", "000100"], "cands": [
                {"key": ["law", k, "000100"]} for k in "234"]}) + "\n", encoding="utf-8")
            with mock.patch.object(fb.jb, "OUT_DIR", p):
                self.assertEqual([v["judge_key"] for v in fb.targets(cache, "t")], ["a"])

    def test_recheck_must_agree(self):
        lines = [{"judge_key": "a", "version": fb.VERSION, "flag": True, "근거": ""},
                 {"judge_key": "a", "version": fb.RECHECK_VERSION, "flag": False, "근거": ""},
                 {"judge_key": "b", "version": fb.VERSION, "flag": True, "근거": ""},
                 {"judge_key": "b", "version": fb.RECHECK_VERSION, "flag": True, "근거": ""},
                 {"judge_key": "c", "version": fb.VERSION, "flag": False, "근거": ""}]
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "b.jsonl"
            p.write_text("".join(json.dumps(x) + "\n" for x in lines), encoding="utf-8")
            with mock.patch.object(fb, "OUT", p):
                self.assertEqual({k: v["flag"] for k, v in fb.read_out().items()}, {"a": False, "b": True, "c": False})
        self.assertEqual(list(fb.SCHEMA_RECHECK["properties"]), ["근거", "기관자체조항"])  # 근거를 먼저 쓴다

    def test_parse(self):
        self.assertEqual(fb.parse('{"기관자체조항": true, "근거": "직제"}'), (True, "직제"))
        self.assertIsNone(fb.parse("깨진 응답"))

    def test_params_use_haiku_without_thinking(self):
        p = fb.params("본문")
        self.assertEqual((p["model"], p["thinking"]["type"]), ("claude-haiku-5-5", "disabled"))
        self.assertEqual(p["output_config"]["format"]["schema"], fb.SCHEMA)


if __name__ == "__main__":
    unittest.main()
