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
