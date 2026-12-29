"use client";
// 소관기관 고르기 상자: 중앙행정기관(부처 → 소속기관) 또는 지자체(광역 → 기초)를 단계별로 고른다. 첫 화면 검색과 정비 화면이 함께 쓴다
type Central = { name: string; type: string; subs: string[] };
type Local = { name: string; subs: string[] };
export type OrgLists = { central: Central[]; local: Local[]; types: string[] };
type Props = OrgLists & { g: string; a1: string; a2: string; onPick: (g: string, a1: string, a2: string) => void };

const subLabel = (wide: string, s: string) => (s === "본청" ? `${wide} 본청` : s === "교육청" ? `${wide}교육청` : s);

export default function OrgPick({ g, a1, a2, onPick, central, local, types }: Props) {
  const subs = (g === "c" ? central.find((c) => c.name === a1) : g === "l" ? local.find((l) => l.name === a1) : null)?.subs ?? [];
  return (
    <div className="org-pick" aria-label="소관기관 고르기">
      <select value={g} aria-label="기관 구분" onChange={(e) => onPick(e.target.value, "", "")}>
        <option value="">소관기관 전체</option>
        <option value="c">중앙행정기관</option>
        <option value="l">지자체</option>
      </select>
      {g === "c" && (
        <select value={a1} aria-label="부처" onChange={(e) => onPick(g, e.target.value, "")}>
          <option value="">부처 고르기</option>
          {types.map((t) => {
            const list = central.filter((c) => c.type === t);
            return list.length ? (
              <optgroup key={t} label={t}>{list.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}</optgroup>
            ) : null;
          })}
        </select>
      )}
      {g === "l" && (
        <select value={a1} aria-label="광역지자체" onChange={(e) => onPick(g, e.target.value, "")}>
          <option value="">광역지자체 고르기</option>
          {local.map((l) => <option key={l.name} value={l.name}>{l.name}</option>)}
        </select>
      )}
      {a1 && subs.length > 0 && (
        <select value={a2} aria-label={g === "c" ? "소속기관" : "기초지자체"} onChange={(e) => onPick(g, a1, e.target.value)}>
          <option value="">{g === "c" ? "소속기관 포함 전체" : "관할 전체(본청·교육청·기초)"}</option>
          {subs.map((s) => <option key={s} value={s}>{g === "l" ? subLabel(a1, s) : s}</option>)}
        </select>
      )}
    </div>
  );
}
