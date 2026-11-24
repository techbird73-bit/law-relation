"use client";
// 이용 기록 보내기: track()은 한 건을 서버로 보내고, <Track>은 화면에 나타날 때(값이 바뀔 때) 한 번 보낸다. 실패해도 화면에는 영향이 없다
import { useEffect } from "react";
import type { UsageKind } from "@/lib/track";

export function track(kind: UsageKind, target: string, detail: Record<string, string | number> = {}) {
  try {
    const body = JSON.stringify({ kind, target, detail });
    // 다른 화면으로 넘어가는 중에도 전송되게 sendBeacon을 먼저 쓴다
    if (navigator.sendBeacon?.("/api/track", new Blob([body], { type: "application/json" }))) return;
    fetch("/api/track", { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true }).catch(() => {});
  } catch {
    // 기록은 덤이라 조용히 넘어간다
  }
}

export default function Track({ kind, target, detail }: { kind: UsageKind; target: string; detail?: Record<string, string | number> }) {
  const key = JSON.stringify([kind, target, detail ?? {}]);
  useEffect(() => {
    const [k, t, d] = JSON.parse(key);
    track(k, t, d);
  }, [key]);
  return null;
}
