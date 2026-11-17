// 법령 체계 관계도 주소(/law/법률이름, 조문은 #a-법령id-조문키). 실제 그리기는 GraphView가 맡는다
import type { Metadata } from "next";
import GraphView from "./GraphView";

type Props = { params: Promise<{ name: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const name = decodeURIComponent((await params).name);
  return { title: `${name} 관계도 · KorLawGraph` };
}

export default async function LawPage({ params }: Props) {
  const name = decodeURIComponent((await params).name);
  return <GraphView name={name} />;
}
