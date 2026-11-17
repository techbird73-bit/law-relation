// 배포 점검용: 환경변수가 있는지, DB에 붙는지만 알려 준다. 연결 정보 자체는 보여 주지 않는다
import { NextResponse } from "next/server";
import { q } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const url = process.env.WEB_DB_URL ?? "";
  const env = !url ? "없음" : /^postgres(ql)?:\/\/web_reader\./.test(url) ? "있음" : "형식이 다름(postgresql://web_reader.로 시작해야 함)";
  let db = "확인 안 함";
  if (url) {
    try {
      await q("select 1");
      db = "연결됨";
    } catch (e) {
      const err = e as { code?: string; message?: string };
      // 오류 문구에 주소가 섞일 수 있어 비밀번호 꼴은 지운다
      db = `실패: ${err.code ?? ""} ${(err.message ?? "").replace(/:\/\/[^@\s]+@/g, "://****@").slice(0, 160)}`;
    }
  }
  return NextResponse.json({ WEB_DB_URL: env, db });
}
