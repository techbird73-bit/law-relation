// 법령 전체 개정안 결과(amendLawResult.ts): 조문 짝 만들기·함께 고칠 조문 묶기·결과 엑셀 시트를 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildResultXlsx, groupFixes, mineLabel, toPairs } from "./amendLawResult.ts";
import type { Item } from "./amendLawForm.ts";
import type { LawChange } from "./amendLawDiff.ts";

const cur = (key: string, label: string, body = "본문") => ({ key, label, title: "", body, deleted: false });
const neu = (key: string, label: string, body = "본문") => ({ key, label, title: "제목", body });
const items: Item[] = [
  { kind: "유지", cur: cur("000100", "제1조"), neu: neu("000100", "제1조") },
  { kind: "이동", cur: cur("000200", "제2조"), neu: neu("000300", "제3조") },
  { kind: "변경", cur: cur("000400", "제4조"), neu: neu("000400", "제4조", "새 본문") },
  { kind: "신설", neu: neu("000200", "제2조", "새 조문") },
  { kind: "삭제", cur: cur("000500", "제5조") },
];

test("조문 짝: 유지·이동은 열쇠만, 바뀐 것·신설은 제목·본문까지", () => {
  assert.deepEqual(toPairs(items), [["000100", "000100"], ["000200", "000300"], ["000400", "000400", "제목", "새 본문"], [null, "000200", "제목", "새 조문"], ["000500", null]]);
});

const ch = (fix: LawChange["fix"], law: string, extra: Partial<LawChange> = {}): LawChange =>
  ({ kind: "점검", type: "인용", dir: "들어옴", fix, law, target: `${law} 제1조`, reason: "사유", cur: "000200", neu: "000300", ...extra });

test("함께 고칠 조문은 이 법령 안 것을 맨 앞에, 나머지는 건수 많은 법령부터 묶는다", () => {
  const g = groupFixes([ch("번호 고침", "나법"), ch("근거 상실", "다법"), ch("점검", "다법"), ch(undefined, "라법"), ch("번호 고침", "가법")], "가법");
  assert.deepEqual(g.map((x) => [x.law, x.items.length, x.self]), [["가법", 1, true], ["다법", 2, false], ["나법", 1, false]]);
  assert.deepEqual(g[1].counts, { "번호 고침": 0, "근거 상실": 1, 점검: 1 });
  assert.equal(mineLabel({ cur: "000200", neu: "000300" }), "제2조 → 제3조");
  assert.equal(mineLabel({ cur: "000500" }), "제5조(삭제)");
});

test("결과 엑셀은 시트 3개이고, 엑셀 칸 상한을 넘는 글은 잘라 넣는다", async () => {
  const long = "가".repeat(40_000);
  const its: Item[] = [...items, { kind: "변경", cur: cur("000600", "제6조"), neu: neu("000600", "제6조", long) }];
  const buf = await buildResultXlsx("가법", its, { changes: [ch("번호 고침", "나법"), ch(undefined, "라법", { kind: "생김", dir: "나감" })], stats: {} });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
  assert.deepEqual(wb.worksheets.map((w) => [w.name, w.rowCount]), [["신구조문 대비", 6], ["함께 고칠 조문", 2], ["관계 변화 전체", 3]]);
  const cell = String(wb.getWorksheet("신구조문 대비")!.getRow(6).getCell(5).value);
  assert.ok(cell.length < 32_767 && cell.endsWith("잘림)"));
});
