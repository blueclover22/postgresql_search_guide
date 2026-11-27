"use client";

import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";

// 현재 테마는 <html data-theme> 가 기준이다 (layout 의 인라인 스크립트가 첫 렌더 전에 지정)
function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function getTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
}

export function ThemeToggle() {
  // 서버 렌더 시에는 기본값(라이트) 기준 문구를 그리고, 하이드레이션 후 실제 테마로 맞춘다
  const theme = useSyncExternalStore<Theme>(subscribe, getTheme, () => "light");
  const next: Theme = theme === "dark" ? "light" : "dark";

  function toggle() {
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("theme", next);
    } catch {}
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={next === "dark" ? "다크 모드로 전환" : "라이트 모드로 전환"}
      className="fixed top-3 right-3 z-10 rounded border border-zinc-400 bg-white px-3 py-1 text-sm text-zinc-900 shadow-sm hover:border-blue-600 dark:border-zinc-500 dark:bg-zinc-800 dark:text-zinc-100"
    >
      {next === "dark" ? "다크 모드" : "라이트 모드"}
    </button>
  );
}
