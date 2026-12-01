// 인용 대상 찾기 전수 대조: 운영 DB 문서 목록(data/verify/catalog.json.gz)으로 citeResolve.ts를 돌려 Python build() 결과(pyrel_*.jsonl.gz)와 한 행씩 비교한다
// 실행: node scripts/verify_resolve.ts [소스,소스] (web 폴더에서. 먼저 python pipeline/verify_resolve_dump.py)
import { createReadStream, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createGunzip, gunzipSync } from "node:zlib";
import { createInterface } from "node:readline";
import { buildRows, makeCatalog, type Row, type StructArticle } from "../lib/citeResolve.ts";

const ROOT = new URL("../../data/", import.meta.url);
const FILES: [string, string][] = [["law", "law.jsonl.gz"], ["admrul", "admrul.jsonl.gz"], ["ordin", "ordin.jsonl.gz"]];
const sources = (process.argv[2] ?? "law,admrul,ordin").split(",");
const EXAMPLES = 40;
const FIELDS = ["src", "type", "scope", "granularity", "mutatis", "src_part", "dst_part", "dst_text", "dst_note", "evidence", "dst", "dst_key"] as const;

const C = JSON.parse(gunzipSync(readFileSync(new URL("verify/catalog.json.gz", ROOT))).toString("utf-8"));
const cat = makeCatalog(C.docs.map(([source, name, short, mst, authority]: string[]) => ({ source, name, short, mst, authority })), C.keys, C.renamed);
const tables = new Map<string, StructArticle[]>();
for (const s of ["law", "admrul"]) {
  for (const line of gunzipSync(readFileSync(new URL(`parsed/tables_${s}.jsonl.gz`, ROOT))).toString("utf-8").split("\n")) {
    if (!line) continue;
    const d = JSON.parse(line);
    tables.set(`${s}|${d.MST}`, d.tables);
  }
}
const lines = (u: URL) => createInterface({ input: createReadStream(u).pipe(createGunzip()), crlfDelay: Infinity })[Symbol.asyncIterator]();
const canon = (r: Row | Record<string, unknown>) => JSON.stringify(FIELDS.map((f) => (r as Record<string, unknown>)[f] ?? null));

const report: Record<string, unknown> = {};
const examples: unknown[] = [];
const t0 = Date.now();
for (const [source, fname] of FILES) {
  if (!sources.includes(source)) continue;
  const pyPath = new URL(`verify/pyrel_${source}.jsonl.gz`, ROOT);
  if (!existsSync(pyPath)) { console.log(`${source}: Python 결과 없음`); continue; }
  const py = lines(pyPath);
  const st = { 문서: 0, 관계TS: 0, 관계Python: 0, 불일치문서: 0, 유형: {} as Record<string, number> };
  const t = Date.now();
  let pending: Record<string, unknown> | null = null; // Python 쪽에서 미리 읽은 다음 문서의 첫 행
  for await (const line of createInterface({ input: createReadStream(new URL(`parsed/${fname}`, ROOT)).pipe(createGunzip()), crlfDelay: Infinity })) {
    const d = JSON.parse(line);
    const law = d.law;
    if (law.현행여부 === "N" || !cat.keys.has(`${source}|${law.MST}`)) continue;
    const arts: StructArticle[] = d.articles.concat(tables.get(`${source}|${law.MST}`) ?? []);
    const ts = buildRows(cat, source, { name: law.법령명, mst: law.MST, authority: law.소관부처 ?? "" }, arts);
    // Python 행 중 이 문서 몫(src MST가 같은 연속 행)
    const pyRows: Record<string, unknown>[] = [];
    for (;;) {
      let row: Record<string, unknown> | null = pending;
      if (!row) { const n = await py.next(); if (n.done) break; row = JSON.parse(n.value) as Record<string, unknown>; }
      if ((row!.src as string[])[1] !== law.MST) { pending = row; break; }
      pyRows.push(row!); pending = null;
    }
    st.문서++; st.관계TS += ts.length; st.관계Python += pyRows.length;
    const a = ts.map(canon), b = pyRows.map(canon);
    if (a.join("\n") !== b.join("\n")) {
      st.불일치문서++;
      let k = "개수";
      if (a.length === b.length) {
        const i = a.findIndex((x, j) => x !== b[j]);
        const ra = JSON.parse(a[i]), rb = JSON.parse(b[i]);
        k = FIELDS[FIELDS.findIndex((_, j) => JSON.stringify(ra[j]) !== JSON.stringify(rb[j]))];
      }
      st.유형[k] = (st.유형[k] ?? 0) + 1;
      if (st.유형[k] <= EXAMPLES) {
        const i = a.findIndex((x, j) => x !== b[j]);
        examples.push({ source, mst: law.MST, name: law.법령명, kind: k, at: i, ts: ts.slice(Math.max(0, i - 1), i + 3), py: pyRows.slice(Math.max(0, i - 1), i + 3) });
      }
    }
    if (st.문서 % 20000 === 0) console.log(`  ${source} ${st.문서.toLocaleString()}문서 ${(Date.now() - t) / 1000}초 불일치 ${st.불일치문서}`);
  }
  console.log(`${source}: 문서 ${st.문서.toLocaleString()} 관계 TS ${st.관계TS.toLocaleString()} Python ${st.관계Python.toLocaleString()} ` +
    `불일치 문서 ${st.불일치문서} ${(Date.now() - t) / 1000}초`, st.유형);
  report[source] = st;
}
writeFileSync(new URL("verify/ts_resolve_report.json", ROOT), JSON.stringify({ report, 초: (Date.now() - t0) / 1000 }, null, 1));
writeFileSync(new URL("verify/ts_resolve_mismatch.json", ROOT), JSON.stringify(examples, null, 1));
console.log(`끝 ${(Date.now() - t0) / 1000}초, 사례 ${examples.length}건`);
