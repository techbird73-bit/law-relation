// 낱말 단위 비교(textDiff.ts): 지움·넣음·바꿈과, 조각을 이으면 원문·개정안이 그대로 나오는지 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { textDiff, type Piece } from "./textDiff.ts";

const side = (ps: Piece[], drop: "-" | "+") => ps.filter((p) => p.op !== drop).map((p) => p.s).join("");
const show = (ps: Piece[]) => ps.map((p) => (p.op === "=" ? p.s : `[${p.op}${p.s}]`)).join("");

test("같으면 조각 하나", () => {
  assert.deepEqual(textDiff("제1조(목적) 이 법은", "제1조(목적) 이 법은"), [{ op: "=", s: "제1조(목적) 이 법은" }]);
});

test("낱말 하나 지움과 바꿈", () => {
  const a = "입건을 하지 아니하거나 불송치결정ㆍ불기소처분을 한 날", b = "입건을 하지 아니하거나 불기소처분을 한 날";
  assert.equal(show(textDiff(a, b)), "입건을 하지 아니하거나 [-불송치결정ㆍ]불기소처분을 한 날");
  assert.equal(show(textDiff("대통령령으로 정한다", "행정안전부령으로 정한다")), "[-대통령][+행정안전부]령으로 정한다");
  assert.equal(show(textDiff("가나 비슷 다", "가나 전혀 다")), "가나 [-비슷][+전혀] 다"); // 겹치는 글자가 없으면 낱말째
});

test("조각을 이으면 양쪽 본문이 그대로 나온다", () => {
  const a = "① 장은 「나법」 제3조에 따라 처리한다.\n② 제1항의 절차는 대통령령으로 정한다.\n③ 삭제";
  const b = "① 장은 「나법」 제5조 및 제7조에 따라 처리한다.\n② 제1항의 절차는 정한다.";
  const d = textDiff(a, b);
  assert.equal(side(d, "+"), a);
  assert.equal(side(d, "-"), b);
});

test("조사가 붙어 낱말이 합쳐져도 지운 부분만 표시", () => {
  const a = "제19조제1호ㆍ제23조제1호 및 제24조제1항제1호에 따른 동의", b = "제19조제1호ㆍ제23조제1호에 따른 동의";
  assert.equal(show(textDiff(a, b)), "제19조제1호ㆍ제23조제1호[- 및 제24조제1항제1호]에 따른 동의");
});

test("빈 개정안이면 전부 지움", () => {
  assert.deepEqual(textDiff("제2조 삭제", ""), [{ op: "-", s: "제2조 삭제" }]);
});
