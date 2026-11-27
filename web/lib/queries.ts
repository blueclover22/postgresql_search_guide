import { pool } from "@/lib/db";

// playground 에서 실행할 수 있는 사전 정의 쿼리.
// 테이블·컬럼명은 아래 상수로만 정하고, 사용자 입력은 항상 $1 파라미터로만 전달한다.

export const MODES = ["ilike", "trgm", "fts", "fts_rank", "bigm", "pgroonga"] as const;
export const TARGETS = ["articles", "products"] as const;
export type Mode = (typeof MODES)[number];
export type Target = (typeof TARGETS)[number];

export const MODE_LABELS: Record<Mode, string> = {
  ilike: "ILIKE 부분 일치",
  trgm: "pg_trgm 유사도",
  fts: "전문 검색 (FTS)",
  fts_rank: "FTS + 순위·하이라이트",
  bigm: "pg_bigm 2글자 조각",
  pgroonga: "PGroonga",
};

export const TARGET_LABELS: Record<Target, string> = {
  articles: "글 (articles, 120건)",
  products: "상품 (products, 10,000건)",
};

// ts_headline 강조 구분자. HTML 태그 대신 제어 문자를 받아 화면에서 <mark> 로 바꾼다.
export const HIGHLIGHT_START = "\u0001";
export const HIGHLIGHT_STOP = "\u0002";

const TABLES: Record<Target, { table: string; title: string; body: string; columns: string }> = {
  articles: { table: "articles", title: "title", body: "body", columns: "id, title, category" },
  products: { table: "products", title: "name", body: "description", columns: "id, name, brand, price" },
};

export type QueryDef = {
  description: string;
  // 본 쿼리 전에 같은 트랜잭션에서 실행하는 설정 (없으면 생략)
  setup?: string;
  sql: string;
};

export function getQuery(mode: Mode, target: Target): QueryDef {
  const { table, title, body, columns } = TABLES[target];

  switch (mode) {
    case "ilike":
      return {
        description:
          "제목·본문 어디든 검색어가 들어 있으면 찾는다. 대소문자는 무시한다. 앞뒤가 % 라서 B-tree 인덱스를 쓸 수 없다.",
        sql: `SELECT ${columns}, ${body}
FROM ${table}
WHERE ${title} ILIKE '%' || $1 || '%'
   OR ${body} ILIKE '%' || $1 || '%'
ORDER BY id
LIMIT 20`,
      };
    case "trgm":
      return {
        description:
          "trigram 겹침으로 비슷한 단어를 찾는다 (오타 허용). word_similarity 는 본문 안에서 가장 닮은 구간과 비교하며, 문턱값을 0.5 로 낮춰 한 글자 오타도 찾게 했다.",
        setup: "SET LOCAL pg_trgm.word_similarity_threshold = 0.5",
        sql: `SELECT ${columns}, ${body},
       greatest(word_similarity($1, ${title}), word_similarity($1, ${body})) AS score
FROM ${table}
WHERE $1 <% ${title}
   OR $1 <% ${body}
ORDER BY score DESC, id
LIMIT 20`,
      };
    case "fts":
      return {
        description:
          "search_vector(tsvector) 와 검색어(tsquery) 를 @@ 로 비교한다. simple 설정이라 조사가 붙은 형태(검색은)는 다른 단어로 본다.",
        sql: `SELECT ${columns}, ${body}
FROM ${table}
WHERE search_vector @@ websearch_to_tsquery('simple', $1)
ORDER BY id
LIMIT 20`,
      };
    case "fts_rank":
      return {
        description:
          "FTS 결과를 ts_rank 점수(제목 A > 본문 B 가중치) 순으로 정렬하고, ts_headline 으로 찾은 단어를 강조한다.",
        sql: `SELECT ${columns},
       ts_headline('simple', ${body}, q,
                   'StartSel=' || chr(1) || ', StopSel=' || chr(2)) AS headline,
       ts_rank(search_vector, q) AS score
FROM ${table}, websearch_to_tsquery('simple', $1) AS q
WHERE search_vector @@ q
ORDER BY score DESC, id
LIMIT 20`,
      };
    case "bigm":
      return {
        description:
          "pg_bigm 은 문자열을 2글자 조각(bigram)으로 색인해 평범한 LIKE '%검색어%' 를 GIN 인덱스로 처리한다. 2글자 한국어 단어도 조각이 생겨 후보를 거를 수 있다. score 는 검색어와 제목의 bigm_similarity.",
        sql: `SELECT ${columns}, ${body},
       bigm_similarity($1, ${title}) AS score
FROM ${table}
WHERE ${title} LIKE '%' || $1 || '%'
   OR ${body} LIKE '%' || $1 || '%'
ORDER BY score DESC, id
LIMIT 20`,
      };
    case "pgroonga":
      return {
        description:
          "PGroonga 는 Groonga 전문 검색 엔진의 인덱스를 PostgreSQL 에서 쓰게 해 준다. &@~ 는 검색어를 쿼리 문법(\"구절\", OR, -제외)으로 해석해 제목·본문 배열을 한 번에 찾는다. score 는 pgroonga_score.",
        sql: `SELECT ${columns}, ${body},
       pgroonga_score(tableoid, ctid) AS score
FROM ${table}
WHERE ARRAY[${title}, ${body}] &@~ $1
ORDER BY score DESC, id
LIMIT 20`,
      };
  }
}

export type SearchResult = {
  columns: string[];
  rows: Record<string, unknown>[];
  elapsedMs: number;
  plan: string;
};

export async function runSearch(def: QueryDef, q: string): Promise<SearchResult> {
  const client = await pool.connect();
  try {
    // 읽기 전용 트랜잭션: SET LOCAL 이 이 요청에만 적용되고, 끝나면 ROLLBACK 으로 정리된다
    await client.query("BEGIN READ ONLY");
    if (def.setup) await client.query(def.setup);

    const start = performance.now();
    const result = await client.query(def.sql, [q]);
    const elapsedMs = performance.now() - start;

    const explain = await client.query<{ "QUERY PLAN": string }>(
      `EXPLAIN (ANALYZE, BUFFERS) ${def.sql}`,
      [q],
    );

    return {
      columns: result.fields.map((field) => field.name),
      rows: result.rows,
      elapsedMs,
      plan: explain.rows.map((row) => row["QUERY PLAN"]).join("\n"),
    };
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}

export type ModeRun = { mode: Mode; def: QueryDef; result: SearchResult | null; error: string };

// 같은 검색어·대상으로 모든 방식을 실행한다. 실행 시간을 서로 비교할 수 있도록 순서대로 실행한다.
export async function runAllModes(target: Target, q: string): Promise<ModeRun[]> {
  const runs: ModeRun[] = [];
  for (const mode of MODES) {
    const def = getQuery(mode, target);
    try {
      runs.push({ mode, def, result: await runSearch(def, q), error: "" });
    } catch (e) {
      runs.push({ mode, def, result: null, error: String(e) });
    }
  }
  return runs;
}

export type TableInfo = { count: number; indexes: { name: string; def: string }[] };

// 대상 소개표용: 테이블별 실제 건수와 현재 인덱스 (고정 SQL, 사용자 입력 없음)
export async function getTableInfo(): Promise<Record<Target, TableInfo>> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN READ ONLY");
    const counts = await client.query<Record<Target, string>>(
      "SELECT (SELECT count(*) FROM articles) AS articles, (SELECT count(*) FROM products) AS products",
    );
    const indexes = await client.query<{ tablename: Target; indexname: string; indexdef: string }>(
      `SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public' AND tablename IN ('articles', 'products')
ORDER BY indexname`,
    );
    const info = {} as Record<Target, TableInfo>;
    for (const target of TARGETS) {
      info[target] = {
        count: Number(counts.rows[0][target]),
        indexes: indexes.rows
          .filter((row) => row.tablename === target)
          .map((row) => ({ name: row.indexname, def: row.indexdef })),
      };
    }
    return info;
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}
