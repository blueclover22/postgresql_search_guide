import Link from "next/link";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { LearnBlock } from "@/app/_learn/learn-block";
import { MissionCard, parseMission, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";
import {
  getFeaturesStatus,
  MAX_QUERY_LENGTH,
  PAGE_SIZE,
  pageByKeyset,
  pageByOffset,
  parseInteger,
  parsePage,
  type Cursor,
  type FeaturesStatus,
  type FeatureResult,
  type KeysetPage,
  type OffsetPage,
} from "@/lib/features";
import { button, cell, Code, ErrorBox, FeaturePage, field, first, Hidden, link, Params, ResultTable, SetupNotice } from "../_shared";

const PATH = "/features/pagination";

// 미션. 시간·행 수는 샘플 데이터(db/init) + 07장 SQL 기준으로 확인한 값이다 (시간은 실행마다 조금씩 다르다).
// 50페이지 첫 행 = 앞 49페이지(980행)의 마지막 행 (price 52000, id 5584) 다음 행.
// 450페이지 첫 행 = 8980번째 행 (price 453000, id 1302) 다음 행
const MISSIONS: Mission[] = [
  {
    task: "검색어 없이(전체 상품) 1페이지를 두 방식으로 보자.",
    params: { page: "1" },
    look: "OFFSET 과 keyset 두 표의 20행이 똑같다 (price 5000원 상품부터 price, id 순). 두 EXPLAIN 모두 Index Scan using products_price_id_idx 이고 rows=20 이다.",
    why: "첫 페이지는 건너뛸 행이 없어 두 방식 모두 (price, id) 인덱스를 앞에서부터 20행만 읽는다. 장점: OFFSET 은 쿼리가 단순하고 ‘N페이지’ 로 바로 갈 수 있다. 대가: 그 차이는 뒤 페이지에서 드러난다 — 다음 미션에서 본다.",
    contrast:
      "1페이지에서는 두 방식이 같은 20행을 같은 Index Scan 으로 읽어 읽은 행 수(20행)도 시간(EXPLAIN Execution Time 약 0.03ms)도 같다. OFFSET 은 ‘50페이지로 이동’ 처럼 번호로 건너뛸 수 있는 점이 낫고, keyset 은 커서(앞 페이지 마지막 행의 값)가 없으면 첫 페이지와 ‘다음’ 만 할 수 있다.",
  },
  {
    task: "OFFSET 으로 50페이지에 가 보자.",
    params: { page: "50" },
    look: "‘OFFSET’ EXPLAIN 의 Index Scan 줄이 rows=1000 이다 — 20행을 보여 주려고 1000행을 읽고 앞의 980행을 버린다 (EXPLAIN Execution Time 약 0.4~0.7ms).",
    why: "OFFSET 980 은 건너뛸 행도 모두 읽어야 센다. 장점: 페이지 번호로 바로 이동할 수 있다. 대가: 뒤 페이지일수록 읽고 버리는 행이 늘어 느려진다.",
    contrast:
      "같은 50페이지 위치를 keyset 으로 열면 20행만 읽고 약 0.02ms 다 (OFFSET 1000행, 약 0.4~0.7ms). 하지만 keyset 은 50페이지의 시작 값 (52000, 5584) 을 모르면 열 수 없다 — 그 값은 앞의 980행을 읽어 봐야 알 수 있으므로 ‘다음’ 을 49번 눌러 커서를 이어받아야 한다. 번호로 건너뛰기는 OFFSET 이 낫고, 이어서 넘기기는 keyset 이 낫다.",
  },
  {
    task: "같은 50페이지 위치를 keyset 으로 열어 OFFSET 과 나란히 보자.",
    params: { page: "50", after_price: "52000", after_id: "5584" },
    look: "keyset 표의 첫 행이 OFFSET 50페이지 첫 행과 같은 6046 ‘가벼운 운동화 Y-339’ 다. 그런데 keyset EXPLAIN 은 rows=20 만 읽고 Index Cond 에 (price, id) > (52000, 5584) 가 있다 (Execution Time 약 0.02ms).",
    why: "keyset 은 앞 페이지 마지막 행의 (price, id) 를 커서로 받아 인덱스에서 그 위치를 바로 찾는다. 장점: 몇 번째 페이지든 20행만 읽는다. 대가: 50페이지로 건너뛸 수 없고 ‘다음’ 만 된다. 정렬 키는 (price, id) 처럼 겹치지 않는 조합이어야 한다.",
    contrast:
      "미션 카드 비교표에서 같은 20행을 OFFSET 은 1000행을 읽어, keyset 은 20행을 읽어 돌려준다. 페이지 사이에 상품이 추가·삭제되면 OFFSET 은 행이 밀려 같은 상품이 두 번 보이거나 빠질 수 있지만 keyset 은 커서 다음부터 읽어 그렇지 않은 점도 keyset 이 낫다. 대신 ‘전체 몇 페이지’ 와 페이지 번호 목록은 OFFSET 쪽이 만들기 쉽다.",
  },
  {
    task: "아주 뒤인 450페이지 위치를 OFFSET 과 keyset 으로 함께 열어 보자.",
    params: { page: "450", after_price: "453000", after_id: "1302" },
    look: "‘OFFSET’ EXPLAIN 이 Index Scan 이 아니라 Seq Scan on products + Sort 로 바뀐다. Seq Scan 줄의 rows=10000(표 전체)과 Execution Time 약 4~5ms 를 보자.",
    why: "8980행을 건너뛰어야 하면 플래너는 인덱스로 한 행씩 따라가기보다 표 전체를 읽어 정렬하는 편이 싸다고 판단한다. 장점: 플래너가 그때그때 더 싼 계획을 고른다. 대가: 어느 계획이든 앞 행을 모두 처리해야 해서 OFFSET 의 비용 자체는 없어지지 않는다.",
    contrast:
      "keyset 으로 같은 450페이지 위치(커서 453000, 1302 다음)를 열면 첫 행이 같은 1602 ‘미니 마우스 Y-184’ 인데도 여전히 Index Scan 20행, 약 0.02ms 다. OFFSET 은 1페이지 약 0.03ms → 50페이지 약 0.5ms → 450페이지 약 4~5ms 로 페이지 번호에 따라 늘고, keyset 은 위치와 상관없이 같다. 사용자가 450페이지까지 가는 일이 드문 화면이라면 OFFSET 의 단순함이 낫고, 끝까지 훑는 API·내보내기라면 keyset 이 낫다.",
  },
  {
    task: "검색어 '무선' 을 넣고 keyset 으로 price 52000원(id 5584) 다음 상품부터 열어 보자.",
    params: { q: "무선", after_price: "52000", after_id: "5584" },
    look: "keyset EXPLAIN 이 여전히 Index Scan using products_price_id_idx 지만 Filter 줄에 search_vector @@ '무선' 이 붙고 Rows Removed by Filter 가 생긴다 — 정렬 순서대로 읽으며 ‘무선’ 이 아닌 상품을 버린다.",
    why: "keyset 은 정렬 순서와 같은 인덱스가 있어야 빠르다. 장점: 정렬 키 인덱스만 있으면 검색 조건이 있어도 쓸 수 있다. 대가: 조건에 맞는 상품이 드물수록 버리는 행이 많아진다. 관련도(ts_rank) 순 정렬은 검색어마다 점수가 달라 인덱스로 만들 수 없으므로 keyset 을 인덱스로 할 수 없다.",
    contrast:
      "같은 검색어로 OFFSET 1페이지도 (price, id) 인덱스를 따라 읽으며 ‘무선’ 이 아닌 행을 버린다 (Rows Removed by Filter 290). keyset 은 커서 다음부터 333행을 버리고 20행을 찾는다. 검색 조건이 있어도 정렬 키 인덱스가 있으면 두 방식 모두 쓸 수 있지만, 관련도 순처럼 인덱스가 없는 정렬에서는 두 방식 모두 일치하는 행을 전부 계산·정렬해야 해 keyset 의 장점이 사라진다.",
  },
];

const DISPLAY_COLUMNS = ["id", "name", "price"];

const SCAN_PATTERN = /\b(Seq Scan|Index Only Scan|Index Scan|Bitmap Index Scan|Bitmap Heap Scan)\b/g;

function scans(plan: string | undefined): string {
  return [...new Set([...(plan ?? "").matchAll(SCAN_PATTERN)].map(([node]) => node))].join(", ");
}

// EXPLAIN 텍스트에서 scan 줄이 실제로 내보낸 행 수 + Filter 로 버린 행 수(= 읽은 행 수)와 Execution Time 을 뽑는다
function planNumbers(plan: string | undefined): { read: number | null; execMs: string } {
  const text = plan ?? "";
  const scan = text.match(/(?:Seq Scan|Index Scan|Index Only Scan|Bitmap Heap Scan)[^\n]*actual time=[0-9.]+\.\.[0-9.]+ rows=([0-9.]+)/);
  const removed = [...text.matchAll(/Rows Removed by Filter: ([0-9]+)/g)].reduce((sum, m) => sum + Number(m[1]), 0);
  const exec = text.match(/Execution Time: ([0-9.]+) ms/);
  return { read: scan ? Number(scan[1]) + removed : null, execMs: exec ? exec[1] : "-" };
}

// 미션 카드 안의 비교표: 지금 화면의 OFFSET 과 keyset 을 나란히
function MissionCompare({ offset, keyset }: { offset: OffsetPage; keyset: KeysetPage }) {
  const rows = [
    { approach: `OFFSET (${offset.page}페이지)`, result: offset.result },
    { approach: keyset.result.params[1] === null ? "keyset (커서 없음 = 첫 페이지)" : "keyset (지금 커서)", result: keyset.result },
  ];
  return (
    <div className="space-y-1">
      <p>
        <strong>같은 정렬을 두 방식으로 실행하면</strong>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" data-testid="mission-compare">
          <thead>
            <tr>
              <th className={cell}>방식</th>
              <th className={cell}>첫 행 id</th>
              <th className={cell}>scan</th>
              <th className={cell}>읽은 행</th>
              <th className={cell}>Execution Time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const numbers = planNumbers(row.result.plan);
              return (
                <tr key={row.approach}>
                  <td className={cell}>{row.approach}</td>
                  <td className={cell}>{row.result.rows[0] ? String(row.result.rows[0].id) : "-"}</td>
                  <td className={`${cell} font-mono text-xs`}>{scans(row.result.plan)}</td>
                  <td className={cell}>{numbers.read ?? "-"}행</td>
                  <td className={cell}>{numbers.execMs} ms</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SearchForm({ q, keep }: { q: string; keep: Record<string, string> }) {
  // 새 검색어로 검색하면 두 방식 모두 1페이지부터 다시 시작한다
  return (
    <form action={PATH} method="get" className="flex flex-wrap items-start gap-3">
      <Hidden keep={keep} />
      <label className="flex flex-col gap-1 text-sm">
        검색어 (비우면 전체 상품)
        <input name="q" defaultValue={q} maxLength={MAX_QUERY_LENGTH} className={`${field} w-64`} />
      </label>
      <button type="submit" className={button}>
        검색
      </button>
    </form>
  );
}

function PageSummary({ result, label }: { result: FeatureResult; label: ReactNode }) {
  return (
    <p className="text-sm">
      {label} · <strong>{result.rows.length}</strong>행 · 실행 시간 <strong>{result.elapsedMs.toFixed(2)} ms</strong> (EXPLAIN
      Execution Time {planNumbers(result.plan).execMs} ms) · scan: <span className="font-mono">{scans(result.plan)}</span>
    </p>
  );
}

async function Pagination({ searchParams }: { searchParams: PageProps<"/features/pagination">["searchParams"] }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const q = first(params.q).trim();
  // 정수 검증: page 는 1~MAX_PAGE (그 외 1), 커서는 price·id 가 모두 0 이상 정수일 때만 쓴다
  const pageRaw = first(params.page);
  const page = parsePage(pageRaw);
  const afterPrice = parseInteger(first(params.after_price));
  const afterId = parseInteger(first(params.after_id));
  const cursor: Cursor | null = afterPrice !== null && afterId !== null ? { afterPrice, afterId } : null;
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);
  const keep: Record<string, string> = free ? { view: "free" } : { m: String(missionNumber) };

  // 지금 두 방식의 위치. 링크는 한쪽만 바꾸고 다른 쪽 위치는 그대로 싣는다
  const offsetQuery: Record<string, string> = pageRaw ? { page: String(page) } : {};
  const keysetQuery: Record<string, string> = cursor
    ? { after_price: String(cursor.afterPrice), after_id: String(cursor.afterId) }
    : {};
  const base: Record<string, string> = q ? { q } : {};
  const current = { ...base, ...offsetQuery, ...keysetQuery };
  const href = (query: Record<string, string>) => ({ pathname: PATH, query: { ...query, ...keep } });

  let error = "";
  let status: FeaturesStatus | null = null;
  let offset: OffsetPage | null = null;
  let keyset: KeysetPage | null = null;
  try {
    status = await getFeaturesStatus();
    // 검색어가 빈 문자열이면 전체 상품이 대상이다
    if (status.ready && q.length <= MAX_QUERY_LENGTH) {
      offset = await pageByOffset(q, page);
      keyset = await pageByKeyset(q, cursor);
    }
  } catch (e) {
    error = String(e);
  }
  const ready = status?.ready ?? false;

  // 블록 번호는 실제로 그린 블록 순서대로 1부터 매긴다
  let n = 0;
  const next = () => ++n;

  return (
    <div className="space-y-8">
      <ViewTabs pathname={PATH} view={view} />
      {status && !ready && <SetupNotice status={status} />}
      {!free && (
        <MissionCard
          missions={MISSIONS}
          current={missionNumber}
          params={current}
          href={(query) => ({ pathname: PATH, query })}
          doneExtra={offset && keyset && <MissionCompare offset={offset} keyset={keyset} />}
        />
      )}
      <SearchForm key={q} q={q} keep={keep} />
      {ready && q.length > MAX_QUERY_LENGTH && <p className="text-sm">검색어는 {MAX_QUERY_LENGTH}자 이하로 입력하세요.</p>}
      {error && <ErrorBox message={error} />}

      {offset && keyset && (
        <>
          <LearnBlock
            number={next()}
            title={`OFFSET — ${offset.page}페이지`}
            summary={`LIMIT ${PAGE_SIZE} OFFSET (페이지-1)×${PAGE_SIZE}. 앞 페이지의 행을 모두 읽고 버린 뒤 ${PAGE_SIZE}행을 돌려준다.`}
            detail="EXPLAIN 에서 scan 줄의 rows= 가 실제로 읽은 행 수다. 페이지가 뒤로 갈수록 이 값이 커진다."
            compact={free}
          >
            <PageSummary result={offset.result} label={<>OFFSET {(offset.page - 1) * PAGE_SIZE}</>} />
            <nav aria-label="OFFSET 페이지 이동" className="flex flex-wrap gap-4 text-sm">
              <Link href={href({ ...base, ...keysetQuery })} className={link}>
                1페이지
              </Link>
              {offset.nextPage && (
                <Link href={href({ ...base, page: String(offset.nextPage), ...keysetQuery })} className={link}>
                  다음 ({offset.nextPage}페이지)
                </Link>
              )}
              <Link href={href({ ...base, page: "50", ...keysetQuery })} className={link}>
                50페이지로 이동
              </Link>
            </nav>
            <ResultTable columns={DISPLAY_COLUMNS} rows={offset.result.rows} testId="offset-rows" />
            <Code>{offset.result.sql}</Code>
            <Params params={offset.result.params} />
            <Code>{offset.result.plan}</Code>
          </LearnBlock>

          <LearnBlock
            number={next()}
            title={cursor ? `keyset — (price, id) > (${cursor.afterPrice}, ${cursor.afterId}) 다음` : "keyset — 첫 페이지"}
            summary={`앞 페이지 마지막 행의 (price, id) 를 커서로 받아 WHERE (price, id) > 커서 로 이어서 ${PAGE_SIZE}행을 읽는다.`}
            detail="커서 위치를 (price, id) 인덱스에서 바로 찾으므로 몇 번째 페이지든 읽는 행 수가 같다. 대신 ‘다음’ 으로만 이동한다."
            compact={free}
          >
            <PageSummary
              result={keyset.result}
              label={cursor ? <>after_price={cursor.afterPrice}, after_id={cursor.afterId}</> : <>커서 없음</>}
            />
            <nav aria-label="keyset 페이지 이동" className="flex flex-wrap gap-4 text-sm">
              <Link href={href({ ...base, ...offsetQuery })} className={link}>
                처음으로
              </Link>
              {keyset.next && (
                <Link
                  href={href({
                    ...base,
                    ...offsetQuery,
                    after_price: String(keyset.next.afterPrice),
                    after_id: String(keyset.next.afterId),
                  })}
                  className={link}
                >
                  다음
                </Link>
              )}
            </nav>
            <ResultTable columns={DISPLAY_COLUMNS} rows={keyset.result.rows} testId="keyset-rows" />
            <Code>{keyset.result.sql}</Code>
            <Params params={keyset.result.params} />
            <Code>{keyset.result.plan}</Code>
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="개념 — OFFSET vs keyset, 그리고 관련도 순 정렬"
            summary="OFFSET 은 읽는 행이 페이지 번호에 비례하고, keyset 은 늘 한 페이지만큼만 읽는다."
            detail="정렬 키는 (price, id) 다. price 만으로는 같은 값이 많아 커서가 어디서 끊겼는지 정할 수 없어 id 를 함께 쓴다."
            compact={free}
            more={
              <>
                <p>
                  OFFSET 은 사용자가 ‘12페이지’ 처럼 번호로 이동하는 화면에 맞고, keyset 은 무한 스크롤·‘더 보기’ 처럼 앞으로만
                  넘기는 화면이나 API 에 맞는다. 페이지 사이에 행이 추가·삭제되면 OFFSET 은 행이 밀려 중복·누락이 생기지만
                  keyset 은 커서 다음부터 읽으므로 그렇지 않다.
                </p>
                <p>
                  관련도(ts_rank) 순 결과에는 인덱스 keyset 을 쓸 수 없다. 점수는 검색어마다 실행 중에 계산되는 값이라 미리
                  정렬된 인덱스가 없기 때문이다. 커서 조건 (rank, id) &lt; (…) 을 걸어도 PostgreSQL 은 일치하는 모든 행의
                  점수를 계산하고 정렬한 뒤에야 다음 20행을 고를 수 있다. 그래서 검색 결과 화면은 보통 앞쪽 몇 페이지만
                  OFFSET 으로 보여 준다.
                </p>
              </>
            }
          >
            <p className="text-sm">
              검색어가 있으면 두 방식 모두 (price, id) 순서로 읽으면서 검색 조건에 맞지 않는 행을 버리거나(Filter), GIN
              인덱스로 찾은 뒤 정렬한다 — 어느 쪽을 고를지는 플래너가 건수를 보고 정한다.
            </p>
          </LearnBlock>
        </>
      )}
    </div>
  );
}

export default function PaginationPage({ searchParams }: PageProps<"/features/pagination">) {
  return (
    <FeaturePage title="페이지네이션 — OFFSET vs keyset (07장 7-5)">
      <Pagination searchParams={searchParams} />
    </FeaturePage>
  );
}
