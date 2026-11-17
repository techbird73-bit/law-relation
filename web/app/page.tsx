// 첫 화면: LawGraph 표어와 검색. 법령 이름·약칭으로 찾아 체계(법률·시행령·시행규칙) 관계도로 들어간다
import Link from "next/link";
import { searchSystems } from "@/lib/search";
import { LogoMark, Wordmark } from "./Logo";

// 배경의 별자리 모양 관계망(꾸밈). 점 = 조문, 선 = 관계
const DOTS: [number, number, number][] = [
  [60, 70, 4], [170, 40, 3], [250, 120, 5], [120, 170, 3], [340, 60, 3], [420, 150, 4], [520, 80, 3], [600, 170, 5],
  [690, 60, 3], [760, 140, 4], [860, 70, 3], [930, 160, 4], [300, 210, 3], [470, 230, 3], [820, 230, 3], [40, 230, 3],
];
const LINKS: [number, number][] = [
  [0, 1], [1, 2], [0, 3], [2, 3], [2, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [2, 12], [5, 13],
  [7, 13], [9, 14], [11, 14], [3, 15], [12, 13],
];

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const hits = q ? await searchSystems(q) : [];
  return (
    <main className="home">
      <section className="hero">
        <svg className="hero-net" viewBox="0 0 980 260" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          {LINKS.map(([a, b], i) => (
            <line key={i} x1={DOTS[a][0]} y1={DOTS[a][1]} x2={DOTS[b][0]} y2={DOTS[b][1]} />
          ))}
          {DOTS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r} className={`d${i % 3}`} />)}
        </svg>
        <div className="hero-brand"><LogoMark size={40} /><Wordmark /></div>
        <h1>대한민국 법령·규칙을<br /><em>단숨에 잇다.</em></h1>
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
      </section>
      {q && !hits.length && <p className="hint">“{q}”이(가) 들어간 현행 법령이 없습니다.</p>}
      {q && hits.length > 0 && <p className="hint">“{q}” 검색 결과 {hits.length}개 체계</p>}
      <ul className="hits">
        {hits.map((h) => (
          <li key={h.base}>
            <Link href={`/law/${encodeURIComponent(h.base)}`}>{h.base}</Link>
            <span className="sub"> {h.authority} · {h.members.length}개 법령</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
