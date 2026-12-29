// 검색 화면의 소관기관 선택: 중앙행정기관(부처 → 소속기관)과 지자체(광역 → 기초·본청·교육청) 목록과 검색 범위(기관 이름 목록)
import "server-only";
import { q } from "./db";
import PARENTS from "./orgParents.json";
import SUCCESSORS from "./orgSuccessors.json";
import { buildOrgs, scopeNames, type OrgRow, type Orgs, type OrgTree } from "./orgTree";

export { CENTRAL_TYPES } from "./orgTree";

// 기관 목록은 하루에 한 번 바뀔 뿐이라 서버 프로세스 안에서 1시간 묶어 둔다
let cache: { at: number; orgs: Orgs } | null = null;
async function load(): Promise<Orgs> {
  if (cache && Date.now() - cache.at < 3600e3) return cache.orgs;
  const rows = await q<OrgRow>(
    "select distinct source, authority from laws where status = '현행' and coalesce(authority, '') <> ''");
  // 법령과 행정규칙을 함께 맡은 기관은 두 줄로 오므로 하나로 줄인다
  const seen = new Map(rows.map((r) => [`${r.source === "ordin"}|${r.authority}`, r]));
  cache = { at: Date.now(), orgs: buildOrgs([...seen.values()], PARENTS, SUCCESSORS) };
  return cache.orgs;
}

export async function orgTree(): Promise<OrgTree> {
  return (await load()).tree;
}

// 고른 기관에 해당하는 소관 이름 목록. 아무것도 고르지 않았으면 null(거르지 않음)
export async function orgScope(g: string, a1: string, a2: string): Promise<string[] | null> {
  if (!a1 || (g !== "c" && g !== "l")) return null;
  return scopeNames(await load(), g, a1, a2);
}

// 화면에 보일 기관 이름
export function scopeLabel(g: string, a1: string, a2: string): string {
  if (!a1) return "";
  if (g === "l") return a2 ? (a2 === "본청" ? `${a1} 본청` : a2 === "교육청" ? `${a1}교육청` : `${a1} ${a2}`) : `${a1}(관할 전체)`;
  return a2 || `${a1}(소속기관 포함)`;
}
