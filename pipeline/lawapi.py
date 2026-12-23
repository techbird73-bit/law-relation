# 법제처 Open API(DRF) 목록·본문 조회와 조문 수 세기를 담당하는 클라이언트
import http.client
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

BASE = "https://www.law.go.kr/DRF"
PROJECT_ROOT = Path(__file__).resolve().parent.parent

# 목록 응답에서 항목을 감싸는 태그. 자치법규 검색 결과도 <law>로 온다.
ITEM_TAG = {"law": "law", "admrul": "admrul", "ordin": "law", "eflaw": "law"}
# 목록을 물을 때 대상별로 더 붙이는 값. eflaw는 nw=2로 시행예정 법령만 받는다
SEARCH_EXTRA = {"eflaw": {"nw": 2}}


class LawApiUnavailable(RuntimeError):
    """빈 본문이나 HTML이 온 경우. 점검·과부하·활용신청 미비 중 하나다."""


def env(name: str) -> str:
    """환경변수를 먼저 보고, 없으면 프로젝트 루트의 .env에서 읽는다."""
    value = os.environ.get(name, "").strip()
    env_file = PROJECT_ROOT / ".env"
    if not value and env_file.exists():
        for line in env_file.read_text(encoding="utf-8-sig").splitlines():
            if line.startswith(f"{name}="):
                value = line.split("=", 1)[1].strip()
    return value


def load_oc() -> str:
    oc = env("LAW_OC")
    if not oc:
        raise SystemExit("LAW_OC가 없습니다. .env.example을 .env로 복사하고 인증키를 넣어 주세요.")
    return oc


def fetch(endpoint: str, params: dict, oc: str, retries: int = 3, delay: float = 0.5) -> str:
    query = urllib.parse.urlencode({"OC": oc, "type": "XML", **params})
    url = f"{BASE}/{endpoint}?{query}"
    last = None
    for attempt in range(retries):
        time.sleep(delay * (attempt + 1))
        try:
            with urllib.request.urlopen(url, timeout=60) as resp:
                text = resp.read().decode("utf-8", errors="replace")
        except (OSError, http.client.HTTPException) as e:  # 뒤의 것은 응답 도중 끊김(IncompleteRead) 등
            last = e
            continue
        head = text.lstrip()[:200].lower()
        if not head or head.startswith("<!doctype html") or head.startswith("<html"):
            last = LawApiUnavailable(f"빈 본문 또는 HTML 응답: {params}")
            continue
        return text
    raise last if isinstance(last, LawApiUnavailable) else LawApiUnavailable(str(last))


def parse_checked(xml_text: str) -> ET.Element:
    """XML을 해석하고, 인증 실패 같은 오류 응답이면 예외를 올린다.

    이런 오류도 HTTP 200으로 오기 때문에 0건이나 정상 본문으로 오해하지 않게 막는다.
    """
    root = ET.fromstring(xml_text)
    if root.tag == "Response" and root.findtext("result"):
        raise LawApiUnavailable(f"{root.findtext('result')} {root.findtext('msg') or ''}".strip())
    return root


# 본문 응답에 꼭 있어야 하는 기본정보 요소. 파서가 이것을 전제로 한다.
# 없는 판을 물으면 법제처는 HTTP 200에 Response 형식도 아닌 안내 XML을 준다. 2026-11-27 갱신이
# 이런 행정규칙 본문 하나(기본정보 없음)를 저장했다가 parse_admrul에서 멈췄다.
BODY_INFO = {"law": "기본정보", "eflaw": "기본정보", "admrul": "행정규칙기본정보", "ordin": "자치법규기본정보"}


class BodyWithoutInfo(LawApiUnavailable):
    """본문 응답에 기본정보가 없다(없는 판 안내 등). 저장하지 않고 다음에 다시 받는다."""


def check_body(source: str, root: ET.Element) -> None:
    path = BODY_INFO.get(source)
    if path and root.find(path) is None:
        text = " ".join("".join(root.itertext()).split())[:120]
        raise BodyWithoutInfo(f"본문에 <{path}>가 없다: <{root.tag}> {text}")


def parse_search(xml_text: str, target: str) -> tuple[int, list[dict]]:
    """목록 응답에서 전체 건수와 항목(자식 태그 이름→값 딕셔너리) 목록을 꺼낸다."""
    root = parse_checked(xml_text)
    total = int((root.findtext("totalCnt") or "0").strip() or 0)
    items = []
    for el in root.iter(ITEM_TAG[target]):
        items.append({child.tag: (child.text or "").strip() for child in el})
    return total, items


def search_page(target: str, page: int, oc: str, display: int = 100) -> tuple[int, list[dict]]:
    xml_text = fetch("lawSearch.do", {"target": target, "display": display, "page": page, **SEARCH_EXTRA.get(target, {})}, oc)
    return parse_search(xml_text, target)


def pick(item: dict, *keys: str) -> str:
    """API마다 필드 이름이 조금씩 달라서, 후보 이름 중 처음 있는 값을 쓴다."""
    for k in keys:
        if item.get(k):
            return item[k]
    return ""


def version_keys(target: str, item: dict) -> tuple[str, str]:
    """(버전이 바뀌어도 유지되는 ID, 버전 일련번호)"""
    if target in ("law", "delegated"):
        return pick(item, "법령ID"), pick(item, "법령일련번호", "MST")
    if target == "admrul":
        return pick(item, "행정규칙ID"), pick(item, "행정규칙일련번호")
    if target == "eflaw":
        # 한 버전(MST)이 시행일마다 다른 본문을 가질 수 있어 시행일자를 함께 붙인다
        return pick(item, "법령ID"), f"{pick(item, '법령일련번호', 'MST')}_{pick(item, '시행일자')}"
    return pick(item, "자치법규ID"), pick(item, "자치법규일련번호", "MST")


def body_params(target: str, item: dict) -> dict:
    if target == "law":
        return {"target": "law", "MST": pick(item, "법령일련번호", "MST")}
    if target == "delegated":
        # 위임법령 조회는 법령ID로 묻고, 그 법령의 현행 버전 기준으로 답한다.
        return {"target": "lsDelegated", "ID": pick(item, "법령ID")}
    if target == "admrul":
        return {"target": "admrul", "ID": pick(item, "행정규칙일련번호", "행정규칙ID")}
    if target == "eflaw":
        return {"target": "eflaw", "MST": pick(item, "법령일련번호", "MST"), "efYd": pick(item, "시행일자")}
    return {"target": "ordin", "MST": pick(item, "자치법규일련번호", "MST")}


# 줄 머리에 오는 "제12조(", "제12조의2 (", "제 3 조 " 같은 조문 시작 표시
ARTICLE_HEAD = re.compile(r"^\s*제\s*\d+\s*조(?:\s*의\s*\d+)?\s*[(（\s]", re.MULTILINE)


def count_law_articles(xml_text: str) -> tuple[int, int]:
    """법령 본문: 조문여부가 '조문'인 조문단위 수와 그 본문 글자 수."""
    root = ET.fromstring(xml_text)
    count, chars = 0, 0
    for unit in root.iter("조문단위"):
        if (unit.findtext("조문여부") or "").strip() == "조문":
            count += 1
            chars += sum(len(t) for t in unit.itertext())
    return count, chars


def article_form_flag(xml_text: str) -> str:
    """행정규칙 응답의 조문형식여부(Y/N). 없으면 빈 문자열."""
    return (ET.fromstring(xml_text).findtext(".//조문형식여부") or "").strip()


def count_text_articles(xml_text: str) -> tuple[int, int, str]:
    """행정규칙·자치법규 본문: 조문 텍스트 태그를 모아 줄 머리의 '제N조'를 센다.

    반환값의 세 번째는 어떤 방식으로 셌는지 기록한다(실측 검증용).
    """
    root = ET.fromstring(xml_text)
    texts = [t.text or "" for t in root.iter() if t.tag in ("조문내용", "조내용")]
    method = "조문태그"
    if not any(s.strip() for s in texts):
        texts = ["\n".join(root.itertext())]
        method = "전체텍스트"
    joined = "\n".join(texts)
    return len(ARTICLE_HEAD.findall(joined)), len(joined), method
