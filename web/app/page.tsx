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
          {guides.map((guide) => (
            <li key={guide.file}>
              {/* Route Handler 가 HTML 원본을 응답하므로 클라이언트 이동(Link) 대신 일반 링크를 쓴다 */}
              <a
                href={`/guide/${guide.file}`}
                className="text-blue-600 underline dark:text-blue-400"
              >
                {guide.title}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">실습</h2>
        <p>
          <Link href="/playground" className="text-blue-600 underline dark:text-blue-400">
            playground
          </Link>{" "}
          — ILIKE / pg_trgm / FTS / FTS+순위 / pg_bigm / PGroonga 6가지 검색 방식을 같은 검색어로 비교한다.
        </p>
        <ul className="list-disc pl-6 text-sm">
          <li>추천 검색어를 누르거나 직접 입력하면 선택한 방식의 결과·SQL·EXPLAIN 을 보여 주고, ‘전체 방식 비교’ 버튼으로 6방식의 건수·실행 시간·scan 방식을 한 표로 비교한다.</li>
          <li>고른 방식은 결과 표, 실행한 SQL, EXPLAIN 실행 계획까지 보여 준다. 화면 위의 사용법을 따라 하면 된다.</li>
          <li>
            위 DB 연결 상태가 정상이어야 한다. 실행 계획은 인덱스에 따라 달라지므로, 각 장의 SQL 을 실행한 뒤 다시 확인해
            보자.
          </li>
        </ul>
        <p>실무 기능 (07장) — 화면마다 미션을 따라 하며 배운다. 07장 SQL 을 먼저 실행해야 한다.</p>
        <ul className="list-disc pl-6 text-sm">
          <li>
            <Link href="/features/autocomplete" className="text-blue-600 underline dark:text-blue-400">
              자동완성
            </Link>{" "}
            — 글자를 칠 때마다 앞부분이 같은 단어 후보 10개를 많이 쓰인 순서로 보여 준다.
          </li>
          <li>
            <Link href="/features/typo" className="text-blue-600 underline dark:text-blue-400">
              오타 교정 · 동의어
            </Link>{" "}
            — 0건이면 ‘혹시 ○○?’ 를 제안하고, ‘랩탑’ 을 simple / ko_search(동의어 사전)로 나란히 검색한다.
          </li>
          <li>
            <Link href="/features/facets" className="text-blue-600 underline dark:text-blue-400">
              패싯
            </Link>{" "}
            — 검색 결과의 카테고리·브랜드별 건수를 보여 주고, 눌러서 필터를 건다.
          </li>
          <li>
            <Link href="/features/pagination" className="text-blue-600 underline dark:text-blue-400">
              페이지네이션
            </Link>{" "}
            — 같은 페이지를 OFFSET 과 keyset 으로 열어 읽은 행 수·시간·EXPLAIN 을 비교한다.
          </li>
        </ul>
        <p>
          <Link href="/bench" className="text-blue-600 underline dark:text-blue-400">
            성능 비교 (08장)
          </Link>{" "}
          — 100만 건(products_big)에서 방식별로 ‘인덱스 사용 / 인덱스 끔’ 시간을 잰다. 08장 SQL 을 먼저 실행해야 한다.
        </p>
      </section>
    </main>
  );
}
