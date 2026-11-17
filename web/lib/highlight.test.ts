// 조문 본문 강조 규칙(법령 인용·조문 번호·위임·특례·차용 용어)을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { highlight, spans } from "./highlight.ts";

const pick = (t: string, terms: string[] = []) => spans(t, terms).map(([s, e]) => t.slice(s, e));

test("법령 이름과 뒤에 붙은 조문 번호를 한 덩어리로", () => {
  assert.deepEqual(pick("「개인정보 보호법」 제2조제1호에 따른 개인정보"), ["「개인정보 보호법」 제2조제1호"]);
  assert.deepEqual(pick("「민법」 제3조부터 제5조까지의 규정"), ["「민법」 제3조부터 제5조까지"]);
});

test("법령 이름 없는 조문 번호·위임·특례 문구", () => {
  assert.deepEqual(pick("제5조제1항에 따라 신고한 자"), ["제5조제1항"]);
  assert.deepEqual(pick("절차는 대통령령으로 정한다."), ["대통령령으로 정한다"]);
  assert.deepEqual(pick("세부 사항은 행정안전부령으로 정한다"), ["세부 사항은 행정안전부령으로 정한다".slice(7)]);
  assert.deepEqual(pick("제20조에도 불구하고 할 수 있다"), ["제20조에도 불구하고"]);
  assert.deepEqual(pick("제1항에도 불구하고 할 수 있다"), ["제1항에도 불구하고"]);
});

test("차용한 용어도 강조하고, 본문은 이스케이프한다", () => {
  assert.deepEqual(pick("불기소처분을 받은 경우", ["불기소처분"]), ["불기소처분"]);
  assert.equal(highlight("a<b 제1조", []), 'a&lt;b <mark class="hl">제1조</mark>');
});

test("본문 맨 앞의 자기 조문 머리는 강조하지 않는다", () => {
  assert.deepEqual(pick("제31조(보유기관의 의무) 제29조에 따라 열람한 자"), ["제29조"]);
});
