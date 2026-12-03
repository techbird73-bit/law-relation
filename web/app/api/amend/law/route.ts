// 법령 전체 개정안 화면이 견줄 현행 조문 API. ?law=법령id → { meta, arts }(조문 머리를 뗀 본문). 올린 서식은 브라우저에서 이것과 견준다
import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/guard";
import { loadLaw } from "@/lib/amendLaw";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const stop = guard(req, "amend-law");
  if (stop) return stop;
  const law = Number(req.nextUrl.searchParams.get("law"));
  if (!Number.isSafeInteger(law) || law <= 0) return NextResponse.json({ error: "법령 id가 필요합니다" }, { status: 400 });
  const r = await loadLaw(law);
  if (!r) return NextResponse.json({ error: "현행 법령에서 찾지 못했습니다" }, { status: 404 });
  // 매일 갱신 뒤 바뀔 수 있어 한 시간만 캐시한다
  return NextResponse.json(r, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=3600" } });
}
