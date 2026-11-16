// 법령 이름 검색. 법률·시행령·시행규칙을 체계 하나로 묶어 돌려준다
import "server-only";
import { q } from "./db";
import { baseName } from "./labels";

export type SystemHit = { base: string; members: string[]; authority: string };

export async function searchSystems(term: string): Promise<SystemHit[]> {
  const t = term.trim();
  if (!t) return [];
  const like = "%" + t.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = await q<{ name: string; authority: string | null }>(
    `select name, authority from laws
     where status = '현행' and source = 'law' and name like $1
     order by length(name), name limit 300`,
    [like],
  );
  const by = new Map<string, SystemHit>();
  for (const r of rows) {
    const b = baseName(r.name);
    const hit = by.get(b) ?? { base: b, members: [], authority: "" };
    hit.members.push(r.name);
    if (r.name === b || !hit.authority) hit.authority = r.authority ?? hit.authority;
    by.set(b, hit);
  }
  return [...by.values()].slice(0, 60);
}
