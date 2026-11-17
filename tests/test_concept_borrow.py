# 개념 차용 관계 찾기의 용어 줄기·조문 점수 규칙을 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import concept_borrow as cb  # noqa: E402


class ConceptBorrowTest(unittest.TestCase):
    def test_stems(self):
        self.assertEqual(cb.stems("불송치결정"), ["불송치결정", "불송치"])
        self.assertEqual(cb.stems("공소 제기"), ["공소제기"])

    def test_definition_beats_title_mention(self):
        st = cb.stems("사회복지시설")
        definition = cb.score_article(st, "정의", '"사회복지시설"이란 사회복지사업을 할 목적으로 설치된 시설을 말한다.')
        mention = cb.score_article(st, "사회복지시설 업무의 전자화", "사회복지시설의 업무를 전자화한다.")
        self.assertGreater(definition, mention)

    def test_title_start_beats_title_contains(self):
        st = cb.stems("불기소처분")
        self.assertGreater(cb.score_article(st, "불기소처분의 통지", ""), cb.score_article(st, "고소인 불기소처분 통지", ""))

    def test_admrul_source_uses_own_files_and_prompt(self):
        try:
            cb.set_source("admrul")
            self.assertTrue(cb.TERMS.name.endswith("_admrul.jsonl"))
            self.assertIn("다른 행정규칙", cb.system_prompt())
        finally:
            cb.SOURCE, cb.TERMS, cb.STATE = "law", cb.OUT_DIR / "concept_terms.jsonl", cb.OUT_DIR / "batches_concept.json"
        self.assertEqual(cb.system_prompt(), cb.SYSTEM)


if __name__ == "__main__":
    unittest.main()
