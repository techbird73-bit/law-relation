// 서버에서만 쓰는 Postgres 연결 풀. 브라우저로는 연결 정보가 가지 않는다
import "server-only";
import { Pool } from "pg";

// 배포에서는 읽기 전용 계정(WEB_DB_URL)만 쓴다. 로컬 개발은 프로젝트 루트 .env의 연결로 읽기만 한다
const url = process.env.WEB_DB_URL ?? (process.env.NODE_ENV === "development" ? process.env.SUPABASE_DB_URL : undefined);
if (!url) throw new Error("WEB_DB_URL 환경변수가 없습니다");

// 서버리스 함수 하나가 여러 연결을 잡지 않게 작게 둔다
const g = globalThis as unknown as { __lawPool?: Pool };
export const pool =
  g.__lawPool ??
  new Pool({ connectionString: url, max: 3, idleTimeoutMillis: 10_000, ssl: { rejectUnauthorized: false } });
if (process.env.NODE_ENV !== "production") g.__lawPool = pool;

export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const r = await pool.query(text, params);
  return r.rows as T[];
}
