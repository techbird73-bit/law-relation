// 올린 개정안 서식 파일 읽기(브라우저에서 돈다, 서버로 파일을 보내지 않음): 엑셀·HWPX → 서식 정보·조문 행·부칙
// 서식 모양은 amendLawTemplate.ts가 만드는 모양과 짝이다. 한글이 다시 저장한 HWPX도 읽도록 표를 셀 주소(rowAddr·colAddr)로 읽는다
import { HEAD, INFO, type FormData, type FormMeta, type FormRow } from "./amendLawForm.ts";

// 깨졌거나 암호가 걸렸거나 형식이 다른 파일(라이브러리 오류는 영어라 그대로 보이지 않게 바꾼다)
const BROKEN = (kind: string) => `${kind} 파일을 열 수 없습니다. 파일이 깨졌거나, 암호가 걸렸거나, 확장자만 바꾼 다른 형식일 수 있습니다. 서식을 다시 내려받아 작성해 주세요`;
const clean = (s: string) => s.replace(/\r\n?/g, "\n").replace(/ /g, " ").trim();
const same = (a: string, b: string) => a.replace(/\s+/g, "") === b.replace(/\s+/g, "");

function metaFrom(pairs: [string, string][]): Partial<FormMeta> {
  const get = (label: string) => pairs.find(([k]) => same(k, label))?.[1]?.trim() ?? "";
  const law = Number(get(INFO.law));
  return { name: get(INFO.name) || undefined, law: Number.isSafeInteger(law) && law > 0 ? law : undefined, mst: get(INFO.mst) || undefined, made: get(INFO.made) || undefined };
}
// 머리 줄 뒤의 표 줄 → 조문 행. line은 머리 줄을 1로 센 줄 번호(엑셀은 행 번호와 같다)
function rowsFrom(grid: string[][], firstLine: number): FormRow[] {
  return grid.map((r, i) => ({ line: firstLine + i, cur: r[0] ?? "", neu: r[1] ?? "", title: r[2] ?? "", body: r[3] ?? "" }));
}
const isHead = (r: string[]) => HEAD.every((h, i) => same(r[i] ?? "", h));

// ── 엑셀
export async function readXlsx(buf: ArrayBuffer): Promise<FormData> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw new Error(BROKEN("엑셀")); }
  const text = (v: unknown) => clean(v == null ? "" : String(v));
  const pairs: [string, string][] = [];
  wb.getWorksheet("안내")?.eachRow((r) => pairs.push([text(r.getCell(1).text), text(r.getCell(2).text)]));
  const sheet = wb.worksheets.find((w) => isHead([1, 2, 3, 4].map((c) => text(w.getRow(1).getCell(c).text))));
  if (!sheet) throw new Error(`'${HEAD.join(" · ")}' 머리 줄이 있는 시트를 찾지 못했습니다. 이 화면에서 내려받은 서식에 써 주세요`);
  const grid: string[][] = [];
  for (let i = 2; i <= sheet.rowCount; i++) grid.push([1, 2, 3, 4].map((c) => text(sheet.getRow(i).getCell(c).text)));
  const add: string[] = [];
  wb.getWorksheet("부칙")?.eachRow((r, i) => { if (i > 1) add.push(text(r.getCell(1).text)); });
  return { meta: metaFrom(pairs), rows: rowsFrom(grid, 2), addenda: add.filter(Boolean).join("\n") };
}

// ── HWPX: 본문(section*.xml)의 표를 모두 읽고 머리 줄로 정보·조문·부칙 표를 가린다
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
// 문단 하나의 글자: <hp:t> 안 글자만 모은다(탭·줄바꿈 표시는 공백·줄바꿈으로)
function paraText(p: string): string {
  let s = "";
  for (const m of p.matchAll(/<hp:t(?:\s[^>]*)?>([\s\S]*?)<\/hp:t>/g))
    s += decode(m[1].replace(/<hp:tab[^>]*\/>/g, "\t").replace(/<hp:lineBreak[^>]*\/>/g, "\n").replace(/<[^>]+>/g, ""));
  return s;
}
// 여는 태그부터 같은 이름의 짝 닫는 태그까지(표 안 표처럼 겹친 경우도 센다)
function blocks(xml: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(/?)${tag}(?=[\\s>/])[^>]*?(/?)>`, "g");
  let depth = 0, start = -1;
  for (let m; (m = re.exec(xml)); ) {
    if (m[2] === "/") continue; // <hp:tbl/> 같은 빈 태그
    if (!m[1]) { if (depth++ === 0) start = m.index; }
    else if (--depth === 0 && start >= 0) { out.push(xml.slice(start, re.lastIndex)); start = -1; }
  }
  return out;
}
// 표 하나 → 줄·칸 글자. 셀 주소가 있으면 그대로 쓰고(한글 저장본), 칸 안 표는 건너뛴다
export function tableGrid(tbl: string): string[][] {
  const inner = tbl.slice(tbl.indexOf(">") + 1, tbl.lastIndexOf("</"));
  const nested = blocks(inner, "hp:tbl");
  let flat = inner;
  for (const n of nested) flat = flat.replace(n, "");
  const grid: string[][] = [];
  blocks(flat, "hp:tr").forEach((tr, ri) => {
    blocks(tr, "hp:tc").forEach((tc, ci) => {
      const r = Number(tc.match(/<hp:cellAddr[^>]*rowAddr="(\d+)"/)?.[1] ?? ri), c = Number(tc.match(/<hp:cellAddr[^>]*colAddr="(\d+)"/)?.[1] ?? ci);
      const text = blocks(tc, "hp:p").map(paraText).join("\n");
      (grid[r] ??= [])[c] = clean(text);
    });
  });
  return Array.from(grid, (r) => Array.from(r ?? [], (c) => c ?? ""));
}
export function readHwpxSections(sections: string[]): FormData {
  const tables = sections.flatMap((x) => blocks(x, "hp:tbl")).map(tableGrid);
  const info = tables.find((t) => same(t[0]?.[0] ?? "", "항목"));
  const arts = tables.find((t) => isHead(t[0] ?? []));
  if (!arts) throw new Error(`'${HEAD.join(" · ")}' 머리 줄이 있는 표를 찾지 못했습니다. 이 화면에서 내려받은 서식에 써 주세요`);
  const add = tables.find((t) => same(t[0]?.[0] ?? "", "부칙 본문"));
  return {
    meta: metaFrom((info ?? []).slice(1).map((r) => [r[0] ?? "", r[1] ?? ""])),
    rows: rowsFrom(arts.slice(1), 2),
    addenda: (add ?? []).slice(1).map((r) => r[0] ?? "").filter(Boolean).join("\n"),
  };
}
export async function readHwpx(buf: ArrayBuffer): Promise<FormData> {
  const { default: JSZip } = await import("jszip");
  let zip: InstanceType<typeof JSZip>;
  try { zip = await JSZip.loadAsync(buf); } catch { throw new Error(BROKEN("한글(HWPX)")); }
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
  if (!names.length) throw new Error("HWPX 본문을 찾지 못했습니다. 한글에서 'HWPX'로 저장한 파일인지 확인해 주세요");
  return readHwpxSections(await Promise.all(names.map((n) => zip.file(n)!.async("string"))));
}

// 파일 이름으로 형식을 고른다. 옛 한글(.hwp)·PDF는 받지 않는다
export async function readForm(name: string, buf: ArrayBuffer): Promise<FormData> {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "xlsx") return readXlsx(buf);
  if (ext === "hwpx") return readHwpx(buf);
  if (ext === "hwp") throw new Error("옛 한글 파일(.hwp)은 읽지 못합니다. 한글에서 '다른 이름으로 저장 → HWPX'로 저장해 올려 주세요");
  throw new Error("엑셀(.xlsx)이나 한글(.hwpx) 서식 파일만 올릴 수 있습니다");
}
