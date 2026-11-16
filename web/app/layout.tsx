// 모든 화면의 공통 틀: 글꼴, 상단 머리글, 판정 결과 안내
import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "연관법조문 관계도",
  description: "법조문을 고칠 때 함께 살펴볼 연관 조문을 관계도로 보여 줍니다.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@500;600;700&family=Noto+Sans+KR:wght@400;500;700&display=swap"
        />
      </head>
      <body>
        <nav className="topbar">
          <Link href="/" className="brand">연관법조문 관계도</Link>
          <span className="sub">유사제도·유사규정은 AI 판정 결과로, 과대평가가 섞여 있을 수 있습니다.</span>
        </nav>
        {children}
      </body>
    </html>
  );
}
