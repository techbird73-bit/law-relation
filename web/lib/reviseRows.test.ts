// 정비 화면의 거르기·묶기·강조 함수 시험
import assert from "node:assert/strict";
import { test } from "node:test";
import { filterRefs, groupDocs, oldNameCounts, splitContext, type RefRow } from "./reviseRows.ts";

const ref = (o: Partial<RefRow>): RefRow => ({
  source: "ordin", source_id: "1", name: "가 조례", kind: "조례", authority: "가시", promulgated: "2025-01-01", article_key: "000100", jo: 1, branch: 0,
  title: "목적", old_name: "옛법", new_name: "새법", renamed: "2024-01-01", after: false, context: "이 「옛법」에 따라", ...o,
});

test("종류·옛 이름·개정하고도 남은 것으로 거른다", () => {
  const rows = [ref({}), ref({ source: "law", after: true }), ref({ old_name: "저출산ㆍ고령사회 기본법" })];
  assert.equal(filterRefs(rows, { src: "", old: "", only: false }).length, 3);
  assert.equal(filterRefs(rows, { src: "law", old: "", only: false }).length, 1);
  assert.equal(filterRefs(rows, { src: "", old: "저출산·고령사회기본법", only: false }).length, 1);
  assert.equal(filterRefs(rows, { src: "", old: "", only: true })[0].source, "law");
});

test("개정하고도 남은 문서, 많이 남은 문서 순으로 묶는다", () => {
  const docs = groupDocs([ref({ source_id: "1", name: "나" }), ref({ source_id: "2", name: "다" }), ref({ source_id: "2", name: "다" }),
    ref({ source_id: "3", name: "라", after: true }), ref({ source_id: "4", name: "가" })]);
  assert.deepEqual(docs.map((d) => d.name), ["라", "다", "가", "나"]);
  assert.equal(docs[1].refs.length, 2);
});

test("같은 번호라도 문서 종류가 다르면 다른 문서다", () => {
  assert.equal(groupDocs([ref({ source: "law" }), ref({ source: "ordin" })]).length, 2);
});

test("띄어쓰기만 다른 옛 이름은 하나로 센다", () => {
  assert.deepEqual(oldNameCounts([ref({ old_name: "가 법" }), ref({ old_name: "가법" }), ref({})]), [["가 법", 2], ["옛법", 1]]);
});

test("앞뒤 원문에서 옛 이름을 찾아 나눈다", () => {
  assert.deepEqual(splitContext("「다른법」과 「옛 법」 제3조", "옛법"), ["「다른법」과 ", "「옛 법」", " 제3조"]);
  assert.deepEqual(splitContext("이름 없음", "옛법"), ["이름 없음", "", ""]);
});
