import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { pool } from "@/lib/db";
import { listGuides } from "@/lib/guide";

type DbInfo =
  | { ok: true; version: string; extensions: { extname: string; extversion: string }[] }
  | { ok: false; error: string };

async function getDbInfo(): Promise<DbInfo> {
  try {
    const version = await pool.query<{ version: string }>("SELECT version()");
    const extensions = await pool.query<{ extname: string; extversion: string }>(
      "SELECT extname, extversion FROM pg_extension ORDER BY extname",
    );
    return { ok: true, version: version.rows[0].version, extensions: extensions.rows };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

async function DbStatus() {
  // 빌드 시점이 아니라 요청 시점에 DB 를 조회한다
  await connection();
  const info = await getDbInfo();

  if (!info.ok) {
    return (
      <div className="rounded border border-red-300 bg-red-50 p-4 text-red-800">
        <p className="font-medium">DB 에 연결할 수 없습니다.</p>
        <p className="mt-2 text-sm">
          저장소 루트에서 <code className="font-mono">docker compose up -d db</code> 로 Postgres 를
          실행한 뒤 새로고침하세요. <code className="font-mono">web/.env.local</code> 의{" "}
          <code className="font-mono">DATABASE_URL</code> 도 확인하세요.
        </p>
        <p className="mt-2 font-mono text-xs">{info.error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="font-mono text-sm">{info.version}</p>
      <p className="font-medium">설치된 확장</p>
      <ul className="list-disc pl-6 font-mono text-sm">
        {info.extensions.map((ext) => (
          <li key={ext.extname}>
            {ext.extname} {ext.extversion}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Home() {
  const guides = listGuides();
  return (
    <main className="mx-auto w-full max-w-3xl space-y-8 px-6 py-12">
      <h1 className="text-3xl font-semibold">PostgreSQL 검색 기능 학습 가이드</h1>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">DB 연결 상태</h2>
        <Suspense fallback={<p>DB 상태 확인 중...</p>}>
          <DbStatus />
        </Suspense>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">가이드</h2>
        <ul className="list-disc pl-6">
          {guides.map((slug) => (
            <li key={slug}>
              <Link href={`/guide/${slug}`} className="text-blue-600 underline">
                {slug}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
