# 원본 파일 저장소. 지금은 로컬 폴더, 나중에 같은 경로 규칙으로 Supabase Storage로 바꾼다.
from pathlib import Path

import lawapi

DEFAULT_ROOT = lawapi.PROJECT_ROOT / "data" / "raw"


class LocalStorage:
    """경로 문자열(예: 'law/010719/253527.xml.gz')을 열쇠로 바이트를 저장한다."""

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
