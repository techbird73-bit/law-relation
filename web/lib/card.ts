// 법령 체계(법률·시행령·시행규칙) 하나의 연관법령카드 엑셀을 만든다. 필요도 '하'와 같은 법령 안 인용(내부 인용)은 넣지 않는다
import "server-only";
import ExcelJS from "exceljs";
import { q } from "./db";
import { baseName } from "./labels";
import { cardRows, kindNo, sheetName, type CardRow, type RelRow } from "./cardRows";

// 이 조문이 원(src)인 관계와 대상(dst)인 관계. 필요도 '하'와 같은 법령 안 인용은 SQL에서 뺀다
const COLS = `a.article_key, a.jo_no as jo, a.jo_branch as branch, a.title, a.is_addendum, r.type, r.scope, r.dst_text,
  r.dst_note as note, r.necessity, ol.name as o_name, ol.source as o_source, ol.authority as o_authority,
  oa.jo_no as o_jo, oa.jo_branch as o_branch, oa.article_key as o_key`;
const KEEP = `r.necessity is distinct from '하' and r.scope is distinct from '내부'`;
const OUT_SQL = `select ${COLS}, false as incoming, r.dst_part as o_part from relations r
  join articles a on a.id = r.src_article_id
  left join articles oa on oa.id = r.dst_article_id
  left join laws ol on ol.id = coalesce(oa.law_id, r.dst_law_id)
  where a.law_id = $1 and ${KEEP}`;
// 대상 쪽: 법령 단위로 걸린 관계는 붙일 조문이 없어 뺀다(아래 '법령 전체' 묶음으로 따로 읽는다)
const IN_SQL = `select ${COLS}, true as incoming, r.src_part as o_part from relations r
  join articles a on a.id = r.dst_article_id
  left join articles oa on oa.id = r.src_article_id
  left join laws ol on ol.id = oa.law_id
  where a.law_id = $1 and ${KEEP}`;
// 법령 단위로 이 법령을 가리키는 관계(「건축법」에 따른, 위임자치법규 등)는 맨 위 '법령 전체' 묶음에 둔다
const WHOLE_SQL = `select '' as article_key, null::int as jo, 0 as branch, '' as title, false as is_addendum, r.type, r.scope,
  r.dst_text, r.dst_note as note, r.necessity, true as incoming, ol.name as o_name, ol.source as o_source,
  ol.authority as o_authority, oa.jo_no as o_jo, oa.jo_branch as o_branch, r.src_part as o_part, oa.article_key as o_key
  from relations r join articles oa on oa.id = r.src_article_id join laws ol on ol.id = oa.law_id
  where r.dst_law_id = $1 and r.dst_article_id is null and oa.law_id <> $1 and ${KEEP}`;

async function fetchRelations(lawId: number): Promise<RelRow[]> {
  const [out, inc, whole] = await Promise.all([q<RelRow>(OUT_SQL, [lawId]), q<RelRow>(IN_SQL, [lawId]), q<RelRow>(WHOLE_SQL, [lawId])]);
  // 못 찾음·추정 표시는 인용한 쪽 기준이라 대상 쪽 줄(법령 전체 묶음 포함)에는 붙이지 않는다
  for (const r of [...inc, ...whole]) if (r.type !== "위임") r.note = null;
  return [...out, ...inc, ...whole.map((r) => ({ ...r, whole: true }))];
}

const BORDER = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } } as const;
const fill = (argb: string) => ({ type: "pattern", pattern: "solid", fgColor: { argb } }) as const;

// 옛 양식과 같은 모양: 제목, 법령명, 머리줄, 같은 조문의 조문·제목 칸 병합
function writeSheet(wb: ExcelJS.Workbook, title: string, lawName: string, rows: CardRow[], note: string,
  header = ["조문", "연관내용", "연관법령", "연관유형", "연관소관부처"]) {
  const ws = wb.addWorksheet(title);
  ws.columns = [17, 31, 74, 13.5, 20].map((width) => ({ width }));
  Object.assign(ws.getCell("A1"), { value: "* 조문별 연관법령", font: { bold: true, size: 18, color: { argb: "FF00008B" } } });
  Object.assign(ws.getCell("A2"), { value: note, font: { size: 10, color: { argb: "FF666666" } } });
  Object.assign(ws.getCell("A3"), { value: lawName, font: { bold: true, size: 14, color: { argb: "FF00008B" } } });
  header.forEach((h, i) => Object.assign(ws.getCell(4, i + 1), {
    value: h, font: { bold: true, size: 12 }, fill: fill("FFE6E6FA"), border: BORDER, alignment: { horizontal: "center" },
  }));
  const keyStyle = { font: { bold: true, size: 12 }, fill: fill("FFFFFFE0"), border: BORDER,
    alignment: { horizontal: "center", vertical: "middle", wrapText: true } } as const;
  const cellStyle = { font: { size: 12 }, border: BORDER, alignment: { vertical: "middle", wrapText: true } } as const;
  let start = 5;
  rows.forEach(([, jo, ttl, other, type, auth], i) => {
    const r = 5 + i;
    [jo, ttl].forEach((v, c) => Object.assign(ws.getCell(r, c + 1), { value: v, ...keyStyle }));
    [other, type, auth].forEach((v, c) => Object.assign(ws.getCell(r, c + 3), { value: v, ...cellStyle }));
    const last = i === rows.length - 1 || rows[i + 1][0] !== rows[i][0];
    if (last) {
      if (r > start) { ws.mergeCells(start, 1, r, 1); ws.mergeCells(start, 2, r, 2); }
      start = r + 1;
    }
  });
}

/** 법령 이름으로 체계를 찾아 카드 엑셀을 만든다. 체계가 없으면 null */
export async function buildCard(name: string): Promise<{ file: Buffer; base: string } | null> {
  const base = baseName(name.trim());
  const members = await q<{ id: number; name: string; short_name: string | null }>(
    `select id, name, short_name from laws where status = '현행' and source = 'law' and name = any($1) order by name`,
    [[base, `${base} 시행령`, `${base} 시행규칙`]]);
  if (!members.length) return null;
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10); // 한국 날짜
  const note = `KorLawWeave · ${today} 기준 · 필요도 '하'인 관계와 같은 법령 안 인용은 넣지 않았습니다`;
  const wb = new ExcelJS.Workbook();
  // 시트 순서가 법률 → 시행령 → 시행규칙이 되게 관계는 한꺼번에 읽고 시트는 차례로 쓴다
  const sorted = members.sort((a, b) => kindNo(a.name) - kindNo(b.name));
  const rels = await Promise.all(sorted.map((m) => fetchRelations(m.id)));
  sorted.forEach((m, i) => {
    const [main, ordin] = cardRows(rels[i], true);
    const title = sheetName(m.name, m.short_name, kindNo(m.name));
    writeSheet(wb, title, m.name, main, note);
    if (ordin.length) writeSheet(wb, `자치법규-${title}`.slice(0, 31), `${m.name} — 연관 자치법규`, ordin, note,
      ["조문", "연관내용", "연관 자치법규", "연관유형", "지자체"]);
  });
  return { file: Buffer.from(await wb.xlsx.writeBuffer()), base };
}
