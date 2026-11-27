import type { PoolClient } from "pg";
import { pool } from "@/lib/db";

// /bench 화면에서 실행하는 사전 정의 쿼리 (08장 SQL 이 만든 products_big 100만 건과 인덱스 5개를 쓴다).
// queries.ts·features.ts 와 같이 SQL 은 아래 상수로만 정하고, 사용자 입력은 항상 $1 파라미터로만 전달한다.
//
// 인덱스 전/후 비교는 DDL 없이 한다: 같은 쿼리를 "인덱스 사용"(기본 설정)과
// "인덱스 끔"(enable_indexscan·enable_bitmapscan·enable_indexonlyscan = off)으로 한 번씩 실행한다.
//
// 측정 방법:
// - 두 실행은 각각 따로 연결을 받아 따로 BEGIN READ ONLY 트랜잭션에서 실행한다. 시간 초과(오류)가 나면 그 트랜잭션은
//   더 쓸 수 없게 되는데, 트랜잭션이 나뉘어 있으면 SAVEPOINT 없이도 다른 쪽 실행에 영향이 없다.
// - 시간은 EXPLAIN (ANALYZE, BUFFERS) 의 Execution Time 이다. EXPLAIN ANALYZE 는 쿼리를 실제로 한 번 실행하므로,
//   "인덱스 끔" 처럼 수 초~15초 걸리는 쿼리를 결과 행을 얻으려고 한 번 더 실행하지 않는다.
//   두 실행을 같은 방법(Execution Time)으로 재므로 서로 비교할 수 있다. 네트워크·결과 전송 시간은 들어가지 않는다.
// - 결과 행과 실제 일치 건수(count(*))는 "인덱스 사용" 쪽에서만 따로 실행한다 (빠르기 때문).
//   "인덱스 끔" 쪽 건수는 EXPLAIN 맨 위 Limit 노드의 actual rows 로 본다.
// - 시간 초과는 statement_timeout 15초다 (SQLSTATE 57014). 오류 화면이 아니라 timedOut 으로 돌려준다.

export const MAX_QUERY_LENGTH = 100;
export const TIMEOUT_SECONDS = 15;

export const METHODS = ["like_prefix", "ilike", "trgm", "fts", "fts_rank", "bigm", "pgroonga"] as const;
export type Method = (typeof METHODS)[number];

export const INDEXES = [
  "products_big_name_pattern_idx",
  "products_big_name_trgm_idx",
  "products_big_search_vector_idx",
  "products_big_desc_bigm_idx",
  "products_big_pgroonga_idx",
] as const;
export type IndexName = (typeof INDEXES)[number];

export type MethodDef = {
  label: string;
  chapter: string;
  index: IndexName;
  // 본 쿼리 전에 같은 트랜잭션에서 실행하는 설정 (없으면 생략)
  setup?: string;
  sql: string;
  // 실제 일치 건수 (LIMIT 없이)
  countSql: string;
};

export const METHOD_DEFS: Record<Method, MethodDef> = {
  like_prefix: {
    label: "LIKE 앞부분 일치",
    chapter: "02장",
    index: "products_big_name_pattern_idx",
    sql: `SELECT id, name
FROM products_big
WHERE name LIKE $1 || '%'
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE name LIKE $1 || '%'`,
  },
  ilike: {
    label: "ILIKE 부분 일치",
    chapter: "02·03장",
    index: "products_big_name_trgm_idx",
    sql: `SELECT id, name
FROM products_big
WHERE name ILIKE '%' || $1 || '%'
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE name ILIKE '%' || $1 || '%'`,
  },
  trgm: {
    label: "pg_trgm 유사도",
    chapter: "03장",
    index: "products_big_name_trgm_idx",
    setup: "SET LOCAL pg_trgm.word_similarity_threshold = 0.5",
    sql: `SELECT id, name
FROM products_big
WHERE $1 <% name
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE $1 <% name`,
  },
  fts: {
    label: "전문 검색 (FTS)",
    chapter: "04장",
    index: "products_big_search_vector_idx",
    sql: `SELECT id, name
FROM products_big
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE search_vector @@ websearch_to_tsquery('simple', $1)`,
  },
  fts_rank: {
    label: "FTS + 순위",
    chapter: "05장",
    index: "products_big_search_vector_idx",
    sql: `SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products_big, websearch_to_tsquery('simple', $1) AS q
WHERE search_vector @@ q
ORDER BY rank DESC, id
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE search_vector @@ websearch_to_tsquery('simple', $1)`,
  },
  bigm: {
    label: "pg_bigm 2글자 조각",
    chapter: "06장",
    index: "products_big_desc_bigm_idx",
    sql: `SELECT id, name
FROM products_big
WHERE description LIKE '%' || $1 || '%'
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE description LIKE '%' || $1 || '%'`,
  },
  pgroonga: {
    label: "PGroonga",
    chapter: "06장",
    index: "products_big_pgroonga_idx",
    sql: `SELECT id, name
FROM products_big
WHERE ARRAY[name, description] &@~ $1
LIMIT 20`,
    countSql: `SELECT count(*) AS count FROM products_big WHERE ARRAY[name, description] &@~ $1`,
  },
};

// 허용 목록에 없는 값은 null (= 측정하지 않음)
export function parseMethod(value: string): Method | null {
  return (METHODS as readonly string[]).includes(value) ? (value as Method) : null;
}

export const TIMEOUT_SETUP = `SET LOCAL statement_timeout = '${TIMEOUT_SECONDS}s'`;
export const INDEX_OFF_SETUP = [
  "SET LOCAL enable_indexscan = off",
  "SET LOCAL enable_bitmapscan = off",
  "SET LOCAL enable_indexonlyscan = off",
];

export type BenchRun = {
  // 실제로 실행한 설정 (화면에 그대로 보여 준다)
  setup: string[];
  timedOut: boolean;
  // Execution Time (시간 초과면 중단될 때까지 기다린 시간)
  elapsedMs: number;
  plan: string;
  scans: string[];
  buffers: { hit: number; read: number } | null;
  // EXPLAIN 맨 위(Limit) 노드가 돌려준 행 수 = 화면에 나오는 건수 (최대 20)
  returned: number | null;
};

export type BenchResult = {
  method: Method;
  sql: string;
  params: string[];
  on: BenchRun;
  off: BenchRun;
  // "인덱스 사용" 쪽에서 실제로 받은 결과 행
  columns: string[];
  rows: Record<string, unknown>[];
  // LIMIT 없는 실제 일치 건수 (시간 초과면 null)
  matched: number | null;
};

const SCAN_PATTERN =
  /\b(Parallel Seq Scan|Seq Scan|Index Only Scan|Index Scan|Bitmap Index Scan|Bitmap Heap Scan) (?:using (\S+) )?on (\S+)/g;

// EXPLAIN 텍스트에서 scan 노드와 대상(인덱스 또는 테이블) 이름을 뽑는다
function extractScans(plan: string): string[] {
  const scans = [...plan.matchAll(SCAN_PATTERN)].map(([, node, index, name]) =>
    index ? `${node} using ${index}` : `${node} on ${name}`,
  );
  return [...new Set(scans)];
}

// 첫 번째 Buffers 줄 = 맨 위 노드가 읽은 페이지 합계 (마지막의 Planning Buffers 는 계획 단계 몫이라 쓰지 않는다)
function extractBuffers(plan: string): { hit: number; read: number } | null {
  const line = plan.match(/Buffers: ([^\n]*)/);
  if (!line) return null;
  const hit = line[1].match(/shared hit=(\d+)/);
  const read = line[1].match(/read=(\d+)/);
  return { hit: hit ? Number(hit[1]) : 0, read: read ? Number(read[1]) : 0 };
}

function isTimeout(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "57014";
}

// 읽기 전용 트랜잭션 안에서 실행하고 끝나면 ROLLBACK 한다 (features.ts readOnly 와 같은 방식)
async function readOnly<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    return await work(client);
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

async function applySetup(client: PoolClient, setup: string[]) {
  for (const statement of setup) await client.query(statement);
}

async function explainRun(client: PoolClient, def: MethodDef, q: string, setup: string[]): Promise<BenchRun> {
  await applySetup(client, setup);
  const start = performance.now();
  try {
    const result = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${def.sql}`, [q]);
    const plan = result.rows.map((row) => row["QUERY PLAN"]).join("\n");
    const exec = plan.match(/Execution Time: ([0-9.]+) ms/);
    const top = plan.match(/actual time=[0-9.]+\.\.[0-9.]+ rows=([0-9.]+)/);
    return {
      setup,
      timedOut: false,
      elapsedMs: exec ? Number(exec[1]) : performance.now() - start,
      plan,
      scans: extractScans(plan),
      buffers: extractBuffers(plan),
      returned: top ? Number(top[1]) : null,
    };
  } catch (e) {
    if (!isTimeout(e)) throw e;
    return { setup, timedOut: true, elapsedMs: performance.now() - start, plan: "", scans: [], buffers: null, returned: null };
  }
}

// 고른 방식 하나만 "인덱스 사용" → "인덱스 끔" 순서로 실행한다 (7방식을 한꺼번에 실행하지 않는다)
export async function runBench(method: Method, q: string): Promise<BenchResult> {
  const def = METHOD_DEFS[method];
  const base = [TIMEOUT_SETUP, ...(def.setup ? [def.setup] : [])];

  const on = await readOnly(async (client) => {
    const run = await explainRun(client, def, q, base);
    if (run.timedOut) return { run, columns: [] as string[], rows: [] as Record<string, unknown>[], matched: null };
    const result = await client.query(def.sql, [q]);
    let matched: number | null = null;
    try {
      const count = await client.query<{ count: string }>(def.countSql, [q]);
      matched = Number(count.rows[0].count);
    } catch (e) {
      if (!isTimeout(e)) throw e;
    }
    return { run, columns: result.fields.map((field) => field.name), rows: result.rows, matched };
  });

  const off = await readOnly((client) => explainRun(client, def, q, [...base, ...INDEX_OFF_SETUP]));

  return { method, sql: def.sql, params: [q], on: on.run, off, columns: on.columns, rows: on.rows, matched: on.matched };
}

// ---------------------------------------------------------------------
// 08장 객체 확인 — products_big 과 인덱스 5개가 있는지, 크기는 얼마인지 (가벼운 카탈로그 조회만)
// ---------------------------------------------------------------------

export type BenchStatus = {
  tableExists: boolean;
  // pg_class.reltuples (ANALYZE 가 정한 추정 행 수). 100만 건에 count(*) 를 하지 않으려고 쓴다
  estRows: number;
  heapSize: string;
  // 있는 인덱스만 담는다: 이름 → pg_relation_size
  indexes: Partial<Record<IndexName, string>>;
  ready: boolean;
};

const TABLE_STATUS_SQL = `SELECT reltuples::bigint AS est_rows,
       pg_size_pretty(pg_relation_size(oid)) AS heap_size
FROM pg_class
WHERE oid = to_regclass('public.products_big')`;

const INDEX_STATUS_SQL = `SELECT indexname,
       pg_size_pretty(pg_relation_size(format('%I.%I', schemaname, indexname)::regclass)) AS size
FROM pg_indexes
WHERE schemaname = 'public' AND tablename = 'products_big'`;

export async function getBenchStatus(): Promise<BenchStatus> {
  return readOnly(async (client) => {
    const table = await client.query<{ est_rows: string; heap_size: string }>(TABLE_STATUS_SQL);
    const indexes: Partial<Record<IndexName, string>> = {};
    if (table.rows.length === 0) return { tableExists: false, estRows: 0, heapSize: "", indexes, ready: false };

    const rows = await client.query<{ indexname: string; size: string }>(INDEX_STATUS_SQL);
    for (const row of rows.rows) {
      if ((INDEXES as readonly string[]).includes(row.indexname)) indexes[row.indexname as IndexName] = row.size;
    }
    return {
      tableExists: true,
      estRows: Number(table.rows[0].est_rows),
      heapSize: table.rows[0].heap_size,
      indexes,
      ready: INDEXES.every((name) => name in indexes),
    };
  });
}
