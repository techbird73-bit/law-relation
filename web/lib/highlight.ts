// 조문 본문에서 다른 조문과 이어지는 부분(법령 인용·조문 번호·위임 문구·특례 문구·차용한 용어)을 찾아 강조 HTML로 바꾼다

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 조문 번호 꼬리: 제3조, 제3조의2, 제3조제1항제2호가목, 제3조부터 제5조까지
const JO = String.raw`제\d+조(?:의\d+)?(?:\s*제\d+항)?(?:\s*제\d+호)?(?:[가-하]목)?`;
const PATTERNS: RegExp[] = [
  // 「법령명」 뒤에 붙은 조문 번호까지 한 덩어리
  new RegExp(String.raw`「[^」]{1,80}」(?:\s*${JO}(?:\s*(?:및|또는|ㆍ|·|,|부터|까지)\s*${JO})*(?:\s*까지)?)?`, "g"),
  // 법령 이름 없이 쓴 조문 번호(같은 법, 법, 영, 규칙 포함)
  new RegExp(String.raw`(?:같은\s*법(?:\s*시행령|\s*시행규칙)?\s*|이\s*법\s*|법\s*|영\s*|규칙\s*)?${JO}`, "g"),
  // 위임 문구
  /(?:대통령령|총리령|[가-힣]{0,12}부령|부령|조례|규칙)(?:으로|로)\s*정(?:한다|하는|할|하여|하되)?/g,
  // 특례 문구
  /(?:제\d+항(?:\s*제\d+호)?\s*)?에도\s*불구하고/g,
];

/** 강조할 구간 [시작, 끝) 목록. 겹치거나 맞닿은 구간은 합친다 */
export function spans(text: string, terms: string[] = []): [number, number][] {
  const out: [number, number][] = [];
  const res = [...PATTERNS];
  const ts = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length >= 2))].sort((a, b) => b.length - a.length);
  if (ts.length) res.push(new RegExp(ts.map(reEsc).join("|"), "g"));
  // 본문 맨 앞의 자기 조문 머리("제31조(제목)")는 강조하지 않는다
  const head = /^\s*제\d+조(?:의\d+)?\([^)]*\)/.exec(text)?.[0].length ?? 0;
  for (const re of res) {
    for (const m of text.matchAll(re)) if (m[0].trim() && m.index! >= head) out.push([m.index!, m.index! + m[0].length]);
  }
  out.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const merged: [number, number][] = [];
  for (const s of out) {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push([s[0], s[1]]);
  }
  return merged;
}

/** 본문을 HTML로. 강조 구간은 <mark class="hl"> */
export function highlight(text: string, terms: string[] = []): string {
  let html = "", at = 0;
  for (const [s, e] of spans(text, terms)) {
    html += esc(text.slice(at, s)) + `<mark class="hl">${esc(text.slice(s, e))}</mark>`;
    at = e;
  }
  return html + esc(text.slice(at));
}
