// 매뉴얼 캡처 1: 첫 화면과 검색 화면(1440 폭, 2배 해상도, 필요한 부분만 잘라 크게)
import { launch } from "./cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app"; // 배포 전 화면은 로컬 서버 주소로 찍는다
const VW = 1440;
const p = await launch({ width: VW, height: 900, scale: 2 });
const R = (sel, text) => p.rect(sel, text);
const box = (r, n, pad = 0, nx) => ({ x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2, n, nx });
// 화면 폭 전체에서 세로 범위만 자른다
const band = (top, bottom) => ({ x: 0, y: Math.max(0, top), width: VW, height: bottom - Math.max(0, top) });
// React가 관리하는 선택 상자 값을 바꾸고 change를 알린다
const pick = (label, value) => p.eval(`(() => { const s = document.querySelector('select[aria-label="${label}"]');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, ${JSON.stringify(value)});
  s.dispatchEvent(new Event('change', { bubbles: true })); return s.value; })()`);
const toTabs = async () => { await p.eval("window.scrollTo(0, document.querySelector('.src-tabs').getBoundingClientRect().top + scrollY - 90)"); await p.sleep(400); };
// 결과 목록 위쪽: 탭부터 결과 몇 줄까지
const resultBand = async (rows = 6) => {
  const t = await R(".src-tabs"), li = await p.eval(`(() => { const l = [...document.querySelectorAll('.hits li')].slice(0, ${rows}).at(-1).getBoundingClientRect(); return l.bottom; })()`);
  const b = band(t.y - 24, li + 16);
  return { ...b, x: t.x - 28, width: t.w + 56 }; // 본문 폭만(좌우 빈 여백 빼기)
};
try {
  await p.goto(B + "/");
  // 첫 화면: 4 바로 보기 줄, 5 대표 사례 줄(11-25 추가), 6 머리글 소개자료 단추(12-13 추가), 7 매뉴얼 단추(11-30 추가), 8 기관별 정비 입구(12-29 추가)
  const rowOf = (sel) => p.eval(`(() => { const a = [...document.querySelectorAll("${sel} > *")]; const f = a[0].getBoundingClientRect(), l = a.at(-1).getBoundingClientRect(); return { x: f.left, y: Math.min(f.top, l.top), w: l.right - f.left, h: Math.max(f.bottom, l.bottom) - Math.min(f.top, l.top) }; })()`);
  const ex = await rowOf(".hero-examples:not(.hero-cases)"), cs = await rowOf(".hero-cases:not(.hero-revise)"), rv = await rowOf(".hero-revise");
  await p.mark([box(await R(".org-pick"), 1), box(await R(".hero-search input"), 2), box(await R(".hero-search button"), 3, 0, "r"), box(ex, 4, 2), box(cs, 5, 2), box(await R(".intro-link"), 6, 0, "l"), box(await R(".manual-link", "사용자 매뉴얼"), 7, 0, "l"), box(rv, 8, 2)]);
  await p.shot("shots/01_home.png", band(0, rv.y + rv.h + 40));
  await p.unmark();

  // 첫 화면 아래 최근 공포된 법령(11-24 추가). 위쪽 하루치 정도만 자른다
  await p.eval("window.scrollTo(0, document.querySelector('.recent').getBoundingClientRect().top + scrollY - 60)");
  await p.sleep(500);
  const rc = await p.eval("(() => { const r = document.querySelector('.recent').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; })()"), day = await p.eval("(() => { const d = document.querySelector('.recent-day'); const r = d.getBoundingClientRect(); return r.bottom; })()");
  // 타법개정 접힘 줄은 화면 안에 있을 때만 표시한다. R은 화면보다 긴 목록이면 화면을 옮겨 위가 잘리므로 여기서는 직접 잰다
  const sum = await p.eval("(() => { const e = document.querySelector('.recent-day details summary'); if (!e) return null; const r = e.getBoundingClientRect(); return r.bottom < 880 ? { x: r.left, y: r.top, w: r.width, h: r.height } : null; })()");
  await p.mark([box(await R(".recent h2"), 1), box(await R(".recent-updated"), 2, 2), box(await R(".recent-day li:has(a)"), 3), ...(sum ? [box(sum, 4)] : [])]);
  await p.shot("shots/02a_recent.png", { x: rc.x - 28, y: Math.max(0, rc.y - 44), width: rc.w + 56, height: Math.min(day, 900) - Math.max(0, rc.y - 44) + 16 });
  await p.unmark();

  // 관계 종류 카드와 쓰는 법
  await p.eval("(() => { const h = [...document.querySelectorAll('.home-body h2.sec-title')].find(h => h.textContent.includes('무엇을 이어')); window.scrollTo(0, h.getBoundingClientRect().top + scrollY - 20); })()");
  await p.sleep(500);
  const hb = await R(".home-body"), kt = await p.eval("(() => { const h = [...document.querySelectorAll('.home-body h2.sec-title')].find(h => h.textContent.includes('무엇을 이어')); return h.getBoundingClientRect().top; })()");
  const st = await p.eval("document.querySelector('.steps').getBoundingClientRect().bottom");
  await p.shot("shots/02_home_intro.png", { x: hb.x, y: kt - 12, width: hb.w, height: Math.min(st + 16, 900) - (kt - 12) });
  await p.eval("window.scrollTo(0, 0)");
  await p.sleep(300);

  // 검색어 넣기
  await p.clickSel(".hero-search input");
  await p.type("주민등록");
  const form = await R(".hero-search");
  await p.mark([box(await R(".hero-search input"), 1), box(await R(".hero-search button"), 2, 0, "r")]);
  await p.shot("shots/03_search_typed.png", { x: form.x - 40, y: form.y - 60, width: form.w + 80, height: form.h + 120 });
  await p.unmark();

  // 소관기관 고르기: 중앙행정기관 → 행정안전부(소속기관 상자가 생김)
  await p.goto(B + "/");
  await pick("기관 구분", "c");
  await p.sleep(400);
  await pick("부처", "행정안전부");
  await p.sleep(400);
  const sels = await p.eval(`[...document.querySelectorAll('.org-pick select')].map((s) => { const r = s.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })`);
  await p.mark(sels.map((r, i) => box(r, i + 1, 2)));
  const form2 = await R(".hero-search");
  await p.shot("shots/05_org_pick.png", { x: form2.x - 40, y: form2.y - 60, width: form2.w + 80, height: form2.h + 120 });
  await p.unmark();

  // 기관만 고르고 검색어 없이 찾은 결과
  await p.goto(B + "/?g=c&a1=" + encodeURIComponent("행정안전부"));
  await toTabs();
  await p.mark([box(await R(".src-tabs"), 1, 2), box(await R(".search-head h2"), 2), box(await R(".hits li"), 3)]);
  await p.shot("shots/05b_org_result.png", await resultBand(6));
  await p.unmark();

  // 법령 탭 결과
  await p.goto(B + "/?q=" + encodeURIComponent("개인정보"));
  await toTabs();
  await p.mark([box(await R(".src-tabs"), 1, 2), box(await R(".search-head h2"), 2), box(await R(".search-opts"), 3, 0, "r"), box(await R(".hits li"), 4)]);
  await p.shot("shots/04_search_law.png", await resultBand(7));
  await p.unmark();

  // 여러 단어로 찾기(12-28 추가): 모두 든 결과 → 점선 → 일부만 든 결과
  await p.goto(B + "/?q=" + encodeURIComponent("개인정보 보호법"));
  await toTabs();
  await p.mark([box(await R(".src-tabs"), 1, 2), box(await R(".hits li"), 2), box(await R(".part-title"), 3, 2)]);
  await p.shot("shots/04b_search_words.png", await resultBand(5));
  await p.unmark();

  for (const [t, f] of [["admrul", "06_search_admrul"], ["ordin", "07_search_ordin"]]) {
    await p.goto(B + `/?q=${encodeURIComponent("주민등록")}&t=${t}`);
    await toTabs();
    const tabs = await p.eval(`[...document.querySelectorAll('.src-tabs a')].map(a => { const r = a.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cur: a.getAttribute('aria-current') }; })`);
    const cur = tabs.find((x) => x.cur === "page");
    await p.mark([box(cur, 1), box(await R(".search-opts"), 2, 0, "r"), box(await R(".hits li"), 3)]);
    await p.shot(`shots/${f}.png`, await resultBand(7));
    await p.unmark();
  }
  await p.goto(B + "/?q=" + encodeURIComponent("빈집"));
  await p.eval("document.querySelector('.pend-laws').scrollIntoView({ block: 'center' })");
  await p.sleep(400);
  const pl = await R(".pend-laws"), sh = await R(".search-head");
  await p.mark([box(pl, 1, 6)]);
  await p.shot("shots/08_search_pending.png", { ...band(sh.y - 20, pl.y + pl.h + 40), x: pl.x - 28, width: pl.w + 56 });
} finally { await p.close(); }
