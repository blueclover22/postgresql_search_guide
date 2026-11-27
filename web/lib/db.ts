import { Pool } from "pg";

// dev 모드 HMR 로 모듈이 다시 로드돼도 Pool 을 하나만 유지한다
const globalForPg = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForPg.pgPool ?? new Pool({ connectionString: process.env.DATABASE_URL });

if (process.env.NODE_ENV !== "production") {
  globalForPg.pgPool = pool;
}
