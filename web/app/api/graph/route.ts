// 관계도 데이터 API. ?name=법률이름 → 체계 하나의 조문·관계 JSON. 하루 동안 CDN에 캐시한다
import { NextRequest, NextResponse } from "next/server";
import { buildGraph } from "@/lib/graph";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "").trim();
  if (!name || name.length > 100) return NextResponse.json({ error: "법령 이름이 필요합니다" }, { status: 400 });
  const g = await buildGraph(name);
  if (!g) return NextResponse.json({ error: "현행 법령에서 찾지 못했습니다" }, { status: 404 });
  return NextResponse.json(g, {
    headers: { "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800" },
  });
}
