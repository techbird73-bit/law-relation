// 첫 화면: 법령 이름으로 찾아 체계(법률·시행령·시행규칙) 관계도로 들어간다
import Link from "next/link";
import { searchSystems } from "@/lib/search";

export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const hits = q ? await searchSystems(q) : [];
  return (
    <main className="home">
      <h1>법령 찾기</h1>
      <p className="sub">법률·시행령·시행규칙 이름의 일부나 약칭을 넣으세요. 체계 단위로 묶어 관계도를 보여 줍니다.</p>
      <form action="/" className="searchform" role="search">
        <input name="q" type="search" defaultValue={q} placeholder="예: 주민등록법, 정보통신망법" aria-label="법령 이름이나 약칭" autoFocus />
        <button type="submit" className="btn">찾기</button>
      </form>
      {q && !hits.length && <p className="hint">“{q}”이(가) 들어간 현행 법령이 없습니다.</p>}
      {!q && (
        <p className="hint">
          예시: <Link href="/law/주민등록법">주민등록법</Link> · <Link href="/law/지방자치법">지방자치법</Link> ·{" "}
          <Link href="/law/개인정보 보호법">개인정보 보호법</Link>
        </p>
      )}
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
