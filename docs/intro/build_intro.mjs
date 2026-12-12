// 처음 쓰는 분을 위한 로위브 소개자료(개념·용어 중심)를 pptx로 만든다. PDF는 export_pdf.ps1로 뽑아 web/public/intro.pdf에 둔다
import { Slide, save, meta, W, H } from "./ooxml.mjs";

const C = { ink: "1F2937", sub: "5B6474", navy: "1B3A6B", deep: "0B1730", sky: "7FB0F0", green: "5CC08D", gold: "F0B45A",
  soft: "F4F6FA", line: "D5DCE6", white: "FFFFFF", ice: "E3ECF8", mute: "8A97A8", teal: "0F8A8A", pale: "C9D8F2", forest: "1D7A46",
  blue: "2E6FD8", purple: "7A4FB5", orange: "C9692B", rose: "B8475A" };
const HD = "HY헤드라인M", EN = "Segoe UI Black";
const M = 0.6;
const t = (s, sz, o = {}) => ({ t: s, sz, ...o });
const h = (s, sz, o = {}) => ({ t: s, sz, f: HD, ...o });
const SHOT = (x) => `shots/${x}.png`; // shoot_intro.mjs로 찍은 번호 표시 없는 화면
const img = async (s, name, box, o = {}) => s.image(SHOT(name), box, await meta(SHOT(name)), o);

// ── 로위브 상표(사이트 Logo.tsx와 같은 모양·색)
function logoMark(s, x, y, size, lineColor = "8FA6C8") {
  const k = size / 32, P = (px, py) => [x + px * k, y + py * k];
  const [a, b, c] = [P(16, 9), P(8, 23), P(25, 18)];
  [[b, a], [a, c], [b, c]].forEach(([p, q]) => s.line(p[0], p[1], q[0], q[1], { color: lineColor, w: Math.max(1, size * 2.2) }));
  [[a, 4, C.sky], [b, 3.2, C.green], [c, 3.2, C.gold]].forEach(([p, r, col]) => s.shape(p[0] - r * k, p[1] - r * k, 2 * r * k, 2 * r * k, { fill: col, geom: "ellipse" }));
}
function wordmark(s, x, y, hh) {
  const bh = hh * 0.62, bw = bh * 1.75, by = y + hh * 0.18;
  s.shape(x, by, bw * 0.52, bh, { fill: "CD2E3A" });
  s.shape(x + bw * 0.5, by, bw * 0.5, bh, { fill: "0047A0" });
  s.text(x, by, bw, bh, [t("Kor", bh * 38, { color: C.white, f: EN })], { anchor: "ctr", align: "ctr", inset: 0 });
  const sz = hh * 72 * 0.92;
  s.text(x + bw + hh * 0.15, y - hh * 0.08, hh * 6, hh * 1.2, [[t("Law", sz, { color: C.white, f: EN }), t("Weave", sz, { color: C.sky, f: EN })]], { inset: 0, anchor: "ctr" });
}
// 본문 쪽 틀: 장 이름 띠, 제목, 한 줄 설명, 바닥글
function page(kicker, title, lead, no) {
  const s = new Slide(C.white);
  const kw = Math.max(1.2, kicker.length * 0.19 + 0.45);
  s.text(M, 0.4, kw, 0.36, [t(kicker, 12.5, { b: 1, color: C.white })], { fill: C.navy, geom: "roundRect", radius: 50000, anchor: "ctr", align: "ctr", inset: 0.04 });
  s.text(M, 0.84, W - 2 * M - 1.6, 0.62, [h(title, 28, { color: C.navy })], { inset: 0, anchor: "ctr" });
  if (lead) s.text(M, 1.48, W - 2 * M, 0.42, [t(lead, 14.5, { color: C.sub })], { inset: 0, anchor: "ctr" });
  logoMark(s, W - M - 1.6, 0.36, 0.46, "9AA9BF");
  s.text(W - M - 1.1, 0.34, 1.1, 0.5, [h("로위브", 17, { color: C.navy })], { inset: 0, anchor: "ctr" });
  s.line(M, 7.02, W - M, 7.02, { color: C.line, w: 0.75 });
  s.text(M, 7.07, 8, 0.3, [t("KorLawWeave 로위브 소개자료 · kor-lawweave.app", 10, { color: C.mute })], { inset: 0 });
  s.text(W - M - 1, 7.07, 1, 0.3, [t(String(no), 10, { color: C.mute })], { inset: 0, align: "r" });
  return s;
}
const chip = (s, x, y, w, label, c, { sz = 12, hh = 0.36, fill = C.white } = {}) =>
  s.text(x, y, w, hh, [t(label, sz, { b: 1, color: fill === C.white ? c : C.white })], { fill, line: c, lineW: 1.25, geom: "roundRect", radius: 30000, anchor: "ctr", align: "ctr", inset: 0.03 });
const card = (s, x, y, w, hh, c) => { s.shape(x, y, w, hh, { fill: C.soft, geom: "roundRect", radius: 5000 }); if (c) s.shape(x, y, w, 0.1, { fill: c }); };
const note = (s, y, paras) => s.text(M, y, W - 2 * M, 0.6, paras, { fill: C.ice, geom: "roundRect", radius: 30000, anchor: "ctr", align: "ctr", inset: 0.1 });

const SL = [];

// 1. 표지
SL.push(async () => {
  const s = new Slide(C.deep);
  s.image("assets/hero.png", [0, 0, W, H], await meta("assets/hero.png"), { border: null });
  logoMark(s, M + 0.05, 0.85, 0.95, "9FB4D6");
  s.text(M + 1.15, 0.85, 2.4, 0.95, [h("로위브", 38, { color: C.white })], { inset: 0, anchor: "ctr" });
  wordmark(s, M + 3.45, 1.12, 0.42);
  s.text(M + 0.05, 2.45, 6, 0.5, [t("처음 쓰는 분을 위한", 20, { b: 1, color: C.gold })], { inset: 0, anchor: "ctr" });
  s.text(M + 0.05, 2.95, 10, 1.0, [h("로위브 소개자료", 50, { color: C.white })], { inset: 0, anchor: "ctr" });
  s.text(M + 0.05, 4.15, 10, 0.5, [t("대한민국 법령·규칙을 한 폭으로 엮다.", 20, { color: C.pale })], { inset: 0, anchor: "ctr" });
  s.line(M + 0.05, 4.85, M + 7.2, 4.85, { color: "4A6590", w: 1 });
  s.text(M + 0.05, 5.05, 9, 0.9, [t("로위브가 어떤 서비스인지, 화면에 나오는 개념과 용어가 무엇을 뜻하는지 소개합니다.", 14.5, { color: C.pale }),
    t("기능별 사용법은 ‘사용자 매뉴얼’을 함께 보세요.", 14.5, { color: C.pale })], { inset: 0, sp: 1.3 });
  s.text(M + 0.05, 6.3, 6, 0.5, [t("kor-lawweave.app", 22, { color: C.green, f: EN })], { inset: 0, anchor: "ctr" });
  s.text(W - M - 4, 6.4, 4, 0.4, [t("2026년 12월 서비스 화면 기준", 12, { color: C.mute })], { inset: 0, anchor: "ctr", align: "r" });
  return s;
});

// 2. 로위브는 어떤 서비스인가요
SL.push(async () => {
  const s = page("로위브 알아보기", "로위브는 어떤 서비스인가요", "법령·규칙의 조문이 서로 어떻게 이어져 있는지 지도로 보여 주는 웹 서비스입니다.", 2);
  await img(s, "home", [M, 2.05, 7.0, 2.85], { align: "l", valign: "t", descr: "로위브 첫 화면" });
  s.text(M, 5.05, 7.0, 0.4, [t("첫 화면: 법령·행정규칙·자치법규 이름으로 찾습니다.", 12.5, { color: C.sub })], { inset: 0 });
  const items = [
    ["찾기", "법령·행정규칙·자치법규를 이름으로 찾고, 법률·시행령·시행규칙을 한 묶음으로 봅니다.", C.navy],
    ["보기", "조문 하나를 고르면, 그 조문과 이어진 다른 조문을 관계도로 펼쳐 보여 줍니다.", C.teal],
    ["미리 보기", "조문을 고쳐 보면, 고친 뒤 생기거나 사라지는 관계를 바로 알려 줍니다.", C.forest],
  ];
  const x = M + 7.35, w = W - M - x;
  items.forEach(([hd, d, c], i) => {
    const y = 2.05 + i * 1.02;
    card(s, x, y, w, 0.9);
    s.text(x + 0.18, y + 0.17, 0.56, 0.56, [t(String(i + 1), 16, { b: 1, color: C.white })], { fill: c, geom: "ellipse", anchor: "ctr", align: "ctr", inset: 0 });
    s.text(x + 0.9, y + 0.08, w - 1.0, 0.76, [h(hd, 16, { color: c }), t(d, 12.5, { color: C.ink })], { inset: 0, anchor: "ctr", sp: 1.12 });
  });
  s.text(x, 5.15, w, 0.75, [t("누가 쓰나요", 13, { b: 1, color: C.navy }), t("법령·행정규칙·조례를 만들고 고치는 중앙부처·법제처·지자체·공공기관 담당자, 법을 공부하는 분", 12.5, { color: C.ink })], { inset: 0, sp: 1.15 });
  note(s, 6.15, [[t("한 문장으로  ", 14, { b: 1, color: C.navy }), t("“이 조문을 고치면 어디를 함께 살펴봐야 하나?”에 답하도록 돕습니다.", 15, { b: 1, color: C.ink })]]);
  return s;
});

// 3. 다루는 자료
SL.push(async () => {
  const s = page("로위브 알아보기", "어떤 자료를 담고 있나요", "법제처가 공개하는 현행 법령·행정규칙·자치법규를 매일 새로 읽어 담습니다.", 3);
  const kinds = [
    ["법령", C.navy, "국회·대통령·총리·장관", "법률, 시행령(대통령령), 시행규칙(총리령·부령)", "주민등록법, 주민등록법 시행령"],
    ["행정규칙", C.teal, "중앙행정기관(부·처·청 등)", "훈령, 예규, 고시, 지침 등", "○○ 표준규격(고시)"],
    ["자치법규", C.orange, "지방자치단체(시·도, 시·군·구)", "조례, 규칙 등", "○○시 주차장 설치 조례"],
  ];
  const gap = 0.3, w = (W - 2 * M - 2 * gap) / 3, y = 2.1, hh = 2.75;
  kinds.forEach(([k, c, who, what, ex], i) => {
    const x = M + i * (w + gap);
    card(s, x, y, w, hh, c);
    s.text(x + 0.3, y + 0.28, w - 0.6, 0.55, [h(k, 22, { color: c })], { inset: 0, anchor: "ctr" });
    s.text(x + 0.3, y + 0.95, w - 0.6, 1.7, [[t("만드는 곳  ", 12.5, { b: 1, color: c }), t(who, 13, { color: C.ink })], [t("종류  ", 12.5, { b: 1, color: c }), t(what, 13, { color: C.ink })], [t("예  ", 12.5, { b: 1, color: c }), t(ex, 13, { color: C.ink })]], { inset: 0, sp: 1.2, after: 6 });
  });
  const stats = [["약 19만 건", "현행 법령·행정규칙·자치법규"], ["약 329만 개", "조·항·호로 나눈 조문"], ["매일 06:00", "법제처 자료로 자동 갱신"]];
  stats.forEach(([big, l], i) => {
    const x = M + i * (w + gap);
    s.text(x, 5.1, w, 0.55, [h(big, 24, { color: C.navy })], { inset: 0, anchor: "ctr", align: "ctr" });
    s.text(x, 5.65, w, 0.35, [t(l, 12.5, { color: C.sub })], { inset: 0, anchor: "ctr", align: "ctr" });
  });
  note(s, 6.2, [t("자료 출처: 법제처 국가법령정보 공동활용(Open API). 원문과 다를 때는 국가법령정보센터 원문이 기준입니다.", 13, { color: C.ink })]);
  return s;
});

// 4. 체계와 조문 읽기
SL.push(async () => {
  const s = page("꼭 알아야 할 용어 ①", "법령 체계와 조문 읽는 법", "로위브는 법률·시행령·시행규칙을 한 ‘체계’로 묶고, 조문을 조·항·호 단위로 나눠 봅니다.", 4);
  const lw = 4.6, x0 = M, y0 = 2.1;
  card(s, x0, y0, lw, 3.85);
  s.text(x0 + 0.3, y0 + 0.2, lw - 0.6, 0.45, [h("법령 체계", 18, { color: C.navy })], { inset: 0, anchor: "ctr" });
  const lv = [["법률", "국회가 만든 기본 규범", C.navy], ["시행령", "법률이 맡긴 사항을 정함", C.blue], ["시행규칙", "더 자세한 절차·서식을 정함", C.sky]];
  lv.forEach(([k, d, c], i) => {
    const y = y0 + 0.85 + i * 0.95;
    s.text(x0 + 0.3, y, 1.4, 0.6, [t(k, 14, { b: 1, color: C.white })], { fill: c, geom: "roundRect", radius: 20000, anchor: "ctr", align: "ctr", inset: 0 });
    s.text(x0 + 1.85, y, lw - 2.1, 0.6, [t(d, 13, { color: C.ink })], { inset: 0, anchor: "ctr" });
    if (i < 2) s.line(x0 + 1.0, y + 0.62, x0 + 1.0, y + 0.93, { color: C.mute, w: 1.5, head: true });
  });
  s.text(x0 + 0.3, y0 + 3.3, lw - 0.6, 0.45, [t("이 세 법령을 한 묶음으로 ‘체계’라고 부릅니다.", 12.5, { b: 1, color: C.navy })], { inset: 0, anchor: "ctr" });
  const x1 = M + lw + 0.35, w1 = W - M - x1;
  const rows = [["제N조(제목)", "조문 하나. 괄호 안이 조문 제목", "제36조(행정정보의 효율적 관리 및 이용)"], ["제N조의2", "나중에 두 조문 사이에 끼워 넣은 조문", "제29조의2"],
    ["항 · 호 · 목", "조 아래 단계. 항 ①②, 호 1.2., 목 가.나.", "제29조제2항제2호"], ["별표 · 서식", "조문 뒤에 붙은 표와 신청서 양식", "[별표 2], [서식 15]"], ["부칙", "시행일·경과조치 등을 정한 끝부분", "부칙 제1조(시행일)"]];
  s.table(x1, y0, [1.65, 3.2, w1 - 4.85], [["표기", "뜻", "예"], ...rows], { sz: 12.5, headSz: 12.5 });
  note(s, 6.2, [t("관계도와 목록에는 ‘법령 이름 + 조문 번호(제목)’가 함께 나옵니다. 예: 주민등록법 제29조의2(전입세대확인서의 열람 또는 교부)", 12.5, { color: C.ink })]);
  return s;
});

// 5. 관계의 종류
SL.push(async () => {
  const s = page("꼭 알아야 할 용어 ②", "관계란 무엇인가요", "두 조문이 서로 영향을 주고받는 연결을 관계라고 부릅니다. 로위브는 여섯 가지 관계를 보여 줍니다.", 5);
  const rel = [
    ["인용 · 피인용", C.blue, "법령 이름과 조문 번호를 직접 적어 가리킵니다. 가리키면 인용, 가리켜지면 피인용입니다.", "“「주민등록법」 제29조의2에 따른 …”", "규칙"],
    ["위임 · 상위 위임", C.forest, "법률이 자세한 내용을 시행령·시행규칙·조례에 맡깁니다. 맡기면 위임, 맡아 정하면 상위 위임입니다.", "“… 대통령령으로 정한다”", "규칙"],
    ["특례", C.orange, "다른 법 규정에 예외를 둡니다.", "“「B법」 제20조에도 불구하고 …”", "규칙"],
    ["동반개정이력", C.rose, "과거에 같은 개정으로 함께 고쳐진 적이 있는 조문입니다.", "부칙 ‘다른 법률의 개정’", "규칙"],
    ["유사제도 · 유사규정", C.purple, "서로 가리키지 않지만 같거나 비슷한 제도를 각자 둔 조문입니다.", "국가·지방공무원법의 소청심사위원회", "AI"],
    ["개념차용", C.teal, "법령 이름 없이 다른 법률이 정한 용어를 그대로 씁니다.", "전자정부법의 ‘불송치결정’ → 형사소송법", "AI"],
  ];
  const gx = 0.25, gy = 0.22, w = (W - 2 * M - 2 * gx) / 3, hh = 2.0, y0 = 2.05;
  rel.forEach(([k, c, d, ex, how], i) => {
    const x = M + (i % 3) * (w + gx), y = y0 + Math.floor(i / 3) * (hh + gy);
    card(s, x, y, w, hh);
    s.shape(x, y, 0.1, hh, { fill: c });
    s.text(x + 0.3, y + 0.15, w - 1.3, 0.45, [h(k, 16.5, { color: c })], { inset: 0, anchor: "ctr" });
    chip(s, x + w - 0.95, y + 0.2, 0.75, how === "AI" ? "AI 판정" : "규칙", c, { sz: 10.5, hh: 0.32, fill: how === "AI" ? c : C.white });
    s.text(x + 0.3, y + 0.65, w - 0.5, 0.82, [t(d, 12.5, { color: C.ink })], { inset: 0, sp: 1.15 });
    s.text(x + 0.3, y + 1.48, w - 0.5, 0.4, [t("예  " + ex, 11.5, { color: C.sub })], { inset: 0, anchor: "ctr" });
  });
  s.text(M, 6.55, W - 2 * M, 0.35, [t("같은 법령 안에서 조문끼리 가리키는 ‘내부 인용’은 화면이 복잡해지지 않도록 관계도에서 따로 보여 주지 않습니다.", 11.5, { color: C.sub })], { inset: 0, anchor: "ctr" });
  return s;
});

// 6. 관계도 읽는 법(방향)
SL.push(async () => {
  const s = page("꼭 알아야 할 용어 ③", "관계도는 이렇게 읽습니다", "가운데에 고른 조문(기준 조문)을 두고, 왼쪽과 오른쪽으로 갈라 보여 줍니다.", 6);
  await img(s, "mindmap", [M, 2.05, 6.4, 4.85], { crop: [0, 0.15, 0, 0.17], align: "l", valign: "t", descr: "관계도(마인드맵) 화면" });
  const x = M + 6.7, w = W - M - x;
  const dir = [
    ["◀ 왼쪽 · 기대는 조문", C.navy, "기준 조문이 가리키거나 근거로 삼는 조문입니다. 이 조문들이 바뀌면 기준 조문을 다시 봐야 합니다."],
    ["▶ 오른쪽 · 영향받는 조문", "C8322B", "기준 조문을 가리키거나 일을 맡겨 받은 조문입니다. 기준 조문을 고치면 함께 살펴야 합니다."],
    ["◆ 유사 · 동반개정", C.purple, "방향이 없는 관계입니다. 비슷한 제도, 예전에 함께 고쳐진 조문으로 견주어 볼 만한 곳입니다."],
  ];
  dir.forEach(([k, c, d], i) => {
    const y = 2.05 + i * 1.3;
    card(s, x, y, w, 1.15);
    s.shape(x, y, 0.1, 1.15, { fill: c });
    s.text(x + 0.3, y + 0.1, w - 0.45, 0.95, [h(k, 15.5, { color: c }), t(d, 12.5, { color: C.ink })], { inset: 0, anchor: "ctr", sp: 1.15, after: 3 });
  });
  s.text(x, 6.0, w, 0.85, [t("상자를 누르면", 12.5, { b: 1, color: C.navy }), t("두 조문이 이어진 까닭인 ‘근거 문장’과, AI 판정이면 ‘AI 판단 근거’가 오른쪽 상세에 나옵니다.", 12.5, { color: C.ink })], { inset: 0, sp: 1.15 });
  return s;
});

// 7. 규칙과 AI
SL.push(async () => {
  const s = page("꼭 알아야 할 용어 ④", "규칙으로 찾는 관계, AI가 판정하는 관계", "글자로 드러난 관계는 규칙으로 찾고, 글자로는 드러나지 않는 관계는 AI가 읽고 판정합니다.", 7);
  const w = (W - 2 * M - 0.35) / 2, y = 2.1, hh = 3.0;
  const panel = (x, c, head, tag, rows) => {
    card(s, x, y, w, hh, c);
    s.text(x + 0.3, y + 0.28, w - 2.8, 0.5, [h(head, 19, { color: c })], { inset: 0, anchor: "ctr" });
    chip(s, x + w - 2.55, y + 0.33, 2.25, tag, c, { sz: 11, hh: 0.36 });
    s.text(x + 0.3, y + 0.95, w - 0.55, hh - 1.05, rows.map(([k, v]) => [t(k + "  ", 13, { b: 1, color: c }), t(v, 13, { color: C.ink })]), { inset: 0, sp: 1.2, after: 7 });
  };
  panel(M, C.navy, "규칙으로 찾는 관계", "인용·위임·특례·동반개정", [["어떻게", "본문의 법령 이름·조문 번호, ‘대통령령으로 정한다’ 같은 문구, 부칙을 읽어 찾습니다."], ["특징", "근거가 글자로 남아 있어 결과가 일정합니다."]]);
  panel(M + w + 0.35, C.teal, "AI가 판정하는 관계", "유사제도·개념차용", [["어떻게", "AI(Anthropic Claude)가 두 조문을 읽고 같은 제도인지, 다른 법의 개념을 빌려 썼는지 판정합니다."], ["특징", "판정 까닭(AI 판단 근거)을 함께 남깁니다. 틀리거나 넓게 이어질 수 있습니다."]]);
  const yy = 5.3;
  s.text(M, yy, 2.4, 0.42, [h("필요도 상 · 중 · 하", 15, { color: C.navy })], { inset: 0, anchor: "ctr" });
  [["상", "C8322B"], ["중", C.orange], ["하", C.mute]].forEach(([k, c], i) => chip(s, M + 2.55 + i * 0.62, yy + 0.03, 0.52, k, c, { sz: 12, hh: 0.36, fill: c }));
  s.text(M + 4.55, yy, W - 2 * M - 4.55, 0.42, [t("AI 판정 관계를 함께 고칠 필요가 큰 순서로 매긴 등급입니다. ‘하’는 처음에 숨겨 두고, 체크하면 보입니다.", 12.5, { color: C.ink })], { inset: 0, anchor: "ctr" });
  note(s, 6.2, [t("로위브의 결과는 검토를 돕는 참고 자료입니다. 최종 판단은 원문과 담당자의 확인으로 해 주세요.", 13.5, { b: 1, color: C.navy })]);
  return s;
});

// 8. 주요 기능 한눈에
SL.push(async () => {
  const s = page("주요 기능", "로위브로 할 수 있는 일", "기능별 자세한 사용법은 사용자 매뉴얼 4장 ‘기능별 사용법’에 있습니다.", 8);
  const feats = [
    ["검색 · 관계도", "법령·규칙 이름으로 찾아, 조문마다 이어진 조문을 관계도로 봅니다. 소관기관별로 골라 볼 수도 있습니다.", C.navy],
    ["조문 상세 · 근거", "관계 상자를 누르면 근거 문장과 AI 판단 근거, 상대 조문 원문을 함께 봅니다.", C.blue],
    ["조문 개정 미리보기", "조문 본문을 고쳐 보면, 고친 뒤 생기고(초록) 사라지고(빨강) 점검할(주황) 관계를 보여 줍니다.", C.teal],
    ["법령 전체 개정안 분석", "개정안 서식(엑셀·한글 HWPX)을 올리면 함께 고칠 조문과 신구조문 대비를 엑셀로 받습니다.", C.purple],
    ["옛 이름 인용 찾기", "이름이 바뀐 법령을 옛 이름으로 적은 조문을 모아 보여 줍니다.", C.rose],
    ["결과 저장 · 공유", "연관법령카드(엑셀), 관계도 그림(PNG·PDF)을 받고, 조문 주소를 복사해 공유합니다.", C.orange],
  ];
  const gx = 0.25, gy = 0.22, w = (W - 2 * M - 2 * gx) / 3, hh = 2.08, y0 = 2.05;
  feats.forEach(([hd, d, c], i) => {
    const x = M + (i % 3) * (w + gx), y = y0 + Math.floor(i / 3) * (hh + gy);
    card(s, x, y, w, hh, c);
    s.text(x + 0.25, y + 0.3, 0.5, 0.5, [t(String(i + 1), 15, { b: 1, color: C.white })], { fill: c, geom: "ellipse", anchor: "ctr", align: "ctr", inset: 0 });
    s.text(x + 0.9, y + 0.3, w - 1.1, 0.5, [h(hd, 16.5, { color: c })], { inset: 0, anchor: "ctr" });
    s.text(x + 0.25, y + 0.95, w - 0.45, hh - 1.0, [t(d, 12.5, { color: C.ink })], { inset: 0, sp: 1.18 });
  });
  s.text(M, 6.62, W - 2 * M, 0.32, [t("이 밖에 첫 화면의 ‘최근 공포 법령’, 공포됐지만 아직 시행 전인 내용의 ‘시행예정’ 표시가 있습니다.", 11.5, { color: C.sub })], { inset: 0, anchor: "ctr" });
  return s;
});

// 9. 처음 써 보기
SL.push(async () => {
  const s = page("시작하기", "처음 써 보기: 네 단계", "예: “주민등록법 제29조의2를 고치려는데, 함께 살펴볼 조문은 무엇일까?”", 9);
  const steps = [["찾기", "첫 화면 검색창에 ‘주민등록법’을 넣고 찾기를 누릅니다."], ["관계도 열기", "검색 결과에서 법령(체계) 이름을 누릅니다."],
    ["조문 고르기", "왼쪽 조문 목록에서 제29조의2를 누릅니다."], ["관계 살피기", "관계도에서 오른쪽 ‘영향받는 조문’부터 살펴봅니다."]];
  const gap = 0.32, w = (W - 2 * M - 3 * gap) / 4, y = 2.1, hh = 1.75;
  steps.forEach(([hd, d], i) => {
    const x = M + i * (w + gap);
    card(s, x, y, w, hh, C.navy);
    s.text(x + 0.25, y + 0.28, w - 0.5, 0.45, [[t(`${i + 1}  `, 17, { b: 1, color: C.gold }), h(hd, 17, { color: C.navy })]], { inset: 0, anchor: "ctr" });
    s.text(x + 0.25, y + 0.8, w - 0.45, hh - 0.85, [t(d, 12.5, { color: C.ink })], { inset: 0, sp: 1.15 });
    if (i < 3) s.text(x + w, y + hh / 2 - 0.25, gap, 0.5, [t("▶", 14, { color: C.mute })], { inset: 0, anchor: "ctr", align: "ctr" });
  });
  await img(s, "graph", [M, 4.05, 6.8, 2.85], { crop: [0, 0, 0, 0.3], align: "l", valign: "t", descr: "관계도 화면" });
  const x = M + 7.05, ww = W - M - x;
  s.text(x, 4.05, ww, 2.85, [t("바로 해 볼 수 있는 대표 사례", 13, { b: 1, color: C.navy }),
    t("첫 화면 ‘대표 사례’ 단추를 누르면 아래 관계가 바로 열립니다.", 12, { color: C.sub }),
    [t("개념차용  ", 12.5, { b: 1, color: C.teal }), t("전자정부법 제42조 → 형사소송법", 12.5, { color: C.ink })],
    [t("유사제도  ", 12.5, { b: 1, color: C.purple }), t("국가공무원법 제9조 ↔ 지방공무원법 제13조", 12.5, { color: C.ink })],
    [t("특례  ", 12.5, { b: 1, color: C.orange }), t("도로교통법 제6조 → 규제자유특구법", 12.5, { color: C.ink })]], { inset: 0.2, sp: 1.25, after: 4, fill: C.soft, geom: "roundRect", radius: 5000 });
  return s;
});

// 10. 화면에 나오는 그 밖의 말
SL.push(async () => {
  const s = page("꼭 알아야 할 용어 ⑤", "화면에 나오는 그 밖의 말", "처음 보면 낯선 말을 쉬운 말로 풀었습니다.", 10);
  const rows = [
    ["공포 · 시행 · 발령", "공포는 법령을 국민에게 알린 날, 시행은 실제 효력이 생기는 날, 발령은 행정규칙을 내린 날입니다."],
    ["시행예정", "공포됐지만 아직 시행일이 오지 않은 내용입니다. 주황색 ‘시행예정’ 딱지로 표시합니다."],
    ["소관부처 · 소관기관", "그 법령·규칙을 맡아 관리하는 부처나 지자체입니다. 관계도에서 조문을 묶는 기준이 됩니다."],
    ["관계 수", "조문 목록이나 탭 옆의 숫자로, 이어진 관계의 개수입니다. 클수록 함께 살필 곳이 많습니다."],
    ["근거 문장", "두 조문이 이어진 까닭이 되는 원문 문장입니다."],
    ["생김 · 사라짐 · 점검", "개정 미리보기 결과입니다. 새로 생기는 관계, 없어지는 관계, 상대 쪽도 다시 봐야 할 관계를 뜻합니다."],
    ["번호 고침 · 근거 상실", "개정안 분석 결과입니다. 가리키던 조문 번호가 바뀌었거나, 가리키던 조문이 없어진 경우입니다."],
  ];
  s.table(M, 2.05, [2.7, W - 2 * M - 2.7], [["용어", "뜻"], ...rows], { sz: 14.5, headSz: 14 });
  return s;
});

// 11. 알아 두실 점
SL.push(async () => {
  const s = page("알아 두실 점", "쓰기 전에 알아 두실 점", "", 11);
  const items = [
    ["자료 기준", C.navy, "매일 06:00 법제처 공동활용 자료로 갱신합니다. 갱신 사이에 바뀐 내용은 다음 날 반영됩니다."],
    ["AI 판정", C.teal, "유사제도·개념차용은 AI 판정이라 틀릴 수 있습니다. ‘AI 판단 근거’와 원문을 함께 확인하세요."],
    ["개정안 파일", C.purple, "법령 전체 개정안 파일은 브라우저 안에서만 읽고 서버에 저장하지 않습니다."],
    ["‘AI로 더 보기’", C.orange, "누르면 입력한 개정안 본문이 AI(Anthropic Claude)로 보내져 판정됩니다. 저장하지 않습니다."],
    ["권장 환경", C.forest, "PC의 Chrome·Edge 브라우저를 권장합니다. 휴대폰 화면과 다크 모드도 지원합니다."],
    ["참고 자료", "C8322B", "로위브는 검토를 돕는 도구입니다. 법적 효력은 국가법령정보센터 원문을 기준으로 합니다."],
  ];
  const gx = 0.3, gy = 0.25, w = (W - 2 * M - gx) / 2, hh = 1.4, y0 = 1.75;
  items.forEach(([k, c, d], i) => {
    const x = M + (i % 2) * (w + gx), y = y0 + Math.floor(i / 2) * (hh + gy);
    card(s, x, y, w, hh);
    s.shape(x, y, 0.1, hh, { fill: c });
    s.text(x + 0.35, y + 0.12, w - 0.55, hh - 0.24, [h(k, 16, { color: c }), t(d, 13, { color: C.ink })], { inset: 0, anchor: "ctr", sp: 1.18, after: 4 });
  });
  return s;
});

// 12. 더 알아보기: 사용자 매뉴얼
SL.push(async () => {
  const s = new Slide(C.deep);
  s.image("assets/hero.png", [0, 0, W, H], await meta("assets/hero.png"), { border: null });
  logoMark(s, M + 0.05, 0.6, 0.8, "9FB4D6");
  s.text(M + 1.0, 0.6, 2.4, 0.8, [h("로위브", 30, { color: C.white })], { inset: 0, anchor: "ctr" });
  s.text(M, 1.75, 11, 0.8, [h("자세한 사용법은 사용자 매뉴얼에 있습니다", 32, { color: C.white })], { inset: 0, anchor: "ctr" });
  s.text(M, 2.6, 11, 0.5, [t("로위브 화면 오른쪽 위 ‘사용자 매뉴얼’ 단추를 누르면 PDF로 받을 수 있습니다.", 16, { color: C.pale })], { inset: 0, anchor: "ctr" });
  const ch = [["1", "로위브 알아보기"], ["2", "꼭 알아야 할 용어"], ["3", "업무 흐름 한눈에 보기"], ["4", "기능별 사용법"], ["5", "따라 해 보기(예제 6개)"], ["6", "자주 묻는 질문"]];
  const w = (W - 2 * M - 0.5) / 3;
  ch.forEach(([no, name], i) => {
    const x = M + (i % 3) * (w + 0.25), y = 3.45 + Math.floor(i / 3) * 0.95;
    s.text(x, y, w, 0.75, [[t(`${no}장  `, 15, { b: 1, color: C.gold }), t(name, 16, { b: 1, color: C.white })]], { fill: "13305C", geom: "roundRect", radius: 20000, anchor: "ctr", inset: 0.25 });
  });
  s.text(M, 5.6, 7, 0.6, [t("kor-lawweave.app", 26, { color: C.green, f: EN })], { inset: 0, anchor: "ctr" });
  s.text(M, 6.3, 11, 0.4, [t("KorLawWeave 로위브 · 대한민국 법령·규칙을 한 폭으로 엮다.", 13, { color: C.mute })], { inset: 0, anchor: "ctr" });
  return s;
});

const slides = [];
for (const make of SL) slides.push(await make());
const OUT = process.argv[2] ?? "KorLawWeave_소개자료";
await save(slides, `${OUT}.pptx`, { title: "KorLawWeave 로위브 소개자료" });
console.log("장 수", slides.length);
