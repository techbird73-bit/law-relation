// 뽑은 인용을 대상 법령·조문에 잇는 단계(pipeline/build_relations.py의 build·resolve_variant·pick 등을 그대로 옮김). 문서 목록·조문 열쇠·개칭 별칭표는 운영 DB에서 받는다
import { buildAliases, extract, norm, UNKNOWN, type Article } from "./citeExtract.ts";

const SC = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const TREATY = new RegExp("(협약|조약|협정|의정서|규약)(?=\\n?$)", "u"); // 조약은 수집 범위 밖이라 '조약'으로 표시만 한다
const SPLIT_WS = new RegExp(`[${SC}]+`, "u");
const SOURCE_RANK: Record<string, number> = { law: 0, ordin: 1, admrul: 2 };
const MANUAL_ALIASES: Record<string, string> = { 헌법: "대한민국헌법" }; // 원문에서 흔히 줄여 쓰는 정식 이름
export const RENAMED_WHOLE = "개칭 별칭(법령 단위)";
const CIRCLED = new Map<string, number>([
  ...Array.from({ length: 20 }, (_, i) => [String.fromCodePoint(0x2460 + i), i + 1] as [string, number]),
  ...Array.from({ length: 15 }, (_, i) => [String.fromCodePoint(0x3251 + i), 21 + i] as [string, number]),
]);

export type CatDoc = { source: string; name: string; short: string; mst: string; authority: string };
export type Catalog = {
  index: Map<string, CatDoc[]>; loose: Map<string, CatDoc[]>;
  keys: Map<string, { list: string[]; set: Set<string> }>; renamed: Map<string, [string, boolean]>;
  docs: Map<string, CatDoc>; // "source|MST" → 문서
  missing?: Set<string>;     // 조문 열쇠를 아직 안 받은 문서(웹: 한 번 돌려 모은 뒤 DB에서 받아 다시 돈다)
};
const NO_KEYS = { list: [] as string[], set: new Set<string>() };
export type Row = {
  src: [string, string, string]; type: string; scope: "내부" | "외부"; granularity: "조문" | "법령"; mutatis: boolean;
  src_part: string; dst_part: string; dst_text: string; dst_note: string | null; evidence: string;
  dst: [string, string] | null; dst_key: string | null;
};
export type StructArticle = Article & { 구조?: { 항?: string; 줄?: number | null; 호?: { 호: string; 줄?: number | null }[] }[] | null };

const loose = (name: string) => norm(name).replaceAll("의", "");
const push = <T,>(m: Map<string, T[]>, k: string, v: T) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };

// 문서 목록(현행만)에서 이름 색인·표기 차이 색인을 만든다(build_index, build_loose_index)
export function makeCatalog(docs: CatDoc[], keys: [string, string, string[]][], renamed: [string, string, boolean][]): Catalog {
  const index = new Map<string, CatDoc[]>(), groups = new Map<string, CatDoc[]>();
  for (const d of docs) {
    push(index, norm(d.name), d);
    if (d.short) push(index, norm(d.short), d);
    push(groups, loose(d.name), d);
  }
  const looseIdx = new Map<string, CatDoc[]>();
  for (const [k, v] of groups) if (new Set(v.map((d) => norm(d.name))).size === 1) looseIdx.set(k, v);
  return {
    index, loose: looseIdx,
    keys: new Map(keys.map(([s, m, l]) => [`${s}|${m}`, { list: l, set: new Set(l) }])),
    renamed: new Map(renamed.map(([k, n, ok]) => [k, [n, ok]])),
    docs: new Map(docs.map((d) => [`${d.source}|${d.mst}`, d])),
  };
}

// 이름 그대로는 못 찾을 때: 정식 이름 별칭 → 개칭 전 옛 이름 → 표기 차이 → 같은 지자체의 줄인 이름
function resolveVariant(cat: Catalog, name: string, source: string, lawName: string): [CatDoc[], string | null] {
  if (Object.hasOwn(MANUAL_ALIASES, name)) return [cat.index.get(norm(MANUAL_ALIASES[name])) ?? [], "별칭"];
  const rn = cat.renamed.get(norm(name));
  if (rn) return [cat.index.get(norm(rn[0])) ?? [], rn[1] ? "개칭 별칭" : RENAMED_WHOLE];
  const lc = cat.loose.get(loose(name));
  if (lc) return [lc, "표기 차이"];
  if (source === "ordin") {
    const prefix = lawName.split(SPLIT_WS).filter(Boolean)[0];
    if (!name.startsWith(prefix)) {
      const full = `${prefix} ${name}`;
      const cands = cat.index.get(norm(full)) ?? cat.loose.get(loose(full)) ?? [];
      if (cands.length) return [cands, "같은 지자체 줄인 이름"];
    }
  }
  return [[], null];
}

// 같은 이름이 여럿이면 법령 → 같은 지자체(소관) → 그 밖의 순서로 고른다(앞에 있는 것이 이긴다)
function pick(cands: CatDoc[], authority: string): CatDoc | null {
  let best: CatDoc | null = null, br = [9, 9];
  for (const c of cands) {
    const r = [SOURCE_RANK[c.source], c.authority === authority ? 0 : 1];
    if (best === null || r[0] < br[0] || (r[0] === br[0] && r[1] < br[1])) { best = c; br = r; }
  }
  return best;
}

const cpSlice = (s: string, a: number, b: number) =>
  /[\uD800-\uDFFF]/.test(s) ? Array.from(s).slice(a, b).join("") : s.slice(a, b);
const cpLen = (s: string) => (/[\uD800-\uDFFF]/.test(s) ? Array.from(s).length : s.length);

// 글자로만 받은 조문(개정안)의 항·호 구조를 줄 머리로 알아낸다. 원본 XML로 만든 '구조'와 같은 꼴(줄 번호는 본문 줄 기준)
// 항 머리: 원문자(①~⑳, ㉑~㉟) 또는 16항 이후 일부 법령이 쓰는 "<16>". 첫 줄은 "제3조(적용범위) ① …"처럼 조문 머리 뒤에 올 때만
const HANG_HEAD = /^([①-⑳㉑-㉟]|<[0-9]+>)/u;
const FIRST_LINE_HANG = /^제\s*[0-9]+\s*조(?:\s*의\s*[0-9]+)?\s*(?:\([^)]*\))?\s*([①-⑳㉑-㉟]|<[0-9]+>)/u;
const HO_HEAD = /^([0-9]+(?:의[0-9]+)?\.)/u;
export function inferStructure(text: string): NonNullable<StructArticle["구조"]> {
  const out: NonNullable<StructArticle["구조"]> = [];
  text.split("\n").forEach((line, i) => {
    const l = line.trimStart();
    const h = i > 0 ? HANG_HEAD.exec(l) : FIRST_LINE_HANG.exec(l);
    if (h) { out.push({ 항: h[1], 줄: i, 호: [] }); return; }
    const m = HO_HEAD.exec(l);
    if (i > 0 && m) {
      if (!out.length) out.push({ 항: undefined, 줄: null, 호: [] });
      out[out.length - 1].호!.push({ 호: m[1], 줄: i });
    }
  });
  return out;
}

// 인용이 나온 위치가 몇 항 몇 호인지(조문 구조의 줄 번호로)
export function srcPart(a: StructArticle, start: number): string {
  const line = cpSlice(a.본문, 0, start).split("\n").length - 1;
  let label = "";
  for (const h of a.구조 ?? []) {
    const hline = h.줄;
    if (hline !== undefined && hline !== null && hline > line) break;
    const hang = h.항;
    const hl = hang ? `제${CIRCLED.get(Array.from(hang)[0]) ?? hang}항` : "";
    let ho = "";
    for (const o of h.호 ?? []) if (o.줄 !== undefined && o.줄 !== null && o.줄 <= line) ho = `제${o.호.replace(/\.+$/, "")}호`;
    label = hl + ho;
  }
  return label;
}

const pad = (jo: number, br: number) => `${String(jo).padStart(4, "0")}${String(br).padStart(2, "0")}`;
// 범위 인용을 대상 법령에 실제로 있는 조문 열쇠로 펼친다(최대 60개)
function expand(keys: string[], start: [number, number], end: [number, number]): string[] {
  const lo = pad(...start), hi = pad(...end);
  return keys.filter((k) => k.length === 6 && /^[0-9]{6}$/.test(k) && lo <= k && k <= hi).slice(0, 60);
}

// 문서 하나의 인용·특례 관계 행(build_relations.build의 한 문서 몫)
// only를 주면 그 조문 열쇠의 행만 만든다(약칭표는 문서 전체로 만든다)
export function buildRows(cat: Catalog, source: string, law: { name: string; mst: string; authority: string }, articles: StructArticle[],
  only?: string): Row[] {
  const known = (name: string) => cat.index.has(norm(name));
  const aliases = buildAliases(law.name, articles, known, source);
  const self: [string, string] = [source, law.mst];
  const out: Row[] = [];
  for (const a of articles) {
    if (only !== undefined && a.article_key !== only) continue;
    for (const c of extract(a.본문, aliases, known)) {
      let note: string | null = null;
      let dst: [string, string] | null;
      let how: string | null = null;
      if (c.law === null) dst = self;
      else {
        const unknown = c.law.startsWith(UNKNOWN);
        let cands = cat.index.get(norm(c.law)) ?? [];
        if (!cands.length && !unknown) [cands, how] = resolveVariant(cat, c.law, source, law.name);
        const hit = pick(cands, law.authority);
        if (hit === null) {
          const guessed = unknown || c.inferred;
          note = guessed ? "대상 미상" : TREATY.test(c.law) ? "조약" : "미수록";
          if (c.level === "법령" && note !== "조약") continue;
          dst = null;
        } else {
          dst = [hit.source, hit.mst];
          if (c.inferred) note = "약칭 추정";
        }
      }
      const scope = dst !== null && dst[0] === self[0] && dst[1] === self[1] ? "내부" : "외부";
      let level = c.level;
      if (dst !== null && c.law !== null && how === RENAMED_WHOLE) { level = "법령"; note = "개칭 전 이름"; }
      const dstText = c.law === null || c.level === "법령" ? c.text
        : c.law.startsWith(UNKNOWN) ? `${c.law.slice(1)} ${c.text}` : `「${c.law}」 ${c.text}`;
      const base = {
        src: [source, law.mst, a.article_key ?? ""] as [string, string, string], type: c.type, scope, granularity: level,
        mutatis: c.mutatis, src_part: srcPart(a, c.start), dst_part: c.part, dst_text: dstText, dst_note: note,
        evidence: cpSlice(a.본문, Math.max(0, c.start - 40), c.start + cpLen(c.text) + 40),
      } as const;
      if (dst === null || level === "법령") { out.push({ ...base, dst, dst_key: null }); continue; }
      const kk = `${dst[0]}|${dst[1]}`;
      let ks = cat.keys.get(kk);
      if (!ks) { cat.missing?.add(kk); ks = NO_KEYS; }
      const targets = c.range_to ? expand(ks.list, [c.jo!, c.branch], c.range_to) : [pad(c.jo!, c.branch)];
      for (const k of targets) {
        const found = ks.set.has(k);
        if (scope === "내부" && k === a.article_key) continue; // 자기 조문 안의 항 인용
        out.push({ ...base, dst: [dst[0], dst[1]], dst_key: found ? k : null });
      }
    }
  }
  return out;
}
