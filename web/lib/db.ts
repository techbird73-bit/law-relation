// 서버에서만 쓰는 Postgres 연결 풀. 브라우저로는 연결 정보가 가지 않는다
import "server-only";
import { Pool } from "pg";

// 배포에서는 읽기 전용 계정(WEB_DB_URL)만 쓴다. 로컬 개발은 프로젝트 루트 .env의 연결로 읽기만 한다
// 빌드할 때는 DB를 읽지 않으므로, 연결 정보는 처음 쿼리할 때 확인한다
const g = globalThis as unknown as { __lawPool?: Pool };
function pool(): Pool {
  if (g.__lawPool) return g.__lawPool;
  const url = process.env.WEB_DB_URL ?? (process.env.NODE_ENV === "development" ? process.env.SUPABASE_DB_URL : undefined);
  if (!url) throw new Error("WEB_DB_URL 환경변수가 없습니다");
  // 서버리스 함수 하나가 여러 연결을 잡지 않게 작게 둔다
  g.__lawPool = new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, ssl: { rejectUnauthorized: false } });
  return g.__lawPool;
}

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool().query(text, params);
  return r.rows as T[];
}

// 시간 제한을 둔 조회: 연결 하나를 빌려 statement_timeout을 걸고 끝나면 되돌린다(넘으면 오류). 맞는 행이 없으면 표를 끝까지 훑는 조회에 쓴다
export async function qWithin<T = Record<string, unknown>>(ms: number, text: string, params: unknown[] = []): Promise<T[]> {
  const c = await pool().connect();
  try {
    await c.query(`set statement_timeout = ${Math.max(1, Math.floor(ms))}`);
    return (await c.query(text, params)).rows as T[];
  } finally {
    await c.query("reset statement_timeout").catch(() => {});
    c.release();
  }
}
