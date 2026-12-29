// 정비 화면이 읽는 자료: 기관별 옛 이름이 남은 조문(old_name_refs)과 전국 합계, 자료 기준일
import "server-only";
import { q } from "./db";
import type { RefRow } from "./reviseRows";

export function reviseRefs(orgs: string[]): Promise<RefRow[]> {
  return q<RefRow>(
    `select source, source_id, name, kind, authority, promulgated_at::text as promulgated, article_key, jo_no as jo, jo_branch as branch, title,
     old_name, new_name, renamed_at::text as renamed, amended_after as after, context
     from old_name_refs where authority = any($1) order by source, source_id, article_key, old_name`, [orgs]);
}

export type ReviseTotal = { docs: number; refs: number; after: number };
export async function reviseTotal(): Promise<ReviseTotal> {
  const [r] = await q<ReviseTotal>(
    `select count(distinct (source, source_id))::int as docs, count(*)::int as refs,
     count(distinct (source, source_id)) filter (where amended_after)::int as after from old_name_refs`);
  return r;
}

/** 자료 기준일(YYYY-MM-DD). 목록 만들기가 실패한 날은 전날 날짜가 남는다 */
export async function reviseDate(): Promise<string> {
  const [r] = await q<{ d: string | null }>("select cursor->>'list_date' as d from job_checkpoints where job = 'old_name_refs'");
  return r?.d ? r.d.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3") : "";
}
