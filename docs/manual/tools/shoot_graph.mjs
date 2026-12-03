// 매뉴얼 캡처 2: 법령 관계도 화면(주민등록법 제29조의2 중심), 시행예정 비교(근로기준법), 행정규칙·자치법규 문서 관계도
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const p = await launch({ width: 1440, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
const clipOf = (r, pad = 8) => ({ x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.w + pad * 2, height: r.h + pad * 2 });
// 상세 칸은 세로로 길어 슬라이드에서 작아지므로 위쪽(보여 줄 부분)만 자른다
const detailClip = (r) => ({ ...clipOf(r, 4), height: Math.min(r.h + 8, 440) });
// 마인드맵 노드의 화면 위치(가로·세로·크기)
const nodeRect = (pred) => p.eval(`(() => { const el = document.querySelector('#cy'), cy = el._cyreg.cy, c = el.getBoundingClientRect();
  const n = cy.nodes().filter(${pred})[0]; if (!n) return null; const b = n.renderedBoundingBox();
  return { x: c.left + b.x1, y: c.top + b.y1, w: b.w, h: b.h, id: n.id(), label: n.data('label') }; })()`);
// 노드가 화면 밖이면 사용자가 끌어 옮기듯 그 노드를 가운데로 옮긴 뒤 누른다
const clickNode = async (pred) => { await p.eval(`(() => { const cy = document.querySelector('#cy')._cyreg.cy; const n = cy.nodes().filter(${pred})[0]; if (n) cy.center(n); })()`); await p.sleep(300); const r = await nodeRect(pred); if (!r) throw new Error("노드 없음 " + pred); await p.click(r.x + r.w / 2, r.y + r.h / 2); await p.sleep(800); return r; };
const graphReady = "document.querySelector('#list button') && document.querySelector('#cy')._cyreg";
try {
  await p.goto(B + "/law/" + encodeURIComponent("주민등록법"), graphReady);
  await p.sleep(1200);
  await p.mark([box(await R(".graph-page header h1"), 1), box(await R(".searchform.mini"), 2), box(await R(".card-dl"), 3), box(await R(".amend-law-btn"), 4),
    box(await R("#tabs"), 5), box(await R("#filters label"), 6), box(await R(".graph-main .panel"), 7),
    box(await R(".graph-wrap"), 8), box(await R('.panel[aria-label="상세"]'), 9)]);
  await p.shot("shots/09_graph_overview.png");
  await p.unmark();

  // 관계 종류 설명 풍선
  await p.eval(`document.querySelector('button.help[aria-label="위임 설명"]').click()`);
  await p.sleep(500);
  const tb = await R(".tabbar"), pop = await R(".helppop");
  await p.mark([box(await R('button.help[aria-label="위임 설명"]'), 1, 2)]);
  await p.shot("shots/10_help_pop.png", { x: 0, y: tb.y - 10, width: 1080, height: pop.y + pop.h - tb.y + 30 });
  await p.unmark();
  await p.key("Escape", "Escape", 27);

  // 관계 종류 탭 고르기
  await p.clickSel("#tabs button", "인용·피인용");
  await p.sleep(800);
  await p.mark([box(await R("#tabs button", "인용·피인용"), 1)]);
  await p.shot("shots/11_tab_select.png", { x: 0, y: (await R(".tabbar")).y - 10, width: 1440, height: (await R(".tabbar")).h + 380 });
  await p.unmark();
  await p.clickSel("#tabs button", "전체");

  // 조문 찾기 → 조문 고르기
  await p.clickSel("#search");
  await p.type("전입세대");
  await p.sleep(600);
  const lp = await R(".graph-main .panel");
  await p.mark([box(await R("#search"), 1)]);
  await p.shot("shots/12_article_search.png", clipOf({ ...lp, h: Math.min(lp.h, 360) }));
  await p.unmark();
  await p.clickSel("#list button", "제29조의2 전입세대");
  await p.sleep(1200);
  const center = await nodeRect("n => n.id() === 'C'");
  const dep = await nodeRect("n => n.id() === 'H:dep'"), aff = await nodeRect("n => n.id() === 'H:aff'");
  await p.mark([box(await R("#list button[aria-current], #list button.on, #list button.sel") ?? await R("#list button", "제29조의2 전입세대"), 1),
    box(center, 2, 4), box(dep, 3, 4), box(aff, 4, 4), box(await R("#crumb"), 5)]);
  await p.shot("shots/13_article_focus.png");
  await p.unmark();
  const dp = await R('.panel[aria-label="상세"]');
  await p.shot("shots/15_detail_all.png", detailClip(dp));
  await p.eval(`document.querySelector('#d-why').scrollIntoView({ block: 'start' })`);
  await p.sleep(500);
  await p.shot("shots/16_detail_reasons.png", detailClip(dp));

  // 오른쪽 영향받는 조문 하나 누르기
  const leaf = await clickNode("n => n.hasClass('leaf') && String(n.data('label')).startsWith('제49조의2')");
  await p.mark([box(leaf, 1, 3)]);
  await p.shot("shots/17_node_click.png", clipOf(await R(".graph-wrap"), 4));
  await p.unmark();
  await p.eval(`document.querySelector('#d-sel').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.shot("shots/18_detail_selected.png", detailClip(dp));
  await p.eval(`document.querySelector('#d-why').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.shot("shots/19_detail_reason.png", detailClip(dp));
  await p.clickSel("#detail button", "관계 전부 보기").catch(() => {});

  // 소관기관 접기와 모두 펼치기
  const auth = await clickNode("n => n.hasClass('auth')");
  await p.sleep(500);
  const auth2 = await nodeRect(`n => n.id() === ${JSON.stringify(auth.id)}`);
  await p.mark([box(auth2, 1, 3), box(await R("#foldall"), 2), box(await R("#overview"), 3)]);
  await p.shot("shots/20_fold.png", clipOf(await R(".graph-wrap"), 4));
  await p.unmark();
  await p.clickSel("#foldall");
  if ((await p.eval("document.querySelector('#foldall').textContent")).includes("펼치기")) await p.clickSel("#foldall");

  // 필요도 '하'도 보기
  await p.mark([box(await R("#filters label"), 1)]);
  await p.shot("shots/21_weak_filter.png", { x: 0, y: (await R(".tabbar")).y - 10, width: 800, height: (await R(".tabbar")).h + 20 });
  await p.unmark();

  // 자치법규 묶음
  const ord = await clickNode("n => n.id().startsWith('O:')");
  await p.mark([box(ord, 1, 3)]);
  await p.shot("shots/22_ordin_bundle.png", clipOf(await R(".graph-wrap"), 4));
  await p.unmark();
  await p.eval(`document.querySelector('#d-sel').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.mark([box(await R("#detail button.org"), 1, 2)]);
  await p.shot("shots/23_ordin_detail.png", detailClip(dp));
  await p.unmark();
  await p.clickSel("#detail button.org");
  await p.sleep(1500);
  await p.eval(`document.querySelector('#d-why').scrollIntoView({ block: 'start' })`);
  await p.sleep(400);
  await p.shot("shots/24_ordin_text.png", detailClip(dp));

  // 마우스 휠로 줄여 전체를 본 모습
  await p.clickSel("#list button", "제29조의2 전입세대");
  await p.sleep(800);
  await p.eval("document.querySelector('#cy')._cyreg.cy.fit(undefined, 20); 0");
  await p.sleep(400);
  await p.shot("shots/14_mindmap_fit.png", clipOf(await R(".graph-wrap"), 4));
  // 연관법령카드 버튼
  const hd = await R(".graph-page header");
  await p.mark([box(await R(".card-dl"), 1)]);
  await p.shot("shots/25_card_button.png", clipOf(hd, 4));
  await p.unmark();
} finally { await p.close(); }
