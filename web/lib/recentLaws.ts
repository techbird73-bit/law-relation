// 최근 공포된 법령(법률·시행령·시행규칙)을 공포일별로 묶고, 타법개정은 따로 모으는 순수 함수
import { baseName } from "./labels.ts";

// current: 같은 이름의 현행본이 있어 관계도를 열 수 있는지(새로 제정돼 아직 시행 전이면 false)
export type RecentRow = { name: string; kind: string; authority: string; change: string; promulgated: string; effective: string | null; current: boolean };
export type RecentLaw = { name: string; kind: string; authority: string; change: string; effective: string[]; href: string | null };
export type RecentDay = { date: string; laws: RecentLaw[]; byOther: RecentLaw[] };

// 담당자가 먼저 볼 것: 새 법령, 통째로 바뀐 법령, 일부 바뀐 법령 순
const CHANGE_ORDER = ["제정", "폐지제정", "전부개정", "일부개정"];
const rank = (c: string) => (CHANGE_ORDER.includes(c) ? CHANGE_ORDER.indexOf(c) : CHANGE_ORDER.length);

export function groupRecent(rows: RecentRow[]): RecentDay[] {
  const days = new Map<string, Map<string, RecentLaw>>();
  for (const r of rows) {
    const day = days.get(r.promulgated) ?? new Map<string, RecentLaw>();
    days.set(r.promulgated, day);
    // 같은 날 같은 개정이 현행본과 시행예정본(시행일만 다름)으로 두 번 들어 있으면 하나로 합치고 시행일을 모은다
    const key = `${r.name}\u0000${r.change}`;
    const law = day.get(key) ?? { name: r.name, kind: r.kind, authority: r.authority, change: r.change, effective: [], href: null };
    if (r.effective && !law.effective.includes(r.effective)) law.effective.push(r.effective);
    if (r.current) law.href = `/law/${encodeURIComponent(baseName(r.name))}`;
    day.set(key, law);
  }
  return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, day]) => {
    const all = [...day.values()].sort((a, b) => rank(a.change) - rank(b.change) || a.name.localeCompare(b.name, "ko"));
    for (const l of all) l.effective.sort();
    return { date, laws: all.filter((l) => l.change !== "타법개정"), byOther: all.filter((l) => l.change === "타법개정") };
  });
}

const kst = (d: Date) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

/** 첫 화면 '마지막 갱신' 문구. 공포가 없는 주말·공휴일에 갱신이 안 된 것으로 보이지 않게, 오늘 갱신했는데 오늘 공포분이 없으면 그렇다고 적는다 */
export function updatedLabel(finished: Date | null, latestDay: string | undefined, now: Date): string {
  if (!finished) return "";
  const at = kst(finished), today = kst(now).slice(0, 10);
  return `마지막 갱신 ${at}${at.startsWith(today) && latestDay !== today ? " · 오늘 공포된 법령 없음" : ""}`;
}
