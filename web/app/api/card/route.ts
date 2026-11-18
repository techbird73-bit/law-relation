// 연관법령카드 내려받기 API. ?name=법률이름 → 체계(법률·시행령·시행규칙) 하나의 카드 엑셀(.xlsx)
import { NextRequest, NextResponse } from "next/server";
import { buildCard } from "@/lib/card";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const name = (req.nextUrl.searchParams.get("name") ?? "").trim();
  if (!name || name.length > 100) return NextResponse.json({ error: "법령 이름이 필요합니다" }, { status: 400 });
  const card = await buildCard(name);
  if (!card) return NextResponse.json({ error: "현행 법령에서 찾지 못했습니다" }, { status: 404 });
  const file = `${card.base.replace(/[\\/:*?"<>|]/g, "")}_연관법령카드.xlsx`;
  return new Response(new Uint8Array(card.file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      // 한글 파일 이름은 filename*에 UTF-8로 싣고, 옛 브라우저용 filename에는 영문 이름을 둔다
      "Content-Disposition": `attachment; filename="law-card.xlsx"; filename*=UTF-8''${encodeURIComponent(file)}`,
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
    },
  });
}
