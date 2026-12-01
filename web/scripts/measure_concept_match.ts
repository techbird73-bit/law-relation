// 개념차용 사전 맞추기 전수 측정: 법령·행정규칙 현행 조문 전부에 사전 맞추기를 돌려 AI가 찾은 개념차용(용어 쌍)과 비교한다. 거르기 설정(A 없음, B 일반 낱말 빼기, C B+약한 근거 빼기)별로 잰다
// 실행: node scripts/measure_concept_match.ts (web 폴더. 먼저 pipeline/build_concept_dict.py, verify_resolve_dump.py)
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createGunzip, gunzipSync } from "node:zlib";
import { createInterface } from "node:readline";
import { buildMatcher, maximal } from "../lib/termMatch.ts";
import { buildAliases, extract, norm } from "../lib/citeExtract.ts";

const ROOT = new URL("../../data/", import.meta.url);
type Dst = { id: number; law: string; base: string; key: string; jo: number; br: number; title: string; n: number; ev: string };
type Entry = { t: string; n: number; src_laws: number; low: number; dst: Dst[] };
const dict: Record<string, Entry> = JSON.parse(readFileSync(new URL("verify/concept_dict.json", ROOT), "utf-8"));
const terms = Object.keys(dict);
const m = buildMatcher(terms);
const WSG = /\s+/gu;
const baseLaw = (n: string) => n.replace(WSG, "").replace(/시행(령|규칙)$/u, "");

const C = JSON.parse(gunzipSync(readFileSync(new URL("verify/catalog.json.gz", ROOT))).toString("utf-8"));
const current = new Set<string>(C.keys.map((k: string[]) => `${k[0]}|${k[1]}`));
const names = new Set<string>(C.docs.flatMap((d: string[]) => [norm(d[1]), d[2] ? norm(d[2]) : ""]).filter(Boolean));
const known = (n: string) => names.has(norm(n));

const ai = new Map<string, Set<string>>(); // "source|mst|key" → 용어 열쇠
for (const [s, mst, key, k] of JSON.parse(gunzipSync(readFileSync(new URL("verify/concept_ai_pairs.json.gz", ROOT))).toString("utf-8"))) {
  const id = `${s}|${mst}|${key}`;
  if (!ai.has(id)) ai.set(id, new Set());
  ai.get(id)!.add(k);
}
const lines = (u: URL) => createInterface({ input: createReadStream(u).pipe(createGunzip()), crlfDelay: Infinity });

// 1. 일반성: 그 용어가 나오는 법령(법률·시행령·시행규칙) 수
const df = new Map<string, number>();
for await (const line of lines(new URL("parsed/law.jsonl.gz", ROOT))) {
  const d = JSON.parse(line);
  const seen = new Set<string>();
  for (const a of d.articles) for (const h of m.find(a.본문)) seen.add(h.term);
  for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
}
const key = (t: string) => t.replace(WSG, "");
console.log(`일반성 계산 끝, 용어 ${df.size.toLocaleString()}개가 법령 본문에 나옴`);

const CONFIGS: Record<string, (e: Entry, t: string) => boolean> = {
  A: () => true,
  B: (e, t) => (df.get(t) ?? 0) < 500 && e.dst.length < 6 && e.low < 0.5,
  C: (e, t) => (df.get(t) ?? 0) < 500 && e.dst.length < 6 && e.low < 0.5 && e.dst[0].ev !== "약",
};
// 차용률: 용어가 (제외 규칙 뒤) 나온 조문 중 AI도 개념차용으로 본 비율. 짝수 번째 문서에서 배우고 홀수 번째 문서에서 평가한다
const learn = new Map<string, [number, number]>(); // 용어 → [나옴, AI도 봄]
const held: { k: string; hit: boolean }[] = [];
const st: Record<string, { 사전: number; 겹침: number }> = Object.fromEntries(Object.keys(CONFIGS).map((c) => [c, { 사전: 0, 겹침: 0 }]));
let aiPairs = 0, aiLiteral = 0, arts = 0, docs = 0, aiOdd = 0;
const extras: Record<string, unknown[]> = { B: [], C: [] };
let rnd = 7;
const rand = () => ((rnd = (rnd * 1103515245 + 12345) % 2147483648) / 2147483648);

for (const [source, fname] of [["law", "law.jsonl.gz"], ["admrul", "admrul.jsonl.gz"]]) {
  for await (const line of lines(new URL(`parsed/${fname}`, ROOT))) {
    const d = JSON.parse(line);
    if (d.law.현행여부 === "N" || !current.has(`${source}|${d.law.MST}`)) continue;
    docs++;
    const self = baseLaw(d.law.법령명);
    const al = buildAliases(d.law.법령명, d.articles, known, source);
    for (const a of d.articles) {
      arts++;
      const id = `${source}|${d.law.MST}|${a.article_key}`;
      const want = ai.get(id) ?? new Set<string>();
      const body = a.본문.replace(WSG, "");
      aiPairs += want.size;
      if (docs % 2 === 1) aiOdd += want.size;
      for (const k of want) if (body.includes(k)) aiLiteral++;
      const cited = new Set(extract(a.본문, al, known).map((c) => (c.law ? baseLaw(c.law) : self)));
      const got = new Map<string, Entry>();
      for (const h of maximal(m.find(a.본문))) {
        const k = key(h.term), e = dict[k];
        const dst = e.dst[0];
        // 운영 규칙(concept_borrow.new_items)처럼: 자기 법령 체계 용어, 「그 법률」을 이미 적은 것, 이미 인용으로 이어진 법률은 뺀다
        if (dst.base === self || body.includes("「" + dst.base) || cited.has(dst.base)) continue;
        got.set(k, e);
      }
      for (const [k] of got) {
        const hit = want.has(k);
        if (docs % 2 === 0) { const v = learn.get(k) ?? [0, 0]; v[0]++; if (hit) v[1]++; learn.set(k, v); }
        else held.push({ k, hit });
      }
      for (const [c, f] of Object.entries(CONFIGS)) {
        for (const [k, e] of got) {
          if (!f(e, e.t)) continue;
          st[c].사전++;
          if (want.has(k)) st[c].겹침++;
          else if (c in extras && rand() < 0.002) extras[c].push({ src: `${d.law.법령명} ${a.article_key}`, term: e.t, dst: `${e.dst[0].law} 제${e.dst[0].jo}조${e.dst[0].br ? "의" + e.dst[0].br : ""}(${e.dst[0].title})`,
            ctx: a.본문.slice(Math.max(0, a.본문.indexOf(e.t.split(" ")[0]) - 50), a.본문.indexOf(e.t.split(" ")[0]) + 70).replace(WSG, " ") });
        }
      }
    }
  }
}
// 홀수 문서의 AI 쌍 수(재현율 분모)는 대략 절반으로 본다. 정확히 세려고 홀수 문서 AI 쌍을 따로 센다
const rate: Record<string, unknown> = {};
for (const th of [0.1, 0.2, 0.3, 0.5, 0.7]) for (const minN of [3, 10]) {
  let n = 0, hit = 0;
  for (const h of held) {
    const v = learn.get(h.k);
    if (!v || v[0] < minN || v[1] / v[0] < th) continue;
    n++; if (h.hit) hit++;
  }
  rate[`차용률≥${th}, 배운 횟수≥${minN}`] = { 사전: n, 겹침: hit, "AI와 일치율": +(hit / Math.max(1, n)).toFixed(4), "재현율(홀수 문서 AI 대비)": +(hit / Math.max(1, aiOdd)).toFixed(4) };
}
writeFileSync(new URL("verify/concept_borrow_rate.json", ROOT), JSON.stringify(Object.fromEntries([...learn].map(([k, v]) => [k, v])), null, 0));
const rep = {
  차용률: rate,
  문서: docs, 조문: arts, AI쌍: aiPairs, "AI 용어가 본문에 글자 그대로 있음": aiLiteral,
  설정: Object.fromEntries(Object.entries(st).map(([c, v]) => [c, { ...v, "재현율(AI 대비)": +(v.겹침 / aiPairs).toFixed(4), "AI에 없던 것": v.사전 - v.겹침 }])),
};
writeFileSync(new URL("verify/concept_match_report.json", ROOT), JSON.stringify(rep, null, 1));
writeFileSync(new URL("verify/concept_match_extra_sample.json", ROOT), JSON.stringify(extras, null, 1));
console.log(JSON.stringify(rep, null, 1));
