"use client";
// 개정안 입력 칸: 기준 조문 전문을 채운 입력칸·바뀐 곳 보기를 두고, 입력을 멈추면 0.5초 뒤 /api/amend로 분석해 결과를 부모에 넘긴다(놓는 자리와 무관)
import { useEffect, useMemo, useRef, useState } from "react";
import type { AmendResult } from "@/lib/amend";
import type { FocusInfo } from "@/lib/mindmap";
import { textDiff } from "@/lib/textDiff";
import Loader from "../../Loader";

type Props = { focus: FocusInfo; onResult: (r: AmendResult | null, text?: string) => void; onClose: () => void };
type Mode = "now" | "edit" | "diff";
const MAX_TEXT = 20000; // 서버 lib/amend.ts MAX_TEXT와 같게
const SLOW_MS = 800; // 분석이 이보다 오래 걸릴 때만 가운데 알림을 띄운다(짧은 분석마다 깜빡이지 않게)

export default function AmendPanel({ focus, onResult, onClose }: Props) {
  const [orig, setOrig] = useState<{ id: number; text: string } | null>(null);
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<Mode>("edit");
  const [status, setStatus] = useState<"load" | "same" | "busy" | "done" | string>("load");
  const [took, setTook] = useState(0);
  const [slow, setSlow] = useState(false);
  const result = useRef(onResult);
  result.current = onResult;

  // 관계도 데이터의 본문은 앞 700자만 담으므로 전문과 조문 번호를 따로 받는다
  useEffect(() => {
    let alive = true;
    fetch(`/api/article?law=${focus.law}&key=${encodeURIComponent(focus.key)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`조문을 불러오지 못했습니다(${r.status})`))))
      .then((j: { id?: number; text: string }) => {
        // 예전에 캐시된 응답에는 조문 번호가 없다. 없으면 분석을 보내지 않는다
        if (typeof j.id !== "number") throw new Error("조문 번호를 받지 못했습니다. 잠시 뒤 다시 열어 주세요");
        if (alive) { setOrig({ id: j.id, text: j.text }); setDraft(j.text); setStatus("same"); }
      })
      .catch((e) => { if (alive) setStatus(e instanceof Error ? e.message : String(e)); });
    return () => { alive = false; };
  }, [focus.law, focus.key]);

  // 입력을 멈추면 0.5초 뒤 분석한다. 앞 요청이 돌고 있으면 끊는다
  useEffect(() => {
    if (!orig) return;
    if (draft === orig.text) { setStatus("same"); result.current(null); return; }
    if (draft.length > MAX_TEXT) { setStatus(`개정안은 ${MAX_TEXT.toLocaleString()}자 이하로 넣어 주세요`); return; }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setStatus("busy");
      const t0 = performance.now();
      try {
        const res = await fetch("/api/amend", { method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ article_id: orig.id, text: draft }) });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || `분석 실패(${res.status})`);
        setTook(performance.now() - t0);
        setStatus("done");
        result.current(body as AmendResult, draft);
      } catch (e) {
        if (!ctrl.signal.aborted) setStatus(e instanceof Error ? e.message : String(e));
      }
    }, 500);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [draft, orig]);

  // 분석이 SLOW_MS를 넘기면 관계도를 처음 열 때처럼 가운데 알림을 띄운다
  useEffect(() => {
    if (status !== "busy") { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [status]);

  const pieces = useMemo(() => (orig && mode === "diff" ? textDiff(orig.text, draft) : []), [orig, draft, mode]);
  // 바뀐 곳 보기를 열면 처음 바뀐 곳이 상자 가운데 오게 한다(긴 조문에서 바뀐 곳이 아래에 숨지 않게)
  const diffBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = diffBox.current, hit = box?.querySelector<HTMLElement>("del, ins");
    if (box && hit) box.scrollTop = Math.max(0, hit.offsetTop - box.offsetTop - box.clientHeight / 3);
  }, [pieces]);
  const changed = !!orig && draft !== orig.text;
  const MODES: [Mode, string][] = [["now", "현행"], ["edit", "개정안 고치기"], ["diff", "바뀐 곳 보기"]];

  return (
    <div className="amend-panel">
      <div className="amend-head">
        <b>개정안 · {focus.label} {focus.title}</b>
        <button type="button" className="btn" onClick={onClose} title="개정안을 닫고 현행 관계도로 돌아갑니다">닫기</button>
      </div>
      <div className="amend-modes" role="tablist" aria-label="본문 보기">
        {MODES.map(([m, label]) => (
          <button key={m} type="button" role="tab" className="btn" aria-selected={mode === m} onClick={() => setMode(m)}>{label}</button>
        ))}
      </div>
      {!orig ? <p className="amend-status" role="status">{status === "load" ? "현행 전문을 불러오는 중…" : status}</p> : <>
        {mode === "now" && <div className="amend-text">{orig.text}</div>}
        {mode === "edit" && <textarea className="amend-input" value={draft} onChange={(e) => setDraft(e.target.value)}
          spellCheck={false} aria-label="개정안 본문" rows={14} />}
        {mode === "diff" && <div className="amend-text" aria-label="바뀐 곳" ref={diffBox}>
          {pieces.map((p, i) => (p.op === "=" ? <span key={i}>{p.s}</span> : p.op === "-" ? <del key={i}>{p.s}</del> : <ins key={i}>{p.s}</ins>))}
          {!changed && <p className="amend-hint">아직 바꾼 곳이 없습니다. &apos;개정안 고치기&apos;에서 본문을 고쳐 보세요.</p>}
        </div>}
        <p className="amend-status" role="status">
          {status === "same" ? "현행과 같습니다. 고치면 0.5초 뒤 관계 변화를 분석합니다."
            : status === "busy" ? "분석 중…" : status === "done" ? `분석 완료 · ${(took / 1000).toFixed(1)}초 · 고치면 다시 분석합니다` : status}
        </p>
        <div className="amend-acts">
          <button type="button" className="btn" disabled={!changed} onClick={() => setDraft(orig.text)}>현행으로 되돌리기</button>
          <span className="amend-hint">개정안은 이 브라우저에만 있고 서버에 저장하지 않습니다.</span>
        </div>
      </>}
      {slow && <Loader mark="compare" label={`${focus.label} 개정안을 분석하고 있습니다`} sub="현행과 견주어 인용·위임·특례·개념차용이 어떻게 바뀌는지 찾는 중입니다. 처음 한 번은 5초쯤 걸릴 수 있습니다." />}
    </div>
  );
}
