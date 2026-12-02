// 처리 중 표시: 화면 가운데에 쪽이 넘어가는 법전(입법) 또는 현행·개정안 두 쪽 견주기(개정안 분석)와 그 둘레를 도는 관계 실(엮기)을 보여 준다
export default function Loader({ label, sub, overlay = true, mark = "book" }: { label: string; sub?: string; overlay?: boolean; mark?: "book" | "compare" }) {
  return (
    <div className={overlay ? "loader-overlay" : "loader-inline"} role="status" aria-live="polite">
      <div className="loader-box">
        <svg className="loader-mark" viewBox="0 0 120 120" aria-hidden="true">
          {/* 둘레를 도는 세 가닥 실: 법령·행정규칙·자치법규 */}
          <circle className="ring r1" cx="60" cy="60" r="52" />
          <circle className="ring r2" cx="60" cy="60" r="44" />
          <circle className="ring r3" cx="60" cy="60" r="36" />
          {mark === "book" ? (
            /* 펼친 법전: 왼쪽·오른쪽 쪽은 그대로, 가운데 한 쪽이 넘어간다 */
            <g className="book">
              <path d="M34 42c9-4 18-4 26 2v38c-8-6-17-6-26-2z" />
              <path d="M86 42c-9-4-18-4-26 2v38c8-6 17-6 26-2z" />
              <path className="page" d="M60 44c8-6 17-6 26-2v38c-9-4-18-4-26 2z" />
            </g>
          ) : (
            /* 두 쪽 견주기: 왼쪽 현행, 오른쪽 개정안, 사이로 생김(초록)·사라짐(빨강) 관계가 오간다 */
            <g className="compare">
              <rect x="26" y="40" width="26" height="38" rx="3" />
              <rect x="68" y="40" width="26" height="38" rx="3" />
              <path className="ln" d="M31 50h15M31 59h15M31 68h11M73 50h15M73 59h13M73 68h15" />
              <path className="flow add" d="M53 52h14" />
              <path className="flow del" d="M67 66H53" />
            </g>
          )}
        </svg>
        <p className="loader-label">{label}</p>
        {sub && <p className="loader-sub">{sub}</p>}
      </div>
    </div>
  );
}
