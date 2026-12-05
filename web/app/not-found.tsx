// 없는 주소·법령·문서를 열었을 때 보여 주는 한국어 안내 화면(404)
import Link from "next/link";

export const metadata = { title: "찾을 수 없는 화면 · KorLawWeave" };

export default function NotFound() {
  return (
    <main className="not-found">
      <h1>찾는 화면이 없습니다</h1>
      <p>주소가 잘못됐거나, 현행이 아닌 법령·규칙이거나, 이름이 바뀌었을 수 있습니다.</p>
      <p><Link className="btn" href="/">첫 화면에서 다시 찾기</Link></p>
    </main>
  );
}
