# 법령·행정규칙 원본의 별표·서식 본문을 뽑아 조문처럼(열쇠 tbl:구분:번호) 저장·적재하는 스크립트. 자치법규 별표는 대부분 첨부파일뿐이라 뺀다(사용자 결정)
import argparse
import gzip
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter

import lawapi
import parse_law

PARSED = lawapi.PROJECT_ROOT / "data" / "parsed"
RAW = lawapi.PROJECT_ROOT / "data" / "raw"
SOURCES = ("law", "admrul")
BOX = re.compile(r"[─-╿■-◿]+")  # 표 그리기 문자(─│┌ 등)와 ■□. 줄 맞춤용이라 뜻이 없다
MIN_LEN = 30  # 이보다 짧으면 "[별표 1] 서식은 첨부파일 참조" 같은 껍데기다


def clean(text: str) -> str:
    text = BOX.sub(" ", text)
    text = re.sub(r"[ \t　]+", " ", text)
    return re.sub(r"\s*\n\s*", "\n", text).strip()


def _child(unit: ET.Element, suffix: str) -> str:
    for c in unit:
        if c.tag.endswith(suffix):
            return "".join(c.itertext())
    return ""


def extract_tables(xml_text: str) -> list[dict]:
    """별표단위마다 {article_key, 제목, 본문, 구조}. 열쇠는 'tbl:별표:000100'(구분:번호4자리+가지2자리).
    같은 열쇠가 거듭 나오면 '-2'처럼 순번을 붙인다. 본문이 짧은 껍데기는 뺀다."""
    root = ET.fromstring(xml_text)
    out, seen = [], Counter()
    for u in (x for x in root.iter() if x.tag.endswith("별표단위")):
        body = clean(_child(u, "별표내용"))
        if len(body) < MIN_LEN:
            continue
        kind = _child(u, "별표구분").strip() or "별표"
        no = (_child(u, "별표번호").strip() or "0").zfill(4)[-4:]
        br = (_child(u, "별표가지번호").strip() or "0").zfill(2)[-2:]
        key = f"tbl:{kind}:{no}{br}"
        seen[key] += 1
        if seen[key] > 1:
            key = f"{key}-{seen[key]}"
        out.append({"article_key": key, "제목": _child(u, "별표제목").strip(), "본문": body, "구조": []})
    return out


def table_label(article_key: str) -> str:
    """'tbl:별표:000102' → '[별표 1의2]'."""
    _, kind, num = article_key.split(":", 2)
    n, b = int(num[:4]), int(num[4:6])
    return f"[{kind} {n}" + (f"의{b}" if b else "") + "]"


def build(source: str) -> dict:
    """파싱해 둔 현행 문서의 원본에서 별표를 뽑아 tables_{source}.jsonl.gz로 쓴다."""
    stats = Counter()
    out = PARSED / f"tables_{source}.jsonl.gz"
    with gzip.open(out, "wt", encoding="utf-8") as w:
        for line in gzip.open(PARSED / f"{source}.jsonl.gz", "rt", encoding="utf-8"):
            law = json.loads(line)["law"]
            if law.get("현행여부") == "N":
                continue  # 행정규칙 옛 버전은 관계를 만들지 않는다
            raw = RAW / source / law["법령ID"] / f"{law['MST']}.xml.gz"
            if not raw.exists():
                stats["원본 없음"] += 1
                continue
            tables = extract_tables(gzip.decompress(raw.read_bytes()).decode("utf-8"))
            stats["문서"] += 1
            if tables:
                stats["별표 있는 문서"] += 1
                stats["별표"] += len(tables)
                stats["글자"] += sum(len(t["본문"]) for t in tables)
                w.write(json.dumps({"MST": law["MST"], "tables": tables}, ensure_ascii=False) + "\n")
    return dict(stats)


def load_tables(files: dict[str, str] | None = None) -> dict[tuple[str, str], list[dict]]:
    """(source, MST) → 별표 목록. 파일이 없으면 빈 사전."""
    found = {}
    for source in SOURCES:
        path = PARSED / f"tables_{source}.jsonl.gz"
        if (files is None or source in files) and path.exists():
            for line in gzip.open(path, "rt", encoding="utf-8"):
                d = json.loads(line)
                found[(source, d["MST"])] = d["tables"]
    return found


def load_db(source: str, batch: int = 500) -> dict:
    """기존 조문은 그대로 두고 별표 행(tbl:)만 지우고 다시 넣는다. 조문 전체를 다시 넣으면 지운 행이 쌓여 용량이 크게 늘기 때문이다."""
    import psycopg
    from load_db import ARTICLE_COLS
    stats = Counter()
    tables = {mst: t for (s, mst), t in load_tables({source: ""}).items() if s == source}
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        ids = dict(conn.execute("select mst, id from laws where source = %s", (source,)).fetchall())
        items = [(ids[m], t) for m, t in tables.items() if m in ids]
        stats["DB에 없는 문서"] = len(tables) - len(items)
        for i in range(0, len(items), batch):
            chunk = items[i:i + batch]
            with conn.cursor() as cur:
                cur.execute("delete from articles where law_id = any(%s) and article_key like 'tbl:%%'",
                            ([law_id for law_id, _ in chunk],))
                with cur.copy(f"copy articles ({', '.join(ARTICLE_COLS)}) from stdin") as cp:
                    for law_id, ts in chunk:
                        for t in ts:
                            cp.write_row((law_id, t["article_key"], None, 0, t["제목"] or None, None, t["본문"], None,
                                          False, False, None, None, parse_law.content_hash(t["본문"])))
                            stats["별표"] += 1
            conn.commit()
            print(f"  [{source}] {min(i + batch, len(items)):,}/{len(items):,} 문서", flush=True)
    return dict(stats)


def main():
    ap = argparse.ArgumentParser(description="법령·행정규칙 별표 추출과 적재")
    ap.add_argument("--sources", default="law,admrul")
    ap.add_argument("--load", action="store_true", help="articles 테이블에 별표 행으로 적재")
    args = ap.parse_args()
    for source in args.sources.split(","):
        print(source, "추출", build(source), flush=True)
        if args.load:
            print(source, "적재", load_db(source), flush=True)


if __name__ == "__main__":
    main()
