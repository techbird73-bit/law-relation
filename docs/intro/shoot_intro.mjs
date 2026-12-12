// 소개자료용 화면 캡처: 운영 사이트를 번호 표시 없이 찍는다(첫 화면, 관계도 전체, 마인드맵)
import { launch } from "../manual/tools/cdp.mjs";
const B = process.env.MANUAL_BASE || "https://kor-lawweave.app";
const p = await launch({ width: 1440, height: 900, scale: 2 });
try {
  await p.goto(B + "/", "document.querySelector('.hero')");
  await p.sleep(1500);
  await p.shot("shots/home.png", { x: 0, y: 0, width: 1440, height: 640 });
  await p.goto(B + "/law/" + encodeURIComponent("주민등록법") + "#" + encodeURIComponent("제29조의2"), "document.querySelector('#list button') && document.querySelector('#cy')._cyreg");
  await p.sleep(2500);
  await p.shot("shots/graph.png");
  const r = await p.rect(".graph-wrap");
  await p.shot("shots/mindmap.png", { x: r.x, y: r.y, width: r.w, height: r.h });
} finally { await p.close(); }
