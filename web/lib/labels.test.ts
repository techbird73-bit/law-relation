// 조문 번호 표시·관계 종류 이름·체계 이름 규칙이 Python(export_graph.py)과 같은지 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseName, joLabel, relationKind, systemNames, tableLabel } from "./labels.ts";

test("조문 번호와 별표 표시", () => {
  assert.equal(joLabel(7, 0, "000700"), "제7조");
  assert.equal(joLabel(7, 2, "000702"), "제7조의2");
  assert.equal(joLabel(null, 0, ""), "전문");
  assert.equal(tableLabel("tbl:별표:000102"), "[별표 1의2]");
  assert.equal(joLabel(null, 0, "tbl:서식:000300"), "[서식 3]");
});

test("관계 종류는 이 조문 쪽에서 본 이름", () => {
  assert.equal(relationKind("인용", "외부", false), "인용");
  assert.equal(relationKind("인용", "외부", true), "피인용");
  assert.equal(relationKind("인용", "내부", true), "내부 피인용");
  assert.equal(relationKind("위임", null, true), "상위 위임");
  assert.equal(relationKind("특례", null, false), "특례(예외를 둠)");
  assert.equal(relationKind("유사제도", null, true), "유사제도");
  assert.equal(relationKind("개념차용", "외부", false), "개념차용");
  assert.equal(relationKind("개념차용", "외부", true), "개념차용됨");
});

test("시행령·시행규칙 이름으로 체계를 묶는다", () => {
  assert.equal(baseName("주민등록법 시행령"), "주민등록법");
  assert.equal(baseName("주민등록법 시행규칙"), "주민등록법");
  assert.deepEqual(systemNames("주민등록법 시행령"), ["주민등록법", "주민등록법 시행령", "주민등록법 시행규칙"]);
});
