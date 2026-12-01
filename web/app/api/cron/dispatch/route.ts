// Vercel Cron이 부르는 경로: 비밀값을 확인하고 GitHub Actions 워크플로(매일 갱신·아침 감시)를 실행시킨다
import { NextResponse } from "next/server";
import { planDispatch, REPO } from "@/lib/cronDispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const plan = planDispatch(new URL(req.url).searchParams.get("w"), req.headers.get("authorization"), process.env.CRON_SECRET);
  if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: plan.status });
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return NextResponse.json({ error: "GITHUB_DISPATCH_TOKEN 없음" }, { status: 500 });
  const res = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${plan.file}/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    body: JSON.stringify({ ref: "main", inputs: plan.inputs }),
  });
  // 성공하면 204. 실패하면 GitHub 응답 일부를 남겨 Vercel 로그에서 원인을 볼 수 있게 한다
  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    console.error(`dispatch 실패 ${plan.file} ${res.status} ${body}`);
    return NextResponse.json({ error: `GitHub ${res.status}`, body }, { status: 502 });
  }
  return NextResponse.json({ dispatched: plan.file, inputs: plan.inputs });
}
