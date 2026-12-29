// 매뉴얼 캡처 8: 기관별 정비 화면(/revise)의 기관 고르기·요약·거르기와 문서별 목록
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1240, height: 1000, scale: 2 });
const box = (r, n, pad = 0) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n });
try {
  await p.goto(B + "/revise?g=c&a1=" + encodeURIComponent("행정안전부"), "document.querySelector('.revise-doc')");
  await p.sleep(800);
  const body = await p.rect(".home-body"), bar = await p.rect(".revise-bar"), opts = await p.rect(".search-opts"), xl = await p.rect(".xl-btn");
  await p.mark([box(await p.rect(".org-pick"), 1), box(await p.rect(".nums"), 2), box(await p.rect(".nums .hot"), 3), box(opts, 4), box(xl, 5)]);
  await p.shot("shots/54_revise_top.png", { x: body.x, y: body.y, width: body.w, height: bar.y + bar.h + 24 - body.y });
  await p.unmark();
  // 문서별 목록: 첫 문서의 첫 조문을 펼친다
  await p.clickSel(".revise-doc summary");
  await p.eval("window.scrollTo(0, document.querySelector('.revise-doc').getBoundingClientRect().top + scrollY - 40)");
  await p.sleep(400);
  const at = (sel) => p.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const doc = await at(".revise-doc");
  await p.mark([box(await at(".revise-doc h3 a"), 1, 2), box(await at(".revise-doc .nm"), 2), box(await at(".revise-doc .d.hot"), 3), box(await at(".revise-doc .ctx"), 4)]);
  await p.shot("shots/55_revise_list.png", { x: body.x, y: Math.max(0, doc.y - 10), width: body.w, height: Math.min(doc.h, 560) + 20 });
  await p.unmark();
} finally { await p.close(); }
