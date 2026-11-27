import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import type { FeaturesStatus } from "@/lib/features";

// /features/* 네 화면이 함께 쓰는 조각 (라우트가 아니다)

export const cell = "border border-zinc-400 px-2 py-1 text-left align-top";
export const link = "text-blue-600 underline dark:text-blue-400";
export const field =
  "rounded border border-zinc-400 bg-white px-2 py-1 text-black dark:bg-zinc-900 dark:text-zinc-100";
export const button = "mt-6 rounded bg-blue-600 px-4 py-1.5 text-white hover:bg-blue-700";
export const note =
  "rounded border border-amber-500 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100";

export function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// 화면 틀: 홈 링크 · 제목 · 본문(요청 시점 렌더링) · 07장 가이드 링크
export function FeaturePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-12">
      <Link href="/" className={`${link} text-sm`}>
        ← 홈으로
      </Link>
      <h1 className="text-3xl font-semibold">{title}</h1>
      <Suspense fallback={<p>불러오는 중...</p>}>{children}</Suspense>
      <p className="text-sm">
        개념과 SQL 전체는{" "}
        <a href="/guide/07-features.html" className={link}>
          07장 실무 기능 가이드
        </a>{" "}
        에서 본다.
      </p>
    </main>
  );
}

export function ErrorBox({ message }: { message: string }) {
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

// 07장 객체가 없을 때 화면 맨 위에 보여 주는 안내
export function SetupNotice({ status }: { status: FeaturesStatus }) {
  const missing = [
    !status.productTerms && "product_terms",
    !status.searchVectorSyn && "products.search_vector_syn",
    !status.koSearch && "ko_search",
  ].filter(Boolean);
  return (
    <div className="space-y-2 rounded border border-amber-500 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <p className="font-medium">07장 SQL 을 먼저 실행하세요.</p>
      <p>없는 객체: {missing.join(", ")}. 저장소 루트에서 아래 명령을 실행한 뒤 새로고침한다.</p>
      <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
        docker compose exec db psql -U search -d search_guide -f /chapters/07_features.sql
      </pre>
      <p>
        이 명령이 동의어 사전 파일(ko_synonym.syn)을 찾지 못해 실패하면, 사전 파일이 이미지에 아직 없는 것이다. 먼저{" "}
        <code className="font-mono">docker compose up -d --build db</code> 로 이미지를 다시 빌드한 뒤(데이터 볼륨은
        유지된다) 위 명령을 다시 실행한다.
      </p>
    </div>
  );
}

export function Code({ children }: { children: ReactNode }) {
  return (
    <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
      {children}
    </pre>
  );
}

// 바인딩 값 표시: $1 = "무선", $2 = null ...
export function Params({ params }: { params: (string | number | null)[] }) {
  return (
    <p className="font-mono text-xs [overflow-wrap:anywhere]">
      {params.map((value, i) => `$${i + 1} = ${JSON.stringify(value)}`).join(", ")}
    </p>
  );
}

export function ResultTable({
  columns,
  rows,
  testId,
}: {
  columns: string[];
  rows: Record<string, unknown>[];
  testId?: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" data-testid={testId}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} className={`${cell} font-mono`}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((column) => (
                <td key={column} className={cell}>
                  {row[column] === null || row[column] === undefined ? "" : String(row[column])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Hidden({ keep }: { keep: Record<string, string> }) {
  // 미션 화면이면 m, 자유 검색이면 view=free 를 함께 보내 검색 후에도 화면이 유지된다
  return Object.entries(keep).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />);
}
