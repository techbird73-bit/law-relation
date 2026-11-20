// 조문 번호 표시·관계 종류 이름·법령 체계 이름처럼 DB 없이 시험할 수 있는 순수 함수 모음(pipeline/export_graph.py와 같은 규칙)

/** 'tbl:별표:000102' → '[별표 1의2]' */
export function tableLabel(key: string): string {
  const [, kind, num] = key.split(":", 3);
  const n = parseInt(num.slice(0, 4), 10);
  const b = parseInt(num.slice(4, 6), 10);
  return `[${kind} ${n}` + (b ? `의${b}` : "") + "]";
}

/** 조문 번호 표시. 별표는 [별표 N], 번호가 없으면 '전문' */
export function joLabel(jo: number | null, branch: number | null, key: string): string {
  if (key && key.startsWith("tbl:")) return tableLabel(key);
  if (!jo) return "전문";
  return `제${jo}조` + (branch ? `의${branch}` : "");
}

/** 화면의 관계 종류. 방향이 있는 관계는 이 조문 쪽에서 본 이름 */
export function relationKind(type: string, scope: string | null, incoming: boolean): string {
  if (type === "인용") return (scope === "내부" ? "내부 " : "") + (incoming ? "피인용" : "인용");
  if (type === "위임") return incoming ? "상위 위임" : "위임";
  if (type === "특례") return incoming ? "특례" : "특례(예외를 둠)";
  if (type === "개념차용") return incoming ? "개념차용됨" : "개념차용"; // 이름 없이 다른 법의 개념을 씀 / 이 조문의 개념이 쓰임
  return type; // 유사제도·유사규정·동반개정이력
}

/** 시행령·시행규칙 이름에서 법률 이름을 얻는다. 체계(법률·시행령·시행규칙)를 이름으로 묶는다 */
export function baseName(name: string): string {
  return name.replace(/\s*시행(령|규칙)$/, "");
}

export function systemNames(name: string): string[] {
  const base = baseName(name);
  return [base, `${base} 시행령`, `${base} 시행규칙`];
}

// 법령인데 이름이 지자체 이름으로 시작하고 자치법규처럼 '규칙'·'조례'로 끝나 자치법규로 오해하기 쉬운 것(2026-11-21 사용자 지적:
// 「제주특별자치도 주민소환관리규칙」은 중앙선거관리위원회규칙). 이런 법령만 이름 뒤에 종류를 붙인다. 다른 법령에는 붙이지 않는다
const WIDE_PREFIX = /^(서울특별시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|전남광주통합특별시|경상북도|경상남도|제주특별자치도|충청광역연합)/;
export function misleadingKind(source: string, name: string, kind?: string): string {
  if (source !== "law" || !kind || !WIDE_PREFIX.test(name) || !/(규칙|조례)$/.test(name)) return "";
  return kind;
}
