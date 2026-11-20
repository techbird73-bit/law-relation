// 캡처 검수용: 여러 PNG를 이름표와 함께 한 장의 격자 이미지로 묶는다
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sharp = require("../../../web/node_modules/sharp");
const [out, cols, w, ...files] = process.argv.slice(2);
const C = +cols, W = +w;
const tiles = await Promise.all(files.map(async (f) => {
  const img = sharp(f).resize({ width: W });
  const buf = await img.png().toBuffer();
  const m = await sharp(buf).metadata();
  return { f, buf, h: m.height };
}));
const H = Math.max(...tiles.map((t) => t.h)) + 24;
const rows = Math.ceil(tiles.length / C);
const comp = [];
tiles.forEach((t, i) => {
  const x = (i % C) * (W + 10), y = Math.floor(i / C) * (H + 10);
  const label = Buffer.from(`<svg width="${W}" height="22"><rect width="100%" height="100%" fill="#222"/><text x="6" y="16" font-size="14" fill="#fff" font-family="sans-serif">${t.f.split("/").pop()}</text></svg>`);
  comp.push({ input: label, left: x, top: y }, { input: t.buf, left: x, top: y + 24 });
});
await sharp({ create: { width: C * (W + 10), height: rows * (H + 10), channels: 3, background: "#888" } }).composite(comp).png().toFile(out);
console.log(out);
