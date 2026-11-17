// KorLawGraph 로고: 조문(점)이 선으로 이어진 모양의 기호와 글자 로고. 머리글과 첫 화면이 함께 쓴다
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M8 23 L16 9 L25 18 M8 23 L25 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" opacity=".55" />
      <circle cx="16" cy="9" r="4" fill="var(--logo-a)" />
      <circle cx="8" cy="23" r="3.2" fill="var(--logo-b)" />
      <circle cx="25" cy="18" r="3.2" fill="var(--logo-c)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <span className="kor" title="대한민국">Kor</span>
      Law<b>Graph</b>
      <small>로그래프</small>
    </span>
  );
}
