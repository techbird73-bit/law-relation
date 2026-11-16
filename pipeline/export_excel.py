# DB의 관계를 옛 내부검토용 양식(조문별 연관법령 카드: 조문|연관내용|연관법령|연관유형|연관소관부처)의 엑셀로 내보내는 스크립트
import argparse
import re
from collections import defaultdict
from pathlib import Path

import lawapi
from parse_tables import table_label

OUT_DIR = lawapi.PROJECT_ROOT / "data" / "exports"
SUB = re.compile(r"\s*시행(령|규칙)$")
SHEET_BAD = re.compile(r"[\[\]:*?/\\]")
# 같은 조문 안에서 보이는 순서. 개정할 때 깨지기 쉬운 쪽(나를 가리키는 조문)을 먼저 둔다.
TYPE_ORDER = ["피인용", "내부 피인용", "특례", "위임", "상위 위임", "인용", "내부 인용", "특례(예외를 둠)",
              "유사제도(상)", "유사제도(중)", "유사규정(상)", "유사규정(중)", "동반개정이력", "유사제도(하)", "유사규정(하)"]


def jo_label(jo: int | None, branch: int, article_key: str = "", is_addendum: bool = False) -> str:
    if is_addendum:
        return "부칙"
    if article_key.startswith("tbl:"):
        return table_label(article_key)
    if not jo:
        return "전문"
    return f"제{jo}조" + (f"의{branch}" if branch else "")


def relation_label(rtype: str, scope: str, incoming: bool, necessity: str | None = None) -> str:
    """관계 한 줄의 연관유형. incoming은 이 조문이 대상(dst)인 관계."""
    if rtype == "위임":
        return "상위 위임" if incoming else "위임"
    if rtype == "특례":
        return "특례" if incoming else "특례(예외를 둠)"  # 카드의 특례는 다른 법이 이 조문의 예외를 둔 관계
    if rtype in ("유사제도", "유사규정"):
        return f"{rtype}({necessity})" if necessity else rtype  # LLM 판정, 필요도 상·중·하를 함께 보인다
    if rtype == "동반개정이력":
        return "동반개정이력"  # 부칙 '다른 법률의 개정': 한쪽 개정 때 다른 쪽 조문을 함께 고쳤다
    base = "피인용" if incoming else "인용"
    return f"내부 {base}" if scope == "내부" else base


def other_text(name: str | None, jo: int | None, branch: int, part: str | None, fallback: str, note: str | None,
               key: str = "") -> str:
    """연관법령 칸: '주민등록법 시행령 제6조제2항', 상대가 별표면 '… 시행령 [별표 1]'. 대상을 못 찾았으면 원문 표기와 까닭."""
    if name is None:
        return f"{fallback} ※{note}" if note else fallback
    if key and key.startswith("tbl:"):
        text = f"{name} {table_label(key)}"
    else:
        text = name + (" " + jo_label(jo, branch) + (part or "") if jo else "")
    return text + (" ※추정" if note == "약칭 추정" else "")


def sheet_name(name: str, short: str | None, kind_no: int) -> str:
    """옛 코드 규칙: '2.법령명', 이름이 길면 약칭, 약칭도 없으면 '2.법률'(3.시행령, 4.시행규칙). 엑셀 시트 이름은 31자까지."""
    label = name if len(name) <= 29 else (short or {2: "법률", 3: "시행령", 4: "시행규칙"}.get(kind_no, "법령"))
    return SHEET_BAD.sub("", f"{kind_no}.{label}")[:31]


def kind_no(name: str, source: str) -> int:
    if source != "law":
        return 1
    m = SUB.search(name)
    return 2 if not m else 3 if m.group(1) == "령" else 4


ORDER = {t: i for i, t in enumerate(TYPE_ORDER + ["자치법규"])}


def _merge_same_target(rels: list[dict]) -> list[tuple]:
    """같은 조문 안에서 상대 조문이 같은 관계를 한 줄로 묶는다.
    위임과 그 역방향 인용("법 제3조에 따라")이 같은 조문 쌍에 겹치고(법령 간 위임의 82%), 한 조문의 여러 항·호를 인용하는 일이 많다.
    줄: (조문 정렬열쇠, 조문, 제목, 연관법령, 연관유형, 소관부처, 상대 종류)."""
    groups: dict[tuple, dict] = {}
    for r in rels:
        label = "법령 전체" if r.get("whole") else jo_label(r["jo"], r["branch"], r["article_key"], r["is_addendum"])
        key = (r["article_key"], label, r["title"] or "")
        if r["o_name"] is None:  # 대상을 못 찾은 인용은 묶지 않는다
            target = ("?", r["dst_text"], r["note"])
        else:
            target = (r["o_name"], r["o_jo"], r["o_branch"], r.get("o_key") or "", r["note"] == "약칭 추정")
        g = groups.setdefault(key + target, {"key": key, "r": r, "types": set(), "parts": []})
        g["types"].add(relation_label(r["type"], r["scope"], r["incoming"], r.get("necessity")))
        if r["o_part"] and r["o_part"] not in g["parts"]:
            g["parts"].append(r["o_part"])
    rows = []
    for g in groups.values():
        r = g["r"]
        text = other_text(r["o_name"], r["o_jo"], r["o_branch"], None, r["dst_text"], r["note"], r.get("o_key") or "")
        if g["parts"] and r["o_name"] is not None and r["o_jo"]:
            head, mark = (text[:-4], " ※추정") if text.endswith(" ※추정") else (text, "")
            text = f"{head}({', '.join(g['parts'])}){mark}"
        types = "·".join(sorted(g["types"], key=lambda t: ORDER.get(t, 99)))
        rows.append(g["key"] + (text, types, r["o_authority"] or "", r["o_source"]))
    return rows


def card_rows(rels: list[dict], fold_ordin: bool):
    """관계 목록 → (본 시트 행, 자치법규 시트 행). 행: (조문 정렬열쇠, 조문, 제목, 연관법령, 연관유형, 소관부처).
    fold_ordin이면 상대가 자치법규인 관계는 조문마다 한 줄("자치법규 N건")로 접고 전체는 따로 돌려준다."""
    main, ordin, folded = [], [], defaultdict(lambda: [0, set()])
    for row in _merge_same_target(rels):
        key, body, o_source = row[:3], row[:6], row[6]
        if fold_ordin and o_source == "ordin":
            ordin.append(body)
            folded[key][0] += 1
            folded[key][1].add(row[5])
        else:
            main.append(body)
    for key, (n, auth) in folded.items():
        main.append(key + (f"자치법규 {n:,}건 ('자치법규' 시트)", "자치법규", f"{len(auth)}개 지자체"))
    natural = lambda s: re.sub(r"\d+", lambda m: m.group().zfill(6), s)  # noqa: E731  제7조 < 제24조
    sort = lambda x: (x[0], ORDER.get(x[4].split("·")[0], 99), natural(x[3]))  # noqa: E731
    return sorted(main, key=sort), sorted(ordin, key=sort)


def write_sheet(workbook, title: str, law_name: str, rows, header=("조문", "연관내용", "연관법령", "연관유형", "연관소관부처")):
    """옛 makecardtotal과 같은 모양: 제목, 법령명, 머리줄, 조문·제목 칸 병합."""
    ws = workbook.add_worksheet(title)
    for col, width in zip("ABCDE", (17, 31, 74, 13.5, 20)):
        ws.set_column(f"{col}:{col}", width)
    f_title = workbook.add_format({"bold": True, "font_color": "#00008B", "font_size": 18, "align": "left", "valign": "vcenter"})
    f_law = workbook.add_format({"bold": True, "font_color": "#00008B", "font_size": 14, "align": "left", "valign": "vcenter"})
    f_head = workbook.add_format({"border": 1, "bold": True, "bg_color": "#E6E6FA", "font_size": 12, "align": "center"})
    f_key = workbook.add_format({"border": 1, "bold": True, "bg_color": "#FFFFE0", "font_size": 12, "align": "center",
                                 "valign": "vcenter", "text_wrap": True})
    f_cell = workbook.add_format({"border": 1, "font_size": 12, "valign": "vcenter", "text_wrap": True})
    ws.write(0, 0, "* 조문별 연관법령", f_title)
    ws.write(2, 0, law_name, f_law)
    for i, h in enumerate(header):
        ws.write(3, i, h, f_head)
    r = 4
    start = r
    for i, (sort_key, jo, title, other, rtype, auth) in enumerate(rows):
        if i and sort_key != rows[i - 1][0]:
            _merge(ws, start, r - 1, rows[i - 1], f_key)
            start = r
        ws.write(r, 0, jo, f_key)
        ws.write(r, 1, title, f_key)
        ws.write(r, 2, other, f_cell)
        ws.write(r, 3, rtype, f_cell)
        ws.write(r, 4, auth, f_cell)
        r += 1
    if rows:
        _merge(ws, start, r - 1, rows[-1], f_key)


def _merge(ws, first: int, last: int, row, fmt):
    if last > first:
        ws.merge_range(first, 0, last, 0, row[1], fmt)
        ws.merge_range(first, 1, last, 1, row[2], fmt)


REL_SQL = """
select a.article_key, a.jo_no, a.jo_branch, a.title, a.is_addendum, r.type, r.scope, r.dst_text, r.dst_note, r.necessity,
       {incoming} as incoming, ol.name, ol.source, ol.authority, oa.jo_no, oa.jo_branch, {o_part}, oa.article_key
from relations r
join articles a on a.id = r.{mine}
left join articles oa on oa.id = r.{other}
left join laws ol on ol.id = {other_law}
where a.law_id = any(%s) {extra}
"""


def fetch_relations(conn, law_ids: list[int]) -> list[dict]:
    """이 법령들의 조문이 원(src)인 관계와 대상(dst)인 관계를 함께 읽는다."""
    out_sql = REL_SQL.format(incoming="false", mine="src_article_id", other="dst_article_id",
                             other_law="coalesce(oa.law_id, r.dst_law_id)", o_part="r.dst_part", extra="")
    # 대상 쪽: 법령 단위로 걸린 관계는 붙일 조문이 없어 뺀다. 내부 관계는 같은 법령 안 피인용으로 다시 보인다.
    in_sql = REL_SQL.format(incoming="true", mine="dst_article_id", other="src_article_id",
                            other_law="oa.law_id", o_part="r.src_part", extra="")
    # 법령 단위로 이 법령을 가리키는 관계(「건축법」에 따른, 위임자치법규 등)는 맨 위 '법령 전체' 묶음에 둔다
    whole_sql = """
select '' as article_key, null::int, 0, '', false, r.type, r.scope, r.dst_text, r.dst_note, r.necessity, true,
       ol.name, ol.source, ol.authority, oa.jo_no, oa.jo_branch, r.src_part, oa.article_key
from relations r
join articles oa on oa.id = r.src_article_id
join laws ol on ol.id = oa.law_id
where r.dst_law_id = any(%s) and r.dst_article_id is null and oa.law_id <> all(%s)
"""
    cols = ("article_key", "jo", "branch", "title", "is_addendum", "type", "scope", "dst_text", "note", "necessity", "incoming",
            "o_name", "o_source", "o_authority", "o_jo", "o_branch", "o_part", "o_key")
    rows = []
    for sql in (out_sql, in_sql):
        rows += [dict(zip(cols, t)) for t in conn.execute(sql, (law_ids,)).fetchall()]
    rows += [dict(zip(cols, t), whole=True) for t in conn.execute(whole_sql, (law_ids, law_ids)).fetchall()]
    for r in rows:
        if r["incoming"] and r["type"] != "위임":
            r["note"] = None  # 못 찾음 표시는 인용한 쪽(원) 기준이라 대상 쪽 줄에는 붙이지 않는다
    return rows


def system_members(conn, name: str) -> list[tuple]:
    """법률 이름으로 같은 체계(법률·시행령·시행규칙)를 찾는다. DB에 체계번호가 없어 이름으로 묶는다."""
    base = SUB.sub("", name)
    return conn.execute(
        "select id, name, short_name, source from laws where status = '현행' and source = 'law' and name = any(%s) "
        "order by name", ([base, base + " 시행령", base + " 시행규칙"],)).fetchall()


def export(conn, members: list[tuple], out_dir: Path = OUT_DIR) -> Path:
    import xlsxwriter
    out_dir.mkdir(parents=True, exist_ok=True)
    head = members[0][1]
    path = out_dir / f"{SHEET_BAD.sub('', head)}_연관법령.xlsx"
    wb = xlsxwriter.Workbook(str(path))
    for law_id, name, short, source in sorted(members, key=lambda m: kind_no(m[1], m[3])):
        main, ordin = card_rows(fetch_relations(conn, [law_id]), fold_ordin=source != "ordin")
        title = sheet_name(name, short, kind_no(name, source))
        write_sheet(wb, title, name, main)
        if ordin:
            write_sheet(wb, f"자치법규-{title}"[:31], f"{name} — 연관 자치법규", ordin,
                        header=("조문", "연관내용", "연관 자치법규", "연관유형", "지자체"))
    wb.close()
    return path


def main():
    ap = argparse.ArgumentParser(description="조문별 연관법령 엑셀 내보내기(옛 내부검토용 양식)")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--law", help="법률 이름. 같은 체계의 시행령·시행규칙도 한 파일에 넣는다")
    g.add_argument("--authority", help="이 소관부처의 모든 법령 체계를 체계마다 한 파일로")
    g.add_argument("--name", help="행정규칙·자치법규 하나(이름 그대로)")
    ap.add_argument("--out", default=str(OUT_DIR))
    args = ap.parse_args()
    import psycopg
    with psycopg.connect(lawapi.env("SUPABASE_DB_URL"), connect_timeout=15) as conn:
        conn.execute("set statement_timeout = 0")
        if args.law:
            groups = [system_members(conn, args.law)]
        elif args.name:
            groups = [conn.execute("select id, name, short_name, source from laws where status = '현행' and name = %s",
                                   (args.name,)).fetchall()[:1]]
        else:
            names = [n for (n,) in conn.execute(
                "select name from laws where status = '현행' and source = 'law' and authority = %s order by name",
                (args.authority,)).fetchall()]
            groups, seen = [], set()
            for n in names:
                base = SUB.sub("", n)
                if base not in seen:
                    seen.add(base)
                    groups.append(system_members(conn, base) or system_members(conn, n))
        for members in groups:
            if not members:
                print("찾지 못함")
                continue
            print("저장:", export(conn, members, Path(args.out)))


if __name__ == "__main__":
    main()
