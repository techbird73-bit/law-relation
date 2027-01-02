// 첫 화면: LawWeave 표어와 검색. 법령(체계)·행정규칙·자치법규를 이름으로 찾아 관계도로 들어간다
import Link from "next/link";
import { orgScope, orgTree, scopeLabel, CENTRAL_TYPES } from "@/lib/orgs";
import { updatedLabel, type RecentLaw } from "@/lib/recentLaws";
import {
  lastUpdated, recentLaws, searchDocs, searchDocsPartial, searchPending, searchSystems, searchSystemsPartial,
  type DocHit, type DocResult, type SystemHit,
} from "@/lib/search";
import { isSort, SORTS } from "@/lib/searchSort";
import { LogoMark, Wordmark } from "./Logo";
import HitLink from "./HitLink";
import ScrollToResults from "./ScrollToResults";
import SearchForm from "./SearchForm";
import SearchOptions from "./SearchOptions";
import Track from "./Track";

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

type Params = Record<"q" | "t" | "sort" | "kind" | "g" | "a1" | "a2" | "n", string | string[] | undefined>;

// 검색 결과 탭(2026-11-20 사용자: 행정규칙은 훈령·예규·고시 등, 자치법규는 조례·규칙 등으로 서로 별개)
type Tab = "law" | "admrul" | "ordin";
const TABS: [Tab, string, string][] = [
  ["law", "법령", "법률·시행령·시행규칙"], ["admrul", "행정규칙", "훈령·예규·고시 등"], ["ordin", "자치법규", "조례·규칙 등"],
];
const EMPTY: DocResult = { all: 0, total: 0, hits: [], kinds: [], orgs: [] };

// 결과 목록 한 덩어리. 법령은 체계, 행정규칙·자치법규는 문서가 한 줄이다
function Hits({ tab, hits }: { tab: Tab; hits: (SystemHit | DocHit)[] }) {
  return (
    <ul className="hits">
      {hits.map((h) => (
        <li key={"base" in h ? h.base : h.sid}>
          {"base" in h ? (
            <>
              <HitLink href={`/law/${encodeURIComponent(h.base)}`}>{h.base}</HitLink>
              <span className="sub">{h.authority} · {h.members.length}개 법령</span>
            </>
          ) : (
            <>
              <HitLink href={`/doc/${tab}/${h.sid}`}>{h.name}</HitLink>
              <span className="sub">{h.kind}{h.kind && h.authority && " · "}{h.authority}</span>
            </>
          )}
          <span className="sub dates">
            {h.promulgated && <>{tab === "admrul" ? "발령" : "공포"} {h.promulgated}</>}
            {h.promulgated && h.effective && " · "}
            {h.effective && <>시행 {h.effective}</>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default async function Home({ searchParams }: { searchParams: Promise<Partial<Params>> }) {
  const sp = await searchParams;
  const q = one(sp.q).trim();
  const sortParam = one(sp.sort);
  const sort = isSort(sortParam) ? sortParam : "rel";
  const kind = one(sp.kind);
  // 소관기관(g: c 중앙·l 지자체, a1: 부처·광역, a2: 소속기관·기초). 기관을 고르면 검색어 없이도 그 기관 소관 전부를 찾는다
  const g = one(sp.g), a1 = one(sp.a1), a2 = one(sp.a2);
  const [orgs, tree] = await Promise.all([orgScope(g, a1, a2), orgTree()]);
  const scope = orgs ? scopeLabel(g, a1, a2) : "";
  const active = !!(q || orgs);
  // 검색하지 않은 첫 화면에서만 최근 공포 법령을 보여 준다. 실패해도 첫 화면은 뜨게 한다
  const [recent, updated] = active ? [[], null] : await Promise.all([
    recentLaws().catch((e) => { console.error("최근 법령 실패:", e); return []; }),
    lastUpdated().catch((e) => { console.error("갱신 시각 실패:", e); return null; }),
  ]);
  const tParam = one(sp.t);
  const asked = TABS.some(([k]) => k === tParam) ? (tParam as Tab) : null;
  const n = Math.max(PAGE, Math.floor(Number(one(sp.n)) / PAGE) * PAGE || PAGE);
  // 종류 거르기는 고른 탭에만 적용한다
  const f = (k: Tab) => (asked ?? "law") === k;
  const [all, pending, adm, ord] = active
    ? await Promise.all([searchSystems(q, sort, orgs), searchPending(q, orgs),
        searchDocs(q, "admrul", sort, f("admrul") ? kind : "", orgs, n),
        searchDocs(q, "ordin", sort, f("ordin") ? kind : "", orgs, n)])
    : [[], [], EMPTY, EMPTY];
  // 탭 숫자는 검색어의 단어가 모두 든 건수. 탭을 고르지 않았으면 법령, 법령이 없으면 결과가 있는 첫 탭을 연다
  const counts: Record<Tab, number> = { law: all.length, admrul: adm.all, ordin: ord.all };
  let t: Tab = asked ?? TABS.find(([k]) => counts[k])?.[0] ?? "law";
  const front = (k: Tab) => (k === "law" ? { total: all.length, hits: all.slice(0, n) } : k === "admrul" ? adm : ord);
  // 단어가 일부만 든 목록은 모두 든 목록이 끝난 뒤에만 찾는다(DB 부하). 더 있는지 알려고 하나 더 가져온다
  const partial = async (k: Tab): Promise<(SystemHit | DocHit)[]> => {
    const { total, hits } = front(k);
    if (!q || total > n) return [];
    const limit = n - hits.length + 1;
    return k === "law" ? (await searchSystemsPartial(q, sort, orgs, all)).slice(0, limit)
      : searchDocsPartial(q, k, sort, f(k) ? kind : "", orgs, limit);
  };
  let rest = await partial(t);
  // 모두 든 결과가 어느 탭에도 없으면 일부만 든 결과가 있는 첫 탭을 연다
  if (!asked && !counts[t]) for (const k of ["admrul", "ordin"] as const) {
    if (rest.length) break;
    const r = await partial(k);
    if (r.length) { t = k; rest = r; }
  }
  const doc = t === "admrul" ? adm : t === "ordin" ? ord : null;
  const { total, hits } = front(t);
  const shown = hits.length, some = rest.slice(0, n - shown);
  const keep = { ...(q && { q }), ...(orgs && { g, a1, ...(a2 && { a2 }) }) };
  const more = new URLSearchParams({ ...keep, t, ...(sort !== "rel" && { sort }), ...(kind && t !== "law" && { kind }),
    n: String(n + PAGE) });
  // 법령 탭도 주소에 적는다. 적지 않으면 법령이 0건일 때 눌러도 다른 탭이 열린다
  const tabHref = (k: Tab) => `/?${new URLSearchParams({ ...keep, t: k })}`;
  const tabName = TABS.find(([k]) => k === t)![1];
  const what = [scope && `${scope} 소관`, q && `“${q}”`].filter(Boolean).join(" ");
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
        <p className="hero-kicker" aria-hidden="true"><span className="art">제1조</span><span>(목적)</span></p>
        <h1 className="hero-title">대한민국 법령·규칙을 <em>한 폭으로 엮다.</em><span className="seal" aria-hidden="true">法</span></h1>
        <p className="hero-sub">조문 하나를 고칠 때 함께 살펴야 할 조문을 인용·위임·특례·유사제도·개념차용까지 관계도로 한눈에 보여 줍니다.</p>
        <SearchForm q={q} g={g} a1={a1} a2={a2} t={t} central={tree.central} local={tree.local} types={CENTRAL_TYPES} />
        {!active && (
          <p className="hero-examples">
            <span>바로 보기</span>
            <Link href="/law/주민등록법">주민등록법</Link>
            <Link href="/law/지방자치법">지방자치법</Link>
            <Link href="/law/개인정보 보호법">개인정보 보호법</Link>
          </p>
        )}
        {/* 검색으로는 못 찾는 관계를 바로 보여 주는 대표 사례(11-25 사용자 요청). 링크는 조문 번호 해시로 그 조문 중심 화면을 연다 */}
        {!active && (
          <p className="hero-examples hero-cases">
            <span>대표 사례</span>
            <Link href="/law/전자정부법?expand=1#제42조" title="법령 이름 없이 형사소송법의 '공소제기'·'불기소처분' 개념을 그대로 쓰는 조문">
              <em>개념차용</em>전자정부법 제42조 → 형사소송법</Link>
            <Link href="/law/국가공무원법?expand=1#제9조" title="서로 가리키지 않지만 같은 소청심사위원회 제도를 각자 둔 조문">
              <em>유사제도</em>국가공무원법 제9조 ↔ 지방공무원법 제13조</Link>
            <Link href="/law/도로교통법?expand=1#제6조" title="규제자유특구법이 도로교통법의 통행 금지·제한에 예외를 둔 관계">
              <em>특례</em>도로교통법 제6조 → 규제자유특구법</Link>
          </p>
        )}
        {!active && (
          <p className="hero-examples hero-cases hero-revise">
            <span>기관별 정비</span>
            <Link href="/revise">옛 법령 이름이 남은 조문 찾기</Link>
          </p>
        )}
        </div>
      </section>
      <div className="home-body">
        {active && <ScrollToResults token={[q, g, a1, a2, t].join("|")} />}
        {/* 이용 기록: 검색 한 번에 한 건(탭·정렬·더 보기는 값이 같아 다시 보내지 않는다). 결과 수는 세 탭 합계 */}
        {active && <Track kind="search" target={q} detail={{ results: all.length + adm.all + ord.all, ...(scope && { scope }) }} />}
        {active && (
          <nav className="src-tabs" aria-label="검색 대상">
            {TABS.map(([k, label, sub]) => (
              <Link key={k} href={tabHref(k)} aria-current={t === k ? "page" : undefined}>
                <b>{label}</b> <span className="n">{counts[k].toLocaleString()}</span><small>{sub}</small>
              </Link>
            ))}
          </nav>
        )}
        {active && (
          <div className="search-head">
            <h2 className="sec-title">
              {what} {tabName} 검색 결과{" "}
              <span>{total ? `전체 ${total.toLocaleString()}${t === "law" ? "개 체계" : "건"} 중 1~${shown}` : "0개"}</span>
            </h2>
            {t === "law"
              ? <SearchOptions base={{ ...keep, t }} sort={sort} />
              : <SearchOptions base={{ ...keep, t }} sort={sort} kind={kind} kinds={doc!.kinds} />}
          </div>
        )}
        {active && !shown && (
          <p className="hint">
            {scope ? `${scope} 소관 ` : ""}{q ? (some.length ? `“${q}”의 단어가 모두 들어간 ` : `“${q}”이(가) 들어간 `) : ""}현행 {tabName}이(가) 없습니다.
            {scope && t === "ordin" && g === "c" ? " 자치법규는 지자체를 고르면 볼 수 있습니다." : ""}
            {scope && t !== "ordin" && g === "l" ? " 지자체 소관 문서는 자치법규 탭에 있습니다." : ""}
          </p>
        )}
        {shown > 0 && <Hits tab={t} hits={hits} />}
        {some.length > 0 && (
          <>
            <h3 className="part-title">일부 단어만 들어간 {tabName} <span>{sort === "rel" ? "많이 맞는 이름부터" : SORTS[sort]}</span></h3>
            <Hits tab={t} hits={some} />
          </>
        )}
        {(total > shown || rest.length > some.length) && (
          <p className="more">
            <Link href={`/?${more}`} scroll={false} className="btn">
              더 보기{total > shown && ` (${(total - shown).toLocaleString()}개 남음)`}
            </Link>
          </p>
        )}
        {t === "law" && pending.length > 0 && (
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
        {recent.length > 0 && (
          <section className="recent" aria-labelledby="recent-title">
            <h2 className="sec-title" id="recent-title">최근 공포된 법령 <span>법률·시행령·시행규칙 · 공포일 기준 최근 5일 · 이름을 누르면 관계도로 갑니다</span></h2>
            {updated && <p className="recent-updated">{updatedLabel(updated, recent[0].date, new Date())}</p>}
            {recent.map((d) => (
              <div className="recent-day" key={d.date}>
                <h3>{d.date} 공포 <span>{d.laws.length + d.byOther.length}건</span></h3>
                <ul>
                  {d.laws.map((l) => <RecentItem key={l.name + l.change} law={l} />)}
                </ul>
                {d.byOther.length > 0 && (
                  <details>
                    <summary>다른 법령 개정에 따라 함께 바뀐 법령(타법개정) {d.byOther.length}건</summary>
                    <ul>{d.byOther.map((l) => <RecentItem key={l.name} law={l} />)}</ul>
                  </details>
                )}
              </div>
            ))}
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
          <li><b>찾기</b><p>이름이나 약칭을 넣으면 법령은 법률·시행령·시행규칙을 한 체계로 묶고, 행정규칙·자치법규는 문서별로 보여 줍니다.</p></li>
          <li><b>조문 고르기</b><p>왼쪽 목록에서 조문을 고르면 그 조문을 가운데 둔 관계도가 펼쳐집니다.</p></li>
          <li><b>사유 확인</b><p>관계도에서 조문을 누르면 두 조문의 본문과 이어진 사유를 나란히 볼 수 있습니다.</p></li>
        </ol>
      </div>
    </main>
  );
}

// 최근 공포 법령 한 줄: 이름(관계도 링크) · 제개정 구분 · 종류·소관 · 시행일. 아직 시행 전인 새 법령은 관계도가 없어 링크를 걸지 않는다
function RecentItem({ law }: { law: RecentLaw }) {
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const eff = law.effective.map((e) => (e.startsWith("9999") ? "시행일 미정" : e > today ? `${e} 시행 예정` : `${e} 시행`)).join(", ");
  return (
    <li>
      {law.href ? <HitLink href={law.href}>{law.name}</HitLink> : <b title="아직 시행 전이라 관계도가 없습니다">{law.name}</b>}
      {law.change && <span className={`tag change${law.change === "제정" ? " new" : ""}`}>{law.change}</span>}
      <span className="sub">{[law.kind, law.authority].filter(Boolean).join(" · ")}</span>
      {eff && <span className="sub dates">{eff}</span>}
    </li>
  );
}
