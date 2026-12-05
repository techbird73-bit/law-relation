// 행정규칙·자치법규 문서 하나의 관계도 주소(/doc/admrul/문서ID, /doc/ordin/문서ID). 문서ID는 개정돼도 그대로라 주소가 유지된다
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { q } from "@/lib/db";
import GraphView from "../../../law/[name]/GraphView";

type Props = { params: Promise<{ source: string; sid: string }> };

async function docName(source: string, sid: string): Promise<string | null> {
  if (!["admrul", "ordin"].includes(source) || !/^\d{1,20}$/.test(sid)) return null;
  const [row] = await q<{ name: string }>(
    "select name from laws where status = '현행' and source = $1 and source_id = $2 limit 1", [source, sid]);
  return row?.name ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { source, sid } = await params;
  const name = await docName(source, sid);
  return { title: name ? `${name} 관계도 · KorLawWeave` : "찾을 수 없는 화면 · KorLawWeave" };
}

export default async function DocPage({ params }: Props) {
  const { source, sid } = await params;
  const name = await docName(source, sid);
  if (!name) notFound();
  return <GraphView name={name} api={`doc=${source}:${sid}`} kindLabel={source === "admrul" ? "행정규칙" : "자치법규"} />;
}
