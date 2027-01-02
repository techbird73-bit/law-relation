// 법령·행정규칙·자치법규 이름 검색. 띄어 쓴 단어가 모두 든 이름을 먼저 찾고, 하나라도 든 이름은 뒤에 붙일 목록으로 따로 찾는다
import "server-only";
import { q } from "./db";
import { groupSystems, type LawRow, type SortKey, type SystemHit } from "./searchSort";
import { groupRecent, type RecentDay, type RecentRow } from "./recentLaws";
import { hitCount, nameExpr, wordPatterns } from "./searchWords";

export type { SystemHit };

// 법령은 정식 이름과 약칭(예: 정보통신망법) 둘 다에서 찾는다. 사이의 줄바꿈은 검색어에 들어올 수 없어 둘에 걸쳐 맞지 않는다
const LAW_NAME = "(name || chr(10) || coalesce(short_name, ''))";
const LAW_COLS = `name, authority,
            to_char(promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(effective_at, 'YYYY-MM-DD') as effective`;

// 단어가 모두 든 법령. orgs: 소관기관 범위(lib/orgs.ts orgScope). 기관을 골랐으면 검색어 없이도 그 기관 소관 전부를 돌려준다
export async function searchSystems(term: string, sort: SortKey = "rel", orgs: string[] | null = null): Promise<SystemHit[]> {
  const w = wordPatterns(term);
  if (!w.length && !orgs) return [];
  // 현행 법령은 수천 개라 전부 가져와 묶는다
  const rows = await q<LawRow>(
    `select ${LAW_COLS}
     from laws
     where status = '현행' and source = 'law'
       and ${nameExpr(LAW_NAME, w)} like all($1::text[])
       and ($2::text[] is null or authority = any($2))
     order by length(name), name`,
    [w, orgs],
  );
  return groupSystems(rows, sort, "");
}

// 단어가 일부만 든 법령(많이 맞은 순). 앞 목록에 이미 나온 체계(shown)는 뺀다
export async function searchSystemsPartial(term: string, sort: SortKey, orgs: string[] | null, shown: SystemHit[]): Promise<SystemHit[]> {
  const w = wordPatterns(term);
  if (w.length < 2) return [];
  const nm = nameExpr(LAW_NAME, w);
  const rows = await q<LawRow>(
    `select ${LAW_COLS}
     from laws
     where status = '현행' and source = 'law'
       and ${nm} like any($1::text[]) and not ${nm} like all($1::text[])
       and ($2::text[] is null or authority = any($2))
     order by ${hitCount(nm, "$1", w.length)} desc, length(name), name`,
    [w, orgs],
  );
  const seen = new Set(shown.map((h) => h.base));
  return groupSystems(rows, sort, "").filter((h) => !seen.has(h.base));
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
const DOC_COLS = `name, source_id as sid, coalesce(kind, '') as kind, coalesce(authority, '') as authority,
              to_char(promulgated_at, 'YYYY-MM-DD') as promulgated, to_char(effective_at, 'YYYY-MM-DD') as effective`;
// 단어가 모두 든 문서
export async function searchDocs(term: string, source: DocSource, sort: SortKey, kind: string, orgs: string[] | null, limit: number): Promise<DocResult> {
  const w = wordPatterns(term);
  if (!w.length && !orgs) return { all: 0, total: 0, hits: [], kinds: [], orgs: [] };
  const match = `status = '현행' and source = $1 and ${nameExpr("name", w)} like all($2::text[]) and ($3::text[] is null or authority = any($3))`;
  // 종류·기관 선택 상자는 이름이 맞는 문서 전체 기준(지금 고른 거르기와 무관)으로 센다
  const [facets, hits] = await Promise.all([
    q<{ kind: string; authority: string; n: number }>(
      `select coalesce(kind, '') as kind, coalesce(authority, '') as authority, count(*)::int as n from laws where ${match} group by 1, 2`,
      [source, w, orgs]),
    q<DocHit & { total: number }>(
      `select ${DOC_COLS},
              count(*) over ()::int as total
       from laws where ${match} and ($4 = '' or kind = $4)
       order by ${DOC_ORDER[sort]} limit $5`,
      [source, w, orgs, kind, limit]),
  ]);
  const sum = (k: "kind" | "authority") => {
    const m = new Map<string, number>();
    facets.forEach((f) => { if (f[k]) m.set(f[k], (m.get(f[k]) ?? 0) + f.n); });
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  };
  return { all: facets.reduce((s, f) => s + f.n, 0), total: hits[0]?.total ?? 0, hits, kinds: sum("kind"),
           orgs: sum("authority").sort((a, b) => a[0].localeCompare(b[0], "ko")) };
}

// 단어가 일부만 든 문서(관련도순이면 많이 맞은 순). '조례' 같은 단어는 14만 건이 넘게 맞아 전체 건수는 세지 않는다(세면 2초 넘게 걸림)
export async function searchDocsPartial(term: string, source: DocSource, sort: SortKey, kind: string, orgs: string[] | null, limit: number): Promise<DocHit[]> {
  const w = wordPatterns(term);
  if (w.length < 2) return [];
  const nm = nameExpr("name", w);
  return q<DocHit>(
    `select ${DOC_COLS}
     from laws
     where status = '현행' and source = $1 and ${nm} like any($2::text[]) and not ${nm} like all($2::text[])
       and ($3::text[] is null or authority = any($3)) and ($4 = '' or kind = $4)
     order by ${sort === "rel" ? `${hitCount(nm, "$2", w.length)} desc, ` : ""}${DOC_ORDER[sort]} limit $5`,
    [source, w, orgs, kind, limit]);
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

/** 매일 갱신이 마지막으로 끝난 시각(운영 기록 run_log의 완료 줄) */
export async function lastUpdated(): Promise<Date | null> {
  const [r] = await q<{ at: Date | null }>("select max(finished_at) as at from run_log where job = 'daily_update' and status = '완료'");
  return r?.at ?? null;
}

export async function searchPending(term: string, orgs: string[] | null = null): Promise<PendingLaw[]> {
  const w = wordPatterns(term);
  if (!w.length && !orgs) return [];
  return q<PendingLaw>(
    `select name, coalesce(authority, '') as authority, to_char(min(effective_at), 'YYYY-MM-DD') as effective
     from laws p
     where status = '시행예정' and source = 'law' and effective_at >= (now() at time zone 'Asia/Seoul')::date
       and ${nameExpr(LAW_NAME, w)} like all($1::text[])
       and ($2::text[] is null or authority = any($2))
       and not exists (select 1 from laws h where h.source = 'law' and h.status = '현행' and h.source_id = p.source_id)
     group by name, authority order by length(name), name limit 30`,
    [w, orgs],
  );
}
