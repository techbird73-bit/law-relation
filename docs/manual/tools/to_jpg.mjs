// 캡처 PNG를 문서에 넣을 JPEG로 바꾼다(용량 줄이기). shots/*.png → img/*.jpg
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
const require = createRequire(import.meta.url);
const sharp = require("../../../web/node_modules/sharp");
for (const f of readdirSync("shots").filter((f) => f.endsWith(".png") && !f.startsWith("_"))) {
  await sharp("shots/" + f).flatten({ background: "#ffffff" }).jpeg({ quality: 82, mozjpeg: true }).toFile("img/" + f.replace(".png", ".jpg"));
}
console.log(readdirSync("img").length, "장 변환");
