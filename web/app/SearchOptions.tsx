"use client";
// 검색 결과 위의 정렬·종류·기관 선택 상자. 고르면 바로 주소(?t=&sort=&kind=&org=)를 바꿔 다시 찾는다
import { useRouter } from "next/navigation";
import { SORTS } from "@/lib/searchSort";

type Props = {
  q: string; t: string; sort: string; org: string; orgs: string[]; orgLabel: string;
  kind?: string; kinds?: [string, number][];
};

export default function SearchOptions({ q, t, sort, org, orgs, orgLabel, kind = "", kinds }: Props) {
  const router = useRouter();
  const go = (next: { sort?: string; org?: string; kind?: string }) => {
    const p = new URLSearchParams({ q });
    if (t !== "law") p.set("t", t);
    const s = next.sort ?? sort;
    const o = next.org ?? org;
    const k = next.kind ?? kind;
    if (s !== "rel") p.set("sort", s);
    if (k) p.set("kind", k);
    if (o) p.set("org", o);
    router.push(`/?${p}`);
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
      <label>
        {orgLabel}
        <select value={org} onChange={(e) => go({ org: e.target.value })}>
          <option value="">전체</option>
          {/* 주소에 목록에 없는 기관이 들어와도 지금 거른 값이 보이게 한다 */}
          {org && !orgs.includes(org) && <option value={org}>{org}</option>}
          {orgs.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    </div>
  );
}
