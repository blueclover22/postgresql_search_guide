"use client";

import { useEffect, useState, type ReactNode } from "react";
import { LearnBlock } from "@/app/_learn/learn-block";

type SuggestResponse = {
  q: string;
  suggestions: { word: string; ndoc: number }[];
  sql?: string;
  params?: string[];
  elapsedMs?: number;
  error?: string;
};

// 서버 페이지가 넘기는 개념 블록. 번호는 위에 실제로 그려진 블록 수에 이어 매긴다
export type ConceptBlock = { title: string; summary: string; detail: string; body: ReactNode; more: ReactNode };

const cell = "border border-zinc-400 px-2 py-1 text-left align-top";
const DEBOUNCE_MS = 200;

// 입력이 200ms 멈추면 /api/suggest 를 부른다. 늦게 도착한 옛 응답은 버린다
export function SuggestBox({
  initialQuery,
  maxLength,
  compact,
  concept,
}: {
  initialQuery: string;
  maxLength: number;
  compact: boolean;
  concept: ConceptBlock;
}) {
  const [input, setInput] = useState(initialQuery);
  const [data, setData] = useState<SuggestResponse | null>(null);
  const query = input.trim();

  useEffect(() => {
    if (query.length === 0) return;
    // 입력이 바뀌면 cleanup 이 앞 요청을 취소하고 stale 표시를 켠다 — 그 뒤에 온 응답은 화면에 넣지 않는다
    let stale = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/suggest?q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const json = (await response.json()) as SuggestResponse;
        if (!stale) setData(json);
      } catch (e) {
        if (!stale) setData({ q: query, suggestions: [], error: String(e) });
      }
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  // 지금 입력에 대한 응답이 아직 없으면 직전 결과를 두고 "찾는 중" 만 표시한다
  const shown = query.length > 0 ? data : null;
  const pending = shown !== null && shown.q !== query;
  const waiting = query.length > 0 && data === null;

  return (
    <div className="space-y-8">
      <label className="flex flex-col gap-1 text-sm">
        검색어 (입력할 때마다 후보를 찾는다)
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={maxLength}
          autoComplete="off"
          placeholder="예: 가, 휴, 스마트, 무"
          className="w-64 rounded border border-zinc-400 bg-white px-2 py-1 text-black dark:bg-zinc-900 dark:text-zinc-100"
        />
      </label>

      <LearnBlock
        number={1}
        title="자동완성 후보"
        summary="입력한 글자로 시작하는 단어를 ndoc(그 단어가 들어 있는 상품 수) 큰 순으로 최대 10개 보여 준다."
        detail="입력이 200ms 멈출 때마다 GET /api/suggest?q=입력 을 부른다. 글자마다 요청하지 않아 DB 부담이 줄어든다."
        compact={compact}
      >
        {query.length === 0 && <p className="text-sm">검색어 칸에 한두 글자를 입력해 보자.</p>}
        {waiting && <p className="text-sm">찾는 중...</p>}
        {shown && (
          <div className="space-y-2" data-testid="suggestions">
            <p className="text-sm">
              <strong>{JSON.stringify(shown.q)}</strong> 후보 <strong>{shown.suggestions.length}</strong>개
              {shown.elapsedMs !== undefined && (
                <>
                  {" "}
                  · 실행 시간 <strong>{shown.elapsedMs.toFixed(2)} ms</strong>
                </>
              )}
              {pending && <span className="text-zinc-500"> (새 입력 {JSON.stringify(query)} 찾는 중...)</span>}
            </p>
            {shown.error ? (
              <p className="rounded border border-red-300 bg-red-50 p-2 font-mono text-xs text-red-800">{shown.error}</p>
            ) : shown.suggestions.length === 0 ? (
              <p className="text-sm">
                이 글자로 시작하는 단어가 없다. 자동완성은 앞부분 일치라 단어 중간 글자로는 찾지 않는다.
              </p>
            ) : (
              <table className="w-full max-w-md border-collapse text-sm">
                <thead>
                  <tr>
                    <th className={`${cell} font-mono`}>word</th>
                    <th className={`${cell} font-mono`}>ndoc</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.suggestions.map((s) => (
                    <tr key={s.word}>
                      <td className={cell}>{s.word}</td>
                      <td className={cell}>{s.ndoc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </LearnBlock>

      {shown?.sql && (
        <LearnBlock
          number={2}
          title="실행한 SQL"
          summary={
            <>
              입력값은 <code className="font-mono">$1</code> 에 <code className="font-mono">입력%</code> 꼴의 LIKE 패턴으로
              바꿔 넣는다 (입력에 든 % · _ 는 글자로 찾도록 \ 를 붙인다).
            </>
          }
          detail="LIKE 의 앞부분이 상수라서 플래너가 word text_pattern_ops 인덱스의 범위 조건으로 바꿔 실행한다."
          compact={compact}
        >
          <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
            {shown.sql}
          </pre>
          <p className="font-mono text-xs">
            {(shown.params ?? []).map((value, i) => `$${i + 1} = ${JSON.stringify(value)}`).join(", ")}
          </p>
        </LearnBlock>
      )}

      <LearnBlock
        number={shown?.sql ? 3 : 2}
        title={concept.title}
        summary={concept.summary}
        detail={concept.detail}
        compact={compact}
        more={concept.more}
      >
        {concept.body}
      </LearnBlock>
    </div>
  );
}
