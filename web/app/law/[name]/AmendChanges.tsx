"use client";
// 개정안 관계 변화 목록: 결과·종류·방향·상대 조문·사유 표. 들어오는 점검이 한 법령에 많으면 접어 묶고, 엑셀(새 양식)로 내려받는다
import { useState } from "react";
import type { AmendChange, AmendResult } from "@/lib/amend";

const KIND_CLS: Record<string, string> = { "생김": "add", "후보": "add", "사라짐": "del", "점검": "chk" };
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

export default function AmendChanges({ result, name }: { result: AmendResult; name: string }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState("");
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
      <td><span className={`am-badge am-${KIND_CLS[c.kind]}`}>{c.kind}</span></td>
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
        {result.changes.length > 0 && <button type="button" className="btn xl-btn" onClick={download} aria-busy={busy === "만드는 중…"}>변화 목록 내려받기 XLSX</button>}
      </div>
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
      <p className="amend-hint">개념차용 &apos;후보&apos;는 용어 사전으로 찾은 것이라 확인이 필요합니다. 사라짐·점검은 지금 관계 자료에서 정확히 찾습니다.</p>
    </section>
  );
}

const focusLabel = (r: AmendResult) => {
  const k = r.article.key;
  return /^\d{6}$/.test(k) ? `제${Number(k.slice(0, 4))}조${Number(k.slice(4)) ? "의" + Number(k.slice(4)) : ""}` : k;
};
