// 법령 전체 개정안 분석 실제 개정 검증: 시행예정 판이 있는 법령마다 '현행 판 전체 = 현행, 시행예정 판 전체 = 개정안'(같은 조문 열쇠끼리 짝)으로 amendLawDiff를 돌려
// ① 오류 없이 도는지 ② 나가는 인용·특례 생김·사라짐 수가 두 판 전체로 직접 계산한 실제 차이와 같은지 ③ 들어오는 관계 표시가 실제 함께 개정된 조문을 맞히는지 잰다
// 실행: node scripts/verify_amend_law.ts (web 폴더. 데이터는 scripts/verify_amend.ts와 같은 data/verify/*)
import { readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { relKey } from "../lib/amendDiff.ts";
import { amendLawDiff, type MyRel, type Pair } from "../lib/amendLawDiff.ts";
import { buildRows, makeCatalog, type Row, type StructArticle } from "../lib/citeResolve.ts";

const ROOT = new URL("../../data/", import.meta.url);
const gz = (p: string) => JSON.parse(gunzipSync(readFileSync(new URL(p, ROOT))).toString("utf-8"));
const C = gz("verify/catalog.json.gz");
const cat = makeCatalog(C.docs.map(([source, name, short, mst, authority]: string[]) => ({ source, name, short, mst, authority })), C.keys, C.renamed);
const { cases, co_changed } = gz("verify/amend_cases.json.gz");
const co = new Set<string>(co_changed);
const toArts = (xs: [string, string][]): StructArticle[] => xs.map(([k, c]) => ({ article_key: k, 본문: c }));
const norm = (s: string) => s.replace(/<[^<>]*\d{4}\.\s*\d{1,2}\.\s*\d{1,2}[^<>]*>|\[[^\[\]]*\d{4}\.\s*\d{1,2}\.\s*\d{1,2}[^\[\]]*\]/g, "").replace(/\s+/g, "");

const st = { 법령: 0, 오류: 0, 조문짝: 0, 바뀐조문: 0, 생김: { 같음: 0, 도구만: 0, 실제만: 0 }, 사라짐: { 같음: 0, 도구만: 0, 실제만: 0 }, 수일치법령: 0,
  들어옴: { 관계: 0, 표시: 0, 표시중함께개정: 0, 표시아님중함께개정: 0 }, 고칠: {} as Record<string, number>, 최대ms: 0, 최대법령: "" };
const ex: unknown[] = [];
const t0 = Date.now();
for (const c of cases) {
  st.법령++;
  const law = { name: c.cur.name, mst: c.cur.mst, authority: c.cur.authority };
  const cur = toArts(c.cur.articles), ef = toArts(c.ef.articles);
  const efBy = new Map(ef.map((a) => [a.article_key!, a.본문])), curBy = new Map(cur.map((a) => [a.article_key!, a.본문]));
  const pairs: Pair[] = [];
  for (const a of cur) {
    const k = a.article_key!, e = efBy.get(k);
    pairs.push(e === undefined ? { old: k, neu: null, text: null } : { old: k, neu: k, text: norm(e) === norm(a.본문) ? null : e });
  }
  for (const a of ef) if (!curBy.has(a.article_key!)) pairs.push({ old: null, neu: a.article_key!, text: a.본문 });
  st.조문짝 += pairs.length; st.바뀐조문 += pairs.filter((p) => p.text !== null || p.neu === null).length;
  // 관계는 바뀐 조문 것만 덤프돼 있다(들어옴 인용·위임·개념차용)
  const R = { outDeleg: [] as MyRel[], inDeleg: [] as MyRel[], inCites: [] as MyRel[], outConcept: [] as MyRel[], inConcept: [] as MyRel[] };
  for (const x of c.changed) for (const [k, list] of Object.entries(x.rels ?? {}) as [keyof typeof R, MyRel[]][]) if (R[k]) for (const r of list) R[k].push({ ...r, mine: x.key });
  const t = Date.now();
  let changes;
  try { changes = amendLawDiff({ cat, source: "law", law, articles: cur, pairs, ...R }).changes; }
  catch (e) { st.오류++; ex.push({ law: law.name, 오류: String(e) }); continue; }
  const ms = Date.now() - t;
  if (ms > st.최대ms) { st.최대ms = ms; st.최대법령 = law.name; }
  // 실제: 두 판 전체로 직접 센 나가는 인용 차이(조문 열쇠별)
  const k0 = `law|${law.mst}`, keep = cat.keys.get(k0)!;
  const cnt = (rows: Row[]) => { const m = new Map<string, number>(); for (const r of rows) { const k = r.src[2] + "|" + relKey(r); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const before = cnt(buildRows(cat, "law", law, cur));
  const efKeys = ef.map((a) => a.article_key!).sort();
  cat.keys.set(k0, { list: efKeys, set: new Set(efKeys) });
  const after = cnt(buildRows(cat, "law", law, ef));
  cat.keys.set(k0, keep);
  let born = 0, gone = 0;
  for (const k of new Set([...before.keys(), ...after.keys()])) { const d = (after.get(k) ?? 0) - (before.get(k) ?? 0); if (d > 0) born += d; else gone -= d; }
  const out = changes.filter((x) => x.dir === "나감" && (x.type === "인용" || x.type === "특례"));
  // 이 법령 안 번호 고침·근거 상실 한 건은 같은 표기의 사라짐 하나 + 생김 하나에 해당한다
  const tb = out.filter((x) => x.kind === "생김" || x.kind === "점검").length, tg = out.filter((x) => x.kind === "사라짐" || x.kind === "점검").length;
  const cmp = (o: { 같음: number; 도구만: number; 실제만: number }, tool: number, truth: number) => { o.같음 += Math.min(tool, truth); o.도구만 += Math.max(0, tool - truth); o.실제만 += Math.max(0, truth - tool); };
  cmp(st.생김, tb, born); cmp(st.사라짐, tg, gone);
  if (tb === born && tg === gone) st.수일치법령++; else if (ex.length < 40) ex.push({ law: law.name, 도구생김: tb, 실제생김: born, 도구사라짐: tg, 실제사라짐: gone });
  // 들어오는 인용·특례: 표시한 관계의 출발 조문이 같은 시행예정 개정에서 함께 바뀌었나
  const flagged = changes.filter((x) => x.dir === "들어옴" && (x.type === "인용" || x.type === "특례") && x.fix);
  for (const x of changes) if (x.fix) st.고칠[x.fix] = (st.고칠[x.fix] ?? 0) + 1;
  const fl = new Set(flagged.map((x) => `${x.target}|${x.cur}`));
  for (const r of R.inCites) {
    st.들어옴.관계++;
    const hit = co.has(`${(r.other as { source_id?: string }).source_id}|${r.other.key}`);
    const lab = `${r.other.law}${r.other.jo === null ? "" : ` 제${r.other.jo}조${r.other.br ? "의" + r.other.br : ""}`}${r.other.title ? `(${r.other.title})` : ""}`;
    if (fl.has(`${lab}|${r.mine}`)) { st.들어옴.표시++; if (hit) st.들어옴.표시중함께개정++; } else if (hit) st.들어옴.표시아님중함께개정++;
  }
}
const out = { ...st, 초: (Date.now() - t0) / 1000 };
writeFileSync(new URL("verify/amend_law_report.json", ROOT), JSON.stringify({ ...out, 예: ex }, null, 1));
console.log(JSON.stringify(out, null, 1));
console.log(JSON.stringify(ex.slice(0, 12), null, 1));
