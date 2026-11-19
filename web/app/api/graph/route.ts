// 관계도 데이터 API. ?name=법률이름 → 체계 하나의 조문·관계 JSON. 미리 만든 저장분(graph_cache)이 있으면 그것을, 없으면 그 자리에서 만든다
import { gunzipSync } from "node:zlib";
import { NextRequest, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { buildDocGraph, buildGraph } from "@/lib/graph";
import { baseName } from "@/lib/labels";

export const runtime = "nodejs";
export const maxDuration = 60;

const CACHE = "public, s-maxage=86400, stale-while-revalidate=604800";

export async function GET(req: NextRequest) {
  // 행정규칙·자치법규 문서 하나: ?doc=admrul:문서ID 또는 ordin:문서ID(미리 만든 저장분 없이 그 자리에서 만든다)
  const doc = /^(admrul|ordin):(\d{1,20})$/.exec(req.nextUrl.searchParams.get("doc") ?? "");
  if (doc) {
    const g = await buildDocGraph(doc[1] as "admrul" | "ordin", doc[2]);
    if (!g) return NextResponse.json({ error: "현행 행정규칙·자치법규에서 찾지 못했습니다" }, { status: 404 });
    return NextResponse.json(g, { headers: { "Cache-Control": CACHE, "X-Graph-Source": "live" } });
  }
  const name = (req.nextUrl.searchParams.get("name") ?? "").trim();
  if (!name || name.length > 100) return NextResponse.json({ error: "법령 이름이 필요합니다" }, { status: 400 });

  // 저장분은 gzip JSON이다. Content-Encoding을 직접 달면 Next가 응답 압축을 따로 관리해 브라우저가 못 푸는 경우가 있어,
  // 여기서 풀어 보내고 전송 압축은 플랫폼에 맡긴다
  const [hit] = await q<{ data: Buffer }>("select data from graph_cache where name = $1", [baseName(name)]);
  if (hit) {
    return new Response(gunzipSync(hit.data), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": CACHE, "X-Graph-Source": "cache" },
    });
  }
  const g = await buildGraph(name);
  if (!g) return NextResponse.json({ error: "현행 법령에서 찾지 못했습니다" }, { status: 404 });
  return NextResponse.json(g, { headers: { "Cache-Control": CACHE, "X-Graph-Source": "live" } });
}
