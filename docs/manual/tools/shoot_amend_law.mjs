// 매뉴얼 캡처 7: 법령 전체 개정안(12-03) — 관계도의 입구 단추, 서식 내려받기·올리기, 오류 목록, 결과 탭 세 개, 분석 중 알림
// 시험용 개정안은 이 화면에서 받은 전자정부법 엑셀 서식을 고쳐 만든다(제2조의2 신설, 제36조→제36조의2 이동, 제42조 '불송치결정' 바꿈)
import { createRequire } from "node:module";
import { launch } from "./cdp.mjs";
const require = createRequire(import.meta.url);
const ExcelJS = require("../../../web/node_modules/exceljs");
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app";
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const RR = (sel, text) => p.eval(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})];
  const el = ${text == null ? "els[0]" : `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))`}; if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
const page = (name) => B + "/amend/" + encodeURIComponent(name);
// 서식(엑셀)을 받아 고친 뒤 화면의 파일 칸에 넣는다(사용자가 끌어다 놓는 것과 같다)
const lawId = () => p.eval(`new URLSearchParams(location.search).get('law')`);
const makeCase = async (edit) => {
  const buf = await (await fetch(`${B}/api/amend/template?law=${await lawId()}&fmt=xlsx`)).arrayBuffer();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
  edit(wb.getWorksheet("조문"));
  return Buffer.from(await wb.xlsx.writeBuffer()).toString("base64");
};
const upload = (b64, name) => p.eval(`(() => { const u = Uint8Array.from(atob(${JSON.stringify(b64)}), (c) => c.charCodeAt(0)); const dt = new DataTransfer();
  dt.items.add(new File([u], ${JSON.stringify(name)})); const i = document.querySelector('.amend-drop input'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const done = "document.querySelector('.amend-result') && !document.querySelector('.loader-overlay') && [...document.querySelectorAll('.amend-tabs [role=tab]')].some((b) => /관계 변화 [0-9]/.test(b.textContent))";
try {
  // 47. 관계도 머리의 '법령 전체 개정안' 단추
  await p.goto(B + "/law/" + encodeURIComponent("전자정부법"), "document.querySelector('#list button') && document.querySelector('#cy')._cyreg");
  await p.sleep(1200);
  const hd = await R(".graph-page header");
  await p.mark([box(await R(".amend-law-btn"), 1, 3)]);
  await p.shot("shots/47_amendlaw_entry.png", clipOf(hd, 6));
  await p.unmark();

  // 48. 개정안 화면 ① 법령 고르고 서식 내려받기 ② 올리기
  await p.goto(page("전자정부법"), "document.querySelector('.amend-drop:not(.off)')");
  await p.eval(`document.querySelector('.amend-guide').open = true`);
  await p.sleep(400);
  const s2 = await R(".amend-step", "고친 서식 올리기");
  const xl = await RR(".amend-acts a.btn", "엑셀 서식"), hw = await RR(".amend-acts a.btn", "한글 서식");
  const md = await RR(".amend-step .amend-modes .btn:last-child"), m0 = await RR(".amend-step .amend-modes");
  await p.mark([box({ ...m0, w: md.x + md.w - m0.x }, 1, 4), box({ x: xl.x, y: xl.y, w: hw.x + hw.w - xl.x, h: xl.h }, 2, 4),
    box(await RR(".amend-guide summary"), 3, 2), box(await RR(".amend-drop"), 4, 2)]);
  await p.shot("shots/48_amendlaw_start.png", { x: 0, y: 56, width: 1440, height: s2.y + s2.h - 56 + 10 });
  await p.unmark();

  // 49. 서식을 잘못 쓴 경우의 오류 목록
  const bad = await makeCase((ws) => {
    ws.getRow(3).getCell(1).value = "제99조"; // 현행 조문번호를 고침(고치면 안 되는 칸)
    ws.insertRow(6, ["", "", "", "번호를 적지 않은 새 조문"]);
  });
  await upload(bad, "전자정부법 개정안(오류).xlsx");
  await p.until("document.querySelector('.amend-issues.err')", 30000);
  await p.sleep(600);
  await p.eval(`document.querySelector('.amend-result').scrollIntoView({ block: 'center' })`); await p.sleep(400);
  await p.mark([box(await RR(".amend-issues.err"), 1, 4)]);
  await p.shot("shots/49_amendlaw_errors.png", clipOf(await RR(".amend-result"), 6));
  await p.unmark();

  // 50~52. 바르게 쓴 개정안: 조문 대비 · 함께 고칠 조문 · 관계 변화
  const good = await makeCase((ws) => {
    ws.eachRow((r, i) => {
      if (i === 1) return;
      const c = String(r.getCell(1).value ?? "");
      if (c === "제36조") r.getCell(2).value = "제36조의2";
      if (c === "제42조") r.getCell(4).value = String(r.getCell(4).value).replace(/불송치결정/g, "수사중지결정");
    });
    ws.insertRow(4, ["", "제2조의2", "적용 범위", "이 법은 「개인정보 보호법」 제2조에 따른 공공기관에도 적용한다."]);
  });
  await upload(good, "전자정부법 개정안.xlsx");
  await p.until(done, 90000);
  await p.sleep(800);
  await p.clickSel(".amend-table .amend-row", "제42조");
  await p.sleep(600);
  // 바뀐 글자가 보이게 본문 상자를 지운 곳까지 내리고, 결과 칸을 화면 위로 올린다
  await p.eval(`(() => { const t = document.querySelector('.amend-text'), d = t.querySelector('del'); t.scrollTop = d.offsetTop - t.offsetTop - 60; })()`);
  await p.eval(`document.querySelector('.amend-result').scrollIntoView({ block: 'start' })`); await p.sleep(400);
  const del = await RR(".amend-text del"), ins = await RR(".amend-text ins");
  await p.mark([box(await RR(".amend-tabs .amend-modes"), 1, 3), box(await RR(".amend-chips"), 2, 3), box(await RR(".amend-row", "제42조"), 3, 1),
    ...(del ? [box(del, 4, 2)] : []), ...(ins ? [box(ins, 5, 2)] : []), box(await RR(".amend-tabs > .btn"), 6, 3, "r")]);
  const res = await RR(".amend-result");
  const tx = await RR(".amend-text");
  await p.shot("shots/50_amendlaw_compare.png", { ...clipOf(res, 6), width: res.w + 40, height: Math.min(tx.y + tx.h - res.y + 16, 880) });
  await p.unmark();

  await p.clickSel(".amend-tabs [role=tab]", "함께 고칠 조문");
  await p.sleep(600);
  // 다른 법령 묶음 하나를 펼친다(이 법령 안 묶음은 처음부터 펼쳐져 있다)
  await p.eval(`(() => { const d = document.querySelectorAll('.amend-groups details')[1]; d.querySelector('summary').click(); })()`);
  await p.sleep(800);
  await p.eval(`document.querySelector('.amend-result').scrollIntoView({ block: 'start' })`); await p.sleep(400);
  await p.mark([box(await RR(".amend-result .amend-chips"), 1, 3), box(await RR(".amend-groups summary"), 2, 2),
    box(await RR(".amend-groups details:nth-child(2) summary"), 3, 2), box(await RR(".amend-groups details:nth-child(2) tbody tr"), 4, 1), box(await RR(".amend-groups details:nth-child(2) .amend-link"), 5, 2, "r")]);
  const res2 = await RR(".amend-result");
  await p.shot("shots/51_amendlaw_fix.png", { ...clipOf(res2, 6), width: res2.w + 40, height: Math.min(res2.h + 12, 620) });
  await p.unmark();

  await p.clickSel(".amend-tabs [role=tab]", "관계 변화");
  await p.sleep(500);
  await p.eval(`(() => { const s = document.querySelector('.amend-result select'); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, '나감'); s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await p.sleep(600);
  await p.eval(`document.querySelector('.amend-result').scrollIntoView({ block: 'start' })`); await p.sleep(400);
  await p.mark([box(await RR(".amend-result .amend-acts:not(.amend-tabs)"), 1, 3), box(await RR(".amend-change-table tbody tr", "개념차용"), 2, 1)]);
  const res3 = await RR(".amend-result");
  await p.shot("shots/52_amendlaw_changes.png", { ...clipOf(res3, 6), width: res3.w + 40, height: Math.min(res3.h + 12, 460) });
  await p.unmark();

  // 53. 분석 중 가운데 알림(다른 법령에서 많이 인용하는 지방자치법: 제2조를 끼워 뒤 번호를 모두 민 개정안)
  await p.goto(page("지방자치법"), "document.querySelector('.amend-drop:not(.off)')");
  const big = await makeCase((ws) => {
    ws.eachRow((r, i) => { if (i < 2) return; const m = /^제(\d+)조(의\d+)?$/.exec(String(r.getCell(2).value ?? "")); if (m && Number(m[1]) >= 2) r.getCell(2).value = `제${Number(m[1]) + 1}조${m[2] ?? ""}`; });
    ws.insertRow(3, ["", "제2조", "신설", "새 조문을 둔다."]);
  });
  await upload(big, "지방자치법 개정안.xlsx");
  await p.until("document.querySelector('.loader-overlay')", 30000);
  await p.sleep(1200);
  await p.shot("shots/53_amendlaw_loader.png", { x: 360, y: 230, width: 720, height: 440 });
  await p.until(done, 120000);
} finally { await p.close(); }
