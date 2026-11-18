"use client";
// 검색 결과 위의 정렬·소관부처 선택 상자. 고르면 바로 주소(?sort=&org=)를 바꿔 다시 찾는다
import { useRouter } from "next/navigation";
import { SORTS } from "@/lib/searchSort";

export default function SearchOptions({ q, sort, org, orgs }: { q: string; sort: string; org: string; orgs: string[] }) {
  const router = useRouter();
  const go = (next: { sort?: string; org?: string }) => {
    const p = new URLSearchParams({ q });
    const s = next.sort ?? sort;
    const o = next.org ?? org;
    if (s !== "rel") p.set("sort", s);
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
      <label>
        소관부처
        <select value={org} onChange={(e) => go({ org: e.target.value })}>
          <option value="">전체</option>
          {orgs.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    </div>
  );
}
