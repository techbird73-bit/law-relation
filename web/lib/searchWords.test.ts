// 검색어를 단어별 패턴과 SQL 조건으로 바꾸는 규칙을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { hitCount, nameExpr, wordPatterns } from "./searchWords.ts";

test("띄어 쓴 단어마다 패턴을 만들고 겹치는 단어는 한 번만 쓴다", () => {
  assert.deepEqual(wordPatterns("  서울  주차장 조례 "), ["%서울%", "%주차장%", "%조례%"]);
  assert.deepEqual(wordPatterns("조례 조례"), ["%조례%"]);
  assert.deepEqual(wordPatterns(" "), []);
  assert.equal(wordPatterns("가 나 다 라 마 바 사 아 자 차").length, 8);
});

test("LIKE 특수문자는 글자 그대로, 가운뎃점은 아무 글자 하나로 바꾼다", () => {
  assert.deepEqual(wordPatterns("100%_\\"), ["%100\\%\\_\\\\%"]);
  assert.deepEqual(wordPatterns("표시·광고"), ["%표시_광고%"]);
  assert.deepEqual(wordPatterns("표시ㆍ광고"), ["%표시_광고%"]);
  assert.deepEqual(wordPatterns("표시 · 광고"), ["%표시%", "%광고%"]); // 점만 있는 단어는 뺀다
});

test("영문이 든 검색어일 때만 소문자로 바꿔 견준다", () => {
  assert.deepEqual(wordPatterns("AI 기본"), ["%ai%", "%기본%"]);
  assert.equal(nameExpr("name", ["%ai%"]), 'lower(replace(name, \' \', \'\') collate "C")');
  assert.equal(nameExpr("name", ["%주민%"]), "replace(name, ' ', '')");
});

test("맞은 단어 수 식은 단어마다 한 항씩 만든다", () => {
  assert.equal(hitCount("nm", "$1", 2), "(nm like ($1::text[])[1])::int + (nm like ($1::text[])[2])::int");
});
