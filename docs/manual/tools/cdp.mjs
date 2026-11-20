// 사용자 매뉴얼 캡처용: 설치된 Chrome을 화면 없이 띄워 DevTools 프로토콜로 조작·캡처하는 작은 도구
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ width = 1440, height = 900, scale = 1, port = 9333 } = {}) {
  const prof = join(tmpdir(), "lw-manual-chrome");
  mkdirSync(prof, { recursive: true });
  const proc = spawn(CHROME, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, "--no-first-run",
    "--hide-scrollbars", "--lang=ko-KR", `--window-size=${width},${height}`, "about:blank",
  ], { stdio: "ignore" });
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    await sleep(200);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) ws = page.webSocketDebuggerUrl;
    } catch { /* 아직 안 떴다 */ }
  }
  if (!ws) throw new Error("Chrome 연결 실패");
  const sock = new WebSocket(ws);
  await new Promise((r, j) => { sock.onopen = r; sock.onerror = j; });
  let id = 0;
  const waits = new Map();
  sock.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && waits.has(d.id)) { const w = waits.get(d.id); waits.delete(d.id); d.error ? w.j(new Error(d.error.message)) : w.r(d.result); }
  };
  const send = (method, params = {}) => new Promise((r, j) => { const n = ++id; waits.set(n, { r, j }); sock.send(JSON.stringify({ id: n, method, params })); });
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false });

  const page = {
    send,
    // 페이지 안에서 식을 계산해 값을 돌려준다(await 가능)
    async eval(expr) {
      const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error("eval 실패: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result.value;
    },
    async until(expr, ms = 40000) {
      const t = Date.now();
      while (Date.now() - t < ms) { if (await page.eval(`!!(${expr})`).catch(() => false)) return true; await sleep(250); }
      throw new Error("기다림 시간 초과: " + expr);
    },
    async goto(url, ready = "document.readyState === 'complete'") {
      await send("Page.navigate", { url });
      await sleep(500);
      await page.until(ready);
      await sleep(600);
    },
    async click(x, y) {
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
        await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await sleep(400);
    },
    // CSS 선택자(또는 텍스트를 담은 요소)의 가운데를 실제 마우스로 누른다
    async clickSel(sel, text) {
      const r = await page.rect(sel, text);
      if (!r) throw new Error("요소 없음: " + sel + " " + (text ?? ""));
      await page.click(r.x + r.w / 2, r.y + r.h / 2);
    },
    async type(text) { await send("Input.insertText", { text }); await sleep(200); },
    async key(key, code, vk) {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: vk });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk });
      await sleep(300);
    },
    async rect(sel, text) {
      return page.eval(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})];
        const el = ${text == null ? "els[0]" : `els.find((e) => e.textContent.includes(${JSON.stringify(text)}))`};
        if (!el) return null; el.scrollIntoView({ block: "nearest" }); const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
    },
    // 따라하기 표시: 사각형 목록 [{x,y,w,h,n,label?}]에 빨간 테두리와 번호를 덧그린다
    async mark(boxes) {
      await page.eval(`(() => { document.querySelectorAll('.__mk').forEach((e) => e.remove());
        for (const b of ${JSON.stringify(boxes)}) {
          const d = document.createElement('div'); d.className = '__mk';
          Object.assign(d.style, { position: 'fixed', left: (b.x - 4) + 'px', top: (b.y - 4) + 'px', width: (b.w + 8) + 'px', height: (b.h + 8) + 'px',
            border: '3px solid #E8222E', borderRadius: '8px', zIndex: 99999, pointerEvents: 'none', boxShadow: '0 0 0 2px rgba(255,255,255,.8)' });
          if (b.n != null) { const n = document.createElement('span'); n.textContent = b.n;
            const left = b.nx === 'r' ? (b.w + 8 - 6) + 'px' : '-16px';
            Object.assign(n.style, { position: 'absolute', left, top: '-16px', minWidth: '28px', height: '28px', borderRadius: '14px', background: '#E8222E',
              color: '#fff', font: '700 16px/28px sans-serif', textAlign: 'center', padding: '0 4px', boxSizing: 'border-box', boxShadow: '0 1px 3px rgba(0,0,0,.4)' });
            d.appendChild(n); }
          document.body.appendChild(d); } })()`);
    },
    async unmark() { await page.eval("document.querySelectorAll('.__mk').forEach((e) => e.remove())"); },
    // 화면(또는 clip 영역)을 PNG로 저장
    async shot(file, clip) {
      await sleep(300);
      const p = { format: "png", captureBeyondViewport: false };
      // clip은 문서 좌표라 화면 좌표(getBoundingClientRect)에 스크롤 양을 더한다
      if (clip) { const sc = await page.eval("[scrollX, scrollY]"); p.clip = { ...clip, x: clip.x + sc[0], y: clip.y + sc[1], scale: 1 }; }
      const r = await send("Page.captureScreenshot", p);
      writeFileSync(file, Buffer.from(r.data, "base64"));
      console.log("캡처", file);
    },
    sleep,
    async close() { try { await send("Browser.close"); } catch { /* 이미 닫힘 */ } proc.kill(); },
  };
  return page;
}
