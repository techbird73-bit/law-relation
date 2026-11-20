"use client";
// 첫 화면 검색창: 소관기관(중앙행정기관: 부처 → 소속기관 / 지자체: 광역 → 기초)을 단계별로 고르고 검색어를 넣는다.
// 기관을 고르면 검색어 없이도 찾고, 고르지 않으면 검색어가 있어야 한다. 찾는 동안 화면 가운데에 처리 중 표시를 띄운다
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import Loader from "./Loader";

type Central = { name: string; type: string; subs: string[] };
type Local = { name: string; subs: string[] };
type Props = {
  q: string; g: string; a1: string; a2: string; t: string;
  central: Central[]; local: Local[]; types: string[];
};

const subLabel = (wide: string, s: string) => (s === "본청" ? `${wide} 본청` : s === "교육청" ? `${wide}교육청` : s);

export default function SearchForm(p: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [g, setG] = useState(p.g === "c" || p.g === "l" ? p.g : "");
  const [a1, setA1] = useState(p.a1);
  const [a2, setA2] = useState(p.a2);
  const [msg, setMsg] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const centralTop = p.central.find((c) => c.name === a1);
  const localTop = p.local.find((l) => l.name === a1);
  const subs = g === "c" ? centralTop?.subs ?? [] : g === "l" ? localTop?.subs ?? [] : [];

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
        <div className="org-pick" aria-label="소관기관 고르기">
          <select value={g} aria-label="기관 구분" onChange={(e) => { setG(e.target.value); setA1(""); setA2(""); }}>
            <option value="">소관기관 전체</option>
            <option value="c">중앙행정기관</option>
            <option value="l">지자체</option>
          </select>
          {g === "c" && (
            <select value={a1} aria-label="부처" onChange={(e) => { setA1(e.target.value); setA2(""); }}>
              <option value="">부처 고르기</option>
              {p.types.map((t) => {
                const list = p.central.filter((c) => c.type === t);
                return list.length ? (
                  <optgroup key={t} label={t}>{list.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</optgroup>
                ) : null;
              })}
            </select>
          )}
          {g === "l" && (
            <select value={a1} aria-label="광역지자체" onChange={(e) => { setA1(e.target.value); setA2(""); }}>
              <option value="">광역지자체 고르기</option>
              {p.local.map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
            </select>
          )}
          {a1 && subs.length > 0 && (
            <select value={a2} aria-label={g === "c" ? "소속기관" : "기초지자체"} onChange={(e) => setA2(e.target.value)}>
              <option value="">{g === "c" ? "소속기관 포함 전체" : "관할 전체(본청·교육청·기초)"}</option>
              {subs.map((s) => <option key={s} value={s}>{g === "l" ? subLabel(a1, s) : s}</option>)}
            </select>
          )}
        </div>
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
