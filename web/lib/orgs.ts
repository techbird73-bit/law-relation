// 검색 화면의 소관기관 선택: 중앙행정기관(부처 → 소속기관)과 지자체(광역 → 기초·본청·교육청) 목록과 검색 범위(기관 이름 목록)
import "server-only";
import { q } from "./db";
import PARENTS from "./orgParents.json";

const parents = PARENTS as Record<string, string>;

export type OrgGroup = "c" | "l"; // c: 중앙행정기관, l: 지자체
export type CentralOrg = { name: string; type: string; subs: string[] };
export type LocalOrg = { name: string; subs: string[] }; // subs: "본청", "교육청", 기초 이름
export type OrgTree = { central: CentralOrg[]; local: LocalOrg[] };

// 중앙 부처 선택 상자를 이 묶음으로 나눠 보인다(한 목록에 90곳이 넘으면 찾기 어렵다)
const TYPES: [string, RegExp][] = [["부", /부$/], ["처", /처$/], ["청", /청$/], ["위원회", /위원회$/]];
const typeOf = (name: string) => TYPES.find(([, re]) => re.test(name))?.[0] ?? "그 밖의 기관";
export const CENTRAL_TYPES = [...TYPES.map(([t]) => t), "그 밖의 기관"];

// 자치법규 소관 이름: "서울특별시 종로구", "서울특별시", "서울특별시교육청"
const LOCAL_FIX: Record<string, string> = { 제주도: "제주특별자치도" };
function splitLocal(a: string): [string, string] {
  const sp = a.indexOf(" ");
  if (sp > 0) return [a.slice(0, sp), a.slice(sp + 1)];
  if (a.endsWith("교육청")) { const w = a.slice(0, -3); return [LOCAL_FIX[w] ?? w, "교육청"]; }
  return [a, "본청"];
}
const ko = (a: string, b: string) => a.localeCompare(b, "ko");

// 기관 목록은 하루에 한 번 바뀔 뿐이라 서버 프로세스 안에서 1시간 묶어 둔다
let cache: { at: number; tree: OrgTree; local: Map<string, string[]> } | null = null;
async function load() {
  if (cache && Date.now() - cache.at < 3600e3) return cache;
  const rows = await q<{ source: string; authority: string }>(
    "select distinct source, authority from laws where status = '현행' and coalesce(authority, '') <> ''");
  const central = new Map<string, Set<string>>();
  const local = new Map<string, Set<string>>();
  const localNames = new Map<string, string[]>(); // 광역 → 그 아래 실제 소관 이름 전부
  for (const { source, authority: a } of rows) {
    if (source === "ordin") {
      const [wide, sub] = splitLocal(a);
      local.set(wide, (local.get(wide) ?? new Set()).add(sub));
      localNames.set(wide, [...(localNames.get(wide) ?? []), a]);
    } else {
      const top = parents[a] ?? a;
      const set = central.get(top) ?? new Set<string>();
      if (top !== a) set.add(a);
      central.set(top, set);
    }
  }
  const subOrder = (s: string) => (s === "본청" ? 0 : s === "교육청" ? 1 : 2);
  const tree: OrgTree = {
    central: [...central].map(([name, s]) => ({ name, type: typeOf(name), subs: [...s].sort(ko) })).sort((a, b) => ko(a.name, b.name)),
    local: [...local].map(([name, s]) => ({ name, subs: [...s].sort((a, b) => subOrder(a) - subOrder(b) || ko(a, b)) }))
      // (구)○○처럼 통합 전 이름은 뒤로
      .sort((a, b) => Number(a.name.startsWith("(")) - Number(b.name.startsWith("(")) || ko(a.name, b.name)),
  };
  cache = { at: Date.now(), tree, local: localNames };
  return cache;
}

export async function orgTree(): Promise<OrgTree> {
  return (await load()).tree;
}

// 고른 기관에 해당하는 소관 이름 목록. 아무것도 고르지 않았으면 null(거르지 않음)
export async function orgScope(g: string, a1: string, a2: string): Promise<string[] | null> {
  if (!a1 || (g !== "c" && g !== "l")) return null;
  if (g === "c") {
    if (a2) return [a2];
    const { tree } = await load();
    const top = tree.central.find((c) => c.name === a1);
    return [a1, ...(top?.subs ?? [])];
  }
  const { local } = await load();
  const all = local.get(a1) ?? [a1];
  if (!a2) return all; // 광역만 고르면 본청·교육청·관할 기초 전부
  return all.filter((a) => {
    const [, sub] = splitLocal(a);
    return sub === a2;
  });
}

// 화면에 보일 기관 이름
export function scopeLabel(g: string, a1: string, a2: string): string {
  if (!a1) return "";
  if (g === "l") return a2 ? (a2 === "본청" ? `${a1} 본청` : a2 === "교육청" ? `${a1}교육청` : `${a1} ${a2}`) : `${a1}(관할 전체)`;
  return a2 || `${a1}(소속기관 포함)`;
}
