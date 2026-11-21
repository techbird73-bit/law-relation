// 사용자 매뉴얼 원고(content.mjs)를 PowerPoint(.pptx)로 만든다. 라이브러리 없이 OOXML을 직접 쓴다
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { META, BLOCKS } from "../content.mjs";
const require = createRequire(import.meta.url);
const JSZip = require("../../../web/node_modules/jszip");
const sharp = require("../../../web/node_modules/sharp");

const OUT = process.argv[2] ?? "KorLawWeave_사용자매뉴얼.pptx";
const EMU = 914400, W = 13.333, H = 7.5;
const e = (inch) => Math.round(inch * EMU);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FONT = "맑은 고딕";
const C = { navy: "1B3A6B", deep: "0F2347", blue: "2563EB", red: "E8222E", soft: "F4F6FA", line: "D5DCE6", text: "1F2937", sub: "5B6474", white: "FFFFFF", tip: "EEF4FF", tipLine: "BFD3F5", ice: "C9D8F2" };
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;

// ── 글자 폭 어림(맑은 고딕: 한글 1em, 영숫자·공백 약 0.55em)
const textW = (s, pt) => [...String(s)].reduce((w, ch) => w + (ch.charCodeAt(0) < 0x250 ? 0.55 : 1.0), 0) * pt / 72;
const lines = (s, pt, wIn) => Math.max(1, Math.ceil(textW(s, pt) / Math.max(0.5, wIn)));
const lineH = (pt, sp = 1.2) => (pt * sp) / 72;

// ── 슬라이드 하나: 도형을 쌓아 XML로
class Slide {
  constructor(bg) { this.items = []; this.rels = []; this.id = 2; this.bg = bg; }
  nid() { return this.id++; }
  // runs: [{t, sz, b, color}] 또는 문단 배열 [[runs], ...]
  text(x, y, w, h, paras, { fill, line, anchor = "t", align = "l", inset = 0.08, geom = "rect", radius, sp = 1.15, after = 0 } = {}) {
    const ps = paras.map((runs) => {
      const rs = (Array.isArray(runs) ? runs : [runs]).map((r) => `<a:r><a:rPr lang="ko-KR" altLang="en-US" sz="${Math.round(r.sz * 100)}" b="${r.b ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${r.color ?? C.text}"/></a:solidFill><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`).join("");
      return `<a:p><a:pPr algn="${align}"><a:lnSpc><a:spcPct val="${Math.round(sp * 100000)}"/></a:lnSpc><a:spcAft><a:spcPts val="${Math.round(after * 100)}"/></a:spcAft></a:pPr>${rs}</a:p>`;
    }).join("");
    const g = geom === "roundRect" ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${radius ?? 8000}"/></a:avLst></a:prstGeom>` : `<a:prstGeom prst="${geom}"><a:avLst/></a:prstGeom>`;
    const id = this.nid();
    this.items.push(`<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="텍스트 ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm>${g}${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}${line ? `<a:ln w="9525"><a:solidFill><a:srgbClr val="${line}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>"}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="${e(inset)}" tIns="${e(inset)}" rIns="${e(inset)}" bIns="${e(inset)}" anchor="${anchor}" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${ps}</p:txBody></p:sp>`);
  }
  shape(x, y, w, h, { fill, line, geom = "rect", radius } = {}) { this.text(x, y, w, h, [[{ t: "", sz: 10 }]], { fill, line, geom, radius }); }
  image(name, x, y, w, h, descr) {
    const rid = `rId${this.rels.length + 2}`;
    this.rels.push({ rid, name });
    const id = this.nid();
    this.items.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="그림 ${id}" descr="${esc(descr ?? name)}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${e(x)}" y="${e(y)}"/><a:ext cx="${e(w)}" cy="${e(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:ln w="9525"><a:solidFill><a:srgbClr val="${C.line}"/></a:solidFill></a:ln></p:spPr></p:pic>`);
  }
  // 표: rows[0]은 머리글. colW는 인치, 행 높이는 내용으로 어림
  table(x, y, colW, rows, { sz = 12, headSz = 12 } = {}) {
    const ln = (tag) => `<a:${tag} w="6350"><a:solidFill><a:srgbClr val="${C.line}"/></a:solidFill></a:${tag}>`;
    const rowH = rows.map((r, ri) => Math.max(...r.map((c, ci) => lines(c, ri ? sz : headSz, colW[ci] - 0.2) * lineH(ri ? sz : headSz) + 0.16)));
    const trs = rows.map((r, ri) => `<a:tr h="${e(rowH[ri])}">${r.map((c, ci) => {
      const head = ri === 0, bold = head || ci === 0;
      return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${head ? "ctr" : "l"}"/><a:r><a:rPr lang="ko-KR" sz="${(head ? headSz : sz) * 100}" b="${bold ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${head ? C.white : ci === 0 ? C.navy : C.text}"/></a:solidFill><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/></a:rPr><a:t>${esc(c)}</a:t></a:r></a:p></a:txBody><a:tcPr marL="${e(0.1)}" marR="${e(0.1)}" marT="${e(0.06)}" marB="${e(0.06)}" anchor="ctr">${ln("lnL")}${ln("lnR")}${ln("lnT")}${ln("lnB")}<a:solidFill><a:srgbClr val="${head ? C.navy : ri % 2 ? C.white : C.soft}"/></a:solidFill></a:tcPr></a:tc>`;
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

const slides = [];
const M = 0.55; // 좌우 여백
const imgSize = {};
for (const f of new Set(["01_home", ...BLOCKS.filter((b) => b.img).map((b) => b.img)])) imgSize[f] = await sharp(`img/${f}.jpg`).metadata();

// 공통: 내용 슬라이드 머리(제목·설명)와 쪽 번호
function head(s, title, lead, no) {
  s.text(M, 0.35, W - 2 * M, 0.6, [[{ t: title, sz: 26, b: 1, color: C.navy }]], { inset: 0 });
  let y = 1.0;
  if (lead) { const n = lines(lead, 14, W - 2 * M); s.text(M, y, W - 2 * M, n * lineH(14) + 0.1, [[{ t: lead, sz: 14, color: C.sub }]], { inset: 0 }); y += n * lineH(14) + 0.25; }
  s.text(W - 1.6, H - 0.42, 1.1, 0.3, [[{ t: String(no), sz: 10, color: C.sub }]], { align: "r", inset: 0 });
  s.text(M, H - 0.42, 5, 0.3, [[{ t: "KorLawWeave 로위브 사용자 매뉴얼", sz: 10, color: C.sub }]], { inset: 0 });
  return Math.max(y, 1.25);
}

// 번호 설명 목록을 주어진 상자에 맞는 가장 큰 글씨로 그린다
function points(s, x, y, w, h, pts, { cols = 1 } = {}) {
  const colW = (w - (cols - 1) * 0.3) / cols;
  for (let d = 15; d >= 10; d--) {
    const hh = d + 1, textW_ = colW - 0.55;
    const heights = pts.map((p) => lines(p.h, hh, textW_) * lineH(hh) + lines(p.d, d, textW_) * lineH(d, 1.25) + 0.22);
    const perCol = Math.ceil(pts.length / cols);
    const colHeights = Array.from({ length: cols }, (_, c) => heights.slice(c * perCol, (c + 1) * perCol).reduce((a, b) => a + b, 0));
    if (Math.max(...colHeights) <= h || d === 10) {
      pts.forEach((p, i) => {
        const c = Math.floor(i / perCol), cx = x + c * (colW + 0.3);
        const cy = y + heights.slice(c * perCol, i).reduce((a, b) => a + b, 0);
        if (p.n) s.text(cx, cy + 0.02, 0.36, 0.36, [[{ t: String(p.n), sz: 13, b: 1, color: C.white }]], { fill: C.red, geom: "ellipse", align: "ctr", anchor: "ctr", inset: 0 });
        else s.shape(cx + 0.11, cy + 0.12, 0.14, 0.14, { fill: C.navy, geom: "ellipse" });
        s.text(cx + 0.5, cy, textW_, heights[i], [[{ t: p.h, sz: hh, b: 1, color: C.navy }], [{ t: p.d, sz: d, color: C.text }]], { inset: 0, sp: 1.2 });
      });
      return;
    }
  }
}

// 번호 설명 목록이 d 크기 글씨로 차지할 높이(points와 같은 어림)
function pointsNeed(w, pts, cols, d) {
  const colW = (w - (cols - 1) * 0.3) / cols, textW_ = colW - 0.55, hh = d + 1;
  const heights = pts.map((p) => lines(p.h, hh, textW_) * lineH(hh) + lines(p.d, d, textW_) * lineH(d, 1.25) + 0.22);
  const perCol = Math.ceil(pts.length / cols);
  return Math.max(...Array.from({ length: cols }, (_, c) => heights.slice(c * perCol, (c + 1) * perCol).reduce((a, b) => a + b, 0)));
}

function tipBox(s, x, y, w, tip, label = "도움말") {
  const n = lines(label + "  " + tip, 12, w - 0.3);
  const h = n * lineH(12, 1.25) + 0.22;
  s.text(x, y, w, h, [[{ t: label + "  ", sz: 12, b: 1, color: C.blue }, { t: tip, sz: 12, color: C.text }]], { fill: C.tip, line: C.tipLine, geom: "roundRect", radius: 12000, inset: 0.13, anchor: "ctr", sp: 1.2 });
  return h;
}

// ── 표지
{
  const s = new Slide(C.deep);
  s.text(M + 0.1, 1.35, 6.2, 0.5, [[{ t: "KorLawWeave", sz: 20, b: 1, color: C.ice }]], { inset: 0 });
  s.text(M + 0.1, 1.9, 6.4, 1.0, [[{ t: "로위브 사용자 매뉴얼", sz: 40, b: 1, color: C.white }]], { inset: 0 });
  s.text(M + 0.1, 3.05, 6.0, 0.9, [[{ t: META.sub, sz: 18, color: C.ice }]], { inset: 0, sp: 1.25 });
  s.text(M + 0.1, 5.35, 6.0, 0.9, [[{ t: META.date, sz: 13, color: C.white }], [{ t: META.url, sz: 13, color: C.ice }]], { inset: 0, sp: 1.35 });
  const m = imgSize["01_home"], iw = 5.9, ih = (iw * m.height) / m.width;
  s.image("01_home", W - M - iw, (H - ih) / 2, iw, ih, "로위브 첫 화면");
  slides.push(s);
}
// ── 차례
{
  const s = new Slide();
  head(s, "차례", "장마다 쉬운 설명과 실제 화면 캡처를 함께 실었습니다. 처음 쓰는 분은 1장부터 차례로 읽어 보세요.", 2);
  const chs = BLOCKS.filter((b) => b.t === "chapter");
  const cw = (W - 2 * M - 0.6) / 3, ch = 2.35;
  chs.forEach((b, i) => {
    const x = M + (i % 3) * (cw + 0.3), y = 1.75 + Math.floor(i / 3) * (ch + 0.3);
    s.shape(x, y, cw, ch, { fill: C.soft, geom: "roundRect", radius: 6000 });
    s.text(x + 0.3, y + 0.3, 0.7, 0.7, [[{ t: b.no, sz: 22, b: 1, color: C.white }]], { fill: C.navy, geom: "ellipse", align: "ctr", anchor: "ctr", inset: 0 });
    s.text(x + 1.15, y + 0.3, cw - 1.4, 0.7, [[{ t: b.title, sz: 18, b: 1, color: C.navy }]], { anchor: "ctr", inset: 0 });
    s.text(x + 0.3, y + 1.15, cw - 0.6, ch - 1.3, [[{ t: b.lead, sz: 13, color: C.text }]], { inset: 0, sp: 1.25 });
  });
  slides.push(s);
}

for (const b of BLOCKS) {
  const no = slides.length + 1;
  if (b.t === "chapter") {
    const s = new Slide(C.navy);
    s.text(M + 0.1, 1.6, 3, 1.6, [[{ t: b.no.padStart(2, "0"), sz: 88, b: 1, color: C.ice }]], { inset: 0 });
    s.text(M + 0.1, 3.35, W - 2 * M, 1.0, [[{ t: b.title, sz: 40, b: 1, color: C.white }]], { inset: 0 });
    s.text(M + 0.1, 4.5, 8.5, 1.2, [[{ t: b.lead, sz: 18, color: C.ice }]], { inset: 0, sp: 1.3 });
    slides.push(s);
    continue;
  }
  const s = new Slide();
  let y = head(s, b.title, b.lead, no);
  const bottom = H - 0.6, fullW = W - 2 * M;
  if (b.t === "text") {
    const n = b.items.length, cols = 2, rowsN = Math.ceil(n / cols);
    const cw = (fullW - 0.3) / cols, chh = (bottom - y - 0.3 * (rowsN - 1)) / rowsN;
    b.items.forEach((it, i) => {
      const x = M + (i % cols) * (cw + 0.3), yy = y + Math.floor(i / cols) * (chh + 0.3);
      let d = 15; while (d > 12 && lines(it.d, d, cw - 0.6) * lineH(d, 1.3) > chh - 0.85) d--;
      s.shape(x, yy, cw, chh, { fill: C.soft, geom: "roundRect", radius: 6000 });
      s.text(x + 0.3, yy + 0.22, 0.46, 0.46, [[{ t: String(i + 1), sz: 14, b: 1, color: C.white }]], { fill: C.navy, geom: "ellipse", align: "ctr", anchor: "ctr", inset: 0 });
      s.text(x + 0.9, yy + 0.2, cw - 1.2, 0.5, [[{ t: it.h, sz: 17, b: 1, color: C.navy }]], { anchor: "ctr", inset: 0 });
      s.text(x + 0.3, yy + 0.85, cw - 0.6, chh - 0.95, [[{ t: it.d, sz: d, color: C.text }]], { inset: 0, sp: 1.3 });
    });
  } else if (b.t === "table") {
    const sum = b.widths.reduce((a, c) => a + c, 0), colW = b.widths.map((w) => (fullW * w) / sum);
    let sz = 14;
    const rows = [b.head, ...b.rows];
    const estH = (z) => rows.reduce((t, r, ri) => t + Math.max(...r.map((c, ci) => lines(c, z, colW[ci] - 0.2) * lineH(z) + 0.16)), 0);
    while (sz > 11 && estH(sz) > bottom - y) sz--;
    s.table(M, y, colW, rows, { sz, headSz: sz });
  } else if (b.t === "flow") {
    const n = b.steps.length, gap = 0.32, cw = (fullW - gap * (n - 1)) / n, chh = Math.min(3.7, bottom - y - 0.1);
    b.steps.forEach((st, i) => {
      const x = M + i * (cw + gap);
      s.shape(x, y, cw, chh, { fill: C.soft, geom: "roundRect", radius: 6000 });
      s.text(x + (cw - 0.62) / 2, y + 0.3, 0.62, 0.62, [[{ t: String(i + 1), sz: 18, b: 1, color: C.white }]], { fill: C.navy, geom: "ellipse", align: "ctr", anchor: "ctr", inset: 0 });
      s.text(x + 0.15, y + 1.08, cw - 0.3, 0.5, [[{ t: st.h, sz: 16, b: 1, color: C.navy }]], { align: "ctr", inset: 0 });
      let d = 14; while (d > 11 && lines(st.d, d, cw - 0.36) * lineH(d, 1.3) > chh - 1.8) d--;
      s.text(x + 0.18, y + 1.65, cw - 0.36, chh - 1.75, [[{ t: st.d, sz: d, color: C.text }]], { inset: 0, sp: 1.3 });
      if (i < n - 1) s.shape(x + cw + 0.06, y + chh / 2 - 0.13, gap - 0.12, 0.26, { fill: C.blue, geom: "rightArrow" });
    });
  } else if (b.t === "screen") {
    const m = imgSize[b.img], ratio = m.width / m.height;
    const tipH = b.tip ? lines("도움말  " + b.tip, 12, fullW - 0.3) * lineH(12, 1.25) + 0.22 : 0;
    const areaB = bottom - (tipH ? tipH + 0.2 : 0);
    // 그림을 가장 크게 놓는 쪽을 고른다(2026-11-21 사용자 '캡처를 큼직하게'):
    // 옆 배치(그림 왼쪽, 설명 오른쪽 한 단)와 위 배치(그림 위, 설명 아래 두 단) 가운데 그림 넓이가 큰 쪽
    const avH = areaB - y, cols = b.points.length > 1 ? 2 : 1;
    const colMin = b.points.length > 5 ? 3.9 : 3.1;
    const sw = Math.min(fullW - colMin - 0.35, avH * ratio), sh = sw / ratio;
    const ptsH = pointsNeed(fullW, b.points, cols, 12);
    const th = Math.max(0, Math.min(avH - ptsH - 0.3, fullW / ratio)), tw = th * ratio;
    if (tw * th > sw * sh) {
      s.image(b.img, M + (fullW - tw) / 2, y, tw, th, b.title);
      points(s, M, y + th + 0.3, fullW, areaB - y - th - 0.3, b.points, { cols });
    } else {
      s.image(b.img, M, y, sw, sh, b.title);
      const px = M + sw + 0.35;
      points(s, px, y + 0.05, W - M - px, areaB - y - 0.05, b.points);
    }
    if (b.tip) tipBox(s, M, bottom - tipH, fullW, b.tip);
  }
  slides.push(s);
}

// ── 패키지 묶기
const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="KorLawWeave"><a:themeElements><a:clrScheme name="KorLawWeave"><a:dk1><a:srgbClr val="${C.text}"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="${C.navy}"/></a:dk2><a:lt2><a:srgbClr val="${C.soft}"/></a:lt2><a:accent1><a:srgbClr val="${C.navy}"/></a:accent1><a:accent2><a:srgbClr val="${C.blue}"/></a:accent2><a:accent3><a:srgbClr val="${C.red}"/></a:accent3><a:accent4><a:srgbClr val="2E8B57"/></a:accent4><a:accent5><a:srgbClr val="8E44AD"/></a:accent5><a:accent6><a:srgbClr val="D9692B"/></a:accent6><a:hlink><a:srgbClr val="${C.blue}"/></a:hlink><a:folHlink><a:srgbClr val="8E44AD"/></a:folHlink></a:clrScheme><a:fontScheme name="KorLawWeave"><a:majorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${FONT}"/><a:ea typeface="${FONT}"/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Office"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`;
const spTree0 = `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>`;
const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>${spTree0}</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`;
const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="빈 화면">${spTree0}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
const rel = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/${type}" Target="${target}"/>`;
const rels = (items) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
const OD = "officeDocument/2006/relationships/";

const zip = new JSZip();
zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>${slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>`);
zip.file("_rels/.rels", rels([rel("rId1", OD + "officeDocument", "ppt/presentation.xml"), rel("rId2", "package/2006/relationships/metadata/core-properties", "docProps/core.xml"), rel("rId3", OD + "extended-properties", "docProps/app.xml")]));
zip.file("docProps/core.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(META.title)}</dc:title><dc:creator>KorLawWeave</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">2026-11-20T00:00:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-20T00:00:00Z</dcterms:modified></cp:coreProperties>`);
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
const used = new Set();
slides.forEach((s, i) => {
  zip.file(`ppt/slides/slide${i + 1}.xml`, s.xml());
  zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([rel("rId1", OD + "slideLayout", "../slideLayouts/slideLayout1.xml"), ...s.rels.map((r) => rel(r.rid, OD + "image", `../media/${r.name}.jpg`))]));
  s.rels.forEach((r) => used.add(r.name));
});
for (const n of used) zip.file(`ppt/media/${n}.jpg`, readFileSync(`img/${n}.jpg`));
const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
writeFileSync(OUT, buf);
console.log(OUT, (buf.length / 1048576).toFixed(1) + "MB", "슬라이드", slides.length);
