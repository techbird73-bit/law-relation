"use client";
// 법령 전체 개정안 화면: ① 법령 고르고 서식 내려받기 ② 고친 서식 올리기(브라우저에서 읽음) ③ 오류 목록 또는 결과 탭(조문 대비·함께 고칠 조문·관계 변화)과 결과 엑셀
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { checkForm, joinHead, KINDS, type Checked, type CurArticle, type FormMeta, type Item, type Kind } from "@/lib/amendLawForm";
import { readForm } from "@/lib/amendLawFile";
import { textDiff } from "@/lib/textDiff";
import Loader from "@/app/Loader";
import { useSlow } from "@/app/useSlow";
import { buildResultXlsx, FIXES, groupFixes, mineLabel, requestAnalysis, type Analysis, type FixGroup } from "@/lib/amendLawResult";
import type { Fix, LawChange } from "@/lib/amendLawDiff";

type Law = { id: number; name: string };
type Cur = { meta: FormMeta; arts: CurArticle[] };
const BADGE: Record<Kind, string> = { 변경: "am-chk", "이동·변경": "am-chk", 이동: "am-base", 신설: "am-add", 삭제: "am-del", 유지: "am-keep" };
const MAX_FILE = 30 * 1024 * 1024; // 서식 파일 크기 상한(민법 서식도 1MB 안쪽)
const FIX_BADGE: Record<Fix, string> = { "번호 고침": "am-base", "근거 상실": "am-del", 점검: "am-chk" };
const KIND_BADGE: Record<LawChange["kind"], string> = { 생김: "am-add", 사라짐: "am-del", 점검: "am-chk", 후보: "am-base" };
type Tab = "대비" | "고칠" | "변화";
const HEAVY_FILE = 300 * 1024, HEAVY_ROWS = 3000; // 이보다 크면 읽기·엑셀 만들기가 1초를 넘길 수 있어 알림을 바로 띄운다
const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))); // 알림이 그려질 때까지 한 번 쉰다
const changed = (i: Item) => i.kind !== "유지";

export default function AmendLawView({ base, laws, initial }: { base: string; laws: Law[]; initial: number }) {
  const [lawId, setLawId] = useState(initial);
  const [cur, setCur] = useState<Cur | null>(null);
  const [curErr, setCurErr] = useState("");
  const [file, setFile] = useState<{ name: string; status: string } | null>(null);
  const [res, setRes] = useState<Checked | null>(null);
  const [show, setShow] = useState<Kind | "바뀐 것" | "전체">("바뀐 것");
  const [open, setOpen] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>("대비");
  const [ana, setAna] = useState<{ busy: boolean; data?: Analysis; err?: string }>({ busy: false });
  const [xlsx, setXlsx] = useState("");
  const [tpl, setTpl] = useState<{ fmt: "xlsx" | "hwpx" | ""; err: string }>({ fmt: "", err: "" });
  const [heavy, setHeavy] = useState(false); // 브라우저 안 계산(파일 읽기·엑셀 만들기)이 클 때: 계산하는 동안 화면이 멈춰 0.8초 타이머가 돌지 못하므로 알림을 먼저 그리고 시작한다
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

  // 서식 내려받기: 서버가 만드는 동안 가운데 알림을 띄우려고 직접 받아 저장한다(연관법령카드 내려받기와 같은 방식). 새 탭으로 여는 클릭은 브라우저에 맡긴다
  const getTemplate = async (e: React.MouseEvent<HTMLAnchorElement>, fmt: "xlsx" | "hwpx") => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (tpl.fmt) return;
    setTpl({ fmt, err: "" });
    try {
      const res = await fetch(`/api/amend/template?law=${lawId}&fmt=${fmt}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `서식을 만들지 못했습니다(${res.status})`);
      const file = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "") || `${law.name} 개정안 서식.${fmt}`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setTpl({ fmt: "", err: "" });
    } catch (err) {
      setTpl({ fmt: "", err: err instanceof Error ? err.message : String(err) });
    }
  };

  const onFile = async (f: File | undefined) => {
    if (!f || !cur) return;
    setRes(null); setOpen(null); setShow("바뀐 것"); setTab("대비"); setXlsx("");
    if (f.size > MAX_FILE) { setFile({ name: f.name, status: "파일이 너무 큽니다(30MB까지)" }); return; }
    setFile({ name: f.name, status: "읽는 중…" });
    if (f.size > HEAVY_FILE) { setHeavy(true); await paint(); }
    try {
      const form = await readForm(f.name, await f.arrayBuffer());
      setRes(checkForm(form, cur.meta, cur.arts));
      setFile({ name: f.name, status: "" });
    } catch (e) {
      setFile({ name: f.name, status: e instanceof Error ? e.message : String(e) });
    } finally { setHeavy(false); }
  };

  const rows = useMemo(() => (res ? res.items.filter((i) => show === "전체" || (show === "바뀐 것" ? changed(i) : i.kind === show)) : []), [res, show]);
  const nChanged = res ? res.items.filter(changed).length : 0;

  // 검사를 통과하고 바뀐 조문이 있으면 바로 관계를 분석한다(조문 짝과 바뀐 본문만 보냄). 새 파일을 올리거나 법령을 바꾸면 앞 요청은 버린다
  useEffect(() => {
    if (!res || res.errors.length || !cur || !res.items.some(changed)) { setAna({ busy: false }); return; }
    const ac = new AbortController();
    setAna({ busy: true });
    requestAnalysis(cur.meta.law, cur.meta.mst, res.items, ac.signal)
      .then((data) => setAna({ busy: false, data }))
      .catch((e) => { if (!ac.signal.aborted) setAna({ busy: false, err: e instanceof Error ? e.message : String(e) }); });
    return () => ac.abort();
  }, [res, cur]);
  const groups = useMemo(() => (ana.data ? groupFixes(ana.data.changes, law.name) : []), [ana.data, law.name]);
  const nFix = groups.reduce((n, g) => n + g.items.length, 0);

  // 0.8초를 넘기는 처리는 조문 개정안 분석과 같은 가운데 알림(두 쪽 견주기)을 띄운다
  const reading = file?.status === "읽는 중…", making = xlsx === "만드는 중…";
  const slow = useSlow(!cur && !curErr || !!tpl.fmt || reading || ana.busy || making) || heavy;
  const loader = !slow ? null
    : ana.busy ? { label: `「${law.name}」 개정안을 분석하고 있습니다`, sub: "현행과 견주어 인용·위임·특례·개념차용이 어떻게 바뀌는지, 다른 법령에서 함께 고칠 조문이 있는지 찾는 중입니다. 다른 법령에서 많이 인용하는 법령은 20초쯤 걸릴 수 있습니다." }
    : reading ? { label: "올린 서식을 읽고 있습니다", sub: "조문 번호와 본문을 현행과 견주는 중입니다. 파일은 이 브라우저 안에서만 읽습니다." }
    : making ? { label: "결과 엑셀을 만들고 있습니다", sub: "신구조문 대비·함께 고칠 조문·관계 변화 시트를 만드는 중입니다. 다 만들면 바로 내려받습니다." }
    : tpl.fmt ? { label: `「${law.name}」 ${tpl.fmt === "xlsx" ? "엑셀" : "한글"} 서식을 만들고 있습니다`, sub: "현행 조문을 채운 서식을 만드는 중입니다. 다 만들면 바로 내려받습니다." }
    : !cur && !curErr ? { label: `「${law.name}」 현행 조문을 불러오고 있습니다`, sub: "조문이 많은 법령은 몇 초 걸릴 수 있습니다." } : null;

  const saveXlsx = async () => {
    if (!res || !ana.data) return;
    setXlsx("만드는 중…");
    if (ana.data.changes.length + res.items.length > HEAVY_ROWS) { setHeavy(true); await paint(); }
    try {
      const buf = await buildResultXlsx(law.name, res.items, ana.data);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `${law.name} 개정안 분석.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setXlsx("");
    } catch (e) { setXlsx(`엑셀을 만들지 못했습니다(${e instanceof Error ? e.message : String(e)})`); }
    finally { setHeavy(false); }
  };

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
          <a className="btn" href={`/api/amend/template?law=${lawId}&fmt=xlsx`} download onClick={(e) => getTemplate(e, "xlsx")} aria-busy={tpl.fmt === "xlsx"}>엑셀 서식 <span className="fmt-tag">XLSX</span></a>
          <a className="btn" href={`/api/amend/template?law=${lawId}&fmt=hwpx`} download onClick={(e) => getTemplate(e, "hwpx")} aria-busy={tpl.fmt === "hwpx"}>한글 서식 <span className="fmt-tag">HWPX</span></a>
          {tpl.err && <span className="amend-status err" role="alert">{tpl.err}</span>}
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
        <h2><span className="step-no">3</span>{res.errors.length ? "서식을 고쳐 주세요" : "분석 결과"}</h2>
        {res.errors.length > 0 ? <>
          <p className="amend-hint">아래 {res.errors.length.toLocaleString()}곳을 고쳐 다시 올려 주세요. 줄 번호는 조문 표의 머리 줄을 1로 센 번호입니다(엑셀은 행 번호와 같습니다).</p>
          <ul className="amend-issues err">{res.errors.slice(0, 200).map((e, i) => <li key={i}>{e.line ? <b>{e.line}번째 줄</b> : null} {e.msg}</li>)}</ul>
        </> : <>
          <div className="amend-acts amend-tabs">
            <div className="amend-modes" role="tablist" aria-label="결과">
              <button type="button" role="tab" className="btn" aria-selected={tab === "대비"} onClick={() => setTab("대비")}>조문 대비 {nChanged.toLocaleString()}</button>
              <button type="button" role="tab" className="btn" aria-selected={tab === "고칠"} onClick={() => setTab("고칠")}>함께 고칠 조문 {ana.data ? nFix.toLocaleString() : ""}</button>
              <button type="button" role="tab" className="btn" aria-selected={tab === "변화"} onClick={() => setTab("변화")}>관계 변화 {ana.data ? ana.data.changes.length.toLocaleString() : ""}</button>
            </div>
            {ana.data && <button type="button" className="btn" onClick={saveXlsx} disabled={xlsx === "만드는 중…"}>결과 엑셀 <span className="fmt-tag">XLSX</span></button>}
            {xlsx && <span className="amend-hint" role="status">{xlsx}</span>}
          </div>
          {tab !== "대비" && nChanged > 0 && (ana.busy ? <p className="amend-status" role="status">관계를 분석하는 중… 다른 법령에서 많이 인용하는 법령은 20초쯤 걸립니다.</p>
            : ana.err ? <p className="amend-status err" role="alert">{ana.err}</p> : null)}
          {tab !== "대비" && nChanged === 0 && <p className="amend-hint">바뀐 조문이 없어 관계 변화도 없습니다.</p>}
          {tab === "대비" && <>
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
          </>}
          {tab === "고칠" && ana.data && <FixView groups={groups} self={law.name} />}
          {tab === "변화" && ana.data && <ChangeView changes={ana.data.changes} />}
        </>}
      </section>}
      {loader && <Loader mark="compare" label={loader.label} sub={loader.sub} />}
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

const PAGE = 300;
// 함께 고칠 조문: 법령별로 접어 두고, 연 법령만 줄을 그린다(큰 법령은 묶음이 수천 개)
function FixView({ groups, self }: { groups: FixGroup[]; self: string }) {
  const [only, setOnly] = useState<Fix | "전체">("전체");
  const [opened, setOpened] = useState<Set<string>>(() => new Set(groups[0]?.self ? [groups[0].law] : []));
  const [more, setMore] = useState(1);
  const shown = useMemo(() => groups.map((g) => (only === "전체" ? g : { ...g, items: g.items.filter((c) => c.fix === only) })).filter((g) => g.items.length), [groups, only]);
  const total = (f: Fix) => groups.reduce((n, g) => n + g.counts[f], 0);
  if (!groups.length) return <p className="amend-hint">다른 법령이나 이 법령 안에서 함께 고칠 조문을 찾지 못했습니다.</p>;
  const toggle = (law: string, open: boolean) => setOpened((s) => { const n = new Set(s); if (open) n.add(law); else n.delete(law); return n; });
  return <>
    <p className="amend-hint">개정안 때문에 고쳐야 할 수 있는 조문입니다. 번호 고침은 가리키던 조문 번호가 바뀐 것, 근거 상실은 가리키거나 위임하던 조문이 없어진 것, 점검은 가리키던 항·호나 용어가 바뀐 것입니다.</p>
    <div className="amend-chips" role="tablist" aria-label="구분">
      {(["전체", ...FIXES] as const).map((f) => <button key={f} type="button" role="tab" className="btn" aria-selected={only === f} onClick={() => { setOnly(f); setMore(1); }}>
        {f === "전체" ? `전체 ${groups.reduce((n, g) => n + g.items.length, 0).toLocaleString()}` : <><span className={`am-badge ${FIX_BADGE[f]}`}>{f}</span>{total(f).toLocaleString()}</>}</button>)}
      <span className="amend-hint">법령 {shown.length.toLocaleString()}개</span>
    </div>
    <div className="amend-groups">
      {shown.slice(0, more * 100).map((g) => <details key={g.law} open={opened.has(g.law)} onToggle={(e) => toggle(g.law, (e.target as HTMLDetailsElement).open)}>
        <summary><b>{g.self ? `${g.law}(이 법령 안)` : g.law}</b> <span className="amend-hint">{g.items.length.toLocaleString()}건 · {FIXES.filter((f) => g.counts[f]).map((f) => `${f} ${g.counts[f]}`).join(" · ")}</span>
          {!g.self && <a className="amend-link" href={`/law/${encodeURIComponent(g.law)}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>관계도</a>}</summary>
        {opened.has(g.law) && <ChangeTable rows={g.items} cols={["구분", "고칠 조문", `「${self}」 조문`, "사유"]} cell={(c) => [<span key="b" className={`am-badge ${FIX_BADGE[c.fix!]}`}>{c.fix}</span>, c.target, mineLabel(c), c.reason]} />}
      </details>)}
    </div>
    {shown.length > more * 100 && <button type="button" className="btn" onClick={() => setMore(more + 1)}>법령 더 보기({(shown.length - more * 100).toLocaleString()}개 남음)</button>}
  </>;
}

// 관계 변화 전체: 방향·관계로 거르고 300줄씩 보인다
function ChangeView({ changes }: { changes: LawChange[] }) {
  const [dir, setDir] = useState("전체"), [type, setType] = useState("전체");
  const rows = useMemo(() => changes.filter((c) => (dir === "전체" || c.dir === dir) && (type === "전체" || c.type === type)), [changes, dir, type]);
  if (!changes.length) return <p className="amend-hint">관계 변화가 없습니다.</p>;
  return <>
    <div className="amend-acts">
      <label className="amend-hint">방향 <select value={dir} onChange={(e) => setDir(e.target.value)}>{["전체", "나감", "들어옴"].map((x) => <option key={x}>{x}</option>)}</select></label>
      <label className="amend-hint">관계 <select value={type} onChange={(e) => setType(e.target.value)}>{["전체", "인용", "특례", "위임", "개념차용"].map((x) => <option key={x}>{x}</option>)}</select></label>
      <span className="amend-hint">{rows.length.toLocaleString()}건 · 나감은 이 법령 조문이 다른 조문을 가리키는 관계, 들어옴은 다른 법령 조문이 이 법령을 가리키는 관계입니다.</span>
    </div>
    <ChangeTable key={dir + type} rows={rows} cols={["변화", "방향·관계", "이 법령 조문", "상대", "사유"]}
      cell={(c) => [<span key="b" className={`am-badge ${c.fix ? FIX_BADGE[c.fix] : KIND_BADGE[c.kind]}`}>{c.fix ?? c.kind}</span>, `${c.dir} ${c.type}`, mineLabel(c), c.target, c.reason]} />
  </>;
}

function ChangeTable({ rows, cols, cell }: { rows: LawChange[]; cols: string[]; cell: (c: LawChange) => ReactNode[] }) {
  const [n, setN] = useState(PAGE);
  return <div className="amend-table-wrap"><table className="amend-table amend-change-table">
    <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
    <tbody>{rows.slice(0, n).map((c, i) => <tr key={i}>{cell(c).map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
    {rows.length > n && <tfoot><tr><td colSpan={cols.length}><button type="button" className="btn" onClick={() => setN(n + PAGE)}>{PAGE}줄 더 보기({(rows.length - n).toLocaleString()}줄 남음)</button></td></tr></tfoot>}
  </table></div>;
}
