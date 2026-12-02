// 개정안 AI 판정 API: POST { article_id, text } → 규칙 결과 + AI 개념차용 + 함께 고칠 조문 요약. 'AI로 더 보기' 단추를 누를 때만 부른다
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { MAX_TEXT } from "@/lib/amend";
import { aiEnabled, analyzeWithAi, type AiResult } from "@/lib/amendAi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 비용 보호(인스턴스 메모리 기준이라 인스턴스마다 따로 센다. 2026-12-02 사용자 결정으로 Anthropic 월 한도는 걸지 않음)
const DAILY = Number(process.env.AI_DAILY_LIMIT ?? 200); // 인스턴스별 하루 AI 호출 상한
const PER_IP = 20, WINDOW = 10 * 60_000;                  // IP별 10분 20회
const CACHE_MAX = 300;
const g = globalThis as unknown as { __aiState?: { day: string; used: number; ips: Map<string, number[]>; cache: Map<string, AiResult> } };
const st = (g.__aiState ??= { day: "", used: 0, ips: new Map(), cache: new Map() });

export async function POST(req: NextRequest) {
  if (!aiEnabled()) return NextResponse.json({ error: "AI 판정이 꺼져 있습니다" }, { status: 503 });
  let body: { article_id?: unknown; text?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON 본문이 필요합니다" }, { status: 400 }); }
  const id = Number(body.article_id);
  const text = typeof body.text === "string" ? body.text : "";
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "article_id(조문 번호)가 필요합니다" }, { status: 400 });
  if (!text.trim()) return NextResponse.json({ error: "개정안 본문이 비어 있습니다" }, { status: 400 });
  if (text.length > MAX_TEXT) return NextResponse.json({ error: `개정안은 ${MAX_TEXT.toLocaleString()}자 이하로 넣어 주세요` }, { status: 413 });

  // 같은 (조문, 본문)은 다시 묻지 않는다
  const key = createHash("sha256").update(`${id}\n${text}`).digest("hex");
  const hit = st.cache.get(key);
  if (hit) return NextResponse.json({ ...hit, cached: true }, { headers: { "Cache-Control": "no-store" } });

  const now = Date.now(), day = new Date(now + 9 * 3600e3).toISOString().slice(0, 10);
  if (st.day !== day) { st.day = day; st.used = 0; }
  if (st.used >= DAILY) return NextResponse.json({ error: "오늘 AI 판정 사용량을 다 썼습니다. 내일 다시 써 주세요" }, { status: 429 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  const times = (st.ips.get(ip) ?? []).filter((t: number) => now - t < WINDOW);
  if (times.length >= PER_IP) return NextResponse.json({ error: "AI 판정을 너무 자주 눌렀습니다. 10분 뒤 다시 써 주세요" }, { status: 429 });
  times.push(now); st.ips.set(ip, times);
  if (st.ips.size > 5000) st.ips.clear();

  try {
    st.used++;
    const r = await analyzeWithAi(id, text);
    if (r === null) return NextResponse.json({ error: "현행 조문에서 찾지 못했습니다" }, { status: 404 });
    if (r === "same") return NextResponse.json({ error: "현행과 같아 판정할 것이 없습니다" }, { status: 400 });
    // 금액만 남긴다(개정안 본문은 로그에 남기지 않음)
    console.log(`amend-ai ${id} $${r.cost.toFixed(5)} 변화 ${r.changes.length} 오늘 ${st.used}/${DAILY}`);
    if (st.cache.size >= CACHE_MAX) st.cache.delete(st.cache.keys().next().value!);
    st.cache.set(key, r);
    return NextResponse.json({ ...r, cached: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("amend-ai 실패", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "AI 판정에 실패했습니다. 잠시 뒤 다시 눌러 주세요" }, { status: 502 });
  }
}
