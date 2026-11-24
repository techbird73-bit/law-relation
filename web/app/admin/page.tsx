// 운영 대시보드(8-3): 매일 갱신·수집·아침 감시 결과, 데이터 규모·DB 용량, 관계 현황, 시행예정·캐시·AI 사용액을 한 화면에 보여 준다
import type { Metadata } from "next";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "운영 현황 · KorLawWeave", robots: { index: false, follow: false } };

const AI_CAP = 20; // 월 AI 상한(달러), pipeline/daily_update.py AI_CAP과 같게
const DISK_GB = 8; // Supabase Pro 기본 제공 디스크(GB). 넘으면 추가 요금
type Stats = Record<string, unknown>;
type Run = { id: number; job: string; started_at: Date; finished_at: Date; status: string; stats: Stats | null; error: string | null };

const SRC: Record<string, string> = { law: "법령", admrul: "행정규칙", ordin: "자치법규" };
const kst = (d: Date | string, withDate = true) =>
  new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", ...(withDate ? { month: "2-digit", day: "2-digit" } : {}), hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(new Date(d));
const num = (v: unknown) => (typeof v === "number" ? v.toLocaleString("ko-KR") : v == null ? "–" : String(v));
const val = (s: Stats | null | undefined, k: string) => (typeof s?.[k] === "number" ? (s[k] as number) : 0);
const sum = (s: Stats | null | undefined, ...keys: string[]) => keys.reduce((t, k) => t + val(s, k), 0);
const minutes = (sec: unknown) => (typeof sec === "number" ? `${Math.round(sec / 60)}분` : "–");
const gb = (b: number) => `${(b / 1024 ** 3).toFixed(2)}GB`;
const runMinutes = (r: Run) => Math.round((new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) / 60000);

const NEW_KEYS = ["law 새 판", "admrul 새 판", "ordin 새 판"];
const INS_KEYS = ["넣음: 인용·특례", "넣음: 위임", "넣음: 동반개정이력", "넣음: 개념차용"];
const DEL_KEYS = ["관계 지움: 옛 판에서 다시 계산할 것", "관계 지움: 연혁이 된 판", "관계 지움: 옛 판 부칙에서 나온 동반개정이력", "관계 지움: 판정 상대 조문 없어짐"];

// 매일 갱신 통계 열쇠를 묶음별로 나눈다
const GROUPS: [string, RegExp][] = [
  ["판(버전)", /새 판|물러난|본문 없음|옛 판 지움|연혁으로|시행예정/],
  ["넣은 관계", /^넣음:/],
  ["옮기거나 지운 관계", /^관계 (지움|옮김|남김)/],
  ["잇지 못한 것", /못 찾음|미상|없음|미수록|개발 세트 밖|추정|이름 보완|옛 번호|미룸|조약/],
  ["관계도 캐시", /관계도 캐시|영향받은 체계/],
  ["전체 현황", /^현황/],
];
function grouped(s: Stats): [string, [string, unknown][]][] {
  const out = new Map<string, [string, unknown][]>();
  for (const [k, v] of Object.entries(s)) {
    if (typeof v === "object" && v !== null) continue;
    const g = GROUPS.find(([, re]) => re.test(k))?.[0] ?? "그 밖의 항목";
    out.set(g, [...(out.get(g) ?? []), [k, v]]);
  }
  return [...GROUPS.map(([g]) => g), "그 밖의 항목"].filter((g) => out.has(g)).map((g) => [g, out.get(g)!.sort()]);
}

// 이용 통계(최근 30일). usage_events 표가 아직 없으면(운영 DB 적용 전) null을 돌려 안내 문구만 보인다
type Usage = {
  days: { d: string; search: number; graph: number; card: number }[];
  terms: { target: string; n: number }[]; zero: { target: string; n: number }[];
  graphs: { target: string; n: number }[]; cards: { target: string; n: number }[];
};
async function usageStats(): Promise<Usage | null> {
  const recent = "at > now() - interval '30 days'";
  const top = (kind: string, extra = "") =>
    q<{ target: string; n: number }>(
      `select target, count(*)::int n from usage_events where ${recent} and kind = '${kind}' ${extra} group by 1 order by 2 desc, 1 limit 20`);
  try {
    const [days, terms, zero, graphs, cards] = await Promise.all([
      q<Usage["days"][number]>(
        `select to_char(at at time zone 'Asia/Seoul', 'MM-DD') d, count(*) filter (where kind = 'search')::int search, ` +
        `count(*) filter (where kind = 'graph')::int graph, count(*) filter (where kind = 'card')::int card ` +
        `from usage_events where ${recent} group by 1 order by 1 desc`),
      top("search", "and target <> ''"),
      top("search", "and target <> '' and detail->'results' = '0'::jsonb"),  // 글자로 바꿔 비교하면 이상한 값 하나에 화면이 깨진다
      top("graph"),
      top("card"),
    ]);
    return { days, terms, zero, graphs, cards };
  } catch (e) {
    if ((e as { code?: string }).code === "42P01") return null; // 표 없음
    throw e;
  }
}

function TopTable({ title, rows, unit = "번" }: { title: string; rows: { target: string; n: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <section>
      <h2>{title}</h2>
      <table className="admin-table wrap">
        <thead><tr><th>이름</th><th>{unit}</th><th></th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.target}><td>{r.target}</td><td>{num(r.n)}</td><td className="bar-cell"><Bar value={r.n} max={max} /></td></tr>)}
          {!rows.length && <tr><td colSpan={3}>기록 없음</td></tr>}
        </tbody>
      </table>
    </section>
  );
}

function Bar({ value, max, warn = false }: { value: number; max: number; warn?: boolean }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return <span className={`admin-bar${warn ? " bad" : ""}`}><i style={{ width: `${pct}%` }} /></span>;
}

export default async function AdminPage() {
  const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).format(new Date());
  const [usage, [runs, collects, watches, fails, cks, docs, est, [db], sizes, recent, pend, [past], [cache], bigCaches]] = await Promise.all([usageStats(), Promise.all([
    q<Run>("select * from run_log where job = 'daily_update' order by finished_at desc limit 30"),
    q<Run>("select * from run_log where job = 'collect_raw' order by finished_at desc limit 30"),
    q<Run>("select * from run_log where job = 'watch' order by finished_at desc limit 14"),
    q<Run>("select * from run_log where status in ('실패', '경고') order by finished_at desc limit 10"),
    q<{ job: string; cursor: Record<string, unknown>; updated_at: Date; status: string }>("select job, cursor, updated_at, status from job_checkpoints"),
    q<{ source: string; status: string; n: number }>("select source, status, count(*)::int n from laws group by 1, 2 order by 1, 2"),
    q<{ relname: string; n: number }>("select relname, reltuples::bigint::float8 n from pg_class where relname in ('laws', 'articles', 'relations')"),
    q<{ size: number }>("select pg_database_size(current_database())::float8 size"),
    q<{ relname: string; size: number }>(
      "select relname, pg_total_relation_size(oid)::float8 size from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace order by 2 desc limit 8"),
    q<{ source: string; name: string; status: string; promulgated_at: Date | null; fetched_at: Date }>(
      "select source, name, status, promulgated_at, fetched_at from laws where status in ('현행', '시행예정') order by fetched_at desc, id desc limit 20"),
    q<{ m: string; n: number }>(
      "select coalesce(nullif(to_char(effective_at, 'YYYY-MM'), '9999-01'), '미정') m, count(*)::int n from laws where status = '시행예정' " +
      "and effective_at >= (now() at time zone 'Asia/Seoul')::date group by 1 order by 1"),
    q<{ n: number }>("select count(*)::int n from laws where status = '시행예정' and effective_at < (now() at time zone 'Asia/Seoul')::date"),
    q<{ n: number; last: Date; first: Date; edges: number }>("select count(*)::int n, max(built_at) last, min(built_at) first, sum(n_edges)::float8 edges from graph_cache"),
    q<{ name: string; n_edges: number; built_at: Date }>("select name, n_edges, built_at from graph_cache order by n_edges desc limit 10"),
  ])]);
  const usageMax = Math.max(1, ...(usage?.days ?? []).map((d) => d.search + d.graph + d.card));

  const ck = Object.fromEntries(cks.map((c) => [c.job, c]));
  const daily = ck["daily_update"];
  const spendAll = (ck["ai_spend"]?.cursor ?? {}) as Record<string, number>;
  const spent = Number(spendAll[month] ?? 0);
  const queue = Array.isArray(ck["concept_queue"]?.cursor?.ids) ? (ck["concept_queue"].cursor.ids as unknown[]).length : 0;
  const last = runs[0];
  const s = last?.stats ?? null;
  const snap = runs.find((r) => r.stats && "현황 관계 합계" in r.stats)?.stats ?? null;
  const lastCollect = collects[0];
  const lastWatch = watches[0];
  const stale = daily ? Date.now() - new Date(daily.updated_at).getTime() > 36 * 3600e3 : true;
  const estN = Object.fromEntries(est.map((e) => [e.relname, e.n]));
  const docTotal = docs.reduce((t, d) => t + d.n, 0);
  const diskPct = (db.size / (DISK_GB * 1024 ** 3)) * 100;
  const relTypes = snap ? Object.entries(snap).filter(([k]) => k.startsWith("현황 관계: ")).sort((a, b) => (b[1] as number) - (a[1] as number)) : [];
  const relMax = Math.max(1, ...relTypes.map(([, v]) => v as number));
  const pendMax = Math.max(1, ...pend.map((p) => p.n));
  const months = Object.entries(spendAll).sort().reverse().slice(0, 12);
  const trend = [...runs].reverse();
  const trendMax = Math.max(1, ...runs.map((r) => val(r.stats, "걸린 초")), ...collects.map((c) => val(c.stats, "걸린 초")));
  const collectByDay = new Map(collects.map((c) => [kst(c.finished_at).slice(0, 6), c]));
  const collectSources = ["법령", "위임법령", "행정규칙", "자치법규", "시행예정 법령"];

  return (
    <main className="admin">
      <h1>운영 현황</h1>
      <p className="admin-note">지금 시각 {kst(new Date())} 기준. 숫자에 &lsquo;약&rsquo;이 붙은 것은 DB 통계로 어림한 값입니다.</p>

      <section className="admin-cards">
        <div className={`admin-card${stale || last?.status === "실패" ? " bad" : ""}`}>
          <span>마지막 매일 갱신</span>
          <b>{daily ? kst(daily.updated_at) : "기록 없음"}</b>
          <small>{last ? `${last.status} · DB 갱신 ${minutes(s?.["걸린 초"])}` : "실행 기록 없음"}{stale ? " · 36시간 넘게 지남" : ""}</small>
        </div>
        <div className={`admin-card${lastCollect?.status === "실패" ? " bad" : ""}`}>
          <span>마지막 수집</span>
          <b>{lastCollect ? kst(lastCollect.finished_at) : "기록 없음"}</b>
          <small>{lastCollect ? `${lastCollect.status} · ${minutes(lastCollect.stats?.["걸린 초"])} · ${lastCollect.stats?.["실행 위치"] ?? ""}` : "다음 실행부터 기록"}</small>
        </div>
        <div className={`admin-card${lastWatch?.status === "경고" ? " bad" : ""}`}>
          <span>아침 감시</span>
          <b>{lastWatch ? lastWatch.status : "기록 없음"}</b>
          <small>{lastWatch ? kst(lastWatch.finished_at) : "매일 09:00"}</small>
        </div>
        <div className="admin-card">
          <span>새 판 / 넣은 관계 / 지운 관계</span>
          <b>{num(sum(s, ...NEW_KEYS))} / {num(sum(s, ...INS_KEYS))} / {num(sum(s, ...DEL_KEYS))}</b>
          <small>영향받은 체계 {num(s?.["영향받은 체계"])} · 새 미수록 {num(s?.["못 찾음 표시: 미수록"])}</small>
        </div>
        <div className={`admin-card${spent >= AI_CAP * 0.8 ? " bad" : ""}`}>
          <span>이번 달 AI 사용액</span>
          <b>${spent.toFixed(2)}</b>
          <small>상한 ${AI_CAP} 중 {Math.round((spent / AI_CAP) * 100)}% · 개념차용 대기 {num(queue)}조문</small>
        </div>
        <div className={`admin-card${diskPct >= 85 ? " bad" : ""}`}>
          <span>DB 용량</span>
          <b>{gb(db.size)}</b>
          <small>기본 제공 {DISK_GB}GB 중 {diskPct.toFixed(0)}%</small>
          <Bar value={db.size} max={DISK_GB * 1024 ** 3} warn={diskPct >= 85} />
        </div>
      </section>

      <div className="admin-grid">
        <section>
          <h2>데이터 규모</h2>
          <table className="admin-table">
            <thead><tr><th>구분</th><th>현행</th><th>시행예정</th><th>연혁</th><th>폐지</th></tr></thead>
            <tbody>
              {Object.keys(SRC).map((src) => (
                <tr key={src}>
                  <td>{SRC[src]}</td>
                  {["현행", "시행예정", "연혁", "폐지"].map((st) => <td key={st}>{num(docs.find((d) => d.source === src && d.status === st)?.n ?? 0)}</td>)}
                </tr>
              ))}
              <tr className="sum"><td>문서 합계</td><td colSpan={4}>{num(docTotal)}</td></tr>
              <tr><td>조문</td><td colSpan={4}>약 {num(Math.round(estN.articles ?? 0))}</td></tr>
              <tr><td>관계</td><td colSpan={4}>{snap ? num(snap["현황 관계 합계"]) : `약 ${num(Math.round(estN.relations ?? 0))}`}</td></tr>
            </tbody>
          </table>
        </section>

        <section>
          <h2>표별 용량</h2>
          <table className="admin-table">
            <thead><tr><th>표</th><th>용량</th><th></th></tr></thead>
            <tbody>
              {sizes.map((t) => (
                <tr key={t.relname}><td>{t.relname}</td><td>{gb(t.size)}</td><td className="bar-cell"><Bar value={t.size} max={sizes[0].size} /></td></tr>
              ))}
            </tbody>
          </table>
          <p className="admin-note">기본 제공량을 넘으면 Supabase가 디스크를 늘리고 1GB당 추가 요금을 받습니다.</p>
        </section>
      </div>

      <h2>관계 현황 {snap ? <small>({kst(runs.find((r) => r.stats === snap)!.finished_at)} 집계)</small> : null}</h2>
      {snap ? (
        <div className="admin-grid">
          <table className="admin-table">
            <thead><tr><th>유형</th><th>건수</th><th></th></tr></thead>
            <tbody>
              {relTypes.map(([k, v]) => (
                <tr key={k}><td>{k.replace("현황 관계: ", "")}</td><td>{num(v)}</td><td className="bar-cell"><Bar value={v as number} max={relMax} /></td></tr>
              ))}
              <tr className="sum"><td>합계</td><td>{num(snap["현황 관계 합계"])}</td><td /></tr>
            </tbody>
          </table>
          <table className="admin-table">
            <tbody>
              <tr><td>못 이은 인용(미수록)</td><td>{num(snap["현황 미수록"])}</td></tr>
              <tr><td>법령 단위 관계(조문 없이 법 전체를 가리킴)</td><td>{num(snap["현황 법령 단위 관계"])}</td></tr>
              <tr><td>관계도 캐시 / 담긴 관계</td><td>{num(cache.n)} / {num(cache.edges)}</td></tr>
              <tr><td>캐시 가장 최근 / 가장 오래된 생성</td><td>{cache.last ? kst(cache.last) : "–"} / {cache.first ? kst(cache.first) : "–"}</td></tr>
            </tbody>
          </table>
        </div>
      ) : <p className="admin-note">다음 매일 갱신부터 집계합니다.</p>}

      <h2>걸린 시간 추이 <small>(막대: 수집 · DB 갱신)</small></h2>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>날짜</th><th>수집</th><th>DB 갱신</th><th>합계</th><th className="bar-cell"></th></tr></thead>
          <tbody>
            {trend.map((r) => {
              const c = collectByDay.get(kst(r.finished_at).slice(0, 6));
              const cs = val(c?.stats, "걸린 초"), ds = val(r.stats, "걸린 초");
              return (
                <tr key={r.id}>
                  <td>{kst(r.finished_at)}</td><td>{c ? minutes(cs) : "–"}</td><td>{minutes(ds)}</td><td>{minutes(cs + ds)}</td>
                  <td className="bar-cell"><span className="admin-stack"><i className="a" style={{ width: `${(cs / trendMax) * 50}%` }} /><i className="b" style={{ width: `${(ds / trendMax) * 50}%` }} /></span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>최근 매일 갱신 30회</h2>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr><th>끝난 시각</th><th>결과</th><th>걸린 시간</th><th>새 판</th><th>넣은 관계</th><th>지운 관계</th><th>영향 체계</th><th>캐시</th><th>새 미수록</th><th>시행예정 +/−</th><th>AI($)</th></tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className={r.status === "실패" ? "bad" : ""} title={r.error ?? String(r.stats?.["비고"] ?? "")}>
                <td>{kst(r.finished_at)}</td>
                <td>{r.status}</td>
                <td>{minutes(r.stats?.["걸린 초"] ?? runMinutes(r) * 60)}</td>
                <td>{num(sum(r.stats, ...NEW_KEYS))}</td>
                <td>{num(sum(r.stats, ...INS_KEYS))}</td>
                <td>{num(sum(r.stats, ...DEL_KEYS))}</td>
                <td>{num(r.stats?.["영향받은 체계"])}</td>
                <td>{num(r.stats?.["관계도 캐시 다시 만듦"])}</td>
                <td>{num(r.stats?.["못 찾음 표시: 미수록"])}</td>
                <td>{num(val(r.stats, "시행예정 넣음"))} / {num(val(r.stats, "시행예정 지움"))}</td>
                <td>{typeof r.stats?.["AI 이번 달 사용액(달러)"] === "number" ? (r.stats["AI 이번 달 사용액(달러)"] as number).toFixed(2) : "–"}</td>
              </tr>
            ))}
            {!runs.length && <tr><td colSpan={11}>아직 실행 기록이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>

      {s && (
        <details className="admin-details">
          <summary>마지막 매일 갱신 세부 통계 ({kst(last.finished_at)})</summary>
          <div className="admin-groups">
            {grouped(s).map(([g, rows]) => (
              <table key={g} className="admin-table">
                <thead><tr><th colSpan={2}>{g}</th></tr></thead>
                <tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{num(v)}</td></tr>)}</tbody>
              </table>
            ))}
          </div>
        </details>
      )}

      <h2>수집 상세</h2>
      {collects.length ? (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th>끝난 시각</th><th>결과</th><th>위치</th><th>걸린 시간</th>
                {collectSources.map((l) => <th key={l}>{l}<br /><small>목록 · 저장 · 실패 · 분</small></th>)}<th>목록 재시도</th></tr>
            </thead>
            <tbody>
              {collects.map((c) => (
                <tr key={c.id} className={c.status === "실패" ? "bad" : ""} title={c.error ?? ""}>
                  <td>{kst(c.finished_at)}</td><td>{c.status}</td><td>{String(c.stats?.["실행 위치"] ?? "")}</td><td>{minutes(c.stats?.["걸린 초"])}</td>
                  {collectSources.map((l) => (
                    <td key={l}>{c.stats?.[`${l} 목록`] == null ? "–" : `${num(c.stats[`${l} 목록`])} · ${num(c.stats[`${l} 저장`])} · ${num(c.stats[`${l} 실패`])} · ${num(c.stats[`${l} 분`])}`}</td>
                  ))}
                  <td>{Object.entries((c.stats?.["목록 재시도"] ?? {}) as Record<string, number>).map(([k, v]) => `${k} ${v}`).join(", ") || "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="admin-note">다음 수집부터 기록합니다.</p>}

      <div className="admin-grid">
        <section>
          <h2>아침 감시 이력</h2>
          {watches.length ? (
            <table className="admin-table">
              <thead><tr><th>시각</th><th>결과</th><th>첫 화면</th><th>관계도</th><th>문서 관계도</th></tr></thead>
              <tbody>
                {watches.map((w) => (
                  <tr key={w.id} className={w.status === "경고" ? "bad" : ""} title={((w.stats?.["문제"] ?? []) as string[]).join("\n")}>
                    <td>{kst(w.finished_at)}</td><td>{w.status}</td>
                    <td>{num(w.stats?.["첫 화면 초"])}초</td>
                    <td>{num(w.stats?.["관계도 API(주민등록법) 초"])}초</td>
                    <td>{num(w.stats?.["문서 관계도 API(인천광역시 도시계획 조례) 초"])}초</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="admin-note">내일 09:00부터 기록합니다.</p>}
        </section>
        <section>
          <h2>실패·경고 이력</h2>
          {fails.length ? (
            <table className="admin-table wrap">
              <thead><tr><th>시각</th><th>작업</th><th>내용</th></tr></thead>
              <tbody>
                {fails.map((f) => (
                  <tr key={f.id} className="bad">
                    <td>{kst(f.finished_at)}</td>
                    <td>{{ daily_update: "매일 갱신", collect_raw: "수집", watch: "아침 감시" }[f.job] ?? f.job}</td>
                    <td>{f.error ?? ((f.stats?.["문제"] ?? []) as string[]).join(" / ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="admin-note">기록된 실패·경고가 없습니다.</p>}
        </section>
      </div>

      <div className="admin-grid">
        <section>
          <h2>시행예정 판(월별)</h2>
          <table className="admin-table">
            <thead><tr><th>시행 월</th><th>판 수</th><th></th></tr></thead>
            <tbody>
              {pend.map((p) => <tr key={p.m}><td>{p.m}</td><td>{num(p.n)}</td><td className="bar-cell"><Bar value={p.n} max={pendMax} /></td></tr>)}
              <tr className={past.n ? "muted" : ""}><td>시행일 지난 판(화면에서 숨김)</td><td>{num(past.n)}</td><td /></tr>
            </tbody>
          </table>
        </section>
        <section>
          <h2>AI 사용액(월별)</h2>
          <table className="admin-table">
            <thead><tr><th>월</th><th>달러</th><th></th></tr></thead>
            <tbody>
              {months.map(([m, v]) => (
                <tr key={m}><td>{m}</td><td>${Number(v).toFixed(2)}</td><td className="bar-cell"><Bar value={Number(v)} max={AI_CAP} warn={Number(v) >= AI_CAP * 0.8} /></td></tr>
              ))}
              {!months.length && <tr><td colSpan={3}>기록 없음</td></tr>}
            </tbody>
          </table>
        </section>
      </div>

      <div className="admin-grid">
        <section>
          <h2>최근 들어온 문서 20건</h2>
          <table className="admin-table wrap">
            <thead><tr><th>구분</th><th>이름</th><th>공포일</th><th>받은 시각</th></tr></thead>
            <tbody>
              {recent.map((d, i) => (
                <tr key={i}>
                  <td>{SRC[d.source]}{d.status === "시행예정" ? "(예정)" : ""}</td><td>{d.name}</td>
                  <td>{d.promulgated_at ? new Date(d.promulgated_at).toISOString().slice(0, 10) : "–"}</td><td>{kst(d.fetched_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>관계가 많은 관계도 캐시 10개</h2>
          <table className="admin-table wrap">
            <thead><tr><th>체계</th><th>관계</th><th>생성</th></tr></thead>
            <tbody>
              {bigCaches.map((c) => <tr key={c.name}><td>{c.name}</td><td>{num(c.n_edges)}</td><td>{kst(c.built_at)}</td></tr>)}
            </tbody>
          </table>
        </section>
      </div>

      <h2>이용 통계 <small>(최근 30일 · 검색·관계도 열기·카드 내려받기 횟수, 방문자 수는 세지 않음)</small></h2>
      {!usage ? (
        <p className="admin-note">이용 기록 표(usage_events)가 아직 운영 DB에 없습니다. db/schema.sql 끝의 표를 만들면 이때부터 쌓입니다.</p>
      ) : (
        <>
          <table className="admin-table">
            <thead><tr><th>날짜</th><th>검색</th><th>관계도</th><th>카드</th><th></th></tr></thead>
            <tbody>
              {usage.days.map((d) => (
                <tr key={d.d}><td>{d.d}</td><td>{num(d.search)}</td><td>{num(d.graph)}</td><td>{num(d.card)}</td>
                  <td className="bar-cell"><Bar value={d.search + d.graph + d.card} max={usageMax} /></td></tr>
              ))}
              {!usage.days.length && <tr><td colSpan={5}>기록 없음</td></tr>}
            </tbody>
          </table>
          <div className="admin-grid">
            <TopTable title="많이 찾은 검색어 20" rows={usage.terms} />
            <TopTable title="결과가 0건이었던 검색어 20" rows={usage.zero} />
          </div>
          <div className="admin-grid">
            <TopTable title="많이 연 관계도 20" rows={usage.graphs} />
            <TopTable title="연관법령카드를 많이 내려받은 법령 20" rows={usage.cards} />
          </div>
        </>
      )}

      <p className="admin-note">실패한 줄에 마우스를 올리면 오류 내용이 보입니다. 실패하거나 갱신이 늦으면 GitHub 이슈로도 알림이 갑니다.</p>
    </main>
  );
}
