// 법령 이름·약칭 검색. 법률·시행령·시행규칙을 체계 하나로 묶어 정렬·소관부처 거르기를 한 뒤 돌려준다
import "server-only";
import { q } from "./db";
import { groupSystems, type LawRow, type SortKey, type SystemHit } from "./searchSort";
import { groupRecent, type RecentDay, type RecentRow } from "./recentLaws";

export type { SystemHit };

// 띄어쓰기를 지우고 LIKE 특수문자를 막은 검색 패턴
const likeOf = (t: string) => "%" + t.replace(/\s+/g, "").replace(/[\\%_]/g, (c) => "\\" + c) + "%";

// orgs: 소관기관 범위(lib/orgs.ts orgScope). 기관을 골랐으면 검색어 없이도 그 기관 소관 전부를 돌려준다
export async function searchSystems(term: string, sort: SortKey = "rel", orgs: string[] | null = null): Promise<SystemHit[]> {
  const t = term.trim();
  if (!t && !orgs) return [];
  // 띄어쓰기를 무시하고 정식 이름과 약칭(예: 정보통신망법) 둘 다에서 찾는다. 현행 법령은 수천 개라 전부 가져와 묶는다
  const like = t ? likeOf(t) : "%";
  const rows = await q<LawRow>(
    `select name, authority,
            to_char(promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(effective_at, 'YYYY-MM-DD') as effective
     from laws
     where status = '현행' and source = 'law'
       and (replace(name, ' ', '') like $1 or replace(coalesce(short_name, ''), ' ', '') like $1)
       and ($2::text[] is null or authority = any($2))
     order by length(name), name`,
    [like, orgs],
  );
  return groupSystems(rows, sort, "");
}

// 행정규칙(훈령·예규·고시 등)·자치법규(조례·규칙 등) 검색(2026-11-20 사용자 요청). 법령과 달리 문서 하나가 관계도 하나다
export type DocSource = "admrul" | "ordin";
export type DocHit = { name: string; sid: string; kind: string; authority: string; promulgated: string | null; effective: string | null };
// all: 이름이 맞는 전체(탭 숫자), total: 종류·기관 거르기 뒤 건수
export type DocResult = { all: number; total: number; hits: DocHit[]; kinds: [string, number][]; orgs: [string, number][] };
const DOC_ORDER: Record<SortKey, string> = {
  rel: "length(name), name", name: "name", "name-desc": "name desc",
  prom: "promulgated_at desc nulls last, name", "prom-asc": "promulgated_at nulls last, name",
  eff: "effective_at desc nulls last, name", "eff-asc": "effective_at nulls last, name",
};
export async function searchDocs(term: string, source: DocSource, sort: SortKey, kind: string, orgs: string[] | null, limit: number): Promise<DocResult> {
  const t = term.trim();
  if (!t && !orgs) return { all: 0, total: 0, hits: [], kinds: [], orgs: [] };
  const like = t ? likeOf(t) : "%";
  const match = `status = '현행' and source = $1 and replace(name, ' ', '') like $2 and ($3::text[] is null or authority = any($3))`;
  // 종류·기관 선택 상자는 이름이 맞는 문서 전체 기준(지금 고른 거르기와 무관)으로 센다
  const [facets, hits] = await Promise.all([
    q<{ kind: string; authority: string; n: number }>(
      `select coalesce(kind, '') as kind, coalesce(authority, '') as authority, count(*)::int as n from laws where ${match} group by 1, 2`,
      [source, like, orgs]),
    q<DocHit & { total: number }>(
      `select name, source_id as sid, coalesce(kind, '') as kind, coalesce(authority, '') as authority,
              to_char(promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(effective_at, 'YYYY-MM-DD') as effective,
              count(*) over ()::int as total
       from laws where ${match} and ($4 = '' or kind = $4)
       order by ${DOC_ORDER[sort]} limit $5`,
      [source, like, orgs, kind, limit]),
  ]);
  const sum = (k: "kind" | "authority") => {
    const m = new Map<string, number>();
    facets.forEach((f) => { if (f[k]) m.set(f[k], (m.get(f[k]) ?? 0) + f.n); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  };
  return { all: facets.reduce((s, f) => s + f.n, 0), total: hits[0]?.total ?? 0, hits, kinds: sum("kind"),
           orgs: sum("authority").sort((a, b) => a[0].localeCompare(b[0], "ko")) };
}

// 현행본이 없는 시행예정 법령(새로 만들어져 아직 시행 전). 관계도가 없어 검색 결과 아래에 이름·시행일만 안내한다
export type PendingLaw = { name: string; authority: string; effective: string };
// 첫 화면 '최근 공포된 법령': 공포일이 있는 최근 5일(주말·공휴일은 건너뜀)의 법률·시행령·시행규칙
export async function recentLaws(): Promise<RecentDay[]> {
  const rows = await q<RecentRow>(
    `with d as (select distinct promulgated_at from laws
                where source = 'law' and status in ('현행', '시행예정') and promulgated_at <= (now() at time zone 'Asia/Seoul')::date
                order by 1 desc limit 5)
     select l.name, coalesce(l.kind, '') as kind, coalesce(l.authority, '') as authority, coalesce(l.change_type, '') as change,
            to_char(l.promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(l.effective_at, 'YYYY-MM-DD') as effective,
            exists (select 1 from laws c where c.source = 'law' and c.status = '현행' and c.name = l.name) as current
     from laws l
     where l.source = 'law' and l.status in ('현행', '시행예정') and l.promulgated_at in (select promulgated_at from d)`,
  );
  return groupRecent(rows);
}

export async function searchPending(term: string, orgs: string[] | null = null): Promise<PendingLaw[]> {
  const t = term.trim();
  if (!t && !orgs) return [];
  const like = t ? likeOf(t) : "%";
  return q<PendingLaw>(
    `select name, coalesce(authority, '') as authority, to_char(min(effective_at), 'YYYY-MM-DD') as effective
     from laws p
     where status = '시행예정' and source = 'law' and effective_at >= (now() at time zone 'Asia/Seoul')::date
       and (replace(name, ' ', '') like $1 or replace(coalesce(short_name, ''), ' ', '') like $1)
       and ($2::text[] is null or authority = any($2))
       and not exists (select 1 from laws h where h.source = 'law' and h.status = '현행' and h.source_id = p.source_id)
     group by name, authority order by length(name), name limit 30`,
    [like, orgs],
  );
}
