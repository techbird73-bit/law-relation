// 최근 공포 법령 묶기(공포일별·타법개정 분리·시행일 합치기·관계도 링크) 검증
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupRecent, type RecentRow } from "./recentLaws.ts";

const row = (o: Partial<RecentRow>): RecentRow => ({
  name: "주택법 시행령", kind: "대통령령", authority: "국토교통부", change: "일부개정",
  promulgated: "2026-11-24", effective: "2026-11-24", current: true, ...o,
});

test("공포일 최신순으로 묶고 타법개정은 따로 모은다", () => {
  const days = groupRecent([
    row({ promulgated: "2026-11-20", name: "가법" }),
    row({ name: "나법", change: "타법개정" }),
    row({ name: "다법", change: "제정", current: false, effective: "2027-01-01" }),
  ]);
  assert.deepEqual(days.map((d) => d.date), ["2026-11-24", "2026-11-20"]);
  assert.deepEqual(days[0].laws.map((l) => l.name), ["다법"]);
  assert.deepEqual(days[0].byOther.map((l) => l.name), ["나법"]);
});

test("현행본과 시행예정본은 하나로 합치고 시행일을 모은다", () => {
  const [day] = groupRecent([
    row({ effective: "2027-01-01", current: false }),
    row({}),
  ]);
  assert.equal(day.laws.length, 1);
  assert.deepEqual(day.laws[0].effective, ["2026-11-24", "2027-01-01"]);
  assert.equal(day.laws[0].href, `/law/${encodeURIComponent("주택법")}`);
});

test("현행본이 없으면(시행 전 제정) 링크를 걸지 않고, 제정이 일부개정보다 앞선다", () => {
  const [day] = groupRecent([row({ name: "가법" }), row({ name: "새법", change: "제정", current: false, effective: "2027-05-01" })]);
  assert.deepEqual(day.laws.map((l) => [l.name, l.href === null]), [["새법", true], ["가법", false]]);
});
