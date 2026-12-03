// 법령 전체 개정안 화면 주소(/amend/법률이름?law=법령id). 체계 안 법령(법률·시행령·시행규칙)을 찾아 화면(AmendLawView)에 넘긴다
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import { baseName, systemNames } from "@/lib/labels";
import AmendLawView from "./AmendLawView";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ name: string }>; searchParams: Promise<{ law?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = baseName(decodeURIComponent((await params).name));
  return { title: `${name} 전부개정안 분석 · KorLawWeave` };
}

export default async function AmendLawPage({ params, searchParams }: Props) {
  const name = decodeURIComponent((await params).name);
  const names = systemNames(name);
  const laws = (await q<{ id: number; name: string }>(
    "select id::float8 id, name from laws where status = '현행' and source = 'law' and name = any($1)", [names]))
    .sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  if (!laws.length) notFound();
  const want = Number((await searchParams).law);
  return <AmendLawView base={baseName(name)} laws={laws} initial={laws.some((l) => l.id === want) ? want : laws[0].id} />;
}
