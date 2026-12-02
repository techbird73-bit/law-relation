// 개념차용 '정하는 조문' 추정 규칙: pipeline/concept_borrow.py의 stems·score_article·parts·candidates·rows_from_items 조문 고르기를 옮긴 순수 함수
export type SysArt = { id: number; lawId: number; law: string; authority: string; key: string; jo: number | null; br: number | null; title: string | null; content: string | null };

const WS = /\s+/gu;
const squash = (s: string) => s.replace(WS, "");
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// 법령 이름 → 체계 이름(「」·공백·시행령·시행규칙 뗌). Python base_name과 같다
export const baseName = (name: string) => squash(name.replace(/^[「」 ]+|[「」 ]+$/gu, "")).replace(/시행(령|규칙)$/u, "");
export const joLabel = (jo: number | null, br: number | null) => (jo ? `제${jo}조${br ? "의" + br : ""}` : "전문");

// 용어와 그 줄기. '불송치결정' → ['불송치결정', '불송치']
export function stems(term: string): string[] {
  const t = squash(term), out = [t];
  for (const suf of ["결정", "처분", "절차", "제도", "명령", "신청"])
    if (t.endsWith(suf) && t.length - suf.length >= 2) out.push(t.slice(0, -suf.length));
  return out;
}

// 용어를 정하는 조문일수록 높게. 정의('…'이란) > 제목이 용어로 시작 > 제목에 포함 > 본문 등장
export function scoreArticle(termStems: string[], title: string | null, content: string | null): number {
  const ti = squash(title ?? ""), body = squash(content ?? "");
  let s = 0;
  termStems.forEach((t, i) => {
    const w = i === 0 ? 1 : 0.6;
    if (new RegExp(`[“"‘']${reEsc(t)}[”"’']?(이)?란`, "u").test(body)) s += 20 * w;
    if (ti.startsWith(t)) s += 15 * w;
    else if (ti.includes(t)) s += 8 * w;
    if (ti.includes(t) && /의의|정의|종류|요건/u.test(ti)) s += 5 * w;
    s += Math.min(body.split(t).length - 1, 5) * w;
  });
  return Math.trunc(s * 10); // Python int(s * 10)과 같게(더하는 순서도 같아 소수 오차까지 같다)
}

// 네 글자 합성어를 두 낱말로. '공소제기' → ['공소', '제기']
export function parts(term: string): string[] {
  const t = squash(term);
  return [...t].length === 4 ? [t.slice(0, 2), t.slice(2)] : [];
}

const hasParts = (ps: string[], content: string | null) => ps.length > 0 && ps.every((p) => squash(content ?? "").includes(p));

// candidates(top, outside=0): 점수 순 상위 top개, 모자라면 '정의' 조문을 채운다('목적' 조문은 뺀다)
export function candidates(arts: SysArt[], term: string, top = 25): SysArt[] {
  const st = stems(term), ps = parts(term);
  const score = (a: SysArt) => {
    let s = scoreArticle(st, a.title, a.content);
    const body = squash(a.content ?? "");
    if (ps.length && ps.every((p) => body.includes(p))) s += 30 + (new RegExp(`${reEsc(ps[0])}[은는이가을를의에]`, "u").test(body) ? 20 : 0);
    return s;
  };
  const ok = arts.filter((a) => (a.title ?? "") !== "목적");
  const scored = ok.map((a, i) => ({ a, i, s: score(a) })).sort((x, y) => y.s - x.s || x.i - y.i);
  const picked = scored.filter((x) => x.s > 0).slice(0, top).map((x) => x.a);
  for (const a of ok) {
    if (picked.length >= top) break;
    if (!picked.includes(a) && (a.title ?? "") === "정의") picked.push(a);
  }
  return picked;
}

// rows_from_items의 조문 고르기: 상위 3개 중 점수가 있거나 구성 낱말이 모두 나오는 것만 남기고, 없으면 제목이 용어로 시작하는 다른 조문(titleStart)
export function pickDefining(arts: SysArt[], term: string, titleStart: SysArt | null): SysArt[] {
  const st = stems(term), ps = parts(term);
  const c = candidates(arts, term, 3).filter((a) => scoreArticle(st, a.title, a.content) > 0 || hasParts(ps, a.content));
  return c.length ? c : titleStart ? [titleStart] : [];
}

// DB에서 법률 체계 조문과 '제목이 용어로 시작하는 조문'을 읽는다(Python Resolver.system·title_starts와 같은 조건·순서). 쿼리 함수는 밖에서 넣는다
export type Query = <T>(sql: string, params: unknown[]) => Promise<T[]>;
type ArtRow = { id: number; law_id: number; name: string; authority: string | null; article_key: string; jo_no: number | null; jo_branch: number | null; title: string | null; content: string | null };
const ART_COLS = "a.id::float8 id, a.law_id::float8 law_id, l.name, l.authority, a.article_key, a.jo_no, a.jo_branch, a.title";
const ART_OK = "not a.is_addendum and not a.is_deleted and a.article_key not like 'tbl:%'";
const toArt = (r: ArtRow): SysArt => ({ id: r.id, lawId: r.law_id, law: r.name, authority: r.authority ?? "", key: r.article_key, jo: r.jo_no, br: r.jo_branch, title: r.title, content: r.content });

// slow: 제목 시작 찾기에 쓸 쿼리. 맞는 제목이 없으면 조문 전체를 훑어 24초쯤 걸리므로 시간 제한을 건 쿼리를 넣고, 넘으면 '없음'으로 본다
export function makeResolver(q: Query, slow: Query = q) {
  let names: Promise<Map<string, number[]>> | null = null;
  const systems = new Map<string, Promise<SysArt[]>>();
  const lawIds = () => (names ??= q<{ id: number; name: string }>("select id::float8 id, name from laws where status = '현행' and source = 'law'", [])
    .then((rows) => { const m = new Map<string, number[]>(); rows.forEach((r) => { const k = squash(r.name); m.set(k, [...(m.get(k) ?? []), r.id]); }); return m; }));
  return {
    // 정하는 법률 이름 → 법률·시행령·시행규칙 조문(id 순). 법률을 못 찾으면 빈 목록
    async system(lawName: string): Promise<SysArt[]> {
      const base = baseName(lawName);
      if (!systems.has(base)) {
        if (systems.size > 200) systems.clear();
        systems.set(base, lawIds().then(async (m) => {
          const ids = [base, base + "시행령", base + "시행규칙"].flatMap((n) => m.get(n) ?? []);
          if (!ids.length) return [];
          const rows = await q<ArtRow>(`select ${ART_COLS}, a.content from articles a join laws l on l.id = a.law_id where a.law_id = any($1) and ${ART_OK} order by a.id`, [ids]);
          return rows.map(toArt);
        }));
      }
      return systems.get(base)!;
    },
    async hasLaw(lawName: string) { return (await lawIds()).has(baseName(lawName)); },
    // 모든 현행 법령에서 공백 뺀 제목이 용어로 시작하는 첫 조문(id 순)
    async titleStart(term: string): Promise<SysArt | null> {
      const t = squash(term).replace(/[\\%_]/g, "\\$&");
      try {
        const [r] = await slow<ArtRow>(`select ${ART_COLS}, left(a.content, 200) content from articles a join laws l on l.id = a.law_id ` +
          `where l.source = 'law' and l.status = '현행' and ${ART_OK} and a.title is not null and regexp_replace(a.title, '\\s', '', 'g') like $1 || '%' order by a.id limit 1`, [t]);
        return r ? toArt(r) : null;
      } catch { return null; } // 시간 제한을 넘음 = 맞는 제목이 (거의) 없음
    },
  };
}
