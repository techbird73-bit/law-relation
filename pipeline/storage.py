# 원본 파일 저장소. 로컬 폴더와 Supabase Storage가 같은 put/get/exists 방식으로 동작한다.
import json
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import lawapi

DEFAULT_ROOT = lawapi.PROJECT_ROOT / "data" / "raw"


class LocalStorage:
    """경로 문자열(예: 'law/010719/253527.xml.gz')을 열쇠로 바이트를 저장한다."""

    name = "로컬"

    def __init__(self, root: Path = DEFAULT_ROOT):
        self.root = Path(root)

    def _path(self, key: str) -> Path:
        return self.root / key

    def exists(self, key: str) -> bool:
        return self._path(key).exists()

    def put(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)  # 쓰는 도중 끊겨도 반쪽 파일이 남지 않게 한다

    def get(self, key: str) -> bytes:
        return self._path(key).read_bytes()

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)


class SupabaseStorage:
    """Supabase Storage REST API를 표준 라이브러리로 호출한다. 버킷은 비공개로 만든다."""

    name = "Supabase"

    def __init__(self, url: str, secret_key: str, bucket: str = "raw"):
        # Data API 화면은 'https://xxx.supabase.co/rest/v1/'처럼 경로를 붙여 보여준다. 주소 부분만 쓴다.
        parsed = urllib.parse.urlparse(url.strip())
        self.base = f"{parsed.scheme}://{parsed.netloc}/storage/v1"
        self.bucket = bucket
        self.headers = {"apikey": secret_key, "Authorization": f"Bearer {secret_key}"}
        self._ensure_bucket()

    def _request(self, method: str, path: str, data: bytes | None = None, headers: dict | None = None):
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={**self.headers, **(headers or {})})
        return urllib.request.urlopen(req, timeout=120)

    def _object_path(self, key: str) -> str:
        return f"/object/{self.bucket}/{urllib.parse.quote(key)}"

    def _ensure_bucket(self) -> None:
        body = json.dumps({"id": self.bucket, "name": self.bucket, "public": False}).encode()
        try:
            self._request("POST", "/bucket", body, {"Content-Type": "application/json"}).close()
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", errors="replace")
            if "already exists" not in detail.lower() and "duplicate" not in detail.lower():
                raise RuntimeError(f"Supabase 버킷 생성 실패 ({e.code}): {detail}") from e

    def exists(self, key: str) -> bool:
        try:
            self._request("HEAD", self._object_path(key)).close()
            return True
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):
                return False
            raise

    def put(self, key: str, data: bytes) -> None:
        headers = {"Content-Type": "application/octet-stream", "x-upsert": "true"}
        self._request("POST", self._object_path(key), data, headers).close()

    def get(self, key: str) -> bytes:
        with self._request("GET", self._object_path(key)) as resp:
            return resp.read()

    def delete(self, key: str) -> None:
        try:
            self._request("DELETE", self._object_path(key)).close()
        except urllib.error.HTTPError as e:
            if e.code not in (400, 404):  # 없는 파일은 지운 것으로 본다
                raise


def make_storage(kind: str = "auto"):
    """'auto'면 Supabase 설정이 있을 때 Supabase, 없으면 로컬을 쓴다."""
    url, secret = lawapi.env("SUPABASE_URL"), lawapi.env("SUPABASE_SECRET_KEY")
    if kind == "supabase" or (kind == "auto" and url and secret):
        if not (url and secret):
            raise SystemExit("SUPABASE_URL과 SUPABASE_SECRET_KEY가 필요합니다.")
        return SupabaseStorage(url, secret, lawapi.env("SUPABASE_BUCKET") or "raw")
    return LocalStorage()
