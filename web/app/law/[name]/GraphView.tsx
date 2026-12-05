"use client";
// 관계도 화면(법령 체계, 또는 행정규칙·자치법규 문서 하나): API에서 데이터를 받아 마인드맵·조문 목록·상세 패널을 그린다
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Graph } from "@/lib/graph";
import type { AmendResult } from "@/lib/amend";
import type { FocusInfo, MountApi } from "@/lib/mindmap";
import Loader from "../../Loader";
import { track } from "../../Track";
import AmendPanel from "./AmendPanel";
import AmendChanges, { amendCounts, type AiView } from "./AmendChanges";

// 개정안 입력 칸을 놓는 자리(2026-12-02 사용자 "지금 시안으로 해보고 맘에 안들면 팝업으로 바꿀 수 있게"):
// "inline"은 오른쪽 상세 칸 머리, "popup"은 관계도 위 오른쪽에 뜨는 창. 같은 AmendPanel을 쓰므로 이 값만 바꾸면 된다
const AMEND_LAYOUT: "inline" | "popup" = "inline";

// api를 주면 그 질의로 받는다(행정규칙·자치법규: doc=출처:문서ID). 연관법령카드(엑셀)는 법령 체계만 만든다
export default function GraphView({ name, api, kindLabel }: { name: string; api?: string; kindLabel?: string }) {
  const query = api ?? `name=${encodeURIComponent(name)}`;
  const root = useRef<HTMLDivElement>(null);
  // 관계도 PNG·PDF 저장(mindmap.ts가 lw-save 이벤트로 알림)은 늘 1초를 넘겨(2026-12-03 측정 PNG 0.8~1.3초·PDF 3~4.5초) 바로 가운데 알림을 띄운다
  const [saving, setSaving] = useState<string | null>(null);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const on = (e: Event) => setSaving((e as CustomEvent<string | null>).detail);
    el.addEventListener("lw-save", on);
    return () => el.removeEventListener("lw-save", on);
  }, []);
  const [state, setState] = useState<"loading" | "ok" | string>("loading");
  // 연관법령카드는 만드는 데 15~30초 걸린다(11-22 운영 측정: 지방자치법 30초). 브라우저에 맡기면 그동안 아무 표시가 없어 직접 받아 저장한다
  const [card, setCard] = useState<"" | "busy" | string>("");
  const cardHref = `/api/card?name=${encodeURIComponent(name)}`;
  // 개정안 분석: 관계도가 알려 주는 기준 조문(focus), 입력 칸 열림, 분석 결과, 겹쳐 보기 켬. 법령 체계 관계도에만 둔다(1단계)
  const api_ = useRef<MountApi | null>(null);
  const [focus, setFocus] = useState<FocusInfo | null>(null);
  const [amendOpen, setAmendOpen] = useState(false);
  // r: 규칙 결과(AI를 돌리면 AI 개념차용을 합친 결과로 바뀜), text: 그 결과를 낸 개정안 본문, ai: AI 요약
  const [amend, setAmend] = useState<{ id: string; r: AmendResult & { ai?: boolean }; text: string; ai?: AiView } | null>(null);
  const [overlay, setOverlay] = useState(true);
  const amendable = !api && !!focus;
  const onFocus = useCallback((a: FocusInfo | null) => setFocus((p) => (p?.id === a?.id ? p : a)), []);
  // 다른 조문으로 옮기면 입력 칸은 열어 둔 채 그 조문 본문으로 새로 채우고(AmendPanel key), 앞 조문의 분석 결과는 지운다
  useEffect(() => { if (amend && focus?.id !== amend.id) setAmend(null); }, [focus, amend]);
  useEffect(() => { if (!focus) { setAmendOpen(false); setAmend(null); } }, [focus]);
  // 결과·겹쳐 보기 켬이 바뀌면 관계도에 알린다
  useEffect(() => {
    api_.current?.setAmend(amend && overlay ? { id: amend.id, changes: amend.r.changes } : null);
  }, [amend, overlay]);
  const onResult = useCallback((r: AmendResult | null, text?: string) => {
    setAmend((p) => (r && focus ? { id: focus.id, r, text: text ?? "" } : p && !r ? null : p));
    if (r) setOverlay(true);
  }, [focus]);
  const closeAmend = useCallback(() => { setAmendOpen(false); setAmend(null); }, []);
  const downloadCard = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    // 새 탭·새 창으로 여는 클릭은 브라우저에 맡긴다
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (card === "busy") return;
    setCard("busy");
    try {
      const res = await fetch(cardHref);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `카드를 만들지 못했습니다(${res.status})`);
      }
      const file = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "") || `${name}_연관법령카드.xlsx`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setCard("");
      track("card", name);
    } catch (err) {
      setCard(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    let dispose: (() => void) | undefined;
    setFocus(null);
    let alive = true;
    setState("loading");
    (async () => {
      try {
        const res = await fetch(`/api/graph?${query}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || `불러오기 실패(${res.status})`);
        // 법제처 원본에 본문 조문이 없는 문서(첨부파일로만 내거나 부칙만 있음, 행정규칙·자치법규 약 1,200건)는 빈 관계도 대신 까닭을 알린다
        // 이용 기록: 관계도를 연 것으로 센다(조문이 없는 문서도 연 것). 행정규칙·자치법규는 문서 열쇠도 남긴다
        if (alive) track("graph", name, api ? { doc: new URLSearchParams(api).get("doc") ?? api } : {});
        if (!Object.keys((body as Graph).articles ?? {}).length) {
          if (alive) setState("empty");
          return;
        }
        const { mount } = await import("@/lib/mindmap");
        if (!alive || !root.current) return;
        setState("ok");
        const m = mount(root.current, body as Graph, { onFocus });
        api_.current = m;
        dispose = () => { api_.current = null; m.dispose(); };
      } catch (e) {
        if (alive) setState(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { alive = false; dispose?.(); };
  }, [query, name, api, onFocus]);

  const panel = amendOpen && focus ? <AmendPanel key={focus.id} focus={focus} onResult={onResult} onClose={closeAmend} /> : null;
  const n = amend ? amendCounts(amend.r) : null;
  // 불러오기 실패(없는 법령 등): 빈 틀과 단추 대신 까닭과 다시 찾는 길만 보여 준다
  const failed = state !== "ok" && state !== "loading" && state !== "empty";
  const blank = state === "empty" || failed;

  return (
    <div className="graph-page" ref={root}>
      {/* 머리: 2열·2줄 격자. 윗줄은 법령 이름 | 검색창, 아랫줄은 건수 요약 | 같은 크기 단추 둘(줄마다 가운데를 맞춤, 2026-12-03 사용자 요청) */}
      <header>
        <h1 id="title">{name} 관계도</h1>
        <div className="head-sub">
          {/* summary는 mount()가 채운다. React가 다시 그려도 덮어쓰지 않게 상태 문구는 따로 둔다 */}
          <span className="sub" id="summary"></span>
          {kindLabel && <span className="tag doc-kind">{kindLabel}</span>}
          {card && card !== "busy" && <span className="sub" role="alert">{card}</span>}
        </div>
        <form action="/" className="searchform mini" role="search">
          <input name="q" type="search" placeholder="다른 법령·규칙 찾기(이름·약칭)" aria-label="법령·행정규칙·자치법규 이름이나 약칭" />
          <button type="submit" className="btn">찾기</button>
        </form>
          {!api && !failed && <div className="head-btns">
            {/* 연관법령카드(엑셀): 서버가 만들어 바로 내려받게 한다. 필요도 '하'와 같은 법령 안 인용은 빠진다 */}
            <a className="btn head-btn card-dl" href={cardHref} download onClick={downloadCard} aria-busy={card === "busy"}
              title="조문별 연관법령을 엑셀로 내려받습니다(필요도 '하'와 같은 법령 안 인용은 빠짐)">
              {/* 표 문서 위에 아래 화살표: 엑셀 파일을 내려받는다는 뜻 */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
                <path d="M14 3v6h6" />
                <path d="M12 12v6M9 15.5l3 3 3-3" />
              </svg>
              연관법령카드 내려받기
              <span className="tag">XLSX</span>
            </a>
            {/* 법령 전체 개정안(서식 파일로 올림)은 따로 화면을 둔다. 지금 고른 조문의 법령(시행령 등)을 먼저 고른 채 연다 */}
            <a className="btn head-btn amend-law-btn" href={`/amend/${encodeURIComponent(name)}${focus ? `?law=${focus.law}` : ""}`}
              title="현행 조문을 채운 서식(엑셀·한글)을 내려받아 고쳐 올리면 조문이 어떻게 바뀌는지 보여 줍니다">
              {/* 문서 위에 연필: 개정안을 쓴다는 뜻 */}
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5" />
                <path d="M14 3v6h6v3" />
                <path d="M18.5 14.5l2 2L15 22h-2v-2z" />
              </svg>
              법령 전체 개정안
              <span className="tag">분석</span>
            </a>
          </div>}
      </header>
      {state === "empty" && (
        <section className="panel empty-doc" role="status">
          <h2>본문 조문이 없는 문서입니다</h2>
          <p>법제처가 이 문서의 내용을 조문으로 나누지 않고 첨부파일로만 제공하거나, 부칙만 담고 있어 이어진 관계를 찾을 조문이 없습니다.</p>
          <p><a className="btn" href={`https://www.law.go.kr/${kindLabel ?? "법령"}/${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer">
            국가법령정보센터에서 원문 보기</a></p>
        </section>
      )}
      {failed && (
        <section className="panel empty-doc" role="alert">
          <h2>관계도를 열지 못했습니다</h2>
          <p>{state}</p>
          <p>이름이 바뀌었거나 현행이 아닌 법령·규칙일 수 있습니다. 위 검색창이나 <Link href="/">첫 화면</Link>에서 다시 찾아 주세요.</p>
        </section>
      )}
      <div className="tabbar" hidden={blank}>
        <div className="tabs" id="tabs" role="tablist" aria-label="관계 종류"></div>
        <div className="filters" id="filters"></div>
      </div>
      <main className="graph-main" hidden={blank}>
        <section className="panel" aria-label="조문 목록">
          <h2>조문</h2>
          <input id="search" type="search" placeholder="조문 번호나 제목으로 찾기" aria-label="조문 찾기" />
          <div id="list"></div>
        </section>
        <section className="panel graph-wrap" aria-label="관계 그래프">
          <div className="graph-bar">
            <div className="graph-bar-left">
              <span className="crumb" id="crumb"></span>
              {amend && n && <div className="amend-banner">
                <b>개정안 {overlay ? "겹쳐 보기" : "(현행만 보는 중)"}</b>
                {["생김", "사라짐", "점검"].map((k) => n[k] ? <span key={k} className={`am-badge am-${k === "생김" ? "add" : k === "사라짐" ? "del" : "chk"}`}>{k} {n[k]}</span> : null)}
                {!amend.r.changes.length && <span>바뀐 관계 없음</span>}
                <button type="button" className="btn" onClick={() => setOverlay((o) => !o)}>{overlay ? "현행만 보기" : "겹쳐 보기"}</button>
              </div>}
              <div className="orgchips" id="orgchips" hidden></div>
            </div>
            <span className="graph-btns">
              <button className="btn" id="orgbtn" type="button" aria-expanded="false" aria-controls="orgpanel">기관</button>{" "}
              <button className="btn" id="foldall" type="button">모두 펼치기</button>{" "}
              <button className="btn" id="overview" type="button">법령 전체 보기</button>
              {/* 지금 보이는 관계도를 파일로 내려받는다. 버튼 하나를 누르면 형식(PNG·PDF)을 고르는 작은 메뉴가 열린다. 보기 버튼과 구분되게 채운 색으로 둔다 */}
              <details className="save-menu">
                <summary className="btn save" title="지금 보이는 관계도를 파일로 내려받습니다"><span className="save-label">관계도 다운로드</span> ▾</summary>
                <div className="save-list" role="menu">
                  <button type="button" role="menuitem" data-save="png" title="화면 밖 부분까지 담은 그림 파일">PNG 그림</button>
                  <button type="button" role="menuitem" data-save="pdf" title="A4 한 장(큰 관계도는 A3)에 담은 문서">PDF 문서</button>
                </div>
              </details>
            </span>
          </div>
          <div className="orgpanel" id="orgpanel" role="dialog" aria-label="기관 거르기" hidden></div>
          <div id="cy"></div>
        </section>
        <section className="panel" aria-label="상세">
          <div className="detail-head">
            <h2>상세</h2>
            {amendable && !amendOpen && <button type="button" className="btn amend-open" onClick={() => setAmendOpen(true)}
              title="이 조문을 고친 개정안을 넣으면 관계가 어떻게 바뀌는지 보여 줍니다">개정안 입력</button>}
          </div>
          {AMEND_LAYOUT === "inline" && panel && <div className="amend-slot">{panel}</div>}
          <div id="detail"></div>
        </section>
      </main>
      {AMEND_LAYOUT === "popup" && panel && <div className="amend-pop" role="dialog" aria-label="개정안 입력">{panel}</div>}
      {amend && <AmendChanges result={amend.r} name={name} text={amend.text} ai={amend.ai} aiOn={!!amend.r.ai}
        onAi={(v) => setAmend((p) => (p && p.text === amend.text ? { ...p, r: { ...p.r, changes: v.changes }, ai: v } : p))} />}
      {state === "loading" && (
        <Loader label={`${name} 관계도를 엮고 있습니다`} sub="관계가 많은 법령은 처음 열 때 20초쯤 걸릴 수 있습니다." />
      )}
      {saving && <Loader label={`${name} 관계도를 ${saving.toUpperCase()}로 만들고 있습니다`} sub="화면 밖 부분까지 통째로 그리는 중입니다. 관계가 많으면 몇 초 걸릴 수 있습니다." />}
      {card === "busy" && (
        <Loader label={`${name} 연관법령카드를 만들고 있습니다`} sub="조문이 많은 법령은 30초쯤 걸릴 수 있습니다. 다 만들면 바로 내려받습니다." />
      )}
    </div>
  );
}
