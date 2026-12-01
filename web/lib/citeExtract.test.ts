// 인용 추출기(citeExtract.ts)가 Python parse_citations.py와 같은 결과를 내는지, 유형별 고정 사례(fixtures/cite_cases.json)로 검사한다
// 사례는 pipeline/make_cite_fixtures.py가 전수 덤프에서 고른다. 전수 대조는 scripts/verify_extract.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAliases, extract, norm } from "./citeExtract.ts";

type Case = { kind: string; source: string; name: string; articles: { article_key: string; 본문: string }[];
  target: number; known: string[]; expected: unknown[][] };
const cases: Case[] = JSON.parse(readFileSync(new URL("./fixtures/cite_cases.json", import.meta.url), "utf-8"));

test("고정 사례가 유형마다 있다", () => {
  const kinds = new Set(cases.map((c) => c.kind));
  assert.ok(kinds.size >= 15, `유형 ${kinds.size}개`);
});

for (const c of cases) {
  test(`${c.kind}: ${c.name}`, () => {
    const names = new Set(c.known);
    const known = (n: string) => names.has(norm(n));
    const al = buildAliases(c.name, c.articles, known, c.source);
    const got = extract(c.articles[c.target].본문, al, known).map((x) =>
      [x.law, x.jo, x.branch, x.part, x.range_to, x.type, x.mutatis, x.level, x.start, x.text, x.inferred]);
    assert.deepEqual(got, c.expected);
  });
}

test("전각 숫자 조 번호도 숫자로 읽는다", () => {
  const al = buildAliases("가법", [], null, "law");
  const [c] = extract("「나법」 제１２조의３에 따른다.", al, null);
  assert.equal(c.jo, 12);
  assert.equal(c.branch, 3);
});
