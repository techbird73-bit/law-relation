// 현행 본문과 개정안 본문을 낱말 단위로 비교해 같음·지움·넣음 조각 목록을 만든다(개정안 화면의 '바뀐 곳 보기')
export type Piece = { op: "=" | "-" | "+"; s: string };

// 공백 덩어리, 한글·영숫자 덩어리, 그 밖의 글자 하나씩으로 나눈다("불송치결정ㆍ불기소처분" → 불송치결정 / ㆍ / 불기소처분)
// 법령 가운뎃점 ㆍ(U+318D)는 유니코드상 한글 글자라 따로 뺀다
const TOKEN = /\s+|(?:(?![ㆍ·])[\p{L}\p{N}])+|[^\s]/gu;
const tokens = (s: string) => s.match(TOKEN) ?? [];
// 가운데 남은 부분이 이보다 크면 LCS 표가 너무 커지므로 통째로 지움+넣음으로 본다
const MAX_CELLS = 4_000_000;

function push(out: Piece[], op: Piece["op"], s: string) {
  if (!s) return;
  const last = out[out.length - 1];
  if (last && last.op === op) last.s += s; else out.push({ op, s });
}

// 두 조각 목록의 최소 편집(LCS). 뒤에서부터 길이 표를 채우고 앞에서부터 따라간다. 표가 너무 크면 통째로 지움+넣음
function diffSeq(xm: string[], ym: string[], out: Piece[]) {
  const n = xm.length, m = ym.length, w = m + 1;
  if (n * m > MAX_CELLS) { push(out, "-", xm.join("")); push(out, "+", ym.join("")); return 0; }
  const L = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * w + j] = xm[i] === ym[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (xm[i] === ym[j]) { push(out, "=", xm[i]); i++; j++; }
    else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) push(out, "-", xm[i++]);
    else push(out, "+", ym[j++]);
  }
  while (i < n) push(out, "-", xm[i++]);
  while (j < m) push(out, "+", ym[j++]);
  return L[0];
}

const REFINE_MAX = 300; // 글자 단위로 다시 비교할 바꿈 조각의 최대 길이

export function textDiff(a: string, b: string): Piece[] {
  const x = tokens(a), y = tokens(b);
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  let e = 0;
  while (e < x.length - p && e < y.length - p && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const rough: Piece[] = [];
  push(rough, "=", x.slice(0, p).join(""));
  diffSeq(x.slice(p, x.length - e), y.slice(p, y.length - e), rough);
  push(rough, "=", x.slice(x.length - e).join(""));
  // 지움 바로 뒤 넣음(바꿈)은 글자 단위로 한 번 더 비교한다. 조사가 붙어 낱말이 통째로 바뀐 것처럼 보이는 것을 줄인다
  // ("제23조제1호 및 제24조제1항제1호에" → "제23조제1호에"는 " 및 제24조제1항제1호"만 지움). 겹치는 글자가 짧은 쪽의 절반이 안 되면 그대로 둔다
  const out: Piece[] = [];
  for (let k = 0; k < rough.length; k++) {
    const d = rough[k], i = rough[k + 1];
    if (d.op === "-" && i?.op === "+" && d.s.length <= REFINE_MAX && i.s.length <= REFINE_MAX) {
      const fine: Piece[] = [];
      const common = diffSeq([...d.s], [...i.s], fine);
      if (common * 2 >= Math.min([...d.s].length, [...i.s].length)) { fine.forEach((f) => push(out, f.op, f.s)); k++; continue; }
    }
    push(out, d.op, d.s);
  }
  return out;
}
