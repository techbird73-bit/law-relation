# 개정안 분석(웹 /api/amend)이 쓰는 고정 자료를 web/lib/data에 쓴다: 개칭 별칭표(DB 부칙·관계 이력)와 개념차용 후보 사전(차용률 0.3 이상·배운 횟수 10 이상)
# 개념차용 사전은 data/verify의 concept_dict.json(build_concept_dict.py)과 concept_borrow_rate.json(web/scripts/measure_concept_match.ts)에서 만든다. 월 1회 정도 다시 만든다
import json

import psycopg

import build_aliases
import lawapi

VERIFY = lawapi.PROJECT_ROOT / "data" / "verify"
OUT = lawapi.PROJECT_ROOT / "web" / "lib" / "data"
MIN_N, MIN_RATE = 10, 0.3


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL")) as conn, conn.cursor() as cur:
        renamed = build_aliases.renamed_from_db(cur)
    (OUT / "renamed.json").write_text(json.dumps([[k, v[0], v[1]] for k, v in sorted(renamed.items())], ensure_ascii=False), encoding="utf-8")
    d = json.loads((VERIFY / "concept_dict.json").read_text(encoding="utf-8"))
    rate = json.loads((VERIFY / "concept_borrow_rate.json").read_text(encoding="utf-8"))
    terms = []
    for k, (n, h) in sorted(rate.items()):
        if n < MIN_N or h / n < MIN_RATE:
            continue
        e = d[k]
        x = e["dst"][0]
        terms.append({"t": e["t"], "rate": round(h / n, 3),
                      "dst": {"law": x["law"], "base": x["base"], "key": x["key"], "jo": x["jo"], "br": x["br"], "title": x["title"]}})
    (OUT / "concept_terms.json").write_text(json.dumps(terms, ensure_ascii=False), encoding="utf-8")
    print(f"개칭 별칭 {len(renamed):,}개, 개념차용 후보 사전 {len(terms):,}개 → {OUT}")


if __name__ == "__main__":
    main()
