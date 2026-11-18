// 검색된 법령을 체계(법률·시행령·시행규칙)로 묶고 소관부처로 거르고 정렬하는 순수 함수
import { baseName } from "./labels.ts";

export type LawRow = { name: string; authority: string | null; promulgated: string | null; effective: string | null };
export type SystemHit = { base: string; members: string[]; authority: string; promulgated: string; effective: string };

export const SORTS = {
  rel: "관련도순",
  name: "제목 가나다순",
  "name-desc": "제목 역순",
  prom: "공포일 최신순",
  "prom-asc": "공포일 오래된순",
  eff: "시행일 최신순",
  "eff-asc": "시행일 오래된순",
} as const;
export type SortKey = keyof typeof SORTS;

export function isSort(s: string | undefined): s is SortKey {
  return !!s && Object.hasOwn(SORTS, s);
}

// rows는 관련도순(이름이 짧은 순)으로 온다. 체계 정보(소관부처·날짜)는 법률 것을, 법률이 검색에 없으면 처음 나온 법령 것을 쓴다
export function groupSystems(rows: LawRow[], sort: SortKey, org: string): SystemHit[] {
  const by = new Map<string, SystemHit & { own: boolean }>();
  for (const r of rows) {
    const b = baseName(r.name);
    const own = r.name === b;
    let hit = by.get(b);
    if (!hit) {
      hit = { base: b, members: [], authority: "", promulgated: "", effective: "", own: false };
      by.set(b, hit);
    }
    hit.members.push(r.name);
    if (own || (!hit.own && hit.members.length === 1)) {
      hit.authority = r.authority ?? "";
      hit.promulgated = r.promulgated ?? "";
      hit.effective = r.effective ?? "";
      hit.own = own;
    }
  }
  let hits: SystemHit[] = [...by.values()].map(({ own: _own, ...h }) => h);
  if (org) hits = hits.filter((h) => h.authority === org);
  const byName = (a: SystemHit, b: SystemHit) => a.base.localeCompare(b.base, "ko");
  // 날짜가 없는 체계는 어느 정렬에서든 맨 뒤로 보낸다
  const byDate = (k: "promulgated" | "effective", dir: 1 | -1) => (a: SystemHit, b: SystemHit) =>
    !a[k] !== !b[k] ? (a[k] ? -1 : 1) : dir * a[k].localeCompare(b[k]) || byName(a, b);
  const cmp: Record<SortKey, ((a: SystemHit, b: SystemHit) => number) | null> = {
    rel: null,
    name: byName,
    "name-desc": (a, b) => byName(b, a),
    prom: byDate("promulgated", -1),
    "prom-asc": byDate("promulgated", 1),
    eff: byDate("effective", -1),
    "eff-asc": byDate("effective", 1),
  };
  const c = cmp[sort];
  return c ? hits.sort(c) : hits;
}
