// 소관기관 선택 상자의 목록과 검색 범위를 만드는 순수 함수. 이름이 바뀌거나 없어진 기관은 업무를 이어받은 지금 기관으로 묶는다
export type OrgGroup = "c" | "l"; // c: 중앙행정기관, l: 지자체
export type CentralOrg = { name: string; type: string; subs: string[] };
export type LocalOrg = { name: string; subs: string[] }; // subs: "본청", "교육청", 기초 이름
export type OrgTree = { central: CentralOrg[]; local: LocalOrg[] };
export type OrgRow = { source: string; authority: string };
export type Orgs = { tree: OrgTree; local: Map<string, string[]>; raw: Map<string, string[]> }; // local: 광역 → 관할 기관, raw: 지금 기관 → 문서에 적힌 소관 이름

// 활동이 끝났고 업무를 이어받은 기관도 없는 위원회. 문서는 현행으로 남아 있어 목록 맨 뒤에 따로 묶는다
const ENDED_TYPE = "활동이 끝난 위원회";
const ENDED = new Set(["가습기살균제사건과4.16세월호참사특별조사위원회", "세월호 선체조사위원회", "5.18민주화운동진상규명조사위원회", "친일반민족행위진상규명위원회"]);
// 중앙 부처 선택 상자를 이 묶음으로 나눠 보인다(한 목록에 90곳이 넘으면 찾기 어렵다)
const TYPES: [string, RegExp][] = [["부", /부$/], ["처", /처$/], ["청", /청$/], ["위원회", /위원회$/]];
const typeOf = (name: string) => (ENDED.has(name) ? ENDED_TYPE : TYPES.find(([, re]) => re.test(name))?.[0] ?? "그 밖의 기관");
export const CENTRAL_TYPES = [...TYPES.map(([t]) => t), "그 밖의 기관", ENDED_TYPE];

// 자치법규 소관 이름: "서울특별시 종로구", "서울특별시", "서울특별시교육청"
function splitLocal(a: string): [string, string] {
  const sp = a.indexOf(" ");
  if (sp > 0) return [a.slice(0, sp), a.slice(sp + 1)];
  return a.endsWith("교육청") ? [a.slice(0, -3), "교육청"] : [a, "본청"];
}
const ko = (a: string, b: string) => a.localeCompare(b, "ko");

/** parents: 소속기관 → 부처. successors: 옛 이름 → 지금 기관(업무가 둘로 나뉘었으면 둘 다) */
export function buildOrgs(rows: OrgRow[], parents: Record<string, string>, successors: Record<string, string[]>): Orgs {
  const central = new Map<string, Set<string>>();
  const local = new Map<string, Set<string>>();
  const localNames = new Map<string, Set<string>>();
  const raw = new Map<string, string[]>();
  for (const { source, authority } of rows) for (const a of successors[authority] ?? [authority]) {
    raw.set(a, [...(raw.get(a) ?? []), authority]);
    if (source === "ordin") {
      const [wide, sub] = splitLocal(a);
      local.set(wide, (local.get(wide) ?? new Set()).add(sub));
      localNames.set(wide, (localNames.get(wide) ?? new Set()).add(a));
    } else {
      const top = parents[a] ?? a;
      const set = central.get(top) ?? new Set<string>();
      if (top !== a) set.add(a);
      central.set(top, set);
    }
  }
  const subOrder = (s: string) => (s === "본청" ? 0 : s === "교육청" ? 1 : 2);
  return {
    tree: {
      central: [...central].map(([name, s]) => ({ name, type: typeOf(name), subs: [...s].sort(ko) })).sort((a, b) => ko(a.name, b.name)),
      local: [...local].map(([name, s]) => ({ name, subs: [...s].sort((a, b) => subOrder(a) - subOrder(b) || ko(a, b)) }))
        // (구)○○처럼 통합 전 이름은 뒤로
        .sort((a, b) => Number(a.name.startsWith("(")) - Number(b.name.startsWith("(")) || ko(a.name, b.name)),
    },
    local: new Map([...localNames].map(([k, s]) => [k, [...s]])), raw,
  };
}

/** 고른 기관에 해당하는, 문서에 적힌 소관 이름 목록(옛 이름 포함) */
export function scopeNames({ tree, local, raw }: Orgs, g: OrgGroup, a1: string, a2: string): string[] {
  let names: string[];
  if (g === "c") names = a2 ? [a2] : [a1, ...(tree.central.find((c) => c.name === a1)?.subs ?? [])];
  else names = (local.get(a1) ?? [a1]).filter((a) => !a2 || splitLocal(a)[1] === a2); // 광역만 고르면 본청·교육청·관할 기초 전부
  return [...new Set(names.flatMap((n) => raw.get(n) ?? [n]))];
}
