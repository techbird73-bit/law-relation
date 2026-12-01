// 개정안 분석 실제 개정 전수 검증: 현행 판과 시행예정 판의 본문이 다른 조문마다 '현행 = 기준, 시행예정 본문 = 개정안'으로 amendDiff를 돌려
// ① 나가는 인용·특례 변화가 두 판 전체(시행예정 판 문서 그대로)로 계산한 실제 차이와 같은지, ② 들어오는 관계 '점검' 표시가 실제 함께 개정된 조문을 맞히는지 잰다
// 실행: node scripts/verify_amend.ts (web 폴더. 먼저 pipeline/verify_amend_dump.py, verify_resolve_dump.py, build_concept_dict.py, measure_concept_match.ts)
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { amendDiff, makeTerms, relKey, type ConceptTerm, type DbRel } from "../lib/amendDiff.ts";
import { buildRows, inferStructure, makeCatalog, type StructArticle } from "../lib/citeResolve.ts";

const ROOT = new URL("../../data/", import.meta.url);
const gz = (p: string) => JSON.parse(gunzipSync(readFileSync(new URL(p, ROOT))).toString("utf-8"));
const C = gz("verify/catalog.json.gz");
const cat = makeCatalog(C.docs.map(([source, name, short, mst, authority]: string[]) => ({ source, name, short, mst, authority })), C.keys, C.renamed);
const { cases, co_changed } = gz("verify/amend_cases.json.gz");
const co = new Set<string>(co_changed);

// 개념차용 후보 사전: 차용률 0.3 이상·배운 횟수 10 이상(짝수 문서에서 배운 값)
const dict = JSON.parse(readFileSync(new URL("verify/concept_dict.json", ROOT), "utf-8"));
const rate: Record<string, [number, number]> = JSON.parse(readFileSync(new URL("verify/concept_borrow_rate.json", ROOT), "utf-8"));
const list: ConceptTerm[] = [];
for (const [k, [n, h]] of Object.entries(rate)) {
  if (n < 10 || h / n < 0.3) continue;
  const e = dict[k], d = e.dst[0];
  list.push({ t: e.t, rate: h / n, dst: { law: d.law, base: d.base, key: d.key, jo: d.jo, br: d.br, title: d.title } });
}
const terms = makeTerms(list);
console.log(`개념차용 후보 사전 ${list.length.toLocaleString()}개`);

const toArts = (xs: [string, string][]): StructArticle[] => xs.map(([k, c]) => ({ article_key: k, 본문: c, 구조: inferStructure(c) }));
const asRel = (r: any): DbRel => ({ ...r, other: { ...r.other } });
const st = {
  조문: 0, 개정판: cases.length,
  인용: { 같음: 0, 도구만: 0, 실제만: 0, 변화있는조문: 0, 완전일치조문: 0 },
  인용무시: { 같음: 0, 도구만: 0, 실제만: 0, 완전일치조문: 0 }, // 대상 조문 존재 여부(새로 만드는 조문) 차이를 뺀 비교
  들어옴: { 관계: 0, 점검: 0, 점검중함께개정: 0, 점검아님중함께개정: 0 },
  위임: { 관계: 0, 사라짐: 0, 점검: 0, 생김: 0, 표시중하위함께개정: 0, 표시아님중하위함께개정: 0 },
  개념차용: { 나감사라짐: 0, 들어옴점검: 0, 후보: 0 },
};
const ex: Record<string, unknown[]> = { 도구만: [], 실제만: [], 점검: [], 남은차이: [] };
const t0 = Date.now();
for (const c of cases) {
  const law = { name: c.cur.name, mst: c.cur.mst, authority: c.cur.authority };
  const curArts = toArts(c.cur.articles), efArts = toArts(c.ef.articles);
  const k0 = `law|${c.cur.mst}`, keep = cat.keys.get(k0)!;
  for (const x of c.changed) {
    st.조문++;
    const R = x.rels ?? {};
    const inp = { cat, source: "law", law, articles: curArts, key: x.key, text: x.new,
      outDeleg: (R.outDeleg ?? []).map(asRel), inCites: (R.inCites ?? []).map(asRel), outConcept: (R.outConcept ?? []).map(asRel), inConcept: (R.inConcept ?? []).map(asRel), terms };
    const { changes } = amendDiff(inp);
    // 실제: 현행 문서 전체 vs 시행예정 문서 전체(자기 조문 열쇠도 시행예정 판 것으로)
    const before = buildRows(cat, "law", law, curArts, x.key);
    const efKeys = efArts.map((a) => a.article_key!);
    cat.keys.set(k0, { list: efKeys, set: new Set(efKeys) });
    const after = buildRows(cat, "law", law, efArts, x.key);
    cat.keys.set(k0, keep);
    const cnt = (rs: typeof before) => { const m = new Map<string, number>(); for (const r of rs) m.set(relKey(r), (m.get(relKey(r)) ?? 0) + 1); return m; };
    const b = cnt(before), a = cnt(after);
    const truth = new Map<string, number>(); // +생김 / -사라짐
    for (const k of new Set([...a.keys(), ...b.keys()])) { const d = (a.get(k) ?? 0) - (b.get(k) ?? 0); if (d) truth.set(k, d); }
    const tool = new Map<string, number>();
    for (const ch of changes) if (ch.rk) tool.set(ch.rk, (tool.get(ch.rk) ?? 0) + (ch.kind === "생김" ? 1 : -1));
    let ok = true;
    for (const k of new Set([...truth.keys(), ...tool.keys()])) {
      const t = truth.get(k) ?? 0, o = tool.get(k) ?? 0;
      const same = Math.sign(t) === Math.sign(o) ? Math.min(Math.abs(t), Math.abs(o)) : 0;
      st.인용.같음 += same;
      const extraTool = Math.abs(o) - same, extraTruth = Math.abs(t) - same;
      st.인용.도구만 += extraTool; st.인용.실제만 += extraTruth;
      if (extraTool || extraTruth) {
        ok = false;
        const bucket = extraTool ? "도구만" : "실제만";
        if (ex[bucket].length < 30) ex[bucket].push({ law: law.name, key: x.key, rel: JSON.parse(k), tool: o, truth: t });
      }
    }
    if (truth.size || tool.size) { st.인용.변화있는조문++; if (ok) st.인용.완전일치조문++; }
    // 대상 조문이 현행에 있나(dst_key) 차이를 빼고 다시 비교: 같은 개정에서 새로 만드는 조문을 가리키는 경우
    const nok = (k: string) => { const r = JSON.parse(k); r[2] = null; return JSON.stringify(r); };
    const t2 = new Map<string, number>(), o2 = new Map<string, number>();
    for (const [k, v] of truth) t2.set(nok(k), (t2.get(nok(k)) ?? 0) + v);
    for (const [k, v] of tool) o2.set(nok(k), (o2.get(nok(k)) ?? 0) + v);
    let ok2 = true;
    for (const k of new Set([...t2.keys(), ...o2.keys()])) {
      const t = t2.get(k) ?? 0, o = o2.get(k) ?? 0;
      const same = Math.sign(t) === Math.sign(o) ? Math.min(Math.abs(t), Math.abs(o)) : 0;
      st.인용무시.같음 += same; st.인용무시.도구만 += Math.abs(o) - same; st.인용무시.실제만 += Math.abs(t) - same;
      if (Math.abs(o) - same || Math.abs(t) - same) {
        ok2 = false;
        if (ex.남은차이.length < 40) ex.남은차이.push({ law: law.name, key: x.key, rel: JSON.parse(k), tool: o, truth: t, new: x.new.slice(0, 400) });
      }
    }
    if ((t2.size || o2.size) && ok2) st.인용무시.완전일치조문++;

    // 들어오는 인용·특례 점검 표시: 출발 조문이 같은 시행예정 개정에서 함께 바뀌었나
    const flagged = new Set(changes.filter((ch) => ch.dir === "들어옴" && ch.type !== "개념차용").map((ch) => ch.rel_id));
    for (const r of inp.inCites) {
      st.들어옴.관계++;
      const hit = co.has(`${(r.other as any).source_id}|${r.other.key}`);
      if (flagged.has(r.id)) { st.들어옴.점검++; if (hit) st.들어옴.점검중함께개정++; if (ex.점검.length < 30) ex.점검.push({ law: law.name, key: x.key, from: `${r.other.law} ${r.other.key}`, dst_text: r.dst_text, hit, reason: changes.find((ch) => ch.rel_id === r.id)?.reason }); }
      else if (hit) st.들어옴.점검아님중함께개정++;
    }
    // 위임
    const dflag = new Map(changes.filter((ch) => ch.type === "위임" && ch.rel_id).map((ch) => [ch.rel_id, ch.kind]));
    for (const r of inp.outDeleg) {
      st.위임.관계++;
      const hit = co.has(`${(r.other as any).source_id}|${r.other.key}`);
      const k = dflag.get(r.id);
      if (k === "사라짐") st.위임.사라짐++; else if (k === "점검") st.위임.점검++;
      if (k) { if (hit) st.위임.표시중하위함께개정++; } else if (hit) st.위임.표시아님중하위함께개정++;
    }
    st.위임.생김 += changes.filter((ch) => ch.type === "위임" && ch.kind === "생김").length;
    st.개념차용.나감사라짐 += changes.filter((ch) => ch.type === "개념차용" && ch.kind === "사라짐").length;
    st.개념차용.들어옴점검 += changes.filter((ch) => ch.type === "개념차용" && ch.kind === "점검").length;
    st.개념차용.후보 += changes.filter((ch) => ch.type === "개념차용" && ch.kind === "후보").length;
  }
}
const out = { ...st, 초: (Date.now() - t0) / 1000 };
writeFileSync(new URL("verify/amend_report.json", ROOT), JSON.stringify(out, null, 1));
writeFileSync(new URL("verify/amend_examples.json", ROOT), JSON.stringify(ex, null, 1));
console.log(JSON.stringify(out, null, 1));
