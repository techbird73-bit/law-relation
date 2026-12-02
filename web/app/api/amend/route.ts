// 개정안 영향 분석 API: POST { article_id, text } → 기준 조문을 개정안으로 바꿨을 때 관계 변화 목록. 개정안은 저장하지 않는다
import { NextRequest, NextResponse } from "next/server";
import { analyzeAmendment, MAX_TEXT } from "@/lib/amend";
import { aiEnabled } from "@/lib/amendAi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  let body: { article_id?: unknown; text?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON 본문이 필요합니다" }, { status: 400 }); }
  const id = Number(body.article_id);
  const text = typeof body.text === "string" ? body.text : "";
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "article_id(조문 번호)가 필요합니다" }, { status: 400 });
  if (text.length > MAX_TEXT) return NextResponse.json({ error: `개정안은 ${MAX_TEXT.toLocaleString()}자 이하로 넣어 주세요` }, { status: 413 });
  const r = await analyzeAmendment(id, text);
  if (!r) return NextResponse.json({ error: "현행 조문에서 찾지 못했습니다" }, { status: 404 });
  return NextResponse.json({ ...r, ai: aiEnabled() }, { headers: { "Cache-Control": "no-store" } }); // ai: AI 판정 단추를 보일지
}
