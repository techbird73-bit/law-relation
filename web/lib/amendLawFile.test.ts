// 법령 전체 개정안 서식: 조문 번호·머리 떼기, 서식 만들기→읽기 왕복(엑셀·HWPX), 올린 행 검사·분류를 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, joinHead, keyOf, labelOf, splitHead, type CurArticle, type FormData, type FormMeta } from "./amendLawForm.ts";
import { buildHwpx, buildXlsx } from "./amendLawTemplate.ts";
import { readHwpx, readHwpxSections, readXlsx } from "./amendLawFile.ts";

const META: FormMeta = { law: 4140, name: "전자정부법", mst: "280000", made: "2026-12-03" };
const CUR: CurArticle[] = [
  { key: "000100", label: "제1조", title: "목적", body: "이 법은 행정업무의 전자적 처리를 위한 기본원칙을 정한다.", deleted: false },
  { key: "000200", label: "제2조", title: "정의", body: "이 법에서 사용하는 용어의 뜻은 다음과 같다. <개정 2013.3.23>\n1. \"전자정부\"란 정보기술을 활용한 정부를 말한다.\n2. \"행정기관등\"이란 행정기관과 공공기관을 말한다.", deleted: false },
  { key: "000502", label: "제5조의2", title: "기관별 계획", body: "① 행정기관등의 장은 5년마다 계획을 세운다.\n② 계획에는 재원 확보 방안을 넣는다. & <특수>", deleted: false },
  { key: "000700", label: "제7조", title: "", body: "삭제 <2014.1.28>", deleted: true },
  { key: "000800", label: "제8조", title: "보안", body: "행정기관등은 정보를 안전하게 지켜야 한다.", deleted: false },
  { key: "000900", label: "제9조", title: "", body: "", deleted: false }, // 원문부터 번호만 있는 조문
];
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

test("조문 번호와 열쇠를 오간다", () => {
  assert.equal(keyOf("제5조의2"), "000502");
  assert.equal(keyOf(" 제 12 조 "), "001200");
  assert.equal(keyOf("5조"), null);
  assert.equal(keyOf("제0조"), null);
  assert.equal(keyOf("제5조(목적)"), "000500");
  assert.equal(keyOf("본문"), "000000");
  assert.equal(labelOf("000000"), "본문");
  assert.equal(labelOf("010003"), "제100조의3");
});

test("본문 머리를 떼고 붙인다(제목은 본문 괄호에서, 괄호 안 괄호도)", () => {
  assert.deepEqual(splitHead("제1조(목적) 이 법은 목적을 정한다.", "목적"), { title: "목적", body: "이 법은 목적을 정한다." });
  assert.deepEqual(splitHead("제5조의2(기관별 계획)\n① 세운다.\n② 넣는다.", "기관별 계획"), { title: "기관별 계획", body: "① 세운다.\n② 넣는다." });
  assert.deepEqual(splitHead("제12조(구성ㆍ운영)\n① 둔다.", "구성·운영"), { title: "구성ㆍ운영", body: "① 둔다." });
  assert.deepEqual(splitHead("제1조 (목적) 정한다.", "목적"), { title: "목적", body: "정한다." });
  assert.deepEqual(splitHead("제2조(정의(定義)) 뜻은 다음과 같다.", "정의"), { title: "정의(定義)", body: "뜻은 다음과 같다." });
  assert.deepEqual(splitHead("제7조 삭제 <2014.1.28>", null), { title: "", body: "삭제 <2014.1.28>" });
  assert.deepEqual(splitHead("제9조 (이 조는 생략)", null), { title: "", body: "(이 조는 생략)" });
  assert.deepEqual(splitHead("제307조의2", null), { title: "", body: "" });
  assert.equal(joinHead("제3조", "책무", "① 다한다."), "제3조(책무)\n① 다한다.");
  assert.equal(joinHead("제1조", "목적", "이 법은"), "제1조(목적) 이 법은");
  assert.equal(joinHead("제307조의2", "", ""), "제307조의2");
  assert.deepEqual(splitHead("제50조[분사무소(分事務所) 설치의 등기]법인이 등기한다.", "분사무소 설치의 등기"), { title: "분사무소(分事務所) 설치의 등기", body: "법인이 등기한다." });
  assert.deepEqual(splitHead("제1조 서울특별시와 도에 소재하는 재산은(이하 재산이라 한다) 관재청장의 소관에 속한다.", "울특별시와 도에"), { title: "", body: "서울특별시와 도에 소재하는 재산은(이하 재산이라 한다) 관재청장의 소관에 속한다." });
  assert.equal(joinHead("본문", "", "관할구역에 편입한다."), "관할구역에 편입한다.");
});

for (const [fmt, build, read] of [["엑셀", buildXlsx, readXlsx], ["HWPX", buildHwpx, readHwpx]] as const) {
  test(`${fmt} 서식을 만들고 그대로 읽으면 전부 유지다`, async () => {
    const form = await read(ab(await build(META, CUR)));
    assert.deepEqual(form.meta, { name: META.name, law: META.law, mst: META.mst, made: META.made });
    assert.equal(form.rows.length, CUR.length);
    assert.deepEqual(form.rows.map((r) => r.body), CUR.map((a) => a.body));
    const c = checkForm(form, META, CUR);
    assert.deepEqual(c.errors, []);
    assert.deepEqual(c.warnings, []);
    assert.deepEqual(c.counts, { 변경: 0, "이동·변경": 0, 이동: 0, 신설: 0, 삭제: 0, 유지: 5 });
  });
}

test("한글이 다시 저장한 모양(셀 주소 순서가 섞이고 빈 태그가 있는 표)도 읽는다", () => {
  const cell = (r: number, c: number, t: string) => `<hp:tc><hp:subList><hp:p><hp:run><hp:t>${t}</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="${c}" rowAddr="${r}"/></hp:tc>`;
  const sec = `<hs:sec><hp:p><hp:run><hp:tbl rowCnt="2"><hp:tr>${cell(0, 1, "개정 조문번호")}${cell(0, 0, "현행 조문번호")}${cell(0, 2, "제목")}${cell(0, 3, "본문")}</hp:tr>` +
    `<hp:tr>${cell(1, 0, "제1조")}${cell(1, 1, "제1조")}${cell(1, 2, "목적")}<hp:tc><hp:subList><hp:p><hp:run><hp:t>첫 줄<hp:tab/>탭</hp:t></hp:run></hp:p><hp:p><hp:run><hp:t/></hp:run></hp:p><hp:p><hp:run><hp:t>A &amp; B</hp:t></hp:run></hp:p></hp:subList><hp:cellAddr colAddr="3" rowAddr="1"/></hp:tc></hp:tr></hp:tbl></hp:run></hp:p></hs:sec>`;
  const f = readHwpxSections([sec]);
  assert.equal(f.rows[0].cur, "제1조");
  assert.equal(f.rows[0].body, "첫 줄\t탭\n\nA & B");
});

const base = (): FormData => ({ meta: { law: 4140, name: "전자정부법", mst: "280000" }, addenda: "", rows: CUR.map((a, i) => ({ line: i + 2, cur: a.label, neu: a.label, title: a.title, body: a.body })) });

test("이동·변경·신설·삭제를 가린다", () => {
  const f = base();
  f.rows[1].body = f.rows[1].body.replace(" <개정 2013.3.23>", ""); // 이력 표시만 지움 → 유지
  f.rows[2].neu = "제6조"; // 번호만 바꿈 → 이동
  f.rows[4].neu = "제11조"; f.rows[4].body = "행정기관등은 정보를 철저히 지켜야 한다."; // 이동·변경
  f.rows[0].body = "이 법은 전자정부의 기본원칙을 정한다."; // 변경
  f.rows.push({ line: 7, cur: "", neu: "제10조", title: "신설", body: "새 조문." });
  f.rows.splice(3, 1); // 현행도 삭제였던 제7조 줄을 지움 → 셀 것 없음
  const c = checkForm(f, META, CUR);
  assert.deepEqual(c.errors, []);
  assert.deepEqual(c.counts, { 변경: 1, "이동·변경": 1, 이동: 1, 신설: 1, 삭제: 0, 유지: 2 });
  f.rows[0].body = "삭제";
  assert.equal(checkForm(f, META, CUR).counts.삭제, 1);
});

test("줄을 지운 조문은 삭제로 보고 알린다", () => {
  const f = base();
  f.rows.splice(4, 1);
  const c = checkForm(f, META, CUR);
  assert.equal(c.counts.삭제, 1);
  assert.match(c.warnings[0].msg, /줄이 없는 현행 조문 1개.*제8조/);
});

test("잘못 쓴 줄은 줄 번호와 함께 오류로 알린다", () => {
  const f = base();
  f.rows[0].cur = "제99조";
  f.rows[1].neu = "제오조";
  f.rows[2].neu = "제8조"; // 제8조 줄과 겹침
  f.rows.push({ line: 7, cur: "", neu: "", title: "", body: "번호 없는 새 조문" });
  const c = checkForm(f, META, CUR);
  assert.deepEqual(c.errors.map((e) => e.line), [2, 3, 6, 7]);
  assert.deepEqual(c.items, []);
});

test("다른 법령 서식은 막고, 옛 판 서식은 알리기만 한다", () => {
  const f = base();
  f.meta = { law: 1, name: "민법" };
  assert.match(checkForm(f, META, CUR).errors[0].msg, /다른 법령의 서식/);
  f.meta = { law: 4140, name: "전자정부법", mst: "1" };
  const c = checkForm(f, META, CUR);
  assert.deepEqual(c.errors, []);
  assert.match(c.warnings[0].msg, /현행 법령이 바뀌었습니다/);
});
