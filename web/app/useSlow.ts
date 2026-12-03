// 처리가 0.8초를 넘길 때만 true가 되는 훅: 가운데 알림(Loader)을 짧은 처리마다 깜빡이지 않게 띄운다(조문 개정안 분석과 같은 기준)
import { useEffect, useState } from "react";

export const SLOW_MS = 800;

export function useSlow(busy: boolean, ms = SLOW_MS): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) { setSlow(false); return; }
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [busy, ms]);
  return slow;
}
