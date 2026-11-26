// 법령 체계 하나의 조문·관계를 관계도 화면용 데이터로 만든다(pipeline/export_graph.py의 build()를 옮긴 것)
import "server-only";
import { q } from "./db";
import { baseName, joLabel, relationKind, systemNames } from "./labels";

const SNIP_OWN = 700;
const SNIP_OTHER = 260;

export type Law = { id: number; name: string; own: boolean; source: string; authority: string; kind?: string; sid?: string }; // sid: 문서ID(행정규칙·자치법규 관계도 주소)
export type Art = { law: number; key: string; label: string; title: string; text: string; cut?: boolean }; // cut: 미리보기로 잘림
export type Edge = {
  from: string; to: string | null; kind: string; necessity: string | null; method: string;
  note: string | null; text: string | null; evidence: string;
};
// org_refs[i]: org_names[i] 지자체의 이어진 조례 조문 하나 [법령id, 조문키, 이름](화면에서 본문을 연다)
export type OrgRef = [number, string, string] | null;
// docs: 서로 다른 자치법규 문서 수(count는 관계 건수, 2026-11-20 사용자 "문서 수도 함께")
export type Bundle = { from: string; kind: string; count: number; docs?: number; orgs: number; examples: string[]; org_names: string[]; org_refs?: OrgRef[] };
// 시행예정 내용: eff 시행일(YYYY-MM-DD), deleted 그날 삭제, cut 미리보기로 잘림. PendingNew는 그날 새로 생기는 조문
export type Pending = { eff: string; text: string; cut?: boolean; deleted?: boolean };
export type PendingNew = Pending & { law: number; key: string; label: string; title: string };
export type Graph = {
  system: string; cut_marked?: boolean; laws: Law[]; articles: Record<string, Art>; others: Record<string, Art>;
  edges: Edge[]; ordin_bundles: Bundle[]; ordin_docs?: number; pending?: Record<string, Pending[]>; pending_new?: PendingNew[];
};

const REL_SQL = (incoming: boolean) => {
  const [mine, other, otherLaw] = incoming
    ? ["dst_article_id", "src_article_id", "oa.law_id"]
    : ["src_article_id", "dst_article_id", "coalesce(oa.law_id, r.dst_law_id)"];
  return `
select a.id::float8 as mine, r.type, r.scope, r.necessity, r.method, r.dst_note as note, r.dst_text,
       coalesce(r.rationale, r.evidence) as evidence,
       oa.id::float8 as o_id, oa.article_key as o_key, oa.jo_no as o_jo, oa.jo_branch as o_branch, oa.title as o_title,
       left(oa.content, ${SNIP_OTHER}) as o_text, length(oa.content) > ${SNIP_OTHER} as o_cut,
       ol.id::float8 as o_law, ol.name as o_name, ol.source as o_source, ol.authority as o_authority, ol.kind as o_kind, ol.source_id as o_sid
from relations r
join articles a on a.id = r.${mine}
left join articles oa on oa.id = r.${other}
left join laws ol on ol.id = ${otherLaw}
where a.law_id = any($1)`;
};

// 다른 문서의 조문이 이 문서 전체를 가리키는 관계(조문 없이 법령 단위로 걸림: 법률 → 이 조례 위임 등). 문서 자신에서 온 것은 뺀다
// mine은 가상 조문 '문서 전체'를 가리키도록 음수 법령 id로 돌려준다
const WHOLE_IN_SQL = `
select -r.dst_law_id::float8 as mine, r.type, r.scope, r.necessity, r.method, r.dst_note as note, r.dst_text,
       coalesce(r.rationale, r.evidence) as evidence,
       oa.id::float8 as o_id, oa.article_key as o_key, oa.jo_no as o_jo, oa.jo_branch as o_branch, oa.title as o_title,
       left(oa.content, ${SNIP_OTHER}) as o_text, length(oa.content) > ${SNIP_OTHER} as o_cut,
       ol.id::float8 as o_law, ol.name as o_name, ol.source as o_source, ol.authority as o_authority, ol.kind as o_kind, ol.source_id as o_sid
from relations r
join articles oa on oa.id = r.src_article_id
join laws ol on ol.id = oa.law_id
where r.dst_article_id is null and r.dst_law_id = any($1) and not (oa.law_id = any($1))`;
const WHOLE_KEY = "whole"; // 가상 조문 '문서 전체'의 조문 열쇠

// 다른 문서의 조문이 이 법령을 개칭 전 옛 이름으로 적어 법령 단위로만 걸린 관계(법령 체계 관계도만). 가상 조문 '옛 이름 인용'에 붙인다
// pipeline/export_graph.py의 OLD_NAME_SQL·OLD_NAME_ART와 같다
const OLD_NAME_SQL = WHOLE_IN_SQL.replace("where r.dst_article_id is null", "where r.dst_article_id is null and r.dst_note = '개칭 전 이름'");
const OLD_NAME_KEY = "oldname";
const OLD_NAME_ART = { label: "옛 이름 인용", title: "정비 확인 대상",
  text: "다른 법령·행정규칙·자치법규의 조문이 이 법령을 이름이 바뀌기 전의 옛 이름으로 적고 있습니다. " +
    "대개 '다른 법령과의 관계' 조항에 따라 새 이름으로 읽히지만, 가리키던 제도나 조문 번호가 바뀌었으면 " +
    "그대로 읽히지 않으니 정비가 필요한지 살펴야 합니다. 조문 번호가 바뀌었을 수 있어 법령 단위로 이었습니다." };

const SNIP_PENDING = 1500;
// 같은 법령(법령ID)의 시행예정본 조문 중 현행과 내용 지문값이 다른 것(pipeline/export_graph.py의 PENDING_SQL과 같다)
// 2026-11-20 점검: 법제처 시행예정 목록에는 낡은 판도 남는다. ① 시행일이 지난 판(이미 시행됐거나 새 판에 밀림) ② 같은 시행일에 더 늦게
// 공포된 판이 있는 옛 판 ③ 현행보다 먼저 공포된 판에서, 그 판 공포 뒤 현행에서 다시 바뀐 조문(그 판 본문에 뒤 개정이 빠져 있다)은 뺀다
const PENDING_SQL = `
select h.id::float8 as law, p.effective_at::text as eff, e.article_key as key, e.jo_no as jo, e.jo_branch as branch, e.title,
       left(e.content, ${SNIP_PENDING}) as text, length(e.content) > ${SNIP_PENDING} as cut, e.is_deleted as deleted
from laws h
join laws p on p.source = 'law' and p.status = '시행예정' and p.source_id = h.source_id
  and p.effective_at >= (now() at time zone 'Asia/Seoul')::date
  and not exists (select 1 from laws q where q.source = 'law' and q.status = '시행예정' and q.source_id = p.source_id
                  and q.effective_at = p.effective_at and q.promulgated_at > p.promulgated_at)
join articles e on e.law_id = p.id and not e.is_addendum and e.article_key not like 'tbl:%'
left join articles c on c.law_id = h.id and c.article_key = e.article_key and not c.is_addendum
where h.id = any($1) and h.source = 'law' and c.content_hash is distinct from e.content_hash and not (coalesce(c.is_deleted, true) and e.is_deleted)
  and (p.promulgated_at >= h.promulgated_at or c.effective_at is null or c.effective_at <= p.promulgated_at)
order by p.effective_at, e.article_key`;

type Row = {
  mine: number; type: string; scope: string | null; necessity: string | null; method: string; note: string | null;
  dst_text: string | null; evidence: string | null; o_id: number | null; o_key: string | null; o_jo: number | null;
  o_branch: number | null; o_title: string | null; o_text: string | null; o_cut: boolean | null; o_law: number | null; o_name: string | null;
  o_source: string | null; o_authority: string | null; o_kind: string | null; o_sid: string | null; incoming?: boolean;
};

type Member = { id: number; name: string; source: string; authority: string | null; sid: string };
const MEMBER_COLS = "id::float8 as id, name, source, authority, source_id as sid";

/** 법률(또는 시행령·시행규칙) 이름으로 체계를 찾는다. 없으면 null */
export async function buildGraph(name: string): Promise<Graph | null> {
  const members = await q<Member>(
    `select ${MEMBER_COLS} from laws where status = '현행' and source = 'law' and name = any($1) order by name`,
    [systemNames(name)],
  );
  return members.length ? buildFor(members, baseName(name)) : null;
}

/** 행정규칙·자치법규 문서 하나(문서ID)를 가운데 둔 관계도. 개정돼도 문서ID는 그대로라 주소가 유지된다 */
export async function buildDocGraph(source: "admrul" | "ordin", sid: string): Promise<Graph | null> {
  const members = await q<Member>(
    `select ${MEMBER_COLS} from laws where status = '현행' and source = $1 and source_id = $2 limit 1`, [source, sid]);
  return members.length ? buildFor(members, members[0].name, true) : null;
}

// whole: 법령 단위로 이 문서를 가리키는 관계를 가상 조문 '문서 전체'에 붙인다(문서 관계도만. 법령 체계 관계도는 캐시를 만드는 export_graph.py와 같게 둔다)
async function buildFor(members: Member[], system: string, whole = false): Promise<Graph> {
  const lawIds = members.map((m) => m.id);
  const laws = new Map<number, Law>();
  members.forEach((m) => laws.set(m.id, { id: m.id, name: m.name, own: true, source: m.source, authority: m.authority ?? "", sid: m.sid }));

  const arts = new Map<string, Art>(); // "법령id:조문키" → 조문
  const idOf = new Map<number, string>();
  const artRows = await q<{ id: number; law_id: number; article_key: string; jo_no: number | null; jo_branch: number | null;
    title: string | null; content: string | null; full_len: number | null; is_deleted: boolean; is_addendum: boolean }>(
    `select id::float8 as id, law_id::float8 as law_id, article_key, jo_no, jo_branch, title, left(content, ${SNIP_OWN}) as content, length(content) as full_len,
            is_deleted, is_addendum
     from articles where law_id = any($1) order by law_id, article_key`,
    [lawIds],
  );
  for (const a of artRows) {
    idOf.set(a.id, `${a.law_id}:${a.article_key}`);
    if (a.is_addendum || a.is_deleted) continue;
    arts.set(`${a.law_id}:${a.article_key}`, {
      law: a.law_id, key: a.article_key, label: joLabel(a.jo_no, a.jo_branch, a.article_key),
      title: a.title ?? "", text: a.content ?? "", ...((a.full_len ?? 0) > SNIP_OWN ? { cut: true } : {}),
    });
  }

  const [outRows, inRows, wholeRows] = await Promise.all([q<Row>(REL_SQL(false), [lawIds]), q<Row>(REL_SQL(true), [lawIds]),
    q<Row>(whole ? WHOLE_IN_SQL : OLD_NAME_SQL, [lawIds])]);
  const rows = [...outRows.map((r) => ({ ...r, incoming: false })), ...inRows.map((r) => ({ ...r, incoming: true })),
    ...wholeRows.map((r) => ({ ...r, incoming: true }))];
  if (wholeRows.length) {
    // 관계가 있을 때만 목록 맨 위에 '문서 전체'(문서 관계도) 또는 '옛 이름 인용'(법령 체계 관계도)을 둔다
    const key = whole ? WHOLE_KEY : OLD_NAME_KEY;
    const fresh = new Map<string, Art>();
    for (const m of members) {
      if (!wholeRows.some((r) => r.mine === -m.id)) continue;
      idOf.set(-m.id, `${m.id}:${key}`);
      fresh.set(`${m.id}:${key}`, whole
        ? { law: m.id, key, label: "문서 전체", title: "조문 없이 이 문서를 가리키는 관계",
          text: "다른 법령·행정규칙·자치법규의 조문이 이 문서의 특정 조문이 아니라 문서 전체를 가리키는 관계입니다. 법률이 \"조례로 정한다\"처럼 이 문서에 맡긴 상위 위임이 대표적입니다." }
        : { law: m.id, key, ...OLD_NAME_ART });
    }
    arts.forEach((v, k) => fresh.set(k, v));
    arts.clear(); fresh.forEach((v, k) => arts.set(k, v));
  }

  const others: Record<string, Art> = {};
  const edges: Edge[] = [];
  const ordin = new Map<string, { own: string; kind: string; count: number; docs: Set<number>; orgs: Map<string, OrgRef>; examples: string[] }>();
  const ordinDocs = new Set<number>();
  for (const r of rows) {
    const own = idOf.get(r.mine);
    if (!own || !arts.has(own)) continue;
    const kind = relationKind(r.type, r.scope, !!r.incoming);
    const from = `a:${own}`;
    // 자치법규는 조문마다 한 묶음(표준조례 묶음 방침). 가운데 둔 문서 자신(자치법규 관계도의 내부 인용)은 묶지 않는다
    if (r.o_source === "ordin" && !(r.o_law != null && laws.get(r.o_law)?.own)) {
      const k = `${own}|${kind}`;
      const b = ordin.get(k) ?? { own, kind, count: 0, docs: new Set<number>(), orgs: new Map<string, OrgRef>(), examples: [] };
      b.count += 1;
      if (r.o_law != null) { b.docs.add(r.o_law); ordinDocs.add(r.o_law); }
      const org = r.o_authority ?? "";
      if (!b.orgs.has(org)) {
        b.orgs.set(org, r.o_key && r.o_law != null ? [r.o_law, r.o_key, `${r.o_name} ${joLabel(r.o_jo, r.o_branch, r.o_key)}`] : null);
      }
      if (b.examples.length < 6) b.examples.push(`${r.o_name} ${joLabel(r.o_jo, r.o_branch, r.o_key ?? "")}`);
      ordin.set(k, b);
      continue;
    }
    let target: string | null;
    if (r.o_law == null) target = null;
    else if (laws.get(r.o_law)?.own && r.o_key) target = `a:${r.o_law}:${r.o_key}`;
    else if (r.o_key) {
      target = `o:${r.o_id}`;
      others[target] ??= { law: r.o_law, key: r.o_key, label: joLabel(r.o_jo, r.o_branch, r.o_key),
        title: r.o_title ?? "", text: r.o_text ?? "", ...(r.o_cut ? { cut: true } : {}) };
    } else target = `l:${r.o_law}`; // 법령 단위 관계
    if (r.o_law != null && !laws.has(r.o_law)) {
      laws.set(r.o_law, { id: r.o_law, name: r.o_name ?? "", own: false, source: r.o_source ?? "",
        authority: r.o_authority ?? "", kind: r.o_kind ?? "", ...(r.o_sid ? { sid: r.o_sid } : {}) });
    }
    edges.push({ from, to: target, kind, necessity: r.necessity, method: r.method, note: r.note, text: r.dst_text,
      evidence: (r.evidence ?? "").slice(0, 400) }); // DB 근거는 최대 300자(위임·동반개정). 200자에서 잘려 사유 칸이 잘렸다
  }
  const ko = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0); // Python sorted()와 같은 코드값 순서
  const ordin_bundles: Bundle[] = [...ordin.values()].map((b) => {
    const names = [...b.orgs.keys()].sort(ko).slice(0, 40);
    return { from: `a:${b.own}`, kind: b.kind, count: b.count, docs: b.docs.size, orgs: b.orgs.size, examples: b.examples,
      org_names: names, org_refs: names.map((n) => b.orgs.get(n) ?? null) };
  });
  const articles: Record<string, Art> = {};
  arts.forEach((v, k) => { articles[`a:${k}`] = v; });
  // 시행예정: 현행 조문이 바뀌거나 없어지면 그 조문에, 새로 생기는 조문은 따로 둔다
  const pending: Record<string, Pending[]> = {};
  const pending_new: PendingNew[] = [];
  const pRows = await q<{ law: number; eff: string; key: string; jo: number | null; branch: number | null; title: string | null;
    text: string | null; cut: boolean; deleted: boolean }>(PENDING_SQL, [lawIds]);
  for (const r of pRows) {
    const item: Pending = { eff: r.eff, text: r.text ?? "", ...(r.cut ? { cut: true } : {}), ...(r.deleted ? { deleted: true } : {}) };
    if (arts.has(`${r.law}:${r.key}`)) (pending[`a:${r.law}:${r.key}`] ??= []).push(item);
    else if (!r.deleted) pending_new.push({ law: r.law, key: r.key, label: joLabel(r.jo, r.branch, r.key), title: r.title ?? "", ...item });
  }
  return { system, cut_marked: true, laws: [...laws.values()], articles, others, edges, ordin_bundles, ordin_docs: ordinDocs.size, pending, pending_new };
}
