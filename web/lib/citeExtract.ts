// 조문 본문에서 인용·특례·준용을 규칙으로 뽑는 추출기. pipeline/parse_citations.py를 그대로 옮긴 것으로, 두 구현은 전수 대조로 결과가 같음을 확인한다
//
// Python re와 JS 정규식의 차이를 맞춘 점(바꾸면 전수 대조가 깨진다):
// - Python \s(str.isspace)와 JS \s는 범위가 달라 공백 집합 SC를 직접 쓴다. \x1c-\x1f·\x85는 Python만, ﻿는 JS만 공백이다
// - Python \d는 유니코드 숫자 전체(Nd)라 \p{Nd}를 쓰고, 숫자 값도 Nd 전체에서 구한다(전각 숫자 등)
// - Python $는 끝에 붙은 줄바꿈 하나 앞에서도 맞아 END = (?=\n?$)로 쓴다
// - Python 글자 위치·길이는 코드 포인트 단위라, 확장 한자 같은 4바이트 글자가 있으면 위치를 바꿔 계산한다

const SC = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const S = `[${SC}]`;
const D = "\\p{Nd}";
const END = "(?=\\n?$)";
const re = (src: string, flags = "") => new RegExp(src, "u" + flags);

export const UNKNOWN = "?"; // 대상 미상 표시
const LAW_NAME = re("[「『]([^」』]{2,120})[」』]", "g");
const ART = re(`제${S}*(${D}+)${S}*조(?:${S}*의${S}*(${D}+))?` +
  `((?:${S}*제${S}*${D}+${S}*항)?(?:${S}*제${S}*${D}+${S}*호(?:${S}*의${S}*${D}+)?)?(?:${S}*[가-하]${S}*목)?)`, "g");
const SAME_JO = re(`같은${S}*조${S}*((?:제${S}*${D}+${S}*항)?(?:${S}*제${S}*${D}+${S}*호(?:${S}*의${S}*${D}+)?)?)`, "g");
const CHAIN_GAP = re(`^(?:${S}*(?:및|또는|,|ㆍ|·|와|과|이나|나|부터|내지|~|그리고|까지|의${S}*규정|의|` +
  `제${S}*${D}+${S}*[항호](?:${S}*의${S}*${D}+)?|[가-하]${S}*목|본문|단서|전단|후단|` +
  `각${S}*호(?:${S}*외의${S}*부분)?|죄|미수죄|미수범|상습범|그|\\([^()]{0,40}\\)|\\(|\\)))*${S}*${END}`);
const PAREN_CLOSE = re("^[^()]{0,40}\\)([\\s\\S]*)$");
const RANGE_GAP = re(`부터${S}*${END}|내지${S}*${END}|~${S}*${END}`);
const PAREN_TAIL = `${S}*(?:\\([^()]{0,40}\\))?${S}*${END}`;
const SAME_LAW = re(`(?:같은${S}*|(?<![가-힣])동${S}*)(법률|법|영|규칙|조례|고시|훈령|예규|시행령|시행규칙)` + PAREN_TAIL);
const SAME_LAW_SUB = re(`(?:같은${S}*|(?<![가-힣])동${S}*)법(?:률)?${S}*시행(령|규칙)` + PAREN_TAIL);
const BARE_ALIAS = re(`(?<![가-힣A-Za-z0-9])(법|영|규칙|조례|시행령|시행규칙)${S}*${END}`);
const BRACKET_SUB = re(`[「『]([^」』]+)[」』]${S}*시행(령|규칙)${S}*${END}`);
const ADDENDUM_REF = re(`부${S}*칙${S}*${END}`);
const LAWLIKE_END = re(`(법|법률|령|규칙|규정|조례|고시|훈령|예규|지침|요령|기준)${END}`);
const Q_OPEN = "[“\"'‘]", Q_CLOSE = "[”\"'’]", Q_BODY = "([^”\"'’]{1,12}?)";
const ALIAS_ANY = re(`\\(${S}*이하${S}*${Q_OPEN}${S}*${Q_BODY}${S}*${Q_CLOSE}${S}*(?:이)?라${S}*한다${S}*\\)`, "g");
const ALIAS_SCOPED = re(`\\(${S}*이하${S}*이${S}*(조|항|호|목|장|절)(?:${S}*및${S}*제${S}*${D}+${S}*조(?:${S}*의${S}*${D}+)?)?${S}*에서${S}*` +
  `${Q_OPEN}${S}*${Q_BODY}${S}*${Q_CLOSE}${S}*(?:이)?라${S}*한다${S}*\\)`, "g");
const SUB_SUFFIX = re(`${S}*시행(?:령|규칙)${END}`);
const SAME_BRACKET = re(`^(?:같은${S}*|동${S}*)(?:법률|법)${S}*(?:시행(령|규칙))?${END}`);
const APPENDIX = re("^별[표지]");
const THIS_LAW = re(`이${S}*(법|영|규칙|조례|고시|훈령|예규|규정|지침)${S}*${END}`);
const EXCEPTION_AFTER = re(`^(?:${S}*(?:의${S}*규정|본문|단서|각${S}*호${S}*외의${S}*부분|전단|후단))?${S}*에도${S}*불구하고`);
const SPECIAL_AFTER = re(`^(?:${S}*의${S}*규정)?${S}*에${S}*(?:대한|관한)${S}*특례`);
const MUTATIS = re("준용");
const SENTENCE_END = re("다\\.|\\n");
const DEFAULT_SUB = re(`^([^\\n]+?)${S}*시행(령|규칙)${END}`);
const LAW_END = re(`(법|법률)${END}`);
const BR_END = re(`[「『]([^」』]+)[」』]${S}*${END}`);
const BR_END_PAREN = re(`[「『]([^」』]+)[」』]${S}*(?:\\([^()]{0,40}\\))?${S}*${END}`);
const WORDS = re(`[^${SC}()“”"',.]+`, "g");
const M1 = re(`^([^\\n]+?법)의?${S}*시행에${S}*관한`);
const M2 = re(`^([^\\n]+?)규칙${END}`);
const FOLLOWS = re(`^${S}*(?:\\([^()]{0,40}\\))?${S}*(?:시행(?:령|규칙)${S}*)?제${S}*${D}+${S}*조`);
const SPACES = re(`${S}+`, "g");
const LEAD_WS = re(`^${S}+`), TRAIL_WS = re(`${S}+$`);
const NORM_HANJA = re("\\([一-鿿]+\\)", "g"), NORM_SEP = re(`[${SC}·ㆍ・]`, "g");
const IS_ND = re(`^${D}$`);

// Python str.strip()/rstrip()과 같은 공백 기준
export const pyStrip = (s: string) => s.replace(LEAD_WS, "").replace(TRAIL_WS, "");
const pyRstrip = (s: string) => s.replace(TRAIL_WS, "");
const stripChars = (s: string, chars: string) => {
  const a = Array.from(s);
  let i = 0, j = a.length;
  while (i < j && chars.includes(a[i])) i++;
  while (j > i && chars.includes(a[j - 1])) j--;
  return a.slice(i, j).join("");
};

// 띄어쓰기·가운뎃점·한자 병기 차이를 무시한 이름 열쇠(build_relations.norm)
export const norm = (name: string) => name.replace(NORM_HANJA, "").replace(NORM_SEP, "");

// 유니코드 숫자 문자열의 값(Python int()). Nd 숫자는 0~9가 10개씩 이어 붙어 있어, 이어진 Nd 덩어리 시작에서 센 나머지가 값이다
function pyInt(s: string): number {
  let v = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    let d: number;
    if (cp >= 48 && cp <= 57) d = cp - 48;
    else {
      let start = cp;
      while (IS_ND.test(String.fromCodePoint(start - 1))) start--;
      d = (cp - start) % 10;
    }
    v = v * 10 + d;
  }
  return v;
}

// 코드 포인트 단위 위치 계산(4바이트 글자가 없으면 UTF-16 위치와 같다)
const HAS_ASTRAL = /[\uD800-\uDFFF]/;
type Pos = { astral: boolean; text: string };
function back(p: Pos, idx: number, n: number): number { // idx에서 코드 포인트 n개 앞의 위치(0 아래로는 0)
  if (!p.astral) return Math.max(0, idx - n);
  let i = idx;
  while (n > 0 && i > 0) { i--; if (i > 0 && isLow(p.text.charCodeAt(i)) && isHigh(p.text.charCodeAt(i - 1))) i--; n--; }
  return i;
}
function fwd(p: Pos, idx: number, n: number): number {
  if (!p.astral) return Math.min(p.text.length, idx + n);
  let i = idx;
  while (n > 0 && i < p.text.length) { i += isHigh(p.text.charCodeAt(i)) && i + 1 < p.text.length && isLow(p.text.charCodeAt(i + 1)) ? 2 : 1; n--; }
  return i;
}
const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
const cpLen = (s: string) => (HAS_ASTRAL.test(s) ? Array.from(s).length : s.length);
const cpIndex = (p: Pos, idx: number) => (p.astral ? cpLen(p.text.slice(0, idx)) : idx);
// Python s[-80:]
const lastCp = (s: string, n: number) => (HAS_ASTRAL.test(s) ? Array.from(s).slice(-n).join("") : s.slice(-n));

export type Known = ((name: string) => boolean) | null;
export type Aliases = { map: Map<string, string>; inferred: Set<string>; upper: string | null };
export type Cite = {
  law: string | null; jo: number | null; branch: number; part: string; range_to: [number, number] | null;
  type: "인용" | "특례"; mutatis: boolean; level: "조문" | "법령"; start: number; text: string; inferred: boolean;
};
export type Article = { article_key?: string; 본문: string };

export function defaultAliases(name: string): Map<string, string> {
  const aliases = new Map<string, string>();
  const m = DEFAULT_SUB.exec(name);
  if (m) {
    const base = pyStrip(m[1]);
    if (base.endsWith("조례")) aliases.set("조례", base);
    else {
      aliases.set("법", base);
      if (m[2] === "규칙") aliases.set("영", base + " 시행령");
    }
  }
  return aliases;
}

function firstArticleLaw(articles: Article[], known: Known): string | null {
  if (!known) return null;
  let arts = articles.filter((a) => a.article_key === "000100");
  if (!arts.length) arts = articles.slice(0, 1);
  for (const a of arts) {
    for (const m of a.본문.matchAll(LAW_NAME)) {
      const n = pyStrip(m[1]).replace(SUB_SUFFIX, "");
      if (LAW_END.test(n) && known(n)) return n;
    }
  }
  return null;
}

function bareLaw(before: string, known: Known): string | null {
  if (!known) return null;
  const words = lastCp(pyRstrip(before), 80).match(WORDS) ?? [];
  for (let k = Math.min(8, words.length); k > 0; k--) {
    const cand = words.slice(-k).join(" ");
    if (LAWLIKE_END.test(cand) && known(cand)) return cand;
  }
  return null;
}

function definitionTarget(before: string, known: Known): string | null {
  const br = BR_END.exec(before);
  return br ? pyStrip(br[1]) : bareLaw(before, known);
}

// 문서 전체에 쓰는 약칭. 우선순위: 문서 안 정의 > 이름 관례(시행령의 "법") > 추정(이름·제1조)
export function buildAliases(name: string, articles: Article[], known: Known = null, source: string | null = null): Aliases {
  const map = defaultAliases(name);
  const inferred = new Set<string>();
  let upperOut: string | null = null;
  if (source === "law" && !map.has("법")) {
    const m1 = M1.exec(name), m2 = M2.exec(name);
    let target: string | null = null;
    if (LAW_END.test(name)) target = name;
    else if (m1 && known && known(m1[1])) target = m1[1];
    else if (m2 && known && known(m2[1] + "법")) target = m2[1] + "법";
    if (target) { map.set("법", target); inferred.add("법"); }
  }
  for (const a of articles) {
    const text = a.본문;
    const p: Pos = { astral: HAS_ASTRAL.test(text), text };
    const defs: [RegExpMatchArray, string][] = [];
    for (const m of text.matchAll(ALIAS_ANY)) defs.push([m, m[1]]);
    for (const m of text.matchAll(ALIAS_SCOPED)) if ("장절".includes(m[1])) defs.push([m, m[2]]);
    for (const [m, k] of defs) {
      const target = definitionTarget(text.slice(back(p, m.index!, 120), m.index!), known);
      if (target) {
        const key = stripChars(pyStrip(k), "「」『』");
        map.set(key, target);
        inferred.delete(key);
      }
    }
  }
  if (source === "admrul" || source === "ordin") {
    const upper = firstArticleLaw(articles, known);
    if (upper) {
      upperOut = upper;
      for (const [key, val] of [["법", upper], ["영", upper + " 시행령"], ["시행령", upper + " 시행령"],
        ["규칙", upper + " 시행규칙"], ["시행규칙", upper + " 시행규칙"]] as const) {
        if (!map.has(key)) { map.set(key, val); inferred.add(key); }
      }
    }
  }
  return { map, inferred, upper: upperOut };
}

const base = (law: string) => law.replace(SUB_SUFFIX, "");
function sameSub(lastLaw: string | null, which: string | undefined | null, unknown: string): string {
  if (!lastLaw) return UNKNOWN + unknown;
  return base(lastLaw) + (which === "령" ? " 시행령" : which === "규칙" ? " 시행규칙" : "");
}
function bracketName(name: string, lastLaw: string | null, aliases: Map<string, string>): string {
  const m = SAME_BRACKET.exec(name);
  if (m) return sameSub(lastLaw, m[1], name);
  return aliases.get(name) ?? name;
}
const partOf = (s: string | undefined) => (s ?? "").replace(SPACES, "");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&"); // u 플래그에서는 '-' 등 문법 문자가 아닌 것을 이스케이프하면 오류
function aliasRe(aliases: Map<string, string>): RegExp | null {
  if (!aliases.size) return null;
  const keys = [...aliases.keys()].map((k, i) => ({ k, i, n: cpLen(k) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.k);
  return re(`(?<![가-힣A-Za-z0-9])(${keys.map(escapeRe).join("|")})${S}*${END}`);
}

type Tok = [number, "law" | "art" | "same" | "def", RegExpMatchArray];
type C = Omit<Cite, "start"> & { start16: number };

// 한 조문 본문의 인용 목록(parse_citations.extract)
export function extract(text: string, aliases: Aliases, known: Known = null): Cite[] {
  const p: Pos = { astral: HAS_ASTRAL.test(text), text };
  const plain = aliases.map;
  const plainRe = aliasRe(plain);
  const inferredKeys = aliases.inferred;
  const upper = aliases.upper;
  const local = new Map<string, string>();
  let localRe: RegExp | null = null;
  const tokens: Tok[] = [];
  for (const m of text.matchAll(LAW_NAME)) tokens.push([m.index!, "law", m]);
  for (const m of text.matchAll(ART)) tokens.push([m.index!, "art", m]);
  for (const m of text.matchAll(SAME_JO)) tokens.push([m.index!, "same", m]);
  for (const m of text.matchAll(ALIAS_SCOPED)) if ("조항호목".includes(m[1])) tokens.push([m.index!, "def", m]);
  tokens.sort((a, b) => a[0] - b[0]);
  const out: C[] = [];
  let lastLaw: string | null = null;
  let prev: C | null = null;
  let prevEnd = 0;
  const chain: C[] = [];
  let parenOpen = false;

  const closeChain = (end: number) => {
    parenOpen = false;
    if (!chain.length) return;
    const after = text.slice(end, fwd(p, end, 40));
    const exc = EXCEPTION_AFTER.test(after) || SPECIAL_AFTER.test(after);
    const sentence = text.slice(end);
    const stop = SENTENCE_END.exec(sentence);
    const head = stop ? sentence.slice(0, stop.index + stop[0].length) : sentence.slice(0, fwd({ astral: p.astral, text: sentence }, 0, 200));
    const mut = MUTATIS.test(head);
    for (const c of chain) {
      if (exc && c.law !== null) c.type = "특례";
      c.mutatis = mut;
    }
    chain.length = 0;
  };

  for (const [pos, kind, m] of tokens) {
    const mStart = m.index!, mEnd = mStart + m[0].length;
    if (kind === "def") {
      const before = text.slice(back(p, mStart, 120), mStart);
      const target = definitionTarget(before, known);
      if (target) {
        const brName = BR_END.exec(before);
        local.set(stripChars(pyStrip(m[2]), "「」『』"), brName ? bracketName(target, lastLaw, plain) : target);
        localRe = aliasRe(local);
      }
      continue;
    }
    if (kind === "law") {
      if (APPENDIX.test(pyStrip(m[1]))) continue;
      closeChain(prevEnd);
      const name = bracketName(pyStrip(m[1]), lastLaw, plain);
      if (!name.startsWith(UNKNOWN)) lastLaw = name;
      const follows = FOLLOWS.test(text.slice(mEnd));
      if (!follows) {
        const c: C = { law: name, jo: null, branch: 0, part: "", range_to: null, type: "인용", mutatis: false, level: "법령",
          start16: pos, text: m[0], inferred: false };
        out.push(c);
        chain.push(c);
        closeChain(mEnd);
      }
      prev = null; prevEnd = mEnd;
      continue;
    }
    if (kind === "same") {
      if (prev === null || mStart < prevEnd) continue;
      const gap = text.slice(prevEnd, mStart);
      if (cpLen(gap) > 80) continue;
      const c: C = { ...prev, part: partOf(m[1]), range_to: null, type: "인용", start16: pos, text: m[0], level: "조문" };
      out.push(c);
      chain.push(c);
      prevEnd = mEnd;
      continue;
    }
    // 조 인용
    if (mStart < prevEnd) continue;
    const before = text.slice(back(p, mStart, 60), mStart);
    const gap = text.slice(prevEnd, mStart);
    const lawM = BR_END_PAREN.exec(before);
    let refRange = false;
    let inferred = false;
    let law: string | null;
    let x: RegExpExecArray | null;
    let pm: RegExpExecArray | null = null;
    if (ADDENDUM_REF.test(before)) {
      closeChain(prevEnd);
      prev = null; prevEnd = mEnd;
      continue;
    }
    if ((x = BRACKET_SUB.exec(before))) {
      closeChain(prevEnd);
      law = pyStrip(x[1]) + (x[2] === "령" ? " 시행령" : " 시행규칙");
    } else if (lawM) {
      closeChain(prevEnd);
      law = bracketName(pyStrip(lawM[1]), lastLaw, plain);
    } else if ((x = SAME_LAW_SUB.exec(before))) {
      closeChain(prevEnd);
      inferred = lastLaw === null && upper !== null;
      law = sameSub(lastLaw ?? upper, x[1] === "령" ? "령" : "규칙", "같은 법 시행령");
    } else if ((x = SAME_LAW.exec(before))) {
      closeChain(prevEnd);
      const which = x[1];
      const isLaw = which === "법" || which === "법률";
      inferred = lastLaw === null && upper !== null && isLaw;
      law = isLaw ? sameSub(lastLaw ?? upper, null, "같은 법") : lastLaw ?? UNKNOWN + "같은 법";
    } else if (THIS_LAW.test(before)) {
      closeChain(prevEnd);
      law = null;
    } else if (localRe && (x = localRe.exec(before))) {
      closeChain(prevEnd);
      law = local.get(x[1])!;
    } else if (plainRe && (x = plainRe.exec(before))) {
      closeChain(prevEnd);
      law = plain.get(x[1])!;
      inferred = inferredKeys.has(x[1]);
    } else if (prev !== null && cpLen(gap) < 120 && CHAIN_GAP.test(gap)) {
      law = prev.law;
      inferred = prev.inferred;
      refRange = RANGE_GAP.test(gap);
      parenOpen = parenOpen || count(gap, "(") > count(gap, ")");
    } else if (prev !== null && parenOpen && (pm = PAREN_CLOSE.exec(gap)) && CHAIN_GAP.test(pm[1])) {
      law = prev.law;
      inferred = prev.inferred;
      parenOpen = false;
    } else if (bareLaw(before, known)) {
      closeChain(prevEnd);
      law = bareLaw(before, known);
    } else if ((x = BARE_ALIAS.exec(before))) {
      closeChain(prevEnd);
      law = UNKNOWN + x[1];
    } else {
      closeChain(prevEnd);
      law = null;
    }
    const jo = pyInt(m[1]), br = m[2] !== undefined ? pyInt(m[2]) : 0;
    if (refRange && prev !== null && prev.jo !== null) {
      prev.range_to = [jo, br];
      prev.text = text.slice(prev.start16, mEnd);
      prevEnd = mEnd;
      continue;
    }
    const c: C = { law, jo, branch: br, part: partOf(m[3]), range_to: null, type: "인용", mutatis: false, level: "조문",
      start16: pos, text: m[0], inferred };
    out.push(c);
    chain.push(c);
    if (law !== null && !law.startsWith(UNKNOWN)) lastLaw = law;
    prev = c; prevEnd = mEnd;
  }
  closeChain(prevEnd);
  return out.map(({ start16, ...c }) => ({ ...c, start: cpIndex(p, start16) }));
}

const count = (s: string, ch: string) => s.split(ch).length - 1;
