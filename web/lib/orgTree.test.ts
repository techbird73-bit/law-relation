// 소관기관 목록과 검색 범위(옛 기관 이름 묶기) 시험
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildOrgs, scopeNames, type OrgRow } from "./orgTree.ts";

const json = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const SUCC: Record<string, string[]> = json("./orgSuccessors.json");
const PARENTS: Record<string, string> = json("./orgParents.json");
const rows = (source: string, ...names: string[]): OrgRow[] => names.map((authority) => ({ source, authority }));
const orgs = buildOrgs([
  ...rows("law", "행정안전부", "교육부", "과학기술정보통신부", "세월호 선체조사위원회"),
  ...rows("admrul", "행정자치부", "국가정보자원관리원", "정부통합전산센터", "교육과학기술부", "국가균형발전위원회"),
  ...rows("ordin", "전남광주통합특별시", "전남광주통합특별시 남구", "(구)광주광역시", "(구)전라남도교육청", "충청북도 청주시", "충청북도 청원군"),
], PARENTS, SUCC);
const central = (n: string) => orgs.tree.central.find((c) => c.name === n);

test("이름이 바뀐 기관은 목록에 없고, 지금 기관을 고르면 그 문서까지 찾는다", () => {
  assert.equal(central("행정자치부"), undefined);
  assert.deepEqual(central("행정안전부")!.subs, ["국가정보자원관리원"]);
  assert.deepEqual(scopeNames(orgs, "c", "행정안전부", "").sort(), ["국가정보자원관리원", "정부통합전산센터", "행정안전부", "행정자치부"].sort());
  assert.deepEqual(scopeNames(orgs, "c", "행정안전부", "국가정보자원관리원"), ["국가정보자원관리원", "정부통합전산센터"]);
});

test("업무가 두 부처로 나뉜 옛 기관은 두 부처에서 모두 찾는다", () => {
  assert.ok(scopeNames(orgs, "c", "교육부", "").includes("교육과학기술부"));
  assert.ok(scopeNames(orgs, "c", "과학기술정보통신부", "").includes("교육과학기술부"));
});

test("지금 이름의 문서가 아직 없어도 지금 이름으로 보인다", () => {
  assert.deepEqual(scopeNames(orgs, "c", "지방시대위원회", ""), ["국가균형발전위원회"]);
});

test("통합 전 지자체는 통합된 지자체의 본청·교육청·기초로 묶는다", () => {
  assert.deepEqual(orgs.tree.local.map((l) => l.name), ["전남광주통합특별시", "충청북도"]);
  assert.deepEqual(scopeNames(orgs, "l", "전남광주통합특별시", "본청"), ["전남광주통합특별시", "(구)광주광역시"]);
  assert.deepEqual(scopeNames(orgs, "l", "전남광주통합특별시", "교육청"), ["(구)전라남도교육청"]);
  assert.deepEqual(scopeNames(orgs, "l", "충청북도", "청주시"), ["충청북도 청주시", "충청북도 청원군"]);
});

test("활동이 끝난 위원회는 따로 묶고, 목록에 없는 기관은 그 이름 그대로 찾는다", () => {
  assert.equal(central("세월호 선체조사위원회")!.type, "활동이 끝난 위원회");
  assert.deepEqual(scopeNames(orgs, "c", "없는기관", ""), ["없는기관"]);
  assert.deepEqual(scopeNames(orgs, "l", "충청북도", "없는군"), []);
});

test("대응표의 지금 기관은 다시 옛 이름이 아니고, 상위 부처도 옛 이름이 아니다", () => {
  for (const [old, now] of Object.entries(SUCC)) for (const n of now) assert.ok(!(n in SUCC), `${old} → ${n}`);
  for (const p of Object.values(PARENTS)) assert.ok(!(p in SUCC), p);
});
