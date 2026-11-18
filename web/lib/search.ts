// 법령 이름·약칭 검색. 법률·시행령·시행규칙을 체계 하나로 묶어 정렬·소관부처 거르기를 한 뒤 돌려준다
import "server-only";
import { q } from "./db";
import { groupSystems, type LawRow, type SortKey, type SystemHit } from "./searchSort";

export type { SystemHit };

export async function searchSystems(term: string, sort: SortKey = "rel", org = ""): Promise<SystemHit[]> {
  const t = term.trim();
  if (!t) return [];
  // 띄어쓰기를 무시하고 정식 이름과 약칭(예: 정보통신망법) 둘 다에서 찾는다. 현행 법령은 수천 개라 전부 가져와 묶는다
  const like = "%" + t.replace(/\s+/g, "").replace(/[\\%_]/g, (c) => "\\" + c) + "%";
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
