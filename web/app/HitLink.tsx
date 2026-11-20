"use client";
// 검색 결과 링크: 누르는 즉시 처리 중 표시를 띄운다(관계도 화면이 준비될 때까지 이전 화면이 멈춘 것처럼 보이지 않게)
import Link from "next/link";
import { useEffect, useState } from "react";
import Loader from "./Loader";

export default function HitLink({ href, children }: { href: string; children: React.ReactNode }) {
  const [going, setGoing] = useState(false);
  // 뒤로 가기로 이 화면에 돌아오면 표시를 거둔다(화면 상태가 그대로 되살아나는 경우)
  useEffect(() => {
    const off = () => setGoing(false);
    window.addEventListener("popstate", off);
    window.addEventListener("pageshow", off);
    return () => { window.removeEventListener("popstate", off); window.removeEventListener("pageshow", off); };
  }, []);
  return (
    <>
      <Link href={href} onClick={(e) => {
        // 새 탭·새 창으로 여는 클릭은 이 화면이 그대로라 표시하지 않는다
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        setGoing(true);
      }}>{children}</Link>
      {going && <Loader label="관계도를 여는 중입니다" sub="조문과 관계를 불러오고 있습니다." />}
    </>
  );
}
