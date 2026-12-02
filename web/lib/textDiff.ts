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

export function textDiff(a: string, b: string): Piece[] {
  const x = tokens(a), y = tokens(b);
  let p = 0;
  while (p < x.length && p < y.length && x[p] === y[p]) p++;
  let e = 0;
  while (e < x.length - p && e < y.length - p && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const out: Piece[] = [];
  push(out, "=", x.slice(0, p).join(""));
  const xm = x.slice(p, x.length - e), ym = y.slice(p, y.length - e);
  if (xm.length * ym.length > MAX_CELLS) {
    push(out, "-", xm.join(""));
    push(out, "+", ym.join(""));
  } else {
    // 뒤에서부터 LCS 길이 표를 채우고 앞에서부터 따라간다
    const n = xm.length, m = ym.length, w = m + 1;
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
  }
  push(out, "=", x.slice(x.length - e).join(""));
  return out;
}
