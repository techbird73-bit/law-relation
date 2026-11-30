// 매뉴얼 캡처 5: 11-22 이후 추가 기능(관계도 다운로드 메뉴, 옛 이름 인용, 대표 사례 링크)
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
const detailClip = (r) => ({ ...clipOf(r, 4), height: Math.min(r.h + 8, 440) });
const nodeRect = (pred) => p.eval(`(() => { const el = document.querySelector('#cy'), cy = el._cyreg.cy, c = el.getBoundingClientRect();
  const n = cy.nodes().filter(${pred})[0]; if (!n) return null; const b = n.renderedBoundingBox();
  return { x: c.left + b.x1, y: c.top + b.y1, w: b.w, h: b.h, id: n.id(), label: n.data('label') }; })()`);
const clickNode = async (pred) => { await p.eval(`(() => { const cy = document.querySelector('#cy')._cyreg.cy; const n = cy.nodes().filter(${pred})[0]; if (n) cy.center(n); })()`); await p.sleep(300);
  const r = await nodeRect(pred); if (!r) throw new Error("노드 없음 " + pred); await p.click(r.x + r.w / 2, r.y + r.h / 2); await p.sleep(800); return r; };
const graphReady = "document.querySelector('#list button') && document.querySelector('#cy')._cyreg";
const dpanel = () => R('.panel[aria-label="상세"]');
try {
  // 관계도 다운로드 메뉴(주민등록법 제29조의2 화면)
  await p.goto(B + "/law/" + encodeURIComponent("주민등록법") + "#" + encodeURIComponent("제29조의2"), graphReady);
  await p.sleep(1500);
  await p.clickSel(".save-menu summary");
  await p.sleep(400);
  const gw = await R(".graph-wrap");
  await p.mark([box(await R(".save-menu summary"), 1, 2), box(await R(".save-list"), 2, 2)]);
  await p.shot("shots/36_save_menu.png", { ...clipOf(gw, 4), x: gw.x + gw.w - 760, width: 764, height: 300 });
  await p.unmark();
  await p.key("Escape", "Escape", 27);

  // 옛 이름 인용(국내입양에 관한 특별법 → 법인세법 시행령 제3조)
  await p.goto(B + "/law/" + encodeURIComponent("국내입양에 관한 특별법"), graphReady);
  await p.sleep(1200);
  await p.clickSel("#list button", "옛 이름 인용");
  await p.sleep(1500);
  const lb = await R("#list button", "옛 이름 인용");
  const center = await nodeRect("n => n.id() === 'C'"), aff = await nodeRect("n => n.id() === 'H:aff'");
  await p.mark([box(lb, 1), box(center, 2, 4), box(aff, 3, 4), box(await R("#crumb"), 4)]);
  await p.shot("shots/37_oldname_list.png");
  await p.unmark();
  const leaf = await clickNode("n => n.hasClass('leaf') && String(n.data('label')).startsWith('제3조(수익사업') ");
  await p.mark([box(leaf, 1, 3)]);
  await p.shot("shots/38_oldname_node.png", clipOf(await R(".graph-wrap"), 4));
  await p.unmark();
  // 사유는 상세 맨 아래라 상세 칸 위쪽 자르기로는 안 보인다. 사유 칸 자체를 자른다
  await p.eval(`document.querySelector('#d-why').scrollIntoView({ block: 'start' })`);
  await p.sleep(500);
  const dw = await p.eval("(() => { const r = document.querySelector('#d-why').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()");
  const dpp = await dpanel();
  await p.shot("shots/39_oldname_reason.png", { x: dpp.x - 4, y: dw.y - 8, width: dpp.w + 8, height: Math.min(dw.h + 16, 440, dpp.y + dpp.h - dw.y + 8) });
  await p.eval(`document.querySelector('#d-sel').scrollIntoView({ block: 'start' })`);
  await p.sleep(500);
  await p.shot("shots/39b_oldname_sel.png", detailClip(await dpanel()));

  // 대표 사례 링크로 연 화면(전자정부법 제42조 → 형사소송법 개념차용)
  await p.goto(B + "/law/" + encodeURIComponent("전자정부법") + "?expand=1#" + encodeURIComponent("제42조"), graphReady);
  await p.sleep(2500);
  await p.shot("shots/40_case_link.png");
} finally { await p.close(); }
