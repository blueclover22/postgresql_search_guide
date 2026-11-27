import { MAX_QUERY_LENGTH, suggest } from "@/lib/features";

// 자동완성 후보: GET /api/suggest?q=무 → { q, suggestions: [{ word, ndoc }], sql, params, elapsedMs }
// request.url 을 읽으므로 요청마다 실행된다 (cacheComponents 에서도 미리 렌더링되지 않는다)
export async function GET(request: Request) {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();

  // 빈 입력은 DB 에 묻지 않는다
  if (q.length === 0) {
    return Response.json({ q, suggestions: [] });
  }
  if (q.length > MAX_QUERY_LENGTH) {
    return Response.json(
      { q, suggestions: [], error: `검색어는 ${MAX_QUERY_LENGTH}자 이하로 입력하세요.` },
      { status: 400 },
    );
  }

  try {
    const result = await suggest(q);
    return Response.json({
      q,
      suggestions: result.rows.map((row) => ({ word: String(row.word), ndoc: Number(row.ndoc) })),
      sql: result.sql,
      params: result.params,
      elapsedMs: result.elapsedMs,
    });
  } catch (e) {
    // DB 오류는 원문 그대로 돌려준다 (화면의 ErrorBox 와 같은 방식)
    return Response.json({ q, suggestions: [], error: String(e) }, { status: 500 });
  }
}
