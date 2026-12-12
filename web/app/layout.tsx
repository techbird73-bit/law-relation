// 모든 화면의 공통 틀: 글꼴, 상단 머리글(LawWeave 로고·표어·소개자료·사용자 매뉴얼 받기)
import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { LogoMark, Wordmark } from "./Logo";

export const metadata: Metadata = {
  title: "KorLawWeave 로위브",
  description: "법조문을 고칠 때 함께 살펴볼 연관 조문을 관계도로 보여 줍니다.",
};

// 사용자 매뉴얼 PDF(web/public/manual.pdf). 매뉴얼을 다시 만들면 파일과 함께 이 날짜·쪽수·크기를 고친다
const MANUAL = { date: "2026년 12월 13일", pages: 85, size: "6.8MB" };
// 처음 쓰는 분을 위한 소개자료 PDF(web/public/intro.pdf, 원본 docs/intro). 다시 만들면 쪽수·크기를 고친다
const INTRO = { pages: 12, size: "0.6MB" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@500;600;700&family=Noto+Sans+KR:wght@400;500;700&family=Noto+Serif+KR:wght@600;700&display=swap"
        />
      </head>
      <body>
        <nav className="topbar">
          <Link href="/" className="brand" aria-label="KorLawWeave 로위브 첫 화면">
            <LogoMark />
            <Wordmark />
          </Link>
          <span className="tagline">대한민국 법령·규칙을 한 폭으로 엮다.</span>
          <a className="manual-link intro-link" href="/intro.pdf" download="KorLawWeave_소개자료.pdf"
             title={`처음 쓰는 분을 위한 로위브 소개 · ${INTRO.pages}쪽`}>
            <span aria-hidden="true">📗</span> 로위브 소개 <small>PDF · {INTRO.size}</small>
          </a>
          <a className="manual-link" href="/manual.pdf" download="KorLawWeave_사용자매뉴얼.pdf"
             title={`${MANUAL.date} 화면 기준 · ${MANUAL.pages}쪽`}>
            <span aria-hidden="true">📘</span> 사용자 매뉴얼 <small>PDF · {MANUAL.size}</small>
          </a>
        </nav>
        {children}
      </body>
    </html>
  );
}
