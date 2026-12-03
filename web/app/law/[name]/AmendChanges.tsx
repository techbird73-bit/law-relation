"use client";
// 개정안 관계 변화 목록: 결과·종류·방향·상대 조문·사유 표. 들어오는 점검이 한 법령에 많으면 접어 묶고, 엑셀(새 양식)로 내려받는다. AI로 더 보기(개념차용·함께 고칠 조문 요약)
import { useState } from "react";
import type { AmendChange, AmendResult } from "@/lib/amend";
import type { AiResult } from "@/lib/amendAi";
import Loader from "../../Loader";
import { useSlow } from "../../useSlow";

// AI 판정 결과 중 화면이 쓰는 것(changes는 규칙 결과 + AI 개념차용, picks.index는 changes 안 번호)
export type AiView = Pick<AiResult, "changes" | "summary" | "cost" | "dropped"> & { cached?: boolean };
type Change = AmendChange & { ai?: boolean };

const KIND_CLS: Record<string, string> = { "생김": "add", "후보": "add", "사라짐": "del", "점검": "chk" };
const AI_BUSY = "AI가 판정하는 중…";
const ORDER = ["사라짐", "생김", "후보", "점검"];
const GROUP_MIN = 2; // 같은 법령에서 들어오는 점검이 이만큼 이상이면 한 줄로 접는다(서식 하나가 같은 표기를 두 번 쓰는 일이 많다)
const dirText = (c: AmendChange) => (c.dir === "나감" ? "이 조문 →" : "→ 이 조문");
const lawOf = (c: AmendChange) => c.at?.name ?? c.target.replace(/\s*(제\d|\().*$/u, "");

type Line = { one: AmendChange } | { law: string; rows: AmendChange[] };

export function amendCounts(r: AmendResult) {
  const n: Record<string, number> = {};
  r.changes.forEach((c) => { const k = c.kind === "후보" ? "생김" : c.kind; n[k] = (n[k] ?? 0) + 1; });
  return n;
}

type Props = { result: AmendResult; name: string; text: string; ai?: AiView; aiOn: boolean; onAi: (v: AiView) => void };

export default function AmendChanges({ result, name, text, ai, aiOn, onAi }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
  const [aiBusy, setAiBusy] = useState("");
  const slowXlsx = useSlow(busy === "만드는 중…"); // 엑셀이 0.8초를 넘기면 가운데 알림
  // AI 판정: 누를 때만 부른다. 같은 본문으로 부르고, 결과는 부모가 관계도·목록에 합친다
  const runAi = async () => {
    setAiBusy(AI_BUSY);
    try {
      const res = await fetch("/api/amend/ai", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ article_id: result.article.id, text }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || `AI 판정 실패(${res.status})`);
      onAi(body as AiView);
      setAiBusy("");
    } catch (e) {
      setAiBusy(e instanceof Error ? e.message : String(e));
    }
  };
  const SRC = ["law", "admrul", "ordin"];
  const srcNo = (c: AmendChange) => { const i = SRC.indexOf(c.at?.source ?? ""); return i < 0 ? SRC.length : i; };
  // 결과 종류 → 출처(법령·행정규칙·자치법규) → 법령 이름 순. 같은 법령은 원래 순서(조문 순)를 지킨다
  const sorted = [...result.changes].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || srcNo(a) - srcNo(b) ||
    lawOf(a).localeCompare(lawOf(b), "ko"));
  // 점검(들어옴)은 법령별로 모아 GROUP_MIN개 이상이면 접는다
  const lines: Line[] = [];
  const groups = new Map<string, AmendChange[]>();
  sorted.forEach((c) => { if (c.kind === "점검" && c.dir === "들어옴") (groups.get(lawOf(c)) ?? groups.set(lawOf(c), []).get(lawOf(c))!).push(c); });
  const done = new Set<string>();
  sorted.forEach((c) => {
    const g = c.kind === "점검" && c.dir === "들어옴" ? groups.get(lawOf(c))! : null;
    if (!g || g.length < GROUP_MIN) { lines.push({ one: c }); return; }
    if (done.has(lawOf(c))) return;
    done.add(lawOf(c));
    lines.push({ law: lawOf(c), rows: g });
  });
  const n = amendCounts(result);

  const row = (c: AmendChange, i: number | string) => (
    <tr key={i}>
      <td><span className={`am-badge am-${KIND_CLS[c.kind]}`}>{c.kind}</span>{(c as Change).ai && <span className="am-badge am-ai" title="AI가 판정한 관계">AI</span>}</td>
      <td>{c.type}</td><td>{dirText(c)}</td><td>{c.target}</td><td>{c.reason}</td>
    </tr>
  );

  // 엑셀은 누를 때만 라이브러리를 받는다
  const download = async () => {
    setBusy("만드는 중…");
    try {
      const { default: ExcelJS } = await import("exceljs");
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("개정안 영향");
      ws.addRow([`${result.article.law} ${focusLabel(result)} 개정안 관계 변화 ${result.changes.length}건`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      const head = ws.addRow(["결과", "종류", "방향", "상대 조문", "사유"]);
      head.font = { bold: true };
      head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE3ECF8" } }; });
      sorted.forEach((c) => ws.addRow([c.kind, c.type, dirText(c), c.target, c.reason]));
      ws.columns = [{ width: 8 }, { width: 10 }, { width: 11 }, { width: 46 }, { width: 90 }];
      ws.views = [{ state: "frozen", ySplit: 3 }];
      if (ai) { // AI 요약 시트
        const s2 = wb.addWorksheet("AI 요약");
        s2.addRow(["요약", ai.summary.text]);
        s2.addRow([]);
        s2.addRow(["정도", "상대 조문", "함께 고칠 사유"]).font = { bold: true };
        ai.summary.picks.forEach((p) => s2.addRow([p.level, result.changes[p.index]?.target ?? "", p.reason]));
        s2.columns = [{ width: 8 }, { width: 50 }, { width: 70 }];
      }
      const blob = new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name}_${focusLabel(result)}_개정안영향.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      setBusy("");
    } catch (e) {
      setBusy(e instanceof Error ? `엑셀 실패: ${e.message}` : "엑셀 실패");
    }
  };

  return (
    <section className="panel amend-changes" aria-label="개정안 관계 변화">
      <div className="amend-changes-head">
        <h2>관계 변화 {result.changes.length.toLocaleString()}건</h2>
        {["생김", "사라짐", "점검"].map((k) => n[k] ? <span key={k} className={`am-badge am-${KIND_CLS[k]}`}>{k} {n[k]}</span> : null)}
        <span style={{ flex: 1 }} />
        {busy && <span className="amend-hint" role="status">{busy}</span>}
        {aiOn && !ai && <button type="button" className="btn ai-btn" onClick={runAi} disabled={aiBusy === AI_BUSY}
          title="새로 생기는 개념차용을 AI로 판정하고, 함께 고칠 조문을 요약합니다. 누르면 개정안 본문이 Anthropic(Claude)으로 보내집니다">AI로 더 보기</button>}
        {result.changes.length > 0 && <button type="button" className="btn xl-btn" onClick={download} aria-busy={busy === "만드는 중…"}>변화 목록 내려받기 XLSX</button>}
      </div>
      {aiOn && !ai && aiBusy && aiBusy !== AI_BUSY && <p className="amend-hint">{aiBusy}</p>}
      {slowXlsx && <Loader mark="compare" label="변화 목록 엑셀을 만들고 있습니다" sub="다 만들면 바로 내려받습니다." />}
      {aiBusy === AI_BUSY && <Loader mark="compare" label="AI가 판정하고 있습니다" sub="새로 생기는 개념차용을 판정하고 함께 고칠 조문을 요약합니다. 10초 안팎 걸립니다." />}
      {ai && <div className="ai-summary">
        <p><span className="am-badge am-ai">AI 요약</span>{ai.summary.text}</p>
        {ai.summary.picks.length > 0 && <ol>{ai.summary.picks.map((p, i) => (
          <li key={i}><span className={`am-badge ${p.level === "꼭" ? "am-del" : "am-chk"}`}>{p.level === "꼭" ? "꼭 고칠 곳" : "검토"}</span>
            <b>{result.changes[p.index]?.target}</b> — {p.reason}</li>))}</ol>}
        <p className="amend-hint">AI가 고른 것이라 틀릴 수 있습니다. 개념차용 정하는 조문은 자동 추정입니다.{ai.dropped ? ` 정하는 법률을 찾지 못한 용어 ${ai.dropped}개는 뺐습니다.` : ""}</p>
      </div>}
      {result.changes.length === 0 ? <p className="amend-hint">바뀐 관계가 없습니다(인용·위임·특례·개념차용 기준).</p> :
        <div className="amend-table-wrap"><table className="amend-table">
          <thead><tr><th>결과</th><th>종류</th><th>방향</th><th>상대 조문</th><th>사유</th></tr></thead>
          <tbody>
            {lines.map((l, i) => "one" in l ? row(l.one, i) : (
              open.has(l.law) ? l.rows.map((c, j) => row(c, `${i}-${j}`)).concat(
                <tr key={`${i}-f`} className="amend-fold"><td colSpan={5}><button type="button" className="btn"
                  onClick={() => setOpen((s) => { const t = new Set(s); t.delete(l.law); return t; })}>{l.law} 접기</button></td></tr>)
              : <tr key={i} className="amend-fold">
                  <td><span className="am-badge am-chk">점검</span></td><td>{[...new Set(l.rows.map((c) => c.type))].join("·")}</td><td>→ 이 조문</td>
                  <td>{l.law} {l.rows.length.toLocaleString()}곳</td>
                  <td><button type="button" className="btn" onClick={() => setOpen((s) => new Set(s).add(l.law))}>펼쳐 보기</button> {l.rows[0].reason}{l.rows.length > 1 ? " 등" : ""}</td>
                </tr>
            ))}
          </tbody>
        </table></div>}
      <p className="amend-hint">{ai ? "AI 표시는 AI가 판정한 새 개념차용입니다(사전 ‘후보’ 대신)." : "개념차용 ‘후보’는 용어 사전으로 찾은 것이라 확인이 필요합니다."} 사라짐·점검은 지금 관계 자료에서 정확히 찾습니다.</p>
    </section>
  );
}

const focusLabel = (r: AmendResult) => {
  const k = r.article.key;
  return /^\d{6}$/.test(k) ? `제${Number(k.slice(0, 4))}조${Number(k.slice(4)) ? "의" + Number(k.slice(4)) : ""}` : k;
};
