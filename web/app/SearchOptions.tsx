"use client";
// 검색 결과 위의 정렬·종류 선택 상자. 고르면 검색어·기관·탭은 그대로 두고 주소(?sort=&kind=)를 바꿔 다시 찾는다
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SORTS } from "@/lib/searchSort";
import Loader from "./Loader";

type Props = {
  base: Record<string, string>; // q·g·a1·a2·t 등 유지할 조건
  sort: string; kind?: string; kinds?: [string, number][];
};

export default function SearchOptions({ base, sort, kind = "", kinds }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const go = (next: { sort?: string; kind?: string }) => {
    const p = new URLSearchParams(Object.entries(base).filter(([, v]) => v));
    const s = next.sort ?? sort;
    const k = next.kind ?? kind;
    if (s !== "rel") p.set("sort", s);
    if (k) p.set("kind", k);
    start(() => router.push(`/?${p}`, { scroll: false }));
  };
  return (
    <div className="search-opts">
      <label>
        정렬
        <select value={sort} onChange={(e) => go({ sort: e.target.value })}>
          {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      {kinds && (
        <label>
          종류
          <select value={kind} onChange={(e) => go({ kind: e.target.value })}>
            <option value="">전체</option>
            {kind && !kinds.some(([k]) => k === kind) && <option value={kind}>{kind}</option>}
            {kinds.map(([k, n]) => <option key={k} value={k}>{k} ({n.toLocaleString()})</option>)}
          </select>
        </label>
      )}
      {pending && <Loader label="결과를 다시 정리하고 있습니다" />}
    </div>
  );
}
