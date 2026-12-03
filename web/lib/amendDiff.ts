// 개정안 영향 분석: 기준 조문의 현행 본문과 개정안 본문을 비교해 나가는 인용·특례·위임·개념차용의 생김·사라짐과, 이 조문을 가리키는 관계 중 점검이 필요한 것을 찾는다(AI 없이 규칙과 기존 관계만 씀)
// 입력은 문서 단위(조문 목록)라 나중에 법령 전체 개정안으로 넓힐 수 있다
import { buildRows, inferStructure, type Catalog, type Row, type StructArticle } from "./citeResolve.ts";
import { buildMatcher, maximal, type Matcher } from "./termMatch.ts";

export type Other = { source: string; law: string; key: string | null; jo: number | null; br: number | null; title: string | null };
// DB에 이미 있는 관계 한 줄. 나감이면 other는 대상, 들어옴이면 other는 출발 조문
export type DbRel = { id: number; type: string; src_part: string | null; dst_part: string | null; dst_text: string | null; evidence: string | null; other: Other };
export type ConceptTerm = { t: string; rate: number; dst: { law: string; base: string; key: string; jo: number; br: number; title: string } };

export type Change = {
  kind: "생김" | "사라짐" | "점검" | "후보";
  type: "인용" | "특례" | "위임" | "개념차용";
  dir: "나감" | "들어옴";
  target: string;            // 상대 표시(법령 이름 제N조 등)
  dst?: [string, string] | null; dst_key?: string | null;
  dst_law?: string;          // 개념차용 후보: 정하는 법령 이름(문서 목록 열쇠가 없어 이름으로 찾음)
  reason: string;
  rel_id?: number;           // 기존 관계 행 번호(사라짐·점검)
  rk?: string;               // 규칙 인용의 비교 열쇠(같은 관계 묶기·검증용)
};

export type AmendInput = {
  cat: Catalog; source: string; law: { name: string; mst: string; authority: string };
  articles: StructArticle[];  // 현행 문서 전체(조문 목록)
  key: string;                // 기준 조문 열쇠
  text: string;               // 개정안 본문
  outDeleg: DbRel[]; inCites: DbRel[]; outConcept: DbRel[]; inConcept: DbRel[];
  terms?: { matcher: Matcher; byKey: Map<string, ConceptTerm> } | null;
};

const WSG = /\s+/gu;
const squash = (s: string) => s.replace(WSG, "");
const baseLaw = (n: string) => squash(n).replace(/시행(령|규칙)$/u, "");
const joLabel = (jo: number | null, br: number | null) => (jo === null ? "" : ` 제${jo}조${br ? "의" + br : ""}`);
const otherLabel = (o: Other) => `${o.law}${joLabel(o.jo, o.br)}${o.title ? `(${o.title})` : ""}`;
// 위임 문구(하위 법령에 맡기는 말)
const DELEG = /(대통령령|총리령|[가-힣]*부령|[가-힣]*규칙|조례|고시|훈령|예규)(?:으로|로)\s*정(?:하|한)/gu;

// 관계 비교 열쇠: 근거 문장·출발 위치(항·호)는 빼고, 어디를 어떻게 가리키는지로만 같다고 본다
export const relKey = (r: Row) => JSON.stringify([r.type, r.dst, r.dst_key, r.granularity, r.dst_part, r.mutatis, squash(r.dst_text), r.dst_note]);
// 상대 표시: 대상 문서 이름과 조(못 찾은 것은 원문 표기와 비고)
export const rowTarget = (cat: Catalog, r: Row) => {
  if (!r.dst) return r.dst_text + (r.dst_note ? ` (${r.dst_note})` : "");
  const name = cat.docs.get(`${r.dst[0]}|${r.dst[1]}`)?.name ?? r.dst_text;
  const k = r.dst_key;
  return k && /^[0-9]{6}$/.test(k) ? `${name}${joLabel(Number(k.slice(0, 4)), Number(k.slice(4)))}` : `${name}${r.dst_key === null && r.granularity === "조문" ? ` (${r.dst_text}, 조문 확인 필요)` : ""}`;
};

function countMap<T>(xs: T[], key: (x: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); }
  return m;
}

// "제2항제3호" → [2, "3"] (항이 없으면 null)
const CIRC = (c: string) => { const cp = c.codePointAt(0)!; return cp >= 0x2460 && cp <= 0x2473 ? cp - 0x2460 + 1 : cp >= 0x3251 && cp <= 0x325f ? cp - 0x3251 + 21 : null; };
export function partExists(part: string, st: ReturnType<typeof inferStructure>): boolean {
  const m = /^(?:제([0-9]+)항)?(?:제([0-9]+(?:의[0-9]+)?)호)?/u.exec(part);
  if (!m || (!m[1] && !m[2])) return true;
  const hang = m[1] ? Number(m[1]) : null, ho = m[2] ?? null;
  const hangs = st.filter((h) => (hang === null ? true : h.항 && (CIRC(h.항) ?? Number(h.항.replace(/[<>]/g, ""))) === hang));
  if (hang !== null && !hangs.length) return hang === 1 && !st.some((h) => h.항); // 항 표시가 없는 조문의 '제1항'
  if (ho === null) return true;
  return hangs.some((h) => (h.호 ?? []).some((o) => o.호.replace(/\.+$/, "") === ho));
}

export function amendDiff(inp: AmendInput): { changes: Change[]; stats: Record<string, number> } {
  const { cat, source, law, articles, key, text } = inp;
  const cur = articles.find((a) => a.article_key === key);
  if (!cur) throw new Error(`조문 열쇠 ${key}가 문서에 없습니다`);
  const oldArt = { ...cur, 구조: inferStructure(cur.본문) };
  const newArt = { ...cur, 본문: text, 구조: inferStructure(text) };
  const oldDoc = articles.map((a) => (a.article_key === key ? oldArt : a));
  const newDoc = articles.map((a) => (a.article_key === key ? newArt : a));
  const changes: Change[] = [];

  // 1. 나가는 인용·특례(규칙)
  const before = countMap(buildRows(cat, source, law, oldDoc, key), relKey);
  const after = countMap(buildRows(cat, source, law, newDoc, key), relKey);
  for (const [k, rs] of after) {
    const n = rs.length - (before.get(k)?.length ?? 0);
    for (let i = 0; i < n; i++) changes.push({ kind: "생김", type: rs[0].type as "인용" | "특례", dir: "나감", target: rowTarget(cat, rs[0]), dst: rs[0].dst, dst_key: rs[0].dst_key, rk: k, reason: `개정안에 새로 나옴 — "${rs[0].dst_text}"${rs[0].type === "특례" ? "(특례)" : rs[0].mutatis ? "(준용)" : ""}` });
  }
  for (const [k, rs] of before) {
    const n = rs.length - (after.get(k)?.length ?? 0);
    for (let i = 0; i < n; i++) changes.push({ kind: "사라짐", type: rs[0].type as "인용" | "특례", dir: "나감", target: rowTarget(cat, rs[0]), dst: rs[0].dst, dst_key: rs[0].dst_key, rk: k, reason: `개정안에서 빠짐 — "${rs[0].dst_text}"` });
  }

  // 2. 나가는 위임: 근거 문구가 개정안에서 줄면 그 문구로 이어진 하위 법령 조문을 점검
  const phraseCount = (s: string, p: string) => squash(s).split(squash(p)).length - 1;
  const byPhrase = countMap(inp.outDeleg, (r) => squash(r.evidence ?? ""));
  for (const [p, rs] of byPhrase) {
    if (!p) continue;
    const o = phraseCount(cur.본문, p), n = phraseCount(text, p);
    if (n >= o) continue;
    // 문구는 없어졌어도 같은 종류의 하위 법령(대통령령·○○부령·대법원규칙 등)에 맡기는 말이 남아 있으면 문구만 바뀐 것일 수 있다
    const kindWord = /(대통령령|총리령|[가-힣]*부령|[가-힣]*규칙|조례|고시|훈령|예규)/u.exec(rs[0].evidence ?? "")?.[1];
    const reworded = n === 0 && !!kindWord && squash(text).includes(kindWord);
    for (const r of rs) changes.push({ kind: n === 0 && !reworded ? "사라짐" : "점검", type: "위임", dir: "나감", target: otherLabel(r.other), rel_id: r.id,
      reason: reworded ? `위임 문구 "${r.evidence}" 그대로는 없으나 ${kindWord}에 맡기는 말은 남음 — 문구만 바뀌었는지 확인`
        : n === 0 ? `위임 문구 "${r.evidence}" 없어짐 — 이 하위 법령 조문의 근거가 사라질 수 있음` : `위임 문구 "${r.evidence}" ${o}곳 → ${n}곳 — 근거 확인 필요` });
  }
  const delegOld = (cur.본문.match(DELEG) ?? []).map(squash), delegNew = text.match(DELEG) ?? [];
  const left = [...delegOld];
  for (const d of delegNew) {
    const i = left.indexOf(squash(d));
    if (i >= 0) left.splice(i, 1);
    else changes.push({ kind: "생김", type: "위임", dir: "나감", target: "하위 법령(정할 곳 확인 필요)", reason: `새 위임 문구 "${d}" — 하위 법령에 정할 사항이 생김` });
  }

  // 3. 들어오는 인용·특례: 가리키는 항·호가 개정안에 없으면 점검. 조문을 통째로 지우면 모두 점검
  const deleted = /^제\s*[0-9]+\s*조(?:의\s*[0-9]+)?\s*삭제/u.test(squash(text)) || !squash(text);
  for (const r of inp.inCites) {
    const part = r.dst_part ? squash(r.dst_part) : "";
    if (deleted) changes.push({ kind: "점검", type: r.type as "인용" | "특례", dir: "들어옴", target: otherLabel(r.other), rel_id: r.id, reason: `개정안에서 조문이 삭제됨 — 가리키는 표기 "${r.dst_text}"` });
    else if (part && partExists(part, inferStructure(cur.본문)) && !partExists(part, newArt.구조!))
      changes.push({ kind: "점검", type: r.type as "인용" | "특례", dir: "들어옴", target: otherLabel(r.other), rel_id: r.id, reason: `가리키는 ${r.dst_part} 없음(번호가 바뀌었거나 삭제됨) — 표기 "${r.dst_text}"` });
  }

  // 4. 개념차용
  const oldS = squash(cur.본문), newS = squash(text);
  for (const r of inp.outConcept) {
    const t = squash(r.dst_text ?? "");
    if (t && oldS.includes(t) && !newS.includes(t))
      changes.push({ kind: "사라짐", type: "개념차용", dir: "나감", target: otherLabel(r.other), rel_id: r.id, reason: `빌려 쓰던 용어 빠짐 — "${r.dst_text}"` });
  }
  if (inp.terms) {
    const have = new Set(inp.outConcept.map((r) => squash(r.dst_text ?? "")));
    const self = baseLaw(law.name);
    const cited = new Set(buildRows(cat, source, law, newDoc, key).map((r) => (r.dst ? baseLaw(cat.docs.get(`${r.dst[0]}|${r.dst[1]}`)?.name ?? "") : "")));
    const oldTerms = new Set(maximal(inp.terms.matcher.find(cur.본문)).map((h) => squash(h.term)));
    const seen = new Set<string>();
    for (const h of maximal(inp.terms.matcher.find(text))) {
      const k = squash(h.term);
      if (oldTerms.has(k) || have.has(k) || seen.has(k)) continue;
      seen.add(k);
      const e = inp.terms.byKey.get(k);
      if (!e || e.dst.base === self || newS.includes("「" + e.dst.base) || cited.has(e.dst.base)) continue;
      changes.push({ kind: "후보", type: "개념차용", dir: "나감", target: `${e.dst.law}${joLabel(e.dst.jo, e.dst.br)}${e.dst.title ? `(${e.dst.title})` : ""}`,
        dst_law: e.dst.law, dst_key: e.dst.key,
        reason: `새로 나온 용어 "${e.t}" — 다른 조문에서 ${Math.round(e.rate * 100)}%가 이 법률의 개념으로 씀(사전 맞추기라 확인 필요)` });
    }
  }
  const sentences = (s: string, t: string) => new Set(s.split(/(?<=다\.)|\n/u).map(squash).filter((x) => x.includes(t)));
  const inByTerm = countMap(inp.inConcept, (r) => squash(r.dst_text ?? ""));
  for (const [t, rs] of inByTerm) {
    if (!t || !oldS.includes(t)) continue;
    const gone = !newS.includes(t);
    const a = sentences(cur.본문, t), b = sentences(text, t);
    const changed = !gone && ([...a].some((x) => !b.has(x)) || [...b].some((x) => !a.has(x)));
    if (!gone && !changed) continue;
    for (const r of rs) changes.push({ kind: "점검", type: "개념차용", dir: "들어옴", target: otherLabel(r.other), rel_id: r.id,
      reason: gone ? `이 조문이 정하던 용어 빠짐 — "${r.dst_text}"(빌려 쓰는 조문 점검)` : `"${r.dst_text}" 포함 문장 바뀜 — 빌려 쓰는 조문의 뜻이 달라질 수 있음` });
  }

  const stats: Record<string, number> = {};
  for (const c of changes) stats[`${c.dir} ${c.type} ${c.kind}`] = (stats[`${c.dir} ${c.type} ${c.kind}`] ?? 0) + 1;
  return { changes, stats };
}

// 개념차용 후보 사전(용어 → 대표 정하는 조문·차용률)으로 맞추기를 만든다
export function makeTerms(list: ConceptTerm[]) {
  return { matcher: buildMatcher(list.map((x) => x.t)), byKey: new Map(list.map((x) => [squash(x.t), x])) };
}
