# 법령·행정규칙 원본의 소관부처코드로 '기관 → 상위 부처' 대응표(web/lib/orgParents.json)를 만드는 스크립트
# 행정규칙의 소속기관(예: 국토지리정보원)은 상위 부처(국토교통부)와 같은 코드를 쓴다. 검색 화면의 기관 선택 상자를 두 단계로 나누는 데 쓴다
import gzip
import json
import re
from collections import Counter, defaultdict

import lawapi
from build_relations import PARSED

OUT = lawapi.PROJECT_ROOT / "web" / "lib" / "orgParents.json"


def build(rows: list[tuple[str, str, str]], current_law_orgs: dict[str, int]) -> dict[str, str]:
    """rows: (출처, 기관명, 코드). current_law_orgs: 지금 현행 법령의 소관부처 → 법령 수.
    같은 코드를 쓰는 현행 법령 소관부처(여럿이면 법령이 많은 쪽)를 상위 부처로 본다. 자기 자신이 상위면 넣지 않는다."""
    # 기관마다 가장 많이 쓴 코드 하나만 본다. 원본에 코드가 잘못 붙은 문서가 드물게 있다
    # (국토교통부 법령 하나에 환경부 코드 1482000 → 환경 소속기관이 국토교통부 아래로 들어갔다, 2026-11-20)
    used = defaultdict(Counter)
    for src, name, code in rows:
        if code:
            used[name][code] += 1
    main = {name: c.most_common(1)[0][0] for name, c in used.items()}
    by_code = defaultdict(Counter)
    for name, code in main.items():
        if name in current_law_orgs:
            by_code[code][name] = current_law_orgs[name]
    parents = {}
    for name, code in main.items():
        if not name or re.fullmatch(r"[\d.\-\s]+", name):
            continue  # 원본에 소관부처 칸이 비었거나 날짜가 잘못 들어간 경우
        cands = by_code.get(code)
        if not cands or name in current_law_orgs:
            continue  # 법령을 직접 소관하는 기관은 그 자체가 부처 단위다
        parent = cands.most_common(1)[0][0]
        if parent != name:
            parents[name] = parent
    return dict(sorted(parents.items()))


def main():
    import psycopg
    rows = []
    for src, f in (("law", "law.jsonl.gz"), ("admrul", "admrul.jsonl.gz")):
        for line in gzip.open(PARSED / f, "rt", encoding="utf-8"):
            L = json.loads(line)["law"]
            rows.append((src, L.get("소관부처") or "", L.get("소관부처코드") or ""))
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        cur = dict(conn.execute("select authority, count(*) from laws where status = '현행' and source = 'law' "
                                "and authority <> '' group by 1").fetchall())
    parents = build(rows, cur)
    OUT.write_text(json.dumps(parents, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"상위 부처를 찾은 기관 {len(parents):,}곳 → {OUT}")


if __name__ == "__main__":
    main()
