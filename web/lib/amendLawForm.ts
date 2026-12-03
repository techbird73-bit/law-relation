// 법령 전체 개정안 표준 서식의 규칙: 조문 번호 읽기, 본문 머리 떼기·붙이기, 올린 행 검사, 현행↔개정안 조문 분류(유지·이동·변경·신설·삭제)
// 서버(서식 만들기)와 브라우저(올린 파일 검사)가 함께 쓰므로 DB·Node 전용 모듈을 쓰지 않는다

// 서식 한 장에 담는 현행 조문
export type CurArticle = { key: string; label: string; title: string; body: string; deleted: boolean };
// 서식 정보(서식을 만든 법령과 현행 판). 다른 법령 서식이나 옛 판 서식을 알아본다
export type FormMeta = { law: number; name: string; mst: string; made: string };
// 올린 파일에서 읽은 행. line은 사용자가 찾아갈 줄 번호(엑셀 행 번호, hwpx 표의 줄 번호)
export type FormRow = { line: number; cur: string; neu: string; title: string; body: string };
export type FormData = { meta: Partial<FormMeta>; rows: FormRow[]; addenda: string };

export const FORM_VERSION = "1";
export const HEAD = ["현행 조문번호", "개정 조문번호", "제목", "본문"] as const;
// 조문 하나 상한은 실제 조문이 들어가게 넉넉히 둔다(조세특례제한법 시행규칙 제61조가 2만 자를 넘는다, 2026-12-03 점검)
export const LIMITS = { rows: 3000, body: 200_000, total: 5_000_000 };
// 서식 안내 문구와 정보 칸 이름(읽을 때 이 이름으로 찾는다). 엑셀·HWPX 서식이 같이 쓴다
export const GUIDE = [
  "현행 조문번호 칸은 고치지 마세요. 조문 번호가 바뀌면 '개정 조문번호' 칸만 고칩니다.",
  "바뀐 조문은 제목·본문만 고칩니다. 본문 앞에 '제○조(제목)'은 쓰지 않습니다.",
  "새 조문은 줄을 넣고, 현행 조문번호를 비운 채 개정 조문번호·제목·본문을 씁니다.",
  "없앨 조문은 본문에 '삭제'라고 씁니다(줄을 지워도 삭제로 봅니다).",
  "부칙은 맨 아래 '부칙' 표(엑셀은 '부칙' 시트)에 씁니다.",
  "개정 이력 표시(<개정 2013.3.23> 등)는 지우지 않아도 비교할 때 무시합니다.",
];
export const INFO = { name: "법령명", law: "법령 번호(고치지 마세요)", mst: "현행 판(고치지 마세요)", made: "서식 만든 날", ver: "서식 판" } as const;

// "제5조의2" ↔ "000502"(DB 조문 열쇠). 띄어쓰기와 뒤에 붙인 제목 괄호는 무시한다.
// 조문 번호 없이 한 문단뿐인 규정(관할구역 변경 규정 등)은 열쇠가 "000000"이라 '본문'으로 쓴다
const LABEL = /^제(\d{1,4})조(?:의(\d{1,2}))?$/;
export const NO_NUMBER = "본문";
export function keyOf(label: string): string | null {
  const t = label.replace(/\s+/g, "").replace(/[(\[].*$/, "");
  if (t === NO_NUMBER) return "000000";
  const m = t.match(LABEL);
  if (!m || Number(m[1]) === 0) return null;
  return String(Number(m[1])).padStart(4, "0") + String(Number(m[2] ?? 0)).padStart(2, "0");
}
export function labelOf(key: string): string {
  const jo = Number(key.slice(0, 4)), br = Number(key.slice(4));
  return jo ? `제${jo}조` + (br ? `의${br}` : "") : NO_NUMBER;
}

// 본문 머리("제5조의2(기관별 계획의 수립)")를 뗀다. 서식은 번호·제목·본문을 따로 쓰므로 번호가 바뀌어도 본문을 고칠 필요가 없다.
// 제목은 DB 제목 칸이 아니라 본문 머리 괄호에서 읽는다(2026-12-03 실제 법령 809개 점검: DB 제목은 'ㆍ'를 '·'로, 한자를 한글로 바꿔 둔 것이 있고,
// 괄호 제목이 없는 옛 조문에 본문 앞부분이 제목으로 잘못 들어간 것도 있다). 대괄호 제목(민법 제50조 [분사무소 설치의 등기])도 읽고, 괄호 안 괄호는 짝을 맞춰 센다.
// DB 제목이 없는 조문은 머리 뒤 괄호를 제목으로 보지 않는다(괄호로 시작하는 본문일 수 있다)
const HEAD_RE = /^\s*제\s*\d+\s*조(?:\s*의\s*\d+)?\s*/;
export function splitHead(content: string, dbTitle: string | null): { title: string; body: string } {
  const rest = content.replace(HEAD_RE, "");
  const open = rest[0], close = open === "(" ? ")" : open === "[" ? "]" : "";
  if (dbTitle && close) {
    let depth = 0;
    for (let i = 0; i < rest.length && rest[i] !== "\n"; i++) {
      if (rest[i] === open) depth++;
      else if (rest[i] === close && --depth === 0) return { title: rest.slice(1, i).trim(), body: rest.slice(i + 1).replace(/^[ \t]*\n?/, "").trim() };
    }
  }
  return { title: "", body: rest.trim() };
}
// 서식의 번호·제목·본문을 법령 본문 모양으로 붙인다(관계 분석이 읽는 모양). 번호 없는 규정은 본문만
export function joinHead(label: string, title: string, body: string): string {
  if (label === NO_NUMBER) return body;
  const head = label + (title ? `(${title})` : "");
  return !body ? head : /^[①-⑳]/.test(body) ? `${head}\n${body}` : `${head} ${body}`;
}

// 견줄 때는 개정 이력 표시(<개정 2013.3.23>, [본조신설 2010.2.4])와 공백 차이를 무시한다
const NOTE = /<[^<>]*\d{4}\s*\.\s*\d{1,2}\s*\.\s*\d{1,2}[^<>]*>|\[[^\[\]]*\d{4}\s*\.\s*\d{1,2}\s*\.\s*\d{1,2}[^\[\]]*\]/g;
export const norm = (s: string) => s.replace(NOTE, "").replace(/\s+/g, " ").trim();
// "삭제", "삭제 <2014.1.28>" 처럼 본문이 삭제 표시뿐인지
export const isDeletedBody = (body: string) => /^삭제$/.test(norm(body).replace(/[.。]$/, ""));

export type Kind = "유지" | "이동" | "변경" | "이동·변경" | "신설" | "삭제";
export const KINDS: Kind[] = ["변경", "이동·변경", "이동", "신설", "삭제", "유지"];
export type Item = {
  kind: Kind;
  cur?: CurArticle;                                    // 현행(신설은 없음)
  neu?: { key: string; label: string; title: string; body: string }; // 개정안(삭제는 없음)
  line?: number;                                       // 서식의 줄(행이 없어 삭제로 본 것은 없음)
};
export type Issue = { line?: number; msg: string };
export type Checked = { items: Item[]; counts: Record<Kind, number>; errors: Issue[]; warnings: Issue[]; addenda: string };

// 올린 행을 검사하고 현행과 견주어 분류한다. 오류가 하나라도 있으면 화면은 대비 대신 오류 목록을 보인다
export function checkForm(form: FormData, law: FormMeta, current: CurArticle[]): Checked {
  const errors: Issue[] = [], warnings: Issue[] = [];
  const counts = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
  const done = (items: Item[]): Checked => { items.forEach((i) => counts[i.kind]++); return { items, counts, errors, warnings, addenda: form.addenda.trim() }; };

  if (form.meta.law != null && form.meta.law !== law.law)
    errors.push({ msg: `다른 법령의 서식입니다(서식: ${form.meta.name ?? "알 수 없음"}). 「${law.name}」 서식을 내려받아 다시 작성해 주세요` });
  else if (form.meta.law == null)
    warnings.push({ msg: "서식 정보(법령 이름·번호)를 찾지 못했습니다. 이 화면에서 내려받은 서식인지 확인해 주세요" });
  else if (form.meta.mst && form.meta.mst !== law.mst)
    warnings.push({ msg: `서식을 내려받은 뒤 현행 법령이 바뀌었습니다. 비교는 지금 현행 기준입니다(서식 ${form.meta.made ?? ""})` });

  const rows = form.rows.filter((r) => r.cur.trim() || r.neu.trim() || r.title.trim() || r.body.trim());
  if (!rows.length) errors.push({ msg: "조문 표에 내용이 없습니다" });
  if (rows.length > LIMITS.rows) errors.push({ msg: `조문은 ${LIMITS.rows.toLocaleString()}개까지 넣을 수 있습니다(지금 ${rows.length.toLocaleString()}개)` });
  const total = rows.reduce((n, r) => n + r.body.length, 0) + form.addenda.length;
  if (total > LIMITS.total) errors.push({ msg: `전체 글자 수는 ${LIMITS.total.toLocaleString()}자까지입니다(지금 ${total.toLocaleString()}자)` });
  if (errors.length) return done([]);

  const byKey = new Map(current.map((a) => [a.key, a]));
  const usedCur = new Map<string, number>(), usedNeu = new Map<string, number>();
  const items: Item[] = [];
  let lastNeu = "";
  for (const r of rows) {
    const at = (msg: string) => errors.push({ line: r.line, msg });
    let cur: CurArticle | undefined;
    if (r.cur.trim()) {
      const k = keyOf(r.cur);
      cur = k ? byKey.get(k) : undefined;
      if (!cur) { at(`현행 조문번호 '${r.cur.trim()}'는 현행 법령에 없습니다. 이 칸은 고치지 말고, 새 조문은 비워 두세요`); continue; }
      if (usedCur.has(cur.key)) { at(`현행 ${cur.label}이(가) ${usedCur.get(cur.key)}번째 줄에도 있습니다`); continue; }
      usedCur.set(cur.key, r.line);
    }
    if (r.body.length > LIMITS.body) { at(`본문이 ${LIMITS.body.toLocaleString()}자를 넘습니다`); continue; }
    const del = isDeletedBody(r.body) || (!!cur && !r.neu.trim() && !r.body.trim());
    if (del) {
      if (!cur) { at("현행 조문번호가 없는 줄을 '삭제'로 쓸 수 없습니다. 줄을 지워 주세요"); continue; }
      if (!cur.deleted) items.push({ kind: "삭제", cur, line: r.line });
      continue; // 현행도 이미 '삭제'인 자리면 셀 것이 없다
    }
    if (!r.neu.trim()) { at("개정 조문번호가 비어 있습니다(예: 제5조, 제5조의2)"); continue; }
    const nk = keyOf(r.neu);
    if (!nk) { at(`개정 조문번호 '${r.neu.trim()}'를 읽을 수 없습니다(예: 제5조, 제5조의2)`); continue; }
    if (usedNeu.has(nk)) { at(`개정 ${labelOf(nk)}이(가) ${usedNeu.get(nk)}번째 줄에도 있습니다`); continue; }
    usedNeu.set(nk, r.line);
    // 현행 원문부터 번호만 있고 본문이 빈 조문이 있다(군사법원법 제307조의2 등). 그대로 두었으면 비어 있어도 받는다
    if (!r.body.trim() && !(cur && !cur.body.trim())) { at(`${labelOf(nk)} 본문이 비어 있습니다. 없앨 조문이면 본문에 '삭제'라고 써 주세요`); continue; }
    if (lastNeu && nk < lastNeu) warnings.push({ line: r.line, msg: `${labelOf(nk)}이(가) 앞줄 ${labelOf(lastNeu)}보다 번호가 작습니다. 순서를 확인해 주세요` });
    lastNeu = nk;
    const neu = { key: nk, label: labelOf(nk), title: r.title.trim(), body: r.body.trim() };
    if (!cur || cur.deleted) { items.push({ kind: "신설", cur: cur?.deleted ? undefined : cur, neu, line: r.line }); continue; }
    const same = norm(cur.title) === norm(neu.title) && norm(cur.body) === norm(neu.body);
    const moved = cur.key !== nk;
    items.push({ kind: moved ? (same ? "이동" : "이동·변경") : same ? "유지" : "변경", cur, neu, line: r.line });
  }
  // 서식에서 줄을 통째로 지운 현행 조문은 삭제로 본다(이미 '삭제'인 자리는 뺀다)
  const gone = current.filter((a) => !a.deleted && !usedCur.has(a.key));
  if (gone.length) {
    warnings.push({ msg: `서식에 줄이 없는 현행 조문 ${gone.length}개는 삭제로 봤습니다: ${gone.slice(0, 8).map((a) => a.label).join(", ")}${gone.length > 8 ? " 등" : ""}` });
    for (const a of gone) items.push({ kind: "삭제", cur: a });
  }
  return done(errors.length ? [] : items);
}
