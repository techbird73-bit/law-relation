// 처리 중 표시: 화면 가운데에 저울(법)과 그 둘레를 도는 관계 실(엮기)을 보여 준다. 검색·관계도 불러오기에 함께 쓴다
export default function Loader({ label, sub, overlay = true }: { label: string; sub?: string; overlay?: boolean }) {
  return (
    <div className={overlay ? "loader-overlay" : "loader-inline"} role="status" aria-live="polite">
      <div className="loader-box">
        <svg className="loader-mark" viewBox="0 0 120 120" aria-hidden="true">
          {/* 둘레를 도는 세 가닥 실: 법령·행정규칙·자치법규 */}
          <circle className="ring r1" cx="60" cy="60" r="52" />
          <circle className="ring r2" cx="60" cy="60" r="44" />
          <circle className="ring r3" cx="60" cy="60" r="36" />
          {/* 저울 */}
          <g className="scale">
            <path d="M60 34v46M46 84h28" />
            <g className="beam">
              <path d="M38 44h44" />
              <path d="M42 44l-7 16h14zM78 44l-7 16h14z" />
            </g>
            <circle cx="60" cy="34" r="3" />
          </g>
        </svg>
        <p className="loader-label">{label}</p>
        {sub && <p className="loader-sub">{sub}</p>}
      </div>
    </div>
  );
}
