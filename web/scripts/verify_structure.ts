// 항·호 구조 추정 전수 대조: 모든 파싱 조문에서 인용이 나온 위치마다, 원본 XML 구조로 구한 '몇 항 몇 호'와 본문 줄 머리로 추정한 구조(inferStructure)로 구한 값을 비교한다
// 실행: node scripts/verify_structure.ts (web 폴더)
import { createReadStream, writeFileSync } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { buildAliases, extract } from "../lib/citeExtract.ts";
import { inferStructure, srcPart } from "../lib/citeResolve.ts";

const ROOT = new URL("../../data/", import.meta.url);
const ex: unknown[] = [];
const kinds: Record<string, number> = {};
const other: unknown[] = [];
const tot = { 위치: 0, 같음: 0, 다름: 0, 조문: 0, 다른조문: 0 };
for (const [source, fname] of [["law", "law.jsonl.gz"], ["admrul", "admrul.jsonl.gz"], ["ordin", "ordin.jsonl.gz"], ["eflaw", "eflaw.jsonl.gz"]]) {
  const st = { 위치: 0, 다름: 0 };
  for await (const line of createInterface({ input: createReadStream(new URL(`parsed/${fname}`, ROOT)).pipe(createGunzip()), crlfDelay: Infinity })) {
    const d = JSON.parse(line);
    const al = buildAliases(d.law.법령명, d.articles, null, source === "eflaw" ? "law" : source);
    for (const a of d.articles) {
      const cs = extract(a.본문, al, null);
      if (!cs.length) continue;
      tot.조문++;
      const inferred = { ...a, 구조: inferStructure(a.본문) };
      let bad = false;
      for (const c of cs) {
        const x = srcPart(a, c.start), y = srcPart(inferred, c.start);
        st.위치++; tot.위치++;
        if (x === y) tot.같음++;
        else {
          st.다름++; tot.다름++; bad = true;
          const cat = y.replace(/의[0-9]+호/u, "호") === x ? "XML이 호 가지번호(1의2)를 빠뜨림" : x === "" ? "XML 구조 없음(조문 아닌 문서 등)" : "그 밖";
          kinds[`${source}|${cat}`] = (kinds[`${source}|${cat}`] ?? 0) + 1;
          if (cat === "그 밖" && other.length < 30) other.push({ source, name: d.law.법령명, key: a.article_key, xml: x, inferred: y, text: a.본문.slice(0, 500) });
          if (ex.filter((e: any) => e.source === source).length < 25) ex.push({ source, name: d.law.법령명, key: a.article_key, at: c.start, xml: x, inferred: y, text: a.본문.slice(0, 600) });
        }
      }
      if (bad) tot.다른조문++;
    }
  }
  console.log(source, st);
}
writeFileSync(new URL("verify/structure_mismatch.json", ROOT), JSON.stringify(ex, null, 1));
console.log(tot, kinds);
writeFileSync(new URL("verify/structure_other.json", ROOT), JSON.stringify(other, null, 1));
