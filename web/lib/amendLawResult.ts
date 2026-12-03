// 법령 전체 개정안 결과(브라우저): 조문 짝 만들기·분석 요청(gzip 주고받기)·함께 고칠 조문 법령별 묶기·결과 엑셀(시트 3개) 만들기
import { joinHead, labelOf, type Item } from "./amendLawForm.ts";
import type { Fix, LawChange } from "./amendLawDiff.ts";

export type Analysis = { changes: LawChange[]; stats: Record<string, number>; ms?: unknown };
export const FIXES: Fix[] = ["번호 고침", "근거 상실", "점검"];

// 서버로 보낼 조문 짝: 유지·이동은 열쇠만(서버가 DB 본문을 그대로 씀), 본문이 바뀐 조문과 신설만 제목·본문을 함께 보낸다
export type PairOut = [string | null, string | null] | [string | null, string, string, string];
export function toPairs(items: Item[]): PairOut[] {
  return items.map((i): PairOut => {
    if (i.kind === "삭제") return [i.cur!.key, null];
    if (i.kind === "유지" || i.kind === "이동") return [i.cur!.key, i.neu!.key];
    return [i.cur?.key ?? null, i.neu!.key, i.neu!.title, i.neu!.body];
  });
}

// 분석 요청. 요청·응답 모두 gzip으로 줄인다(큰 법령은 결과가 수 MB). 오류는 JSON으로 온다
export async function requestAnalysis(law: number, mst: string, items: Item[], signal?: AbortSignal): Promise<Analysis> {
  const json = JSON.stringify({ law, mst, pairs: toPairs(items) });
  const gz = typeof CompressionStream === "function";
  const body = gz ? await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).blob() : json;
  let res: Response;
  try {
    res = await fetch("/api/amend/law", { method: "POST", headers: { "content-type": gz ? "application/gzip" : "application/json" }, body, signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error("서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요");
  }
  if (res.headers.get("content-type")?.startsWith("application/gzip") && res.body)
    return new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).json();
  const j = await res.json().catch(() => null);
  throw new Error(j?.error || `분석하지 못했습니다(${res.status}). 잠시 뒤 다시 시도해 주세요`);
}

// 함께 고칠 조문을 법령별로 묶는다. 이 법령 안에서 고칠 것을 맨 앞에, 나머지는 건수가 많은 법령부터
export type FixGroup = { law: string; lid?: number; self: boolean; items: LawChange[]; counts: Record<Fix, number> };
export function groupFixes(changes: LawChange[], self: string): FixGroup[] {
  const m = new Map<string, FixGroup>();
  for (const c of changes) {
    if (!c.fix) continue;
    const law = c.law ?? "(법령 미상)";
    let g = m.get(law);
    if (!g) m.set(law, (g = { law, lid: c.lid, self: law === self, items: [], counts: { "번호 고침": 0, "근거 상실": 0, 점검: 0 } }));
    g.items.push(c);
    g.counts[c.fix]++;
  }
  return [...m.values()].sort((a, b) => Number(b.self) - Number(a.self) || b.items.length - a.items.length || a.law.localeCompare(b.law, "ko"));
}

export const mineLabel = (c: Pick<LawChange, "cur" | "neu">) =>
  c.cur && c.neu ? (c.cur === c.neu ? labelOf(c.cur) : `${labelOf(c.cur)} → ${labelOf(c.neu)}`) : c.cur ? `${labelOf(c.cur)}(삭제)` : c.neu ? `${labelOf(c.neu)}(신설)` : "";

const CELL_MAX = 32_000; // 엑셀 칸 하나에 들어가는 글자 수(32,767자)를 넘으면 파일이 깨진다
// 결과 엑셀: 신구조문 대비 · 함께 고칠 조문 · 관계 변화 전체
export async function buildResultXlsx(name: string, items: Item[], a: Analysis): Promise<Uint8Array> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const sheet = (title: string, head: string[], widths: number[], rows: (string | number)[][]) => {
    const ws = wb.addWorksheet(title, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.addRow(head).font = { bold: true };
    ws.columns.forEach((c, i) => { c.width = widths[i]; c.alignment = { vertical: "top", wrapText: true }; });
    for (const r of rows) ws.addRow(r.map((v) => (typeof v === "string" && v.length > CELL_MAX ? v.slice(0, CELL_MAX) + "…(엑셀 칸 글자 수 상한으로 잘림)" : v)));
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  };
  sheet("신구조문 대비", ["구분", "현행", "개정안", "현행 본문", "개정안 본문"], [10, 12, 12, 60, 60],
    items.filter((i) => i.kind !== "유지").map((i) => [i.kind, i.cur?.label ?? "", i.neu?.label ?? "",
      i.cur ? joinHead(i.cur.label, i.cur.title, i.cur.body) : "", i.neu ? joinHead(i.neu.label, i.neu.title, i.neu.body) : ""]));
  sheet("함께 고칠 조문", ["법령", "고칠 조문", "구분", "관계", `「${name}」 조문`, "사유"], [28, 36, 10, 8, 18, 70],
    groupFixes(a.changes, name).flatMap((g) => g.items.map((c) => [g.law, c.target, c.fix!, c.type, mineLabel(c), c.reason])));
  sheet("관계 변화 전체", ["방향", "관계", "변화", `「${name}」 조문`, "상대", "사유"], [8, 8, 8, 18, 36, 70],
    a.changes.map((c) => [c.dir, c.type, c.fix ?? c.kind, mineLabel(c), c.target, c.reason]));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
