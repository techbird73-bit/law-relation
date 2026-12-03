// 법령 전체 개정안 관계 분석(순수 함수): 현행 문서와 개정안 문서(조문 짝으로 이은 것)를 견줘 나가는 관계 변화와 다른 법령에서 함께 고칠 조문(번호 고침·근거 상실·점검)을 찾는다
// 나가는 인용·특례는 문서 전체로 두 번 돌려 견주고, 위임·개념차용은 조문 단위 판정(amendDiff)을 바뀐 조문마다 그대로 불러 두 기능의 판정을 같게 둔다
import { amendDiff, partExists, relKey, rowTarget, type Change, type ConceptTerm, type DbRel } from "./amendDiff.ts";
import { buildRows, inferStructure, type Catalog, type Row, type StructArticle } from "./citeResolve.ts";
import { labelOf } from "./amendLawForm.ts";
import type { Matcher } from "./termMatch.ts";

// 조문 짝. old: 현행 열쇠(신설은 null), neu: 개정 열쇠(삭제는 null), text: 개정안 본문(머리 포함, 본문이 바뀐 것만. null이면 현행 본문 그대로)
export type Pair = { old: string | null; neu: string | null; text: string | null };
// DB 관계 한 줄 + 이 법령 쪽 조문(현행 열쇠)과 상대 법령 id
export type MyRel = DbRel & { mine: string; lid?: number };
export type Fix = "번호 고침" | "근거 상실" | "점검";
export type LawChange = {
  kind: Change["kind"]; type: Change["type"]; dir: Change["dir"];
  fix?: Fix;            // 함께 고칠 조문으로 모을 것
  cur?: string; neu?: string; // 이 법령 쪽 조문(현행·개정 열쇠)
  target: string;       // 상대 표시
  law?: string; lid?: number; // 상대 법령(함께 고칠 조문을 법령별로 묶음)
  reason: string;
};
export type LawInput = {
  cat: Catalog; source: string; law: { name: string; mst: string; authority: string };
  articles: StructArticle[];  // 현행 문서 전체(본문은 머리 포함)
  pairs: Pair[];
  outDeleg: MyRel[];   // 이 법령 조문 → 하위 법령(위임)
  inDeleg: MyRel[];    // 상위 법령 → 이 법령 조문(위임)
  inCites: MyRel[];    // 다른 법령 → 이 법령 조문(인용·특례)
  outConcept: MyRel[]; inConcept: MyRel[];
  terms?: { matcher: Matcher; byKey: Map<string, ConceptTerm> } | null;
};

const squash = (s: string) => s.replace(/\s+/gu, "");
const HEAD = /^\s*제\s*\d+\s*조(?:\s*의\s*\d+)?/u;
// 번호만 옮긴 조문: 현행 본문 머리의 번호만 새 번호로 바꾼다
const relabel = (content: string, from: string, to: string) => (from === to || to === "000000" ? content : content.replace(HEAD, labelOf(to)));
const keysOf = (d: StructArticle[]) => { const list = d.map((a) => a.article_key!).sort(); return { list, set: new Set(list) }; };
const by = <T,>(xs: T[], k: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const a = m.get(k(x)); if (a) a.push(x); else m.set(k(x), [x]); } return m; };

export function amendLawDiff(inp: LawInput): { changes: LawChange[]; stats: Record<string, number> } {
  const { cat, source, law, articles, pairs } = inp;
  const selfKey = `${source}|${law.mst}`;
  const oldBy = new Map(articles.map((a) => [a.article_key!, a]));
  const o2n = new Map<string, string | null>();
  for (const p of pairs) if (p.old) o2n.set(p.old, p.neu);

  // 개정안 문서: 짝의 개정 쪽 + 짝에 없는 현행 자리(이미 '삭제'인 조문) + 삭제한 조문의 '제N조 삭제' 자리(새 조문이 그 번호를 쓰지 않을 때)
  const newDoc: StructArticle[] = [];
  const used = new Set(pairs.map((p) => p.neu).filter((k): k is string => !!k));
  for (const p of pairs) if (p.neu) newDoc.push({ article_key: p.neu, 본문: p.text ?? relabel(oldBy.get(p.old!)?.본문 ?? "", p.old!, p.neu) });
  for (const a of articles) {
    const k = a.article_key!;
    if (used.has(k)) continue;
    if (!o2n.has(k)) newDoc.push(a);
    else if (o2n.get(k) === null) newDoc.push({ article_key: k, 본문: `${labelOf(k)} 삭제` });
  }
  newDoc.sort((a, b) => (a.article_key! < b.article_key! ? -1 : 1));
  const newBy = new Map(newDoc.map((a) => [a.article_key!, a]));
  const changes: LawChange[] = [];
  const at = (old: string | null, neu: string | null | undefined) => ({ ...(old ? { cur: old } : {}), ...(neu ? { neu } : {}) });

  // 1. 나가는 인용·특례: 문서 전체로 두 번(자기 문서 조문 열쇠도 각 판 것으로) 돌린다. 동기 구간이라 공유 목록을 잠깐 바꿔도 다른 요청과 섞이지 않는다
  const keep = cat.keys.get(selfKey);
  cat.keys.set(selfKey, keysOf(articles));
  const before = buildRows(cat, source, law, articles);
  cat.keys.set(selfKey, keysOf(newDoc));
  const after = buildRows(cat, source, law, newDoc);
  if (keep) cat.keys.set(selfKey, keep); else cat.keys.delete(selfKey);

  const isSelf = (r: Row) => !!r.dst && r.dst[0] === source && r.dst[1] === law.mst;
  const moveKey = (k: string) => (o2n.has(k) ? (o2n.get(k) ?? `x${k}`) : k); // 현행 열쇠 → 개정 열쇠(삭제는 x+현행)
  // 내부 인용은 표기("제10조")가 번호와 함께 바뀌므로 표기를 빼고 옮긴 대상 열쇠로 견준다
  const rk = (r: Row, old: boolean) => (isSelf(r) && r.granularity === "조문"
    ? JSON.stringify([r.type, "self", r.dst_key && old ? moveKey(r.dst_key) : r.dst_key, r.dst_part, r.mutatis, r.dst_note])
    : relKey(r));
  const sideOf = (k: string, old: boolean) => (old ? moveKey(k) : k);
  const sideAt = new Map<string, { cur: string | null; neu: string | null }>();
  for (const p of pairs) sideAt.set(p.neu ?? `x${p.old}`, { cur: p.old, neu: p.neu });
  const group = (rows: Row[], old: boolean) => {
    const m = new Map<string, Map<string, Row[]>>();
    for (const r of rows) {
      const s = sideOf(r.src[2], old);
      let g = m.get(s);
      if (!g) m.set(s, (g = new Map()));
      const k = rk(r, old), a = g.get(k);
      if (a) a.push(r); else g.set(k, [r]);
    }
    return m;
  };
  const B = group(before, true), A = group(after, false);
  const selfName = (k: string | null, old: boolean) => (k ? `${law.name} ${labelOf(k.replace(/^x/, ""))}${old ? "(현행)" : ""}` : law.name);
  for (const side of new Set([...B.keys(), ...A.keys()])) {
    const b = B.get(side) ?? new Map<string, Row[]>(), a = A.get(side) ?? new Map<string, Row[]>();
    const where = sideAt.get(side) ?? { cur: side.replace(/^x/, ""), neu: side.startsWith("x") ? null : side };
    const born: Row[] = [], gone: Row[] = [];
    for (const [k, rs] of a) for (let i = (b.get(k)?.length ?? 0); i < rs.length; i++) born.push(rs[i]);
    for (const [k, rs] of b) for (let i = (a.get(k)?.length ?? 0); i < rs.length; i++) gone.push(rs[i]);
    // 같은 내부 표기가 다른 조문을 가리키게 된 것: 본문이 옛 번호를 그대로 둔 것(번호 고침) 또는 가리키던 조문이 삭제된 것(근거 상실)
    for (const g of [...born]) {
      if (!isSelf(g) || g.granularity !== "조문") continue;
      const i = gone.findIndex((s) => isSelf(s) && squash(s.dst_text) === squash(g.dst_text) && s.dst_part === g.dst_part && s.type === g.type);
      if (i < 0) continue;
      const s = gone.splice(i, 1)[0];
      born.splice(born.indexOf(g), 1);
      const was = s.dst_key ? moveKey(s.dst_key) : null;
      const del = !!was && was.startsWith("x");
      changes.push({ kind: "점검", type: g.type as "인용" | "특례", dir: "나감", fix: del ? "근거 상실" : "번호 고침", ...at(where.cur, where.neu), law: law.name,
        target: selfName(where.neu ?? where.cur, false), // 고칠 조문은 옛 번호를 그대로 둔 이 법령 조문 자신
        reason: del ? `본문의 "${g.dst_text}" 표기가 가리키던 현행 ${labelOf(s.dst_key!)}이(가) 삭제됨`
          : `본문의 "${g.dst_text}" 표기가 옛 번호 그대로 — 현행에서 가리키던 조문은 개정안 ${was ? labelOf(was) : "?"}(으)로 옮겨졌고, 이 표기는 이제 ${g.dst_key ? `개정안 ${labelOf(g.dst_key)}을(를)` : "개정안에 없는 조문을"} 가리킴` });
    }
    const tgt = (r: Row, old: boolean) => (isSelf(r) && r.granularity === "조문" ? selfName(r.dst_key, old) : rowTarget(cat, r));
    for (const r of born) changes.push({ kind: "생김", type: r.type as "인용" | "특례", dir: "나감", ...at(where.cur, where.neu), target: tgt(r, false),
      reason: `개정안에 새로 나옴 — "${r.dst_text}"${r.type === "특례" ? "(특례)" : r.mutatis ? "(준용)" : ""}` });
    for (const r of gone) changes.push({ kind: "사라짐", type: r.type as "인용" | "특례", dir: "나감", ...at(where.cur, where.neu), target: tgt(r, true),
      reason: `개정안에서 빠짐 — "${r.dst_text}"` });
  }

  // 2. 들어오는 인용·특례(다른 법령 → 이 법령 조문): 옮김 → 번호 고침, 삭제 → 근거 상실, 가리키던 항·호 없음 → 점검
  const other = (r: MyRel) => ({ law: r.other.law, ...(r.lid ? { lid: r.lid } : {}) });
  // 상대 조문 표시. 별표·서식(열쇠 tbl:별표:…, tbl:서식:…)은 조 번호가 없어 '별표(제목)'·'별지 서식(제목)'으로 쓴다
  const otherLabel = (r: MyRel) => {
    const tbl = /^tbl:(별표|서식)/.exec(r.other.key ?? "")?.[1];
    const where = tbl ? ` ${tbl === "서식" ? "별지 서식" : "별표"}` : r.other.jo === null ? "" : ` 제${r.other.jo}조${r.other.br ? "의" + r.other.br : ""}`;
    return `${r.other.law}${where}${r.other.title ? `(${r.other.title})` : ""}`;
  };
  const structOf = new Map<string, ReturnType<typeof inferStructure>>();
  const st = (doc: Map<string, StructArticle>, k: string, tag: string) => {
    const id = tag + k;
    let s = structOf.get(id);
    if (!s) structOf.set(id, (s = inferStructure(doc.get(k)?.본문 ?? "")));
    return s;
  };
  for (const r of inp.inCites) {
    if (!o2n.has(r.mine)) continue;
    const n = o2n.get(r.mine)!;
    const part = r.dst_part ? squash(r.dst_part) : "";
    const base = { type: r.type as "인용" | "특례", dir: "들어옴" as const, ...at(r.mine, n), target: otherLabel(r), ...other(r) };
    if (n === null) { changes.push({ ...base, kind: "점검", fix: "근거 상실", reason: `가리키던 현행 ${labelOf(r.mine)}이(가) 삭제됨 — 표기 "${r.dst_text}"` }); continue; }
    const lost = !!part && partExists(part, st(oldBy, r.mine, "o")) && !partExists(part, st(newBy, n, "n"));
    if (n !== r.mine) changes.push({ ...base, kind: "점검", fix: "번호 고침", reason: `현행 ${labelOf(r.mine)} → 개정안 ${labelOf(n)} — 표기 "${r.dst_text}"${lost ? `(가리키던 ${r.dst_part}도 개정안에 없음)` : ""}` });
    else if (lost) changes.push({ ...base, kind: "점검", fix: "점검", reason: `가리키는 ${r.dst_part} 없음(번호가 바뀌었거나 삭제됨) — 표기 "${r.dst_text}"` });
  }

  // 3. 위임·개념차용: 삭제한 조문은 여기서, 본문이 바뀐 조문(신설 포함)은 조문 단위 판정을 그대로 부른다
  const relOf = (xs: MyRel[]) => by(xs, (r) => r.mine);
  const OD = relOf(inp.outDeleg), ID = relOf(inp.inDeleg), OC = relOf(inp.outConcept), IC = relOf(inp.inConcept);
  const byRelId = new Map([...inp.outDeleg, ...inp.outConcept, ...inp.inConcept].map((r) => [r.id, r]));
  for (const p of pairs) {
    if (p.old && p.neu === null) {
      for (const r of OD.get(p.old) ?? []) changes.push({ kind: "사라짐", type: "위임", dir: "나감", fix: "근거 상실", ...at(p.old, null), target: otherLabel(r), ...other(r),
        reason: `위임하던 조문이 삭제됨 — 이 하위 법령 조문의 근거가 사라짐(위임 문구 "${r.evidence}")` });
      for (const r of OC.get(p.old) ?? []) changes.push({ kind: "사라짐", type: "개념차용", dir: "나감", ...at(p.old, null), target: otherLabel(r), ...other(r), reason: `조문 삭제로 빌려 쓰던 용어 빠짐 — "${r.dst_text}"` });
      for (const r of IC.get(p.old) ?? []) changes.push({ kind: "점검", type: "개념차용", dir: "들어옴", fix: "점검", ...at(p.old, null), target: otherLabel(r), ...other(r), reason: `빌려 쓰는 용어를 정하던 조문이 삭제됨 — "${r.dst_text}"` });
      for (const r of ID.get(p.old) ?? []) changes.push({ kind: "점검", type: "위임", dir: "들어옴", fix: "점검", ...at(p.old, null), target: otherLabel(r), ...other(r), reason: `상위 법령이 맡긴 사항을 정하던 조문이 삭제됨 — 위임 문구 "${r.evidence}"` });
      continue;
    }
    if (p.text === null || !p.neu) continue;
    const oldText = p.old ? oldBy.get(p.old)?.본문 ?? "" : "";
    const mine = (m: Map<string, MyRel[]>) => (p.old ? m.get(p.old) ?? [] : []);
    const r = amendDiff({ cat, source, law, articles: [{ article_key: p.neu, 본문: oldText }], key: p.neu, text: p.text,
      outDeleg: mine(OD), inCites: [], outConcept: mine(OC), inConcept: mine(IC), terms: inp.terms });
    for (const c of r.changes) {
      if (c.type === "인용" || c.type === "특례") continue; // 문서 전체로 위에서 셈
      const rel = c.rel_id != null ? byRelId.get(c.rel_id) : undefined;
      const fix: Fix | undefined = c.type === "위임" && c.dir === "나감" ? (c.kind === "사라짐" ? "근거 상실" : c.kind === "점검" ? "점검" : undefined)
        : c.type === "개념차용" && c.dir === "들어옴" && c.kind === "점검" ? "점검" : undefined;
      changes.push({ kind: c.kind, type: c.type, dir: c.dir, ...(fix ? { fix } : {}), ...at(p.old, p.neu), target: c.target,
        ...(rel ? other(rel) : c.dst_law ? { law: c.dst_law } : {}), reason: c.reason });
    }
  }

  const stats: Record<string, number> = {};
  for (const c of changes) {
    stats[`${c.dir} ${c.type} ${c.kind}`] = (stats[`${c.dir} ${c.type} ${c.kind}`] ?? 0) + 1;
    if (c.fix) stats[`고칠 ${c.fix}`] = (stats[`고칠 ${c.fix}`] ?? 0) + 1;
  }
  return { changes, stats };
}
