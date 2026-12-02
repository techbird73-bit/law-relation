// 개정안 AI 판정(서버): 새로 생기는 개념차용을 Haiku로 찾고(지침은 pipeline/concept_borrow.py 그대로), 규칙·AI 결과로 '함께 고칠 조문' 요약을 만든다
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { q, qWithin } from "./db";
import { analyzeAmendment, type AmendChange } from "./amend";
import { baseName, joLabel, makeResolver, pickDefining, stems } from "./conceptScore";

export const AI_MODEL = "claude-haiku-5-5";
const PRICE = [0.10, 0.50]; // 100만 토큰당 입력·출력 달러(pipeline/judge_batch.PRICE와 같음)
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;

// ── 1. 개념차용(concept_borrow.SYSTEM·SCHEMA·ADMRUL_EXTRA 그대로) ─────────────────────────────
const CONCEPT_SYSTEM = `당신은 법제처 법령 심사관입니다. 조문 하나를 받아, 그 조문이 쓰는 용어 가운데 '다른 법률이 뜻·요건·절차를 정하는 법률 개념'을 찾습니다. 그 법률이 바뀌면 이 조문도 고쳐야 할 수 있는 용어가 대상입니다.

대상: 다른 법률에 근거한 절차·처분·결정·신분·자격·기관·제도·기간 등. 예: 공소제기·불기소처분(형사소송법), 체납처분(국세징수법), 개인회생(채무자 회생 및 파산에 관한 법률), 장기요양등급(노인장기요양보험법).

빼는 것
- 조문 안에서 「」로 법령 이름을 적어 인용한 법령의 용어. 이미 인용 관계로 잡힌다.
- 이 조문이 속한 법령(같은 법률·시행령·시행규칙) 안에서 정하는 용어.
- 여러 법에 두루 쓰이는 일반 행정 용어(허가, 신고, 과태료, 행정처분, 공무원, 법인, 청문 등)와 일상어.
- 그 용어를 정하는 법률을 확실히 모르면 빼라. 지어내지 않는다.

정하는법률은 시행령·시행규칙이 아닌 법률의 정식 이름으로 쓴다. 해당이 없으면 빈 목록을 낸다. 근거는 25자 안으로 쓴다.`;
const ADMRUL_EXTRA = `

이번 조문은 행정규칙(고시·훈령·예규 등)의 조문입니다. 정하는법률은 법률만 대상으로 하고, 다른 행정규칙이나 지침이 정하는 용어는 빼라.`;
const CONCEPT_SCHEMA = { type: "object", properties: { "항목": { type: "array", items: {
  type: "object", properties: { "용어": { type: "string" }, "정하는법률": { type: "string" }, "확신": { type: "string", enum: ["상", "중", "하"] }, "근거": { type: "string" } },
  required: ["용어", "정하는법률", "확신", "근거"], additionalProperties: false } } }, required: ["항목"], additionalProperties: false };
type ConceptItem = { "용어": string; "정하는법률": string; "확신": "상" | "중" | "하"; "근거": string };

// ── 2. 개정 영향 요약 ─────────────────────────────────────────────────────────────
const SUMMARY_SYSTEM = `당신은 법제처 법령 심사관입니다. 조문 하나의 [현행]과 [개정안], 그리고 규칙과 AI로 찾은 [관계 변화] 목록을 받습니다.

1. 요약: 이 개정으로 다른 법령과의 관계가 어떻게 달라지는지 세 문장 안으로 쓴다. 목록에 없는 사실은 쓰지 않는다.
2. 함께: 이 개정과 함께 고쳐야 할 가능성이 큰 조문을 [관계 변화] 목록의 번호로 최대 8개 고른다. 목록에 없는 조문은 고르지 않는다. 같은 법령의 비슷한 줄이 많으면 대표 하나만 고른다.
- 꼭: 고치지 않으면 인용·위임 근거가 깨지거나 뜻이 어긋난다(없어진 항·호를 가리킴, 근거 위임 문구가 사라진 하위 법령 등).
- 검토: 바뀐 내용에 맞춰 손볼지 살펴볼 만하다.
- [생김]은 이 조문이 상대 조문에 새로 기대게 된 것이라 상대 조문을 고칠 일은 드물다. 고르더라도 '검토'로만 둔다.
- 같은 조문은 한 번만 고른다.
사유는 40자 안으로, 왜 함께 고쳐야 하는지 쓴다. 고를 것이 없으면 빈 목록을 낸다.`;
const SUMMARY_SCHEMA = { type: "object", properties: { "요약": { type: "string" }, "함께": { type: "array", items: {
  type: "object", properties: { "번호": { type: "integer" }, "정도": { type: "string", enum: ["꼭", "검토"] }, "사유": { type: "string" } },
  required: ["번호", "정도", "사유"], additionalProperties: false } } }, required: ["요약", "함께"], additionalProperties: false };
type SummaryOut = { "요약": string; "함께": { "번호": number; "정도": "꼭" | "검토"; "사유": string }[] };
const MAX_LIST = 150; // 요약에 넘기는 변화 줄 수 상한(점검이 수백 줄인 조문 삭제 등)

export type AiChange = AmendChange & { ai?: boolean };
export type AiResult = {
  changes: AiChange[];                                       // 규칙 결과(사전 '후보' 대신 AI 개념차용) + AI 개념차용
  summary: { text: string; picks: { index: number; level: "꼭" | "검토"; reason: string }[] };
  cost: number; dropped: number; model: string;
};

const g = globalThis as unknown as { __anth?: Anthropic; __conceptRes?: ReturnType<typeof makeResolver> };
const client = () => (g.__anth ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 30_000 }));
const resolver = () => (g.__conceptRes ??= makeResolver(q, (sql, params) => qWithin(2500, sql, params)));
const squash = (s: string) => s.replace(/\s+/gu, "");

// 구조화 출력으로 한 번 묻는다(thinking 끔, effort low: concept_borrow.params와 같다). 잘리거나 깨지면 오류
async function ask<T>(system: string, user: string, schema: Record<string, unknown>, maxTokens: number): Promise<{ data: T; cost: number }> {
  const r = await client().messages.create({
    model: AI_MODEL, max_tokens: maxTokens, system, thinking: { type: "disabled" },
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content: user }],
  });
  const cost = (r.usage.input_tokens * PRICE[0] + r.usage.output_tokens * PRICE[1]) / 1e6;
  if (r.stop_reason === "max_tokens") throw new Error("AI 응답이 길어 잘렸습니다");
  const text = r.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("AI 응답에 글이 없습니다");
  return { data: JSON.parse(text.text) as T, cost };
}

type Base = { id: number; law_id: number; law: string; source: string; jo_no: number | null; jo_branch: number | null; title: string | null; content: string };

// 새로 생기는 개념차용: 개정안 본문을 묻고, 현행 본문에 이미 있던 용어·자기 법령·「법률」로 적은 것·이미 관계가 있는 법률은 뺀다(concept_borrow.new_items)
async function conceptChanges(base: Base, text: string): Promise<{ changes: AiChange[]; cost: number; dropped: number }> {
  const prompt = `[법령] ${base.law}\n[조문] ${joLabel(base.jo_no, base.jo_branch)} ${base.title ?? ""}\n${text}`;
  const { data, cost } = await ask<{ "항목": ConceptItem[] }>(CONCEPT_SYSTEM + (base.source === "admrul" ? ADMRUL_EXTRA : ""), prompt, CONCEPT_SCHEMA, 1000);
  const related = new Set((await q<{ name: string }>(
    "select ol.name from (select coalesce(oa.law_id, r.dst_law_id) l from relations r left join articles oa on oa.id = r.dst_article_id where r.src_article_id = $1" +
    " union all select oa.law_id from relations r join articles oa on oa.id = r.src_article_id where r.dst_article_id = $1) x join laws ol on ol.id = x.l", [base.id]))
    .map((r) => baseName(r.name)));
  const self = baseName(base.law), oldS = squash(base.content), res = resolver();
  const out: AiChange[] = [], seen = new Set<string>();
  let dropped = 0;
  for (const it of data["항목"] ?? []) {
    const law = baseName(it["정하는법률"]), term = squash(it["용어"]);
    if (!term || law === self || text.includes("「" + it["정하는법률"].replace(/^[「」 ]+|[「」 ]+$/gu, "")) || related.has(law) || oldS.includes(term) || seen.has(term)) continue;
    seen.add(term);
    const arts = await res.system(law);
    if (!arts.length) { dropped++; continue; } // 정하는 법률을 못 찾음(지어낸 이름 등)
    let picks = pickDefining(arts, it["용어"], null);
    if (!picks.length) { const t = await res.titleStart(stems(it["용어"])[0]); picks = t ? [t] : []; }
    const d = picks[0];
    const others = picks.slice(1, 3).map((a) => `${a.law} ${joLabel(a.jo, a.br)}(${a.title ?? ""})`).join(", ");
    out.push({
      kind: "생김", type: "개념차용", dir: "나감", ai: true,
      target: d ? `${d.law} ${joLabel(d.jo, d.br)}${d.title ? `(${d.title})` : ""}` : `${law} (조문 확인 필요)`,
      reason: `AI 판정(확신 ${it["확신"]}) — 새 용어 "${it["용어"]}": ${it["근거"]} · 정하는 조문은 자동 추정${others ? ` / 다른 후보: ${others}` : ""}`,
      ...(d ? { at: { law: d.lawId, article: d.id, key: d.key, name: d.law, authority: d.authority, source: "law" } } : {}),
    });
  }
  return { changes: out, cost, dropped };
}

const line = (c: AiChange, i: number) =>
  `${i + 1}. [${c.kind}${c.ai ? "·AI" : ""}] ${c.type} ${c.dir === "나감" ? "이 조문→" : "→이 조문"} ${c.target} — ${c.reason.slice(0, 90)}`;

async function summarize(base: Base, text: string, changes: AiChange[]) {
  if (!changes.length) return { summary: { text: "관계가 바뀌는 곳이 없습니다.", picks: [] }, cost: 0 };
  const list = changes.slice(0, MAX_LIST).map(line).join("\n") + (changes.length > MAX_LIST ? `\n… 외 ${changes.length - MAX_LIST}줄(같은 종류 점검)` : "");
  const user = `[조문] 「${base.law}」 ${joLabel(base.jo_no, base.jo_branch)} ${base.title ?? ""}\n[현행]\n${base.content.slice(0, 4000)}\n[개정안]\n${text.slice(0, 4000)}\n[관계 변화]\n${list}`;
  const { data, cost } = await ask<SummaryOut>(SUMMARY_SYSTEM, user, SUMMARY_SCHEMA, 800);
  // 목록 밖 번호는 버리고, 같은 상대 조문은 처음 것만 남긴다. 생김은 '검토'로 낮춘다(지침을 어겨도 화면이 '꼭'으로 보이지 않게)
  const seen = new Set<string>();
  const picks = (data["함께"] ?? []).filter((p) => p["번호"] >= 1 && p["번호"] <= Math.min(changes.length, MAX_LIST))
    .filter((p) => { const t = changes[p["번호"] - 1].target; return !seen.has(t) && !!seen.add(t); })
    .slice(0, 8).map((p) => { const c = changes[p["번호"] - 1];
      return { index: p["번호"] - 1, level: c.kind === "생김" ? "검토" as const : p["정도"], reason: p["사유"] }; });
  return { summary: { text: data["요약"], picks }, cost };
}

// 규칙 분석을 서버에서 다시 돌리고(화면이 보낸 결과는 믿지 않는다), AI 개념차용으로 사전 '후보'를 대신한 뒤 요약한다. 현행과 같으면 null
export async function analyzeWithAi(articleId: number, text: string): Promise<AiResult | "same" | null> {
  const [base] = await q<Base>("select a.id::float8 id, a.law_id::float8 law_id, l.name law, l.source, a.jo_no, a.jo_branch, a.title, a.content " +
    "from articles a join laws l on l.id = a.law_id where a.id = $1 and l.status = '현행' and not a.is_addendum", [articleId]);
  if (!base) return null;
  if (squash(base.content) === squash(text)) return "same";
  const rule = await analyzeAmendment(articleId, text);
  if (!rule) return null;
  const concept = await conceptChanges(base, text);
  const changes: AiChange[] = [...rule.changes.filter((c) => c.kind !== "후보"), ...concept.changes];
  const sum = await summarize(base, text, changes);
  return { changes, summary: sum.summary, cost: concept.cost + sum.cost, dropped: concept.dropped, model: AI_MODEL };
}
