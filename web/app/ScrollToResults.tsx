"use client";
// 새 검색 결과가 나오면 결과 영역으로 부드럽게 내려 준다(token이 바뀔 때만: 검색어·기관·탭. 정렬·더 보기는 그대로 둔다)
import { useEffect, useRef } from "react";

export default function ScrollToResults({ token }: { token: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    mark.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [token]);
  return <span ref={mark} className="scroll-mark" aria-hidden="true" />;
}
