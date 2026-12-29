"use client";
// 첫 화면 검색창: 소관기관(중앙행정기관: 부처 → 소속기관 / 지자체: 광역 → 기초)을 단계별로 고르고 검색어를 넣는다.
// 기관을 고르면 검색어 없이도 찾고, 고르지 않으면 검색어가 있어야 한다. 찾는 동안 화면 가운데에 처리 중 표시를 띄운다
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Loader from "./Loader";
import OrgPick, { type OrgLists } from "./OrgPick";

type Props = OrgLists & { q: string; g: string; a1: string; a2: string; t: string };

export default function SearchForm(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [g, setG] = useState(p.g === "c" || p.g === "l" ? p.g : "");
  const [a1, setA1] = useState(p.a1);
  const [a2, setA2] = useState(p.a2);
  const [msg, setMsg] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const q = (input.current?.value ?? "").trim();
    if (!q && !a1) {
      setMsg(g ? "기관을 끝까지 고르거나 검색어를 넣어 주세요." : "검색어를 넣거나 소관기관을 골라 주세요.");
      input.current?.focus();
      return;
    }
    setMsg("");
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (a1) { sp.set("g", g); sp.set("a1", a1); if (a2) sp.set("a2", a2); }
    start(() => router.push(`/?${sp}`, { scroll: false }));
  };

  return (
    <>
      <form onSubmit={submit} className="searchform hero-search" role="search" noValidate>
        <OrgPick g={g} a1={a1} a2={a2} central={p.central} local={p.local} types={p.types}
          onPick={(ng, n1, n2) => { setG(ng); setA1(n1); setA2(n2); }} />
        <input ref={input} name="q" type="search" defaultValue={p.q}
          placeholder={a1 ? "검색어(비우면 고른 기관 소관 전부)" : "법령·행정규칙·자치법규 이름 (예: 주민등록법, 감리세부기준, 주차장 조례)"}
          aria-label="법령·행정규칙·자치법규 이름이나 약칭" aria-invalid={!!msg} aria-describedby={msg ? "search-msg" : undefined}
          onInput={() => msg && setMsg("")} autoFocus />
        <button type="submit" className="btn" disabled={pending}>찾기</button>
      </form>
      {msg && <p id="search-msg" className="search-msg" role="alert">{msg}</p>}
      {pending && <Loader label="법령을 찾고 있습니다" sub="조문과 관계를 엮는 중…" />}
    </>
  );
}
