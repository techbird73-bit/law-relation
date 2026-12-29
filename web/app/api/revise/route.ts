// 정비 목록 내려받기 API. 화면과 같은 조건(g·a1·a2·src·old·only)으로 거른 결과를 엑셀(.xlsx) 한 시트로 준다
import ExcelJS from "exceljs";
import { NextRequest, NextResponse } from "next/server";
import { joLabel } from "@/lib/labels";
import { orgScope, scopeLabel } from "@/lib/orgs";
import { reviseDate, reviseRefs } from "@/lib/revise";
import { filterRefs, groupDocs, SOURCES } from "@/lib/reviseRows";

export const runtime = "nodejs";
export const maxDuration = 60;

const COLS: [string, number][] = [["소관기관", 20], ["구분", 10], ["종류", 12], ["문서명", 38], ["조문", 14], ["조문 제목", 26], ["옛 이름", 36],
  ["지금 이름", 36], ["이름 바뀐 날", 13], ["문서 최근 개정일", 15], ["바뀐 뒤 개정", 12], ["앞뒤 원문", 80]];

export async function GET(req: NextRequest) {
  const p = (k: string) => req.nextUrl.searchParams.get(k) ?? "";
  const orgs = await orgScope(p("g"), p("a1"), p("a2"));
  if (!orgs) return NextResponse.json({ error: "소관기관을 골라 주세요" }, { status: 400 });
  const [all, date] = await Promise.all([reviseRefs(orgs), reviseDate()]);
  const rows = groupDocs(filterRefs(all, { src: p("src"), old: p("old"), only: p("only") === "1" })).flatMap((d) => d.refs);
  if (!rows.length) return NextResponse.json({ error: "조건에 맞는 조문이 없습니다" }, { status: 404 });

  const scope = scopeLabel(p("g"), p("a1"), p("a2"));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("옛 이름이 남은 조문", { views: [{ state: "frozen", ySplit: 3 }] });
  ws.columns = COLS.map(([, width]) => ({ width }));
  ws.addRow([`${scope} 옛 법령 이름이 남은 조문 ${rows.length.toLocaleString()}곳 (자료 기준 ${date})`]).font = { bold: true, size: 14 };
  ws.addRow(["옛 이름은 대개 새 이름으로 읽히므로 모두 잘못은 아닙니다. 조문 번호나 제도가 함께 바뀌었을 수 있으니, 고치기 전에 새 법령의 조문을 확인하세요."]);
  const head = ws.addRow(COLS.map(([h]) => h));
  head.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3ECF8" } };
  });
  for (const r of rows) {
    ws.addRow([r.authority, SOURCES[r.source], r.kind, r.name, joLabel(r.jo, r.branch, r.article_key), r.title, r.old_name, r.new_name,
      r.renamed, r.promulgated, r.after ? "예" : "", r.context]).alignment = { vertical: "top", wrapText: true };
  }
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: COLS.length } };
  const file = `${scope.replace(/[\\/:*?"<>|]/g, "")}_옛이름_정비목록_${date}.xlsx`;
  return new Response(new Uint8Array(await wb.xlsx.writeBuffer()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="old-names.xlsx"; filename*=UTF-8''${encodeURIComponent(file)}`,
      "Cache-Control": "no-store",
    },
  });
}
