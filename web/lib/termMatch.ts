// 여러 용어를 본문에서 한 번에 찾는 맞추기(Aho-Corasick). 띄어쓰기는 무시하고 찾되, 결과 위치는 원래 본문 기준으로 돌려준다(개념차용 사전 맞추기용)
const WS = /\s/u;

export type TermHit = { term: string; start: number; end: number };

export type Matcher = { find(text: string): TermHit[]; size: number };

// 용어 목록(띄어쓰기를 뺀 꼴로 비교)으로 맞추기를 만든다. 같은 꼴이 여럿이면 처음 것을 돌려준다
export function buildMatcher(terms: string[]): Matcher {
  const next: Map<number, number>[] = [new Map()];
  const fail: number[] = [0];
  const out: number[][] = [[]];
  const keys: string[] = [];
  const seen = new Map<string, number>();
  for (const t of terms) {
    const k = [...t].filter((c) => !WS.test(c)).join("");
    if (!k || seen.has(k)) continue;
    seen.set(k, keys.length);
    keys.push(t);
    let s = 0;
    for (let i = 0; i < k.length; i++) {
      const c = k.charCodeAt(i);
      let n = next[s].get(c);
      if (n === undefined) { n = next.length; next.push(new Map()); fail.push(0); out.push([]); next[s].set(c, n); }
      s = n;
    }
    out[s].push(keys.length - 1);
  }
  const lens = keys.map((t) => [...t].filter((c) => !WS.test(c)).join("").length);
  // 실패 연결(너비 우선)
  const queue: number[] = [];
  for (const n of next[0].values()) { fail[n] = 0; queue.push(n); }
  for (let qi = 0; qi < queue.length; qi++) {
    const s = queue[qi];
    for (const [c, n] of next[s]) {
      let f = fail[s];
      while (f !== 0 && !next[f].has(c)) f = fail[f];
      const g = next[f].get(c);
      fail[n] = g !== undefined && g !== n ? g : 0;
      out[n] = out[n].concat(out[fail[n]]);
      queue.push(n);
    }
  }
  return {
    size: keys.length,
    find(text: string): TermHit[] {
      // 공백을 뺀 글자와 원래 위치
      const pos: number[] = [];
      let compact = "";
      for (let i = 0; i < text.length; i++) if (!WS.test(text[i])) { compact += text[i]; pos.push(i); }
      const hits: TermHit[] = [];
      let s = 0;
      for (let i = 0; i < compact.length; i++) {
        const c = compact.charCodeAt(i);
        while (s !== 0 && !next[s].has(c)) s = fail[s];
        s = next[s].get(c) ?? 0;
        for (const ti of out[s]) {
          const st = i - lens[ti] + 1;
          hits.push({ term: keys[ti], start: pos[st], end: pos[i] + 1 });
        }
      }
      return hits.sort((a, b) => a.start - b.start || b.end - a.end);
    },
  };
}

// 더 긴 맞춤 안에 들어 있는 짧은 맞춤을 뺀다("한국산업인력공단" 안의 "공단")
export function maximal(hits: TermHit[]): TermHit[] {
  const res: TermHit[] = [];
  for (const h of hits) if (!hits.some((o) => o !== h && o.start <= h.start && h.end <= o.end && o.end - o.start > h.end - h.start)) res.push(h);
  return res;
}
