// 개정안 영향 분석(amendDiff.ts): 인용 생김·사라짐, 위임 문구 감소, 항 번호 어긋남, 개념차용 사라짐·후보·정의 변경을 작은 예로 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { amendDiff, makeTerms, type DbRel } from "./amendDiff.ts";
import { makeCatalog } from "./citeResolve.ts";

const cat = makeCatalog(
  [
    { source: "law", name: "가법", short: "", mst: "1", authority: "행정안전부" },
    { source: "law", name: "나법", short: "", mst: "2", authority: "법무부" },
    { source: "law", name: "형사소송법", short: "", mst: "3", authority: "법무부" },
  ],
  [["law", "1", ["000100", "000200", "000300"]], ["law", "2", ["000300", "000500"]], ["law", "3", ["024506", "025400"]]],
  [],
);
const law = { name: "가법", mst: "1", authority: "행정안전부" };
const articles = [
  { article_key: "000100", 본문: "제1조(목적) 이 법은 목적을 정한다." },
  { article_key: "000200", 본문: "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.\n③ 공소제기 또는 불송치결정이 있으면 통지한다." },
  { article_key: "000300", 본문: "제3조(기타) 제1조를 따른다." },
];
const other = (law: string, jo: number) => ({ source: "law", law, key: null, jo, br: null, title: null });
const base = { cat, source: "law", law, articles, key: "000200", outDeleg: [] as DbRel[], inCites: [] as DbRel[], outConcept: [] as DbRel[], inConcept: [] as DbRel[] };

test("나가는 인용: 바뀐 것만 생김·사라짐으로 나온다", () => {
  const text = "제2조(처리)\n① 장은 「나법」 제5조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.\n③ 공소제기 또는 불송치결정이 있으면 통지한다.";
  const { changes } = amendDiff({ ...base, text });
  const c = changes.filter((x) => x.type === "인용").map((x) => `${x.kind} ${x.target}`).sort();
  assert.deepEqual(c, ["사라짐 나법 제3조", "생김 나법 제5조"]);
});

test("본문을 그대로 두면 변화가 없다", () => {
  const { changes } = amendDiff({ ...base, text: articles[1].본문 });
  assert.deepEqual(changes, []);
});

test("위임 문구가 없어지면 하위 법령 조문이 사라짐으로, 새 위임 문구는 생김으로", () => {
  const outDeleg: DbRel[] = [{ id: 7, type: "위임", src_part: "제2항", dst_part: null, dst_text: "「가법 시행령」 제4조", evidence: "대통령령으로 정한다", other: other("가법 시행령", 4) }];
  const text = "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 행정안전부령으로 정한다.\n③ 공소제기 또는 불송치결정이 있으면 통지한다.";
  const { changes } = amendDiff({ ...base, outDeleg, text });
  const d = changes.filter((x) => x.type === "위임");
  assert.equal(d.find((x) => x.kind === "사라짐")?.rel_id, 7);
  assert.ok(d.some((x) => x.kind === "생김" && x.reason.includes("행정안전부령으로 정")));
});

test("가리키는 항이 개정안에 없으면 들어오는 인용을 점검으로", () => {
  const inCites: DbRel[] = [
    { id: 1, type: "인용", src_part: null, dst_part: "제3항", dst_text: "「가법」 제2조제3항", evidence: null, other: other("다법", 9) },
    { id: 2, type: "인용", src_part: null, dst_part: "제1항", dst_text: "「가법」 제2조제1항", evidence: null, other: other("라법", 1) },
  ];
  const text = "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.";
  const { changes } = amendDiff({ ...base, inCites, text });
  assert.deepEqual(changes.filter((x) => x.dir === "들어옴").map((x) => x.rel_id), [1]);
});

test("개념차용: 빠진 용어는 사라짐, 사전에 있는 새 용어는 후보, 정하던 용어의 문장이 바뀌면 점검", () => {
  const outConcept: DbRel[] = [{ id: 11, type: "개념차용", src_part: null, dst_part: null, dst_text: "불송치결정", evidence: null, other: other("형사소송법", 245) }];
  const inConcept: DbRel[] = [{ id: 21, type: "개념차용", src_part: null, dst_part: null, dst_text: "통지", evidence: null, other: other("마법", 2) }];
  const terms = makeTerms([{ t: "수사중지", rate: 0.6, dst: { law: "형사소송법", base: "형사소송법", key: "024506", jo: 245, br: 6, title: "수사중지" } }]);
  const text = "제2조(처리)\n① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.\n③ 공소제기 또는 수사중지가 있으면 7일 안에 통지한다.";
  const { changes } = amendDiff({ ...base, outConcept, inConcept, terms, text });
  const c = changes.filter((x) => x.type === "개념차용").map((x) => `${x.kind}|${x.dir}|${x.rel_id ?? x.target}`).sort();
  assert.deepEqual(c, ["사라짐|나감|11", "점검|들어옴|21", "후보|나감|형사소송법 제245조의6(수사중지)"]);
});
