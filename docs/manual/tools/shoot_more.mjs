// 매뉴얼 캡처 3: 여러 지자체 자치법규 묶음, 시행예정 조문 비교(근로기준법), 행정규칙·자치법규 문서 관계도
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
// 상세 칸은 세로로 길어 슬라이드에서 작아지므로 위쪽(보여 줄 부분)만 자른다
const detailClip = (r) => ({ ...clipOf(r, 4), height: Math.min(r.h + 8, 440) });
const nodeRect = (pred) => p.eval(`(() => { const el = document.querySelector('#cy'), cy = el._cyreg.cy, c = el.getBoundingClientRect();
  const n = cy.nodes().filter(${pred})[0]; if (!n) return null; const b = n.renderedBoundingBox();
  return { x: c.left + b.x1, y: c.top + b.y1, w: b.w, h: b.h, id: n.id(), label: n.data('label') }; })()`);
const clickNode = async (pred) => { await p.eval(`(() => { const cy = document.querySelector('#cy')._cyreg.cy; const n = cy.nodes().filter(${pred})[0]; if (n) cy.center(n); })()`); await p.sleep(300);
  const r = await nodeRect(pred); if (!r) throw new Error("노드 없음 " + pred); await p.click(r.x + r.w / 2, r.y + r.h / 2); await p.sleep(800); return r; };
const graphReady = "document.querySelector('#list button') && document.querySelector('#cy')._cyreg";
const dpanel = () => R('.panel[aria-label="상세"]');
try {
  await p.goto(B + "/law/" + encodeURIComponent("주민등록법"), graphReady);
  await p.clickSel("#list button", "제36조 보험");
  await p.sleep(1000);
  const ord = await clickNode("n => n.id().startsWith('O:')");
  await p.eval(`document.querySelector('#d-sel').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.mark([box(await R("#detail .orgs, #detail p:has(button.org)"), 1, 2)]);
  await p.shot("shots/23b_ordin_many.png", detailClip(await dpanel()));
  await p.unmark();

  // 시행예정
  await p.goto(B + "/law/" + encodeURIComponent("근로기준법"), graphReady);
  await p.sleep(800);
  const pend = await p.eval(`(() => { const b = [...document.querySelectorAll('#list button')].find(b => b.querySelector('.pend') && !b.textContent.includes('새로 생기는')); b.scrollIntoView({ block: 'center' }); return b.title; })()`);
  console.log("시행예정 조문", pend);
  await p.sleep(300);
  const lp = await R(".graph-main .panel");
  const pb = await p.eval(`(() => { const b = [...document.querySelectorAll('#list button')].find(b => b.title === ${JSON.stringify(pend)}); const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  await p.mark([box(pb, 1)]);
  await p.shot("shots/26_pending_list.png", { ...clipOf(lp, 4), y: Math.max(lp.y, pb.y - 220), height: 440 });
  await p.unmark();
  await p.click(pb.x + pb.w / 2, pb.y + pb.h / 2);
  await p.sleep(1200);
  await p.eval(`(document.querySelector('#detail .pend-head') || document.querySelector('#detail')).scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.shot("shots/27_pending_compare.png", detailClip(await dpanel()));
  const nb = await R("#list button", "새로 생기는 조문");
  if (nb) { await p.click(nb.x + nb.w / 2, nb.y + nb.h / 2); await p.sleep(900); await p.shot("shots/28_pending_new.png", detailClip(await dpanel())); }

  // 행정규칙·자치법규 문서 관계도
  for (const [path, f] of [["/doc/admrul/20104", "29_doc_admrul"], ["/doc/ordin/2063475", "31_doc_ordin"]]) {
    await p.goto(B + path, graphReady);
    await p.sleep(800);
    await p.mark([box(await R(".graph-page header h1"), 1), box(await R(".doc-kind"), 2)]);
    await p.shot(`shots/${f}.png`, { x: 0, y: 0, width: 1440, height: (await R(".tabbar")).y + (await R(".tabbar")).h + 12 });
    await p.unmark();
    const first = await p.eval(`(() => { const bs = [...document.querySelectorAll('#list button')].filter((b) => !b.title.startsWith('문서 전체')); const b = bs.sort((a, c) => +(c.querySelector('.n')?.textContent.replace(/,/g,'')||0) - +(a.querySelector('.n')?.textContent.replace(/,/g,'')||0))[0]; return b.title; })()`);
    await p.eval(`[...document.querySelectorAll('#list button')].find(b => b.title === ${JSON.stringify(first)}).click()`);
    await p.sleep(1200);
    await p.shot(`shots/${f.replace(/^(\d+)/, (m) => String(+m + 1))}_focus.png`);
    console.log(path, first);
  }
} finally { await p.close(); }
