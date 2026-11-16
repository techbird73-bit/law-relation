# 제도 이름 붙이기의 제목 대조 검사(묶음 번호 어긋남 잡기)·묶음 문구·결과 해석을 API 호출 없이 검증하는 테스트
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import label_institutions as li  # noqa: E402


def art(title, text="본문"):
    return {"law": "전자문서 및 전자거래 기본법", "jo": "제6조", "title": f"({title})" if title else "", "text": text}


class LabelInstitutionsTest(unittest.TestCase):
    def test_title_ok(self):
        self.assertTrue(li.title_ok("송신ㆍ수신의 시기 및 장소", "송신·수신의 시기 및 장소"))
        self.assertTrue(li.title_ok("송신ㆍ수신의 시기 및 장소", "송신ㆍ수신의 시기"))  # 줄여 옮겨도 맞다
        self.assertFalse(li.title_ok("송신ㆍ수신의 시기 및 장소", "용역대가의 기준"))   # 시험에서 본 어긋남
        self.assertTrue(li.title_ok("", "(제목 없음)"))

    def test_chunk_text(self):
        t = li.chunk_text([("k1", art("송신ㆍ수신의 시기 및 장소")), ("k2", art(""))])
        self.assertIn("[1] 「전자문서 및 전자거래 기본법」 제6조 (송신ㆍ수신의 시기 및 장소)", t)
        self.assertIn("[2] 「전자문서 및 전자거래 기본법」 제6조 (제목 없음)", t)

    def test_parse_labels_catches_shift(self):
        items = [("a", art("송신ㆍ수신의 시기 및 장소")), ("b", art("용역대가의 기준")), ("c", art("표준화"))]
        out = json.dumps({"라벨": [
            {"번호": 1, "제목": "용역대가의 기준", "제도": "용역대가 고시"},     # 번호가 하나 밀림 → 다시 묻기
            {"번호": 2, "제목": "용역대가의 기준", "제도": "용역대가 고시"},
            {"번호": 3, "제목": "표준화", "제도": "표준화"}]}, ensure_ascii=False)
        good, retry = li.parse_labels(items, out)
        self.assertEqual(good, {"b": "용역대가 고시", "c": "표준화"})
        self.assertEqual(retry, ["a"])
        self.assertEqual(li.parse_labels(items, "깨진 응답")[1], ["a", "b", "c"])
        # 하나씩 다시 물을 때는 제목을 바꿔 옮겨도 받아들인다
        one = json.dumps({"라벨": [{"번호": 1, "제목": "송수신 시점", "제도": "전자문서 송수신 시기"}]}, ensure_ascii=False)
        self.assertEqual(li.parse_labels(items[:1], one, check_title=False), ({"a": "전자문서 송수신 시기"}, []))


if __name__ == "__main__":
    unittest.main()
