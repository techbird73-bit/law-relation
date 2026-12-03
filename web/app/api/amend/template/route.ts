// 법령 전체 개정안 표준 서식 내려받기. ?law=법령id&fmt=xlsx|hwpx → 현행 조문을 채운 서식 파일
import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/guard";
import { loadLaw } from "@/lib/amendLaw";
import { buildHwpx, buildXlsx } from "@/lib/amendLawTemplate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", hwpx: "application/hwp+zip" } as const;

export async function GET(req: NextRequest) {
  const stop = guard(req, "amend-law");
  if (stop) return stop;
  const law = Number(req.nextUrl.searchParams.get("law"));
  const fmt = req.nextUrl.searchParams.get("fmt");
  if (!Number.isSafeInteger(law) || law <= 0 || (fmt !== "xlsx" && fmt !== "hwpx"))
    return NextResponse.json({ error: "법령 id와 형식(xlsx·hwpx)이 필요합니다" }, { status: 400 });
  const r = await loadLaw(law);
  if (!r) return NextResponse.json({ error: "현행 법령에서 찾지 못했습니다" }, { status: 404 });
  const buf = await (fmt === "xlsx" ? buildXlsx : buildHwpx)(r.meta, r.arts);
  const file = `${r.meta.name}_전부개정안_서식.${fmt}`;
  return new NextResponse(buf as BodyInit, { headers: {
    "Content-Type": TYPE[fmt],
    "Content-Disposition": `attachment; filename="form.${fmt}"; filename*=UTF-8''${encodeURIComponent(file)}`,
    "Cache-Control": "no-store",
  } });
}
