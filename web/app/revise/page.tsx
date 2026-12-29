// 정비 화면(/revise): 이름이 바뀐 법령을 아직 옛 이름으로 적은 현행 조문을 소관기관별로 모아 보여 준다
import type { Metadata } from "next";
import Link from "next/link";
import { baseName, joLabel } from "@/lib/labels";
import { CENTRAL_TYPES, orgScope, orgTree, scopeLabel } from "@/lib/orgs";
import { reviseDate, reviseRefs, reviseTotal } from "@/lib/revise";
import { filterRefs, groupDocs, oldNameCounts, SOURCES, splitContext, type RefRow, type ReviseDoc } from "@/lib/reviseRows";
import HitLink from "../HitLink";
import { ReviseOptions, ReviseOrg } from "./ReviseFilters";

export const metadata: Metadata = { title: "옛 법령 이름이 남은 조문 · KorLawWeave" };
export const dynamic = "force-dynamic";

const PAGE = 40; // 한 번에 보일 문서 수
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
type Params = Record<"g" | "a1" | "a2" | "src" | "old" | "only" | "n", string | string[] | undefined>;

const docHref = (d: ReviseDoc) => (d.source === "law" ? `/law/${encodeURIComponent(baseName(d.name))}` : `/doc/${d.source}/${d.sid}`);

function Ref({ r }: { r: RefRow }) {
  const [before, name, after] = splitContext(r.context, r.old_name);
  return (
    <li>
      <details>
        <summary>
          <span className="jo">{joLabel(r.jo, r.branch, r.article_key)}</span>
          <span className="t">{r.title}</span>
          <span className="nm"><s>{r.old_name}</s> <span aria-hidden="true">→</span> <b>{r.new_name}</b></span>
          <span className={r.after ? "d hot" : "d"}>{r.renamed ? `${r.renamed.slice(0, 7).replace("-", ".")} 바뀜` : ""}</span>
        </summary>
        <p className="ctx">… {before}<mark>{name}</mark>{after} …</p>
      </details>
    </li>
  );
}

export default async function RevisePage({ searchParams }: { searchParams: Promise<Partial<Params>> }) {
  const sp = await searchParams;
  const g = one(sp.g), a1 = one(sp.a1), a2 = one(sp.a2);
  const src = one(sp.src) in SOURCES ? one(sp.src) : "", old = one(sp.old), only = one(sp.only) === "1";
  const n = Math.max(PAGE, Math.floor(Number(one(sp.n)) / PAGE) * PAGE || PAGE);
  const [orgs, tree, date] = await Promise.all([orgScope(g, a1, a2), orgTree(), reviseDate()]);
  const rows = orgs ? await reviseRefs(orgs) : [];
  const all = groupDocs(rows);
  const total = orgs ? { docs: all.length, refs: rows.length, after: all.filter((d) => d.after).length } : await reviseTotal();
  const picked = filterRefs(rows, { src, old, only });
  const docs = groupDocs(picked);
  const base: Record<string, string> = orgs ? { g, a1, ...(a2 && { a2 }) } : {};
  const query = { ...base, ...(src && { src }), ...(old && { old }), ...(only && { only: "1" }) };
  const sources = Object.entries(SOURCES).map(([k, v]): [string, string, number] => [k, v, all.filter((d) => d.source === k).length]).filter((s) => s[2]);
  const scope = orgs ? scopeLabel(g, a1, a2) : "전국";
  return (
    <main className="home">
      <div className="home-body revise">
        <h1>옛 법령 이름이 남은 조문</h1>
        <p className="lead">이름이 바뀐 법령을 아직 옛 이름으로 적고 있는 현행 조문을 소관기관별로 모았습니다.{date && ` 자료 기준 ${date}`}</p>
        <ReviseOrg key={`${g}|${a1}|${a2}`} g={orgs ? g : ""} a1={orgs ? a1 : ""} a2={orgs ? a2 : ""}
          central={tree.central} local={tree.local} types={CENTRAL_TYPES} />
        <dl className="nums" aria-label={`${scope} 합계`}>
          <div><dt>{scope} 옛 이름이 남은 문서</dt><dd>{total.docs.toLocaleString()}건</dd></div>
          <div><dt>{total.docs.toLocaleString()}건 문서 안에서 확인할 조문·별표</dt><dd>{total.refs.toLocaleString()}곳</dd></div>
          <div className="hot"><dt>이름이 바뀐 뒤 개정했는데도 남은 문서</dt><dd>{total.after.toLocaleString()}건</dd></div>
        </dl>
        <p className="revise-note">옛 이름은 대개 새 이름으로 읽히므로 모두 잘못은 아닙니다. 조문 번호나 제도가 함께 바뀌었을 수 있으니, 고치기 전에 새 법령의 조문을 확인하세요.</p>
        {!orgs && <p className="hint">위에서 소관기관을 고르면 문서와 조문 목록이 나옵니다.</p>}
        {orgs && rows.length === 0 && <p className="hint">{scope} 소관 문서에서는 옛 이름이 남은 조문을 찾지 못했습니다.</p>}
        {rows.length > 0 && (
          <div className="revise-bar">
            <ReviseOptions base={base} src={src} old={old} only={only} sources={sources} olds={oldNameCounts(rows)} />
            <a className="btn xl-btn" href={`/api/revise?${new URLSearchParams(query)}`} download>엑셀 내려받기 ({picked.length.toLocaleString()}곳)</a>
          </div>
        )}
        {rows.length > 0 && (
          <h2 className="sec-title">문서 {docs.length.toLocaleString()}건 <span>바뀐 뒤 개정했는데도 남은 문서부터 · 조문을 누르면 앞뒤 원문이 펼쳐집니다</span></h2>
        )}
        {docs.slice(0, n).map((d) => (
          <section className="revise-doc" key={`${d.source}:${d.sid}`}>
            <h3>
              <HitLink href={docHref(d)}>{d.name}</HitLink>
              {d.after && <span className="tag late">바뀐 뒤 개정했지만 남음</span>}
              <span className="sub">{[d.kind, d.authority !== a1 && d.authority, d.promulgated && `최근 개정 ${d.promulgated}`, `${d.refs.length}곳`].filter(Boolean).join(" · ")}</span>
            </h3>
            <ul>{d.refs.map((r) => <Ref key={r.article_key + r.old_name} r={r} />)}</ul>
          </section>
        ))}
        {docs.length > n && (
          <p className="more">
            <Link href={`/revise?${new URLSearchParams({ ...query, n: String(n + PAGE) })}`} scroll={false} className="btn">
              더 보기 ({(docs.length - n).toLocaleString()}건 남음)
            </Link>
          </p>
        )}
      </div>
    </main>
  );
}
