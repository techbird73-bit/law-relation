// 검색 결과를 체계로 묶고 소관부처 거르기·정렬하는 규칙을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSystems, isSort, type LawRow } from "./searchSort.ts";

const rows: LawRow[] = [
  { name: "가법", authority: "행정안전부", promulgated: "2020-01-01", effective: "2020-07-01" },
  { name: "다법 시행령", authority: "법무부", promulgated: "2024-05-01", effective: null },
  { name: "나법", authority: "법무부", promulgated: null, effective: null },
  { name: "가법 시행령", authority: "행정안전부", promulgated: "2025-01-01", effective: "2025-01-01" },
  { name: "다법", authority: "법무부", promulgated: "2010-03-01", effective: "2010-09-01" },
];
const names = (s: Parameters<typeof groupSystems>[1], org = "") => groupSystems(rows, s, org).map((h) => h.base);

test("체계로 묶고 날짜·소관부처는 법률 것을 쓴다", () => {
  const h = groupSystems(rows, "rel", "");
  assert.deepEqual(h.map((x) => x.base), ["가법", "다법", "나법"]);
  assert.deepEqual(h[0].members, ["가법", "가법 시행령"]);
  assert.equal(h[1].promulgated, "2010-03-01"); // 시행령이 먼저 나와도 법률 날짜
});

test("정렬과 소관부처 거르기", () => {
  assert.deepEqual(names("name"), ["가법", "나법", "다법"]);
  assert.deepEqual(names("name-desc"), ["다법", "나법", "가법"]);
  assert.deepEqual(names("prom"), ["가법", "다법", "나법"]); // 날짜 없는 나법은 맨 뒤
  assert.deepEqual(names("prom-asc"), ["다법", "가법", "나법"]);
  assert.deepEqual(names("eff-asc"), ["다법", "가법", "나법"]);
  assert.deepEqual(names("rel", "법무부"), ["다법", "나법"]);
  assert.equal(isSort("prom"), true);
  assert.equal(isSort("toString"), false);
});
