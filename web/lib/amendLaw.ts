// 법령 전체 개정안 서버 쪽: 현행 법령 하나의 서식 정보와 조문(머리 뗀 본문)을 읽고, 올린 개정안(조문 짝)으로 관계 변화를 분석한다. 서식 내려받기·현행 조문·분석 API가 쓴다
import "server-only";
import { q } from "./db";
import { joinHead, labelOf, LIMITS, splitHead, type CurArticle, type FormMeta } from "./amendLawForm.ts";
import { catalog, fillKeys, terms } from "./amend";
import { amendLawDiff, type LawChange, type MyRel, type Pair } from "./amendLawDiff.ts";

const KEY = /^[0-9]{6}$/;

// 법률·시행령·시행규칙(source='law') 현행본만. 행정규칙·자치법규는 2단계 이후
export async function loadLaw(lawId: number): Promise<{ meta: FormMeta; arts: CurArticle[] } | null> {
  const [law] = await q<{ name: string; mst: string }>(
    "select name, mst from laws where id = $1 and status = '현행' and source = 'law'", [lawId]);
  if (!law) return null;
  const rows = await q<{ article_key: string; title: string | null; content: string | null; is_deleted: boolean | null }>(
    "select article_key, title, content, is_deleted from articles where law_id = $1 and not is_addendum and article_key ~ '^[0-9]{6}$' order by article_key", [lawId]);
  const made = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const arts = rows.map((r): CurArticle => {
    const { title, body } = splitHead(r.content ?? "", r.title);
    return { key: r.article_key, label: labelOf(r.article_key), title, body, deleted: !!r.is_deleted || /^삭제(\s|<|$)/.test(body) };
  });
  return { meta: { law: lawId, name: law.name, mst: law.mst, made }, arts };
}

// 화면이 보내는 조문 짝: [현행 열쇠|null, 개정 열쇠|null, 제목?, 본문?]. 제목·본문은 본문이 바뀐 조문(신설 포함)만 보낸다
export type PairIn = [string | null, string | null, string?, string?];
export type LawAnalysis = { changes: LawChange[]; stats: Record<string, number>; ms: { load: number; first: number; second: number } };
export class BadInput extends Error { constructor(msg: string, public status = 400) { super(msg); } }

type RelRow = { id: number; type: string; src_part: string | null; dst_part: string | null; dst_text: string | null; evidence: string | null; mine: string; oid: number };
type OtherArt = { id: number; law_id: number; article_key: string | null; jo_no: number | null; jo_branch: number | null; title: string | null };
// 이 법령 조문과 다른 법령 조문 사이 관계를 법령 단위로 한 번에 읽는다(같은 법령 안 관계는 인용 비교에서 다룬다).
// 관계와 상대 조문을 한 조회로 이으면 상대 조문을 관계마다 따로 찾아 지방자치법(들어오는 인용 3.1만)이 14초 걸렸다 → 상대 조문은 id 목록으로 한 번에 읽는다(약 6초)
async function loadRels(lawId: number) {
  const pick = (side: "src" | "dst", other: "src" | "dst", types: string[]) => q<RelRow>(
    `select r.id::float8 id, r.type, r.src_part, r.dst_part, r.dst_text, r.evidence, ma.article_key mine, r.${other}_article_id::float8 oid ` +
    `from articles ma join relations r on r.${side}_article_id = ma.id where ma.law_id = $1 and not ma.is_addendum and r.type = any($2) and r.${other}_article_id is not null`,
    [lawId, types]);
  const [out, inn] = await Promise.all([pick("src", "dst", ["위임", "개념차용"]), pick("dst", "src", ["인용", "특례", "위임", "개념차용"])]);
  const ids = [...new Set([...out, ...inn].map((r) => r.oid))];
  const arts = ids.length ? await q<OtherArt>("select id::float8 id, law_id::float8 law_id, article_key, jo_no, jo_branch, title from articles where id = any($1)", [ids]) : [];
  const artBy = new Map(arts.filter((a) => a.law_id !== lawId).map((a) => [a.id, a]));
  const lids = [...new Set([...artBy.values()].map((a) => a.law_id))];
  const laws = lids.length ? await q<{ id: number; source: string; name: string }>("select id::float8 id, source, name from laws where id = any($1)", [lids]) : [];
  const lawBy = new Map(laws.map((l) => [l.id, l]));
  const asRel = (r: RelRow): MyRel[] => {
    const a = artBy.get(r.oid), l = a && lawBy.get(a.law_id);
    return a && l ? [{ id: r.id, type: r.type, src_part: r.src_part, dst_part: r.dst_part, dst_text: r.dst_text, evidence: r.evidence, mine: r.mine, lid: l.id,
      other: { source: l.source, law: l.name, key: a.article_key, jo: a.jo_no, br: a.jo_branch, title: a.title } }] : [];
  };
  const of = (rs: RelRow[], type: string) => rs.filter((r) => r.type === type || (type === "인용" && r.type === "특례")).flatMap(asRel);
  return { outDeleg: of(out, "위임"), outConcept: of(out, "개념차용"), inCites: of(inn, "인용"), inDeleg: of(inn, "위임"), inConcept: of(inn, "개념차용") };
}

export async function analyzeLaw(lawId: number, mst: string, input: PairIn[]): Promise<LawAnalysis> {
  const t0 = Date.now();
  const [law] = await q<{ name: string; mst: string; source: string; authority: string | null }>(
    "select name, mst, source, authority from laws where id = $1 and status = '현행' and source = 'law'", [lawId]);
  if (!law) throw new BadInput("현행 법령에서 찾지 못했습니다", 404);
  if (law.mst !== mst) throw new BadInput("그사이 현행 법령이 바뀌었습니다. 화면을 새로 고친 뒤 서식을 다시 올려 주세요", 409);
  const arts = await q<{ article_key: string; content: string | null }>(
    "select article_key, content from articles where law_id = $1 and not is_addendum and article_key ~ '^[0-9]{6}$' order by article_key", [lawId]);
  const articles = arts.map((a) => ({ article_key: a.article_key, 본문: a.content ?? "" }));
  const have = new Set(articles.map((a) => a.article_key));

  // 보낸 짝 검사(화면 검사를 거친 값이지만 서버에서도 다시 본다)
  const seenOld = new Set<string>(), seenNew = new Set<string>();
  let total = 0;
  const pairs: Pair[] = input.map((p, i) => {
    if (!Array.isArray(p)) throw new BadInput(`${i + 1}번째 짝 모양이 잘못되었습니다`);
    const [old, neu, title, body] = p;
    if (old !== null && (typeof old !== "string" || !have.has(old) || seenOld.has(old))) throw new BadInput(`현행 조문 열쇠가 잘못되었습니다(${String(old)})`);
    if (neu !== null && (typeof neu !== "string" || !KEY.test(neu) || seenNew.has(neu))) throw new BadInput(`개정 조문 열쇠가 잘못되었습니다(${String(neu)})`);
    if (old === null && neu === null) throw new BadInput(`${i + 1}번째 짝이 비어 있습니다`);
    if (old) seenOld.add(old);
    if (neu) seenNew.add(neu);
    if (body !== undefined && (typeof body !== "string" || typeof (title ?? "") !== "string")) throw new BadInput(`${i + 1}번째 짝의 본문이 잘못되었습니다`);
    if (body !== undefined && body.length > LIMITS.body) throw new BadInput(`${neu ? labelOf(neu) : ""} 본문이 너무 깁니다`, 413);
    total += body?.length ?? 0;
    if (old === null && (body === undefined || neu === null)) throw new BadInput("새 조문에 본문이 없습니다");
    return { old, neu, text: neu && body !== undefined ? joinHead(labelOf(neu), title ?? "", body) : null };
  });
  if (total > LIMITS.total) throw new BadInput("개정안 글자 수가 너무 많습니다", 413);

  const [cat, R] = await Promise.all([catalog(), loadRels(lawId)]);
  const inp = { cat, source: law.source, law: { name: law.name, mst: law.mst, authority: law.authority ?? "" }, articles, pairs, terms: terms(), ...R };
  const t1 = Date.now();
  // 한 번 돌려 필요한 대상 문서를 모으고, 조문 열쇠를 받은 뒤 다시 돈다(조문 단위 분석과 같은 방식)
  cat.missing = new Set();
  amendLawDiff(inp);
  if (cat.missing.size) await fillKeys(cat, [...cat.missing]);
  const t2 = Date.now();
  const { changes, stats } = amendLawDiff(inp);
  return { changes, stats, ms: { load: t1 - t0, first: t2 - t1, second: Date.now() - t2 } }; // 읽기·첫 계산(+대상 열쇠 받기)·두 번째 계산
}
