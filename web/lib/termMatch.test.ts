// 용어 맞추기(termMatch.ts): 띄어쓰기 무시, 원래 위치, 겹치는 용어, 긴 맞춤 우선을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMatcher, maximal } from "./termMatch.ts";

test("띄어쓰기를 무시하고 원래 위치를 돌려준다", () => {
  const m = buildMatcher(["공소 제기", "불송치결정"]);
  const text = "검사의 공소제기 또는 사법경찰관의 불송치 결정이 있는 경우";
  const hits = m.find(text);
  assert.deepEqual(hits.map((h) => [h.term, text.slice(h.start, h.end)]), [["공소 제기", "공소제기"], ["불송치결정", "불송치 결정"]]);
});

test("겹치는 용어를 모두 찾고, maximal은 긴 것만 남긴다", () => {
  const m = buildMatcher(["공단", "한국산업인력공단", "인력"]);
  const text = "한국산업인력공단은";
  const all = m.find(text).map((h) => h.term).sort();
  assert.deepEqual(all, ["공단", "인력", "한국산업인력공단"]);
  assert.deepEqual(maximal(m.find(text)).map((h) => h.term), ["한국산업인력공단"]);
});

test("실패 연결로 접두가 겹쳐도 찾는다", () => {
  const m = buildMatcher(["abcd", "bce", "c"]);
  assert.deepEqual(m.find("xabcex").map((h) => h.term).sort(), ["bce", "c"]);
});

test("같은 용어가 여러 번 나오면 모두 찾는다", () => {
  const m = buildMatcher(["압수"]);
  assert.equal(m.find("압수한 물건과 압수 조서").length, 2);
});
