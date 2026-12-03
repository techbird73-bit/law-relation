// 무거운 API의 입구 검사: 기능 끄는 스위치(환경변수)와, 나중에 IP별 횟수 제한을 채울 자리. 지금은 횟수 제한을 걸지 않는다(2026-12-03 사용자 결정)
import "server-only";
import { NextRequest, NextResponse } from "next/server";

export type GuardKind = "amend-law";

// 기능별 끄는 스위치: AMEND_LAW_OFF=1 이면 법령 전체 개정안 API가 모두 503을 돌려준다
const OFF: Record<GuardKind, string> = { "amend-law": "AMEND_LAW_OFF" };

// 통과하면 null, 막으면 돌려줄 응답. IP별 제한을 걸 때는 아래 clientIp(req)로 세어 429를 돌려주면 된다
// (로그인이 없어 사람 단위로는 못 센다. IP 원문은 저장하지 말고 날마다 바뀌는 값을 섞은 해시로 센다)
export function guard(req: NextRequest, kind: GuardKind): NextResponse | null {
  if (process.env[OFF[kind]] === "1") return NextResponse.json({ error: "이 기능은 잠시 쉬고 있습니다. 나중에 다시 써 주세요" }, { status: 503 });
  void req;
  return null;
}

export const clientIp = (req: NextRequest) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
