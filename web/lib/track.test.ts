// 이용 기록 다듬기(cleanEvent)가 정상 기록은 살리고 이상한 값은 버리는지 확인한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanEvent } from "./track.ts";

test("정상 기록은 그대로 살린다", () => {
  assert.deepEqual(cleanEvent({ kind: "search", target: " 주민등록 ", detail: { results: 12, scope: "행정안전부" } }),
    { kind: "search", target: "주민등록", detail: { results: 12, scope: "행정안전부" } });
  assert.deepEqual(cleanEvent({ kind: "card", target: "건축법" }), { kind: "card", target: "건축법", detail: {} });
});

test("기관만 고른 검색은 검색어가 비어도 받는다", () => {
  assert.equal(cleanEvent({ kind: "search", target: "", detail: { results: 3 } })?.target, "");
});

test("종류가 틀리거나 이름이 없으면 버린다", () => {
  assert.equal(cleanEvent({ kind: "delete", target: "x" }), null);
  assert.equal(cleanEvent({ kind: "graph", target: "  " }), null);
  assert.equal(cleanEvent({ kind: "card" }), null);
  assert.equal(cleanEvent(null), null);
  assert.equal(cleanEvent("search"), null);
});

test("너무 긴 값은 자르고 이상한 세부 값은 뺀다", () => {
  const e = cleanEvent({
    kind: "graph", target: "가".repeat(500),
    detail: { doc: "admrul:1".padEnd(300, "x"), bad: { a: 1 }, nan: NaN, arr: [1], ["k".repeat(30)]: 1 },
  })!;
  assert.equal(e.target.length, 200);
  assert.deepEqual(Object.keys(e.detail), ["doc"]);
  assert.equal((e.detail.doc as string).length, 100);
});
