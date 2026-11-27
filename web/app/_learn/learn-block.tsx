import type { ReactNode } from "react";

// 긴 설명을 접어 두는 칸. 처음에는 접혀 있다
export function LearnMore({ children }: { children: ReactNode }) {
  return (
    <details className="rounded border border-amber-300 bg-amber-50 p-3 text-sm dark:border-sky-800 dark:bg-slate-800">
      <summary className="cursor-pointer font-medium">더 알아보기</summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}

// 번호·제목 바로 아래에 1~2줄 해설을 두는 학습 블록. compact(자유 검색)에서는 해설 첫 줄만 보인다
export function LearnBlock({
  number,
  title,
  summary,
  detail,
  more,
  compact = false,
  children,
}: {
  number: number;
  title: ReactNode;
  summary: ReactNode;
  detail?: ReactNode;
  more?: ReactNode;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 space-y-3" data-block={number}>
      <h2 className="flex items-baseline gap-2 text-lg font-semibold">
        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center self-center rounded-full bg-blue-600 text-sm text-white">
          {number}
        </span>
        <span>{title}</span>
      </h2>
      <div className="space-y-1 text-sm text-zinc-700 dark:text-zinc-300">
        <p>{summary}</p>
        {!compact && detail && <p>{detail}</p>}
      </div>
      {children}
      {more && <LearnMore>{more}</LearnMore>}
    </section>
  );
}
