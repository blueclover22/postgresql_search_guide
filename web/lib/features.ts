import type { PoolClient } from "pg";
import { pool } from "@/lib/db";

// /features/* 화면과 /api/suggest 에서 실행하는 사전 정의 쿼리 (07장 SQL 이 만든 객체를 쓴다).
// queries.ts 와 같이 SQL 은 아래 상수로만 정하고, 사용자 입력은 항상 $n 파라미터로만 전달한다.
//
// 필터·커서처럼 "있을 때만 붙는 조건" 은 ($2::text IS NULL OR category = $2) 꼴로 SQL 하나에 담았다.
// node-pg 는 이름 없는 prepared statement 로 실행하므로 PostgreSQL 이 실제 값을 넣고 계획을 세운다.
// 그래서 값이 없으면 조건이 통째로 지워지고, 있으면 category = '전자기기' 처럼 인덱스를 쓸 수 있는 조건만 남는다.

export const MAX_QUERY_LENGTH = 100;
export const PAGE_SIZE = 20;
// products 10,000건 / 20건 = 500페이지. 그보다 큰 값은 마지막 페이지로 맞춘다
export const MAX_PAGE = 500;

export type FeatureResult = {
  sql: string;
  params: (string | number | null)[];
  columns: string[];
  rows: Record<string, unknown>[];
  elapsedMs: number;
  // EXPLAIN (ANALYZE, BUFFERS) 결과 (요청한 쿼리만)
  plan?: string;
};

type Param = string | number | null;

// 읽기 전용 트랜잭션 안에서 실행하고 끝나면 ROLLBACK 한다 (runSearch 와 같은 방식)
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

async function run(client: PoolClient, sql: string, params: Param[], explain = false): Promise<FeatureResult> {
  const start = performance.now();
  const result = await client.query(sql, params);
  const elapsedMs = performance.now() - start;

  let plan: string | undefined;
  if (explain) {
    const rows = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS) ${sql}`, params);
    plan = rows.rows.map((row) => row["QUERY PLAN"]).join("\n");
  }

  return {
    sql,
    params,
    columns: result.fields.map((field) => field.name),
    rows: result.rows,
    elapsedMs,
    plan,
  };
}

// URL 파라미터의 정수 검증: 0 이상 정수 문자열만 받고 그 외(소수·음수·문자·너무 큰 값)는 null (= 값 없음)
export function parseInteger(value: string): number | null {
  return /^[0-9]{1,9}$/.test(value) ? Number(value) : null;
}

// 페이지 번호: 1 이상 정수만, MAX_PAGE 를 넘으면 MAX_PAGE. 그 외는 1페이지
export function parsePage(value: string): number {
  const n = parseInteger(value);
  if (n === null || n < 1) return 1;
  return Math.min(n, MAX_PAGE);
}

// ---------------------------------------------------------------------
// 07장 객체 확인 — 없으면 화면에 "07장 SQL 을 먼저 실행하세요" 를 보여 준다
// ---------------------------------------------------------------------

export type FeaturesStatus = {
  productTerms: boolean;
  searchVectorSyn: boolean;
  koSearch: boolean;
  ready: boolean;
};

const STATUS_SQL = `SELECT to_regclass('public.product_terms') IS NOT NULL AS product_terms,
       EXISTS (SELECT 1 FROM pg_attribute
               WHERE attrelid = 'public.products'::regclass
                 AND attname = 'search_vector_syn' AND NOT attisdropped) AS search_vector_syn,
       EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'ko_search') AS ko_search`;

export async function getFeaturesStatus(): Promise<FeaturesStatus> {
  return readOnly(async (client) => {
    const result = await client.query<{ product_terms: boolean; search_vector_syn: boolean; ko_search: boolean }>(
      STATUS_SQL,
    );
    const row = result.rows[0];
    return {
      productTerms: row.product_terms,
      searchVectorSyn: row.search_vector_syn,
      koSearch: row.ko_search,
      ready: row.product_terms && row.search_vector_syn && row.ko_search,
    };
  });
}

// ---------------------------------------------------------------------
// 자동완성 (7-1)
// ---------------------------------------------------------------------

// 입력값을 LIKE 패턴 '입력%' 로 바꿔 넘긴다. 입력에 든 %·_·\ 는 와일드카드가 아니라 글자로 찾도록 \ 를 붙인다.
// left(word, length($1)) = $1 도 같은 결과를 내지만 함수식이라 word text_pattern_ops 인덱스를 쓸 수 없다.
// LIKE '상수 앞부분%' 은 플래너가 word ~>=~ '무' AND word ~<~ '묵' 같은 인덱스 범위 조건으로 바꿔 준다
export function likePrefix(prefix: string): string {
  return prefix.replace(/[\\%_]/g, "\\$&") + "%";
}

const SUGGEST_SQL = `SELECT word, ndoc
FROM product_terms
WHERE word LIKE $1
ORDER BY ndoc DESC, word
LIMIT 10`;

export async function suggest(prefix: string): Promise<FeatureResult> {
  return readOnly((client) => run(client, SUGGEST_SQL, [likePrefix(prefix)]));
}

// ---------------------------------------------------------------------
// 오타 교정 (7-2) + 동의어 비교 (7-3)
// ---------------------------------------------------------------------

const TYPO_SEARCH_SQL = `SELECT id, name, brand, price, count(*) OVER () AS total
FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
ORDER BY id
LIMIT 20`;

// % (trgm 유사도 0.3 이상)로 인덱스에서 후보를 거르고, 편집 거리 2 이하만 남긴다
const TYPO_CANDIDATES_SQL = `SELECT word, ndoc,
       levenshtein(word, $1) AS distance,
       round(similarity(word, $1)::numeric, 2) AS sim
FROM product_terms
WHERE word % $1
  AND levenshtein(word, $1) <= 2
ORDER BY distance, sim DESC, ndoc DESC
LIMIT 5`;

export type TypoResult = { search: FeatureResult; candidates: FeatureResult | null };

// 검색 결과가 0건일 때만 "혹시 ○○?" 후보를 찾는다
export async function searchWithTypo(q: string): Promise<TypoResult> {
  return readOnly(async (client) => {
    const search = await run(client, TYPO_SEARCH_SQL, [q]);
    const candidates = search.rows.length === 0 ? await run(client, TYPO_CANDIDATES_SQL, [q]) : null;
    return { search, candidates };
  });
}

const SYNONYM_SQL = {
  simple: `SELECT id, name, brand, price, count(*) OVER () AS total
FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
ORDER BY id
LIMIT 20`,
  ko_search: `SELECT id, name, brand, price, count(*) OVER () AS total
FROM products
WHERE search_vector_syn @@ websearch_to_tsquery('ko_search', $1)
ORDER BY id
LIMIT 20`,
};

export type SynonymRun = { result: FeatureResult; total: number };
export type SynonymResult = { simple: SynonymRun; ko_search: SynonymRun };

// 같은 검색어를 simple(search_vector) 과 ko_search(search_vector_syn) 로 실행해 건수를 비교한다
export async function compareSynonyms(q: string): Promise<SynonymResult> {
  return readOnly(async (client) => {
    const simple = await run(client, SYNONYM_SQL.simple, [q]);
    const koSearch = await run(client, SYNONYM_SQL.ko_search, [q]);
    // total 은 count(*) OVER () — 0건이면 행이 없으므로 0
    const total = (r: FeatureResult) => (r.rows.length > 0 ? Number(r.rows[0].total) : 0);
    return {
      simple: { result: simple, total: total(simple) },
      ko_search: { result: koSearch, total: total(koSearch) },
    };
  });
}

// ---------------------------------------------------------------------
// 패싯 (7-4)
// ---------------------------------------------------------------------

// $2 = category, $3 = brand (고르지 않았으면 null)
const FACET_RESULTS_SQL = `SELECT id, name, category, brand, price, count(*) OVER () AS total
FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
  AND ($2::text IS NULL OR category = $2)
  AND ($3::text IS NULL OR brand = $3)
ORDER BY id
LIMIT 20`;

// 패싯 건수는 자기 자신의 필터는 빼고 센다 — 전자기기를 골라도 다른 카테고리 건수가 그대로 보여 바꿔 고를 수 있다.
// 카테고리 건수: 브랜드 필터($2)만 적용
const FACET_CATEGORY_SQL = `SELECT category, count(*) AS count
FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
  AND ($2::text IS NULL OR brand = $2)
GROUP BY category
ORDER BY count DESC, category`;

// 브랜드 건수: 카테고리 필터($2)만 적용
const FACET_BRAND_SQL = `SELECT brand, count(*) AS count
FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
  AND ($2::text IS NULL OR category = $2)
GROUP BY brand
ORDER BY count DESC, brand`;

export type FacetResult = { results: FeatureResult; categories: FeatureResult; brands: FeatureResult };

// category·brand 는 화이트리스트 없이 $n 으로 바인딩한다 (없는 값이면 0건)
export async function searchWithFacets(q: string, category: string | null, brand: string | null): Promise<FacetResult> {
  return readOnly(async (client) => {
    const results = await run(client, FACET_RESULTS_SQL, [q, category, brand], true);
    const categories = await run(client, FACET_CATEGORY_SQL, [q, brand]);
    const brands = await run(client, FACET_BRAND_SQL, [q, category]);
    return { results, categories, brands };
  });
}

// ---------------------------------------------------------------------
// 페이지네이션 (7-5) — 같은 검색·정렬(price, id)을 OFFSET 과 keyset 으로
// ---------------------------------------------------------------------

// 검색어가 빈 문자열이면 전체 상품을 대상으로 한다 ($1 = '' 조건이 계획 단계에서 참으로 정리된다)
const OFFSET_SQL = `SELECT id, name, price
FROM products
WHERE ($1 = '' OR search_vector @@ websearch_to_tsquery('simple', $1))
ORDER BY price, id
LIMIT 20 OFFSET $2`;

// $2, $3 = 앞 페이지 마지막 행의 (price, id). 첫 페이지는 null
const KEYSET_SQL = `SELECT id, name, price
FROM products
WHERE ($1 = '' OR search_vector @@ websearch_to_tsquery('simple', $1))
  AND ($2::int IS NULL OR (price, id) > ($2, $3))
ORDER BY price, id
LIMIT 20`;

export type Cursor = { afterPrice: number; afterId: number };
export type OffsetPage = { result: FeatureResult; page: number; nextPage: number | null };
export type KeysetPage = { result: FeatureResult; next: Cursor | null };

export async function pageByOffset(q: string, page: number): Promise<OffsetPage> {
  return readOnly(async (client) => {
    const result = await run(client, OFFSET_SQL, [q, (page - 1) * PAGE_SIZE], true);
    const nextPage = result.rows.length === PAGE_SIZE && page < MAX_PAGE ? page + 1 : null;
    return { result, page, nextPage };
  });
}

// 커서는 price·id 가 모두 있을 때만 쓴다 (하나라도 없으면 첫 페이지)
export async function pageByKeyset(q: string, after: Cursor | null): Promise<KeysetPage> {
  return readOnly(async (client) => {
    const result = await run(client, KEYSET_SQL, [q, after?.afterPrice ?? null, after?.afterId ?? null], true);
    const last = result.rows.at(-1);
    const next =
      result.rows.length === PAGE_SIZE && last ? { afterPrice: Number(last.price), afterId: Number(last.id) } : null;
    return { result, next };
  });
}
