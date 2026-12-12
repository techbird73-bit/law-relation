// 소개자료 생성기용 OOXML(pptx) 쓰기 도구. 발표자료 폴더(로컬 전용)의 ooxml.mjs를 복사해 저장소에 둔다
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { extname } from "node:path";
const require = createRequire(import.meta.url);
const JSZip = require("../../web/node_modules/jszip");
const sharp = require("../../web/node_modules/sharp");

export const W = 13.333, H = 7.5, FONT = "맑은 고딕";
const EMU = 914400;
const e = (inch) => Math.round(inch * EMU);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
const OD = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";

// 글자 폭 어림(맑은 고딕: 한글 1em, 영숫자·공백 약 0.55em)
export const textW = (s, pt) => [...String(s)].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x250 ? 0.55 : 1.0), 0) * pt / 72;
export const nLines = (s, pt, wIn) => String(s).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(textW(l, pt) / Math.max(0.3, wIn))), 0);
const fillXml = (c, alpha) => c ? `<a:solidFill><a:srgbClr val="${c}">${alpha != null ? `<a:alpha val="${Math.round(alpha * 1000)}"/>` : ""}</a:srgbClr></a:solidFill>` : "<a:noFill/>";
const lnXml = (c, w = 1, dash) => c ? `<a:ln w="${Math.round(w * 12700)}"><a:solidFill><a:srgbClr val="${c}"/></a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ""}</a:ln>` : "<a:ln><a:noFill/></a:ln>";

export class Slide {
  constructor(bg) { this.items = []; this.rels = []; this.id = 2; this.bg = bg; this.trans = ""; }
  nid() { return this.id++; }
  // paras: 문단 배열. 문단은 글자 묶음 {t, sz, b, color, f(글꼴)} 하나 또는 배열
  text(x, y, w, h, paras, { fill, alpha, line, lineW, dash, anchor = "t", align = "l", inset = 0.06, geom = "rect", radius, sp = 1.12, after = 0, name } = {}) {
    if (!Array.isArray(paras)) paras = [paras];
    w = Math.max(0.02, w); h = Math.max(0.02, h); // 음수 크기는 PowerPoint가 파일을 열지 못한다
    const ps = paras.map((runs) => {
      const rs = (Array.isArray(runs) ? runs : [runs]).map((r) => `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${Math.round(r.sz * 100)}" b="${r.b ? 1 : 0}" i="${r.i ? 1 : 0}" dirty="0">${fillXml(r.color ?? "1F2937")}<a:latin typeface="${r.f ?? FONT}"/><a:ea typeface="${r.f ?? FONT}"/></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`).join("");
      const a = (Array.isArray(runs) ? runs[0] : runs)?.align ?? align;
      return `<a:p><a:pPr algn="${a}"><a:lnSpc><a:spcPct val="${Math.round(sp * 100000)}"/></a:lnSpc><a:spcAft><a:spcPts val="${Math.round(after * 100)}"/></a:spcAft></a:pPr>${rs}</a:p>`;
    }).join("");
    const g = geom === "roundRect" ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${radius ?? 12000}"/></a:avLst></a:prstGeom>` : `<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>`;
    const id = this.nid();
    this.items.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name ?? `텍스트 ${id}`)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm>${g}${fillXml(fill, alpha)}${lnXml(line, lineW, dash)}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${e(inset)}" tIns="${e(inset)}" rIns="${e(inset)}" bIns="${e(inset)}" anchor="${anchor}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${ps}</p:txBody></p:sp>`);
    return this;
  }
  shape(x, y, w, h, o = {}) { return this.text(x, y, w, h, [{ t: "", sz: 8 }], o); }
  // 선(화살표 가능): 시작·끝 좌표
  line(x1, y1, x2, y2, { color = "5B6474", w = 1.5, dash, head } = {}) {
    const id = this.nid(), flipH = x2 < x1 ? ' flipH="1"' : "", flipV = y2 < y1 ? ' flipV="1"' : "";
    this.items.push(`<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="선 ${id}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm${flipH}${flipV}><a:off x="${e(Math.min(x1, x2))}" y="${e(Math.min(y1, y2))}"/><a:ext cx="${e(Math.abs(x2 - x1))}" cy="${e(Math.abs(y2 - y1))}"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${Math.round(w * 12700)}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ""}${head ? '<a:tailEnd type="triangle" w="med" len="med"/>' : ""}</a:ln></p:spPr></p:cxnSp>`);
    return this;
  }
  // 그림: 상자 안에 비율을 지켜 넣는다(crop은 [왼, 위, 오른, 아래] 비율로 잘라 냄). 실제로 놓인 자리를 돌려준다
  image(file, box, meta, { crop = [0, 0, 0, 0], border = "D5DCE6", align = "c", valign = "m", descr } = {}) {
    const [x, y, bw, bh] = box;
    const iw = meta.width * (1 - crop[0] - crop[2]), ih = meta.height * (1 - crop[1] - crop[3]);
    const s = Math.min(bw / iw, bh / ih), w = iw * s, h = ih * s;
    const ox = align === "l" ? x : align === "r" ? x + bw - w : x + (bw - w) / 2;
    const oy = valign === "t" ? y : valign === "b" ? y + bh - h : y + (bh - h) / 2;
    const rid = `rId${this.rels.length + 2}`;
    this.rels.push({ rid, file });
    const id = this.nid(), src = crop.some((c) => c) ? `<a:srcRect l="${Math.round(crop[0] * 1e5)}" t="${Math.round(crop[1] * 1e5)}" r="${Math.round(crop[2] * 1e5)}" b="${Math.round(crop[3] * 1e5)}"/>` : "";
    this.items.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="그림 ${id}" descr="${esc(descr ?? file)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/>${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${e(ox)}" y="${e(oy)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${lnXml(border, 0.75)}</p:spPr></p:pic>`);
    return { x: ox, y: oy, w, h };
  }
  // 표: rows[0]은 머리글. colW는 인치, 행 높이는 글 길이로 어림(사용자 매뉴얼 생성기와 같은 방식)
  table(x, y, colW, rows, { sz = 12, headSz = 12, head = "1B3A6B", first = "1B3A6B", ink = "1F2937", band = "F4F6FA", border = "D5DCE6" } = {}) {
    const lh = (pt) => (pt * 1.2) / 72;
    const rowH = rows.map((r, ri) => Math.max(...r.map((c, ci) => nLines(c, ri ? sz : headSz, colW[ci] - 0.2) * lh(ri ? sz : headSz) + 0.18)));
    const ln = (tag) => `<a:${tag} w="6350"><a:solidFill><a:srgbClr val="${border}"/></a:solidFill></a:${tag}>`;
    const trs = rows.map((r, ri) => `<a:tr h="${e(rowH[ri])}">${r.map((c, ci) => {
      const hd = ri === 0, bold = hd || ci === 0, col = hd ? "FFFFFF" : ci === 0 ? first : ink;
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${hd ? "ctr" : "l"}"/><a:r><a:rPr lang="ko-KR" sz="${Math.round((hd ? headSz : sz) * 100)}" b="${bold ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${col}"/></a:solidFill><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${esc(c)}</a:t></a:r></a:p></a:txBody><a:tcPr marL="${e(0.12)}" marR="${e(0.12)}" marT="${e(0.07)}" marB="${e(0.07)}" anchor="ctr">${ln("lnL")}${ln("lnR")}${ln("lnT")}${ln("lnB")}<a:solidFill><a:srgbClr val="${hd ? head : ri % 2 ? "FFFFFF" : band}"/></a:solidFill></a:tcPr></a:tc>`;
    }).join("")}</a:tr>`).join("");
    const id = this.nid(), tw = colW.reduce((a, b) => a + b, 0), th = rowH.reduce((a, b) => a + b, 0);
    this.items.push(`<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="표 ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(tw)}" cy="${e(th)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${colW.map((w) => `<a:gridCol w="${e(w)}"/>`).join("")}</a:tblGrid>${trs}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`);
    return th;
  }
  // 장 전환(영상용): 페이드, 자동 넘김 초
  transition(sec) { this.trans = `<p:transition spd="med" advTm="${Math.round(sec * 1000)}"><p:fade/></p:transition>`; return this; }
  xml() {
    const bg = this.bg ? `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${this.bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld ${NS}><p:cSld>${bg}<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${this.items.join("")}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${this.trans}</p:sld>`;
  }
}

const metaCache = new Map();
export const meta = async (file) => { if (!metaCache.has(file)) metaCache.set(file, await sharp(file).metadata()); return metaCache.get(file); };

// 슬라이드 목록을 pptx 파일로 묶는다
export async function save(slides, out, { title = "KorLawWeave", colors = {} } = {}) {
  const C = { text: "1F2937", navy: "1B3A6B", soft: "F4F6FA", blue: "2563EB", ...colors };
  const rel = (id, type, target) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const rels = (list) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.join("")}</Relationships>`;
  const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="KorLawWeave"><a:themeElements><a:clrScheme name="KorLawWeave"><a:dk1><a:srgbClr val="${C.text}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${C.navy}"/></a:dk2><a:lt2><a:srgbClr val="${C.soft}"/></a:lt2><a:accent1><a:srgbClr val="${C.navy}"/></a:accent1><a:accent2><a:srgbClr val="7FB0F0"/></a:accent2><a:accent3><a:srgbClr val="5CC08D"/></a:accent3><a:accent4><a:srgbClr val="F0B45A"/></a:accent4><a:accent5><a:srgbClr val="E8222E"/></a:accent5><a:accent6><a:srgbClr val="8E44AD"/></a:accent6><a:hlink><a:srgbClr val="${C.blue}"/></a:hlink><a:folHlink><a:srgbClr val="8E44AD"/></a:folHlink></a:clrScheme><a:fontScheme name="KorLawWeave"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
  const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`;
  const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} preserve="1"><p:cSld name="빈 화면"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const zip = new JSZip();
  const media = new Map(); // 원본 경로 → media 이름
  slides.forEach((s) => s.rels.forEach((r) => { if (!media.has(r.file)) media.set(r.file, `img${media.size + 1}${extname(r.file).toLowerCase()}`); }));
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>`);
  zip.file("_rels/.rels", rels([rel("rId1", OD + "officeDocument", "ppt/presentation.xml"), rel("rId2", "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties", "docProps/core.xml"), rel("rId3", OD + "extended-properties", "docProps/app.xml")]));
  zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(title)}</dc:title><dc:creator>KorLawWeave</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-12-06T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-12-06T00:00:00Z</dcterms:modified></cp:coreProperties>`);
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
    zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([rel("rId1", OD + "slideLayout", "../slideLayouts/slideLayout1.xml"), ...s.rels.map((r) => rel(r.rid, OD + "image", `../media/${media.get(r.file)}`))]));
  });
  for (const [file, name] of media) zip.file(`ppt/media/${name}`, readFileSync(file));
  writeFileSync(out, await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  console.log("저장", out, slides.length, "장");
}
