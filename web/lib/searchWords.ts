// 검색어를 단어로 나누고, 이름과 견줄 LIKE 패턴·SQL 조건으로 바꾸는 순수 함수

// 이름에 쓰인 가운뎃점은 종류가 여럿이라(·ㆍ‧․･ 등) 검색어의 점은 '아무 글자 하나'(_)로 바꿔 어느 점과도 맞게 한다
const DOTS = /[·ㆍ‧․･・•˙]/g;
const MAX_WORDS = 8; // 단어마다 견주기가 늘어나므로 그 뒤 단어는 보지 않는다

// 띄어 쓴 단어마다 LIKE 패턴 하나. 점만 있는 단어는 모든 이름과 맞아 버리므로 뺀다
export function wordPatterns(term: string): string[] {
  const words = term.toLowerCase().split(/\s+/).filter((w) => w.replace(DOTS, ""));
  return [...new Set(words)].slice(0, MAX_WORDS)
    .map((w) => "%" + w.replace(/[\\%_]/g, (c) => "\\" + c).replace(DOTS, "_") + "%");
}

// 견줄 이름 식: 띄어쓰기를 지운다. 소문자 바꾸기는 영문이 든 검색어일 때만 붙이고, 영문만 바꾸는 collate "C"로 한다(기본 방식보다 두 배 빠름)
export function nameExpr(col: string, patterns: string[]): string {
  const e = `replace(${col}, ' ', '')`;
  return patterns.some((p) => /[a-z]/.test(p)) ? `lower(${e} collate "C")` : e;
}

// 맞은 단어 수를 세는 식. param은 패턴 배열 자리표시(예: $1)
export function hitCount(nameSql: string, param: string, n: number): string {
  return Array.from({ length: n }, (_, i) => `(${nameSql} like (${param}::text[])[${i + 1}])::int`).join(" + ");
}
