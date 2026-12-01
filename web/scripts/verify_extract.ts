// 인용 추출기 전수 대조: data/parsed 조문에 citeExtract.ts를 돌려 Python 결과(data/verify/py_*.jsonl.gz)와 한 건씩 비교하고 불일치를 기록한다
// 실행: node scripts/verify_extract.ts [소스,소스] (web 폴더에서. 먼저 python pipeline/verify_extract_dump.py)
import { createReadStream, readFileSync, writeFileSync, existsSync } from "node:fs";
import { createGunzip, gunzipSync } from "node:zlib";
import { createInterface } from "node:readline";
import { buildAliases, extract, norm, type Article } from "../lib/citeExtract.ts";

const ROOT = new URL("../../data/", import.meta.url);
const FILES: [string, string][] = [["law", "law.jsonl.gz"], ["admrul", "admrul.jsonl.gz"], ["ordin", "ordin.jsonl.gz"], ["eflaw", "eflaw.jsonl.gz"]];
const sources = (process.argv[2] ?? "law,admrul,ordin,eflaw").split(",");
const EXAMPLES = 40; // 유형마다 남길 사례 수

const keys = new Set<string>(JSON.parse(readFileSync(new URL("verify/known.json", ROOT), "utf-8")));
const known = (name: string) => keys.has(norm(name));

// 별표(parse_tables 결과)를 조문 뒤에 붙인다(Python load_docs와 같게)
const tables = new Map<string, Article[]>();
for (const s of ["law", "admrul"]) {
  const u = new URL(`parsed/tables_${s}.jsonl.gz`, ROOT);
  if (!existsSync(u)) continue;
  for (const line of gunzipSync(readFileSync(u)).toString("utf-8").split("\n")) {
    if (!line) continue;
    const d = JSON.parse(line);
    tables.set(`${s}|${d.MST}`, d.tables);
  }
}

const lines = (u: URL) => createInterface({ input: createReadStream(u).pipe(createGunzip()), crlfDelay: Infinity })[Symbol.asyncIterator]();
const row = (c: ReturnType<typeof extract>[number]) =>
  [c.law, c.jo, c.branch, c.part, c.range_to, c.type, c.mutatis, c.level, c.start, c.text, c.inferred];
const FIELDS = ["law", "jo", "branch", "part", "range_to", "type", "mutatis", "level", "start", "text", "inferred"];

// 불일치 유형: 어느 칸이 다른지(개수 차이면 '개수')
function kind(py: unknown[][], ts: unknown[][]): string {
  if (py.length !== ts.length) return "개수";
  for (let i = 0; i < py.length; i++)
    for (let j = 0; j < FIELDS.length; j++)
      if (JSON.stringify(py[i][j]) !== JSON.stringify(ts[i][j])) return FIELDS[j];
  return "?";
}

const report: Record<string, unknown> = {};
const examples: unknown[] = [];
const t0 = Date.now();
for (const [source, fname] of FILES) {
  if (!sources.includes(source)) continue;
  const pyPath = new URL(`verify/py_${source}.jsonl.gz`, ROOT);
  if (!existsSync(pyPath)) { console.log(`${source}: Python 결과 없음, 건너뜀`); continue; }
  const src = lines(new URL(`parsed/${fname}`, ROOT)), py = lines(pyPath);
  const aliasSource = source === "eflaw" ? "law" : source;
  const st = { 문서: 0, 조문: 0, 인용: 0, 약칭불일치문서: 0, 불일치조문: 0, 유형: {} as Record<string, number> };
  const t = Date.now();
  for (;;) {
    const p = await py.next();
    if (p.done) break;
    const P = JSON.parse(p.value);
    let d;
    do { d = JSON.parse((await src.next()).value); } while (d.law.MST !== P.mst); // --limit 덤프면 앞부분만 있다
    const arts: Article[] = d.articles.concat(tables.get(`${source}|${d.law.MST}`) ?? []);
    const al = buildAliases(d.law.법령명, arts, known, aliasSource);
    st.문서++;
    const alTs = JSON.stringify([[...al.map], [...al.inferred].sort(), al.upper]);
    const alPy = JSON.stringify([P.al, P.inf, P.up]);
    if (alTs !== alPy) {
      st.약칭불일치문서++;
      st.유형["약칭"] = (st.유형["약칭"] ?? 0) + 1;
      if ((st.유형["약칭"] ?? 0) <= EXAMPLES) examples.push({ source, mst: P.mst, name: d.law.법령명, kind: "약칭", py: JSON.parse(alPy), ts: JSON.parse(alTs) });
    }
    for (let i = 0; i < arts.length; i++) {
      st.조문++;
      const ts = extract(arts[i].본문, al, known).map(row);
      const pyRows: unknown[][] = P.r[i] ?? [];
      st.인용 += pyRows.length;
      if (JSON.stringify(ts) !== JSON.stringify(pyRows)) {
        st.불일치조문++;
        const k = kind(pyRows, ts);
        st.유형[k] = (st.유형[k] ?? 0) + 1;
        if (st.유형[k] <= EXAMPLES)
          examples.push({ source, mst: P.mst, name: d.law.법령명, key: arts[i].article_key, kind: k, text: arts[i].본문.slice(0, 1500), py: pyRows, ts });
      }
    }
    if (st.문서 % 20000 === 0) console.log(`  ${source} ${st.문서.toLocaleString()}문서 ${(Date.now() - t) / 1000}초 불일치 ${st.불일치조문}`);
  }
  console.log(`${source}: 문서 ${st.문서.toLocaleString()} 조문 ${st.조문.toLocaleString()} 인용(Python) ${st.인용.toLocaleString()} ` +
    `불일치 조문 ${st.불일치조문} 약칭 불일치 문서 ${st.약칭불일치문서} ${(Date.now() - t) / 1000}초`, st.유형);
  report[source] = st;
}
writeFileSync(new URL("verify/ts_report.json", ROOT), JSON.stringify({ report, 초: (Date.now() - t0) / 1000 }, null, 1));
writeFileSync(new URL("verify/ts_mismatch.json", ROOT), JSON.stringify(examples, null, 1));
console.log(`끝 ${(Date.now() - t0) / 1000}초, 사례 ${examples.length}건 → data/verify/ts_mismatch.json`);
