// 법령 전체 개정안 표준 서식 만들기: 현행 조문을 채운 엑셀(안내·조문·부칙 시트)과 한글 HWPX(정보 표·조문 표·부칙 표)
// 서식 모양은 amendLawFile.ts가 읽는 모양과 짝이다. 하나를 바꾸면 다른 하나와 테스트(amendLawFile.test.ts)도 함께 고친다
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { FORM_VERSION, GUIDE, HEAD, INFO, type CurArticle, type FormMeta } from "./amendLawForm.ts";
import * as TPL from "./data/hwpxTpl.ts";

const infoRows = (m: FormMeta): [string, string][] =>
  [[INFO.name, m.name], [INFO.law, String(m.law)], [INFO.mst, m.mst], [INFO.made, m.made], [INFO.ver, FORM_VERSION]];

export async function buildXlsx(meta: FormMeta, arts: CurArticle[]): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "KorLawWeave";
  const guide = wb.addWorksheet("안내");
  guide.addRow([`「${meta.name}」 전부개정안 작성 서식`]).font = { bold: true, size: 14 };
  guide.addRow([]);
  GUIDE.forEach((g, i) => guide.addRow([`${i + 1}. ${g}`]));
  guide.addRow([]);
  for (const [k, v] of infoRows(meta)) { const r = guide.addRow([k, v]); r.getCell(1).font = { bold: true }; }
  guide.columns = [{ width: 26 }, { width: 60 }];

  const ws = wb.addWorksheet("조문");
  const head = ws.addRow([...HEAD]);
  head.font = { bold: true };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3ECF8" } }; });
  for (const a of arts) {
    const r = ws.addRow([a.label, a.label, a.title, a.body]);
    r.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F3F6" } };
    r.alignment = { vertical: "top", wrapText: true };
  }
  ws.columns = [{ width: 13 }, { width: 13 }, { width: 24 }, { width: 100 }];
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const ad = wb.addWorksheet("부칙");
  ad.addRow(["부칙 본문(한 칸에 문단 하나씩, 또는 한 칸에 전부)"]).font = { bold: true };
  ad.columns = [{ width: 110 }];
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// ── HWPX: 한글 빈 문서 틀(hwpxTpl)의 머리에 글꼴·글자·문단·테두리 모양을 덧붙이고 본문에 표 세 개를 넣는다
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const BODY_W = 42520; // A4 좌우 여백 30mm 뺀 본문 폭

function makeHeader() {
  let header = TPL.header;
  const font = `<hh:font id="2" face="맑은 고딕" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font>`;
  header = header.replace(/<hh:fontface lang="(\w+)" fontCnt="2">([\s\S]*?)<\/hh:fontface>/g, (_, lang, inner) => `<hh:fontface lang="${lang}" fontCnt="3">${inner}${font}</hh:fontface>`);
  const side = (c: string) => ["left", "right", "top", "bottom"].map((s) => `<hh:${s}Border type="SOLID" width="0.12 mm" color="${c}"/>`).join("");
  const bf = (id: number, fill: string, line: string) => `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${side(line)}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/><hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#000000" alpha="0"/></hc:fillBrush></hh:borderFill>`;
  const bfs = [bf(3, "#FFFFFF", "#9AA4B2"), bf(4, "#E3ECF8", "#9AA4B2"), bf(5, "#F1F3F6", "#9AA4B2")];
  const z = (v: number) => ["hangul", "latin", "hanja", "japanese", "other", "symbol", "user"].map((k) => `${k}="${v}"`).join(" ");
  const cp = (id: number, pt: number, bold = false, color = "#222222") => `<hh:charPr id="${id}" height="${pt * 100}" textColor="${color}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${z(2)}/><hh:ratio ${z(100)}/><hh:spacing ${z(0)}/><hh:relSz ${z(100)}/><hh:offset ${z(0)}/>${bold ? "<hh:bold/>" : ""}</hh:charPr>`;
  const cps = [cp(5, 10), cp(6, 10, true), cp(7, 15, true, "#1B3A6B"), cp(8, 9.5), cp(9, 9.5, true), cp(10, 12, true, "#1B3A6B")];
  const pp = (id: number, next: number, line = 160, align = "LEFT") => `<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="0" suppressLineNumbers="0" checked="0"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="1" keepWithNext="0" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="0" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/><hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`;
  const pps = [pp(12, 400), pp(13, 0, 140), pp(14, 0, 140, "CENTER")];
  const bump = (xml: string, tag: string, list: string[]) => xml.replace(new RegExp(`<hh:${tag} itemCnt="(\\d+)">`), (_, n) => `<hh:${tag} itemCnt="${+n + list.length}">`)
    .replace(`</hh:${tag}>`, list.join("") + `</hh:${tag}>`);
  return bump(bump(bump(header, "borderFills", bfs), "charProperties", cps), "paraProperties", pps);
}
const CP = { body: 5, bodyB: 6, title: 7, cell: 8, cellB: 9, h2: 10 };
const PP = { body: 12, cell: 13, cellC: 14 };
const BF = { cell: 3, head: 4, fixed: 5 };

const run = (cp: number, t: string) => `<hp:run charPrIDRef="${cp}"><hp:t>${esc(t)}</hp:t></hp:run>`;
const P = (pp: number, runs: string) => `<hp:p id="0" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${runs}</hp:p>`;
// 셀 글자: 줄마다 문단 하나(빈 칸도 문단 하나는 있어야 한다)
const cellText = (text: string, cp = CP.cell, pp = PP.cell) => (text ? text.split("\n") : [""]).map((l) => P(pp, run(cp, l))).join("");

// 셀 높이 어림: 한글은 저장된 셀 높이로 처음 그리므로 글자 수와 셀 폭으로 줄 수를 어림한다(열면 한글이 다시 맞춘다)
function estH(text: string, width: number) {
  const usable = width - 1020 - 200;
  let h = 860;
  for (const line of (text || " ").split("\n")) {
    let w = 0;
    for (const ch of line) w += 950 * (ch.charCodeAt(0) < 0x250 ? 0.56 : 1);
    h += Math.max(1, Math.ceil(w / usable)) * 950 * 1.45;
  }
  return Math.round(h);
}
let objId = 1000;
type Cell = { text: string; bf?: number; cp?: number; pp?: number };
function table(rows: Cell[][], widths: number[], headRow: boolean) {
  const sum = widths.reduce((a, b) => a + b, 0);
  const ws = widths.map((w) => Math.round((BODY_W * w) / sum));
  ws[ws.length - 1] += BODY_W - ws.reduce((a, b) => a + b, 0);
  const rowH = rows.map((r) => Math.max(...r.map((c, i) => estH(c.text, ws[i]))));
  const trs = rows.map((r, ri) => `<hp:tr>${r.map((c, ci) => `<hp:tc name="" header="${headRow && ri === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${c.bf ?? BF.cell}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="TOP" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${cellText(c.text, c.cp, c.pp)}</hp:subList><hp:cellAddr colAddr="${ci}" rowAddr="${ri}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${ws[ci]}" height="${rowH[ri]}"/><hp:cellMargin left="510" right="510" top="280" bottom="280"/></hp:tc>`).join("")}</hp:tr>`).join("");
  const id = objId++;
  return P(PP.body, `<hp:run charPrIDRef="${CP.body}"><hp:tbl id="${id}" zOrder="${id}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${headRow ? 1 : 0}" rowCnt="${rows.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${BF.cell}" noAdjust="0"><hp:sz width="${BODY_W}" widthRelTo="ABSOLUTE" height="${rowH.reduce((a, b) => a + b, 0)}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="400"/><hp:inMargin left="510" right="510" top="280" bottom="280"/>${trs}</hp:tbl><hp:t/></hp:run>`);
}
const headCells = (names: readonly string[]): Cell[] => names.map((t) => ({ text: t, bf: BF.head, cp: CP.cellB, pp: PP.cellC }));

export async function buildHwpx(meta: FormMeta, arts: CurArticle[]): Promise<Uint8Array> {
  const out: string[] = [];
  const secPr = TPL.section.match(/<hp:secPr[\s\S]*?<\/hp:secPr><hp:ctrl>[\s\S]*?<\/hp:ctrl>/)![0];
  out.push(P(PP.body, `<hp:run charPrIDRef="${CP.title}">${secPr}<hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl><hp:t>${esc(`「${meta.name}」 전부개정안 작성 서식`)}</hp:t></hp:run>`));
  out.push(table([headCells(["항목", "내용"]), ...infoRows(meta).map(([k, v]): Cell[] => [{ text: k, cp: CP.cellB }, { text: v }])], [1, 2.4], true));
  GUIDE.forEach((g, i) => out.push(P(PP.body, run(CP.body, `${i + 1}. ${g}`))));
  out.push(P(PP.body, run(CP.h2, "조문")));
  out.push(table([headCells(HEAD), ...arts.map((a): Cell[] => [{ text: a.label, bf: BF.fixed }, { text: a.label }, { text: a.title }, { text: a.body }])], [1.4, 1.4, 1.7, 6.6], true));
  out.push(P(PP.body, run(CP.h2, "부칙")));
  out.push(table([headCells(["부칙 본문"]), [{ text: "" }]], [1], true));

  const open = TPL.section.slice(0, TPL.section.indexOf("<hp:p "));
  const ns = TPL.section.match(/<hs:sec ([^>]*)>/)![1].replace(/xmlns:hs="[^"]*"/, "");
  const now = new Date().toISOString().slice(0, 19).replace("T", " ");
  const hpf = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><opf:package ${ns} version="" unique-identifier="" id=""><opf:metadata><opf:title>${esc(meta.name)} 전부개정안 작성 서식</opf:title><opf:language>ko</opf:language><opf:meta name="creator" content="text">KorLawWeave</opf:meta><opf:meta name="subject" content="text">개정안 서식</opf:meta><opf:meta name="description" content="text"/><opf:meta name="CreatedDate" content="text">${now}</opf:meta><opf:meta name="ModifiedDate" content="text">${now}</opf:meta><opf:meta name="keyword" content="text"/></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/><opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;
  const zip = new JSZip();
  zip.file("mimetype", "application/hwp+zip", { compression: "STORE" });
  zip.file("version.xml", TPL.version);
  zip.file("Contents/header.xml", makeHeader());
  zip.file("Contents/section0.xml", open + out.join("") + "</hs:sec>");
  zip.file("Preview/PrvText.txt", `${meta.name} 전부개정안 작성 서식`);
  zip.file("settings.xml", TPL.settings);
  zip.file("META-INF/container.xml", TPL.container);
  zip.file("META-INF/manifest.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`);
  zip.file("Contents/content.hpf", hpf);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE", mimeType: "application/hwp+zip" });
}
