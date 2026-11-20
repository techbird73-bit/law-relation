// 매뉴얼 캡처 1: 첫 화면과 검색 화면
import { launch } from "./cdp.mjs";
const B = "https://law-relation.vercel.app";
const p = await launch({ width: 1920, height: 1080, scale: 1.5 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n });
try {
  await p.goto(B + "/");
  await p.mark([box(await R(".hero-search"), 1), box(await p.eval(`(() => { const a = [...document.querySelectorAll(".hero-examples > *")]; const f = a[0].getBoundingClientRect(), l = a.at(-1).getBoundingClientRect(); return { x: f.left, y: Math.min(f.top, l.top), w: l.right - f.left, h: Math.max(f.height, l.height) }; })()`), 2)]);
  await p.shot("shots/01_home.png");
  await p.unmark();
  await p.eval("window.scrollTo(0, document.body.scrollHeight)");
  await p.sleep(500);
  await p.shot("shots/02_home_intro.png");
  await p.eval("window.scrollTo(0, 0)");
  await p.clickSel(".hero-search input");
  await p.type("주민등록");
  await p.mark([box(await R(".hero-search input"), 1), box(await R(".hero-search button"), 2)]);
  await p.shot("shots/03_search_typed.png");

  await p.goto(B + "/?q=" + encodeURIComponent("개인정보"));
  await p.eval("window.scrollTo(0, document.querySelector('.src-tabs').getBoundingClientRect().top + scrollY - 140)");
  await p.sleep(400);
  await p.mark([box(await R(".src-tabs"), 1, 2), box(await R(".search-head h2"), 2), box(await R(".search-opts"), 3), box(await R(".hits li"), 4)]);
  await p.shot("shots/04_search_law.png");
  await p.unmark();
  const so = await R(".search-head");
  await p.shot("shots/05_search_opts.png", { x: so.x - 10, y: so.y - 10, width: so.w + 20, height: so.h + 20 });

  for (const [t, f] of [["admrul", "06_search_admrul"], ["ordin", "07_search_ordin"]]) {
    await p.goto(B + `/?q=${encodeURIComponent("주민등록")}&t=${t}`);
    await p.eval("window.scrollTo(0, document.querySelector('.src-tabs').getBoundingClientRect().top + scrollY - 140)");
    await p.sleep(400);
    const tabs = await p.eval(`[...document.querySelectorAll('.src-tabs a')].map(a => { const r = a.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cur: a.getAttribute('aria-current') }; })`);
    const cur = tabs.find((x) => x.cur === "page");
    await p.mark([box(cur, 1), box(await R(".search-opts"), 2), box(await R(".hits li"), 3)]);
    await p.shot(`shots/${f}.png`);
    await p.unmark();
  }
  await p.goto(B + "/?q=" + encodeURIComponent("빈집"));
  await p.eval("document.querySelector('.pend-laws').scrollIntoView({ block: 'center' })");
  await p.sleep(400);
  await p.mark([box(await R(".pend-laws"), 1, 6)]);
  await p.shot("shots/08_search_pending.png");
} finally { await p.close(); }
