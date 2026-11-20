// 검색 결과에서 관계도로 넘어가는 동안 보이는 처리 중 화면(서버가 페이지를 준비하는 사이)
import Loader from "@/app/Loader";

export default function Loading() {
  return <Loader label="관계도를 여는 중입니다" sub="조문과 관계를 불러오고 있습니다." />;
}
