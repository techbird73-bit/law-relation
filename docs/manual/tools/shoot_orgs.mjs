// 매뉴얼 캡처 4: 관계도 기관 거르기(형사소송법 제254조) — 체크 목록, 거른 관계도, 고른 기관 칩
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
const graphReady = "document.querySelector('#list button') && document.querySelector('#cy')._cyreg";
// 체크 목록에서 이름이 정확히 같은 기관을 누른다
const check = async (name) => { await p.eval(`[...document.querySelectorAll('.orgrow')].find((r) => r.children[1].textContent === ${JSON.stringify(name)}).querySelector('input').click()`); await p.sleep(1200); };
try {
  await p.goto(B + "/law/" + encodeURIComponent("형사소송법"), graphReady);
  await p.clickSel("#search");
  await p.type("제254조");
  await p.sleep(500);
  await p.clickSel("#list button", "제254조");
  await p.sleep(1500);
  const gw = await R(".graph-wrap");

  // 1) 기관 단추를 눌러 체크 목록 열기
  await p.clickSel("#orgbtn");
  await p.sleep(600);
  await p.mark([box(await R("#orgbtn"), 1), box(await R(".orgq"), 2), box(await R(".orgtools label"), 3, 2), box(await R(".orgrow"), 4)]);
  const op = await R("#orgpanel"), ob = await R("#orgbtn");
  await p.shot("shots/33_org_panel.png", { x: op.x - 40, y: ob.y - 24, width: gw.x + gw.w - op.x + 44, height: Math.min(op.y + op.h - ob.y + 34, 440) });
  await p.unmark();

  // 2) 국방부·행정안전부를 고르고 목록 닫은 뒤, 사용자가 휠로 줄인 것처럼 남은 가지 전체를 화면에 맞춘다
  await check("국방부");
  await check("행정안전부");
  await p.key("Escape", "Escape", 27);
  await p.sleep(800);
  await p.eval("(() => { const cy = document.querySelector('#cy')._cyreg.cy; cy.fit(undefined, 40); if (cy.zoom() < 0.6) { cy.zoom(0.6); cy.center(); } })()");
  await p.sleep(500);
  await p.mark([box(await R("#orgbtn"), 1, 2), box(await R(".orgfold"), 2, 2)]);
  await p.shot("shots/34_org_filtered.png", clipOf(gw, 4));
  await p.unmark();

  // 3) 고른 기관 칩 펼치기
  await p.clickSel(".orgfold");
  await p.sleep(600);
  const ch = await R("#orgchips");
  await p.mark([box(ch, 1, 2)]);
  await p.shot("shots/35_org_chips.png", { x: gw.x, y: gw.y, width: gw.w, height: ch.y + ch.h - gw.y + 260 });
  await p.unmark();
} finally { await p.close(); }
