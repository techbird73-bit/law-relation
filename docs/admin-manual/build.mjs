// KorLawWeave 로위브 관리자 매뉴얼(개발자·데이터 분석가용)을 PowerPoint로 만드는 빌더. 내용(장·슬라이드)과 배치를 함께 둔다
import { C, H, W, Slide, lineH, lines, save } from "./pptx_lib.mjs";

const OUT = process.argv[2] ?? "KorLawWeave_관리자매뉴얼.pptx";
const M = 0.55, FULL = W - 2 * M, BOTTOM = H - 0.55;
const slides = [];
let section = "";

// ── 공통 배치 ─────────────────────────────────────────────────────────────
function head(s, title, lead) {
  s.shape(0, 0, W, 0.12, { fill: C.navy });
  s.shape(0, 0.12, W, 0.03, { fill: C.gold });
  if (section) s.text(M, 0.32, 6, 0.28, [[{ t: section, sz: 11, b: 1, color: C.gold }]], { inset: 0 });
  s.text(M, 0.58, FULL, 0.6, [[{ t: title, sz: 24, b: 1, color: C.navy }]], { inset: 0 });
  let y = 1.22;
  if (lead) {
    const n = lines(lead, 13, FULL);
    s.text(M, y, FULL, n * lineH(13, 1.25) + 0.05, [[{ t: lead, sz: 13, color: C.sub }]], { inset: 0, sp: 1.25 });
    y += n * lineH(13, 1.25) + 0.2;
  }
  s.text(M, H - 0.38, 6, 0.26, [[{ t: "KorLawWeave 로위브 관리자 매뉴얼", sz: 9, color: C.sub }]], { inset: 0 });
  s.text(W - M - 1, H - 0.38, 1, 0.26, [[{ t: String(slides.length + 1), sz: 9, color: C.sub }]], { inset: 0, align: "r" });
  return Math.max(y, 1.4);
}
const add = (s) => { slides.push(s); return s; };

function chapter(no, title, lead, items) {
  section = `${no}. ${title}`;
  const s = new Slide(C.navy);
  s.shape(M, 1.35, 0.08, 4.2, { fill: C.gold });
  s.text(M + 0.35, 1.25, 3, 1.3, [[{ t: String(no).padStart(2, "0"), sz: 72, b: 1, color: C.gold }]], { inset: 0 });
  s.text(M + 0.35, 2.6, 9, 0.9, [[{ t: title, sz: 38, b: 1, color: C.white }]], { inset: 0 });
  s.text(M + 0.35, 3.55, 8.4, 1.2, [[{ t: lead, sz: 16, color: "C9D3E6" }]], { inset: 0, sp: 1.35 });
  if (items) s.text(M + 0.35, 4.95, 11, 1.6, items.map((t) => [{ t: "·  " + t, sz: 13, color: "E8DCC2" }]), { inset: 0, sp: 1.3 });
  add(s);
}

// 카드 격자: items [{h, d, color}] — 상자 높이에 맞게 글씨 크기를 줄인다
function cards(s, y, items, { cols = 2, h: boxH, gap = 0.22, maxSz = 13, x: x0 = M, w: wAll = FULL } = {}) {
  const rowsN = Math.ceil(items.length / cols), cw = (wAll - gap * (cols - 1)) / cols;
  const ch = boxH ?? (BOTTOM - y - gap * (rowsN - 1)) / rowsN;
  items.forEach((it, i) => {
    const x = x0 + (i % cols) * (cw + gap), yy = y + Math.floor(i / cols) * (ch + gap);
    s.shape(x, yy, cw, ch, { fill: C.paper, line: C.line, geom: "roundRect", radius: 5000 });
    s.shape(x, yy + 0.12, 0.07, ch - 0.24, { fill: it.color ?? C.gold });
    let d = maxSz;
    while (d > 9.5 && lines(it.d, d, cw - 0.55) * lineH(d, 1.25) > ch - 0.62) d -= 0.5;
    s.text(x + 0.25, yy + 0.12, cw - 0.4, 0.4, [[{ t: it.h, sz: 14, b: 1, color: it.color ?? C.navy }]], { inset: 0, anchor: "ctr" });
    s.text(x + 0.25, yy + 0.55, cw - 0.45, ch - 0.6, [[{ t: it.d, sz: d, color: C.ink }]], { inset: 0, sp: 1.25 });
  });
}

// 표: 남은 높이에 맞게 글씨를 줄인다
function table(s, y, headRow, rows, widths, { mono = [], maxSz = 12, x = M, w = FULL, bottom = BOTTOM } = {}) {
  const sum = widths.reduce((a, b) => a + b, 0), colW = widths.map((v) => (w * v) / sum);
  const all = [headRow, ...rows];
  const est = (z) => all.reduce((t, r, ri) => t + Math.max(...r.map((c, ci) => lines(c, z, colW[ci] - 0.2, mono.includes(ci) && ri > 0) * lineH(z) + 0.14)), 0);
  let sz = maxSz;
  while (sz > 8.5 && est(sz) > bottom - y) sz -= 0.5;
  return s.table(x, y, colW, all, { sz, headSz: sz, mono });
}

function note(s, x, y, w, label, t, kind = "tip") {
  const n = lines(label + "  " + t, 11.5, w - 0.3);
  const h = n * lineH(11.5, 1.25) + 0.2;
  s.text(x, y, w, h, [[{ t: label + "  ", sz: 11.5, b: 1, color: kind === "warn" ? C.red : C.blue }, { t, sz: 11.5, color: C.ink }]],
    { fill: kind === "warn" ? C.warn : C.tip, line: kind === "warn" ? C.warnLine : C.tipLine, geom: "roundRect", radius: 9000, inset: 0.12, anchor: "ctr", sp: 1.2 });
  return h;
}

function code(s, x, y, w, linesArr, { sz = 10.5, h } = {}) {
  const hh = h ?? linesArr.length * lineH(sz, 1.48) + 0.34; // 한글이 섞인 고정폭 글꼴은 줄 간격이 더 크다
  s.text(x, y, w, hh, linesArr.map((t) => [{ t, sz, mono: true, color: t.startsWith("#") ? "9FB3C8" : C.codeInk }]),
    { fill: C.code, geom: "roundRect", radius: 3000, inset: 0.14, sp: 1.2 });
  return hh;
}

// 구조도 상자
function box(s, x, y, w, h, title, sub, color = C.navy, { fill = C.white, sz = 12 } = {}) {
  s.shape(x, y, w, h, { fill, line: color, lineW: 19050, geom: "roundRect", radius: 9000 });
  const paras = [[{ t: title, sz, b: 1, color }]];
  if (sub) paras.push([{ t: sub, sz: sz - 2.5, color: C.sub }]);
  s.text(x + 0.06, y + 0.04, w - 0.12, h - 0.08, paras, { inset: 0.04, align: "ctr", anchor: "ctr", sp: 1.15 });
}
const lbl = (s, x, y, w, t, color = C.sub, sz = 9.5) => s.text(x, y, w, 0.28, [[{ t, sz, color }]], { inset: 0, align: "ctr" });

// ═══ 표지 ═══
{
  const s = new Slide(C.deep);
  s.shape(0, 0, 0.35, H, { fill: C.gold });
  s.text(1.0, 1.25, 8, 0.5, [[{ t: "KorLawWeave 로위브", sz: 20, b: 1, color: C.gold }]], { inset: 0 });
  s.text(1.0, 1.85, 11, 1.2, [[{ t: "관리자 매뉴얼", sz: 50, b: 1, color: C.white }]], { inset: 0 });
  s.text(1.0, 3.15, 10.5, 1.2, [[{ t: "개발자·데이터 분석가를 위한 구조·데이터·운영 안내서", sz: 20, color: "C9D3E6" }],
    [{ t: "개념과 용어, 전체 아키텍처, DB 구성, 데이터 흐름, 단위 기능, 운영, 트러블슈팅", sz: 14, color: "9FB0CC" }]], { inset: 0, sp: 1.4 });
  s.text(1.0, 5.45, 10, 1.0, [[{ t: "2026년 11월 21일 기준(현재 버전) · https://kor-lawweave.app", sz: 13, color: C.white }],
    [{ t: "저장소 techbird73-bit/law-relation (공개, 2026-12-03부터) · 비밀값은 이 문서에 적지 않는다", sz: 12, color: "9FB0CC" }]], { inset: 0, sp: 1.4 });
  s.text(W - 2.6, 1.15, 1.5, 1.5, [[{ t: "法", sz: 54, b: 1, color: "F2C9C2" }]], { geom: "roundRect", radius: 6000, fill: "5A2A2A", line: C.red, lineW: 38100, align: "ctr", anchor: "ctr", inset: 0 });
  add(s);
}

// ═══ 차례 ═══
{
  const s = new Slide();
  const y = head(s, "차례", "장마다 개념 → 구조 → 실제 명령·쿼리 순서로 적었다. 처음 맡는 사람은 1~5장을 차례로, 장애 대응은 9장부터 본다.");
  const toc = [
    ["1", "개요", "서비스 목적, 이용자, 현재 규모와 운영 일정"],
    ["2", "개념과 용어", "법령·행정규칙·자치법규, 판·문서ID, 조문 열쇠, 관계 8종과 속성"],
    ["3", "전체 아키텍처", "구성 요소, 저장소 구조, 기술 스택, 계정·비밀값·권한"],
    ["4", "DB 구성", "표별 칸과 색인, 관계 표 읽는 법, 용량, 권한(RLS)"],
    ["5", "데이터 흐름", "초기 구축, 매일 갱신, 아침 감시, 월간 재계산, 원본 저장소"],
    ["6", "파이프라인 단위 기능", "스크립트별 역할·입출력·옵션, 핵심 함수"],
    ["7", "웹 서비스", "화면·API, 검색과 기관 범위, 관계도 데이터, 캐시, 관리자 화면"],
    ["8", "운영", "일정·수동 실행·배포·시험·비용과 한도·운영 현황 보기"],
    ["9", "트러블슈팅", "증상별 원인·확인·조치, 자주 쓰는 진단 쿼리"],
    ["부록", "용어 사전·명령 모음", "용어 한눈에 보기, 자주 쓰는 SQL, 결정 이력"],
  ];
  const cw = (FULL - 0.3) / 2, ch = (BOTTOM - y - 0.15 * 4) / 5;
  toc.forEach(([no, t, d], i) => {
    const x = M + (i % 2) * (cw + 0.3), yy = y + Math.floor(i / 2) * (ch + 0.15);
    s.shape(x, yy, cw, ch, { fill: C.paper, line: C.line, geom: "roundRect", radius: 6000 });
    s.text(x + 0.18, yy + (ch - 0.62) / 2, 0.9, 0.62, [[{ t: no, sz: no.length > 2 ? 13 : 20, b: 1, color: C.white }]], { fill: C.navy, geom: "roundRect", radius: 12000, align: "ctr", anchor: "ctr", inset: 0 });
    s.text(x + 1.25, yy + 0.08, cw - 1.4, ch - 0.16, [[{ t, sz: 15, b: 1, color: C.navy }], [{ t: d, sz: 11.5, color: C.sub }]], { inset: 0, anchor: "ctr", sp: 1.2 });
  });
  add(s);
}

// ═══ 1. 개요 ═══
chapter(1, "개요", "로위브가 무엇을 하는지, 지금 얼마나 큰지, 언제 무엇이 도는지 한 번에 본다.",
  ["서비스 목적과 이용자", "현재 데이터 규모(2026-11-21)", "운영 일정 한눈에 보기"]);
{
  const s = new Slide();
  const y = head(s, "서비스 목적과 이용자", "조문 하나를 고칠 때 함께 살펴야 할 다른 조문(연관법령)을 관계도로 보여 준다. 법제처 연관법령카드를 행정규칙·자치법규까지 넓히고 필요도를 판정한 것이다.");
  cards(s, y, [
    { h: "풀려는 문제", d: "법령 하나를 개정하면 그것을 인용·위임·준용하는 다른 법령, 같은 제도를 둔 법령, 그 아래 행정규칙·조례까지 함께 고쳐야 할 수 있다. 사람이 찾으면 빠뜨리기 쉽다(법제업무 운영규정 제11조의2, 법제업무편람 Ⅸ-6 연관법령의 검토)." },
    { h: "주 이용자", d: "법령 입안·심사 담당 공무원, 지자체 자치법규 담당자. 검색 → 관계도 → 상세(두 조문 본문과 이어진 사유) → 연관법령카드 엑셀 내려받기 순서로 쓴다." },
    { h: "이 문서의 독자", d: "시스템을 넘겨받아 운영·개선할 개발자, 관계 데이터를 분석·검증할 데이터 분석가. 사용자 화면 사용법은 별도 '사용자 매뉴얼'을 본다." },
    { h: "범위(1차 개발 완료 기준)", d: "현행 법령·행정규칙·자치법규 전부 수집, 관계 8종 계산, 매일 증분 갱신, 시행예정 법령 표시, 웹 검색·관계도·엑셀, 운영 현황(/admin), 아침 감시, 월간 전체 재계산(적용 모드)." },
  ], { cols: 2 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "현재 데이터 규모(2026-11-21)", "숫자는 운영 현황(/admin)에서 날마다 다시 볼 수 있다. 관계 수는 매일 갱신 끝의 전체 집계(현황 관계 …) 기준이다.");
  const stat = [["190,687", "현행 문서", "법령 5,632 · 행정규칙 22,729 · 자치법규 162,326"], ["약 318만", "조문(부칙·별표 포함)", "articles 표 3.6GB"],
    ["약 454만", "관계", "relations 표 1.9GB"], ["954", "시행예정 법령 판", "화면은 오늘 이후 시행분만"]];
  const cw = (FULL - 0.3 * 3) / 4;
  stat.forEach(([n, t, d], i) => {
    const x = M + i * (cw + 0.3);
    s.shape(x, y, cw, 1.55, { fill: C.paper, line: C.line, geom: "roundRect", radius: 6000 });
    s.text(x + 0.2, y + 0.12, cw - 0.4, 0.62, [[{ t: n, sz: 26, b: 1, color: C.navy }]], { inset: 0 });
    s.text(x + 0.2, y + 0.75, cw - 0.4, 0.75, [[{ t, sz: 12.5, b: 1, color: C.gold }], [{ t: d, sz: 10.5, color: C.sub }]], { inset: 0, sp: 1.15 });
  });
  y += 1.8;
  table(s, y, ["관계 유형", "건수", "만드는 방법", "비고"], [
    ["인용(내부·외부·법령 단위)", "3,001,047", "규칙(정규식 추출 + 이름 찾기)", "가장 많다. 준용 표시 포함"],
    ["유사제도", "688,608", "임베딩 후보 + AI(Haiku) 판정", "필요도 상·중·하"],
    ["개념차용", "322,861", "AI(Haiku)로 용어 추출 + 정의 조문 검색", "매일 새 판만 판정(월 상한 20달러)"],
    ["위임", "322,816", "법제처 위임법령 API(lsDelegated)", "법률 → 시행령·시행규칙·행정규칙·조례"],
    ["유사규정", "164,564", "임베딩 후보 + AI 판정", "양벌규정·공무원 의제 같은 일반 조항"],
    ["동반개정이력", "29,887", "규칙(부칙 '다른 법률의 개정')", "과거에 함께 고쳐진 조문"],
    ["특례", "5,460", "규칙(“…에도 불구하고”)", ""],
  ], [3, 1.3, 3.4, 3.2]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "운영 일정 한눈에 보기", "자동 작업은 GitHub Actions에서 돈다. 시각은 한국시각(KST).");
  table(s, y, ["언제", "무엇", "어디서", "결과가 남는 곳"], [
    ["매일 03:00", "매일 갱신: 법제처 목록·본문 수집 → DB 증분 반영 → 관계 다시 계산 → 관계도 캐시", ".github/workflows/collect-raw.yml (collect_raw.py → daily_update.py)", "run_log(collect_raw, daily_update), job_checkpoints(daily_update), 실패 시 GitHub 이슈"],
    ["매일 09:00", "아침 감시: 갱신 지연(36시간), 사이트·API 응답(10초), AI 사용액(상한 80%)", ".github/workflows/watch.yml (watch.py)", "run_log(watch), 문제 시 GitHub 이슈 '아침 감시 경고 날짜'"],
    ["월 1회(예정)", "규칙 관계 전체 재계산·적용(조각 이어 달리기)", "full_recompute.py --state db --monthly --apply (워크플로는 추가 예정)", "job_checkpoints(full_recompute), run_log(full_recompute)"],
    ["push할 때마다", "웹 배포", "Vercel(Git 연동, Root Directory=web)", "Vercel 배포 기록"],
    ["필요할 때", "유사제도·유사규정 재판정, 임베딩", "이 PC(embed.py, build_similar_candidates.py, judge_batch.py)", "embeddings는 로컬 파일, 판정은 llm_judgments·relations"],
  ], [1.4, 4.2, 3.6, 3.3]);
  add(s);
}

// ═══ 2. 개념과 용어 ═══
chapter(2, "개념과 용어", "데이터를 읽기 전에 알아야 할 법령 체계의 단위와, 이 서비스가 쓰는 이름을 정리한다.",
  ["법령·행정규칙·자치법규와 체계", "판(MST)·문서ID·상태", "조문 열쇠", "관계 8종과 관계의 속성", "가상 조문·묶음·별칭"]);
{
  const s = new Slide();
  const y = head(s, "세 종류의 규범과 '체계'", "행정규칙(훈령·예규·고시)과 자치법규(조례·규칙)는 서로 다른 것이다. 화면·DB 모두 source 칸으로 구분한다.");
  cards(s, y, [
    { h: "법령 (source = law)", color: C.navy, d: "법률·대통령령(시행령)·총리령·부령(시행규칙)·국회규칙·대법원규칙·헌법재판소규칙·중앙선거관리위원회규칙·감사원규칙. 법제처 '법령' 목록. 현행 5,632건, 시행예정 판은 같은 source에 status='시행예정'으로 둔다." },
    { h: "행정규칙 (source = admrul)", color: C.whole, d: "훈령·예규·고시·지침 등 행정기관 내부 규범. 법제처 '행정규칙' 목록. 현행 22,729건. 목록에 옛 판(연혁)도 섞여 와서 status='연혁'으로 함께 둔다." },
    { h: "자치법규 (source = ordin)", color: C.ordin, d: "조례·규칙(지자체장)·교육규칙 등. 법제처 '자치법규' 목록. 현행 162,326건. 소관(authority)이 '서울특별시 종로구', '서울특별시', '서울특별시교육청' 꼴." },
    { h: "체계(system)", color: C.gold, d: "법률·시행령·시행규칙을 하나로 묶은 단위. 이름에서 ' 시행령'·' 시행규칙'을 뗀 법률 이름(baseName)으로 묶는다. 관계도·캐시·검색의 '법령' 탭은 체계 단위. 행정규칙·자치법규는 문서 하나가 관계도 하나." },
  ], { cols: 2 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "판(MST)·문서ID·상태", "한 문서는 개정될 때마다 새 '판'이 생긴다. 관계도 주소는 바뀌지 않는 문서ID, DB의 행은 판 단위다.");
  table(s, y, ["이름", "DB 칸", "뜻", "예·주의"], [
    ["문서ID", "laws.source_id", "개정돼도 그대로인 문서 번호(법령ID·행정규칙ID·자치법규ID)", "관계도 주소 /doc/ordin/2140009 의 숫자. 행정규칙·자치법규 화면 주소에 쓴다"],
    ["판 번호(MST)", "laws.mst", "개정판마다 새로 붙는 일련번호", "(source, mst)가 유일. 시행예정 판은 'MST_시행일자' 꼴"],
    ["DB 번호", "laws.id", "판 하나의 내부 번호(bigserial)", "관계·조문은 이 번호로 잇는다. 새 판 = 새 번호"],
    ["상태", "laws.status", "현행 / 시행예정 / 연혁 / 폐지", "관계 계산과 화면은 '현행'만. 시행예정은 관계 없이 미리보기만"],
    ["공포·시행일", "promulgated_at, effective_at", "공포일, 시행일(시행예정은 미래)", "9999-01-01 = 시행일 미정(FTA 관세특례 등)"],
    ["원본 경로", "laws.raw_path", "Storage에 보관한 원본 XML 경로", "{source}/{문서ID}/{MST}.xml.gz"],
  ], [1.5, 2.1, 3.6, 5.2], { mono: [1] });
  y = BOTTOM - 0.62;
  note(s, M, y, FULL, "판이 바뀌면", "매일 갱신이 새 판을 넣고, 옛 판을 가리키던 관계를 같은 조문 열쇠의 새 조문으로 옮긴 뒤(repoint) 옛 판을 지운다. 그래서 관계의 원문 표기(dst_text)에는 옛 이름이 남을 수 있다.");
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "조문 열쇠(article_key)", "조문을 판과 상관없이 같은 자리로 맞추는 열쇠. 새 판으로 관계를 옮길 때, 관계도 주소(#a-법령id-조문키)에 쓴다.");
  table(s, y, ["꼴", "뜻", "예"], [
    ["NNNNBB (6자리)", "조 4자리 + 가지 2자리", "000200 = 제2조, 000202 = 제2조의2, 001403 = 제14조의3"],
    ["tbl:구분:NNNNBB", "별표·서식(법령·행정규칙만. 자치법규 별표는 첨부파일뿐이라 뺐다)", "tbl:별표:000100 = [별표 1], tbl:별표:000102 = [별표 1의2]"],
    ["add:공포일자:공포번호[:순번]", "부칙(is_addendum = true). 같은 번호가 거듭되면 순번", "add:20240101:19430"],
    ["whole (화면 전용)", "가상 조문 '문서 전체': 조문 없이 이 문서를 통째로 가리키는 관계를 붙인다", "a:41018:whole — DB에는 없고 문서 관계도 API가 만든다"],
  ], [2.6, 5.0, 4.8], { mono: [0, 2] });
  y = BOTTOM - 1.45;
  code(s, M, y, FULL, ["# 조문 하나 찾기: 주민등록법 제7조의2", "select a.id, a.article_key, a.title, left(a.content, 80) from articles a join laws l on l.id = a.law_id",
    " where l.status = '현행' and l.source = 'law' and l.name = '주민등록법' and a.article_key = '000702';"]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관계 8종(relations.type)", "방향이 있는 관계는 출발(src) 조문에서 대상(dst) 조문·문서를 향한다. 화면은 받는 쪽에서 보면 '피인용', '상위 위임'처럼 이름을 바꿔 보여 준다.");
  table(s, y, ["유형", "뜻", "판별·근거", "만드는 곳", "method"], [
    ["인용 / 피인용", "다른(또는 같은) 법령·조문을 명시적으로 가리킴", "「법령명」 제N조, 같은 법, 이 법, 법·영(약칭)", "build_relations.py", "규칙"],
    ["위임 / 상위 위임", "상위 조문이 하위 법령·행정규칙·조례에 내용을 맡김", "법제처 위임법령 링크(대통령령으로 정한다 등)", "build_delegations.py", "API"],
    ["특례", "다른 법의 규정에 예외를 둠", "“○○법 제N조에도 불구하고”", "build_relations.py", "규칙"],
    ["유사제도", "서로 가리키지 않지만 같은 실체 제도를 둠", "임베딩 후보 → AI 판정(필요도 상·중·하)", "judge_batch.py", "LLM"],
    ["유사규정", "양벌규정·공무원 의제처럼 같은 꼴의 일반 조항", "임베딩 후보 → AI 판정, 기관별 자체 운영 조항은 '하'", "judge_batch.py, flag_boilerplate.py", "LLM"],
    ["개념차용", "법령 이름 없이 다른 법률이 정한 용어를 씀", "AI가 용어 추출 → 그 법률의 정의 조문 검색", "concept_borrow.py", "LLM"],
    ["동반개정이력", "과거 같은 개정으로 함께 고쳐진 조문", "부칙 '(다른 법률의 개정)'의 '제N조 중 …'", "build_coamend.py", "규칙"],
    ["유사개념", "(정의만 있고 현재 데이터 없음)", "용어 뜻이 비슷한 다른 용어", "—", "—"],
  ], [1.6, 3.0, 3.6, 2.2, 0.9]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관계의 속성(relations 칸)", "같은 관계라도 단위·범위·비고에 따라 화면 표시와 동반개정 필요도가 달라진다.");
  table(s, y, ["칸", "값", "뜻"], [
    ["scope", "내부 / 외부", "같은 법령 안 / 다른 법령"],
    ["granularity", "조문 / 법령", "조문까지 찾음 / 법령 전체만(조문 없이 「방송법」에 따른 …, 또는 조문을 못 찾음)"],
    ["mutatis", "true / false", "준용 문장(…을 준용한다) 안의 인용. 내용을 통째로 끌어와 영향이 크다"],
    ["src_part / dst_part", "제2항제3호 등", "출발 조문 안 위치 / 대상 조문 안 위치. 동반개정이력은 dst_part에 개정 공포일"],
    ["dst_note", "미수록·대상 미상·조약·약칭 추정·조문 추정·개칭 전 이름", "못 찾았거나(미수록: 수집한 현행에 없음, 대상 미상, 조약) 추정으로 이은 것(약칭 추정, 조문 추정, 개칭 전 이름: 옛 이름이라 법령 단위로만 이음)"],
    ["necessity", "상 / 중 / 하", "동반개정 필요도(AI 판정 관계·개념차용). 화면 기본은 '하' 숨김"],
    ["method", "규칙 / API / LLM / 임베딩", "만든 방법. 재계산·삭제 범위를 고를 때 쓴다"],
    ["evidence, rationale", "문장", "근거 문장(원문에 실제로 있는 것만) / AI 판정 사유"],
    ["dst_text", "「지방자치법」 제5조제2항", "원문에 적힌 표기. 개칭 전 옛 이름이 그대로 남을 수 있다"],
  ], [2.1, 3.4, 7.0], { mono: [0] });
  add(s);
}
{
  const s = new Slide();
  const y = head(s, "화면이 만드는 묶음과 보정", "DB에 그대로 있지 않고 관계도 API·매일 갱신이 덧붙이는 개념들.");
  cards(s, y, [
    { h: "문서 전체(가상 조문)", color: C.whole, d: "행정규칙·자치법규 관계도에서, 다른 문서 조문이 이 문서를 조문 없이 가리키는 관계(dst_article_id 없음)를 가상 조문 a:id:whole에 붙인다. 본문 조문이 없는 문서(첨부파일만)도 이것만 생길 수 있다." },
    { h: "자치법규 묶음(ordin_bundles)", color: C.ordin, d: "법령 조문에 이어진 자치법규는 수백 개 지자체가 같은 표준조례를 두어 목록이 쓸모없어진다. 그래서 조문·관계 종류마다 '자치법규 N건 · M개 지자체' 한 줄로 접는다(org_refs에 예시 40개)." },
    { h: "개칭 별칭(RENAMED)", color: C.gold, d: "옛 이름으로 인용한 원문을 현행 법령에 잇는 표. ① 부칙 “「A」를 「B」로 한다”(법령 단위로만, 비고 '개칭 전 이름') ② 매일 갱신이 옮겨 온 관계 이력(조문까지). build_aliases.renamed_from_db()가 매번 DB로 만든다(968개)." },
    { h: "오해 소지 종류 표시", color: C.navy, d: "법령인데 지자체 이름으로 시작하고 '규칙·조례'로 끝나 자치법규처럼 보이는 것(예: 제주특별자치도 주민소환관리규칙 = 중앙선거관리위원회규칙)만 관계도 이름 뒤에 종류를 붙인다(labels.ts misleadingKind)." },
    { h: "시행예정 거르기", color: C.special, d: "법제처 시행예정 목록에 낡은 판이 남는다. 시행일 지난 판, 같은 시행일에 더 늦게 공포된 판이 있는 옛 판, 현행보다 먼저 공포돼 뒤 개정이 빠진 조문을 뺀다. 화면은 오늘(KST) 이전 시행분을 한 번 더 거른다." },
    { h: "소관기관 범위", color: C.deleg, d: "검색의 기관 선택. 중앙: 부처 → 소속기관(행정규칙 원본의 소관부처코드로 묶음, orgParents.json). 지자체: 광역 → 기초·본청·교육청. 광역만 고르면 관할 전부." },
  ], { cols: 3 });
  add(s);
}

// ═══ 3. 전체 아키텍처 ═══
chapter(3, "전체 아키텍처", "법제처 원본이 어떻게 수집·저장·계산되어 웹 화면까지 가는지 구성 요소별로 본다.",
  ["구성 요소와 연결", "저장소(코드) 구조", "기술 스택", "계정·비밀값·권한"]);
{
  const s = new Slide();
  head(s, "구성 요소와 연결", "실선은 데이터가 흐르는 방향, 점선은 가끔·수동으로 쓰는 길이다.");
  // 맨 왼쪽: 외부 원천
  box(s, 0.55, 2.05, 2.1, 1.05, "법제처 Open API", "목록·본문·위임법령\n(OC 인증키)", C.navy);
  box(s, 0.55, 4.85, 2.1, 1.05, "Anthropic API", "Claude Haiku\n개념차용·유사 판정", C.similar);
  // 가운데: 실행 장소
  s.shape(3.15, 1.75, 3.6, 4.55, { fill: C.paper, line: C.line, geom: "roundRect", radius: 4000 });
  lbl(s, 3.15, 1.80, 3.6, "GitHub Actions (공개 저장소)", C.navy, 11);
  box(s, 3.35, 2.20, 3.2, 0.95, "매일 갱신 03:00", "collect_raw.py → daily_update.py", C.deleg, { sz: 11.5 });
  box(s, 3.35, 3.30, 3.2, 0.85, "아침 감시 09:00", "watch.py", C.cite, { sz: 11.5 });
  box(s, 3.35, 4.30, 3.2, 0.85, "월간 재계산(예정)", "full_recompute.py", C.gold, { sz: 11.5 });
  box(s, 3.35, 5.30, 3.2, 0.8, "이 PC(수동)", "임베딩·유사 판정·초기 적재", C.sub, { sz: 11.5 });
  // 저장
  s.shape(7.25, 1.75, 2.6, 4.55, { fill: C.paper, line: C.line, geom: "roundRect", radius: 4000 });
  lbl(s, 7.25, 1.80, 2.6, "Supabase (Pro)", C.navy, 11);
  box(s, 7.45, 2.20, 2.2, 1.25, "Storage", "원본 XML·목록 스냅숏\n(gzip)", C.ordin, { sz: 11.5 });
  box(s, 7.45, 3.65, 2.2, 2.4, "Postgres", "laws · articles\nrelations\ngraph_cache\njob_checkpoints\nrun_log", C.navy, { sz: 11.5 });
  // 웹
  box(s, 10.35, 2.50, 2.45, 1.45, "Vercel (Pro)", "Next.js 15 웹·API\nkor-lawweave.app", C.navy);
  box(s, 10.35, 4.60, 2.45, 1.0, "이용자 브라우저", "검색·관계도·엑셀", C.sub);
  // 화살표
  s.arrow(2.65, 2.60, 3.35, 2.60, { color: C.deleg, w: 2 });
  lbl(s, 2.6, 2.25, 0.8, "목록·본문");
  s.arrow(6.55, 2.50, 7.45, 2.70, { color: C.deleg, w: 2 });
  s.arrow(6.55, 2.90, 7.45, 4.10, { color: C.deleg, w: 2 });
  s.arrow(2.65, 5.30, 3.35, 3.05, { color: C.similar, w: 1.5, dash: "dash", tail: true, head: false });
  lbl(s, 1.4, 3.90, 1.7, "개념차용(매일 새 판)", C.similar);
  s.arrow(6.55, 3.70, 7.45, 4.50, { color: C.cite, w: 1.5 });
  s.arrow(6.55, 4.70, 7.45, 4.90, { color: C.gold, w: 1.5 });
  s.arrow(6.55, 5.70, 7.45, 5.60, { color: C.sub, w: 1.5, dash: "dash" });
  s.arrow(9.65, 4.60, 10.35, 3.50, { color: C.navy, w: 2 });
  s.arrow(11.57, 3.95, 11.57, 4.60, { color: C.navy, w: 2, tail: true });
  note(s, M, 6.42, FULL, "핵심", "웹은 DB를 읽기만 한다(web_reader 계정, RLS). 쓰기는 모두 파이프라인(SUPABASE_DB_URL, 소유자 권한)이 한다. 원본은 Storage에 판 단위로 영구 보관해 다시 파싱할 수 있다.");
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "저장소(코드) 구조", "C:\\claude_work\\law-relation (origin: techbird73-bit/law-relation, 기본 브랜치 main)");
  table(s, y, ["경로", "내용"], [
    ["pipeline/", "수집·파싱·적재·관계 계산·AI 판정·매일 갱신·감시·재계산 파이썬 스크립트(6장)"],
    ["web/", "Next.js 15 앱. app/(화면·API 라우트), lib/(검색·관계도·DB·라벨), middleware.ts(/admin 인증). Vercel Root Directory"],
    ["db/schema.sql", "DB 표·색인·권한·RLS 정의(운영 DB 변경 때 함께 고친다)"],
    ["tests/", "파이썬 단위 테스트(unittest), e2e_search.py(실데이터 끝까지 시험, 개발 서버 필요)"],
    [".github/workflows/", "collect-raw.yml(매일 갱신·실패 알림), watch.yml(아침 감시)"],
    ["data/", "로컬 작업 폴더(git 제외): raw/ 원본 사본, parsed/ 파싱 결과·별칭표, state/ 진행 상태, logs/ 실행 기록, exports/"],
    ["docs/", "설계·결정 문서: plan.md, relation-types.md(유형 정의), followup-7-8.md, p3/p4-design.md, manual/(사용자 매뉴얼)"],
    ["docs/checklist.md, docs/context-notes.md", "할 일 체크리스트와 결정·사유 기록(작업마다 갱신). 처음 맡으면 docs/context-notes.md부터 읽는다"],
    [".env (git 제외)", "로컬 비밀값: LAW_OC, SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_DB_URL, WEB_DB_URL, ANTHROPIC_API_KEY"],
  ], [3.0, 9.4], { mono: [0] });
  add(s);
}
{
  const s = new Slide();
  const y = head(s, "기술 스택");
  cards(s, y, [
    { h: "파이프라인", color: C.deleg, d: "Python 3.12(Actions)·3.15(이 PC), psycopg 3(Postgres), urllib(법제처 API), anthropic SDK(Haiku 배치), 임베딩 bge-m3(이 PC, numpy 반정밀도 파일). 외부 라이브러리를 최소로 둔다." },
    { h: "DB·저장소", color: C.navy, d: "Supabase Pro: Postgres(약 6.8GB/기본 8GB), pgvector halfvec(embeddings 표, 현재 비어 있음), Storage(원본 gzip). RLS + 읽기 전용 역할 web_reader(statement_timeout 60초)." },
    { h: "웹", color: C.cite, d: "Next.js 15.5 App Router, React 19, TypeScript, pg(Pool, 최대 3연결), Cytoscape 기반 마인드맵(lib/mindmap.ts), 엑셀은 서버에서 생성(/api/card). Vercel Pro, 도메인 kor-lawweave.app." },
    { h: "운영·시험", color: C.gold, d: "GitHub Actions(매일 갱신·감시), GitHub 이슈 알림, run_log + /admin 대시보드, unittest 156개·npm test(node --test) 13개, tests/e2e_search.py(실데이터 대조), 내장 브라우저 확인." },
  ], { cols: 2 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "계정·비밀값·권한", "비밀값의 값은 어디에도 적지 않는다. 위치와 이름만 관리한다. 웹 입력칸에 비밀값을 넣는 일은 사람이 직접 한다.");
  table(s, y, ["이름", "어디에", "쓰는 곳", "권한·주의"], [
    ["LAW_OC", "GitHub Secrets, 로컬 .env", "법제처 Open API 인증키", "응답 링크의 OC=는 저장 전에 가린다(redact). 동시 요청 2개 이하"],
    ["SUPABASE_DB_URL", "GitHub Secrets, 로컬 .env", "파이프라인 DB 쓰기", "소유자 권한. 운영 DB 구조 변경은 승인 후"],
    ["SUPABASE_URL / SUPABASE_SECRET_KEY", "GitHub Secrets, 로컬 .env", "Storage 원본 읽기·쓰기", "서비스 키. 웹에 넣지 않는다"],
    ["WEB_DB_URL", "Vercel 환경변수, 로컬 .env", "웹 DB 읽기", "web_reader 계정(postgresql://web_reader.…). 읽기 전용, 60초 제한"],
    ["ADMIN_PASSWORD", "Vercel 환경변수", "/admin Basic 인증", "UTF-8·앞뒤 공백 무시. 바꾸면 재배포해야 적용"],
    ["ANTHROPIC_API_KEY", "GitHub Secrets, 로컬 .env", "개념차용·유사 판정", "월 상한 20달러(daily_update.AI_CAP), 사용액은 job_checkpoints ai_spend"],
    ["GITHUB_TOKEN(자동)", "Actions 기본", "실패·경고 이슈 열기", "워크플로 permissions: issues: write"],
  ], [2.9, 2.6, 2.7, 4.3], { mono: [0] });
  y = BOTTOM - 0.62;
  note(s, M, y, FULL, "web_reader 권한", "laws·articles·relations·graph_cache·run_log·job_checkpoints 읽기(select)와 정책 web_reader_read만 있다. 새 표를 웹에서 읽으려면 grant + policy를 schema.sql과 운영 DB에 함께 추가한다.", "warn");
  add(s);
}

// ═══ 4. DB 구성 ═══
chapter(4, "DB 구성", "표 사이의 관계와 칸의 뜻, 색인과 용량, 권한을 정리한다.",
  ["표 관계도(ERD)", "laws·articles", "relations", "운영 표: graph_cache·job_checkpoints·run_log", "AI·미사용 표", "색인·용량·권한"]);
{
  const s = new Slide();
  head(s, "표 관계도(ERD)", "굵은 화살표는 외래키(삭제 시 함께 지움, on delete cascade). 웹은 회색 표를 쓰지 않는다.");
  box(s, 0.7, 1.8, 2.8, 1.5, "laws", "문서 판 1행\nsource·source_id·mst\nname·status·authority", C.navy, { sz: 13 });
  box(s, 4.6, 1.8, 2.8, 1.5, "articles", "조문·부칙·별표 1행\nlaw_id·article_key\ncontent·structure", C.navy, { sz: 13 });
  box(s, 8.6, 1.8, 3.9, 1.95, "relations", "관계 1행\nsrc_article_id → dst_article_id\n또는 dst_law_id(법령 단위)\ntype·method·dst_note…", C.cite, { sz: 13 });
  s.arrow(4.6, 2.55, 3.5, 2.55, { color: C.navy, w: 2.5 });
  lbl(s, 3.5, 2.15, 1.1, "law_id", C.navy);
  s.arrow(8.6, 2.3, 7.4, 2.3, { color: C.cite, w: 2.5 });
  lbl(s, 7.35, 1.9, 1.3, "src·dst_article_id", C.cite, 9);
  s.arrow(8.6, 3.5, 3.5, 3.1, { color: C.cite, w: 2, dash: "dash" });
  lbl(s, 5.4, 3.4, 2, "dst_law_id(법령 단위)", C.cite, 9);
  box(s, 0.7, 4.35, 2.6, 1.15, "graph_cache", "체계 이름 → 관계도 JSON(gzip)", C.ordin, { sz: 12 });
  box(s, 3.55, 4.35, 2.6, 1.15, "job_checkpoints", "작업별 마지막 상태(jsonb)", C.gold, { sz: 12 });
  box(s, 6.4, 4.35, 2.6, 1.15, "run_log", "실행 1회 1행(운영 현황)", C.gold, { sz: 12 });
  box(s, 9.25, 4.35, 3.25, 1.15, "llm_judgments", "AI 판정 재사용 열쇠·결과", C.similar, { sz: 12 });
  s.arrow(10.6, 4.35, 10.6, 3.75, { color: C.similar, w: 1.5, dash: "dash" });
  lbl(s, 10.65, 3.85, 1.2, "judge_key", C.similar, 9);
  box(s, 0.7, 5.8, 11.8, 0.6, "미사용·예비: embeddings(pgvector, 비어 있음 — 임베딩은 로컬 파일) · terms · change_events · review_queue(검토 큐 8-4 예정)", null, C.sub, { fill: C.paper, sz: 11 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "laws · articles", "판과 조문. 두 표만으로 원문을 다시 만들 수 있다(월간 재계산이 원본 대신 이 표를 쓴다).");
  const half = (FULL - 0.3) / 2;
  table(s, y, ["laws 칸", "뜻"], [
    ["id", "bigserial. 판 번호"], ["source", "law / admrul / ordin"], ["source_id", "문서ID(판이 바뀌어도 그대로)"], ["mst", "판 일련번호. (source, mst) 유일"],
    ["name / short_name", "이름 / 약칭(정보통신망법 등)"], ["kind", "법률·대통령령·부령·고시·조례 등"], ["authority", "소관부처 또는 지자체"],
    ["promulgated_at / effective_at", "공포일 / 시행일"], ["status", "현행·시행예정·연혁·폐지"], ["raw_path, fetched_at", "원본 경로, 받은 시각"],
  ], [2.6, 3.4], { x: M, w: half, mono: [0], maxSz: 11 });
  table(s, y, ["articles 칸", "뜻"], [
    ["id, law_id", "조문 번호, 판 번호(laws.id)"], ["article_key", "조문 열쇠(2장). (law_id, article_key) 유일"], ["jo_no / jo_branch", "조 / 가지 번호"],
    ["title, location", "조문 제목, 편·장·절 위치"], ["content", "본문 원문(별표·부칙도)"], ["structure", "항·호·목 골격과 줄 번호(jsonb, 원문 빼고)"],
    ["is_addendum / is_deleted", "부칙 / 삭제된 조문"], ["effective_at, note", "조문 시행일, 조문참고(본조신설 등)"], ["content_hash", "내용 지문값: 같으면 AI 판정 재사용"], ["cluster_id", "거의 같은 조례 조문 묶음 대표(설계상 자리, 비어 있음)"],
  ], [2.6, 3.4], { x: M + half + 0.3, w: half, mono: [0], maxSz: 11 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "relations 읽는 법", "관계 한 행 = 출발 조문 하나에서 대상 하나로. 대상은 조문(dst_article_id) 또는 법령 전체(dst_law_id만) 또는 못 찾음(둘 다 비고 dst_note).");
  table(s, y, ["경우", "dst_article_id", "dst_law_id", "dst_note", "화면"], [
    ["조문까지 찾음", "있음", "있음 또는 비움", "비움·약칭 추정", "조문 마디로 이어짐"],
    ["법령 전체를 가리킴", "비움", "있음", "비움·개칭 전 이름", "'법령 전체' 마디(행정규칙·자치법규 대상이면 '문서 전체')"],
    ["못 찾음", "비움", "비움", "미수록·대상 미상·조약", "'인용 대상 확인 필요' 회색 마디"],
    ["AI 판정 관계", "있음", "있음", "조문 추정(개념차용)", "필요도 상·중·하 표시, 사유(rationale)"],
  ], [2.4, 1.8, 2.1, 2.4, 3.7]);
  y += 2.3;
  code(s, M, y, FULL, [
    "# 한 조문에서 나가는·들어오는 관계(대상 이름 포함)",
    "select r.type, r.scope, r.granularity, r.dst_text, r.dst_note, dl.name as dst_law, da.article_key",
    "  from relations r left join articles da on da.id = r.dst_article_id",
    "  left join laws dl on dl.id = coalesce(da.law_id, r.dst_law_id)",
    " where r.src_article_id = :조문id;          -- 들어오는 쪽은 r.dst_article_id = :조문id",
    "",
    "# 유형·방법별 건수(약 12초, 전체를 훑는다)",
    "select type, method, count(*) from relations group by 1, 2 order by 1, 2;",
  ]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "운영 표: graph_cache · job_checkpoints · run_log");
  table(s, y, ["표·작업", "칸·열쇠", "내용", "누가 쓰고 읽나"], [
    ["graph_cache", "name(체계 이름), data(bytea gzip JSON), n_edges, built_at", "관계 2,000개 이상 체계의 관계도 데이터(약 597개, 336MB)", "build_graph_cache.py·매일 갱신·재계산이 쓰고 /api/graph가 먼저 읽는다"],
    ["job_checkpoints / daily_update", "cursor: list_date + 통계", "마지막 매일 갱신 완료 기록", "아침 감시가 36시간 지연을 본다"],
    ["job_checkpoints / ai_spend", "cursor: {\"2026-11\": 달러}", "월별 AI 사용액(자동 커밋, 실패해도 남김)", "concept_relations가 상한 판단, /admin 표시"],
    ["job_checkpoints / concept_queue", "cursor: {ids: [조문id…]}", "상한·오류로 미룬 개념차용 조문", "다음 날 먼저 처리"],
    ["job_checkpoints / full_recompute", "cursor: 계획(번호 범위)·완료 조각·차이·적용 수", "월간 재계산 진행 상태(--state db)", "다음 실행이 남은 조각부터 이어 간다"],
    ["run_log", "job, started_at, finished_at, status, stats(jsonb), error", "실행 1회 1행: collect_raw / daily_update / watch / full_recompute", "/admin 대시보드. 오류 문구의 연결 주소는 가린다"],
  ], [2.7, 3.4, 3.5, 2.9], { mono: [0] });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "AI 판정·예비 표", "AI 판정은 같은 입력이면 다시 묻지 않도록 결과를 열쇠로 저장한다.");
  table(s, y, ["표", "핵심 칸", "설명"], [
    ["llm_judgments", "judge_key(PK), src_hash, dst_hash, prompt_version, model, result(jsonb), 토큰 수", "유사제도·유사규정 판정 결과. (두 조문 지문값, 프롬프트 판, 모델)이 같으면 재사용. 약 0.7GB"],
    ["embeddings", "(content_hash, model) PK, halfvec(1024), hnsw 색인", "설계상 자리. 현재 임베딩은 이 PC 로컬 파일(numpy)에 두어 비어 있다"],
    ["terms", "term, normalized, article_id, definition", "정의 조문 용어(예비)"],
    ["change_events", "source, source_id, old/new_mst, changed_article_keys", "개정 사건 기록(예비, 8-4 검토 큐용)"],
    ["review_queue", "change_event_id, relation_id, status(대기·확정·기각·보류), assignee", "개정 영향 검토 큐(8-4, 이용 대상 결정 후 구현)"],
  ], [2.2, 4.7, 5.5], { mono: [0] });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "색인·용량·권한(RLS)", "운영 DB 구조(표·색인) 변경은 승인을 받고 db/schema.sql에도 함께 적는다.");
  table(s, y, ["항목", "내용"], [
    ["주요 색인", "laws(source, source_id); articles unique(law_id, article_key); relations(src_article_id), (dst_article_id), (type), (dst_law_id), 부분 색인 (dst_law_id) where dst_article_id is null"],
    ["없는 색인(주의)", "relations.dst_note — '미수록' 조회가 600만 행 가까이 훑어 5분 넘게 걸릴 수 있다(부분 색인 후보, 승인 필요)"],
    ["용량", "DB 약 6.8GB(Pro 기본 8GB의 85%): articles 3.6GB, relations 1.9GB, llm_judgments 0.7GB, graph_cache 0.3GB. 넘으면 GB당 추가 요금"],
    ["RLS", "모든 public 표 RLS 켬. 정책: authenticated 읽기(예비), web_reader_read(laws·articles·relations·graph_cache·run_log·job_checkpoints)"],
    ["시간 제한", "web_reader statement_timeout 60초. 파이프라인은 연결마다 set statement_timeout = 0"],
    ["어림 건수", "select relname, reltuples::bigint from pg_class where relname in ('articles','relations'); — count(*)보다 훨씬 빠르다"],
  ], [2.2, 10.2], { maxSz: 11.5 });
  add(s);
}

// ═══ 5. 데이터 흐름 ═══
chapter(5, "데이터 흐름", "처음 한 번 만든 과정과, 매일·매월 되풀이되는 과정을 단계별로 본다.",
  ["초기 구축(한 번)", "매일 갱신 상세", "관계를 새 판으로 옮기기(repoint)", "아침 감시", "월간 재계산", "원본 저장소 키 구조"]);
{
  const s = new Slide();
  head(s, "초기 구축(한 번 한 것)", "전체 적재는 이 PC에서 단계별로 했다. 다시 전체를 만들 일은 드물고, 지금은 매일 갱신과 월간 재계산이 유지한다.");
  const steps = [
    ["1 수집", "collect_raw.py\n목록·본문 원본 → Storage", C.navy], ["2 파싱", "parse_all_*.py\n조문·부칙·별표", C.navy], ["3 적재", "load_db.py, parse_tables.py\nlaws·articles", C.navy],
    ["4 규칙 관계", "build_relations.py\n인용·특례", C.cite], ["5 위임", "build_delegations.py\n위임법령 API", C.deleg], ["6 동반개정", "build_coamend.py\n부칙", C.coamend],
    ["7 임베딩", "embed.py(bge-m3)\n로컬 파일", C.sub], ["8 유사 판정", "build_similar_candidates.py\njudge_batch.py", C.similar], ["9 개념차용", "concept_borrow.py", C.concept],
    ["10 캐시", "build_graph_cache.py\n--min 2000", C.ordin],
  ];
  const cw = 2.3, ch = 1.35, gx = 0.2;
  steps.forEach(([t, d, col], i) => {
    const r = Math.floor(i / 5), c = i % 5, x = M + c * (cw + gx), y = 1.75 + r * (ch + 0.75);
    box(s, x, y, cw, ch, t, d, col, { sz: 13 });
    if (c < 4) s.arrow(x + cw, y + ch / 2, x + cw + gx, y + ch / 2, { color: C.sub, w: 1.5 });
  });
  s.arrow(M + 4 * (cw + gx) + cw / 2, 1.75 + ch, M + cw / 2, 1.75 + ch + 0.75, { color: C.sub, w: 1.5, dash: "dash" });
  note(s, M, 5.55, FULL, "기록", "단계마다 결정과 수치는 docs/context-notes.md에, 통계는 data/parsed/*_report.json에 남아 있다. 개발 표본 세트는 make_devset.py(법령 전체, 행정규칙 종류별 10%, 자치법규 시도별 지자체 10%).");
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "매일 갱신 상세(03:00, collect-raw.yml)", "목록 스냅숏을 DB와 맞대어 바뀐 판만 넣고 지운다. 한 트랜잭션으로 묶어 중간에 실패하면 되돌린다(AI 사용액·대기열은 따로 남김).");
  table(s, y, ["단계", "하는 일", "안전장치·비고"], [
    ["1 수집", "법령·위임법령·행정규칙·자치법규·시행예정 목록(날짜별 스냅숏) → 새 판 본문만 받기", "목록 쪽 실패는 10·30·60·120·300초 재시도(약 9분), 2쪽씩 동시, 동시 요청 2개 이하"],
    ["2 계획(plan)", "목록 vs DB: insert(새 판), delete(사라진 판), to_history(연혁으로), retired(물러난 현행본)", "check_sane: 현행본이 하루에 2%(또는 50건)보다 많이 줄면 멈춘다. 본문을 못 받은 새 판은 다음 날로"],
    ["3 넣기", "새 판을 laws·articles(별표·부칙 포함)에 넣는다", ""],
    ["4 옮기기(repoint)", "옛 판을 가리키던 관계를 같은 문서ID 새 판의 같은 조문 열쇠로 옮긴다", "옛 판에서 나가던 인용·특례·위임과 내용이 바뀐 조문의 개념차용은 지우고 다시 계산"],
    ["5 규칙 관계", "새 판의 인용·특례(개칭 별칭 포함), 위임(위임법령 원본), 동반개정이력", "build_* 함수를 그대로 쓴다(월간 재계산과 같은 코드)"],
    ["6 개념차용", "바뀐 조문만 AI로 판정", "월 상한 20달러에 닿으면 남은 조문을 concept_queue로 미룸"],
    ["7 시행예정", "새 시행예정 판 넣기, 목록에서 빠진 판 지우기", "시행예정은 관계를 만들지 않는다"],
    ["8 마무리", "커밋 → 완료 기록 → 영향받은 체계의 관계도 캐시 3개씩 동시 재생성 → 전체 현황 집계 → run_log", "실패 시 run_log '실패' + GitHub 이슈 '매일 갱신 실패 날짜'"],
  ], [1.7, 5.6, 5.1], { maxSz: 11 });
  add(s);
}
{
  const s = new Slide();
  const y = head(s, "관계를 새 판으로 옮기기(repoint)", "판이 바뀌어도 관계를 처음부터 다시 만들지 않고, 판정 비용이 드는 관계(AI)는 내용이 같으면 그대로 살린다.");
  box(s, 0.8, 2.0, 2.7, 1.15, "옛 판 조문", "law 100 · 000700", C.sub);
  box(s, 0.8, 4.5, 2.7, 1.15, "새 판 조문", "law 200 · 000700", C.navy);
  box(s, 5.1, 2.0, 3.0, 1.15, "다른 법령 조문", "옛 판을 가리키던 관계(피인용 등)", C.cite);
  s.arrow(5.1, 2.45, 3.5, 2.45, { color: C.cite, w: 2, dash: "dash" });
  lbl(s, 3.6, 2.05, 1.4, "옮기기 전", C.cite, 10);
  s.arrow(5.1, 2.9, 3.5, 4.9, { color: C.deleg, w: 2.5 });
  lbl(s, 4.3, 3.95, 2.3, "같은 article_key로 옮김", C.deleg, 10.5);
  s.arrow(2.15, 3.15, 2.15, 4.5, { color: C.sub, w: 1.5, dash: "dash" });
  lbl(s, 0.4, 3.65, 1.7, "amap(옛→새)", C.sub, 10);
  cards(s, 1.9, [
    { h: "옮기는 것", color: C.deleg, d: "들어오는 관계 전부(대상 조문을 새 판 같은 열쇠로). 조문이 없어졌으면 법령 단위로. 유사제도·유사규정은 상대 조문이 사라지면 버린다." },
    { h: "다시 계산하는 것", color: C.cite, d: "옛 판에서 나가던 인용·특례·위임(새 원문으로), 내용이 바뀐 조문의 개념차용. 옛 판 부칙에서 나온 동반개정이력은 지우고 새 판 부칙으로." },
    { h: "놓치는 것", color: C.red, d: "판이 그대로인 문서와 새로 생긴 문서 사이의 관계, 규칙 개선 효과 → 월간 재계산이 잡는다." },
  ], { cols: 1, h: 1.45, gap: 0.18, x: 8.7, w: W - M - 8.7 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "아침 감시(09:00, watch.yml → watch.py)", "1분짜리 확인. 문제가 있으면 실패로 끝나고 GitHub 이슈 '아침 감시 경고 YYYY-MM-DD'를 연다(같은 날이면 댓글).");
  table(s, y, ["확인", "기준", "실패 예"], [
    ["매일 갱신 완료", "job_checkpoints daily_update(status 완료)의 updated_at이 36시간 이내", "실행이 아예 안 됐거나 이틀째 실패"],
    ["첫 화면", "https://kor-lawweave.app/ 가 200, 10초 이내", "배포 실패, 도메인·인증서 문제"],
    ["관계도 API", "/api/graph?name=주민등록법 200, 10초 이내", "DB 연결 실패, 캐시 손상"],
    ["문서 관계도 API", "/api/graph?doc=ordin:2140009(인천광역시 도시계획 조례)", "실시간 생성 경로 장애"],
    ["AI 사용액", "이번 달 ai_spend가 상한(20달러)의 80% 미만", "개념차용 대상이 갑자기 많아짐"],
  ], [2.4, 6.0, 4.0]);
  y = BOTTOM - 1.25;
  code(s, M, y, FULL, ["# 이 PC에서 돌리면 run_log에 '이 PC'로 남는다(시험 때는 주의)", "python pipeline/watch.py"]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "월간 재계산(full_recompute.py)", "규칙 관계(인용·특례·위임·동반개정이력)를 현행 문서 전체로 다시 계산해 저장된 것과 맞춘다. AI 관계는 건드리지 않는다.");
  table(s, y, ["항목", "내용"], [
    ["재료", "원본 재다운로드 없이 DB 조문(본문·항호 구조·별표·부칙)으로 파싱 결과를 다시 만든다. 위임만 Storage의 위임법령 원본(8개 동시 받기)"],
    ["조각", "59개: 인용 법령 1,000·행정규칙 3,000·자치법규 5,000건씩, 위임·동반개정 법령 1,000건씩. 계획은 문서 번호 범위로 저장(여러 날 이어도 안 흔들림)"],
    ["이어 달리기", "조각마다 진행 상태 저장(파일 또는 --state db). --max-minutes가 지나면 멈추고 다음 실행이 남은 조각부터. --monthly: 이번 달 끝났으면 건너뜀"],
    ["비교", "매일 갱신 insert_rows와 같은 방식으로 임시 표에서 DB 번호를 붙여 저장된 관계와 열쇠(출발·대상·유형·범위·단위·준용·위치·표기·비고)로 대조"],
    ["적용 규칙(--apply)", "새로 생김은 넣고, 사라짐은 기존 대상이 비었거나(예전 미수록) 현행이 아닐 때만 지움. 현행을 가리키는 기존 관계는 남김. 조각 차이 5% 초과(기존 200건 이상)면 보류"],
    ["마무리", "바뀐 체계 관계도 캐시 재생성, run_log 'full_recompute'. --rollback은 적용 코드를 돌리고 되돌리는 시험"],
    ["시간", "이 PC 약 36분(자치법규 인용 17·위임 9·행정규칙 5·법령 3·동반개정 1분). Actions 예상 40~60분"],
  ], [2.2, 10.2], { maxSz: 11.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "원본 저장소(Storage) 키 구조", "저장소는 storage.py로 로컬 폴더와 Supabase Storage가 같은 put/get/exists로 동작한다(--storage auto|local|supabase).");
  table(s, y, ["키", "내용", "만드는 곳"], [
    ["list/{source}/{YYYYMMDD}.json.gz", "그날 목록 스냅숏(상세링크 칸은 인증키가 있어 뺀다). 같은 날 다시 돌리면 이것을 쓴다", "collect_raw.collect_list"],
    ["{source}/{문서ID}/{MST}.xml.gz", "본문 원본(OC=*** 가림). source: law·admrul·ordin·eflaw", "collect_raw.fetch_one"],
    ["delegated/{법령ID}/{MST}.xml.gz", "위임법령(lsDelegated) 원본. 위임 관계 계산 재료", "collect_raw(sources에 delegated)"],
    ["manifest(대상별)", "이미 받은 본문 목록(건너뛰기 판단)", "collect_raw"],
    ["data/state/list_{source}_{날짜}.json", "목록 받기 중간 저장(로컬). 끊겨도 이어 받기", "collect_list"],
    ["data/state/failed_{source}.jsonl", "본문 실패 목록. Actions 산출물 failed-logs로 보관", "collect_bodies"],
  ], [3.6, 6.0, 2.8], { mono: [0, 2] });
  add(s);
}

// ═══ 6. 파이프라인 단위 기능 ═══
chapter(6, "파이프라인 단위 기능", "pipeline/ 스크립트를 역할별로 묶고, 자주 쓰는 함수와 옵션을 적는다. 모든 파일 첫 줄에 역할 주석이 있다.",
  ["수집·저장", "파싱·적재", "관계 계산", "AI 판정", "운영(매일 갱신·감시·재계산·기록)", "내보내기·측정"]);
{
  const s = new Slide();
  let y = head(s, "수집·파싱·적재");
  table(s, y, ["파일", "역할", "입력 → 출력", "자주 쓰는 옵션·함수"], [
    ["lawapi.py", "법제처 Open API 클라이언트, env() 비밀값 읽기", "lawSearch.do·lawService.do → XML", "fetch(재시도 3회), search_page(display 100), version_keys(문서ID·MST)"],
    ["collect_raw.py", "목록·본문 원본 수집(끊겨도 이어서)", "API → Storage", "--sources law,delegated,admrul,ordin,eflaw --workers 2 --list-date --max-minutes --phase list|bodies"],
    ["storage.py", "로컬·Supabase 저장소 공통 인터페이스", "", "make_storage('auto'|'local'|'supabase'), put/get/exists"],
    ["mirror_raw.py", "Storage 원본을 data/raw로 복사", "Storage → 로컬", "개발 세트만 또는 전체"],
    ["parse_law.py / parse_admrul.py / parse_ordin.py", "본문 XML → 조문(조·항·호·목, 위치, 지문값)·부칙", "XML → dict", "결과 모양이 셋 다 같다(law·articles·addenda)"],
    ["parse_tables.py", "별표·서식을 조문처럼(tbl:구분:번호)", "XML → 별표 목록", "자치법규 별표는 첨부파일뿐이라 뺌"],
    ["parse_all_*.py", "원본 전체 파싱 → 한 파일 + 이상 사례 집계", "data/raw → data/parsed/*.jsonl.gz", "초기 구축용"],
    ["load_db.py", "파싱 결과를 laws·articles에 적재", "jsonl → DB", "article_rows(부칙 열쇠 add:날짜:번호), law_row"],
  ], [3.1, 3.2, 2.5, 3.6], { mono: [0], maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관계 계산(규칙·API)");
  table(s, y, ["파일", "역할", "핵심"], [
    ["parse_citations.py", "조문 본문에서 인용·특례·준용을 규칙으로 뽑기", "extract(): 「」 법령명, 같은 법·이 법·법·영, 조·항·호 범위(부터…까지), 특례 문형. build_aliases(약칭 정의)"],
    ["build_relations.py", "뽑은 인용을 대상 법령·조문에 연결", "build_index(이름·약칭), build_loose_index(조사·띄어쓰기 차이), resolve_variant(정식 별칭 → 개칭 별칭 RENAMED → 표기 차이 → 같은 지자체 줄인 이름), pick(법령 > 같은 지자체 > 그 밖)"],
    ["build_aliases.py", "개칭 별칭표", "renamed_from_db(): 부칙 개칭 문장(법령 단위) + 관계 이력(조문까지). 단독 실행 시 data/parsed/aliases.json"],
    ["build_delegations.py", "위임법령 원본 → 위임 관계", "링크 종류(시행령·시행규칙·행정규칙·자치법규), 하위 조문 없으면 법령 단위. 인용 링크는 대조용"],
    ["build_coamend.py", "부칙 '(다른 법률의 개정)' → 동반개정이력", "parse_items(): ‘○○법 일부를 다음과 같이 개정한다’ 아래 ‘제N조 중 …’ 줄. 미시행 개정법률을 고친 것은 뺌"],
    ["build_org_parents.py", "기관 → 상위 부처 대응표(web/lib/orgParents.json)", "행정규칙 소속기관은 상위 부처와 같은 소관부처코드. 기관마다 가장 많이 쓴 코드만 본다"],
    ["export_graph.py / build_graph_cache.py", "체계 관계도 JSON / graph_cache 저장", "build(conn, 체계 이름), --min 2000, --law, --prune. 자치법규 상대는 조문마다 묶음으로 접음"],
  ], [3.0, 3.2, 6.2], { mono: [0], maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "AI 판정(Claude Haiku)", "모든 AI 호출은 금액 상한을 두고, 입력 지문값이 같으면 다시 묻지 않는다. 비용이 드는 작업은 미리 알리고 승인받는다.");
  table(s, y, ["파일", "역할", "비용·안전장치"], [
    ["embed.py", "조문을 bge-m3로 임베딩(로컬 numpy 반정밀도 + 열쇠 목록)", "이 PC에서만(모델 약 5GB). 중간 저장으로 이어서"],
    ["build_similar_candidates.py", "임베딩으로 유사 후보 쌍(같은 체계·일반 조항·이미 이어진 쌍 제외)", "무료(로컬 계산)"],
    ["judge_similar.py", "후보 쌍 판정 시험: 같은 표본을 Opus·Sonnet·Haiku로 비교", "금액 상한 넘으면 멈춤"],
    ["judge_batch.py", "유사제도·유사규정 본 판정(배치), llm_judgments 재사용 열쇠", "소관부처 범위로 나눠 실행, 판정 재사용"],
    ["flag_boilerplate.py", "기관별 자체 운영 조항을 가려 필요도 '하'", "배치"],
    ["label_institutions.py", "조문마다 일반화한 제도 이름", "제출 전 토큰 세기로 금액 어림"],
    ["concept_borrow.py", "개념차용: 용어 추출(Haiku) → 정의 조문 무료 검색", "매일 갱신에서 새 판만, 월 상한 20달러, 300번 넘게 쓰인 용어는 필요도 '하'"],
  ], [3.0, 5.4, 4.0], { mono: [0], maxSz: 11 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "운영 스크립트");
  table(s, y, ["파일", "역할", "주요 함수·옵션"], [
    ["daily_update.py", "매일 증분 갱신(5장)", "plan, check_sane, insert_doc, repoint, rule_relations, concept_relations, rebuild_caches(3개 동시), overview(전체 현황), --dry-run, --no-ai, --cap, --list-date"],
    ["full_recompute.py", "월간 규칙 관계 전체 재계산", "--state 파일|db, --monthly, --apply, --rollback, --max-minutes, --only 조각앞부분, --reset"],
    ["watch.py", "아침 감시", "judge(now, 마지막 완료, 사용액, 응답 목록) → 문제 목록"],
    ["run_log.py", "실행 1회를 run_log에 기록(수집·갱신·감시·재계산 공용)", "record(job, started, status, stats, error) — 실행 위치(Actions/이 PC) 자동 표시"],
    ["make_devset.py, measure_*.py", "개발 표본, 규모·기준선 측정", "초기 설계용"],
    ["export_excel.py, read_cards.py", "옛 연관법령카드 양식 엑셀 내보내기 / 카드(hwpx) 읽기(정답셋)", "웹 /api/card가 같은 양식을 만든다"],
  ], [3.0, 3.6, 5.8], { mono: [0], maxSz: 11 });
  y = BOTTOM - 1.62;
  code(s, M, y, FULL, [
    "# 이 PC에서 자주 쓰는 실행(프로젝트 루트, pipeline/ 안에서는 경로 생략)",
    "python pipeline/daily_update.py --list-date 20261121 --dry-run      # 끝까지 계산하고 DB는 되돌림",
    "python pipeline/full_recompute.py --state data/state/fr.json --max-minutes 10   # 비교만, 이어 달리기",
    "python pipeline/build_graph_cache.py --law 주민등록법                          # 캐시 하나 다시 만들기",
  ]);
  add(s);
}

// ═══ 7. 웹 서비스 ═══
chapter(7, "웹 서비스", "Next.js 앱의 화면과 API, 검색·관계도 데이터가 만들어지는 길, 캐시와 관리자 화면.",
  ["화면과 경로", "API", "검색과 소관기관 범위", "관계도 데이터(Graph JSON)", "캐시 정책", "관리자 화면(/admin)"]);
{
  const s = new Slide();
  let y = head(s, "화면과 경로");
  table(s, y, ["경로", "파일", "내용"], [
    ["/", "app/page.tsx, SearchForm.tsx, SearchOptions.tsx", "표어·검색. 소관기관 단계 선택(?g=c|l&a1=&a2=), 검색어(?q), 탭(?t=admrul|ordin), 정렬(?sort), 종류(?kind), 더 보기(?n=120)"],
    ["/law/{체계 이름}", "app/law/[name]/page.tsx, GraphView.tsx", "법령 체계 관계도. 조문은 #a-{법령id}-{조문키}. 연관법령카드 엑셀 버튼"],
    ["/doc/{admrul|ordin}/{문서ID}", "app/doc/[source]/[sid]/page.tsx", "행정규칙·자치법규 문서 관계도(실시간 생성). 본문 조문이 없으면 안내와 국가법령정보센터 링크"],
    ["/admin", "app/admin/page.tsx, middleware.ts", "운영 현황(Basic 인증, 검색엔진 색인 막음)"],
    ["처리 중 표시", "app/Loader.tsx, HitLink.tsx, loading.tsx", "법전 넘기기 아이콘. 검색 제출·정렬 변경·결과 클릭·관계도 데이터 받는 동안"],
    ["결과로 스크롤", "app/ScrollToResults.tsx", "검색어·기관·탭이 바뀔 때만 결과 영역으로"],
  ], [2.7, 3.7, 6.0], { mono: [0, 1], maxSz: 11 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "API", "모든 API는 web_reader로 DB를 읽기만 한다. 응답은 CDN에 하루 캐시(s-maxage=86400, stale-while-revalidate=604800).");
  table(s, y, ["엔드포인트", "인자", "응답", "비고"], [
    ["GET /api/graph", "name=체계 이름 | doc=admrul:문서ID | doc=ordin:문서ID", "Graph JSON", "name은 graph_cache 먼저(X-Graph-Source: cache), 없으면 실시간(live). maxDuration 60초"],
    ["GET /api/article", "조문 id", "{text}", "상세 패널의 긴 본문"],
    ["GET /api/card", "name=체계 이름", "xlsx 파일", "연관법령카드(조문별 연관법령). 필요도 '하'와 같은 법령 안 인용 제외"],
    ["GET /api/health", "—", "{WEB_DB_URL, db}", "배포 점검: 환경변수 형식과 DB 연결만(주소는 가림)"],
  ], [2.2, 3.8, 1.8, 4.6], { mono: [0, 1] });
  y = BOTTOM - 1.4;
  code(s, M, y, FULL, ["# 캐시를 거치지 않고 확인(주소 끝에 아무 값이나 붙임)", "curl -s \"https://kor-lawweave.app/api/graph?name=%EC%A3%BC%EB%AF%BC%EB%93%B1%EB%A1%9D%EB%B2%95&t=$RANDOM\" | head -c 300", "curl -s https://kor-lawweave.app/api/health"]);
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "검색과 소관기관 범위(lib/search.ts, lib/orgs.ts)", "기관을 고르면 검색어 없이도 그 기관 소관 전부, 고르지 않으면 검색어가 있어야 한다.");
  table(s, y, ["조건", "범위(authority 목록)", "예"], [
    ["g=c, a1=부처", "그 부처 + orgParents.json에서 그 부처를 상위로 둔 소속기관 전부", "국토교통부 → 국토지리정보원·항공청 등 포함: 법령 202체계, 행정규칙 1,308건"],
    ["g=c, a1, a2=소속기관", "그 소속기관 하나", "국토지리정보원 → 행정규칙 63건"],
    ["g=l, a1=광역", "본청 + 교육청 + 관할 기초 전부(자치법규 소관 이름의 첫 낱말이 광역)", "서울특별시 → 자치법규 15,753건"],
    ["g=l, a1, a2=본청|교육청|기초", "그 하나", "서울특별시 종로구 + 주차장 → 3건"],
    ["검색어", "띄어쓰기를 지우고 이름·약칭에 LIKE(%·_·\\ 이스케이프)", "법령 탭은 체계로 묶고(baseName), 시행예정 새 법령은 아래에 따로"],
  ], [2.3, 5.4, 4.7], { mono: [0] });
  y = BOTTOM - 0.9;
  note(s, M, y, FULL, "기관 목록", "orgTree()가 현행 문서의 authority를 1시간 묶어 둔다. 중앙은 부·처·청·위원회·그 밖의 기관으로 묶어 보인다. 새 소속기관이 생기면 build_org_parents.py를 다시 돌려 orgParents.json을 커밋한다(안 하면 최상위에 따로 보임).");
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관계도 데이터(Graph JSON)", "lib/graph.ts(실시간)와 pipeline/export_graph.py(캐시)가 같은 모양을 만든다. 둘을 고칠 때는 함께 고친다.");
  table(s, y, ["필드", "내용"], [
    ["system, cut_marked", "체계 번호, 미리보기 자름 표시"],
    ["laws[]", "{id, name, own(이 체계·문서인가), source, authority, kind, sid}"],
    ["articles{'a:법령id:조문키'}", "이 체계(문서)의 조문: label(제N조), title, text(앞부분), 시행예정 표시. 문서 관계도는 'whole' 가상 조문 포함"],
    ["others{'a:…'}", "관계 상대 조문(다른 문서)"],
    ["edges[]", "{from, to(조문 'a:…' 또는 법령 'l:id' 또는 null), kind(피인용·상위 위임 등 화면 이름), necessity, method, note, text, evidence}"],
    ["ordin_bundles[]", "{from, kind, count, docs, orgs, examples, org_names, org_refs} 자치법규 묶음"],
    ["pending{조문}, pending_new[]", "시행예정: 그날 바뀌는 조문 / 새로 생기는 조문(eff, text, cut, deleted)"],
  ], [3.2, 9.2], { mono: [0], maxSz: 11.5 });
  y = BOTTOM - 0.62;
  note(s, M, y, FULL, "화면 그리기", "lib/mindmap.ts의 mount(root, graph)가 탭(관계 종류)·거르기(필요도 하)·조문 목록·마인드맵·상세 패널을 그린다. 이름 표시는 lawName(오해 소지 법령만 종류 덧붙임).");
  add(s);
}
{
  const s = new Slide();
  const y = head(s, "캐시 정책과 반영 시점", "DB가 바뀌어도 화면에 바로 안 보일 수 있는 까닭은 세 겹의 캐시 때문이다.");
  cards(s, y, [
    { h: "① graph_cache(DB)", color: C.ordin, d: "관계 2,000개 이상 체계의 관계도를 미리 만든 것. 매일 갱신·재계산이 영향받은 체계만 다시 만든다. 캐시가 있는 체계는 DB 관계가 바뀌어도 캐시를 다시 만들기 전까지 옛 모습." },
    { h: "② CDN(Vercel)", color: C.cite, d: "API 응답을 하루(s-maxage=86400) 두고, 그 뒤 7일까지는 옛 응답을 주면서 뒤에서 새로 받는다. 급히 확인할 땐 주소에 &t=임의값을 붙인다." },
    { h: "③ 화면 거르기", color: C.special, d: "시행예정은 캐시가 만들어진 뒤 날짜가 지나도 남으므로 화면(mindmap.ts)이 오늘(KST) 이전 시행분을 한 번 더 뺀다." },
    { h: "기관 목록·웹 서버", color: C.gold, d: "orgTree는 서버 프로세스 안 1시간 캐시. 환경변수(ADMIN_PASSWORD 등)는 재배포해야 적용된다." },
  ], { cols: 2 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관리자 화면(/admin)", "middleware.ts가 Basic 인증(ADMIN_PASSWORD, 아이디는 아무거나)으로 막는다. 비밀번호가 없으면 503.");
  table(s, y, ["영역", "내용", "출처"], [
    ["요약 카드", "마지막 매일 갱신·수집·아침 감시, 새 판/넣은·지운 관계, 이번 달 AI 사용액·개념차용 대기, DB 용량(8GB 대비, 85% 넘으면 빨강)", "run_log, job_checkpoints, pg_database_size"],
    ["데이터 규모·표별 용량", "출처·상태별 문서 수, 조문·관계 어림값, 표별 용량", "laws, pg_class"],
    ["관계 현황", "유형별 건수, 미수록, 법령 단위 관계, 캐시 수·관계", "매일 갱신 끝의 overview()(run_log stats '현황 …')"],
    ["걸린 시간 추이", "날짜별 수집·DB 갱신 시간 막대", "run_log collect_raw·daily_update '걸린 초'"],
    ["최근 매일 갱신 30회, 세부 통계", "실행마다 새 판·관계·캐시·미수록·시행예정 ±·AI, 마지막 실행의 통계 전부(묶음별)", "run_log daily_update"],
    ["수집 상세, 감시·실패 이력", "대상별 목록·저장·실패·분·재시도, 응답 시간, 오류 문구", "run_log collect_raw·watch·실패"],
    ["시행예정·AI·최근 문서·큰 캐시", "월별 시행예정 판, 월별 AI 사용액, 최근 들어온 문서 20, 관계 많은 캐시 10", "laws, job_checkpoints, graph_cache"],
  ], [2.7, 6.0, 3.7], { maxSz: 11 });
  add(s);
}

// ═══ 8. 운영 ═══
chapter(8, "운영", "정기 작업을 지켜보고, 수동으로 돌리고, 배포·시험하고, 비용과 한도를 관리한다.",
  ["정기 작업 확인 순서", "수동 실행과 배포", "시험", "비용과 한도", "작업 원칙"]);
{
  const s = new Slide();
  const y = head(s, "매일 확인 순서(5분)");
  const steps = [["1", "/admin 요약 카드", "마지막 갱신이 오늘 새벽인지, 결과 '완료'인지, DB 용량·AI 사용액"], ["2", "GitHub 이슈", "'매일 갱신 실패 날짜' / '아침 감시 경고 날짜'가 열렸는지(메일·앱 알림)"],
    ["3", "실패면 Actions 로그", "techbird73-bit/law-relation → Actions → 매일 갱신 → 실패 단계 로그(9장 표로)"], ["4", "다시 돌리기", "Actions에서 Run workflow(같은 날이면 목록 스냅숏 재사용) 또는 다음 날 자동 재시도"]];
  const cw = (FULL - 0.3 * 3) / 4;
  steps.forEach(([n, h, d], i) => {
    const x = M + i * (cw + 0.3);
    s.shape(x, y, cw, 3.3, { fill: C.paper, line: C.line, geom: "roundRect", radius: 6000 });
    s.text(x + (cw - 0.7) / 2, y + 0.3, 0.7, 0.7, [[{ t: n, sz: 20, b: 1, color: C.white }]], { fill: C.navy, geom: "ellipse", align: "ctr", anchor: "ctr", inset: 0 });
    s.text(x + 0.2, y + 1.15, cw - 0.4, 0.5, [[{ t: h, sz: 15, b: 1, color: C.navy }]], { align: "ctr", inset: 0 });
    s.text(x + 0.25, y + 1.7, cw - 0.5, 1.5, [[{ t: d, sz: 12, color: C.ink }]], { inset: 0, sp: 1.3 });
    if (i < 3) s.arrow(x + cw + 0.03, y + 1.65, x + cw + 0.27, y + 1.65, { color: C.gold, w: 2 });
  });
  note(s, M, y + 3.6, FULL, "Actions 수동 실행 입력", "sources(기본 law,delegated,admrul,ordin,eflaw), update(run: 실행 / dry: 계산만 하고 되돌림 / skip: 수집만). 같은 워크플로는 concurrency group collect-raw로 한 번에 하나만 돈다.");
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "배포·코드 변경 절차", "push 등 외부로 나가는 작업과 운영 DB 구조 변경은 매번 확인을 받는다.");
  table(s, y, ["작업", "절차", "주의"], [
    ["웹 변경", "web/에서 npx tsc --noEmit, npx eslint, npm test → 개발 서버(.claude/launch.json 'web', 포트 3457)로 화면 확인 → 커밋 → push → Vercel 자동 배포", "/api 응답은 CDN 캐시 때문에 바로 안 바뀔 수 있다"],
    ["파이프라인 변경", "python -m unittest discover -s tests → 필요하면 --dry-run / full_recompute 비교 → 커밋 → push(다음 Actions부터 적용)", "매일 갱신 코드는 운영 DB를 바꾼다. dry로 먼저"],
    ["DB 구조 변경", "db/schema.sql에 추가 → 승인 → 운영 DB에 그 부분만 실행 → web_reader 권한·정책 필요하면 함께", "색인 생성은 큰 표에서 오래 걸릴 수 있다"],
    ["환경변수", "Vercel 프로젝트 → Settings → Environment Variables(Production 체크) → 재배포", "값은 사람이 직접 넣는다"],
    ["도메인", "kor-lawweave.app(Vercel 구입, 첫해 무료). www는 프로젝트 Domains에 추가하고 넘기기", "새 도메인 직후 PC의 DNS 캐시로 잠시 안 열릴 수 있다"],
    ["커밋 규칙", "한 문장으로 설명되는 단위로, 한국어 메시지 + Co-Authored-By 줄. 새 파일 첫 줄에 한국어 역할 주석. docs/checklist.md·docs/context-notes.md 갱신", ""],
  ], [2.0, 7.3, 3.1], { maxSz: 11 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "시험");
  table(s, y, ["시험", "명령", "내용"], [
    ["파이썬 단위", "python -m unittest discover -s tests", "156개: 수집 재시도·병렬 목록, 매일 갱신 계획, 관계 계산, 별칭, 기관 묶음, 감시 판단, 재계산 적용 규칙 등"],
    ["웹 단위", "cd web && npm test", "13개: 라벨(조문 번호·체계 이름·오해 소지 종류), 정렬, 강조, 카드 행"],
    ["타입·린트", "npx tsc --noEmit && npx eslint .", "경고 1건(글꼴 링크)은 원래 있던 것"],
    ["실데이터 끝까지", "python tests/e2e_search.py --seed N --graphs 3", "개발 서버 필요. 현행 19만 건으로 정답을 따로 세어 검색 145경우 + 관계도 수백 개 대조(시드 3개 모두 실패 0)"],
    ["매일 갱신 시험", "python pipeline/daily_update.py --dry-run", "끝까지 계산하고 DB 되돌림(AI·캐시 생략)"],
    ["재계산 시험", "full_recompute.py(비교만) / --apply --rollback", "운영 DB 무변경 / 적용 코드를 돌리고 되돌림"],
  ], [2.2, 4.6, 5.6], { mono: [1], maxSz: 11.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "비용과 한도", "돈이 드는 작업은 미리 알리고 승인받는다.");
  table(s, y, ["항목", "한도·요금", "현재", "넘으면"], [
    ["Claude API(개념차용 등)", "월 상한 20달러(AI_CAP)", "11월 약 0.2달러", "남은 조문을 다음 달로 미룸, 80%에 아침 감시 경고"],
    ["GitHub Actions(공개)", "표준 실행기 무료·시간 제한 없음(작업 하나 최대 6시간)", "매일 갱신 하루 수십 분 + 월간 재계산 40~60분 예상", "저장소에 60일 동안 커밋이 없으면 예약 실행이 꺼짐(Actions 탭에서 다시 켬)"],
    ["Supabase Pro", "DB 8GB 기본, 전송량 250GB", "DB 약 6.8GB(85%)", "GB당 약 0.125달러. 큰 표 정리 검토(llm_judgments 등)"],
    ["Vercel Pro", "월 20달러(크레딧 포함), 함수·전송 사용량", "여유", "사용량 요금, 지출 상한·알림 설정 가능"],
    ["법제처 Open API", "무료, 과도 요청 차단 위험", "동시 2개 이하 유지", "차단 시 수집 실패 → 이슈 알림"],
    ["도메인", "kor-lawweave.app 첫해 무료", "2027-11 갱신", "갱신 비용 발생"],
  ], [2.6, 3.4, 3.1, 3.3], { maxSz: 11.5 });
  add(s);
}
{
  const s = new Slide();
  const y = head(s, "작업 원칙(넘겨받는 사람에게)", "지금까지 지켜 온 규칙. 바꿀 때는 docs/context-notes.md에 사유를 남긴다.");
  cards(s, y, [
    { h: "운영 DB를 아낀다", color: C.red, d: "쓰기 전에 dry-run·비교·되돌림 시험. 구조 변경과 대량 적용은 승인. 지울 때는 대상과 건수를 먼저 확인." },
    { h: "비밀값은 두 곳에만", color: C.navy, d: ".env와 GitHub Secrets(웹은 Vercel 환경변수). 출력·로그·문서에 값이 나오지 않게(OC=*** 가림, 연결 주소 가림)." },
    { h: "법제처를 아낀다", color: C.deleg, d: "동시 요청 2개 이하, 재시도는 기다렸다가. 같은 날 목록은 스냅숏을 다시 쓴다." },
    { h: "용어를 섞지 않는다", color: C.ordin, d: "행정규칙(훈령·예규·고시)과 자치법규(조례·규칙)는 별개. 화면·문서·코드 모두." },
    { h: "기록한다", color: C.gold, d: "결정과 수치는 docs/context-notes.md, 할 일은 docs/checklist.md. 설계는 docs/. 실행 기록은 run_log." },
    { h: "개인정보는 넣지 않는다", color: C.sub, d: "법령 원문 외 개인정보 수집·저장 없음. 관리자 화면은 인증 뒤, 검색엔진 색인 막음." },
  ], { cols: 3 });
  add(s);
}

// ═══ 9. 트러블슈팅 ═══
chapter(9, "트러블슈팅", "증상에서 출발해 원인을 확인하고 조치한다. 실제로 겪은 사례를 중심으로 적었다.",
  ["매일 갱신·수집", "화면·검색·관계도", "관리자·배포·도메인", "데이터 품질", "진단 쿼리"]);
{
  const s = new Slide();
  let y = head(s, "매일 갱신·수집");
  table(s, y, ["증상", "원인", "확인", "조치"], [
    ["이슈 '매일 갱신 실패', 목록 N쪽 실패", "GitHub 서버의 일시적 DNS 오류(Temporary failure in name resolution)", "Actions 로그 '목록 N쪽 실패, 10초 뒤 다시'가 5번 모두 실패했는지", "대개 다음 실행에서 해결. 급하면 Run workflow(스냅숏 재사용)"],
    ["'현행본이 하루에 N건 줄어든다 … 멈춘다'", "목록이 덜 받아짐(check_sane, 2% 또는 50건)", "그날 list 스냅숏 건수 vs 어제", "다시 수집. 실제 대량 폐지면 MAX_NET_LOSS를 사유와 함께 조정"],
    ["'list/…가 없다. 수집을 먼저'", "수집 단계 실패 후 DB 갱신만 실행", "수집 단계 로그", "update=skip 없이 다시 실행"],
    ["실행이 3시간 넘게 걸림", "판이 많은 날·캐시 재생성·목록 쪽수", "/admin 걸린 시간 추이, 수집 상세(대상별 분)", "캐시 동시 수·목록 동시 수 조정. 6시간 넘으면 Actions가 끊는다"],
    ["위임법령 본문 실패 수십 건", "법제처 응답 일시 오류", "failed-logs 산출물(failed_*.jsonl)", "다음 실행이 다시 받는다. 계속되면 그 법령ID 확인"],
    ["아침 감시 '36시간째 끝나지 않음'", "매일 갱신이 이틀째 실패·미실행", "Actions 예약 실행이 돌았는지(저장소 비활성 60일 규칙 등)", "수동 실행, 원인 해결"],
  ], [2.6, 3.3, 3.2, 3.3], { maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "화면·검색·관계도");
  table(s, y, ["증상", "원인", "확인", "조치"], [
    ["관계도가 빈 화면·느림", "캐시 없는 큰 체계의 실시간 생성, 또는 DB 지연", "/api/graph 응답 헤더 X-Graph-Source, 걸린 시간", "build_graph_cache.py --law 이름 으로 캐시 만들기"],
    ["'본문 조문이 없는 문서입니다'", "법제처 원본에 조문이 없음(첨부파일만·부칙만, 약 1,200건)", "articles에 본문 조문이 없는지", "정상. 원문 링크로 안내"],
    ["DB를 고쳤는데 화면이 그대로", "graph_cache 또는 CDN 캐시", "&t=임의값 붙여 API 호출, graph_cache.built_at", "캐시 재생성, 하루 기다림"],
    ["검색에 기관이 엉뚱한 부처 아래", "orgParents.json이 낡음·원본 코드 오류", "build_org_parents.py 결과", "다시 만들고 커밋(기관마다 주 코드만 쓰도록 이미 보정)"],
    ["'Failed to fetch'(개발 서버)", "처음 컴파일 중 요청이 끊김", "개발 서버 로그는 200인지", "새로고침"],
    ["시행일 지난 시행예정이 보임", "캐시가 만들어진 뒤 날짜가 지남", "pending의 eff", "화면이 오늘 이전을 뺀다. 계속 보이면 mindmap.ts TODAY 확인"],
  ], [2.6, 3.4, 3.2, 3.2], { maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "관리자·배포·도메인");
  table(s, y, ["증상", "원인", "확인", "조치"], [
    ["/admin 비밀번호를 계속 물음", "값에 앞뒤 공백·따옴표, 바꾼 뒤 재배포 안 함, Production 미체크", "Vercel 환경변수 화면", "고친 뒤 재배포. 코드는 UTF-8·공백 처리함"],
    ["/admin 503", "ADMIN_PASSWORD 없음", "환경변수", "넣고 재배포"],
    ["/api/health db 실패", "WEB_DB_URL 형식·비밀번호, Supabase 장애", "health 응답 문구(주소는 가림)", "Vercel 환경변수 확인, Supabase 상태"],
    ["새 도메인이 이 PC에서만 안 열림", "등록 직후 '없는 도메인' 응답을 PC가 기억", "nslookup kor-lawweave.app 1.1.1.1", "시간이 지나면 풀림(시스템 설정은 건드리지 않는다)"],
    ["www.kor-lawweave.app 인증서 오류", "www가 프로젝트 Domains에 없음", "curl -v 인증서 이름", "Domains에 www 추가 + 넘기기"],
    ["Actions가 그 달 멈춤", "무료 2,000분 소진", "GitHub Billing 사용량", "매일 갱신 시간 줄이기, 다음 달까지 수동, 또는 요금 결정"],
  ], [2.7, 3.3, 3.0, 3.4], { maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "데이터 품질");
  table(s, y, ["증상", "원인", "확인", "조치"], [
    ["'미수록'이 많음", "개칭된 법령의 옛 이름(조례가 안 고쳐짐), 폐지 법령, 행정규칙·조례 이름", "dst_text에서 「」 이름 상위 집계", "개칭 별칭(자동). 남는 것은 build_aliases 규칙·MANUAL_ALIASES 보강"],
    ["옛 이름이 엉뚱한 법령으로 이어짐", "부칙의 인용 교체가 개칭이 아닌 이관", "build_aliases.py 결과의 '근거'", "부칙을 낸 법=새 이름, 같은 단계, 5배 쏠림 규칙. 문제 쌍은 예외로"],
    ["재계산 '사라짐'이 크게 나옴", "규칙 변경 부작용 또는 개칭(옛 이름)", "full_recompute 상태 파일 samples", "적용 전 원인 확인. 현행을 가리키는 기존 관계는 자동으로 남김"],
    ["재계산 조각 '보류'", "차이 5% 초과", "그 조각 samples", "원인 확인 후 그 조각만 --only로 다시"],
    ["관계 수가 갑자기 줄어듦", "옛 판 삭제(cascade) 후 다시 계산 실패", "run_log 통계 '관계 지움'·'넣음'", "그날 매일 갱신 로그, 필요하면 재계산"],
    ["자치법규로 보이는 법령", "지자체 이름 + 규칙(선관위규칙 등)", "laws.kind", "관계도에 종류 표시(5건). 더 생기면 labels.ts 규칙 확인"],
  ], [2.6, 3.4, 3.0, 3.4], { maxSz: 10.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "자주 쓰는 진단 쿼리", "운영 DB에서 읽기만 하는 쿼리. 큰 표 전체를 훑는 것은 시간이 걸리니 set statement_timeout = 0 후 실행한다.");
  code(s, M, y, FULL, [
    "# 최근 실행 기록",
    "select job, status, finished_at at time zone 'Asia/Seoul', stats->>'걸린 초', error from run_log order by id desc limit 10;",
    "# 마지막 매일 갱신 통계 일부",
    "select cursor->>'list_date', cursor->>'law 새 판', cursor->>'영향받은 체계' from job_checkpoints where job = 'daily_update';",
    "# 문서 하나의 판·상태",
    "select id, source, source_id, mst, status, effective_at from laws where name = '주민등록법' order by id;",
    "# 못 이은 인용 상위 이름(오래 걸림)",
    "select substring(dst_text from '「([^」]+)」') nm, count(*) from relations where dst_note = '미수록' group by 1 order by 2 desc limit 20;",
    "# 관계도 캐시 상태",
    "select name, n_edges, built_at from graph_cache order by built_at limit 10;",
    "# 시행일 지난 시행예정 판",
    "select name, effective_at from laws where status = '시행예정' and effective_at < (now() at time zone 'Asia/Seoul')::date;",
    "# DB·표 용량",
    "select pg_size_pretty(pg_database_size(current_database()));",
  ], { sz: 10.5 });
  add(s);
}

// ═══ 부록 ═══
chapter("부록", "용어 사전·결정 이력", "자주 나오는 용어를 한 장에 모으고, 지금 구조를 만든 주요 결정을 날짜순으로 적는다.");
{
  const s = new Slide();
  let y = head(s, "용어 사전");
  const half = (FULL - 0.3) / 2;
  table(s, y, ["용어", "뜻"], [
    ["체계", "법률·시행령·시행규칙 묶음(baseName)"], ["판·MST", "개정판, 판 일련번호"], ["문서ID", "판이 바뀌어도 그대로인 번호(source_id)"],
    ["조문 열쇠", "000200·tbl:별표:000100·add:날짜:번호"], ["현행·시행예정·연혁", "laws.status"], ["repoint", "관계를 새 판 같은 조문으로 옮기기"],
    ["미수록", "수집한 현행에 없는 이름이라 못 이음"], ["대상 미상", "어느 법령인지 알 수 없음"], ["법령 단위", "조문 없이 법령 전체로 이음"],
    ["개칭 별칭", "옛 이름 → 현행 법령 표(RENAMED)"],
  ], [1.9, 4.1], { x: M, w: half, maxSz: 11.5 });
  table(s, y, ["용어", "뜻"], [
    ["문서 전체", "조문 없이 문서를 가리키는 관계용 가상 조문"], ["자치법규 묶음", "법령 조문에 이어진 조례를 한 줄로 접은 것"], ["필요도", "동반개정 필요 정도 상·중·하"],
    ["graph_cache", "큰 체계의 관계도 미리 만든 것"], ["run_log", "실행 1회 기록(운영 현황)"], ["job_checkpoints", "작업별 마지막 상태"],
    ["스냅숏", "그날 목록 전체(list/{source}/{날짜})"], ["check_sane", "현행본 대량 감소 시 멈춤"], ["조각", "월간 재계산의 나눔 단위(59개)"],
    ["web_reader", "웹의 읽기 전용 DB 계정"],
  ], [1.9, 4.1], { x: M + half + 0.3, w: half, maxSz: 11.5 });
  add(s);
}
{
  const s = new Slide();
  let y = head(s, "주요 결정 이력", "자세한 사유와 수치는 docs/context-notes.md에 있다.");
  table(s, y, ["날짜", "결정"], [
    ["11-14~16", "전체 범위(축소 취소), 시각화 웹이 주·엑셀은 부가. 관계 유형 정의(relation-types.md). 법령 단위 미수록은 저장하지 않음(이후 별칭으로 일부 회복)"],
    ["11-17", "개념차용 유형 추가, 웹 읽기 전용 계정 web_reader, 관계도 캐시(2,000개 이상)"],
    ["11-19", "AI 월 상한 20달러, 매일 갱신 GitHub Actions 도입"],
    ["11-20", "행정규칙·자치법규 문서 관계도와 '문서 전체', 시행예정 낡은 판 거르기, 목록 재시도·실패 이슈, 아침 감시, 운영 현황(/admin, run_log), 캐시 3개 동시, Vercel Pro"],
    ["11-21", "새 도메인 kor-lawweave.app, 소관기관 단계 선택·기관만으로 검색·처리 중 표시(법전 넘기기), 본문 없는 문서 안내, 오해 소지 법령 종류 표시"],
    ["11-21", "개칭 별칭(부칙은 법령 단위, 관계 이력은 조문), 월간 전체 재계산(조각 이어 달리기, 안전 적용 규칙), 저장소 공개 전환은 보류"],
    ["다음", "월간 재계산 워크플로, 미수록 부분 색인(승인), 검토 큐(8-4, 이용 대상 결정), DB 용량 정리, 매뉴얼 갱신"],
  ], [1.4, 11.0], { maxSz: 12 });
  add(s);
}

const size = await save(slides, OUT, "KorLawWeave 로위브 관리자 매뉴얼");
console.log(OUT, (size / 1024).toFixed(0) + "KB", "슬라이드", slides.length);
