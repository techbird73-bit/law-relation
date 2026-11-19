// 법령 이름·약칭 검색. 법률·시행령·시행규칙을 체계 하나로 묶어 정렬·소관부처 거르기를 한 뒤 돌려준다
import "server-only";
import { q } from "./db";
import { groupSystems, type LawRow, type SortKey, type SystemHit } from "./searchSort";

export type { SystemHit };

// 띄어쓰기를 지우고 LIKE 특수문자를 막은 검색 패턴
const likeOf = (t: string) => "%" + t.replace(/\s+/g, "").replace(/[\\%_]/g, (c) => "\\" + c) + "%";

export async function searchSystems(term: string, sort: SortKey = "rel", org = ""): Promise<SystemHit[]> {
  const t = term.trim();
  if (!t) return [];
  // 띄어쓰기를 무시하고 정식 이름과 약칭(예: 정보통신망법) 둘 다에서 찾는다. 현행 법령은 수천 개라 전부 가져와 묶는다
  const like = likeOf(t);
  const rows = await q<LawRow>(
    `select name, authority,
            to_char(promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(effective_at, 'YYYY-MM-DD') as effective
     from laws
     where status = '현행' and source = 'law'
       and (replace(name, ' ', '') like $1 or replace(coalesce(short_name, ''), ' ', '') like $1)
     order by length(name), name`,
    [like],
  );
  return groupSystems(rows, sort, org);
}

// 소관부처 선택 상자에 넣을 현행 법령의 소관부처 목록
export async function authorities(): Promise<string[]> {
  const rows = await q<{ authority: string }>(
    `select distinct authority from laws where status = '현행' and source = 'law' and authority <> '' order by authority`,
  );
  return rows.map((r) => r.authority);
}

// 현행본이 없는 시행예정 법령(새로 만들어져 아직 시행 전). 관계도가 없어 검색 결과 아래에 이름·시행일만 안내한다
export type PendingLaw = { name: string; authority: string; effective: string };
export async function searchPending(term: string): Promise<PendingLaw[]> {
  const t = term.trim();
  if (!t) return [];
  const like = likeOf(t);
  return q<PendingLaw>(
    `select name, coalesce(authority, '') as authority, to_char(min(effective_at), 'YYYY-MM-DD') as effective
     from laws p
     where status = '시행예정' and source = 'law'
       and (replace(name, ' ', '') like $1 or replace(coalesce(short_name, ''), ' ', '') like $1)
       and not exists (select 1 from laws h where h.source = 'law' and h.status = '현행' and h.source_id = p.source_id)
     group by name, authority order by length(name), name limit 30`,
    [like],
  );
}
