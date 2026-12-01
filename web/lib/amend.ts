// 개정안 분석 서버 쪽: 기준 조문의 문서·기존 관계·문서 목록을 읽기 전용 DB에서 모아 amendDiff를 돌린다(/api/amend가 쓴다)
import "server-only";
import { q } from "./db";
import { amendDiff, makeTerms, type Change, type ConceptTerm, type DbRel } from "./amendDiff";
import { makeCatalog, type Catalog, type CatDoc } from "./citeResolve";
import renamed from "./data/renamed.json";
import conceptTerms from "./data/concept_terms.json";

export const MAX_TEXT = 20000;
const SOURCES = ["law", "admrul", "ordin"];

// 문서 목록은 함수가 살아 있는 동안 한 번만 읽는다(약 19만 행)
const g = globalThis as unknown as { __amendCat?: Promise<Catalog>; __amendTerms?: ReturnType<typeof makeTerms> };
function catalog(): Promise<Catalog> {
  g.__amendCat ??= (async () => {
    const rows = await q<{ source: string; mst: string; name: string; short_name: string | null; authority: string | null }>(
      "select source, mst, name, short_name, authority from laws where status = '현행' and source = any($1)", [SOURCES]);
    const docs: CatDoc[] = rows.map((r) => ({ source: r.source, name: r.name, short: r.short_name ?? "", mst: r.mst, authority: r.authority ?? "" }));
    const cat = makeCatalog(docs, [], renamed as [string, string, boolean][]);
    cat.missing = new Set();
    return cat;
  })().catch((e) => { g.__amendCat = undefined; throw e; });
  return g.__amendCat;
}
const terms = () => (g.__amendTerms ??= makeTerms(conceptTerms as ConceptTerm[]));

// 아직 안 받은 문서의 조문 열쇠를 받는다
async function fillKeys(cat: Catalog, need: string[]) {
  const want = need.filter((k) => !cat.keys.has(k));
  if (!want.length) return;
  const pairs = want.map((k) => k.split("|"));
  const rows = await q<{ source: string; mst: string; keys: string[] }>(
    "select l.source, l.mst, array_agg(a.article_key order by a.article_key) keys from laws l join articles a on a.law_id = l.id " +
    "where l.status = '현행' and (l.source, l.mst) in (select * from unnest($1::text[], $2::text[])) and not a.is_addendum group by 1, 2",
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])]);
  for (const r of rows) cat.keys.set(`${r.source}|${r.mst}`, { list: r.keys, set: new Set(r.keys) });
  for (const k of want) if (!cat.keys.has(k)) cat.keys.set(k, { list: [], set: new Set() });
}

type RelRow = { id: number; type: string; src_part: string | null; dst_part: string | null; dst_text: string | null; evidence: string | null;
  o_source: string; o_law: string; o_key: string | null; o_jo: number | null; o_br: number | null; o_title: string | null };
const asRel = (r: RelRow): DbRel => ({ id: r.id, type: r.type, src_part: r.src_part, dst_part: r.dst_part, dst_text: r.dst_text, evidence: r.evidence,
  other: { source: r.o_source, law: r.o_law, key: r.o_key, jo: r.o_jo, br: r.o_br, title: r.o_title } });

export type AmendResult = { article: { id: number; law: string; key: string; title: string | null }; changes: Change[]; stats: Record<string, number> };

// 기준 조문(articles.id)과 개정안 본문으로 분석한다. 현행 문서의 조문이 아니면 null
export async function analyzeAmendment(articleId: number, text: string): Promise<AmendResult | null> {
  const [base] = await q<{ law_id: number; key: string; title: string | null; source: string; mst: string; name: string; authority: string | null }>(
    "select a.law_id, a.article_key key, a.title, l.source, l.mst, l.name, l.authority from articles a join laws l on l.id = a.law_id " +
    "where a.id = $1 and l.status = '현행' and not a.is_addendum", [articleId]);
  if (!base) return null;
  const rel = (side: "src" | "dst", other: "src" | "dst", types: string[]) =>
    q<RelRow>(`select r.id, r.type, r.src_part, r.dst_part, r.dst_text, r.evidence, ol.source o_source, ol.name o_law, oa.article_key o_key, ` +
      `oa.jo_no o_jo, oa.jo_branch o_br, oa.title o_title from relations r join articles oa on oa.id = r.${other}_article_id ` +
      `join laws ol on ol.id = oa.law_id where r.${side}_article_id = $1 and r.type = any($2)`, [articleId, types]);
  const [cat, arts, outDeleg, inCites, outConcept, inConcept] = await Promise.all([
    catalog(),
    q<{ article_key: string; content: string }>("select article_key, content from articles where law_id = $1 and not is_addendum order by article_key", [base.law_id]),
    rel("src", "dst", ["위임"]), rel("dst", "src", ["인용", "특례"]), rel("src", "dst", ["개념차용"]), rel("dst", "src", ["개념차용"]),
  ]);
  const articles = arts.map((a) => ({ article_key: a.article_key, 본문: a.content }));
  const self = `${base.source}|${base.mst}`;
  cat.keys.set(self, { list: articles.map((a) => a.article_key), set: new Set(articles.map((a) => a.article_key)) });
  const input = {
    cat, source: base.source, law: { name: base.name, mst: base.mst, authority: base.authority ?? "" }, articles, key: base.key, text,
    outDeleg: outDeleg.map(asRel), inCites: inCites.map(asRel), outConcept: outConcept.map(asRel), inConcept: inConcept.map(asRel), terms: terms(),
  };
  // 한 번 돌려 필요한 대상 문서를 모으고, 조문 열쇠를 받은 뒤 다시 돈다
  cat.missing = new Set();
  amendDiff(input);
  if (cat.missing.size) await fillKeys(cat, [...cat.missing]);
  const { changes, stats } = amendDiff(input);
  return { article: { id: articleId, law: base.name, key: base.key, title: base.title }, changes, stats };
}
