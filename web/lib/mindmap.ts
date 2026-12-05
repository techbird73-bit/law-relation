// 관계도 마인드맵을 그리는 브라우저 코드(web/prototype/relation-graph.html의 스크립트를 옮긴 것). 가운데 → 피인용·인용 가지 → 소관기관 → 법령 → 조문
/* eslint-disable @typescript-eslint/no-explicit-any */
import cytoscape from "cytoscape";
import type { Graph, Pending } from "./graph";
import { baseName, misleadingKind } from "./labels";
import { kindNo } from "./cardRows";
import { TAB_HELP } from "./tabHelp";
import { highlight } from "./highlight";
import { composeCanvas, exportFileName, savePdf, savePng } from "./graphExport";
import ORG_PARENTS from "./orgParents.json";

// 개정안 겹쳐 보기에 쓰는 변화 항목(서버 AmendChange 중 화면이 쓰는 부분)
export type AmendMark = { kind: "생김" | "사라짐" | "점검" | "후보"; type: string; dir: "나감" | "들어옴"; target: string;
  at?: { law: number; article: number | null; key: string | null; name: string; authority: string; source: string } };
// 조문 중심으로 옮길 때 화면(React)에 알리는 기준 조문 정보. 개요로 가면 null
export type FocusInfo = { id: string; law: number; key: string; label: string; title: string; lawName: string };
export type MountApi = { dispose: () => void; setAmend: (ov: { id: string; changes: AmendMark[] } | null) => void };

export function mount(root: HTMLElement, D: Graph, opts: { onFocus?: (a: FocusInfo | null) => void } = {}): MountApi {
  const $ = (id: string) => root.querySelector("#" + id) as HTMLElement;
  const LAWS: Record<number, any> = Object.fromEntries(D.laws.map((l) => [l.id, l]));
  // 체계 안 법령은 법률 → 시행령 → 시행규칙 순서로 보인다(이름 가나다순이면 시행규칙이 시행령보다 앞선다)
  const OWN = D.laws.filter((l) => l.own).sort((a, b) => kindNo(a.name) - kindNo(b.name));
  // 관계 종류 → 색 토큰과 묶음 이름
  const KINDS: [string, string, string][] = [
    ["피인용", "e-cite", "인용·피인용"], ["인용", "e-cite", "인용·피인용"],
    ["내부 피인용", "e-internal", "내부 인용"], ["내부 인용", "e-internal", "내부 인용"],
    ["위임", "e-deleg", "위임"], ["상위 위임", "e-deleg", "위임"],
    ["특례", "e-special", "특례"], ["특례(예외를 둠)", "e-special", "특례"],
    ["유사제도", "e-similar", "유사제도·유사규정"], ["유사규정", "e-similar", "유사제도·유사규정"],
    ["동반개정이력", "e-coamend", "동반개정이력"],
    ["개념차용", "e-concept", "개념차용"], ["개념차용됨", "e-concept", "개념차용"],
  ];
  const KIND_COLOR: Record<string, string> = Object.fromEntries(KINDS.map(([k, c]) => [k, c]));
  const KIND_GROUP: Record<string, string> = Object.fromEntries(KINDS.map(([k, , g]) => [k, g]));
  const GROUPS = [...new Set(KINDS.map((k) => k[2]))];
  const on: Record<string, boolean> = Object.fromEntries(GROUPS.map((g) => [g, g !== "내부 인용"]));
  on["자치법규"] = true;
  on["하"] = false; // 필요도 '하'(약한 유사 관계)는 처음에 숨기고 필요할 때 켠다
  // 체계 안 조문끼리의 관계는 양쪽 관점(인용↔피인용 등)으로 두 번 들어 있으므로 숫자를 셀 때는 한 번만 센다
  const mirrored = (e: Graph["edges"][number]) => !!e.to && e.to !== e.from && !!D.articles[e.to];
  type Edge = Graph["edges"][number];
  // 관계 단위로 묶는다: 짝이 있는 엣지는 (두 조문, 종류 묶음)마다 모아 절반(올림)만 센다. [대표 엣지, 관계 수] 목록
  function relUnits(es: Graph["edges"]): [Edge, number][] {
    const units: [Edge, number][] = [], pairs = new Map<string, [Edge, number]>();
    es.forEach((e) => {
      if (!mirrored(e)) { units.push([e, 1]); return; }
      const k = [e.from, e.to].sort().join("|") + "|" + KIND_GROUP[e.kind];
      const u = pairs.get(k);
      if (u) u[1]++; else { const nu: [Edge, number] = [e, 1]; pairs.set(k, nu); units.push(nu); }
    });
    return units.map(([e, n]) => [e, mirrored(e) ? Math.ceil(n / 2) : n]);
  }
  const edgeCount = (es: Graph["edges"]) => relUnits(es).reduce((s, [, n]) => s + n, 0);

  const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue("--" + n).trim();
  // 자치법규로 오해하기 쉬운 법령(지자체 이름 + 규칙·조례로 끝나는 법령)만 이름 뒤에 종류를 붙인다(labels.ts misleadingKind)
  const lawName = (id: number) => {
    const l = LAWS[id];
    if (!l) return "";
    const k = misleadingKind(l.source, l.name, l.kind);
    return k ? `${l.name} (${k})` : l.name;
  };
  const artName = (id: string | null) => {
    const a = id ? D.articles[id] || D.others[id] : null;
    if (a) return `${a.label}${a.title ? "(" + a.title + ")" : ""}`;
    return id && id.startsWith("l:") ? "법령 전체" : "";
  };

  $("title").textContent = `${D.system} 관계도`;
  const ownCount = Object.keys(D.articles).length;
  // 상단 관계 수는 '전체' 탭 숫자와 같게 둔다(paintTabs가 채움). 예전에는 숨긴 내부 인용·필요도 '하'까지 세어 탭과 달라 보였다(11-25)
  const setSummary = (n: number) => { $("summary").textContent =
    `${OWN.map((l) => l.name).join(" · ")} 조문 ${ownCount}개 · 관계 ${n.toLocaleString()}개 · 연결 법령 ${D.laws.length - OWN.length}개`; };

  // 관계 종류 탭(2026-11-17 사용자 요청으로 체크박스를 탭으로 바꿈). '전체'는 처음 화면과 같은 묶음, 나머지는 그 종류만 보인다
  const tabs = $("tabs");
  tabs.innerHTML = "";
  const ALL = [...GROUPS, "자치법규"];
  const DEFAULT_ON = { ...on };
  // 탭 숫자는 지금 보이는 관계만 센다(필요도 '하'를 숨겼으면 빼고)
  const count = (g: string) => g === "자치법규" ? D.ordin_bundles.reduce((s, b) => s + b.count, 0)
    : edgeCount(D.edges.filter((e) => KIND_GROUP[e.kind] === g && (on["하"] || e.necessity !== "하")));
  const tabBtns: HTMLButtonElement[] = [];
  const tabInfo: { g: string; b: HTMLButtonElement; color: string }[] = [];
  function paintTabs() {
    tabInfo.forEach(({ g, b, color }) => {
      // '전체'는 처음 화면에 켜진 종류를 모두 더한다(자치법규 묶음 포함). 관계도의 왼쪽·오른쪽·유사 가지와 같은 체계 안 관계를 더하면 이 숫자가 된다
      const n = g === "전체" ? ALL.filter((x) => DEFAULT_ON[x]).reduce((s, x) => s + count(x), 0) : count(g);
      if (g === "전체") setSummary(n);
      b.disabled = !n && g !== "전체";
      // 자치법규 탭은 관계 건수와 서로 다른 문서 수를 함께(문서 수가 없는 예전 캐시는 건수만)
      const docs = g === "자치법규" && D.ordin_docs != null ? ` <span class="n2">· ${D.ordin_docs.toLocaleString()}개 문서</span>` : "";
      b.innerHTML = (color ? `<i style="background:var(--${color})"></i>` : "") + `${g} <span class="n">${n.toLocaleString()}${g === "자치법규" ? "건" : ""}</span>${docs}`;
      if (g === "자치법규") b.title = `관계 ${n.toLocaleString()}건` + (D.ordin_docs != null ? ` · 서로 다른 자치법규 ${D.ordin_docs.toLocaleString()}개` : "");
    });
  }
  // 내부 인용 탭은 일단 숨긴다(2026-11-17 사용자 요청). 다시 보이려면 아래 filter를 지운다
  ["전체", ...ALL].filter((g) => g !== "내부 인용").forEach((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tab";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(g === "전체"));
    const color = g === "전체" ? "" : g === "자치법규" ? "ordin" : KINDS.find((k) => k[2] === g)![1];
    tabInfo.push({ g, b, color });
    b.addEventListener("click", () => {
      ALL.forEach((x) => { on[x] = g === "전체" ? DEFAULT_ON[x] : x === g; });
      tabBtns.forEach((t) => t.setAttribute("aria-selected", String(t === b)));
      render();
    });
    tabBtns.push(b);
    // 탭 오른쪽 물음표: 누르면 용어 풀이 풍선을 연다
    const wrap = document.createElement("span");
    wrap.className = "tabwrap";
    wrap.setAttribute("role", "presentation");
    const q = document.createElement("button");
    q.type = "button";
    q.className = "help";
    q.textContent = "?";
    q.setAttribute("aria-label", `${g} 설명`);
    q.setAttribute("aria-expanded", "false");
    q.addEventListener("click", (ev) => { ev.stopPropagation(); toggleHelp(g, q); });
    wrap.append(b, q);
    tabs.appendChild(wrap);
  });
  paintTabs();
  // 풍선 도움말 하나를 같이 쓴다. 바깥을 누르거나 Esc를 누르면 닫는다
  const pop = document.createElement("div");
  pop.className = "helppop";
  pop.setAttribute("role", "dialog");
  pop.hidden = true;
  root.appendChild(pop);
  let popFor: HTMLButtonElement | null = null;
  function closeHelp() {
    pop.hidden = true;
    popFor?.setAttribute("aria-expanded", "false");
    popFor = null;
  }
  function toggleHelp(g: string, btn: HTMLButtonElement) {
    if (popFor === btn) return closeHelp();
    closeHelp();
    const h = TAB_HELP[g];
    if (!h) return;
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    pop.innerHTML = `<b>${esc(g)}</b><p>${esc(h.def)}</p><p class="ex"><span>예</span>${esc(h.ex)}</p>` +
      (h.note ? `<p class="note">${esc(h.note)}</p>` : "");
    pop.setAttribute("aria-label", `${g} 설명`);
    pop.hidden = false;
    const r = btn.getBoundingClientRect(), w = Math.min(340, innerWidth - 32);
    pop.style.width = w + "px";
    pop.style.left = Math.max(16, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 16)) + "px";
    pop.style.top = r.bottom + 8 + "px";
    btn.setAttribute("aria-expanded", "true");
    popFor = btn;
  }
  const onDocClick = (ev: MouseEvent) => { if (popFor && !pop.contains(ev.target as Node)) closeHelp(); };
  const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape" && popFor) { const b = popFor; closeHelp(); b.focus(); } };
  document.addEventListener("click", onDocClick);
  document.addEventListener("keydown", onKey);
  window.addEventListener("scroll", closeHelp, true);
  const filters = $("filters");
  filters.innerHTML = "";
  {
    const n = D.edges.filter((e) => e.necessity === "하").length;
    const lab = document.createElement("label");
    lab.className = "chip off";
    lab.innerHTML = `<input type="checkbox"><i style="background:var(--muted)"></i>필요도 '하'도 보기 (${n.toLocaleString()}개)`;
    lab.querySelector("input")!.addEventListener("change", (ev) => {
      on["하"] = (ev.target as HTMLInputElement).checked; lab.classList.toggle("off", !on["하"]); paintTabs(); render();
    });
    if (n) filters.appendChild(lab);
  }

  // 조문 목록
  // 시행예정: 바뀌거나 없어질 현행 조문(PEND)과 새로 생길 조문(PNEW). 예전 캐시에는 없을 수 있다
  // 미리 만든 관계도(캐시)는 만든 뒤 시행일이 지나도 그대로라, 한국 날짜로 오늘 이전 시행분은 여기서 뺀다
  const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const PEND: Record<string, Pending[]> = {};
  Object.entries(D.pending ?? {}).forEach(([k, ps]) => { const f = ps.filter((p) => p.eff >= TODAY); if (f.length) PEND[k] = f; });
  const PNEW = (D.pending_new ?? []).filter((p) => p.eff >= TODAY);
  const pendDate = (eff: string) => (eff.startsWith("9999") ? "시행일 미정" : eff.split("-").map(Number).join(". ") + ". 시행");
  const pendWhen = (p: Pending) => pendDate(p.eff) + (p.deleted ? "(삭제)" : "");
  const list = $("list");
  const search = $("search") as HTMLInputElement;
  const nospace = (t: string) => t.replace(/\s+/g, "");
  function drawList(q = "") {
    list.innerHTML = "";
    // 조문 옆 숫자는 그 조문을 누르면 나오는 관계 수와 같게, 지금 켠 종류만 센다(자치법규 묶음은 하나로)
    const degree: Record<string, number> = {};
    visibleEdges().forEach((e) => { degree[e.from] = (degree[e.from] || 0) + 1; });
    if (on["자치법규"]) D.ordin_bundles.forEach((b) => { degree[b.from] = (degree[b.from] || 0) + 1; });
    const nq = nospace(q); // 띄어쓰기는 무시하고 찾는다(제5조 공공데이터 = 제5조공공데이터)
    OWN.forEach((law) => {
      const items = Object.entries(D.articles).filter(([, a]) => a.law === law.id && (!nq || nospace(a.label + a.title).includes(nq)));
      if (!items.length) return;
      const h = document.createElement("div"); h.className = "law-head"; h.textContent = law.name; list.appendChild(h);
      const fresh = PNEW.filter((p) => p.law === law.id);
      if (fresh.length && !nq) { // 시행예정본에서 새로 생기는 조문은 관계가 없어 목록 맨 위 버튼 하나로 모아 보여 준다
        const nb = document.createElement("button");
        nb.className = "art pend-new"; nb.type = "button";
        nb.innerHTML = `<span><span class="pend">시행예정</span>새로 생기는 조문</span><span class="n">${fresh.length.toLocaleString()}</span>`;
        nb.addEventListener("click", () => showPendingNew(law.id));
        list.appendChild(nb);
      }
      items.forEach(([id, a]) => {
        const b = document.createElement("button");
        b.className = "art"; b.type = "button"; b.dataset.id = id;
        b.title = `${a.label} ${a.title}`.trim(); // 제목이 길어 잘려도 마우스를 올리면 전부 보인다
        b.setAttribute("aria-current", String(id === current));
        const pend = PEND[id] ? `<span class="pend" title="${esc(PEND[id].map(pendWhen).join(", "))}">시행예정</span>` : "";
        // 개정안 겹쳐 보기 중이면 기준 조문엔 '개정안', 영향받는 같은 체계 조문엔 생김·사라짐·점검 표시
        const amk = amendOv ? (amendOv.id === id ? "개정안" : amendOv.changes.find((c) => amRef(c) === id)?.kind) : undefined;
        const amb = amk ? `<span class="am-badge am-${amk === "개정안" ? "base" : AM_CLS[amk].split(" ")[0].slice(3)}">${esc(amk)}</span>` : "";
        b.innerHTML = `<span>${pend}${esc(a.label)} ${esc(a.title)}</span><span class="n">${amb}${(degree[id] || 0).toLocaleString()}</span>`;
        b.addEventListener("click", () => go(id));
        list.appendChild(b);
      });
    });
  }
  const onSearch = () => drawList(search.value.trim());
  search.addEventListener("input", onSearch);

  // 그래프: 마인드맵. 개정 영향이 왼쪽에서 오른쪽으로 흐르게 둔다(2026-11-17 사용자 결정으로 좌우를 뒤집음).
  // 왼쪽은 이 조문이 기대는 조문(인용·상위 위임·예외를 둔 대상·차용한 개념), 오른쪽은 이 조문을 고치면 영향받는 조문(피인용·위임·특례·개념차용됨)
  // 각 쪽은 소관기관 → 법령 → 조문 순으로 가지를 뻗고, 단계마다 이름(가나다)·조문번호 순으로 정렬한다
  let cy: any = null, current: string | null = null, viewKey: string | null = null;
  // 개정안 겹쳐 보기: 그 조문을 가운데 둘 때만 생김·사라짐·점검 색을 입히고 나머지 관계는 흐리게 한다
  let amendOv: { id: string; changes: AmendMark[] } | null = null;
  const AM_CLS: Record<string, string> = { "생김": "am-add", "후보": "am-add am-maybe", "사라짐": "am-del", "점검": "am-chk" };
  const NEW_DELEG_LAW = -1; // 정할 곳을 아직 모르는 새 위임(하위 법령)을 매달 가짜 법령
  // 변화 항목 → 관계도 마디 열쇠(같은 체계 조문 a:법령:열쇠, 다른 조문 o:조문id, 조문이 없으면 l:법령)
  const amRef = (c: AmendMark) => {
    const t = c.at;
    if (!t) return c.type === "위임" && c.kind === "생김" ? `l:${NEW_DELEG_LAW}` : null;
    if (t.key && D.articles[`a:${t.law}:${t.key}`]) return `a:${t.law}:${t.key}`;
    return t.article != null ? `o:${t.article}` : `l:${t.law}`;
  };
  // 변화가 걸릴 가지: 들어오는 것·나가는 위임은 오른쪽(영향받는 쪽), 나머지 나가는 것은 왼쪽(기대는 쪽)
  const amSide = (c: AmendMark) => (c.dir === "들어옴" || c.type === "위임" ? "aff" : "dep");
  let collapsed = new Set<string>(), authIds: string[] = [];
  let expandFirst = new URLSearchParams(location.search).get("expand") === "1";
  KIND_COLOR["자치법규"] = "ordin";
  const ko = (a: string, b: string) => a.localeCompare(b, "ko");
  const ROW = 28, GAP = 48, CENTER_GAP = 56;
  const MAXW: Record<string, number> = { center: 280, hub: 200, auth: 170, law: 250, leaf: 300 };
  const NEC: Record<string, number> = { "상": 3, "중": 2, "하": 1 };
  const kord = (k: string) => KINDS.findIndex((x) => x[0] === k);
  // 관계 → 가지. dep(기대는 쪽)은 왼쪽, aff(영향받는 쪽)와 none(방향 없음)은 오른쪽(none은 aff 아래)
  const sideOf = (k: string) => (/피인용|^위임$|^특례$|차용됨/.test(k) ? "aff" : /유사|동반/.test(k) ? "none" : "dep");
  const HUBS: [string, number, string][] = [["dep", -1, "◀ 기대는 조문(인용·상위 위임)"], ["own", -1, "◀ 같은 체계 안"], ["aff", 1, "영향받는 조문(피인용·위임) ▶"], ["none", 1, "유사·동반개정 ▶"]];
  const measure = document.createElement("canvas").getContext("2d")!;
  function textW(s: string, base: string) {
    const size = base === "center" ? 13 : 12, weight = base === "center" || base === "hub" ? 700 : base === "auth" ? 600 : 400;
    measure.font = `${weight} ${size}px ${css("font-text") || "sans-serif"}`;
    return Math.min(MAXW[base], Math.ceil(measure.measureText(s).width)) + 20;
  }
  function style(): any[] {
    const edgeColor = (ele: any) => (ele.data("kind") ? css(KIND_COLOR[ele.data("kind")] || "e-internal") : css("muted"));
    const colors = [...new Set(Object.values(KIND_COLOR))];
    return [
      { selector: "node", style: { shape: "round-rectangle", height: 22, label: "data(label)",
        "font-family": css("font-text") || "sans-serif", "font-size": 12, color: css("ink"), "text-valign": "center",
        "text-halign": "center", "text-wrap": "ellipsis", "background-color": css("panel"),
        "border-width": 1, "border-color": css("line") } },
      // 폭은 w·tw가 있는 상자에만 건다(묶음 상자 G:*에는 없어 매핑 경고가 수백 건 나왔다)
      { selector: "node[w]", style: { width: "data(w)", "text-max-width": "data(tw)" } },
      { selector: "node.center", style: { height: 30, "font-size": 13, "font-weight": 700, "background-color": css("accent"),
        color: css("panel"), "border-width": 0 } },
      { selector: "node.hub", style: { height: 26, "font-weight": 700, "background-color": css("ink"), color: css("panel"), "border-width": 0 } },
      { selector: "node.auth", style: { "font-weight": 600, "background-color": css("accent-soft"), "border-color": css("accent") } },
      { selector: "node.auth.folded", style: { "border-style": "dashed" } },
      { selector: "node.law.own", style: { "border-color": css("own"), "border-width": 2, "font-weight": 600 } },
      { selector: "node.leaf", style: { "background-color": css("bg"), "border-width": 1.5 } },
      ...colors.map((c) => ({ selector: `node.k-${c}`, style: { "border-color": css(c) } })),
      { selector: "edge", style: { "curve-style": "taxi", "taxi-direction": "horizontal", "taxi-turn": "50%", width: 1.3,
        "line-color": edgeColor, opacity: 0.75 } },
      { selector: "edge.leafedge", style: { width: "data(w)", opacity: 0.95 } },
      { selector: "edge.weak", style: { "line-style": "dashed" } },
      { selector: "edge.coamend", style: { "line-style": "dotted" } },
      { selector: "node:selected", style: { "border-width": 3, "border-color": css("accent") } },
      { selector: "node.grp", style: { shape: "round-rectangle", "background-opacity": 0.04, "border-width": 1.5, "border-style": "dashed",
        padding: 12, label: "data(label)", "text-valign": "top", "text-halign": "center", "text-margin-y": -4, "font-size": 12,
        "font-weight": 700 } }, // 묶음 상자 크기는 Cytoscape가 안의 상자에 맞춰 정한다
      ...Object.values(SRC_COLOR).map((c) => ({ selector: `node.grp-${c}`, style: { "border-color": css(c), color: css(c), "background-color": css(c) } })),
      // 개정안 겹쳐 보기: 생김 초록, 사라짐 빨강 점선, 점검 주황, 바뀌지 않은 것은 흐리게
      { selector: ".am-dim", style: { opacity: 0.22 } },
      ...["add", "del", "chk"].map((k) => ({ selector: `node.am-${k}`, style: { "border-color": css(`am-${k}`), "border-width": 2.5,
        "background-color": css(`am-${k}-bg`), "font-weight": 700 } })),
      ...["add", "del", "chk"].map((k) => ({ selector: `edge.am-${k}`, style: { "line-color": css(`am-${k}`), width: 3, opacity: 1 } })),
      { selector: "edge.am-del", style: { "line-style": "dashed" } },
      { selector: "node.am-maybe", style: { "border-style": "dashed" } },
      { selector: "edge.am-maybe", style: { "line-style": "dashed" } },
    ];
  }
  const visibleEdges = () => D.edges.filter((e) => on[KIND_GROUP[e.kind]] && (on["하"] || e.necessity !== "하"));
  const node = (id: string, label: string, base: string, extra: any = {}): any => ({ id, label, base, cls: base, children: [], ...extra });
  const SRC_ORDER = ["law", "admrul", "ordin"];
  const SRC_LABEL: Record<string, string> = { law: "법령(법률·시행령·시행규칙)", admrul: "행정규칙(고시·훈령·예규)", ordin: "자치법규(조례·규칙)" };
  const SRC_COLOR: Record<string, string> = { law: "own", admrul: "whole", ordin: "ordin" };
  const srcOf = (lid: number) => (SRC_ORDER.includes((LAWS[lid] || {}).source) ? LAWS[lid].source : "law");
  const authOf = (lid: number) => (LAWS[lid] || {}).authority || "소관 미상";
  // 가지·소관기관 옆 숫자는 관계 수다. 잎이 여러 관계를 묶었으면 rel에 그 수를 둔다(개요의 법령 마디, 조문 중심의 합친 잎)
  const leafCount = (n: any): number => (n.children.length ? n.children.reduce((s: number, c: any) => s + leafCount(c), 0) : n.rel ?? 1);

  // 소관기관 → 법령 → 잎. items는 {law, leaf}(leaf가 없으면 법령이 잎), lawLabel은 법령 마디 이름, pre는 가지별 id 머리
  // 같은 가지 안에서는 법령 → 행정규칙 → 자치법규 순으로 묶고, 묶음마다 점선 상자를 친다(2026-11-17 사용자 요청)
  function groupTree(items: { law: number; leaf?: any }[], lawLabel: (lid: number) => string, pre: string, lawRel?: (lid: number) => number) {
    const auths = new Map<string, Map<number, any[]>>();
    items.forEach(({ law, leaf }) => {
      const an = srcOf(law) + "|" + authOf(law);
      if (!auths.has(an)) auths.set(an, new Map());
      const laws = auths.get(an)!;
      if (!laws.has(law)) laws.set(law, []);
      if (leaf) laws.get(law)!.push(leaf);
    });
    const order = (k: string) => SRC_ORDER.indexOf(k.split("|")[0]);
    return [...auths.keys()].sort((x, y) => order(x) - order(y) || ko(x, y)).map((key) => {
      const [src, an] = key.split("|");
      const a = node(`A:${pre}:${src}:${an}`, an, "auth", { grp: src });
      a.children = [...auths.get(key)!.keys()].sort((x, y) => ko(lawName(x), lawName(y))).map((lid) => {
        const n = node(`L:${pre}:${lid}`, lawLabel(lid), "law", { law: lid, ...(lawRel ? { rel: lawRel(lid) } : {}) });
        if (LAWS[lid] && LAWS[lid].own) n.cls += " own";
        n.children = auths.get(key)!.get(lid)!.sort((p, q) => (p.sort < q.sort ? -1 : p.sort > q.sort ? 1 : 0));
        return n;
      });
      return a;
    });
  }

  // 기관 거르기(2026-11-21 사용자 요청): 고른 소관기관 가지만 남긴다. 열쇠는 기관 이름이라 한 번 고르면 법령·행정규칙·자치법규 가지가 함께 남는다
  // 아무것도 고르지 않았으면 거르지 않고, 고른 기관은 다른 조문으로 옮겨 가도 그대로 둔다
  type OrgSeen = { key: string; name: string; n: number; by: Record<string, number> }; // by: 출처별 관계 수
  let orgSel = new Set<string>();
  let orgSeen: OrgSeen[] = [];
  const orgKey = (a: any) => a.label as string;
  function filterOrgs(branches: Record<string, any[]>) {
    const m = new Map<string, OrgSeen>();
    Object.values(branches).forEach((bs) => bs.forEach((a) => {
      const k = orgKey(a);
      const o: OrgSeen = m.get(k) ?? { key: k, name: a.label, n: 0, by: {} };
      const c = leafCount(a);
      o.n += c;
      o.by[a.grp] = (o.by[a.grp] || 0) + c;
      m.set(k, o);
    }));
    orgSeen = [...m.values()];
    if (orgSel.size) Object.keys(branches).forEach((k) => { branches[k] = branches[k].filter((a) => orgSel.has(orgKey(a))); });
    paintOrgs();
  }

  // 가운데 아래에 가지(피인용 쪽·인용 쪽·유사·동반개정)를 달고, 정해진 쪽에 위→아래로 쌓는다
  function makeRoot(label: string, branches: Record<string, any[]>) {
    const r = node("C", label, "center");
    r.children = HUBS.filter(([k]) => branches[k] && branches[k].length).map(([k, side, name]) =>
      node("H:" + k, `${name} (${branches[k].reduce((s, c) => s + leafCount(c), 0).toLocaleString()})`, "hub",
        { side, children: branches[k] }));
    return r;
  }

  function layoutTree(rootNode: any) {
    const grpBreaks = (n: any) => n.children.filter((c: any, i: number) => i && c.grp !== n.children[i - 1].grp).length;
    const rows = (n: any): number => (collapsed.has(n.id) || !n.children.length ? 1
      : n.children.reduce((s: number, c: any) => s + rows(c), 0) + (n.base === "hub" ? 2 * grpBreaks(n) : 0));
    const groups = new Map<string, string>(); // 상자 id → 법령 종류
    const vis: any[] = [], maxW: Record<number, number> = {};
    rootNode.depth = 0; rootNode.y = 0; rootNode.w = textW(rootNode.label, "center"); vis.push(rootNode);
    function walk(n: any, depth: number, side: number, top: number, box?: string) {
      if (n.base === "auth" && n.grp) { box = `G:${n.id.split(":")[1]}:${n.grp}`; groups.set(box, n.grp); }
      n.box = box;
      if (n.base === "auth") {
        const c = leafCount(n);
        n.label = collapsed.has(n.id) ? `▸ ${n.label} (${c.toLocaleString()})` : `▾ ${n.label}`;
        n.cls += collapsed.has(n.id) ? " folded" : "";
      }
      n.depth = depth; n.side = side; n.w = textW(n.label, n.base);
      maxW[depth] = Math.max(maxW[depth] || 0, n.w);
      vis.push(n);
      if (collapsed.has(n.id) || !n.children.length) { n.y = top + ROW / 2; return; }
      let y = top;
      n.children.forEach((c: any, i: number) => {
        if (n.base === "hub" && i && c.grp !== n.children[i - 1].grp) y += 2 * ROW; // 묶음 상자 사이 두 줄 띄움(상자 여백·제목이 겹치지 않게)
        walk(c, depth + 1, side, y, box); y += rows(c) * ROW;
      });
      n.y = (n.children[0].y + n.children[n.children.length - 1].y) / 2;
    }
    [1, -1].forEach((side) => {
      const part = rootNode.children.filter((h: any) => h.side === side);
      let y = -(part.reduce((s: number, c: any) => s + rows(c), 0) + 2 * (part.length - 1)) * ROW / 2;
      part.forEach((c: any) => { walk(c, 1, side, y); y += (rows(c) + 2) * ROW; }); // 가지 사이 두 줄 띄움
    });
    const col: Record<number, number> = { 1: rootNode.w / 2 + CENTER_GAP };
    for (let d = 2; maxW[d]; d++) col[d] = col[d - 1] + maxW[d - 1] + GAP;
    const els: any[] = [];
    groups.forEach((src, id) => els.push({ data: { id, label: SRC_LABEL[src] }, classes: `grp grp-${SRC_COLOR[src]}`, selectable: false }));
    vis.forEach((n) => {
      const x = n.depth ? n.side * (col[n.depth] + n.w / 2) : 0;
      els.push({ data: { id: n.id, label: n.label, w: n.w, tw: n.w - 16, ref: n.ref, law: n.law, bk: n.bk, parent: n.box }, position: { x, y: n.y }, classes: n.cls });
      if (collapsed.has(n.id)) return;
      n.children.forEach((c: any) => els.push({ data: { id: "E" + c.id, source: n.id, target: c.id, kind: c.kind, w: c.ew || 1.3 },
        classes: c.ecls || "" }));
    });
    return els;
  }

  // 처음 여는 화면이면 접기 상태를 새로 정한다. 개요는 모두 접고, 조문은 잎이 많을 때만 접는다
  function prepareFold(key: string, rootNode: any, foldAll: boolean) {
    authIds = rootNode.children.flatMap((h: any) => h.children.filter((n: any) => n.base === "auth").map((n: any) => n.id));
    if (viewKey === key) return;
    viewKey = key;
    collapsed = new Set(foldAll && !orgSel.size ? authIds : []); // 기관을 골랐으면 남은 가지가 적으니 펼쳐 둔다
  }

  // 자치법규 묶음은 각 가지 맨 아래 '자치법규(지자체)' 소관기관 자리에 둔다
  function ordinBranch(pre: string, items: [string, any][]) {
    const br = node(`A:${pre}:자치법규`, "자치법규(지자체)", "auth", { grp: "ordin" });
    br.children = items.map(([label, extra], i) => node(`O:${pre}:${i}`, label, "leaf", { cls: "leaf k-ordin", kind: "자치법규", ...extra }));
    return br;
  }

  let innerByLaw: Record<number, number> = {}; // 개요 '같은 체계 안' 가지: 법령 id → 그 법령 조문에서 나간 같은 체계 안 관계 수
  function overview(keep?: any) {
    current = null; setHash(""); shown = null; selRef = null;
    opts.onFocus?.(null);
    const per: Record<string, Record<number, number>> = { dep: {}, aff: {}, none: {} }, perLaw: Record<number, number> = {};
    // 다른 법령으로 가지 않는 관계(같은 체계 조문·자기 법령 전체·대상 미상)는 '같은 체계 안' 가지에 쓰는 법령별로 모은다
    const inner: Graph["edges"] = [];
    visibleEdges().forEach((e) => {
      const ol: number | null = !e.to ? null : D.others[e.to] ? D.others[e.to].law : e.to.startsWith("l:") ? +e.to.slice(2) : null;
      if (ol == null || (LAWS[ol] && LAWS[ol].own)) { inner.push(e); return; }
      const s = per[sideOf(e.kind)];
      s[ol] = (s[ol] || 0) + 1;
      perLaw[ol] = (perLaw[ol] || 0) + 1;
    });
    const branches: Record<string, any[]> = {};
    Object.entries(per).forEach(([k, m]) => {
      branches[k] = groupTree(Object.keys(m).map((ol) => ({ law: +ol })), (lid) => `${lawName(lid)} · ${m[lid].toLocaleString()}`, k, (lid) => m[lid]);
    });
    if (on["자치법규"]) {
      const byKind: Record<string, number> = {};
      D.ordin_bundles.forEach((b) => { byKind[b.kind] = (byKind[b.kind] || 0) + b.count; });
      Object.keys(byKind).sort((x, y) => kord(x) - kord(y)).forEach((k) => {
        const s = sideOf(k);
        const last = branches[s][branches[s].length - 1];
        const label = `자치법규 ${byKind[k].toLocaleString()}건 · ${k}`;
        if (last && last.id === `A:${s}:자치법규`) last.children.push(node(`O:${s}:${last.children.length}`, label, "leaf", { cls: "leaf k-ordin", kind: "자치법규", rel: byKind[k], bk: k }));
        else branches[s].push(ordinBranch(s, [[label, { rel: byKind[k], bk: k }]]));
      });
    }
    innerByLaw = {};
    relUnits(inner).forEach(([e, n]) => {
      const lid = D.articles[e.from] ? D.articles[e.from].law : OWN[0].id;
      innerByLaw[lid] = (innerByLaw[lid] || 0) + n;
    });
    branches.own = groupTree(Object.keys(innerByLaw).map((l) => ({ law: +l })),
      (lid) => `${lawName(lid)} · ${innerByLaw[lid].toLocaleString()}`, "own", (lid) => innerByLaw[lid]);
    filterOrgs(branches);
    const r = makeRoot(`${D.system} 체계`, branches);
    prepareFold("", r, true);
    draw(layoutTree(r), keep);
    $("crumb").textContent = "법령 단위 개요 · 왼쪽 기대는 조문(인용), 오른쪽 영향받는 조문(피인용)\n숫자 = 관계 수(가지 숫자의 합 = 전체 탭) · 소관기관을 누르면 펼치고 접어요";
    showOverviewDetail(perLaw);
    drawList(search.value.trim());
  }

  // 조문 중심: 같은 쪽에서 같은 상대 조문으로 가는 여러 관계는 잎 하나로 합치고 관계 종류를 이름 뒤에 붙인다
  function focus(id: string, keep?: any) {
    current = id; setHash(id);
    const a = D.articles[id];
    // 체계 안 조문끼리의 관계는 양쪽 관점(인용↔피인용, 위임↔상위 위임)으로 따로 들어 있으므로 이 조문에서 나가는 쪽만 쓴다
    const rels = visibleEdges().filter((e) => e.from === id);
    const leaves = new Map<string, any>();
    let unknown = 0;
    rels.forEach((e) => {
      const other = e.to;
      if (!other) { unknown++; return; }
      if (other === id) return;
      const side = sideOf(e.kind);
      const law = D.articles[other] ? D.articles[other].law : D.others[other] ? D.others[other].law : +other.slice(2);
      const k = side + "|" + other;
      const L = leaves.get(k) || { side, ref: other, law, kinds: new Set<string>(), nec: null, n: 0 };
      L.kinds.add(e.kind);
      L.n++;
      if ((NEC[e.necessity ?? ""] || 0) > (NEC[L.nec] || 0)) L.nec = e.necessity;
      leaves.set(k, L);
    });
    const items: Record<string, any[]> = { dep: [], aff: [], none: [] };
    leaves.forEach((L) => {
      const kinds = [...L.kinds].sort((x: string, y: string) => kord(x) - kord(y)) as string[];
      const art = D.articles[L.ref] || D.others[L.ref];
      const name = art ? `${art.label}${art.title ? "(" + art.title + ")" : ""}` : "법령 전체";
      const key = art ? art.key || "" : "";
      const sort = !art ? "" : key.startsWith("tbl:") ? "~" + key : key || "}";
      const ecls = [L.nec === "하" ? "weak" : "", kinds.length === 1 && kinds[0] === "동반개정이력" ? "coamend" : "", "leafedge"].join(" ").trim();
      items[L.side].push({ law: L.law, leaf: node(`${L.side}|${L.ref}`, `${name} · ${kinds.join("·")}`, "leaf",
        { ref: L.ref, rel: L.n, sort, kind: kinds[0], cls: `leaf k-${KIND_COLOR[kinds[0]] || "e-internal"}`, ecls,
          ew: L.nec === "상" ? 4 : L.nec === "중" ? 3 : 1.8 }) });
    });
    const am = amendOv && amendOv.id === id ? amendOv.changes : null;
    if (am) overlayAmend(am, items);
    const branches: Record<string, any[]> = {};
    Object.entries(items).forEach(([k, l]) => { branches[k] = groupTree(l, (lid) => lawName(lid), k); });
    const bundles = on["자치법규"] ? D.ordin_bundles.filter((b) => b.from === id) : [];
    ["dep", "aff", "none"].forEach((s) => {
      const mine = bundles.filter((b) => sideOf(b.kind) === s).sort((x, y) => kord(x.kind) - kord(y.kind));
      if (mine.length) branches[s].push(ordinBranch(s, mine.map((b) =>
        [`자치법규 ${b.count.toLocaleString()}건${b.docs ? ` · ${b.docs.toLocaleString()}개 문서` : ""} · ${b.kind} · ${b.orgs}개 지자체`, { ecls: "leafedge", ew: 2, bk: b.kind }])));
    });
    filterOrgs(branches);
    const r = makeRoot(`${lawName(a.law)} ${artName(id)}`, branches);
    // 첫 화면 대표 사례 링크(?expand=1)로 들어온 첫 조문은 잎이 많아도 모두 펼쳐 둔다(11-25 사용자 요청)
    prepareFold(id, r, leaves.size > 80 && !expandFirst);
    expandFirst = false;
    // 바뀐 관계가 든 소관기관 가지는 접혀 있어도 펴고, 바뀐 것이 없는 소관기관·법령 가지는 흐리게 한다
    if (am) r.children.forEach((h: any) => h.children.forEach((a: any) => {
      const hit = (n: any): boolean => (n.am ? true : n.children.some(hit));
      if (!hit(a)) { a.cls += " am-dim"; a.ecls = "am-dim"; return; }
      collapsed.delete(a.id);
      a.children.forEach((l: any) => { if (!hit(l)) { l.cls += " am-dim"; l.ecls = "am-dim"; } });
    }));
    draw(layoutTree(r), keep);
    $("crumb").textContent = (am ? "개정안 겹쳐 보기 · " : "") + `${lawName(a.law)} ${a.label} 중심 · 관계 ${rels.length + bundles.length}개` +
      (unknown ? ` · 대상 미상 ${unknown}개는 상세에만` : "") + " · 왼쪽 기대는 조문, 오른쪽 영향받는 조문 · 소관기관을 누르면 접고 펼쳐요";
    showArticle(id, rels, bundles);
    drawList(search.value.trim());
    opts.onFocus?.({ id, law: a.law, key: a.key, label: a.label, title: a.title, lawName: lawName(a.law) });
  }

  // 잎마다 변화 표시를 붙이고, 관계도에 없는 상대(새로 생긴 인용 등)는 잎을 새로 단다. 바뀌지 않은 잎은 흐리게
  function overlayAmend(changes: AmendMark[], items: Record<string, any[]>) {
    const bySide = new Map<string, any>();
    Object.entries(items).forEach(([side, l]) => l.forEach((it) => bySide.set(`${side}|${it.leaf.ref}`, it.leaf)));
    const marked = new Set<any>();
    changes.forEach((c) => {
      const ref = amRef(c);
      if (!ref) return;
      const side = amSide(c);
      const t = c.at;
      if (t && !LAWS[t.law]) LAWS[t.law] = { id: t.law, name: t.name, own: false, source: t.source, authority: t.authority };
      if (ref === `l:${NEW_DELEG_LAW}` && !LAWS[NEW_DELEG_LAW]) LAWS[NEW_DELEG_LAW] = { id: NEW_DELEG_LAW, name: "하위 법령(정할 곳 확인 필요)", own: false, source: "law", authority: "개정안" };
      let leaf = bySide.get(`${side}|${ref}`);
      if (!leaf) {
        const law = ref.startsWith("l:") ? +ref.slice(2) : t!.law;
        const name = ref === `l:${NEW_DELEG_LAW}` ? "새 위임 문구" : artName(ref) || (t && c.target.startsWith(t.name) ? c.target.slice(t.name.length).trim() : "") || "법령 전체";
        leaf = node(`${side}|${ref}`, `${name} · ${c.type}`, "leaf", { ref, rel: 1, sort: (t?.key ?? "") || "}", kind: "", cls: "leaf", ecls: "leafedge", ew: 3 });
        items[side].push({ law, leaf });
        bySide.set(`${side}|${ref}`, leaf);
      }
      if (!leaf.am) { leaf.am = c.kind; leaf.base0 = leaf.label; leaf.label = `${c.kind} · ${leaf.label}`; leaf.cls += " " + AM_CLS[c.kind]; leaf.ecls += " " + AM_CLS[c.kind]; }
      else if (leaf.am !== c.kind && leaf.am !== "바뀜") {
        // 같은 상대에 사라짐과 생김이 함께 오면(가리키는 항·호만 바뀐 인용 등) '바뀜'으로 묶어 점검 색을 쓴다
        leaf.am = "바뀜"; leaf.label = `바뀜 · ${leaf.base0}`;
        leaf.cls = leaf.cls.replace(/ am-(add|del|chk|maybe)/g, "") + " am-chk"; leaf.ecls = leaf.ecls.replace(/ am-(add|del|chk|maybe)/g, "") + " am-chk";
      }
      marked.add(leaf);
    });
    Object.values(items).forEach((l) => l.forEach((it) => { if (!marked.has(it.leaf)) { it.leaf.cls += " am-dim"; it.leaf.ecls += " am-dim"; } }));
  }

  // keep이 있으면 접기·펼치기 전의 확대 배율과 누른 마디의 화면 위치를 유지한다
  function draw(els: any[], keep?: any) {
    // 버튼에는 누르면 일어날 일을 적는다(접힌 것이 있으면 펼치기)
    $("foldall").textContent = anyFolded() ? "모두 펼치기" : "모두 접기";
    if (cy) cy.destroy();
    cy = cytoscape({ container: $("cy"), elements: els, style: style(), layout: { name: "preset" },
      wheelSensitivity: 0.25, minZoom: 0.08, maxZoom: 3, autoungrabify: true } as any);
    if (keep && cy.$id(keep.id).length) {
      cy.zoom(keep.zoom);
      const p = cy.$id(keep.id).renderedPosition();
      cy.panBy({ x: keep.rp.x - p.x, y: keep.rp.y - p.y });
    } else {
      cy.fit(undefined, 30);
      if (cy.zoom() < 0.55) { cy.zoom(0.7); cy.center(cy.$id("C")); }
    }
    cy.on("tap", "node", (ev: any) => {
      const nid = ev.target.id(), ref = ev.target.data("ref");
      if (nid.startsWith("A:")) return toggle(nid);
      if (nid.startsWith("O:")) return current ? selectOrdin(ev.target.data("bk")) : showOrdinAll(ev.target.data("bk"));
      if (nid === "C") return current ? focus(current, snapshot("C")) : null;
      if (current) { // 조문 중심: 고른 마디는 상세 가운데 칸(선택한 조문)과 아래 칸(사유)에 보인다
        if (ref && ref !== current && (D.articles[ref] || D.others[ref])) return selectArticle(ref);
        if (ref && ref.startsWith("l:")) return selectLaw(+ref.slice(2));
        if (nid.startsWith("L:")) return selectLaw(ev.target.data("law"));
        return;
      }
      if (nid.startsWith("L:own:")) return showInner(ev.target.data("law"));
      if (ref && D.articles[ref] && ref !== current) return go(ref);
      if (ref && D.others[ref]) return showOther(ref);
      if (ref && ref.startsWith("l:")) return showLaw(+ref.slice(2));
      if (nid.startsWith("L:")) return showLaw(ev.target.data("law"));
    });
  }
  const snapshot = (id: string) => ({ id, rp: cy.$id(id).renderedPosition(), zoom: cy.zoom() });
  function toggle(nid: string) {
    const keep = snapshot(nid);
    if (collapsed.has(nid)) collapsed.delete(nid); else collapsed.add(nid);
    if (current) focus(current, keep); else overview(keep);
  }
  // 다른 탭에서 접어 둔 기록은 지금 화면에 없으므로 지금 보이는 소관기관만 본다
  const anyFolded = () => authIds.some((x) => collapsed.has(x));
  const onFoldAll = () => {
    collapsed = anyFolded() ? new Set() : new Set(authIds);
    if (current) focus(current); else overview();
  };
  $("foldall").addEventListener("click", onFoldAll);

  // 기관 체크 목록: 법령·행정규칙·자치법규를 합쳐 관계 수가 많은 기관부터 둔다. 소속기관은 부처가 목록에 있으면 그 아래에 들여 쓴다
  const PARENT = ORG_PARENTS as Record<string, string>;
  const SRC_SHORT: Record<string, string> = { law: "법령", admrul: "행정규칙", ordin: "자치법규" };
  const orgBtn = $("orgbtn"), orgPanel = $("orgpanel"), orgChips = $("orgchips");
  let chipsOpen = false;
  orgPanel.innerHTML = `<input type="search" class="orgq" placeholder="기관 이름으로 찾기" aria-label="기관 이름으로 찾기">
    <div class="orgtools"><button type="button" class="btn" data-a="all">모두 고르기</button><button type="button" class="btn" data-a="none">모두 풀기</button>
    <label><input type="checkbox" class="orgsub" checked> 소속기관 함께</label></div>
    <div class="orglist"></div><p class="orgnote">숫자는 지금 화면의 관계 수입니다. 다른 조문으로 옮겨도 고른 기관은 그대로입니다.</p>`;
  const orgQ = orgPanel.querySelector<HTMLInputElement>(".orgq")!, orgSub = orgPanel.querySelector<HTMLInputElement>(".orgsub")!;
  const orgListEl = orgPanel.querySelector<HTMLElement>(".orglist")!;
  // 부처 열쇠 → 지금 화면에 있는 그 소속기관 열쇠들
  const kidsOf = (key: string) => orgSeen.filter((o) => PARENT[o.name] === key).map((o) => o.key);
  function paintOrgs() {
    const inView = orgSeen.filter((o) => orgSel.has(o.key)).length;
    orgBtn.textContent = orgSel.size ? `기관 ${inView}/${orgSeen.length}` : `기관 ${orgSeen.length}`;
    orgBtn.classList.toggle("on", orgSel.size > 0);
    orgChips.hidden = !orgSel.size;
    // 고른 기관 칩은 그래프를 가리지 않게 처음엔 접어 두고, 누르면 펼친다(2026-11-21 사용자 요청)
    const note = inView ? `나머지 ${orgSeen.length - inView}개 기관 숨김` : "고른 기관과 이어진 관계가 이 화면에 없어요";
    orgChips.innerHTML = `<button type="button" class="orgfold" aria-expanded="${chipsOpen}">${chipsOpen ? "▾ 접기" : `▸ 고른 기관 ${orgSel.size}개만 보는 중`}</button>` +
      (chipsOpen ? [...orgSel].map((k) => `<button type="button" class="chip" data-k="${esc(k)}" aria-label="${esc(k)} 거르기 풀기">${esc(k)} ✕</button>`).join("") : "") +
      `<span class="sub">${chipsOpen || !inView ? note : ""}</span>`;
    const q = nospace(orgQ.value.trim());
    const hit = (o: { name: string }) => !q || nospace(o.name).includes(q);
    const focusKey = (document.activeElement as HTMLElement | null)?.dataset?.k;
    const names = new Set(orgSeen.map((o) => o.name));
    const kids = (o: OrgSeen) => orgSeen.filter((c) => PARENT[c.name] === o.name);
    const total = (o: OrgSeen) => o.n + kids(o).reduce((s, c) => s + c.n, 0);
    const rows = orgSeen.filter((o) => !names.has(PARENT[o.name]))
      .sort((x, y) => total(y) - total(x) || ko(x.name, y.name)).filter((o) => hit(o) || kids(o).some(hit));
    // 마우스를 올리면 출처별 관계 수(법령 190 · 행정규칙 66)를 보여 준다
    const by = (o: OrgSeen) => SRC_ORDER.filter((s) => o.by[s]).map((s) => `${SRC_SHORT[s]} ${o.by[s].toLocaleString()}`).join(" · ");
    const row = (o: OrgSeen, sub: boolean) => `<label class="orgrow${sub ? " sub" : ""}" title="${esc(by(o))}"><input type="checkbox" data-k="${esc(o.key)}"${orgSel.has(o.key) ? " checked" : ""}>` +
      `<span>${esc(o.name)}</span><span class="n">${o.n.toLocaleString()}</span></label>`;
    const h = rows.map((o) => row(o, false) +
      kids(o).sort((x, y) => y.n - x.n).filter((c) => hit(o) || hit(c)).map((c) => row(c, true)).join("")).join("");
    orgListEl.innerHTML = h || `<p class="orgnote">맞는 기관이 없어요</p>`;
    if (focusKey) orgListEl.querySelector<HTMLElement>(`input[data-k="${CSS.escape(focusKey)}"]`)?.focus();
  }
  // 거르기를 바꾸면 접기 상태를 새로 정하고 지금 화면을 다시 그린다
  const refilter = () => { viewKey = null; if (current) focus(current); else overview(); };
  const openOrgs = (open: boolean) => { orgPanel.hidden = !open; orgBtn.setAttribute("aria-expanded", String(open)); if (open) orgQ.focus(); };
  const onOrgBtn = (ev: MouseEvent) => { ev.stopPropagation(); openOrgs(orgPanel.hidden); };
  const onOrgChange = (ev: Event) => {
    const t = ev.target as HTMLInputElement;
    if (!t.dataset.k) return;
    const keys = [t.dataset.k, ...(orgSub.checked ? kidsOf(t.dataset.k) : [])];
    keys.forEach((k) => (t.checked ? orgSel.add(k) : orgSel.delete(k)));
    refilter();
  };
  const onOrgClick = (ev: MouseEvent) => {
    const a = (ev.target as HTMLElement).dataset.a;
    if (a === "all") { orgSel = new Set(orgSeen.map((o) => o.key)); refilter(); }
    if (a === "none") { orgSel = new Set(); refilter(); }
  };
  const onChip = (ev: MouseEvent) => {
    if ((ev.target as HTMLElement).closest(".orgfold")) { chipsOpen = !chipsOpen; paintOrgs(); orgChips.querySelector<HTMLElement>(".orgfold")?.focus(); return; }
    const k = (ev.target as HTMLElement).closest<HTMLElement>("[data-k]")?.dataset.k;
    if (k) { orgSel.delete(k); refilter(); }
  };
  const onOrgQ = () => paintOrgs();
  // 목록 바깥을 누르거나 Esc를 누르면 닫는다
  const onOrgOutside = (ev: MouseEvent) => {
    if (!orgPanel.hidden && !orgPanel.contains(ev.target as Node) && ev.target !== orgBtn) openOrgs(false);
  };
  const onOrgKey = (ev: KeyboardEvent) => { if (ev.key === "Escape" && !orgPanel.hidden) { openOrgs(false); orgBtn.focus(); } };
  orgBtn.addEventListener("click", onOrgBtn);
  orgPanel.addEventListener("change", onOrgChange);
  orgPanel.addEventListener("click", onOrgClick);
  orgQ.addEventListener("input", onOrgQ);
  orgChips.addEventListener("click", onChip);
  document.addEventListener("click", onOrgOutside);
  document.addEventListener("keydown", onOrgKey);

  // 상세
  const detail = $("detail");
  function esc(s: unknown) {
    return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as any)[c]);
  }
  const tag = (k: string) => `<span class="tag" style="background:var(--${KIND_COLOR[k] || "e-internal"})">${esc(k)}</span>`;
  // 다른 법령 체계의 조문이면 그 체계 관계도로, 행정규칙·자치법규면 그 문서 관계도로 가는 주소(문서ID가 있는 데이터만)
  const lawLink = (lid: number, key?: string) => {
    const l = LAWS[lid];
    if (!l || l.own) return "";
    const hash = key ? `#a-${lid}-${key}` : "";
    if (l.source === "law") return `/law/${encodeURIComponent(baseName(l.name))}` + hash;
    if ((l.source === "admrul" || l.source === "ordin") && l.sid) return `/doc/${l.source}/${l.sid}` + hash;
    return "";
  };
  // ── 사유 칸(2026-11-20 사용자 "잘리고 직관적으로 이해하기 어렵다") ──────────────────────────
  // 같은 상대 조문·같은 종류는 한 묶음으로, 방향은 문장으로, 근거는 잘린 조각 대신 그 조문 전문에서 문장 전체를 찾아 보인다
  const SIDE: Record<string, string> = {
    "인용": "◀ 기대는 조문", "내부 인용": "◀ 기대는 조문", "상위 위임": "◀ 기대는 조문", "특례(예외를 둠)": "◀ 기대는 조문", "개념차용": "◀ 기대는 조문",
    "피인용": "▶ 영향받는 조문", "내부 피인용": "▶ 영향받는 조문", "위임": "▶ 영향받는 조문", "특례": "▶ 영향받는 조문", "개념차용됨": "▶ 영향받는 조문",
    "유사제도": "◆ 비슷한 조문", "유사규정": "◆ 비슷한 조문", "동반개정이력": "◆ 함께 고쳐진 이력",
  };
  const MEANING: Record<string, (term: string) => string> = {
    "인용": () => "이 조문이 법령 이름과 조문 번호를 적어 가리키는 조문",
    "내부 인용": () => "이 조문이 가리키는 같은 법령 안의 조문",
    "피인용": () => "법령 이름과 조문 번호를 적어 이 조문을 가리키는 조문",
    "내부 피인용": () => "이 조문을 가리키는 같은 법령 안의 조문",
    "위임": () => "이 조문이 자세한 내용을 정하도록 맡긴 하위 법령 조문",
    "상위 위임": () => "이 조문에 자세한 내용을 정하도록 맡긴 상위 법령 조문",
    "특례(예외를 둠)": () => "이 조문이 '…에도 불구하고'로 예외를 두는 대상 조문",
    "특례": () => "이 조문에 대해 '…에도 불구하고'로 예외를 두는 조문",
    "개념차용": (t) => `이 조문이 이름 없이 쓰는 용어${t ? ` '${t}'` : ""}의 뜻·절차를 정하는 조문(AI 추정)`,
    "개념차용됨": (t) => `이 조문이 정한 용어${t ? ` '${t}'` : ""}를 법령 이름 없이 가져다 쓰는 조문(AI 추정)`,
    "유사제도": () => "서로 가리키지는 않지만 같거나 비슷한 제도를 따로 둔 조문(AI 판정)",
    "유사규정": () => "서로 가리키지는 않지만 비슷한 일반 규정을 둔 조문(AI 판정)",
    "동반개정이력": () => "이 법령을 개정할 때 이 조문이 함께 고쳐진 적이 있습니다",
  };
  const NOTE: Record<string, string> = {
    "약칭 추정": "원문이 '법'·'영' 같은 줄임말이라 대상 법령을 추정했습니다",
    "조문 추정": "용어를 정한 조문 위치는 자동 추정이라 틀릴 수 있습니다",
    "미수록": "수집한 현행 법령에 없는 이름입니다(옛 이름이거나 폐지)",
    "대상 미상": "어느 법령을 가리키는지 알 수 없습니다",
    "조약": "조약이라 수집 범위 밖입니다",
    "개칭 전 이름": "원문은 이 법령의 옛 이름입니다(정비가 필요한지 살펴볼 대상). 전부개정으로 조문 번호가 바뀌었을 수 있어 법령 전체로 이었습니다",
  };
  // 원문 근거가 어느 조문 본문에서 나왔는지: 가리키는 쪽(관계의 출발 조문) 본문이다
  const OWN_SIDE = new Set(["인용", "내부 인용", "위임", "특례(예외를 둠)"]);
  const OTHER_SIDE = new Set(["피인용", "내부 피인용", "상위 위임", "특례"]);
  const AI_KINDS = new Set(["유사제도", "유사규정", "개념차용", "개념차용됨"]);
  const artOf = (ref: string | null) => (ref ? D.articles[ref] || D.others[ref] : null);
  function whoOf(other: string | null, e: any) {
    if (!other) return { who: e.text || "대상 미상", href: "" };
    if (D.articles[other]) return { who: `${lawName(D.articles[other].law)} ${artName(other)}`, href: "" };
    if (D.others[other]) return { who: `${lawName(D.others[other].law)} ${artName(other)}`, href: lawLink(D.others[other].law, D.others[other].key) };
    return { who: lawName(+other.slice(2)) + " (법령 전체)", href: lawLink(+other.slice(2)) };
  }
  // AI 근거 앞 표지와 '다른 후보'를 떼어 읽기 쉽게 한다
  function aiReason(s: string) {
    let t = s.replace(/^\[개념차용·조문 추정\]\s*/, "");
    const own = /^\[기관 자체 운영 조항\]\s*/.test(t);
    t = t.replace(/^\[기관 자체 운영 조항\]\s*/, "");
    const [why, alt] = t.split(" / 다른 후보: ");
    return `<div class="why-ai"><span class="lbl">AI 판단 근거</span>${esc(why)}${own ? '<div class="sub">기관이 자기 운영을 위해 같은 꼴로 둔 조항이라 필요도를 낮췄습니다</div>' : ""}${
      alt ? `<div class="sub">다른 후보 조문: ${esc(alt)}</div>` : ""}</div>`;
  }
  // 묶음 하나(상대 조문 × 관계 종류)
  function relGroup(es: any[], id: string) {
    const e = es[0], other = e.from === id ? e.to : e.from;
    const { who, href } = whoOf(other, e);
    const name = href ? `<a href="${esc(href)}">${esc(who)}</a>` : esc(who);
    const terms = [...new Set(es.map((x) => x.text).filter(Boolean))] as string[];
    // 방향 문장은 '이 조문'이 관계의 출발 조문일 때만 맞다(법령·다른 조문 상세에서는 종류 꼬리표만)
    const mine = e.from === id;
    const meaning = mine ? MEANING[e.kind]?.(/개념차용/.test(e.kind) ? terms.join("', '") : "") ?? "" : "";
    const nec = e.necessity ? `<span class="nec">필요도 ${esc(e.necessity)}</span>` : "";
    const notes = [...new Set(es.map((x) => x.note).filter(Boolean))].map((n) => `<div class="sub">※ ${esc(NOTE[n as string] ?? n)}</div>`).join("");
    let body = "";
    if (AI_KINDS.has(e.kind)) body = [...new Set(es.map((x) => x.evidence).filter(Boolean))].map((s) => aiReason(s as string)).join("");
    else if (e.kind === "동반개정이력") {
      body = es.filter((x) => x.evidence).map((x) => `<div class="evi"><span class="lbl">개정 부칙 문구${x.text ? ` · ${esc(x.text)}` : ""}</span>${esc(x.evidence)}</div>`).join("");
    } else {
      // 원문 근거: 저장된 조각(인용 앞뒤 40자)을 먼저 보이고, 화면에 나타나면 전문을 받아 문장 전체로 바꾼다
      const src = OWN_SIDE.has(e.kind) ? e.from : OTHER_SIDE.has(e.kind) ? e.to : null;
      const a = artOf(src);
      const evs = es.filter((x) => x.evidence).map((x) => ({ s: x.evidence as string, m: (x.text as string) || "" }));
      if (evs.length) {
        body = `<div class="evis"${a ? ` data-k="${esc(`${a.law}:${a.key}`)}"` : ""} data-ev="${esc(JSON.stringify(evs))}">` +
          evs.map((v) => `<div class="evi"><span class="lbl">근거 문장</span>…${esc(v.s)}…</div>`).join("") + "</div>";
      }
    }
    return `<div class="rel"><div class="rel-head">${tag(e.kind)}<b>${name}</b>${nec}</div>
      ${mine ? `<div class="dir"><span class="side">${SIDE[e.kind] ?? ""}</span>${esc(meaning)}${es.length > 1 && !AI_KINDS.has(e.kind) ? ` · ${es.length}곳` : ""}</div>` : ""}${notes}${body}</div>`;
  }
  // 관계 목록 → 묶음 HTML. 순서는 들어온 순서(종류 순)를 지킨다
  function relGroups(rels: any[], id: string) {
    const groups = new Map<string, any[]>();
    rels.forEach((e) => {
      const other = e.from === id ? e.to : e.from;
      const k = `${e.kind}|${other ?? "?" + (e.text ?? "")}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(e);
    });
    return [...groups.values()].map((es) => relGroup(es, id)).join("");
  }
  // 전문을 한 번만 받는다(상세 본문 상자와 같은 기억 장소를 쓴다)
  function getFull(law: number, key: string): Promise<string | null> {
    const k = `${law}:${key}`;
    if (fullText.has(k)) return Promise.resolve(fullText.get(k)!);
    const own = Object.values(D.articles).find((a) => a.law === law && a.key === key);
    if (own && !(D.cut_marked ? own.cut : own.text.length >= 700)) return Promise.resolve(own.text);
    return fetch(`/api/article?law=${law}&key=${encodeURIComponent(key)}`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!j || typeof j.text !== "string") return null; fullText.set(k, j.text); return j.text as string; }).catch(() => null);
  }
  // 조각이 들어 있는 줄(조문 본문은 항·호마다 줄이 나뉜다) 전체. 너무 길면 조각 앞뒤 250자만
  // 조각 안에 인용 표기(m)가 있으면 그 표기가 든 줄만 보인다(조각이 항 머리말 줄까지 걸치는 경우)
  function lineAround(text: string, snip: string, m = ""): string | null {
    const at = text.indexOf(snip);
    if (at < 0) return null;
    const f = m ? snip.indexOf(m) : -1;
    const i = f >= 0 ? at + f : at, len = f >= 0 ? m.length : snip.length;
    let s = text.lastIndexOf("\n", i) + 1, t = text.indexOf("\n", i + len);
    if (t < 0) t = text.length;
    const pre = i - s > 250 ? "…" : "", post = t - (i + len) > 250 ? "…" : "";
    if (pre) s = i - 250;
    if (post) t = i + len + 250;
    return pre + text.slice(s, t).trim() + post;
  }
  // 문장 안에서 이 관계를 만든 표기만 강조한다. 못 찾으면 인용·위임 문구 전체 강조로 대신한다
  function markCite(line: string, m: string) {
    const tries = m ? [m, m.replace(/^「[^」]*」\s*/, "")].filter((x) => x.length >= 3) : [];
    for (const t of tries) {
      const i = line.indexOf(t);
      if (i >= 0) return esc(line.slice(0, i)) + `<mark class="hl">${esc(t)}</mark>` + esc(line.slice(i + t.length));
    }
    return highlight(line);
  }
  // 화면에 나타난 근거 묶음만 전문을 받아 문장으로 바꾼다(관계가 수백 개인 조문에서 요청이 몰리지 않게)
  const eviObserver = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver((ents) => {
    ents.forEach((en) => { if (en.isIntersecting) { eviObserver!.unobserve(en.target); expandEvis(en.target as HTMLElement); } });
  });
  async function expandEvis(box: HTMLElement) {
    const k = box.dataset.k;
    const evs: { s: string; m: string }[] = JSON.parse(box.dataset.ev || "[]");
    const cut = k ? k.indexOf(":") : -1;
    const text = k ? await getFull(+k.slice(0, cut), k.slice(cut + 1)) : null;
    const seen = new Set<string>();
    const html = evs.map((v) => {
      const line = (text && lineAround(text, v.s, v.m)) || null;
      const key = line ?? v.s;
      if (seen.has(key)) return "";
      seen.add(key);
      return `<div class="evi"><span class="lbl">근거 문장</span>${line ? markCite(line, v.m) : "…" + markCite(v.s, v.m) + "…"}</div>`;
    }).join("");
    if (box.isConnected) box.innerHTML = html;
  }
  function watchEvis(el: HTMLElement) {
    // 앞 8묶음은 바로 채우고, 나머지는 화면에 나타날 때 채운다
    el.querySelectorAll<HTMLElement>(".evis").forEach((b, i) => (eviObserver && i >= 8 ? eviObserver.observe(b) : expandEvis(b)));
  }
  // 본문 상자: 확인할 부분(인용·조문 번호·위임·특례·차용 용어)을 파란 굵은 글씨로. 관계도 데이터는 앞부분만 담으므로 잘렸으면 전문을 받아 바꾼다
  const fullText = new Map<string, string>();
  function textBox(art: { law: number; key: string; text: string; cut?: boolean }, cut: number, terms: string[]) {
    const k = `${art.law}:${art.key}`;
    const known = fullText.get(k);
    // 잘림 표시가 있는 데이터면 그것을 믿고, 예전 데이터면 길이로 짐작한다
    const truncated = !known && (D.cut_marked ? !!art.cut : art.text.length >= cut);
    const html = `<div class="text" data-k="${esc(k)}">${highlight(known ?? art.text, terms)}${truncated ? '<span class="more"> … 전문을 불러오는 중</span>' : ""}</div>`;
    if (truncated) {
      fetch(`/api/article?law=${art.law}&key=${encodeURIComponent(art.key)}`).then((r) => (r.ok ? r.json() : null)).then((j) => {
        if (!j || typeof j.text !== "string") return;
        fullText.set(k, j.text);
        detail.querySelectorAll(`.text[data-k="${CSS.escape(k)}"]`).forEach((box) => { box.innerHTML = highlight(j.text, terms); });
        // 현행 전문이 오면 시행예정 비교도 전문 기준으로 다시 그린다
        detail.querySelectorAll(`.pend-wrap[data-k="${CSS.escape(k)}"]`).forEach((box) => { box.innerHTML = pendingInner(`a:${k}`); });
      }).catch(() => {});
    }
    return html;
  }
  const LEGEND = `<p class="hl-legend"><mark class="hl">파란 굵은 글씨</mark>는 다른 조문과 이어지는 부분입니다.</p>`;
  // 개념차용 관계는 dst_text에 용어가 들어 있다
  const termsOf = (rels: any[]) => rels.filter((e) => /개념차용/.test(e.kind) && e.text).map((e) => e.text as string);
  // 조문 중심 화면의 상세는 3단: 기준 조문(왼쪽 목록에서 고른 조문) · 선택한 조문(그래프에서 누른 마디) · 사유(2026-11-17 사용자 요청)
  let selRef: string | null = null, shown: { id: string; rels: any[]; bundles: any[] } | null = null;
  // 자치법규 묶음 한 줄: 몇 건이 어느 방향으로 이어졌는지 문장으로
  const BUNDLE_MEANING: Record<string, string> = {
    "피인용": "▶ 이 조문을 가리키는 조례·규칙", "위임": "▶ 이 조문이 정하도록 맡긴 조례·규칙",
    "인용": "◀ 이 조문이 가리키는 조례·규칙", "상위 위임": "◀ 이 조문에 정하도록 맡긴 조례·규칙",
  };
  const bundleLine = (b: any) => `<div class="rel"><div class="rel-head"><span class="tag" style="background:var(--ordin)">자치법규</span><b>${b.count.toLocaleString()}건${b.docs ? ` · ${b.docs.toLocaleString()}개 문서` : ""} · ${b.orgs}개 지자체</b></div>
    <div class="dir">${esc(BUNDLE_MEANING[b.kind] ?? b.kind)}</div><div class="evi"><span class="lbl">예시</span>${b.examples.map(esc).join(" / ")}</div></div>`;
  // 시행예정 비교: 현행 본문에 없는 줄을 표시한다. 현행 전문을 아직 못 받았으면 미리보기 기준이라 더 많이 표시될 수 있다
  function pendingText(p: Pending, now: string) {
    const have = new Set(now.split("\n").map((l) => l.trim()));
    const body = p.text.split("\n").map((l) => (have.has(l.trim()) ? esc(l) : `<mark class="chg">${esc(l)}</mark>`)).join("\n");
    return `<div class="text pend-text">${body}${p.cut ? '<span class="more"> … (앞 1,500자만 보입니다)</span>' : ""}</div>`;
  }
  function pendingBox(id: string) {
    if (!PEND[id]) return "";
    const a = D.articles[id];
    return `<div class="pend-wrap" data-k="${esc(`${a.law}:${a.key}`)}">${pendingInner(id)}</div>`;
  }
  function pendingInner(id: string) {
    const ps = PEND[id], a = D.articles[id], now = fullText.get(`${a.law}:${a.key}`) ?? a.text;
    return ps.map((p) => `<div class="pend-head"><span class="pend">시행예정</span>${esc(pendWhen(p))}${p.deleted ? " — 이 조문이 삭제됩니다" : ""}</div>` +
      (p.deleted ? "" : pendingText(p, now))).join("") +
      `<p class="hint">시행예정 본문에서 <mark class="chg">바뀌는 줄</mark>을 표시했습니다. 관계도는 현행 기준입니다.</p>`;
  }
  function showPendingNew(lid: number) {
    const ps = PNEW.filter((p) => p.law === lid);
    detail.innerHTML = `<h3>${esc(lawName(lid))}</h3><div class="law">시행예정 · 새로 생기는 조문 ${ps.length.toLocaleString()}개</div>
      <p class="hint">아직 시행 전이라 관계도에는 없습니다.</p>` +
      ps.map((p) => `<div class="pend-head"><span class="pend">시행예정</span><b>${esc(p.label)} ${esc(p.title)}</b> · ${esc(pendDate(p.eff))}</div>
        <div class="text pend-text">${esc(p.text)}${p.cut ? '<span class="more"> … (앞 1,500자만 보입니다)</span>' : ""}</div>`).join("");
  }
  function showArticle(id: string, rels: any[], bundles: any[]) {
    const a = D.articles[id];
    if (shown?.id !== id) selRef = null;
    shown = { id, rels, bundles };
    detail.innerHTML = `${LEGEND}
      <section class="dsec dsec-base"><h4>기준 조문</h4><h3>${esc(a.label)} ${esc(a.title)}</h3><div class="law">${esc(lawName(a.law))}</div>
        ${textBox(a, 700, termsOf(rels))}${pendingBox(id)}</section>
      <section class="dsec dsec-sel" id="d-sel"></section>
      <section class="dsec dsec-why" id="d-why"></section>`;
    if (selRef && selRef.startsWith("b:")) selectOrdin(selRef.slice(2));
    else if (selRef && selRef.startsWith("l:")) selectLaw(+selRef.slice(2));
    else if (selRef) selectArticle(selRef); else showWhyAll();
  }
  // 아무 마디도 고르지 않았을 때: 가운데 칸은 안내, 사유 칸은 기준 조문의 관계 전부
  function showWhyAll() {
    if (!shown) return;
    const { id, rels, bundles } = shown;
    const sorted = [...rels].sort((x, y) => kord(x.kind) - kord(y.kind));
    $("d-sel").innerHTML = `<h4>선택한 조문</h4><p class="hint">그래프에서 조문을 누르면 여기에 본문이 나오고, 아래에는 두 조문 사이의 사유만 보입니다.</p>`;
    $("d-why").innerHTML = `<h4>사유 · 관계 ${(rels.length + bundles.length).toLocaleString()}개 전부</h4>
      ${bundles.map(bundleLine).join("")}
      ${relGroups(sorted, id) || '<p class="hint">켜 둔 종류의 관계가 없습니다. 위에서 관계 종류를 골라 보세요.</p>'}`;
    watchEvis($("d-why"));
  }
  const backBtn = `<button class="btn" type="button" data-act="all">← 관계 전부 보기</button>`;
  function wireSel() {
    $("d-sel").querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => {
      const act = (b as HTMLElement).dataset.act!;
      if (act === "all") { selRef = null; cy?.$(":selected").unselect(); showWhyAll(); }
      else go(act);
    }));
  }
  function selectArticle(ref: string) {
    if (!shown) return;
    selRef = ref;
    const own = D.articles[ref], o = own || D.others[ref];
    const between = shown.rels.filter((e) => e.from === ref || e.to === ref).sort((x, y) => kord(x.kind) - kord(y.kind));
    const href = own ? "" : lawLink(o.law, o.key);
    $("d-sel").innerHTML = `<h4>선택한 조문</h4><h3>${esc(o.label)} ${esc(o.title)}</h3><div class="law">${esc(lawName(o.law))}</div>
      ${textBox(o, own ? 700 : 260, termsOf(between))}
      <p class="sel-acts">${backBtn}
        ${own ? `<button class="btn" type="button" data-act="${esc(ref)}">이 조문을 기준으로 보기 →</button>` : ""}
        ${href ? `<a class="btn" href="${esc(href)}">이 조문 중심 관계도 →</a>` : ""}</p>`;
    $("d-why").innerHTML = `<h4>사유 · 두 조문 사이 관계 ${between.length}개</h4>
      ${relGroups(between, shown.id) || '<p class="hint">켜 둔 종류의 관계가 없습니다.</p>'}`;
    watchEvis($("d-why"));
    wireSel();
  }
  function selectLaw(lid: number) {
    if (!shown) return;
    selRef = "l:" + lid;
    const lawOf = (x: string | null) => !x ? null : D.articles[x] ? D.articles[x].law : D.others[x] ? D.others[x].law : x.startsWith("l:") ? +x.slice(2) : null;
    const between = shown.rels.filter((e) => lawOf(e.from === shown!.id ? e.to : e.from) === lid).sort((x, y) => kord(x.kind) - kord(y.kind));
    const href = lawLink(lid);
    $("d-sel").innerHTML = `<h4>선택한 법령</h4><h3>${esc(lawName(lid))}</h3><div class="law">${esc((LAWS[lid] || {}).authority || "")}</div>
      <p class="sel-acts">${backBtn}${href ? ` <a class="btn" href="${esc(href)}">이 법령 관계도 →</a>` : ""}</p>`;
    $("d-why").innerHTML = `<h4>사유 · 이 법령과의 관계 ${between.length}개</h4>${relGroups(between, shown.id)}`;
    watchEvis($("d-why"));
    wireSel();
  }
  // 자치법규 묶음: 어느 지자체가 이 조문과 이어졌는지(지자체 이름은 앞 40곳, 예시 조례는 6개까지 담겨 있다)
  // 지자체 이름은 org_refs가 있으면 버튼이 되고, 누르면 그 지자체 조례 본문을 아래 칸에 보여 준다
  const orgList = (b: any) => `<p class="orgs">${b.org_names.map((n: string, i: number) => b.org_refs?.[i]
    ? `<button type="button" class="org" data-org="${i}">${esc(n)}</button>` : `<span>${esc(n)}</span>`).join(" · ")}${
    b.orgs > b.org_names.length ? ` 외 ${(b.orgs - b.org_names.length).toLocaleString()}곳` : ""}</p>`;
  const ordinHint = `<p class="hint">자치법규는 지자체마다 비슷한 조례가 많아 조문마다 한 묶음으로 보여 줍니다. 위에서 지자체 이름을 누르면 그 조례 본문이 여기에 나옵니다.</p>`;
  function selectOrdin(kind: string) {
    if (!shown) return;
    const b = shown.bundles.find((x) => x.kind === kind);
    if (!b) return;
    selRef = "b:" + kind;
    $("d-sel").innerHTML = `<h4>선택한 자치법규</h4><h3>자치법규 ${b.count.toLocaleString()}건${b.docs ? ` · ${b.docs.toLocaleString()}개 문서` : ""} · ${esc(kind)}</h3>
      <div class="law">${b.orgs.toLocaleString()}개 지자체${b.org_refs ? " · 이름을 누르면 조례 본문" : ""}</div>${orgList(b)}
      <p class="sel-acts">${backBtn}</p>`;
    $("d-why").innerHTML = `<h4>사유 · 예시 조례</h4>${bundleLine(b)}${ordinHint}`;
    wireSel();
    $("d-sel").querySelectorAll<HTMLButtonElement>("button.org").forEach((btn) => btn.addEventListener("click", () => {
      $("d-sel").querySelectorAll("button.org").forEach((x) => x.setAttribute("aria-pressed", String(x === btn)));
      const i = +btn.dataset.org!, ref = b.org_refs![i]!;
      $("d-why").innerHTML = `<h4>조례 본문</h4><h3>${esc(ref[2])}</h3><div class="law">${esc(b.org_names[i])}</div>
        ${textBox({ law: ref[0], key: ref[1], text: "", cut: true }, 0, [])}${bundleLine(b)}`;
    }));
  }
  function showOrdinAll(kind: string) {
    const bs = D.ordin_bundles.filter((b) => b.kind === kind).sort((x, y) => y.count - x.count);
    const total = bs.reduce((s, b) => s + b.count, 0);
    detail.innerHTML = `<h3>자치법규 ${total.toLocaleString()}건 · ${esc(kind)}</h3>
      <p class="hint">${esc(D.system)} 체계 조문 ${bs.length}개와 이어져 있습니다. 조문을 누르면 그 조문 중심으로 봅니다.</p>
      ${bs.map((b) => `<div class="rel"><span class="tag" style="background:var(--ordin)">자치법규</span><b><a href="#${esc(toHash(b.from))}">${esc(lawName(D.articles[b.from]?.law))} ${esc(artName(b.from))}</a></b> · ${b.count.toLocaleString()}건${b.docs ? ` · ${b.docs.toLocaleString()}개 문서` : ""} · ${b.orgs}개 지자체<div class="evi">${b.examples.map(esc).join(" / ")}</div></div>`).join("")}`;
  }
  function showOther(nid: string) {
    const o = D.others[nid];
    const rels = visibleEdges().filter((e) => e.to === nid || e.from === nid);
    const href = lawLink(o.law, o.key);
    detail.innerHTML = `${LEGEND}<h3>${esc(o.label)} ${esc(o.title)}</h3><div class="law">${esc(lawName(o.law))}</div>
      ${textBox(o, 260, termsOf(rels))}
      ${href ? `<p><a class="btn" href="${esc(href)}">이 조문 중심 관계도 보기 →</a></p>` : ""}
      <p class="hint">이 조문과 이어진 ${esc(D.system)} 체계 조문</p>
      ${relGroups(rels, nid)}`;
    watchEvis(detail);
  }
  function showLaw(lid: number) {
    const rels = visibleEdges().filter((e) => (e.to && D.others[e.to] && D.others[e.to].law === lid) || e.to === "l:" + lid);
    const href = lawLink(lid);
    detail.innerHTML = `<h3>${esc(lawName(lid))}</h3><div class="law">${esc((LAWS[lid] || {}).authority || "")}</div>
      ${href ? `<p><a class="btn" href="${esc(href)}">이 법령 관계도 보기 →</a></p>` : ""}
      <p class="hint">${esc(D.system)} 체계와 이어진 관계 ${rels.length}개</p>${rels.slice(0, 60).map((e) => relGroup([e], e.to!)).join("")}`;
    watchEvis(detail);
  }
  function showInner(lid: number) {
    detail.innerHTML = `<h3>${esc(lawName(lid))}</h3><div class="law">${esc((LAWS[lid] || {}).authority || "")}</div>
      <p class="hint">같은 체계(법률·시행령·시행규칙) 안 다른 조문과의 관계 ${(innerByLaw[lid] || 0).toLocaleString()}개입니다.
      왼쪽 목록에서 조문을 고르면 어느 조문과 어떻게 이어졌는지 볼 수 있습니다.</p>`;
  }
  function showOverviewDetail(perLaw: Record<number, number>) {
    const top = Object.entries(perLaw).sort((a, b) => b[1] - a[1]).slice(0, 12);
    detail.innerHTML = `<p class="hint">왼쪽에서 조문을 고르면 그 조문을 가운데 둔 마인드맵을 볼 수 있습니다. 소관기관을 누르면 펼쳐지고, 법령을 누르면 이어진 관계가 여기 나옵니다.</p>
      <h3>가장 많이 이어진 법령</h3>${top.map(([id, n]) => `<div class="rel"><b>${esc(lawName(+id))}</b> · 관계 ${n}개</div>`).join("")}`;
  }

  // 주소 해시: 조문 하나를 링크로 보낼 수 있게(a:법령id:조문열쇠 → a-법령id-조문열쇠)
  // 앞의 두 ':'만 바꾼다. 별표 조문키(tbl:서식:000900) 안의 ':'까지 바꾸면 새로고침 때 조문을 못 찾는다
  const toHash = (id: string) => (id ? id.replace(/^a:(\d+):/, "a-$1-") : "");
  const fromHash = (h: string) => {
    let d = h;
    try { d = decodeURIComponent(h); } catch { return ""; } // 잘린 링크(%E 등)는 개요로
    const id = d.replace(/^a-(\d+)-/, "a:$1:");
    return D.articles[id] ? id : byLabel(d);
  };
  // 사람이 쓴 해시(#제42조, #시행령 제5조, #전자정부법 시행규칙 제3조의2)도 받는다. 법령 이름을 안 쓰면 법률 → 시행령 → 시행규칙 순으로 먼저 있는 조문
  function byLabel(d: string) {
    const m = /^(.*?)(제\d+조(?:의\d+)?)$/.exec(d.replace(/\s+/g, ""));
    if (!m) return "";
    const [, pre, jo] = m;
    for (const l of OWN) {
      if (pre && !l.name.replace(/\s+/g, "").endsWith(pre)) continue;
      const hit = Object.entries(D.articles).find(([, a]) => a.law === l.id && a.label.replace(/\s+/g, "") === jo);
      if (hit) return hit[0];
    }
    return "";
  }
  function setHash(id: string) {
    const h = toHash(id);
    if (location.hash.slice(1) !== h) history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }
  function go(id: string) { focus(id); }
  function render() { const h = fromHash(location.hash.slice(1)); if (D.articles[h]) focus(h); else overview(); }
  const onOverview = () => overview();
  $("overview").addEventListener("click", onOverview);
  // PNG·PDF 저장: 지금 보이는 관계도(고른 조문 중심 또는 법령 전체)를 화면 밖 부분까지 통째로 내려받는다
  // 형식 메뉴에서 고르면 메뉴를 닫고, 진행 상태는 다운로드 버튼 글자로 보여 준다
  const saveMenu = root.querySelector<HTMLDetailsElement>(".save-menu");
  const saveLabel = saveMenu?.querySelector<HTMLElement>(".save-label");
  const onSave = async (ev: Event) => {
    const ext = (ev.currentTarget as HTMLButtonElement).dataset.save as "png" | "pdf";
    if (!cy || !saveMenu || !saveLabel || saveMenu.getAttribute("aria-busy") === "true") return;
    saveMenu.open = false;
    const btn = saveLabel, label = btn.textContent;
    saveMenu.setAttribute("aria-busy", "true");
    btn.textContent = `${ext.toUpperCase()} 만드는 중…`;
    // 화면(GraphView)이 가운데 알림을 띄우도록 알린다
    root.dispatchEvent(new CustomEvent("lw-save", { detail: ext }));
    // 저장 계산은 화면을 멈추게 하므로(PNG 1초·PDF 3~4초) 알림이 먼저 그려지도록 한 번 쉬었다 시작한다
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    try {
      const a = current ? D.articles[current] : null;
      const view = a ? `${lawName(a.law)} ${a.label} 중심` : "법령 전체";
      const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
      const title = $("title").textContent ?? "";
      const canvas = await composeCanvas(cy, css("panel") || "#fff");
      await (ext === "png" ? savePng : savePdf)(canvas, exportFileName([title, view, day.replaceAll("-", "")], ext));
      btn.textContent = label;
    } catch (e) {
      console.error("관계도 저장 실패:", e);
      btn.textContent = "저장 실패";
      setTimeout(() => { btn.textContent = label; }, 2500);
    } finally {
      saveMenu.removeAttribute("aria-busy");
      root.dispatchEvent(new CustomEvent("lw-save", { detail: null }));
    }
  };
  const saveBtns = [...root.querySelectorAll<HTMLButtonElement>("[data-save]")];
  saveBtns.forEach((b) => b.addEventListener("click", onSave));
  // 메뉴 바깥을 누르거나 Esc를 누르면 형식 메뉴를 닫는다
  const onSaveOutside = (ev: MouseEvent) => { if (saveMenu?.open && !saveMenu.contains(ev.target as Node)) saveMenu.open = false; };
  const onSaveKey = (ev: KeyboardEvent) => { if (ev.key === "Escape" && saveMenu?.open) { saveMenu.open = false; saveMenu.querySelector("summary")?.focus(); } };
  document.addEventListener("click", onSaveOutside);
  document.addEventListener("keydown", onSaveKey);
  window.addEventListener("hashchange", render);
  const mq = matchMedia("(prefers-color-scheme: dark)");
  const restyle = () => cy && cy.style(style());
  mq.addEventListener("change", restyle);
  render();

  // 개정안 겹쳐 보기를 켜고 끈다. 지금 그 조문을 보고 있으면 확대·위치를 유지한 채 다시 그린다
  const setAmend = (ov: { id: string; changes: AmendMark[] } | null) => {
    amendOv = ov;
    if (current && (!ov || ov.id === current)) {
      focus(current, cy && cy.$id("C").length ? snapshot("C") : undefined);
      // 결과가 오면 바뀐 잎과 기준 조문이 한 화면에 들게 맞춘다(새로 생긴 상대는 바깥쪽에 달려 화면 밖에 있곤 했다)
      const hit = ov && cy ? cy.nodes(".am-add, .am-del, .am-chk").union(cy.$id("C")) : null;
      if (hit && hit.length > 1) { cy.fit(hit, 40); if (cy.zoom() > 1) { cy.zoom(1); cy.center(hit); } }
    } else drawList(search.value.trim());
  };
  const dispose = () => {
    eviObserver?.disconnect();
    window.removeEventListener("hashchange", render);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("scroll", closeHelp, true);
    pop.remove();
    mq.removeEventListener("change", restyle);
    search.removeEventListener("input", onSearch);
    $("foldall").removeEventListener("click", onFoldAll);
    $("overview").removeEventListener("click", onOverview);
    saveBtns.forEach((b) => b.removeEventListener("click", onSave));
    document.removeEventListener("click", onSaveOutside);
    document.removeEventListener("keydown", onSaveKey);
    orgBtn.removeEventListener("click", onOrgBtn);
    orgPanel.removeEventListener("change", onOrgChange);
    orgPanel.removeEventListener("click", onOrgClick);
    orgQ.removeEventListener("input", onOrgQ);
    orgChips.removeEventListener("click", onChip);
    document.removeEventListener("click", onOrgOutside);
    document.removeEventListener("keydown", onOrgKey);
    if (cy) cy.destroy();
  };
  return { dispose, setAmend };
}
