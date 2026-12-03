// 법령 전체 개정안 서버 쪽: 현행 법령 하나의 서식 정보와 조문(머리 뗀 본문)을 읽는다. 서식 내려받기·현행 조문 API가 쓴다
import "server-only";
import { q } from "./db";
import { labelOf, stripHead, type CurArticle, type FormMeta } from "./amendLawForm.ts";

// 법률·시행령·시행규칙(source='law') 현행본만. 행정규칙·자치법규는 2단계 이후
export async function loadLaw(lawId: number): Promise<{ meta: FormMeta; arts: CurArticle[] } | null> {
  const [law] = await q<{ name: string; mst: string }>(
    "select name, mst from laws where id = $1 and status = '현행' and source = 'law'", [lawId]);
  if (!law) return null;
  const rows = await q<{ article_key: string; title: string | null; content: string | null; is_deleted: boolean | null }>(
    "select article_key, title, content, is_deleted from articles where law_id = $1 and not is_addendum and article_key ~ '^[0-9]{6}$' order by article_key", [lawId]);
  const made = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const arts = rows.map((r): CurArticle => {
    const title = r.title ?? "";
    const body = stripHead(r.content ?? "", title);
    return { key: r.article_key, label: labelOf(r.article_key), title, body, deleted: !!r.is_deleted || /^삭제(\s|<|$)/.test(body) };
  });
  return { meta: { law: lawId, name: law.name, mst: law.mst, made }, arts };
}
