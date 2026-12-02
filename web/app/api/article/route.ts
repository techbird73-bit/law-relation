// 조문 전문 API. ?law=법령id&key=조문키 → {id, text}(id는 개정안 분석에 쓰는 조문 번호). 관계도 데이터는 본문을 앞부분만 담으므로 상세 패널이 전문을 따로 받는다
import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";

export const runtime = "nodejs";

const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

export async function GET(req: NextRequest) {
  const law = Number(req.nextUrl.searchParams.get("law"));
  const key = req.nextUrl.searchParams.get("key") ?? "";
  if (!Number.isSafeInteger(law) || law <= 0 || !key || key.length > 40) {
    return NextResponse.json({ error: "법령 id와 조문 키가 필요합니다" }, { status: 400 });
  }
  const [row] = await q<{ id: number; content: string | null }>(
    "select id::float8 id, content from articles where law_id = $1 and article_key = $2 limit 1", [law, key]);
  if (!row) return NextResponse.json({ error: "조문을 찾지 못했습니다" }, { status: 404 });
  return NextResponse.json({ id: row.id, text: row.content ?? "" }, { headers: { "Cache-Control": CACHE } });
}
