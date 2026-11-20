// 관리자 매뉴얼용 PowerPoint(OOXML) 그리기 도구: 글상자·도형·표·화살표 선·코드 상자와 파일 묶기(라이브러리 없이 직접 쓴다)
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const JSZip = require("../../web/node_modules/jszip");

export const EMU = 914400, W = 13.333, H = 7.5;
const e = (inch) => Math.round(inch * EMU);
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const FONT = "맑은 고딕", MONO = "Consolas";
// 법전 느낌: 짙은 남색 + 금색, 종이색 바탕. 관계 유형 색은 웹 화면(globals.css)과 같다
export const C = {
  ink: "1F2937", sub: "5B6474", navy: "1B2A49", deep: "111C33", gold: "B8924A", goldSoft: "F3EBDD", paper: "F7F5F0",
  line: "D9D4C7", white: "FFFFFF", blue: "2563EB", red: "B23A2E", green: "2F8A5B", tip: "EEF4FF", tipLine: "BFD3F5",
  warn: "FFF4E5", warnLine: "F2C38B", code: "1E2533", codeInk: "E6E9EF",
  cite: "3A76C4", deleg: "2F8A5B", special: "D0662A", similar: "8E44AD", coamend: "B03A48", concept: "0F8A8A", ordin: "C9902A", whole: "6D5AA8",
};
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;

// 글자 폭 어림(맑은 고딕: 한글 1em, 영숫자·공백 약 0.55em, 고정폭 0.6em)
export const textW = (s, pt, mono = false) => [...String(s)].reduce((w, ch) => w + (mono ? (ch.charCodeAt(0) < 0x250 ? 0.6 : 1.1) : ch.charCodeAt(0) < 0x250 ? 0.55 : 1.0), 0) * pt / 72;
export const lines = (s, pt, wIn, mono = false) => String(s).split("\n").reduce((n, part) => n + Math.max(1, Math.ceil(textW(part, pt, mono) / Math.max(0.5, wIn))), 0);
export const lineH = (pt, sp = 1.2) => (pt * sp) / 72;

const run = (r) => `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${Math.round(r.sz * 100)}" b="${r.b ? 1 : 0}" i="${r.i ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${r.color ?? C.ink}"/></a:solidFill><a:latin typeface="${r.mono ? MONO : FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`;

export class Slide {
  constructor(bg) { this.items = []; this.id = 2; this.bg = bg; }
  nid() { return this.id++; }
  // paras: [[run, ...], ...] 또는 run 하나짜리 배열. run = {t, sz, b, color, mono}
  text(x, y, w, h, paras, { fill, line, lineW = 9525, anchor = "t", align = "l", inset = 0.08, geom = "rect", radius, sp = 1.15, after = 0, name } = {}) {
    const ps = paras.map((runs) => {
      const rs = (Array.isArray(runs) ? runs : [runs]).map(run).join("");
      return `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="${Math.round(sp * 100000)}"/></a:lnSpc><a:spcAft><a:spcPts val="${Math.round(after * 100)}"/></a:spcAft></a:pPr>${rs}</a:p>`;
    }).join("");
    const g = geom === "roundRect" ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${radius ?? 8000}"/></a:avLst></a:prstGeom>` : `<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>`;
    const id = this.nid();
    this.items.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name ?? "글상자 " + id)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm>${g}${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}${line ? `<a:ln w="${lineW}"><a:solidFill><a:srgbClr val="${line}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>"}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${e(inset)}" tIns="${e(inset)}" rIns="${e(inset)}" bIns="${e(inset)}" anchor="${anchor}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${ps}</p:txBody></p:sp>`);
  }
  shape(x, y, w, h, opt = {}) { this.text(x, y, w, h, [[{ t: "", sz: 8 }]], { inset: 0, ...opt }); }
  // 곧은 화살표 선(끝에 화살촉). dash: "dash" 등
  arrow(x1, y1, x2, y2, { color = C.sub, w = 1.5, head = true, tail = false, dash } = {}) {
    const id = this.nid();
    const flipH = x2 < x1 ? ' flipH="1"' : "", flipV = y2 < y1 ? ' flipV="1"' : "";
    const x = Math.min(x1, x2), y = Math.min(y1, y2), cx = Math.abs(x2 - x1), cy = Math.abs(y2 - y1);
    this.items.push(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="연결선 ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flipH}${flipV}><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(cx)}" cy="${e(cy)}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${Math.round(w * 12700)}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ""}${tail ? '<a:headEnd type="triangle" w="med" len="med"/>' : ""}${head ? '<a:tailEnd type="triangle" w="med" len="med"/>' : ""}</a:ln></p:spPr></p:cxnSp>`);
  }
  // 표: rows[0]은 머리글. colW는 인치. 첫 열을 굵게(firstBold)
  table(x, y, colW, rows, { sz = 11, headSz, firstBold = true, mono = [] } = {}) {
    headSz = headSz ?? sz;
    const ln = (tag) => `<a:${tag} w="6350"><a:solidFill><a:srgbClr val="${C.line}"/></a:solidFill></a:${tag}>`;
    const rowH = rows.map((r, ri) => Math.max(...r.map((c, ci) => lines(c, ri ? sz : headSz, colW[ci] - 0.2, mono.includes(ci) && ri > 0) * lineH(ri ? sz : headSz) + 0.14)));
    const trs = rows.map((r, ri) => `<a:tr h="${e(rowH[ri])}">${r.map((c, ci) => {
      const head = ri === 0, bold = head || (firstBold && ci === 0), isMono = !head && mono.includes(ci);
      const paras = String(c).split("\n").map((t) => `<a:p><a:pPr algn="${head ? "ctr" : "l"}"/>${run({ t, sz: head ? headSz : sz, b: bold, mono: isMono, color: head ? C.white : ci === 0 && firstBold ? C.navy : C.ink })}</a:p>`).join("");
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paras}</a:txBody><a:tcPr marL="${e(0.09)}" marR="${e(0.09)}" marT="${e(0.05)}" marB="${e(0.05)}" anchor="ctr">${ln("lnL")}${ln("lnR")}${ln("lnT")}${ln("lnB")}<a:solidFill><a:srgbClr val="${head ? C.navy : ri % 2 ? C.white : C.paper}"/></a:solidFill></a:tcPr></a:tc>`;
    }).join("")}</a:tr>`).join("");
    const id = this.nid(), tw = colW.reduce((a, b) => a + b, 0), th = rowH.reduce((a, b) => a + b, 0);
    this.items.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="표 ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(tw)}" cy="${e(th)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${colW.map((w) => `<a:gridCol w="${e(w)}"/>`).join("")}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
    return th;
  }
  xml() {
    const bg = this.bg ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${this.bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${this.items.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
}

export async function save(slides, out, title) {
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="KorLawWeave 관리자"><a:themeElements><a:clrScheme name="KorLawWeave"><a:dk1><a:srgbClr val="${C.ink}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${C.navy}"/></a:dk2><a:lt2><a:srgbClr val="${C.paper}"/></a:lt2><a:accent1><a:srgbClr val="${C.navy}"/></a:accent1><a:accent2><a:srgbClr val="${C.gold}"/></a:accent2><a:accent3><a:srgbClr val="${C.cite}"/></a:accent3><a:accent4><a:srgbClr val="${C.deleg}"/></a:accent4><a:accent5><a:srgbClr val="${C.similar}"/></a:accent5><a:accent6><a:srgbClr val="${C.special}"/></a:accent6><a:hlink><a:srgbClr val="${C.blue}"/></a:hlink><a:folHlink><a:srgbClr val="${C.similar}"/></a:folHlink></a:clrScheme><a:fontScheme name="KorLawWeave"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
  const spTree0 = `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>`;
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${spTree0}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`;
  const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="빈 화면">${spTree0}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/${type}" Target="${target}"/>`;
  const rels = (items) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
  const OD = "officeDocument/2006/relationships/";
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", rels([rel("rId1", OD + "officeDocument", "ppt/presentation.xml"), rel("rId2", "package/2006/relationships/metadata/core-properties", "docProps/core.xml"), rel("rId3", OD + "extended-properties", "docProps/app.xml")]));
  zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>KorLawWeave</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-11-21T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-21T00:00:00Z</dcterms:modified></cp:coreProperties>`);
  zip.file("docProps/app.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office PowerPoint</Application><Slides>${slides.length}</Slides></Properties>`);
  zip.file("ppt/presentation.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${10 + i}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${e(W)}" cy="${e(H)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`);
  zip.file("ppt/_rels/presentation.xml.rels", rels([rel("rId1", OD + "slideMaster", "slideMasters/slideMaster1.xml"), rel("rId2", OD + "theme", "theme/theme1.xml"), rel("rId3", OD + "presProps", "presProps.xml"), rel("rId4", OD + "viewProps", "viewProps.xml"), rel("rId5", OD + "tableStyles", "tableStyles.xml"), ...slides.map((_, i) => rel(`rId${10 + i}`, OD + "slide", `slides/slide${i + 1}.xml`))]));
  zip.file("ppt/presProps.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr ${NS}/>`);
  zip.file("ppt/viewProps.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="72008" cy="72008"/></p:viewPr>`);
  zip.file("ppt/tableStyles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`);
  zip.file("ppt/theme/theme1.xml", theme);
  zip.file("ppt/slideMasters/slideMaster1.xml", master);
  zip.file("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([rel("rId1", OD + "slideLayout", "../slideLayouts/slideLayout1.xml"), rel("rId2", OD + "theme", "../theme/theme1.xml")]));
  zip.file("ppt/slideLayouts/slideLayout1.xml", layout);
  zip.file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([rel("rId1", OD + "slideMaster", "../slideMasters/slideMaster1.xml")]));
  slides.forEach((s, i) => {
    zip.file(`ppt/slides/slide${i + 1}.xml`, s.xml());
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([rel("rId1", OD + "slideLayout", "../slideLayouts/slideLayout1.xml")]));
  });
  const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  writeFileSync(out, buf);
  return buf.length;
}
