"use client";
// 법령 전체 개정안 화면: ① 법령 고르고 서식 내려받기 ② 고친 서식 올리기(브라우저에서 읽음) ③ 오류 목록 또는 현행↔개정안 조문 대비
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { checkForm, joinHead, KINDS, type Checked, type CurArticle, type FormMeta, type Item, type Kind } from "@/lib/amendLawForm";
import { readForm } from "@/lib/amendLawFile";
import { textDiff } from "@/lib/textDiff";

type Law = { id: number; name: string };
type Cur = { meta: FormMeta; arts: CurArticle[] };
const BADGE: Record<Kind, string> = { 변경: "am-chk", "이동·변경": "am-chk", 이동: "am-base", 신설: "am-add", 삭제: "am-del", 유지: "am-keep" };
const MAX_FILE = 30 * 1024 * 1024; // 서식 파일 크기 상한(민법 서식도 1MB 안쪽)

export default function AmendLawView({ base, laws, initial }: { base: string; laws: Law[]; initial: number }) {
  const [lawId, setLawId] = useState(initial);
  const [cur, setCur] = useState<Cur | null>(null);
  const [curErr, setCurErr] = useState("");
  const [file, setFile] = useState<{ name: string; status: string } | null>(null);
  const [res, setRes] = useState<Checked | null>(null);
  const [show, setShow] = useState<Kind | "바뀐 것" | "전체">("바뀐 것");
  const [open, setOpen] = useState<number | null>(null);
  const law = laws.find((l) => l.id === lawId)!;

  // 법령을 바꾸면 현행 조문을 새로 받고, 앞 결과는 지운다(주소의 ?law=도 바꿔 새로고침해도 같은 법령)
  useEffect(() => {
    let alive = true;
    setCur(null); setCurErr(""); setRes(null); setFile(null); setOpen(null);
    history.replaceState(null, "", `?law=${lawId}`);
    fetch(`/api/amend/law?law=${lawId}`)
      .then((r) => r.json().then((j) => (r.ok ? j : Promise.reject(new Error(j.error || `현행 조문을 받지 못했습니다(${r.status})`)))))
      .then((j: Cur) => { if (alive) setCur(j); })
      .catch((e) => { if (alive) setCurErr(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [lawId]);

  const onFile = async (f: File | undefined) => {
    if (!f || !cur) return;
    setRes(null); setOpen(null); setShow("바뀐 것");
    if (f.size > MAX_FILE) { setFile({ name: f.name, status: "파일이 너무 큽니다(30MB까지)" }); return; }
    setFile({ name: f.name, status: "읽는 중…" });
    try {
      const form = await readForm(f.name, await f.arrayBuffer());
      setRes(checkForm(form, cur.meta, cur.arts));
      setFile({ name: f.name, status: "" });
    } catch (e) {
      setFile({ name: f.name, status: e instanceof Error ? e.message : String(e) });
    }
  };

  const changed = (i: Item) => i.kind !== "유지";
  const rows = useMemo(() => (res ? res.items.filter((i) => show === "전체" || (show === "바뀐 것" ? changed(i) : i.kind === show)) : []), [res, show]);
  const nChanged = res ? res.items.filter(changed).length : 0;

  return (
    <main className="amend-law">
      <header className="amend-law-head">
        <h1>{base} 전부개정안 분석</h1>
        <Link className="btn" href={`/law/${encodeURIComponent(base)}`}>관계도로 돌아가기</Link>
      </header>
      <p className="amend-hint">현행 조문을 채운 서식을 내려받아 고친 뒤 올리면, 현행과 견주어 조문이 어떻게 바뀌는지 보여 줍니다. 올린 파일은 이 브라우저 안에서만 읽고 서버로 보내지 않습니다.</p>

      <section className="panel amend-step">
        <h2><span className="step-no">1</span>법령 고르고 서식 내려받기</h2>
        {laws.length > 1 && <div className="amend-modes" role="tablist" aria-label="법령">
          {laws.map((l) => <button key={l.id} type="button" role="tab" className="btn" aria-selected={l.id === lawId} onClick={() => setLawId(l.id)}>{l.name}</button>)}
        </div>}
        <div className="amend-acts">
          <a className="btn" href={`/api/amend/template?law=${lawId}&fmt=xlsx`} download>엑셀 서식 <span className="fmt-tag">XLSX</span></a>
          <a className="btn" href={`/api/amend/template?law=${lawId}&fmt=hwpx`} download>한글 서식 <span className="fmt-tag">HWPX</span></a>
          <span className="amend-hint">{cur ? `「${law.name}」 현행 조문 ${cur.arts.length.toLocaleString()}개가 채워져 있습니다. 바뀐 곳만 고치면 됩니다.` : curErr || "현행 조문을 불러오는 중…"}</span>
        </div>
        <details className="amend-guide"><summary>서식 쓰는 법</summary><ol>
          <li>‘현행 조문번호’ 칸은 고치지 마세요. 조문 번호가 바뀌면 ‘개정 조문번호’만 고칩니다.</li>
          <li>바뀐 조문은 제목·본문만 고칩니다. 본문 앞에 ‘제○조(제목)’은 쓰지 않습니다.</li>
          <li>새 조문은 줄을 넣고 현행 조문번호를 비운 채 씁니다. 없앨 조문은 본문에 ‘삭제’라고 씁니다.</li>
          <li>부칙은 맨 아래 ‘부칙’ 표(엑셀은 ‘부칙’ 시트)에 씁니다. 한글 파일은 HWPX로 저장해 올립니다.</li>
        </ol></details>
      </section>

      <section className="panel amend-step">
        <h2><span className="step-no">2</span>고친 서식 올리기</h2>
        <label className={`amend-drop${cur ? "" : " off"}`} onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".xlsx,.hwpx" disabled={!cur} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
          <b>파일을 끌어다 놓거나 눌러서 고르세요</b>
          <span className="amend-hint">엑셀(.xlsx) 또는 한글(.hwpx) 서식</span>
        </label>
        {file && <p className="amend-status" role="status">{file.name}{file.status && ` · ${file.status}`}</p>}
      </section>

      {res && <section className="panel amend-step amend-result" aria-label="조문 대비 결과">
        <h2><span className="step-no">3</span>{res.errors.length ? "서식을 고쳐 주세요" : "조문 대비"}</h2>
        {res.errors.length > 0 ? <>
          <p className="amend-hint">아래 {res.errors.length.toLocaleString()}곳을 고쳐 다시 올려 주세요. 줄 번호는 조문 표의 머리 줄을 1로 센 번호입니다(엑셀은 행 번호와 같습니다).</p>
          <ul className="amend-issues err">{res.errors.slice(0, 200).map((e, i) => <li key={i}>{e.line ? <b>{e.line}번째 줄</b> : null} {e.msg}</li>)}</ul>
        </> : <>
          <div className="amend-chips" role="tablist" aria-label="보기">
            {(["바뀐 것", ...KINDS, "전체"] as const).map((k) => {
              const n = k === "바뀐 것" ? nChanged : k === "전체" ? res.items.length : res.counts[k];
              return (k === "바뀐 것" || k === "전체" || n > 0) && <button key={k} type="button" role="tab" className="btn" aria-selected={show === k}
                onClick={() => { setShow(k); setOpen(null); }}>{k !== "바뀐 것" && k !== "전체" && <span className={`am-badge ${BADGE[k]}`}>{k}</span>}{k === "바뀐 것" || k === "전체" ? k : ""} {n.toLocaleString()}</button>;
            })}
          </div>
          {res.warnings.length > 0 && <ul className="amend-issues">{res.warnings.slice(0, 50).map((w, i) => <li key={i}>{w.line ? <b>{w.line}번째 줄</b> : null} {w.msg}</li>)}</ul>}
          {rows.length === 0 ? <p className="amend-hint">{nChanged ? "이 종류는 없습니다." : "현행과 같습니다. 바뀐 조문이 없습니다."}</p> :
            <div className="amend-table-wrap"><table className="amend-table">
              <thead><tr><th>구분</th><th>현행</th><th>개정안</th><th>제목</th></tr></thead>
              <tbody>{rows.map((it, i) => <ItemRows key={i} it={it} open={open === i} onToggle={() => setOpen(open === i ? null : i)} />)}</tbody>
            </table></div>}
          {res.addenda && <p className="amend-hint">부칙 {res.addenda.length.toLocaleString()}자를 읽었습니다(부칙의 다른 법률 개정 대조는 다음 단계).</p>}
          <p className="amend-hint">관계 변화(인용·위임·특례·개념차용)와 함께 고칠 조문 분석은 다음 단계에서 이 화면에 붙습니다.</p>
        </>}
      </section>}
    </main>
  );
}

// 대비 표 한 줄. 누르면 아래 줄에 현행·개정안 본문의 바뀐 곳을 보인다
function ItemRows({ it, open, onToggle }: { it: Item; open: boolean; onToggle: () => void }) {
  const old = it.cur ? joinHead(it.cur.label, it.cur.title, it.cur.body) : "";
  const neu = it.neu ? joinHead(it.neu.label, it.neu.title, it.neu.body) : "";
  return <>
    <tr className="amend-row" onClick={onToggle} aria-expanded={open}>
      <td><span className={`am-badge ${BADGE[it.kind]}`}>{it.kind}</span></td>
      <td>{it.cur?.label ?? "—"}</td><td>{it.neu?.label ?? "—"}</td>
      <td>{it.neu?.title || it.cur?.title || ""}{it.neu && it.cur && it.neu.title !== it.cur.title && it.cur.title ? <span className="amend-hint"> (현행: {it.cur.title})</span> : null}</td>
    </tr>
    {open && <tr><td colSpan={4}><div className="amend-text">
      {old && neu ? textDiff(old, neu).map((p, i) => (p.op === "=" ? <span key={i}>{p.s}</span> : p.op === "-" ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>))
        : old ? <del>{old}</del> : <ins>{neu}</ins>}
    </div></td></tr>}
  </>;
}
