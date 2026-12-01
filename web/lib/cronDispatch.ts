// Vercel Cron 요청을 확인하고 어떤 GitHub 워크플로를 어떤 입력으로 실행시킬지 정한다(GitHub 예약이 통째로 빠지는 날 대비, 12-01)
export const REPO = "techbird73-bit/law-relation";

// w 값 → 실행할 워크플로 파일과 입력. 매일 갱신은 그날 이미 끝났으면 건너뛰게 check_done=yes로 건다
export const JOBS: Record<string, { file: string; inputs: Record<string, string> }> = {
  update: { file: "collect-raw.yml", inputs: { check_done: "yes" } },
  watch: { file: "watch.yml", inputs: {} },
};

export type Plan = { ok: true; file: string; inputs: Record<string, string> } | { ok: false; status: number; error: string };

// 비밀값이 비어 있으면 누구 요청이든 거절한다("Bearer "와 빈 값이 같아지는 것 막기)
export function planDispatch(w: string | null, auth: string | null, secret: string | undefined): Plan {
  if (!secret || auth !== `Bearer ${secret}`) return { ok: false, status: 401, error: "권한 없음" };
  const job = w ? JOBS[w] : undefined;
  if (!job) return { ok: false, status: 400, error: `모르는 작업: ${w ?? ""}` };
  return { ok: true, file: job.file, inputs: job.inputs };
}
