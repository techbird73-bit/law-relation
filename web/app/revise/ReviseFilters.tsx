"use client";
// 정비 화면의 고르기 상자: 소관기관, 문서 종류, 옛 이름, '바뀐 뒤 개정하고도 남은 것만'. 고르면 바로 주소를 바꿔 다시 보인다
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Loader from "../Loader";
import OrgPick, { type OrgLists } from "../OrgPick";

export function ReviseOrg({ g: g0, a1: b1, a2: b2, ...lists }: OrgLists & { g: string; a1: string; a2: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [[g, a1, a2], set] = useState([g0, b1, b2]);
  const pick = (ng: string, n1: string, n2: string) => {
    set([ng, n1, n2]);
    if (ng && !n1) return; // 구분만 고른 상태. 기관까지 골라야 찾는다
    const p = new URLSearchParams(n1 ? { g: ng, a1: n1, ...(n2 && { a2: n2 }) } : {});
    start(() => router.push(`/revise?${p}`, { scroll: false }));
  };
  return (
    <>
      <OrgPick {...lists} g={g} a1={a1} a2={a2} onPick={pick} />
      {pending && <Loader label="고칠 곳을 모으고 있습니다" />}
    </>
  );
}

type Props = {
  base: Record<string, string>; // 기관 조건(g·a1·a2)
  src: string; old: string; only: boolean;
  sources: [string, string, number][]; olds: [string, number][];
};

export function ReviseOptions({ base, src, old, only, sources, olds }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (next: { src?: string; old?: string; only?: boolean }) => {
    const v = { src, old, only, ...next };
    const p = new URLSearchParams({ ...base, ...(v.src && { src: v.src }), ...(v.old && { old: v.old }), ...(v.only && { only: "1" }) });
    start(() => router.push(`/revise?${p}`, { scroll: false }));
  };
  return (
    <div className="search-opts">
      {sources.length > 1 && (
        <label>
          종류
          <select value={src} onChange={(e) => go({ src: e.target.value })}>
            <option value="">전체</option>
            {sources.map(([k, name, n]) => <option key={k} value={k}>{name} ({n.toLocaleString()})</option>)}
          </select>
        </label>
      )}
      <label>
        옛 이름
        <select value={old} onChange={(e) => go({ old: e.target.value })}>
          <option value="">전체 {olds.length.toLocaleString()}종</option>
          {old && !olds.some(([o]) => o === old) && <option value={old}>{old}</option>}
          {olds.map(([o, n]) => <option key={o} value={o}>{o} ({n.toLocaleString()})</option>)}
        </select>
      </label>
      <label className="revise-only">
        <input type="checkbox" checked={only} onChange={(e) => go({ only: e.target.checked })} />
        바뀐 뒤 개정하고도 남은 것만
      </label>
      {pending && <Loader label="결과를 다시 정리하고 있습니다" />}
    </div>
  );
}
