import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import {
  getQuery,
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  MODE_LABELS,
  MODES,
  runSearch,
  TARGET_LABELS,
  TARGETS,
  type Mode,
  type QueryDef,
  type SearchResult,
  type Target,
} from "@/lib/queries";

const MAX_QUERY_LENGTH = 100;

type SearchParams = Awaited<PageProps<"/playground">["searchParams"]>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// 허용 목록에 없는 값은 기본값으로 대체한다
function parseMode(value: string): Mode {
  return (MODES as readonly string[]).includes(value) ? (value as Mode) : "ilike";
}

function parseTarget(value: string): Target {
  return (TARGETS as readonly string[]).includes(value) ? (value as Target) : "articles";
}

function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded border border-red-300 bg-red-50 p-4 text-red-800">
      <p className="font-medium">쿼리를 실행할 수 없습니다.</p>
      <p className="mt-2 text-sm">
        DB 연결 문제라면 저장소 루트에서 <code className="font-mono">docker compose up -d db</code> 로
        Postgres 를 실행한 뒤 새로고침하세요. <code className="font-mono">web/.env.local</code> 의{" "}
        <code className="font-mono">DATABASE_URL</code> 도 확인하세요.
      </p>
      <p className="mt-2 font-mono text-xs">{message}</p>
    </div>
  );
}

// ts_headline 이 제어 문자로 감싼 부분만 <mark> 로 그린다 (HTML 을 해석하지 않으므로 원문에 태그가 있어도 안전)
function Highlight({ text }: { text: string }) {
  return text.split(HIGHLIGHT_START).map((chunk, i) => {
    if (i === 0) return <span key={i}>{chunk}</span>;
    const [hit, ...rest] = chunk.split(HIGHLIGHT_STOP);
    return (
      <span key={i}>
        <mark className="rounded bg-yellow-200 px-0.5 text-black">{hit}</mark>
        {rest.join(HIGHLIGHT_STOP)}
      </span>
    );
  });
}

function formatCell(column: string, value: unknown) {
  if (value === null || value === undefined) return "";
  if (column === "headline") return <Highlight text={String(value)} />;
  if (column === "score" && typeof value === "number") return value.toFixed(4);
  return String(value);
}

function SearchForm({ q, mode, target }: { q: string; mode: Mode; target: Target }) {
  const field = "rounded border border-zinc-400 bg-white px-2 py-1 text-black dark:bg-zinc-900 dark:text-zinc-100";
  return (
    <form action="/playground" method="get" className="flex flex-wrap items-end gap-3">
      <label className="flex flex-col gap-1 text-sm">
        검색어
        <input name="q" defaultValue={q} maxLength={MAX_QUERY_LENGTH} className={`${field} w-64`} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        방식
        <select name="mode" defaultValue={mode} className={field}>
          {MODES.map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        대상
        <select name="target" defaultValue={target} className={field}>
          {TARGETS.map((t) => (
            <option key={t} value={t}>
              {TARGET_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="rounded bg-blue-600 px-4 py-1.5 text-white hover:bg-blue-700">
        검색
      </button>
    </form>
  );
}

function ResultView({ def, q, result }: { def: QueryDef; q: string; result: SearchResult }) {
  const sqlText = def.setup ? `${def.setup};\n\n${def.sql}` : def.sql;
  return (
    <div className="space-y-6">
      <p className="text-sm">
        결과 <strong>{result.rows.length}</strong>건 (최대 20건) · 실행 시간{" "}
        <strong>{result.elapsedMs.toFixed(1)} ms</strong>
      </p>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              {result.columns.map((column) => (
                <th key={column} className="border border-zinc-400 px-2 py-1 text-left font-mono">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {result.rows.map((row, i) => (
              <tr key={i}>
                {result.columns.map((column) => (
                  <td key={column} className="border border-zinc-400 px-2 py-1 align-top">
                    {formatCell(column, row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {result.rows.length === 0 && <p className="mt-2 text-sm">검색 결과가 없습니다.</p>}
      </div>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">실행한 SQL</h2>
        <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
          {sqlText}
        </pre>
        <p className="font-mono text-xs">$1 = {JSON.stringify(q)}</p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">EXPLAIN (ANALYZE, BUFFERS)</h2>
        <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
          {result.plan}
        </pre>
      </section>
    </div>
  );
}

async function Playground({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const mode = parseMode(first(params.mode));
  const target = parseTarget(first(params.target));
  const q = first(params.q).trim();
  const def = getQuery(mode, target);

  let content;
  if (q.length === 0) {
    content = <p className="text-sm">검색어를 입력하세요.</p>;
  } else if (q.length > MAX_QUERY_LENGTH) {
    content = <p className="text-sm">검색어는 {MAX_QUERY_LENGTH}자 이하로 입력하세요.</p>;
  } else {
    let result: SearchResult | null = null;
    let error = "";
    try {
      result = await runSearch(def, q);
    } catch (e) {
      error = String(e);
    }
    content = result ? <ResultView def={def} q={q} result={result} /> : <ErrorBox message={error} />;
  }

  return (
    <div className="space-y-6">
      <SearchForm q={q} mode={mode} target={target} />
      <p className="text-sm">
        <strong>{MODE_LABELS[mode]}</strong> — {def.description}
      </p>
      {content}
    </div>
  );
}

export default function PlaygroundPage({ searchParams }: PageProps<"/playground">) {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-6 py-12">
      <Link href="/" className="text-sm text-blue-600 underline dark:text-blue-400">
        ← 홈으로
      </Link>
      <h1 className="text-3xl font-semibold">검색 방식 비교 (playground)</h1>
      <Suspense fallback={<p>불러오는 중...</p>}>
        <Playground searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
