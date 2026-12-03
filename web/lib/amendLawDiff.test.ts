// 법령 전체 개정안 관계 분석(amendLawDiff.ts): 조문 이동·삭제·신설에 따른 번호 고침·근거 상실·점검과 나가는 인용 변화를 작은 예로 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { amendLawDiff, type LawInput, type MyRel, type Pair } from "./amendLawDiff.ts";
import { makeCatalog } from "./citeResolve.ts";

const cat = makeCatalog(
  [
    { source: "law", name: "가법", short: "", mst: "1", authority: "행정안전부" },
    { source: "law", name: "나법", short: "", mst: "2", authority: "법무부" },
  ],
  [["law", "1", ["000100", "000200", "000300"]], ["law", "2", ["000300", "000500"]]],
  [],
);
const law = { name: "가법", mst: "1", authority: "행정안전부" };
const articles = [
  { article_key: "000100", 본문: "제1조(목적) 이 법은 목적을 정한다." },
  { article_key: "000200", 본문: "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.\n③ 결과를 통지한다." },
  { article_key: "000300", 본문: "제3조(기타) 제1조를 따른다." },
];
const other = (law: string, jo: number) => ({ source: "law", law, key: null, jo, br: null, title: null });
const inCite = (id: number, mine: string, part: string | null, text: string): MyRel =>
  ({ id, type: "인용", src_part: null, dst_part: part, dst_text: text, evidence: null, other: other("다법", id), mine, lid: 90 + id });
const deleg: MyRel = { id: 7, type: "위임", src_part: "제2항", dst_part: null, dst_text: "", evidence: "대통령령으로 정한다", other: other("가법 시행령", 4), mine: "000200" };
const keepAll: Pair[] = articles.map((a) => ({ old: a.article_key, neu: a.article_key, text: null }));
const run = (pairs: Pair[], extra: Partial<LawInput> = {}) =>
  amendLawDiff({ cat, source: "law", law, articles, pairs, outDeleg: [deleg], inDeleg: [], inCites: [], outConcept: [], inConcept: [], ...extra }).changes;
const show = (cs: ReturnType<typeof run>) => cs.map((c) => `${c.fix ?? c.kind} ${c.type} ${c.dir} ${c.target}`).sort();

test("모두 그대로면 변화가 없다", () => {
  assert.deepEqual(run(keepAll, { inCites: [inCite(1, "000200", null, "「가법」 제2조")] }), []);
});

test("새 조문을 끼워 번호를 밀면: 들어오는 인용은 번호 고침, 번호를 함께 고친 내부 인용과 옮긴 조문의 나가는 관계는 그대로", () => {
  const pairs: Pair[] = [
    { old: "000100", neu: "000100", text: null },
    { old: null, neu: "000200", text: "제2조(신설) 「나법」 제5조를 따른다." },
    { old: "000200", neu: "000300", text: null },
    { old: "000300", neu: "000400", text: null },
  ];
  const cs = run(pairs, { inCites: [inCite(1, "000200", "제2항", "「가법」 제2조제2항")] });
  assert.deepEqual(show(cs), ["번호 고침 인용 들어옴 다법 제1조", "생김 인용 나감 나법 제5조"]);
  const fix = cs.find((c) => c.fix)!;
  assert.equal(fix.reason, '현행 제2조 → 개정안 제3조 — 표기 "「가법」 제2조제2항"');
  assert.equal(fix.lid, 91);
});

test("본문이 옛 번호를 그대로 두면 이 법령 안에서도 번호 고침", () => {
  const pairs: Pair[] = [{ old: "000100", neu: "000900", text: null }, { old: "000200", neu: "000200", text: null }, { old: "000300", neu: "000300", text: null }];
  const cs = run(pairs);
  assert.deepEqual(show(cs), ["번호 고침 인용 나감 가법 제3조"]);
  assert.match(cs[0].reason, /"제1조" 표기가 옛 번호 그대로.*개정안 제9조\(으\)로 옮겨졌고, 이 표기는 이제 개정안에 없는 조문을 가리킴/);
  assert.equal(cs[0].cur, "000300");
});

test("조문을 지우면: 들어오는 인용·하위 법령 위임은 근거 상실, 나가는 인용은 사라짐, 그 조문을 가리키던 내부 인용도 근거 상실", () => {
  const pairs: Pair[] = [{ old: "000100", neu: null, text: null }, { old: "000200", neu: null, text: null }, { old: "000300", neu: "000300", text: null }];
  const cs = run(pairs, { inCites: [inCite(1, "000200", null, "「가법」 제2조")] });
  assert.deepEqual(show(cs), ["근거 상실 위임 나감 가법 시행령 제4조", "근거 상실 인용 나감 가법 제3조", "근거 상실 인용 들어옴 다법 제1조", "사라짐 인용 나감 나법 제3조"]);
});

test("본문을 고쳐 가리키던 항이 없어지면 점검, 위임 문구가 없어지면 근거 상실(조문 단위 판정 그대로)", () => {
  const pairs = keepAll.map((p) => (p.old === "000200" ? { ...p, text: "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 결과를 통지한다." } : p));
  const cs = run(pairs, { inCites: [inCite(1, "000200", "제3항", "「가법」 제2조제3항"), inCite(2, "000200", "제1항", "「가법」 제2조제1항")] });
  assert.deepEqual(show(cs), ["근거 상실 위임 나감 가법 시행령 제4조", "점검 인용 들어옴 다법 제1조"]);
});
