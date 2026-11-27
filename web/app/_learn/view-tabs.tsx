import Link from "next/link";

export type View = "missions" | "free";

// 허용 목록: "free" 일 때만 자유 검색, 그 외(없음 포함)는 미션
export function parseView(value: string): View {
  return value === "free" ? "free" : "missions";
}

// 미션 / 자유 검색 전환 탭. 탭은 링크이고 자유 검색은 view=free 다
export function ViewTabs({ pathname, view }: { pathname: string; view: View }) {
  const tabs: { view: View; label: string; href: { pathname: string; query?: Record<string, string> } }[] = [
    { view: "missions", label: "미션으로 배우기", href: { pathname } },
    { view: "free", label: "자유 검색", href: { pathname, query: { view: "free" } } },
  ];
  return (
    <nav aria-label="화면 전환" className="flex gap-1 border-b border-zinc-300 dark:border-zinc-600">
      {tabs.map((tab) => {
        const active = tab.view === view;
        return (
          <Link
            key={tab.view}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={`-mb-px rounded-t border px-4 py-2 text-sm ${
              active
                ? "border-zinc-300 border-b-background bg-background font-semibold dark:border-zinc-600 dark:border-b-background"
                : "border-transparent text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
