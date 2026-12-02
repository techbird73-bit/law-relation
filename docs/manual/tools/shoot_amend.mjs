// 매뉴얼 캡처 6: 개정안 영향 분석(12-02) — 입력 단추, 입력·바뀐 곳 보기, 관계도 겹쳐 보기, 변화 목록, AI로 더 보기
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
// 스크롤 칸 안에서 보이는 부분만(가린 아래쪽은 빼고)
const clipTo = async (sel, box) => { const a = await RR(sel), b = await RR(box); const y2 = Math.min(a.y + a.h, b.y + b.h - 6);
  return { x: a.x, y: a.y, w: a.w, h: y2 - a.y }; };
// 표시용 위치는 스크롤하지 않고 잰다(p.rect는 요소를 화면 안으로 끌어와 앞서 잰 위치가 어긋난다)
const RR = (sel) => p.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
const graphReady = "document.querySelector('#list button') && document.querySelector('#cy')._cyreg";
// 입력칸 값을 React가 알아차리게 바꾸고 분석이 끝날 때까지 기다린다
const setDraft = async (fn) => {
  await p.eval(`(() => { const ta = document.querySelector('.amend-input'); const v = (${fn})(ta.value);
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, v); ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  for (let i = 0; i < 60; i++) { await p.sleep(500); if (await p.eval(`/완료/.test(document.querySelector('.amend-status')?.textContent ?? '')`)) break; }
  await p.sleep(800);
};
const openAmend = async (law, jo) => {
  await p.goto(B + "/law/" + encodeURIComponent(law) + "#" + encodeURIComponent(jo), graphReady);
  await p.sleep(2000);
};
try {
  // 41. 개정안 입력 단추(전자정부법 제42조)
  await openAmend("전자정부법", "제42조");
  const dp = await R('.panel[aria-label="상세"]');
  await p.mark([box(await R(".btn.amend-open"), 1, 3)]);
  await p.shot("shots/41_amend_open.png", { ...clipOf(dp, 4), height: 300 });
  await p.unmark();

  // 42. 입력칸(개정안 고치기)
  await p.clickSel(".btn.amend-open");
  await p.sleep(2500);
  await setDraft(`(t) => { let n = t.replace('불송치결정ㆍ', '').replace(' 및 제24조제1항제1호', ''); n = n.slice(0, n.indexOf('\\n③'));
    return n.replace('대통령령으로 정하는 바에 따라 제1항 각 호의', '행정안전부령으로 정하는 바에 따라 제1항 각 호의'); }`);
  await p.eval(`window.scrollTo(0, 0); document.querySelector('.amend-slot').scrollTop = 0`);
  await p.sleep(300);
  await p.mark([box(await RR(".amend-modes"), 1, 2), box(await clipTo(".amend-input", ".amend-slot"), 2, 2), box(await RR(".amend-head .btn"), 3, 2)]);
  await p.shot("shots/42_amend_edit.png", { ...clipOf(dp, 4), height: 520 });
  await p.unmark();
  await p.eval(`document.querySelector('.amend-slot').scrollTop = 1e6`);
  await p.sleep(300);
  await p.mark([box(await RR(".amend-status"), 4, 2), box(await RR(".amend-acts .btn"), 5, 2)]);
  const st = await RR(".amend-status");
  await p.shot("shots/42b_amend_status.png", { x: dp.x - 4, y: st.y - 140, width: dp.w + 8, height: 240 });
  await p.unmark();
  await p.eval(`document.querySelector('.amend-slot').scrollTop = 0`);

  // 43. 바뀐 곳 보기
  await p.clickSel(".amend-modes .btn", "바뀐 곳 보기");
  await p.sleep(800);
  // 상자 안에 보이는 지움·넣음만 표시한다(아래로 가려진 것은 빼기)
  const vis = await p.eval(`(() => { const b = document.querySelector('.amend-text').getBoundingClientRect();
    return [...document.querySelectorAll('.amend-text del, .amend-text ins')].map((e) => { const r = e.getBoundingClientRect();
      return { tag: e.tagName, x: r.left, y: r.top, w: r.width, h: r.height, ok: r.top >= b.top && r.bottom <= b.bottom }; }).filter((r) => r.ok); })()`);
  const del = vis.find((r) => r.tag === "DEL"), ins = vis.find((r) => r.tag === "INS");
  await p.mark([...(del ? [box(del, 1, 2)] : []), ...(ins ? [box(ins, 2, 2)] : [])]);
  await p.shot("shots/43_amend_diff.png", { ...clipOf(dp, 4), height: 520 });
  await p.unmark();

  // 44. 관계도 겹쳐 보기(바뀐 마디가 보이게 맞춤)
  await p.eval(`(() => { const cy = document.querySelector('#cy')._cyreg.cy; cy.fit(cy.nodes('.am-add,.am-del,.am-chk, #C'), 40); })()`);
  await p.sleep(600);
  const nodeRect = (cls) => p.eval(`(() => { const el = document.querySelector('#cy'), cy = el._cyreg.cy, c = el.getBoundingClientRect();
    const n = cy.nodes('${cls}')[0]; if (!n) return null; const b = n.renderedBoundingBox(); return { x: c.left + b.x1, y: c.top + b.y1, w: b.w, h: b.h }; })()`);
  const gw = await R(".graph-wrap");
  const marks = [box(await RR(".amend-banner"), 1, 2)];
  for (const [cls, n] of [[".am-del", 2], [".am-add", 3], [".am-chk", 4]]) { const r = await nodeRect(cls); if (r) marks.push(box(r, n, 3)); }
  const lb = await R("#list .am-badge.am-chk");  // 목록 안에서 보이게 끌어온 뒤 잰다
  await p.mark([...marks, box(lb, 5, 2)]);
  const lp = await R('.panel[aria-label="조문 목록"]');
  await p.shot("shots/44_amend_graph.png", { x: lp.x - 4, y: gw.y - 4, width: gw.x + gw.w - lp.x + 8, height: gw.h + 8 });
  await p.unmark();

  // 45. 변화 목록
  await p.eval(`document.querySelector('.amend-changes').scrollIntoView({ block: 'start' })`);
  await p.sleep(600);
  const ch = await R(".amend-changes");
  await p.mark([box(await RR(".amend-changes-head h2"), 1, 2), box(await RR(".amend-table tbody tr"), 2, 1), box(await RR(".btn.xl-btn"), 3, 2, "r"),
    ...(await p.eval(`!!document.querySelector('.btn.ai-btn')`) ? [box(await RR(".btn.ai-btn"), 4, 2)] : [])]);
  await p.shot("shots/45_amend_list.png", { ...clipOf(ch, 4), width: ch.w + 36, height: Math.min(ch.h + 8, 420) }); // 오른쪽 번호가 잘리지 않게
  await p.unmark();

  // 46. AI로 더 보기(전자정부법 제54조에 새 용어를 넣은 개정안)
  await openAmend("전자정부법", "제54조");
  // 같은 페이지에서 조문만 옮기면 입력 칸이 열린 채 새 조문으로 바뀐다(닫혀 있을 때만 단추를 누른다)
  if (!(await p.eval(`!!document.querySelector('.amend-panel')`))) await p.clickSel(".btn.amend-open");
  await p.until(`document.querySelector('.amend-head b')?.textContent.includes('제54조') && /현행과 같/.test(document.querySelector('.amend-status')?.textContent ?? '')`);
  await setDraft(`(t) => t + '\\n③ 행정안전부장관은 가명정보를 통합관리하는 경우 체납처분 대상 기관의 정보는 제외할 수 있다.'`);
  await p.eval(`document.querySelector('.amend-changes').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.clickSel(".btn.ai-btn");
  for (let i = 0; i < 60; i++) { await p.sleep(500); if (await p.eval(`!!document.querySelector('.ai-summary')`)) break; }
  await p.sleep(800);
  await p.eval(`document.querySelector('.amend-changes').scrollIntoView({ block: 'start' })`);
  await p.sleep(500);
  const ch2 = await R(".amend-changes");
  await p.mark([box(await RR(".ai-summary"), 1, 2), box(await RR(".amend-table .am-badge.am-ai"), 2, 2)]);
  await p.shot("shots/46_amend_ai.png", { ...clipOf(ch2, 4), height: Math.min(ch2.h + 8, 460) });
  await p.unmark();
} finally { await p.close(); }
