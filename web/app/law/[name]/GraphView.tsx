"use client";
// 관계도 화면(법령 체계, 또는 행정규칙·자치법규 문서 하나): API에서 데이터를 받아 마인드맵·조문 목록·상세 패널을 그린다
import { useEffect, useRef, useState } from "react";
import type { Graph } from "@/lib/graph";
import Loader from "../../Loader";
import { track } from "../../Track";

// api를 주면 그 질의로 받는다(행정규칙·자치법규: doc=출처:문서ID). 연관법령카드(엑셀)는 법령 체계만 만든다
export default function GraphView({ name, api, kindLabel }: { name: string; api?: string; kindLabel?: string }) {
  const query = api ?? `name=${encodeURIComponent(name)}`;
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | string>("loading");
  // 연관법령카드는 만드는 데 15~30초 걸린다(11-22 운영 측정: 지방자치법 30초). 브라우저에 맡기면 그동안 아무 표시가 없어 직접 받아 저장한다
  const [card, setCard] = useState<"" | "busy" | string>("");
  const cardHref = `/api/card?name=${encodeURIComponent(name)}`;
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
        dispose = mount(root.current, body as Graph);
      } catch (e) {
        if (alive) setState(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { alive = false; dispose?.(); };
  }, [query, name, api]);

  return (
    <div className="graph-page" ref={root}>
      <header>
        <h1 id="title">{name} 관계도</h1>
        {/* summary는 mount()가 채운다. React가 다시 그려도 덮어쓰지 않게 상태 문구는 따로 둔다 */}
        <span className="sub" id="summary"></span>
        {/* 연관법령카드(엑셀): 서버가 만들어 바로 내려받게 한다. 필요도 '하'와 같은 법령 안 인용은 빠진다 */}
        {kindLabel && <span className="tag doc-kind">{kindLabel}</span>}
        {!api && <a className="btn card-dl" href={cardHref} download onClick={downloadCard} aria-busy={card === "busy"}
          title="조문별 연관법령을 엑셀로 내려받습니다(필요도 '하'와 같은 법령 안 인용은 빠짐)">
          {/* 표 문서 위에 아래 화살표: 엑셀 파일을 내려받는다는 뜻 */}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
            <path d="M14 3v6h6" />
            <path d="M12 12v6M9 15.5l3 3 3-3" />
          </svg>
          연관법령카드 내려받기
          <span className="tag">XLSX</span>
        </a>}
        {card && card !== "busy" && <span className="sub" role="alert">{card}</span>}
        {state !== "ok" && state !== "loading" && state !== "empty" && <span className="sub" role="status">{state}</span>}
        <form action="/" className="searchform mini" role="search">
          <input name="q" type="search" placeholder="다른 법령·규칙 찾기(이름·약칭)" aria-label="법령·행정규칙·자치법규 이름이나 약칭" />
          <button type="submit" className="btn">찾기</button>
        </form>
      </header>
      {state === "empty" && (
        <section className="panel empty-doc" role="status">
          <h2>본문 조문이 없는 문서입니다</h2>
          <p>법제처가 이 문서의 내용을 조문으로 나누지 않고 첨부파일로만 제공하거나, 부칙만 담고 있어 이어진 관계를 찾을 조문이 없습니다.</p>
          <p><a className="btn" href={`https://www.law.go.kr/${kindLabel ?? "법령"}/${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer">
            국가법령정보센터에서 원문 보기</a></p>
        </section>
      )}
      <div className="tabbar" hidden={state === "empty"}>
        <div className="tabs" id="tabs" role="tablist" aria-label="관계 종류"></div>
        <div className="filters" id="filters"></div>
      </div>
      <main className="graph-main" hidden={state === "empty"}>
        <section className="panel" aria-label="조문 목록">
          <h2>조문</h2>
          <input id="search" type="search" placeholder="조문 번호나 제목으로 찾기" aria-label="조문 찾기" />
          <div id="list"></div>
        </section>
        <section className="panel graph-wrap" aria-label="관계 그래프">
          <div className="graph-bar">
            <div className="graph-bar-left">
              <span className="crumb" id="crumb"></span>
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
          <h2>상세</h2>
          <div id="detail"></div>
        </section>
      </main>
      {state === "loading" && (
        <Loader label={`${name} 관계도를 엮고 있습니다`} sub="관계가 많은 법령은 처음 열 때 20초쯤 걸릴 수 있습니다." />
      )}
      {card === "busy" && (
        <Loader label={`${name} 연관법령카드를 만들고 있습니다`} sub="조문이 많은 법령은 30초쯤 걸릴 수 있습니다. 다 만들면 바로 내려받습니다." />
      )}
    </div>
  );
}
