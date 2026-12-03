// 법령 전체 개정안 API. GET ?law=법령id → { meta, arts }(조문 머리를 뗀 현행 조문, 올린 서식은 브라우저에서 이것과 견준다)
// POST { law, mst, pairs } → 관계 변화 분석. 파일은 보내지 않고 조문 짝과 바뀐 조문 본문만 받는다(큰 개정안은 gzip으로 줄여 보냄). 저장하지 않는다
import { gunzipSync, gzipSync } from "node:zlib";
import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/guard";
import { analyzeLaw, BadInput, loadLaw, type PairIn } from "@/lib/amendLaw";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

const MAX_BODY = 30 * 1024 * 1024; // 풀어낸 요청 상한(서식 전체 글자 상한 500만 자의 UTF-8 크기를 넉넉히 덮음)

export async function POST(req: NextRequest) {
  const stop = guard(req, "amend-law");
  if (stop) return stop;
  let body: { law?: unknown; mst?: unknown; pairs?: unknown };
  try {
    const raw = Buffer.from(await req.arrayBuffer());
    const text = req.headers.get("content-type")?.startsWith("application/gzip") ? gunzipSync(raw, { maxOutputLength: MAX_BODY }) : raw;
    body = JSON.parse(text.toString("utf-8"));
  } catch {
    return NextResponse.json({ error: "요청을 읽지 못했습니다. 화면을 새로 고친 뒤 다시 올려 주세요" }, { status: 400 });
  }
  const law = Number(body.law);
  if (!Number.isSafeInteger(law) || law <= 0 || typeof body.mst !== "string" || !Array.isArray(body.pairs) || body.pairs.length > 10_000)
    return NextResponse.json({ error: "법령 id·현행 판·조문 짝이 필요합니다" }, { status: 400 });
  try {
    const r = await analyzeLaw(law, body.mst, body.pairs as PairIn[]);
    // 조문 번호를 모두 미는 개정은 결과가 수 MB(전자정부법 2.2MB)라 함수 응답 상한(4.5MB)을 넘지 않게 gzip 파일로 줄여 보내고 브라우저가 푼다
    // (Content-Encoding 머리는 Next가 지워 버려 쓸 수 없다. 같은 문구가 많아 10분의 1 안쪽으로 준다)
    return new NextResponse(gzipSync(JSON.stringify(r)), { headers: { "Content-Type": "application/gzip", "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof BadInput) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
