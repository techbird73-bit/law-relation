// 사용자 매뉴얼 원고(content.mjs)를 한글 HWPX 문서로 만든다. 한글이 만든 빈 문서(hwpx_tpl)를 틀로 쓴다
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { META, BLOCKS } from "../content.mjs";
const require = createRequire(import.meta.url);
const JSZip = require("../../../web/node_modules/jszip");
const sharp = require("../../../web/node_modules/sharp");

const OUT = process.argv[2] ?? "KorLawWeave_사용자매뉴얼.hwpx";
const LIMIT = process.argv[3] ? +process.argv[3] : Infinity; // 시험용: 앞 블록 몇 개만
const TPL = "tools/hwpx_tpl/";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const MM = 283.465; // 1mm = HWPUNIT
const BODY_W = 42520; // A4 좌우 여백 30mm 뺀 본문 폭(150mm)

// ── 머리(header.xml): 맑은 고딕 글꼴과 이 문서용 글자·문단·테두리 모양을 덧붙인다
const NAVY = "#1B3A6B", BLUE = "#2563EB", GRAY = "#5B6474", RED = "#E8222E";
let header = readFileSync(TPL + "header.xml", "utf8");
const FONT = (id) => `<hh:font id="${id}" face="맑은 고딕" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font>`;
header = header.replace(/<hh:fontface lang="(\w+)" fontCnt="2">([\s\S]*?)<\/hh:fontface>/g, (_, lang, inner) => `<hh:fontface lang="${lang}" fontCnt="3">${inner}${FONT(2)}</hh:fontface>`);

const bfs = [];
const border = (type, color = "#C9D1DC") => ["left", "right", "top", "bottom"].map((s) => `<hh:${s}Border type="${type}" width="0.12 mm" color="${color}"/>`).join("");
const addBF = (borderType, fill, color) => {
  const id = 3 + bfs.length;
  bfs.push(`<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${border(borderType, color)}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${fill ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#000000" alpha="0"/></hc:fillBrush>` : ""}</hh:borderFill>`);
  return id;
};
const BF = {
  cell: addBF("SOLID", "#FFFFFF"), head: addBF("SOLID", "#1B3A6B", "#1B3A6B"), tip: addBF("SOLID", "#EEF4FF", "#BFD3F5"),
  num: addBF("SOLID", "#FDECEC", "#F3B5B8"), coverBand: addBF("NONE", "#1B3A6B"), soft: addBF("SOLID", "#F4F6FA"),
};

const cps = [], PT = {};
const addCP = (pt, { color = "#222222", bold = false } = {}) => {
  const id = 5 + cps.length;
  PT[id] = pt;
  const f = `hangul="2" latin="2" hanja="2" japanese="2" other="2" symbol="2" user="2"`;
  const z = (v) => `hangul="${v}" latin="${v}" hanja="${v}" japanese="${v}" other="${v}" symbol="${v}" user="${v}"`;
  cps.push(`<hh:charPr id="${id}" height="${Math.round(pt * 100)}" textColor="${color}" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="2"><hh:fontRef ${f}/><hh:ratio ${z(100)}/><hh:spacing ${z(0)}/><hh:relSz ${z(100)}/><hh:offset ${z(0)}/>${bold ? "<hh:bold/>" : ""}</hh:charPr>`);
  return id;
};
const CP = {
  body: addCP(10.5), bodyB: addCP(10.5, { bold: true }), h1: addCP(24, { color: NAVY, bold: true }), chapNo: addCP(13, { color: BLUE, bold: true }),
  h2: addCP(15, { color: NAVY, bold: true }), lead: addCP(10.5, { color: "#3A4352" }), cap: addCP(9, { color: GRAY }),
  coverT: addCP(30, { color: "#FFFFFF", bold: true }), coverS: addCP(14, { color: "#DCE6F7" }), white: addCP(10, { color: "#FFFFFF", bold: true }),
  cell: addCP(9.5), cellB: addCP(9.5, { bold: true }), num: addCP(11, { color: RED, bold: true }), tipB: addCP(10, { color: BLUE, bold: true }),
  tip: addCP(10), toc: addCP(12), tocB: addCP(12, { color: NAVY, bold: true }), coverD: addCP(11, { color: "#FFFFFF" }),
};

const pps = [];
const addPP = ({ align = "LEFT", prev = 0, next = 0, line = 160, left = 0, indent = 0, keepNext = 0, breakBefore = 0 } = {}) => {
  const id = 12 + pps.length;
  pps.push(`<hh:paraPr id="${id}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="0" suppressLineNumbers="0" checked="0"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="1" keepWithNext="${keepNext}" keepLines="0" pageBreakBefore="${breakBefore}" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hh:margin><hc:intent value="${indent}" unit="HWPUNIT"/><hc:left value="${left}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/><hh:border borderFillIDRef="2" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`);
  return id;
};
const PP = {
  body: addPP({ next: 500 }), center: addPP({ align: "CENTER", prev: 300, next: 200, line: 100 }), cap: addPP({ align: "CENTER", next: 600 }),
  h1: addPP({ next: 600, keepNext: 1 }), chapNo: addPP({ prev: 4000, next: 200, keepNext: 1 }), h2: addPP({ prev: 1200, next: 500, keepNext: 1 }),
  item: addPP({ left: 1000, next: 400 }), itemH: addPP({ prev: 200, next: 100, keepNext: 1 }), cell: addPP({ line: 140 }),
  cellC: addPP({ align: "CENTER", line: 140 }), toc: addPP({ left: 600, next: 300 }), cover: addPP({ align: "LEFT", line: 130 }),
};
const bump = (xml, tag, list) => xml.replace(new RegExp(`<hh:${tag} itemCnt="(\\d+)">`), (_, n) => `<hh:${tag} itemCnt="${+n + list.length}">`)
  .replace(`</hh:${tag}>`, list.join("") + `</hh:${tag}>`);
header = bump(header, "borderFills", bfs);
header = bump(header, "charProperties", cps);
header = bump(header, "paraProperties", pps);

// ── 본문 조각
const run = (cp, text) => `<hp:run charPrIDRef="${cp}"><hp:t>${esc(text)}</hp:t></hp:run>`;
const P = (pp, runs, { pageBreak = 0 } = {}) => `<hp:p id="0" paraPrIDRef="${pp}" styleIDRef="0" pageBreak="${pageBreak}" columnBreak="0" merged="0">${runs}</hp:p>`;
const para = (pp, cp, text, o) => P(pp, run(cp, text), o);
let objId = 1000;

// 셀 높이 추정: 한글이 저장 파일의 셀 높이를 그대로 쓰므로 글자 수와 셀 폭으로 줄 수를 어림한다
function estH(xml, width) {
  const usable = width - 1020 - 200;
  let h = 560 + 300;
  for (const par of xml.split("<hp:p ").slice(1)) {
    let w = 0, pt = 10;
    for (const [, cp, t] of par.matchAll(/charPrIDRef="(\d+)"><hp:t>([^<]*)<\/hp:t>/g)) {
      const size = PT[cp] ?? 10; pt = Math.max(pt, size);
      const text = t.replace(/&\w+;/g, "x");
      for (const ch of text) w += size * 100 * (ch.charCodeAt(0) < 0x250 ? 0.56 : 1.0);
    }
    h += Math.max(1, Math.ceil(w / usable)) * pt * 100 * 1.65;
  }
  return Math.round(h);
}

// 표: cells[r][c] = 셀 문단 XML, widths = 열 비율
function table(cells, widths, { headRow = false, bf = BF.cell, headBf = BF.head, width = BODY_W, cellBf } = {}) {
  const sum = widths.reduce((a, b) => a + b, 0);
  const ws = widths.map((w) => Math.round((width * w) / sum));
  ws[ws.length - 1] += width - ws.reduce((a, b) => a + b, 0);
  const rowH = cells.map((row) => Math.max(...row.map((c, ci) => estH(c, ws[ci]))));
  const rows = cells.map((row, r) => `<hp:tr>${row.map((c, ci) => {
    const b = headRow && r === 0 ? headBf : cellBf ? cellBf(r, ci) : bf;
    return `<hp:tc name="" header="${headRow && r === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${b}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${c}</hp:subList><hp:cellAddr colAddr="${ci}" rowAddr="${r}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${ws[ci]}" height="${rowH[r]}"/><hp:cellMargin left="510" right="510" top="280" bottom="280"/></hp:tc>`;
  }).join("")}</hp:tr>`).join("");
  const id = objId++;
  return P(PP.body, `<hp:run charPrIDRef="${CP.body}"><hp:tbl id="${id}" zOrder="${id}" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="${headRow ? 1 : 0}" rowCnt="${cells.length}" colCnt="${widths.length}" cellSpacing="0" borderFillIDRef="${bf}" noAdjust="0"><hp:sz width="${width}" widthRelTo="ABSOLUTE" height="${rowH.reduce((a, b) => a + b, 0)}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="0" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="400"/><hp:inMargin left="510" right="510" top="280" bottom="280"/>${rows}</hp:tbl><hp:t/></hp:run>`);
}

// 그림: 본문 폭에 맞추되 높이가 maxH를 넘으면 줄인다
const images = [];
async function picture(name, maxH = 150 * MM) {
  const file = `img/${name}.jpg`;
  const m = await sharp(file).metadata();
  let w = BODY_W, h = Math.round((BODY_W * m.height) / m.width);
  if (h > maxH) { w = Math.round((w * maxH) / h); h = Math.round(maxH); }
  const bid = `image${images.length + 1}`;
  images.push({ bid, file });
  const ow = m.width * 75, oh = m.height * 75; // 96dpi 기준 원본 크기
  const id = objId++;
  return P(PP.center, `<hp:run charPrIDRef="${CP.body}"><hp:pic id="${id}" zOrder="${id}" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${Math.round(w / 2)}" centerY="${Math.round(h / 2)}" rotateimage="1"/><hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo><hc:img binaryItemIDRef="${bid}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect><hp:imgClip left="0" right="${ow}" top="0" bottom="${oh}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${ow}" dimheight="${oh}"/><hp:effects/><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="CENTER" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>${esc(name)}</hp:shapeComment></hp:pic><hp:t/></hp:run>`);
}

const box = (label, text, bf, labelCp = CP.tipB) => table([[P(PP.cell, run(labelCp, label + "  ") + run(CP.tip, text))]], [1], { bf });

// ── 블록별 출력
let figNo = 0;
const out = [];
const blocks = BLOCKS.slice(0, LIMIT);
// 표지: 남색 띠 표 한 칸 + 목차
const secPr = readFileSync(TPL + "section0.xml", "utf8").match(/<hp:secPr[\s\S]*?<\/hp:secPr><hp:ctrl>[\s\S]*?<\/hp:ctrl>/)[0];
out.push(P(PP.cover, `<hp:run charPrIDRef="${CP.body}">${secPr}<hp:ctrl><hp:pageNum pos="BOTTOM_CENTER" formatType="DIGIT" sideChar="-"/></hp:ctrl><hp:t/></hp:run>`));
for (let i = 0; i < 7; i++) out.push(para(PP.cover, CP.toc, " "));
out.push(table([[
  P(PP.cover, run(CP.coverD, " ")) + P(PP.cover, run(CP.coverD, " ")) + P(PP.cover, run(CP.coverS, "KorLawWeave")) + P(PP.cover, run(CP.coverT, "로위브 사용자 매뉴얼")) + P(PP.cover, run(CP.coverS, META.sub)) +
  P(PP.cover, run(CP.coverD, " ")) + P(PP.cover, run(CP.coverD, META.date)) + P(PP.cover, run(CP.coverD, META.url)) + P(PP.cover, run(CP.coverD, " ")) + P(PP.cover, run(CP.coverD, " ")),
]], [1], { bf: BF.coverBand }));
out.push(para(PP.h2, CP.h2, "차례", { pageBreak: 1 }));
for (const b of blocks.filter((b) => b.t === "chapter")) out.push(P(PP.toc, run(CP.tocB, `${b.no}장  `) + run(CP.toc, `${b.title} — ${b.lead}`)));
out.push(box("이 매뉴얼 보는 법", "화면 캡처의 빨간 테두리와 번호는 설명 표의 번호와 짝입니다. 화면을 보며 순서대로 따라 하면 됩니다.", BF.tip));

for (const b of blocks) {
  if (b.t === "chapter") {
    out.push(P(PP.chapNo, run(CP.chapNo, `제${b.no}장`), { pageBreak: 1 }));
    out.push(para(PP.h1, CP.h1, b.title));
    out.push(para(PP.body, CP.lead, b.lead));
    continue;
  }
  // 화면 설명은 제목·그림·표가 한 쪽에 모이도록 새 쪽에서 시작한다(장 표지 바로 뒤는 이어 쓴다)
  const prev = blocks[blocks.indexOf(b) - 1];
  out.push(para(PP.h2, CP.h2, b.title, { pageBreak: b.t === "screen" && prev?.t !== "chapter" ? 1 : 0 }));
  if (b.lead) out.push(para(PP.body, CP.lead, b.lead));
  if (b.t === "text") {
    for (const it of b.items) { out.push(P(PP.itemH, run(CP.bodyB, "■ " + it.h))); out.push(para(PP.item, CP.body, it.d)); }
  } else if (b.t === "table") {
    const cells = [b.head.map((h) => P(PP.cellC, run(CP.white, h))), ...b.rows.map((r) => r.map((c, i) => P(PP.cell, run(i === 0 ? CP.cellB : CP.cell, c))))];
    out.push(table(cells, b.widths, { headRow: true }));
  } else if (b.t === "flow") {
    const cells = [["단계", "할 일", "방법"].map((h) => P(PP.cellC, run(CP.white, h))),
      ...b.steps.map((s, i) => [P(PP.cellC, run(CP.num, String(i + 1))), P(PP.cell, run(CP.cellB, s.h)), P(PP.cell, run(CP.cell, s.d))])];
    out.push(table(cells, [0.8, 1.8, 5.4], { headRow: true }));
  } else if (b.t === "screen") {
    // 설명이 많으면 그림을 낮춰 표·도움말까지 한 쪽에 들어가게 한다
    out.push(await picture(b.img, (b.points.length > 5 ? 85 : b.points.length > 3 ? 105 : 120) * MM));
    out.push(para(PP.cap, CP.cap, `그림 ${++figNo}. ${b.title.replace(/^\d+-\d+\.\s*/, "")}`));
    const cells = [["번호", "항목", "설명"].map((h) => P(PP.cellC, run(CP.white, h))),
      ...b.points.map((p) => [P(PP.cellC, run(CP.num, p.n ? String(p.n) : "•")), P(PP.cell, run(CP.cellB, p.h)), P(PP.cell, run(CP.cell, p.d))])];
    out.push(table(cells, [0.8, 2, 5.2], { headRow: true }));
    if (b.tip) out.push(box("도움말", b.tip, BF.tip));
  }
}

// ── 묶기
const tplSec = readFileSync(TPL + "section0.xml", "utf8");
const secOpen = tplSec.slice(0, tplSec.indexOf("<hp:p "));
const section = secOpen + out.join("") + "</hs:sec>";
let hpf;
const manifestImgs = images.map((im) => `<opf:item id="${im.bid}" href="BinData/${im.bid}.jpg" media-type="image/jpg" isEmbeded="1"/>`).join("");
const NS = tplSec.match(/<hs:sec ([^>]*)>/)[1].replace(/xmlns:hs="[^"]*"/, "");
hpf = `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><opf:package ${NS} version="" unique-identifier="" id=""><opf:metadata><opf:title>${esc(META.title)}</opf:title><opf:language>ko</opf:language><opf:meta name="creator" content="text">KorLawWeave</opf:meta><opf:meta name="subject" content="text">사용자 매뉴얼</opf:meta><opf:meta name="description" content="text"/><opf:meta name="CreatedDate" content="text">2026-11-20 12:00:00</opf:meta><opf:meta name="ModifiedDate" content="text">2026-11-20 12:00:00</opf:meta><opf:meta name="keyword" content="text"/></opf:metadata><opf:manifest><opf:item id="header" href="Contents/header.xml" media-type="application/xml"/>${manifestImgs}<opf:item id="section0" href="Contents/section0.xml" media-type="application/xml"/><opf:item id="settings" href="settings.xml" media-type="application/xml"/></opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`;

const zip = new JSZip();
zip.file("mimetype", "application/hwp+zip", { compression: "STORE" });
zip.file("version.xml", readFileSync(TPL + "version.xml"));
zip.file("Contents/header.xml", header);
zip.file("Contents/section0.xml", section);
for (const im of images) zip.file(`BinData/${im.bid}.jpg`, readFileSync(im.file), { compression: "STORE" });
zip.file("Preview/PrvText.txt", META.title);
zip.file("settings.xml", readFileSync(TPL + "settings.xml"));
zip.file("META-INF/container.xml", readFileSync(TPL + "container.xml"));
zip.file("META-INF/manifest.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes" ?><odf:manifest xmlns:odf="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"/>`);
zip.file("Contents/content.hpf", hpf);
const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", mimeType: "application/hwp+zip" });
writeFileSync(OUT, buf);
console.log(OUT, (buf.length / 1048576).toFixed(1) + "MB", "그림", images.length, "블록", blocks.length);
