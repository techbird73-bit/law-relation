// Vercel Cron 요청 확인(비밀값)과 작업 고르기 규칙을 검사한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { planDispatch } from "./cronDispatch.ts";

test("비밀값이 맞으면 매일 갱신을 check_done=yes로 건다", () => {
  assert.deepEqual(planDispatch("update", "Bearer s3cret", "s3cret"), { ok: true, file: "collect-raw.yml", inputs: { check_done: "yes" } });
  assert.deepEqual(planDispatch("watch", "Bearer s3cret", "s3cret"), { ok: true, file: "watch.yml", inputs: {} });
});

test("비밀값이 틀리거나 없으면 401", () => {
  assert.equal((planDispatch("update", "Bearer x", "s3cret") as { status: number }).status, 401);
  assert.equal((planDispatch("update", null, "s3cret") as { status: number }).status, 401);
  // 서버에 비밀값이 비어 있으면 "Bearer "로도 통과하면 안 된다
  assert.equal((planDispatch("update", "Bearer ", "") as { status: number }).status, 401);
  assert.equal((planDispatch("update", "Bearer undefined", undefined) as { status: number }).status, 401);
});

test("모르는 작업이면 400", () => {
  assert.equal((planDispatch("rm", "Bearer s3cret", "s3cret") as { status: number }).status, 400);
  assert.equal((planDispatch(null, "Bearer s3cret", "s3cret") as { status: number }).status, 400);
});
