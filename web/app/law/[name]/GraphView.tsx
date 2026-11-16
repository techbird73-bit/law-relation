"use client";
// 법령 체계 관계도 화면: API에서 데이터를 받아 마인드맵·조문 목록·상세 패널을 그린다
import { useEffect, useRef, useState } from "react";
import type { Graph } from "@/lib/graph";

export default function GraphView({ name }: { name: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | string>("loading");

  useEffect(() => {
    let dispose: (() => void) | undefined;
    let alive = true;
    setState("loading");
    (async () => {
      try {
        const res = await fetch(`/api/graph?name=${encodeURIComponent(name)}`);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || `불러오기 실패(${res.status})`);
        const { mount } = await import("@/lib/mindmap");
        if (!alive || !root.current) return;
        setState("ok");
        dispose = mount(root.current, body as Graph);
      } catch (e) {
        if (alive) setState(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { alive = false; dispose?.(); };
  }, [name]);

  return (
    <div className="graph-page" ref={root}>
      <header>
        <h1 id="title">{name} 관계도</h1>
        {/* summary는 mount()가 채운다. React가 다시 그려도 덮어쓰지 않게 상태 문구는 따로 둔다 */}
        <span className="sub" id="summary"></span>
        {state !== "ok" && (
          <span className="sub" role="status">{state === "loading" ? "관계를 불러오는 중입니다… 관계가 많은 법령은 처음 열 때 20초쯤 걸릴 수 있습니다." : state}</span>
        )}
      </header>
      <div className="filters" id="filters" aria-label="관계 종류 보기"></div>
      <main className="graph-main">
        <section className="panel" aria-label="조문 목록">
          <h2>조문</h2>
          <input id="search" type="search" placeholder="조문 번호나 제목으로 찾기" aria-label="조문 찾기" />
          <div id="list"></div>
        </section>
        <section className="panel graph-wrap" aria-label="관계 그래프">
          <div className="graph-bar">
            <span className="crumb" id="crumb"></span>
            <span>
              <button className="btn" id="foldall" type="button">모두 펼치기·접기</button>{" "}
              <button className="btn" id="overview" type="button">법령 전체 보기</button>
            </span>
          </div>
          <div id="cy"></div>
        </section>
        <section className="panel" aria-label="상세">
          <h2>상세</h2>
          <div id="detail"></div>
        </section>
      </main>
    </div>
  );
}
