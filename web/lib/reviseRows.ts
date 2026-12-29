// 정비 화면(옛 법령 이름이 남은 조문)의 거르기·문서별 묶기·옛 이름 강조를 맡는 순수 함수
export type RefRow = {
  source: string; source_id: string; name: string; kind: string | null; authority: string | null; promulgated: string | null;
  article_key: string; jo: number | null; branch: number; title: string | null;
  old_name: string; new_name: string; renamed: string | null; after: boolean; context: string;
};
export type ReviseFilter = { src: string; old: string; only: boolean };
export type ReviseDoc = { source: string; sid: string; name: string; kind: string; authority: string; promulgated: string; after: boolean; refs: RefRow[] };

export const SOURCES: Record<string, string> = { law: "법령", admrul: "행정규칙", ordin: "자치법규" };
const squash = (s: string) => s.replace(/[\s·ㆍ・]/g, "");
const docKey = (r: RefRow) => `${r.source}:${r.source_id}`;

export function filterRefs(rows: RefRow[], f: ReviseFilter): RefRow[] {
  const old = squash(f.old);
  return rows.filter((r) => (!f.src || r.source === f.src) && (!old || squash(r.old_name) === old) && (!f.only || r.after));
}

/** 문서별로 묶는다. 이름이 바뀐 뒤 개정하고도 남은 문서 먼저, 그다음 많이 남은 순·이름순. 문서 안은 받은 순서(조문 순) 그대로 */
export function groupDocs(rows: RefRow[]): ReviseDoc[] {
  const docs = new Map<string, ReviseDoc>();
  for (const r of rows) {
    const d = docs.get(docKey(r)) ?? { source: r.source, sid: r.source_id, name: r.name, kind: r.kind ?? "", authority: r.authority ?? "",
      promulgated: r.promulgated ?? "", after: false, refs: [] };
    d.refs.push(r);
    d.after ||= r.after;
    docs.set(docKey(r), d);
  }
  return [...docs.values()].sort((a, b) => Number(b.after) - Number(a.after) || b.refs.length - a.refs.length || a.name.localeCompare(b.name, "ko"));
}

/** 옛 이름별 건수(많은 순). 띄어쓰기·가운뎃점만 다른 표기는 하나로 본다 */
export function oldNameCounts(rows: RefRow[]): [string, number][] {
  const m = new Map<string, [string, number]>();
  for (const r of rows) {
    const k = squash(r.old_name), v = m.get(k);
    if (v) v[1]++; else m.set(k, [r.old_name, 1]);
  }
  return [...m.values()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
}

/** 앞뒤 원문을 [앞, 옛 이름, 뒤]로 나눈다. 별표에서 줄이 바뀌어 띄어쓰기가 다를 수 있어 붙여서 비교한다 */
export function splitContext(context: string, old: string): [string, string, string] {
  for (const m of context.matchAll(/[「『]([^」』]+)[」』]/g)) {
    if (squash(m[1]) === squash(old)) return [context.slice(0, m.index), m[0], context.slice(m.index + m[0].length)];
  }
  return [context, "", ""];
}
