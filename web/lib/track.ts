// 이용 기록(검색·관계도 열기·카드 내려받기) 한 건을 받아 표에 넣을 모양으로 다듬고, 이상한 값은 버린다
export const USAGE_KINDS = ["search", "graph", "card"] as const;
export type UsageKind = (typeof USAGE_KINDS)[number];
export type UsageEvent = { kind: UsageKind; target: string; detail: Record<string, string | number> };

const MAX_TARGET = 200;
const MAX_DETAIL_KEYS = 5;
const MAX_DETAIL_TEXT = 100;

export function cleanEvent(body: unknown): UsageEvent | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (!USAGE_KINDS.includes(b.kind as UsageKind)) return null;
  if (typeof b.target !== "string") return null;
  const target = b.target.trim().slice(0, MAX_TARGET);
  // 검색은 기관만 고르고 검색어를 비울 수 있다. 관계도·카드는 이름이 있어야 한다
  if (!target && b.kind !== "search") return null;
  const detail: Record<string, string | number> = {};
  if (b.detail && typeof b.detail === "object" && !Array.isArray(b.detail)) {
    for (const [k, v] of Object.entries(b.detail as Record<string, unknown>).slice(0, MAX_DETAIL_KEYS)) {
      if (k.length > 20) continue;
      if (typeof v === "number" && Number.isFinite(v)) detail[k] = v;
      else if (typeof v === "string" && v) detail[k] = v.slice(0, MAX_DETAIL_TEXT);
    }
  }
  return { kind: b.kind as UsageKind, target, detail };
}
