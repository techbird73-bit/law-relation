// 운영 대시보드(8-3): 매일 갱신 결과·최근 실행 이력·AI 사용액·관계도 캐시·시행예정 판 수를 한 화면에 보여 준다
import type { Metadata } from "next";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "운영 현황 · KorLawWeave", robots: { index: false, follow: false } };

const AI_CAP = 20; // 월 AI 상한(달러), pipeline/daily_update.py AI_CAP과 같게
type Stats = Record<string, number | string>;
type Run = { id: number; started_at: Date; finished_at: Date; status: string; stats: Stats | null; error: string | null };

const kst = (d: Date) =>
  new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
const n = (v: unknown) => (typeof v === "number" ? v.toLocaleString("ko-KR") : "–");
const sum = (s: Stats | null, ...keys: string[]) => keys.reduce((t, k) => t + (typeof s?.[k] === "number" ? (s[k] as number) : 0), 0);
const mins = (s: Stats | null) => (typeof s?.["걸린 초"] === "number" ? `${Math.round((s["걸린 초"] as number) / 60)}분` : "–");

export default async function AdminPage() {
  const month = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit" }).format(new Date());
  const [runs, [ck], [spend], [cache], [pend]] = await Promise.all([
    q<Run>("select id, started_at, finished_at, status, stats, error from run_log where job = 'daily_update' order by finished_at desc limit 30"),
    q<{ updated_at: Date; status: string }>("select updated_at, status from job_checkpoints where job = 'daily_update'"),
    q<{ cursor: Record<string, number> }>("select cursor from job_checkpoints where job = 'ai_spend'"),
    q<{ n: number; last: Date }>("select count(*)::int n, max(built_at) last from graph_cache"),
    q<{ n: number }>("select count(*)::int n from laws where source = 'law' and status = '시행예정'"),
  ]);
  const spent = Number(spend?.cursor?.[month] ?? 0);
  const last = runs[0];
  const s = last?.stats ?? null;
  const newVersions = sum(s, "law 새 판", "admrul 새 판", "ordin 새 판");
  const inserted = sum(s, "넣음: 인용·특례", "넣음: 위임", "넣음: 동반개정이력", "넣음: 개념차용");
  const stale = ck ? Date.now() - new Date(ck.updated_at).getTime() > 36 * 3600e3 : true;

  return (
    <main className="admin">
      <h1>운영 현황</h1>
      <section className="admin-cards">
        <div className={`admin-card${stale || last?.status === "실패" ? " bad" : ""}`}>
          <span>마지막 매일 갱신</span>
          <b>{ck ? kst(new Date(ck.updated_at)) : "기록 없음"}</b>
          <small>{last ? `${last.status} · ${mins(s)}` : "실행 기록 없음"}{stale ? " · 36시간 넘게 지남" : ""}</small>
        </div>
        <div className="admin-card">
          <span>새 판 / 넣은 관계</span>
          <b>{n(newVersions)} / {n(inserted)}</b>
          <small>영향받은 체계 {n(s?.["영향받은 체계"])} · 새 미수록 {n(s?.["못 찾음 표시: 미수록"])}</small>
        </div>
        <div className={`admin-card${spent >= AI_CAP * 0.8 ? " bad" : ""}`}>
          <span>이번 달 AI 사용액</span>
          <b>${spent.toFixed(2)}</b>
          <small>상한 ${AI_CAP} 중 {Math.round((spent / AI_CAP) * 100)}%</small>
        </div>
        <div className="admin-card">
          <span>관계도 캐시 / 시행예정 판</span>
          <b>{n(cache?.n)} / {n(pend?.n)}</b>
          <small>캐시 마지막 생성 {cache?.last ? kst(new Date(cache.last)) : "–"}</small>
        </div>
      </section>

      <h2>최근 실행 30회</h2>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr><th>끝난 시각</th><th>결과</th><th>걸린 시간</th><th>새 판</th><th>넣은 관계</th><th>지운 관계</th><th>영향 체계</th><th>캐시</th><th>새 미수록</th><th>AI($)</th></tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} className={r.status === "실패" ? "bad" : ""} title={r.error ?? String(r.stats?.["비고"] ?? "")}>
                <td>{kst(new Date(r.finished_at))}</td>
                <td>{r.status}</td>
                <td>{mins(r.stats)}</td>
                <td>{n(sum(r.stats, "law 새 판", "admrul 새 판", "ordin 새 판"))}</td>
                <td>{n(sum(r.stats, "넣음: 인용·특례", "넣음: 위임", "넣음: 동반개정이력", "넣음: 개념차용"))}</td>
                <td>{n(sum(r.stats, "관계 지움: 옛 판에서 다시 계산할 것", "관계 지움: 연혁이 된 판", "관계 지움: 옛 판 부칙에서 나온 동반개정이력"))}</td>
                <td>{n(r.stats?.["영향받은 체계"])}</td>
                <td>{n(r.stats?.["관계도 캐시 다시 만듦"])}</td>
                <td>{n(r.stats?.["못 찾음 표시: 미수록"])}</td>
                <td>{typeof r.stats?.["AI 이번 달 사용액(달러)"] === "number" ? (r.stats["AI 이번 달 사용액(달러)"] as number).toFixed(2) : "–"}</td>
              </tr>
            ))}
            {!runs.length && <tr><td colSpan={10}>아직 실행 기록이 없습니다.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="admin-note">실패한 실행은 줄에 마우스를 올리면 오류 내용이 보입니다. 실패하거나 갱신이 늦으면 GitHub 이슈로도 알림이 갑니다.</p>
    </main>
  );
}
