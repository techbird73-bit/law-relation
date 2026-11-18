// 연관법령카드(옛 내부검토용 양식) 행을 만드는 순수 함수. pipeline/export_excel.py의 card_rows와 같은 규칙
import { joLabel, tableLabel } from "./labels.ts";

/** DB에서 읽은 관계 한 줄. incoming은 이 조문이 대상(dst)인 관계, whole은 법령 전체를 가리키는 관계 */
export type RelRow = {
  article_key: string; jo: number | null; branch: number | null; title: string | null; is_addendum: boolean;
  type: string; scope: string | null; dst_text: string | null; note: string | null; necessity: string | null; incoming: boolean;
  o_name: string | null; o_source: string | null; o_authority: string | null; o_jo: number | null; o_branch: number | null;
  o_part: string | null; o_key: string | null; whole?: boolean;
};
/** 카드 한 줄: [조문 정렬열쇠, 조문, 연관내용(제목), 연관법령, 연관유형, 연관소관부처] */
export type CardRow = [string, string, string, string, string, string];

// 같은 조문 안에서 보이는 순서. 개정할 때 깨지기 쉬운 쪽(나를 가리키는 조문)을 먼저 둔다
const TYPE_ORDER = ["피인용", "특례", "위임", "상위 위임", "인용", "특례(예외를 둠)", "개념차용됨", "개념차용",
  "유사제도(상)", "유사제도(중)", "유사규정(상)", "유사규정(중)", "동반개정이력", "자치법규"];
const ORDER = new Map(TYPE_ORDER.map((t, i) => [t, i]));
const ord = (t: string) => ORDER.get(t) ?? 99;
const KIND_NAMES: Record<number, string> = { 2: "법률", 3: "시행령", 4: "시행규칙" };

/** 연관유형. 카드의 특례는 다른 법이 이 조문의 예외를 둔 관계 */
export function relationLabel(type: string, scope: string | null, incoming: boolean, necessity: string | null): string {
  if (type === "위임") return incoming ? "상위 위임" : "위임";
  if (type === "특례") return incoming ? "특례" : "특례(예외를 둠)";
  if (type === "유사제도" || type === "유사규정") return necessity ? `${type}(${necessity})` : type;
  if (type === "개념차용") return incoming ? "개념차용됨" : "개념차용";
  if (type === "동반개정이력") return type;
  const base = incoming ? "피인용" : "인용";
  return scope === "내부" ? `내부 ${base}` : base;
}

/** 연관법령 칸: '주민등록법 시행령 제6조', 별표면 '… [별표 1]', 대상을 못 찾았으면 원문 표기와 까닭 */
function otherText(r: RelRow): string {
  if (r.o_name == null) return r.note ? `${r.dst_text ?? ""} ※${r.note}` : r.dst_text ?? "";
  const text = r.o_key?.startsWith("tbl:") ? `${r.o_name} ${tableLabel(r.o_key)}` : r.o_name + (r.o_jo ? " " + joLabel(r.o_jo, r.o_branch, "") : "");
  return text + (r.note === "약칭 추정" || r.note === "조문 추정" ? " ※추정" : "");
}

const articleLabel = (r: RelRow) => (r.whole ? "법령 전체" : r.is_addendum ? "부칙" : joLabel(r.jo, r.branch, r.article_key));

// 같은 조문 안에서 상대 조문이 같은 관계를 한 줄로 묶는다(위임과 그 역방향 인용이 겹치고, 한 조문의 여러 항을 인용하는 일이 많다)
function mergeSameTarget(rels: RelRow[]): [CardRow, string | null][] {
  const groups = new Map<string, { row: [string, string, string]; r: RelRow; types: Set<string>; parts: string[] }>();
  for (const r of rels) {
    const key: [string, string, string] = [r.article_key, articleLabel(r), r.title ?? ""];
    const target = r.o_name == null ? ["?", r.dst_text, r.note] : [r.o_name, r.o_jo, r.o_branch, r.o_key ?? "", r.note];
    const k = JSON.stringify([...key, ...target]);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { row: key, r, types: new Set(), parts: [] }));
    g.types.add(relationLabel(r.type, r.scope, r.incoming, r.necessity));
    if (r.o_part && !g.parts.includes(r.o_part)) g.parts.push(r.o_part);
  }
  return [...groups.values()].map(({ row, r, types, parts }) => {
    let text = otherText(r);
    if (parts.length && r.o_name != null && r.o_jo) {
      const mark = text.endsWith(" ※추정") ? " ※추정" : "";
      text = `${mark ? text.slice(0, -mark.length) : text}(${parts.join(", ")})${mark}`;
    }
    const t = [...types].sort((a, b) => ord(a) - ord(b)).join("·");
    return [[...row, text, t, r.o_authority ?? ""], r.o_source];
  });
}

// 제7조 < 제24조가 되게 숫자를 자릿수 맞춰 비교한다
const natural = (s: string) => s.replace(/\d+/g, (m) => m.padStart(6, "0"));
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byCard = (x: CardRow, y: CardRow) =>
  cmpStr(x[0], y[0]) || ord(x[4].split("·")[0]) - ord(y[4].split("·")[0]) || cmpStr(natural(x[3]), natural(y[3]));

/** 관계 목록 → [본 시트 행, 자치법규 시트 행]. 상대가 자치법규인 관계는 조문마다 한 줄("자치법규 N건")로 접고 전체는 따로 돌려준다 */
export function cardRows(rels: RelRow[], foldOrdin: boolean): [CardRow[], CardRow[]] {
  const main: CardRow[] = [], ordin: CardRow[] = [];
  const folded = new Map<string, { row: [string, string, string]; n: number; orgs: Set<string> }>();
  for (const [row, src] of mergeSameTarget(rels)) {
    if (foldOrdin && src === "ordin") {
      ordin.push(row);
      const k = JSON.stringify(row.slice(0, 3));
      let f = folded.get(k);
      if (!f) folded.set(k, (f = { row: [row[0], row[1], row[2]], n: 0, orgs: new Set() }));
      f.n++;
      f.orgs.add(row[5]);
    } else main.push(row);
  }
  for (const { row, n, orgs } of folded.values()) main.push([...row, `자치법규 ${n.toLocaleString()}건 ('자치법규' 시트)`, "자치법규", `${orgs.size}개 지자체`]);
  return [main.sort(byCard), ordin.sort(byCard)];
}

/** 법령 종류 번호: 2 법률, 3 시행령, 4 시행규칙 */
export function kindNo(name: string): number {
  const m = name.match(/\s*시행(령|규칙)$/);
  return !m ? 2 : m[1] === "령" ? 3 : 4;
}

/** 시트 이름 '2.법령명'. 이름이 길면 약칭, 약칭도 없으면 '2.법률'. 엑셀 시트 이름은 31자까지이고 []:*?/\ 를 못 쓴다 */
export function sheetName(name: string, short: string | null, kind: number): string {
  const label = name.length <= 29 ? name : short || KIND_NAMES[kind] || "법령";
  return `${kind}.${label}`.replace(/[[\]:*?/\\]/g, "").slice(0, 31);
}
