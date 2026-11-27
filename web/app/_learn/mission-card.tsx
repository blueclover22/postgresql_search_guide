import Link, { type LinkProps } from "next/link";

// 미션 하나 = 할 일 · 실행 파라미터 · 볼 것 · 왜
export type Mission = {
  task: string;
  params: Record<string, string>;
  look: string;
  why: string;
};

type Query = Record<string, string>;

// 1 ~ count 범위의 정수가 아니면 1 (첫 미션)
export function parseMission(value: string, count: number): number {
  const n = /^[1-9][0-9]*$/.test(value) ? Number(value) : 0;
  return n >= 1 && n <= count ? n : 1;
}

function sameParams(a: Query, b: Query): boolean {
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
}: {
  missions: Mission[];
  current: number;
  params: Query;
  href: (query: Query) => LinkProps["href"];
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
        <p className="rounded border border-green-600 bg-background p-2" data-testid="mission-done">
          <strong>✅ 실행했다</strong> — 왜: {mission.why}
        </p>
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
