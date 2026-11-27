import Link, { type LinkProps } from "next/link";
import type { ReactNode } from "react";

// 미션 하나 = 할 일 · 실행 파라미터 · 볼 것 · 왜 (+ 다른 방식과 비교)
export type Mission = {
  task: string;
  params: Record<string, string>;
  look: string;
  why: string;
  // 같은 검색을 다른 방식으로 했을 때와 비교한 정리 (실행 후에만 보인다)
  contrast?: string;
};

type Query = Record<string, string>;

// 1 ~ count 범위의 정수가 아니면 1 (첫 미션)
export function parseMission(value: string, count: number): number {
  const n = /^[1-9][0-9]*$/.test(value) ? Number(value) : 0;
  return n >= 1 && n <= count ? n : 1;
}

export function sameParams(a: Query, b: Query): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

const navLink = "text-blue-600 underline dark:text-blue-400";

// 미션 카드. 상태는 URL 의 m 에만 두고, 현재 파라미터가 미션 파라미터와 같으면 실행한 것으로 본다
export function MissionCard({
  missions,
  current,
  params,
  href,
  doneExtra,
}: {
  missions: Mission[];
  current: number;
  params: Query;
  href: (query: Query) => LinkProps["href"];
  // 실행한 뒤 카드 안에 함께 보여 줄 내용 (예: 방식별 결과 표)
  doneExtra?: ReactNode;
}) {
  const mission = missions[current - 1];
  const done = sameParams(mission.params, params);
  const nav = (n: number) => href({ m: String(n) });
  return (
    <section
      aria-labelledby="mission-title"
      data-testid="mission-card"
      className="space-y-3 rounded-lg border border-blue-300 bg-blue-50 p-4 text-sm dark:border-blue-800 dark:bg-blue-950"
    >
      <h2 id="mission-title" className="text-base font-semibold">
        미션 {current}/{missions.length}
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <p>
          <strong>할 일:</strong> {mission.task}
        </p>
        <Link
          href={href({ ...mission.params, m: String(current) })}
          className="rounded bg-blue-600 px-3 py-1 text-white hover:bg-blue-700"
        >
          실행하기
        </Link>
      </div>
      <p>
        <strong>볼 것:</strong> {mission.look}
      </p>
      {done && (
        <div className="space-y-3 rounded border border-green-600 bg-background p-3" data-testid="mission-done">
          <p>
            <strong>✅ 실행했다</strong> — 왜: {mission.why}
          </p>
          {mission.contrast && (
            <p data-testid="mission-contrast">
              <strong>다른 방식과 비교:</strong> {mission.contrast}
            </p>
          )}
          {doneExtra}
        </div>
      )}
      <nav aria-label="미션 이동" className="flex items-center gap-3">
        {current > 1 ? (
          <Link href={nav(current - 1)} className={navLink}>
            이전
          </Link>
        ) : (
          <span className="text-zinc-400">이전</span>
        )}
        <span aria-hidden="true" className="tracking-widest">
          {missions.map((_, i) => (i < current ? "●" : "○")).join(" ")}
        </span>
        {current < missions.length ? (
          <Link href={nav(current + 1)} className={navLink}>
            다음
          </Link>
        ) : (
          <span className="text-zinc-400">다음</span>
        )}
      </nav>
    </section>
  );
}
