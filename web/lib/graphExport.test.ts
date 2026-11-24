// 관계도 내려받기의 파일 이름 정리와 종이 맞춤 계산 검증
import { test } from "node:test";
import assert from "node:assert/strict";
import { exportFileName, fitPage } from "./graphExport.ts";

test("파일 이름에 쓸 수 없는 글자는 바꾸고 빈 부분은 빼고 잇는다", () => {
  assert.equal(exportFileName(["전자정부법 관계도", "제42조", "", "20261125"], "png"), "전자정부법 관계도_제42조_20261125.png");
  assert.equal(exportFileName(["a/b:c", "x\ny"], "pdf"), "a_b_c_x_y.pdf");
});

test("그림은 비율을 지켜 여백 안 가운데에 놓인다", () => {
  const r = fitPage(2000, 1000, 297, 210, 8);
  assert.ok(Math.abs(r.w - 281) < 1e-9);
  assert.ok(Math.abs(r.h - 140.5) < 1e-9);
  assert.ok(Math.abs(r.x - 8) < 1e-9);
  assert.ok(Math.abs(r.y - (210 - 140.5) / 2) < 1e-9);
});
