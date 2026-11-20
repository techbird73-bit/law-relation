// 처리 중 표시: 화면 가운데에 쪽이 넘어가는 법전(입법)과 그 둘레를 도는 관계 실(엮기)을 보여 준다. 검색·관계도 불러오기에 함께 쓴다
export default function Loader({ label, sub, overlay = true }: { label: string; sub?: string; overlay?: boolean }) {
  return (
    <div className={overlay ? "loader-overlay" : "loader-inline"} role="status" aria-live="polite">
      <div className="loader-box">
        <svg className="loader-mark" viewBox="0 0 120 120" aria-hidden="true">
          {/* 둘레를 도는 세 가닥 실: 법령·행정규칙·자치법규 */}
          <circle className="ring r1" cx="60" cy="60" r="52" />
          <circle className="ring r2" cx="60" cy="60" r="44" />
          <circle className="ring r3" cx="60" cy="60" r="36" />
          {/* 펼친 법전: 왼쪽·오른쪽 쪽은 그대로, 가운데 한 쪽이 넘어간다 */}
          <g className="book">
            <path d="M34 42c9-4 18-4 26 2v38c-8-6-17-6-26-2z" />
            <path d="M86 42c-9-4-18-4-26 2v38c8-6 17-6 26-2z" />
            <path className="page" d="M60 44c8-6 17-6 26-2v38c-9-4-18-4-26 2z" />
          </g>
        </svg>
        <p className="loader-label">{label}</p>
        {sub && <p className="loader-sub">{sub}</p>}
      </div>
    </div>
  );
}
