// 첫 화면: LawWeave 표어와 검색. 법령 이름·약칭으로 찾아 체계(법률·시행령·시행규칙) 관계도로 들어간다
import Link from "next/link";
import { authorities, searchPending, searchSystems } from "@/lib/search";
import { isSort } from "@/lib/searchSort";
import { LogoMark, Wordmark } from "./Logo";
import SearchOptions from "./SearchOptions";

// 배경의 별자리 모양 관계망(꾸밈). 점 = 조문, 선 = 관계
const DOTS: [number, number, number][] = [
  [60, 70, 4], [170, 40, 3], [250, 120, 5], [120, 170, 3], [340, 60, 3], [420, 150, 4], [520, 80, 3], [600, 170, 5],
  [690, 60, 3], [760, 140, 4], [860, 70, 3], [930, 160, 4], [300, 210, 3], [470, 230, 3], [820, 230, 3], [40, 230, 3],
];
const LINKS: [number, number][] = [
  [0, 1], [1, 2], [0, 3], [2, 3], [2, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [2, 12], [5, 13],
  [7, 13], [9, 14], [11, 14], [3, 15], [12, 13],
];

// 관계 종류 소개 카드: 이름 · 색 토큰 · 설명
const KIND_CARDS: [string, string, string][] = [
  ["인용·피인용", "e-cite", "다른 법령의 이름과 조문 번호를 직접 적어 가리키는 관계"],
  ["위임", "e-deleg", "법률이 시행령·시행규칙·조례에 자세한 내용을 맡기는 관계"],
  ["특례", "e-special", "“○○법 제N조에도 불구하고”처럼 다른 법의 규정에 예외를 두는 관계"],
  ["유사제도·유사규정", "e-similar", "서로 가리키지 않아도 같은 제도를 각자 둔 조문(AI 판정)"],
  ["개념차용", "e-concept", "법령 이름 없이 다른 법률이 정한 용어를 그대로 쓰는 관계"],
  ["동반개정이력", "e-coamend", "과거에 같은 개정으로 함께 고쳐진 적이 있는 조문"],
];

// 검색 결과는 한 번에 이만큼씩 보여 주고 '더 보기'로 늘린다
const PAGE = 60;

// 같은 이름이 주소에 여러 번 오면(?q=a&q=b) 배열이 되므로 문자열 하나로 맞춘다
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

type Params = Record<"q" | "sort" | "org" | "n", string | string[] | undefined>;

export default async function Home({ searchParams }: { searchParams: Promise<Partial<Params>> }) {
  const sp = await searchParams;
  const q = one(sp.q).trim();
  const sortParam = one(sp.sort);
  const sort = isSort(sortParam) ? sortParam : "rel";
  const org = one(sp.org);
  const n = Math.max(PAGE, Math.floor(Number(one(sp.n)) / PAGE) * PAGE || PAGE);
  const [all, orgs, pending] = q ? await Promise.all([searchSystems(q, sort, org), authorities(), searchPending(q)]) : [[], [], []];
  const hits = all.slice(0, n);
  const more = new URLSearchParams({ q, ...(sort !== "rel" && { sort }), ...(org && { org }), n: String(n + PAGE) });
  return (
    <main className="home">
      <section className="hero">
        <svg className="hero-net" viewBox="0 0 980 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {LINKS.map(([a, b], i) => (
            <line key={i} x1={DOTS[a][0]} y1={DOTS[a][1]} x2={DOTS[b][0]} y2={DOTS[b][1]} />
          ))}
          {DOTS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} className={`d${i % 3}`} />)}
        </svg>
        <div className="hero-inner">
        <div className="hero-brand"><LogoMark size={40} /><Wordmark /></div>
        <h1>대한민국 법령·규칙을<br /><em>한 폭으로 엮다.</em></h1>
        <p className="hero-sub">조문 하나를 고칠 때 함께 살펴야 할 조문을 인용·위임·특례·유사제도·개념차용까지 관계도로 한눈에 보여 줍니다.</p>
        <form action="/" className="searchform hero-search" role="search">
          <input name="q" type="search" defaultValue={q} placeholder="법령 이름이나 약칭 (예: 주민등록법, 정보통신망법)" aria-label="법령 이름이나 약칭" autoFocus />
          <button type="submit" className="btn">찾기</button>
        </form>
        {!q && (
          <p className="hero-examples">
            <span>바로 보기</span>
            <Link href="/law/주민등록법">주민등록법</Link>
            <Link href="/law/지방자치법">지방자치법</Link>
            <Link href="/law/개인정보 보호법">개인정보 보호법</Link>
          </p>
        )}
        </div>
      </section>
      <div className="home-body">
        {q && (
          <div className="search-head">
            <h2 className="sec-title">
              “{q}” 검색 결과 <span>{all.length ? `전체 ${all.length.toLocaleString()}개 체계 중 1~${hits.length}` : "0개"}</span>
            </h2>
            <SearchOptions q={q} sort={sort} org={org} orgs={orgs} />
          </div>
        )}
        {q && !hits.length && <p className="hint">“{q}”이(가) 들어간 현행 법령이 {org ? `${org} 소관에는 ` : ""}없습니다.</p>}
        {hits.length > 0 && (
          <ul className="hits">
            {hits.map((h) => (
              <li key={h.base}>
                <Link href={`/law/${encodeURIComponent(h.base)}`}>{h.base}</Link>
                <span className="sub">{h.authority} · {h.members.length}개 법령</span>
                <span className="sub dates">
                  {h.promulgated && <>공포 {h.promulgated}</>}
                  {h.promulgated && h.effective && " · "}
                  {h.effective && <>시행 {h.effective}</>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {all.length > hits.length && (
          <p className="more">
            <Link href={`/?${more}`} scroll={false} className="btn">더 보기 ({(all.length - hits.length).toLocaleString()}개 남음)</Link>
          </p>
        )}
        {pending.length > 0 && (
          <section className="pend-laws">
            <h3><span className="pend">시행예정</span>아직 시행 전인 새 법령 {pending.length.toLocaleString()}개</h3>
            <p className="hint">공포됐지만 시행 전이라 관계도는 아직 없습니다. 시행되면 관계도에 들어갑니다.</p>
            <ul>
              {pending.map((p) => (
                <li key={p.name}><b>{p.name}</b> <span className="sub">{p.authority}{p.authority && " · "}
                  {p.effective.startsWith("9999") ? "시행일 미정" : `시행 ${p.effective}`}</span></li>
              ))}
            </ul>
          </section>
        )}
        <h2 className="sec-title">무엇을 이어 주나요</h2>
        <ul className="kinds">
          {KIND_CARDS.map(([name, color, desc]) => (
            <li key={name} style={{ "--k": `var(--${color})` } as React.CSSProperties}>
              <b>{name}</b>
              <p>{desc}</p>
            </li>
          ))}
        </ul>
        <h2 className="sec-title">이렇게 씁니다</h2>
        <ol className="steps">
          <li><b>법령 찾기</b><p>법령 이름이나 약칭을 넣으면 법률·시행령·시행규칙을 한 체계로 묶어 보여 줍니다.</p></li>
          <li><b>조문 고르기</b><p>왼쪽 목록에서 조문을 고르면 그 조문을 가운데 둔 관계도가 펼쳐집니다.</p></li>
          <li><b>사유 확인</b><p>관계도에서 조문을 누르면 두 조문의 본문과 이어진 사유를 나란히 볼 수 있습니다.</p></li>
        </ol>
      </div>
    </main>
  );
}
