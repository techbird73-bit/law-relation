// 연관법령카드 행 만들기 규칙(같은 상대 묶기·자치법규 접기·정렬·시트 이름)을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardRows, relationLabel, sheetName, type RelRow } from "./cardRows.ts";

const rel = (p: Partial<RelRow>): RelRow => ({
  article_key: "000300", jo: 3, branch: 0, title: "정의", is_addendum: false, type: "인용", scope: "외부", dst_text: null,
  note: null, necessity: null, incoming: false, o_name: "가법", o_source: "law", o_authority: "행정안전부", o_jo: 2, o_branch: 0,
  o_part: null, o_key: "000200", ...p,
});

test("연관유형 이름", () => {
  assert.equal(relationLabel("위임", "외부", true, null), "상위 위임");
  assert.equal(relationLabel("유사제도", "외부", false, "상"), "유사제도(상)");
  assert.equal(relationLabel("개념차용", "외부", true, null), "개념차용됨");
  assert.equal(relationLabel("인용", "외부", true, null), "피인용");
});

test("같은 상대는 한 줄로 묶고 항을 모으며, 자치법규는 조문마다 접는다", () => {
  const [main, ordin] = cardRows([
    rel({ o_part: "제1항" }),
    rel({ type: "위임", o_part: "제2항" }),
    rel({ article_key: "000100", jo: 1, title: "목적", type: "유사제도", necessity: "중", o_name: "나법 시행령", o_jo: 7, o_key: "000700" }),
    rel({ o_name: "서울특별시 조례", o_source: "ordin", o_authority: "서울특별시", o_jo: 1, o_key: "000100" }),
    rel({ o_name: "부산광역시 조례", o_source: "ordin", o_authority: "부산광역시", o_jo: 1, o_key: "000100" }),
    rel({ o_name: null, dst_text: "「없는법」 제9조", note: "미수록", o_key: null, o_jo: null }),
  ], true);
  assert.deepEqual(main.map((r) => r.slice(1)), [
    ["제1조", "목적", "나법 시행령 제7조", "유사제도(중)", "행정안전부"],
    ["제3조", "정의", "가법 제2조(제1항, 제2항)", "위임·인용", "행정안전부"],
    ["제3조", "정의", "「없는법」 제9조 ※미수록", "인용", "행정안전부"],
    ["제3조", "정의", "자치법규 2건 ('자치법규' 시트)", "자치법규", "2개 지자체"],
  ]);
  assert.equal(ordin.length, 2);
});

test("시트 이름은 31자, 길면 약칭", () => {
  assert.equal(sheetName("주민등록법 시행령", null, 3), "3.주민등록법 시행령");
  assert.equal(sheetName("가".repeat(40), "가법", 2), "2.가법");
  assert.equal(sheetName("가".repeat(40), null, 4), "4.시행규칙");
});
