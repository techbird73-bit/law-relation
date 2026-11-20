// 관리자 화면(/admin)을 브라우저 기본 로그인 창(Basic 인증)으로 막는다. 비밀번호는 Vercel 환경변수 ADMIN_PASSWORD
import { NextRequest, NextResponse } from "next/server";

export const config = { matcher: ["/admin", "/admin/:path*"] };

function same(a: string, b: string): boolean {
  // 길이·내용을 끝까지 비교해 응답 시간으로 비밀번호를 짐작하기 어렵게 한다
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export function middleware(req: NextRequest) {
  // 붙여 넣을 때 딸려 온 앞뒤 공백·줄바꿈은 무시한다
  const password = (process.env.ADMIN_PASSWORD ?? "").trim();
  if (!password) return new NextResponse("관리자 비밀번호가 설정되지 않았습니다", { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Basic ")) {
    try {
      // 브라우저는 UTF-8로 보낸다. atob만 쓰면 한글 비밀번호가 깨져 늘 틀린 것으로 나왔다(2026-11-20)
      const bytes = Uint8Array.from(atob(auth.slice(6).trim()), (c) => c.charCodeAt(0));
      const decoded = new TextDecoder().decode(bytes);
      const given = decoded.slice(decoded.indexOf(":") + 1).trim();
      if (same(given, password)) return NextResponse.next();
    } catch {
      // 잘못된 형식이면 아래에서 다시 묻는다
    }
  }
  return new NextResponse("관리자 비밀번호가 필요합니다", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="admin", charset="UTF-8"' },
  });
}
