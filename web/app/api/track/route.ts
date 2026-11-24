// 이용 기록 받기 API. 화면이 검색·관계도 열기·카드 내려받기를 알려 오면 usage_events에 한 줄 넣는다(IP 등 개인정보는 남기지 않음)
import { NextRequest } from "next/server";
import { q } from "@/lib/db";
import { cleanEvent } from "@/lib/track";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 2000;

export async function POST(req: NextRequest) {
  // 다른 사이트에서 보내는 기록은 받지 않는다(브라우저가 Origin을 붙여 보낸다)
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.nextUrl.host) return new Response(null, { status: 403 });
  const text = await req.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const ev = cleanEvent(body);
  if (!ev) return new Response(null, { status: 400 });
  try {
    await q("insert into usage_events (kind, target, detail) values ($1, $2, $3)", [ev.kind, ev.target, ev.detail]);
  } catch (e) {
    // 기록이 실패해도 이용자 화면에는 영향이 없다(표가 아직 없을 때 포함). 서버 로그에만 남긴다
    console.error("이용 기록 실패:", e instanceof Error ? e.message : e);
  }
  return new Response(null, { status: 204 });
}
