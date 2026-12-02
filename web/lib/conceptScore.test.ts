// 개념차용 정하는 조문 추정(conceptScore.ts): 줄기·점수·합성어 나누기·조문 고르기를 작은 예로 검사한다(Python concept_borrow와 같은 규칙, 실데이터 200쌍 대조는 scripts/verify_concept_pick.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { baseName, candidates, parts, pickDefining, scoreArticle, stems, type SysArt } from "./conceptScore.ts";

const art = (id: number, title: string, content: string): SysArt => ({ id, lawId: 1, law: "형사소송법", authority: "법무부", key: String(id), jo: id, br: 0, title, content });

test("줄기와 합성어 나누기", () => {
  assert.deepEqual(stems("불송치 결정"), ["불송치결정", "불송치"]);
  assert.deepEqual(stems("공소제기"), ["공소제기"]);
  assert.deepEqual(parts("공소제기"), ["공소", "제기"]);
  assert.deepEqual(parts("불송치결정"), []);
  assert.equal(baseName("「형사소송법 시행령」"), "형사소송법");
});

test("정의·제목 시작이 본문 등장보다 높다", () => {
  const st = stems("불송치결정");
  const def = scoreArticle(st, "정의", '"불송치결정"이란 수사를 마친 뒤 송치하지 아니하는 결정을 말한다.');
  const title = scoreArticle(st, "불송치결정의 통지", "불송치결정을 한 때에는 통지한다.");
  const body = scoreArticle(st, "기록", "불송치결정 기록을 보관한다.");
  assert.ok(def > body && title > body, `${def} ${title} ${body}`);
  assert.equal(scoreArticle(st, "목적", "이 법은 형사절차를 정한다."), 0);
});

test("목적 조문은 빼고, 점수가 없으면 제목 시작 조문으로", () => {
  const arts = [art(1, "목적", "공소제기와 불송치결정을 정한다."), art(2, "고소인등에 대한 송부통지", "불송치결정을 한 경우 통지한다."), art(3, "기록", "보관한다.")];
  assert.deepEqual(candidates(arts, "불송치결정", 3).map((a) => a.id), [2]);
  assert.deepEqual(pickDefining(arts, "불송치결정", null).map((a) => a.id), [2]);
  const other = art(9, "체납처분의 절차", "");
  assert.deepEqual(pickDefining(arts, "체납처분", other).map((a) => a.id), [9]);
  assert.deepEqual(pickDefining(arts, "체납처분", null), []);
});

test("합성어는 낱말이 떨어져 나와도 후보(공소는 검사가 제기)", () => {
  const arts = [art(1, "국가소추주의", "공소는 검사가 제기하여 수행한다."), art(2, "기타", "다른 내용")];
  assert.deepEqual(pickDefining(arts, "공소제기", null).map((a) => a.id), [1]);
});
