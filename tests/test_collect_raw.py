# 원본 수집기(목록 스냅숏, 본문 저장, 이어받기, 인증키 가리기)를 네트워크 없이 검증하는 테스트
import gzip
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import collect_raw  # noqa: E402
import lawapi  # noqa: E402
from storage import LocalStorage  # noqa: E402


def law_item(n):
    return {"법령ID": f"{n:06d}", "법령일련번호": str(1000 + n), "법령명한글": f"법{n}",
            "법령상세링크": f"/DRF/lawService.do?OC=secretkey&target=law&MST={1000 + n}"}


class FakeApi:
    """250건짜리 법령 목록과 본문을 흉내 낸다. fail_msts에 든 본문은 오류 응답을 준다."""

    def __init__(self, total=250, fail_msts=(), empty_msts=()):
        self.items = [law_item(n) for n in range(total)]
        self.fail_msts = set(fail_msts)
        self.empty_msts = set(empty_msts)
        self.page_calls, self.body_calls = [], []

    def fetch_page(self, source, page):
        self.page_calls.append(page)
        return len(self.items), self.items[(page - 1) * 100: page * 100]

    def fetch_body(self, params):
        self.body_calls.append(params["MST"])
        if params["MST"] in self.fail_msts:
            return "<Response><result>사용자 정보 검증에 실패하였습니다.</result></Response>"
        if params["MST"] in self.empty_msts:
            return "<Law>일치하는 법령이 없습니다. 법령명을 확인하여 주십시오.</Law>"
        return f'<법령><기본정보><링크>/DRF/x.do?OC=secretkey&amp;MST={params["MST"]}</링크></기본정보></법령>'


class CollectRawTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.storage = LocalStorage(root / "raw")
        self.state = root / "state"

    def tearDown(self):
        self.tmp.cleanup()

    def test_list_snapshot_strips_links_and_is_reused(self):
        api = FakeApi()
        items = collect_raw.collect_list("law", self.storage, api.fetch_page, "20261114")
        self.assertEqual(len(items), 250)
        self.assertEqual(api.page_calls, [1, 2, 3])
        self.assertNotIn("법령상세링크", items[0])
        raw = gzip.decompress(self.storage.get("list/law/20261114.json.gz")).decode("utf-8")
        self.assertNotIn("secretkey", raw)
        # 같은 날 다시 실행하면 API를 부르지 않고 스냅숏을 쓴다.
        api2 = FakeApi()
        again = collect_raw.collect_list("law", self.storage, api2.fetch_page, "20261114")
        self.assertEqual(len(again), 250)
        self.assertEqual(api2.page_calls, [])

    def test_list_retries_transient_failure(self):
        # 2026-11-20: DNS 오류 한 번으로 매일 갱신이 멈췄다. 한 쪽이 몇 번 실패해도 기다렸다 이어 받는다
        api = FakeApi()
        fails = {"left": 2}
        orig = api.fetch_page

        def flaky(source, page):
            if page == 2 and fails["left"]:
                fails["left"] -= 1
                raise lawapi.LawApiUnavailable("Temporary failure in name resolution")
            return orig(source, page)
        waited = []
        items = collect_raw.collect_list("law", self.storage, flaky, "20261114", sleep=waited.append)
        self.assertEqual(len(items), 250)
        self.assertEqual(waited, [10, 30])

    def test_list_gives_up_after_all_waits(self):
        def down(source, page):
            raise lawapi.LawApiUnavailable("down")
        waited = []
        with self.assertRaises(lawapi.LawApiUnavailable):
            collect_raw.collect_list("law", self.storage, down, "20261114", sleep=waited.append)
        self.assertEqual(waited, list(collect_raw.LIST_RETRY_WAITS))

    def test_list_fetches_pages_in_parallel(self):
        # 여러 쪽을 동시에 받아도 모든 항목을 한 번씩, 쪽 순서대로 모은다
        api = FakeApi(total=550)
        items = collect_raw.collect_list("law", self.storage, api.fetch_page, "20261114", workers=2)
        self.assertEqual(len(items), 550)
        self.assertEqual(sorted(api.page_calls), [1, 2, 3, 4, 5, 6])
        self.assertEqual([lawapi.version_keys("law", i)[1] for i in items],
                         [lawapi.version_keys("law", i)[1] for i in api.items])

    def test_list_resumes_from_checkpoint(self):
        ckpt = {"next_page": 3, "total": 250, "items": [collect_raw.strip_item(law_item(n)) for n in range(200)]}
        self.storage.put("list/law/20261114.partial.json.gz", gzip.compress(json.dumps(ckpt, ensure_ascii=False).encode("utf-8")))
        api = FakeApi()
        items = collect_raw.collect_list("law", self.storage, api.fetch_page, "20261114")
        self.assertEqual(api.page_calls, [3])
        self.assertEqual(len(items), 250)
        self.assertFalse(self.storage.exists("list/law/20261114.partial.json.gz"))

    def test_list_rerun_resumes_where_failed_run_stopped(self):
        # 2026-12-06: 자치법규 목록 1,537쪽에서 멈춘 뒤 재실행이 1쪽부터 다시 받았다. 중간 저장이 저장소에 있으면
        # 실행 서버가 바뀌어도 멈춘 곳 근처부터 이어 받는다
        api = FakeApi(total=550)
        orig = api.fetch_page

        def dies_at_5(source, page):
            if page == 5:
                raise lawapi.LawApiUnavailable("Temporary failure in name resolution")
            return orig(source, page)
        with self.assertRaises(lawapi.LawApiUnavailable):
            collect_raw.collect_list("law", self.storage, dies_at_5, "20261114", save_every=2, sleep=lambda s: None)
        self.assertTrue(self.storage.exists("list/law/20261114.partial.json.gz"))
        api2 = FakeApi(total=550)
        items = collect_raw.collect_list("law", self.storage, api2.fetch_page, "20261114", save_every=2)
        self.assertEqual(api2.page_calls, [5, 6])
        self.assertEqual(len(items), 550)
        self.assertFalse(self.storage.exists("list/law/20261114.partial.json.gz"))

    def test_list_checkpoint_failure_does_not_stop_collection(self):
        class FlakyPut(LocalStorage):
            def put(self, key, data):
                if key.endswith(".partial.json.gz"):
                    raise OSError("저장소 일시 오류")
                super().put(key, data)
        storage = FlakyPut(Path(self.tmp.name) / "raw2")
        api = FakeApi(total=550)
        items = collect_raw.collect_list("law", storage, api.fetch_page, "20261114", save_every=2)
        self.assertEqual(len(items), 550)

    def test_bodies_saved_redacted_and_skipped_on_rerun(self):
        api = FakeApi(total=5)
        items = [collect_raw.strip_item(i) for i in api.items]
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body)
        self.assertEqual((stats["저장"], stats["실패"]), (5, 0))
        body = gzip.decompress(self.storage.get("law/000000/1000.xml.gz")).decode("utf-8")
        self.assertIn("OC=***", body)
        self.assertNotIn("secretkey", body)
        api.body_calls.clear()
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body)
        self.assertEqual((stats["저장"], stats["건너뜀"]), (0, 5))
        self.assertEqual(api.body_calls, [])

    def test_error_body_not_saved_and_logged(self):
        api = FakeApi(total=3, fail_msts={"1001"})
        items = [collect_raw.strip_item(i) for i in api.items]
        log = self.state / "failed_law.jsonl"
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body, failed_log=log)
        self.assertEqual((stats["저장"], stats["실패"]), (2, 1))
        self.assertFalse(self.storage.exists("law/000001/1001.xml.gz"))
        self.assertIn("검증에 실패", log.read_text(encoding="utf-8"))

    def test_body_without_info_not_saved_and_retried(self):
        api = FakeApi(total=3, empty_msts={"1002"})
        items = [collect_raw.strip_item(i) for i in api.items]
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body)
        self.assertEqual((stats["저장"], stats["실패"]), (2, 1))
        self.assertFalse(self.storage.exists("law/000002/1002.xml.gz"))
        api.empty_msts.clear()
        api.body_calls.clear()
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body)
        self.assertEqual(api.body_calls, ["1002"])
        self.assertEqual(stats["저장"], 1)

    def test_manifest_saved_periodically_and_used_for_skip(self):
        api = FakeApi(total=5)
        items = [collect_raw.strip_item(i) for i in api.items]
        collect_raw.collect_bodies("law", items, self.storage, api.fetch_body, manifest_every=2)
        keys = collect_raw.load_manifest(self.storage, "law")
        self.assertEqual(len(keys), 5)
        self.assertIn("law/000004/1004.xml.gz", keys)
        # 파일은 있어도 목록 파일에 없으면 다시 받는다(존재 여부를 원격에 묻지 않기 위해).
        self.storage.put(collect_raw.manifest_key("law"), gzip.compress(json.dumps(sorted(keys - {"law/000004/1004.xml.gz"})).encode()))
        api.body_calls.clear()
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body)
        self.assertEqual(api.body_calls, ["1004"])
        self.assertEqual(stats["건너뜀"], 4)

    def test_limit_stops_exactly(self):
        api = FakeApi(total=10)
        items = [collect_raw.strip_item(i) for i in api.items]
        stats = collect_raw.collect_bodies("law", items, self.storage, api.fetch_body, limit=3)
        self.assertEqual(stats["저장"], 3)
        self.assertTrue(stats["중단"])

    def test_body_key_per_source(self):
        self.assertEqual(collect_raw.body_key("admrul", {"행정규칙ID": "93857", "행정규칙일련번호": "2100000264562"}),
                         "admrul/93857/2100000264562.xml.gz")
        self.assertEqual(collect_raw.body_key("ordin", {"자치법규ID": "2018824", "자치법규일련번호": "1013533"}),
                         "ordin/2018824/1013533.xml.gz")
        with self.assertRaises(ValueError):
            collect_raw.body_key("law", {"법령ID": "1"})


if __name__ == "__main__":
    unittest.main()
