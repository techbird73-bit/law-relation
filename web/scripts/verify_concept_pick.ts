// 개념차용 '정하는 조문' 고르기 TS 이식 대조: pipeline/verify_concept_pick_dump.py가 Python 규칙으로 고른 조문과 conceptScore.ts가 고른 조문을 한 쌍씩 비교한다
// 실행: node --env-file=../.env scripts/verify_concept_pick.ts (web 폴더)
import { readFileSync } from "node:fs";
import pg from "pg";
import { makeResolver, pickDefining, scoreArticle, stems } from "../lib/conceptScore.ts";

const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL, max: 2, ssl: { rejectUnauthorized: false } });
const q = async <T,>(sql: string, params: unknown[]) => (await pool.query(sql, params)).rows as T[];
// 운영과 같게 제목 시작 찾기에 2.5초 제한(넘으면 '없음')
const slow = async <T,>(sql: string, params: unknown[]) => { const c = await pool.connect();
  try { await c.query("set statement_timeout = 2500"); return (await c.query(sql, params)).rows as T[]; } finally { await c.query("reset statement_timeout").catch(() => {}); c.release(); } };
const res = makeResolver(q, slow);
const cases: { term: string; law: string; pick: number[]; scores: number[] }[] =
  JSON.parse(readFileSync(new URL("../../data/verify/concept_pick_py.json", import.meta.url), "utf-8"));
let same = 0;
const bad: unknown[] = [];
let k = 0;
for (const c of cases) {
  if (++k % 20 === 0) console.log(`  ${k}/${cases.length} 같음 ${same}`);
  const t0 = Date.now();
  if (process.env.TRACE) console.log(`  시작 ${k} ${c.term} / ${c.law}`);
  const arts = await res.system(c.law);
  const picked = pickDefining(arts, c.term, null);
  let ids = picked.map((a) => a.id);
  if (!ids.length) { const t = await res.titleStart(stems(c.term)[0]); ids = t ? [t.id] : []; }
  if (Date.now() - t0 > 5000) console.log(`  느림 ${k} ${c.term} / ${c.law} ${Date.now() - t0}ms`);
  const ok = JSON.stringify(ids) === JSON.stringify(c.pick);
  if (ok) same++; else bad.push({ term: c.term, law: c.law, ts: ids, py: c.pick, tsScores: picked.map((a) => scoreArticle(stems(c.term), a.title, a.content)), pyScores: c.scores });
}
console.log(`같음 ${same}/${cases.length}`);
if (bad.length) console.log(JSON.stringify(bad.slice(0, 10), null, 1));
await pool.end();
