import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LearnBlock } from "@/app/_learn/learn-block";
import { MissionCard, parseMission, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";
import {
  getBenchStatus,
  INDEXES,
  MAX_QUERY_LENGTH,
  METHOD_DEFS,
  METHODS,
  parseMethod,
  runBench,
  TIMEOUT_SECONDS,
  type BenchResult,
  type BenchRun,
  type BenchStatus,
  type IndexName,
  type Method,
} from "@/lib/bench";
import { button, cell, Code, ErrorBox, field, first, Hidden, link, note, Params, ResultTable } from "../features/_shared";

const PATH = "/bench";

// 미션. 시간은 이 화면에서 잰 EXPLAIN Execution Time 이고 실행마다 조금씩 다르다 (products_big 100만 건, 08장 SQL 실행 후).
// 검색어는 08장 SQL 8-2·8-4·8-5 의 대표 쿼리와 같다
const MISSIONS: Mission[] = [
  {
    task: "LIKE 앞부분 일치로 '무선 이어폰 K-1' 을 재 보자.",
    params: { q: "무선 이어폰 K-1", method: "like_prefix" },
    look: "‘인덱스 사용’ 행은 Index Scan using products_big_name_pattern_idx 로 1ms 미만(약 0.04~0.25ms)이고 Buffers 가 hit·read 합쳐 13페이지뿐이다. ‘인덱스 끔’ 행은 Parallel Seq Scan 으로 약 90~125ms 이고 Buffers 가 hit·read 합쳐 약 59,000 페이지(464 MB 테이블 전체)다.",
    why: "B-tree(text_pattern_ops) 는 이름을 정렬해 두어 LIKE '무선 이어폰 K-1%' 를 ‘K-1 이상 K-2 미만’ 범위로 바꿔 그 구간만 읽는다. 장점: 100만 건이어도 수백 배 이상 빠르다. 대가: 인덱스 43 MB·생성 0.5초가 들고, INSERT·UPDATE 마다 인덱스도 고쳐 쓴다. 앞부분이 정해진 검색(LIKE '…%')에만 쓸 수 있다.",
    contrast:
      "같은 단어를 가운데에서 찾는 ILIKE '%이어폰 k-10%' 는 이 B-tree 를 쓸 수 없다 — 정렬 순서가 앞글자 기준이기 때문이다. 다음 미션의 trgm GIN 이 그 경우를 맡는다. 반대로 앞부분 일치만 필요하면 B-tree 가 크기·생성 시간·검색 시간 모두 가장 싸다.",
  },
  {
    task: "ILIKE 부분 일치로 '이어폰 k-10' 을 재 보자 (소문자 k).",
    params: { q: "이어폰 k-10", method: "ilike" },
    look: "‘인덱스 사용’ 행은 Bitmap Index Scan on products_big_name_trgm_idx 로 약 3ms, ‘인덱스 끔’ 행은 Parallel Seq Scan 으로 약 200ms 다 (약 60~90배). 찾은 상품 표에는 대문자 ‘K-10x’ 상품 11건이 나온다.",
    why: "trgm GIN 은 이름을 3글자 조각(trigram)으로 나눠 색인한다. ILIKE '%…%' 의 조각을 모두 가진 행만 후보로 고른 뒤 Recheck 로 확인한다. 장점: 앞뒤가 % 인 부분 일치와 대소문자 무시도 인덱스로 처리한다. 대가: 인덱스 35 MB·생성 약 1.3초, 쓰기마다 조각 목록을 고친다. 조각이 흔한 짧은 검색어는 후보가 많아 효과가 줄어든다.",
    contrast:
      "같은 trgm 인덱스를 유사도 검색 '이어펀 K-102' <% name (자유 검색의 방식 ‘pg_trgm 유사도’) 도 쓴다 — 인덱스 약 8ms, 끔 약 860ms 로 약 110배다. 행마다 trigram 을 만들어 비교해서 Seq Scan 일 때 7방식 중 가장 무겁다. 설명(description)에서 부분 일치를 찾는 pg_bigm('하늘상사에서 만든 무선 이어폰 제품입니다. 배터리가') 은 인덱스 약 50~65ms, 끔 약 135ms 로 2.2~2.6배뿐이다: 검색어가 길어 2글자 조각이 많고 ‘에서’·‘제품’ 처럼 거의 모든 행에 있는 조각의 목록까지 읽어(인덱스 페이지 약 3,800개) 맞춰 보기 때문이다.",
  },
  {
    task: "FTS 로 '하늘상사에서 무선 이어폰 캠핑장에서' 를 재 보자.",
    params: { q: "하늘상사에서 무선 이어폰 캠핑장에서", method: "fts" },
    look: "‘인덱스 사용’ 행은 Bitmap Index Scan on products_big_search_vector_idx 로 약 5ms, ‘인덱스 끔’ 행은 Parallel Seq Scan 으로 약 120~130ms 다 (약 20~30배). ② 의 실제 일치 건수 35건을 보자.",
    why: "GIN 은 단어마다 그 단어가 든 행 목록을 저장하고, 단어 4개의 목록이 겹치는 행만 읽는다. 장점: 일치가 적을수록 읽는 행이 적어 수십 배 빠르다. 대가: 인덱스 26 MB·생성 약 1초, 행을 쓸 때마다 단어 목록을 고친다. search_vector 는 저장된 생성 컬럼이라 끔 쪽도 행마다 @@ 비교만 해서 trgm(약 860ms) 보다 덜 느리다.",
    contrast:
      "같은 검색어를 PGroonga(ARRAY[name, description] &@~ …) 로 찾으면 인덱스로 약 47ms 이고, 인덱스가 없으면 15초 안에 끝나지 않는다 (미션 5). FTS 는 미리 만들어 둔 tsvector 를 비교만 해서 인덱스 없이도 버틴다. 대신 단어 단위라 ‘이어펀’ 같은 오타나 조사 붙은 형태는 찾지 못한다 (03·04장).",
  },
  {
    task: "FTS + 순위로 '무선' 을 재 보자 (약 5만 건이 일치한다).",
    params: { q: "무선", method: "fts_rank" },
    look: "② 의 일치 건수 50,257건. ‘인덱스 사용’ 행도 Bitmap Heap Scan 으로 약 180~210ms 이고 Buffers read 가 약 34,500 페이지다. ‘인덱스 끔’ 행(Parallel Seq Scan, 약 130ms)이 오히려 1.4~1.7배 빠르다.",
    why: "순위(ts_rank) 순으로 20건을 고르려면 어느 행의 점수가 가장 높은지 미리 알 수 없어, 일치한 5만 행을 모두 읽어 점수를 계산하고 정렬해야 한다. 인덱스는 ‘어느 행이 일치하는가’ 만 빨리 알려 줄 뿐이다. 5만 행이 테이블 페이지의 절반 넘게(약 34,500 / 59,000) 흩어져 있어, 인덱스 쪽은 한 프로세스가 그 페이지를 모두 읽고, 끔 쪽은 작업자 2개와 함께 테이블 전체를 나눠 읽는다. 장점: 관련도 높은 결과가 먼저 나온다. 대가: 일치가 많을수록 비용이 늘고 인덱스가 줄여 주지 못한다.",
    contrast:
      "같은 '무선' 을 방식 ‘전문 검색 (FTS)’ (순위 없음) 으로 재 보면 LIMIT 20 이 20건을 찾자마자 멈춰 1ms 미만(약 0.6~0.7ms)이다 — 플래너는 인덱스가 있어도 Seq Scan 을 고른다. 08장 SQL 의 id 순 정렬(ORDER BY id LIMIT 20)도 기본 키를 따라 약 580행만 보고 약 0.4ms 에 끝난다. 일치가 많은 검색어는 순위 정렬 대상을 줄이거나(카테고리 같은 필터), 순위 없이 보여 주는 편이 낫다.",
  },
  {
    task: "PGroonga 로 '하늘상사에서 무선 이어폰 캠핑장에서' 를 재 보자 (인덱스 끔 쪽은 15초 기다린다).",
    params: { q: "하늘상사에서 무선 이어폰 캠핑장에서", method: "pgroonga" },
    look: "‘인덱스 끔’ 행이 ‘시간 초과(15초)’ 다 — statement_timeout 이 쿼리를 중단했다. 그래도 ‘인덱스 사용’ 행은 Index Scan using products_big_pgroonga_idx 로 약 50ms 이고, ② 에 결과가 정상으로 나온다.",
    why: "PGroonga 의 &@~ 는 인덱스 없이 행마다 계산하면 매우 비싸다 (08장 실측: 100만 건 Parallel Seq Scan 약 44초). 장점: 인덱스가 있으면 조사·부분 일치·쿼리 문법을 한 번에 처리하면서 약 50ms 다. 대가: 인덱스가 Groonga 파일 390 MB(다른 인덱스 4개를 더한 164 MB 보다 크다)·생성 약 5~6초이고, 쓰기마다 Groonga 색인도 고친다.",
    contrast:
      "다른 6방식은 인덱스를 꺼도 약 0.09~0.9초 안에 끝났다. PGroonga 는 인덱스가 없으면 사실상 쓸 수 없는 방식이고, statement_timeout 같은 상한을 두지 않으면 느린 쿼리 하나가 DB 연결을 수십 초 붙잡는다. 인덱스가 있을 때는 FTS(약 5ms) 보다 느리지만 단어 경계·조사에 덜 민감하다.",
  },
];

// 08장 SQL 실측값 (정적). 생성 시간은 maintenance_work_mem 512MB 에서 두 번 잰 값이다
const INDEX_INFO: Record<IndexName, { kind: string; methods: Method[]; build: string }> = {
  products_big_name_pattern_idx: { kind: "B-tree (name text_pattern_ops)", methods: ["like_prefix"], build: "0.5초" },
  products_big_name_trgm_idx: { kind: "GIN (name gin_trgm_ops)", methods: ["ilike", "trgm"], build: "1.3~1.4초" },
  products_big_search_vector_idx: { kind: "GIN (search_vector)", methods: ["fts", "fts_rank"], build: "1.0~1.1초" },
  products_big_desc_bigm_idx: { kind: "GIN (description gin_bigm_ops)", methods: ["bigm"], build: "4.2초" },
  products_big_pgroonga_idx: { kind: "PGroonga (ARRAY[name, description])", methods: ["pgroonga"], build: "5.3~6.0초" },
};

// PGroonga 는 pg_relation_size 가 0 이다 — 색인이 Groonga 파일에 따로 있다 (08장 8-3 실측)
const PGROONGA_FILE_SIZE = "390 MB";

function formatMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}초`;
  if (ms >= 100) return `${ms.toFixed(0)} ms`;
  if (ms >= 10) return `${ms.toFixed(1)} ms`;
  return `${ms.toFixed(2)} ms`;
}

function formatRatio(ratio: number): string {
  return ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1);
}

// "약 N배 빠름" 한 줄
function speedup(result: BenchResult): string {
  const { on, off } = result;
  if (on.timedOut && off.timedOut) return `두 실행 모두 시간 초과(${TIMEOUT_SECONDS}초)`;
  if (off.timedOut)
    return `인덱스 끔은 시간 초과(${TIMEOUT_SECONDS}초). 인덱스 사용은 ${formatMs(on.elapsedMs)} — 최소 약 ${formatRatio((TIMEOUT_SECONDS * 1000) / on.elapsedMs)}배 빠름`;
  if (on.timedOut) return `인덱스 사용이 시간 초과(${TIMEOUT_SECONDS}초)`;
  const ratio = off.elapsedMs / on.elapsedMs;
  if (ratio >= 1.2) return `인덱스 사용이 약 ${formatRatio(ratio)}배 빠름`;
  if (ratio <= 1 / 1.2) return `인덱스 끔이 약 ${formatRatio(1 / ratio)}배 빠름`;
  return "두 실행의 시간이 비슷함";
}

function CompareTable({ result }: { result: BenchResult }) {
  const rows: { label: string; run: BenchRun }[] = [
    { label: "인덱스 사용", run: result.on },
    { label: "인덱스 끔", run: result.off },
  ];
  return (
    <div className="space-y-2">
      <table className="w-full border-collapse text-sm" data-testid="bench-compare">
        <thead>
          <tr>
            <th className={cell}>실행</th>
            <th className={cell}>시간</th>
            <th className={cell}>scan</th>
            <th className={cell}>Buffers (hit / read)</th>
            <th className={cell}>건수</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, run }) => (
            <tr key={label} data-testid={run === result.on ? "run-on" : "run-off"}>
              <td className={`${cell} whitespace-nowrap`}>{label}</td>
              <td className={`${cell} whitespace-nowrap`} data-testid="run-time">
                {run.timedOut ? <strong>시간 초과({TIMEOUT_SECONDS}초)</strong> : formatMs(run.elapsedMs)}
              </td>
              <td className={`${cell} font-mono text-xs [overflow-wrap:anywhere]`} data-testid="run-scan">
                {run.timedOut ? "-" : run.scans.join(", ")}
              </td>
              <td className={`${cell} whitespace-nowrap`} data-testid="run-buffers">
                {run.buffers ? `${run.buffers.hit.toLocaleString()} / ${run.buffers.read.toLocaleString()}` : "-"}
              </td>
              <td className={`${cell} whitespace-nowrap`}>{run.returned ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="font-medium" data-testid="bench-speedup">
        {speedup(result)}
      </p>
    </div>
  );
}

function BenchForm({ q, method, keep, status }: { q: string; method: Method; keep: Record<string, string>; status: BenchStatus }) {
  return (
    <form action={PATH} method="get" className="flex flex-wrap items-start gap-3">
      <Hidden keep={keep} />
      <label className="flex flex-col gap-1 text-sm">
        검색어
        <input name="q" defaultValue={q} maxLength={MAX_QUERY_LENGTH} className={`${field} w-72`} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        방식
        <select name="method" defaultValue={method} className={field}>
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {METHOD_DEFS[m].label} ({METHOD_DEFS[m].chapter})
              {METHOD_DEFS[m].index in status.indexes ? "" : " — 인덱스 없음"}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={button}>
        측정
      </button>
    </form>
  );
}

function SetupBox({ status }: { status: BenchStatus }) {
  const missing = INDEXES.filter((name) => !(name in status.indexes));
  return (
    <div className="space-y-2 rounded border border-amber-500 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
      <p className="font-medium">08장 SQL 을 먼저 실행하세요.</p>
      <p>
        {status.tableExists ? `없는 인덱스: ${missing.join(", ")}.` : "products_big 테이블이 없다."} 저장소 루트에서
        아래 명령을 실행한 뒤 새로고침한다.
      </p>
      <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
        docker compose exec db psql -U search -d search_guide -f /chapters/08_perf.sql
      </pre>
      <p>처음 실행하면 100만 건 생성·통계·인덱스 5개 생성으로 약 1~2분 걸린다. 다시 실행하면 데이터는 그대로 두고 인덱스만 다시 만든다.</p>
    </div>
  );
}

function IndexTable({ status }: { status: BenchStatus }) {
  return (
    <table className="w-full border-collapse text-sm" data-testid="bench-indexes">
      <thead>
        <tr>
          <th className={cell}>인덱스</th>
          <th className={cell}>쓰는 방식</th>
          <th className={cell}>크기 (지금 조회)</th>
          <th className={cell}>생성 시간 (08장 실측)</th>
        </tr>
      </thead>
      <tbody>
        {INDEXES.map((name) => {
          const info = INDEX_INFO[name];
          const size = status.indexes[name];
          return (
            <tr key={name}>
              <td className={cell}>
                <span className="font-mono text-xs [overflow-wrap:anywhere]">{name}</span>
                <br />
                <span className="text-xs">{info.kind}</span>
              </td>
              <td className={cell}>{info.methods.map((m) => METHOD_DEFS[m].label).join(", ")}</td>
              <td className={cell}>
                {size === undefined ? (
                  <strong>인덱스 없음</strong>
                ) : name === "products_big_pgroonga_idx" ? (
                  <>
                    {size} (Groonga 파일 {PGROONGA_FILE_SIZE} — 08장 실측)
                  </>
                ) : (
                  size
                )}
              </td>
              <td className={cell}>{info.build}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

async function Bench({ searchParams }: { searchParams: PageProps<"/bench">["searchParams"] }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const q = first(params.q).trim();
  const methodRaw = first(params.method);
  const method = parseMethod(methodRaw);
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);
  const keep: Record<string, string> = free ? { view: "free" } : { m: String(missionNumber) };
  const current: Record<string, string> = { ...(q ? { q } : {}), ...(methodRaw ? { method: methodRaw } : {}) };

  let error = "";
  let status: BenchStatus | null = null;
  let result: BenchResult | null = null;
  let notice = "";
  try {
    // 처음 들어오면(파라미터 없음) 카탈로그 조회만 한다. 측정은 q 와 method 가 모두 있을 때만 한다
    status = await getBenchStatus();
    if (status.tableExists && method && q) {
      if (q.length > MAX_QUERY_LENGTH) notice = `검색어는 ${MAX_QUERY_LENGTH}자 이하로 입력하세요.`;
      else if (!(METHOD_DEFS[method].index in status.indexes))
        notice = `${METHOD_DEFS[method].label} 의 인덱스(${METHOD_DEFS[method].index})가 없어 측정하지 않았다 — 인덱스 없음. 08장 SQL 을 실행하세요.`;
      else result = await runBench(method, q);
    }
  } catch (e) {
    error = String(e);
  }

  // 블록 번호는 실제로 그린 블록 순서대로 1부터 매긴다
  let n = 0;
  const next = () => ++n;

  return (
    <div className="space-y-8">
      <ViewTabs pathname={PATH} view={view} />
      {status && !status.ready && <SetupBox status={status} />}
      {!free && (
        <MissionCard
          missions={MISSIONS}
          current={missionNumber}
          params={current}
          href={(query) => ({ pathname: PATH, query })}
          doneExtra={result && <CompareTable result={result} />}
        />
      )}
      {status?.tableExists && <BenchForm key={`${q}|${method}`} q={q} method={method ?? "like_prefix"} keep={keep} status={status} />}
      {notice && <p className={note}>{notice}</p>}
      {error && <ErrorBox message={error} />}

      {result && (
        <>
          <LearnBlock
            number={next()}
            title={`측정 결과 — ${METHOD_DEFS[result.method].label}, 인덱스 사용 vs 인덱스 끔`}
            summary="같은 쿼리를 인덱스를 쓸 수 있게 한 번, 인덱스를 끄고 한 번 실행했다. 시간은 EXPLAIN 의 Execution Time 이다."
            detail={`인덱스 끔은 SET LOCAL enable_indexscan·enable_bitmapscan·enable_indexonlyscan = off 다. 두 실행 모두 ${TIMEOUT_SECONDS}초가 넘으면 중단한다 (statement_timeout).`}
            compact={free}
            more={
              <>
                <p>
                  scan 이 Index Scan·Bitmap Index Scan 이면 인덱스로 후보를 찾은 것이고, (Parallel) Seq Scan 이면 100만 행을 처음부터
                  검사한 것이다. Buffers 는 읽은 8KB 페이지 수다 — hit 는 PostgreSQL 메모리, read 는 디스크(또는 OS 캐시)에서 읽었다.
                  건수는 화면에 돌려준 행 수(최대 20)다.
                </p>
                <p className="font-medium">인덱스 사용 — EXPLAIN (ANALYZE, BUFFERS)</p>
                <Code>{result.on.timedOut ? "시간 초과로 중단" : result.on.plan}</Code>
                <p className="font-medium">인덱스 끔 — EXPLAIN (ANALYZE, BUFFERS)</p>
                <Code>{result.off.timedOut ? `시간 초과(${TIMEOUT_SECONDS}초)로 중단 — 실행 계획 결과가 없다` : result.off.plan}</Code>
              </>
            }
          >
            <CompareTable result={result} />
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="찾은 상품 (인덱스 사용 쪽 결과)"
            summary={
              result.matched === null
                ? "LIMIT 20 으로 앞의 20건만 돌려준다."
                : `실제 일치 건수는 ${result.matched.toLocaleString()}건이고 (count(*), 인덱스 사용), LIMIT 20 으로 앞의 20건만 돌려준다.`
            }
            compact={free}
          >
            <ResultTable columns={result.columns} rows={result.rows} testId="bench-rows" />
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="실행한 SQL"
            summary="두 실행 모두 같은 SQL 이다. 검색어는 $1 로만 전달한다."
            detail="앞의 SET LOCAL 은 이 요청의 읽기 전용 트랜잭션 안에서만 적용되고, 끝나면 ROLLBACK 으로 정리된다."
            compact={free}
          >
            <Code>{[...result.off.setup, "", result.sql].join("\n")}</Code>
            <Params params={result.params} />
          </LearnBlock>
        </>
      )}

      {status?.tableExists && (
        <LearnBlock
          number={next()}
          title="products_big 과 인덱스"
          summary={`products_big 은 약 ${status.estRows.toLocaleString()}행(통계 추정, reltuples)이고 테이블(힙)은 ${status.heapSize} 다. 인덱스 5개가 7가지 방식을 맡는다.`}
          detail="크기는 지금 pg_relation_size 로 조회한 값이고, 생성 시간은 08장 SQL 을 실행해 잰 정적인 값이다 (지금 재지 않는다)."
          compact={free}
          more={
            <p>
              인덱스는 검색을 빠르게 하는 대신 공간을 차지하고, INSERT·UPDATE·DELETE 마다 함께 고쳐 써야 한다. PGroonga 는
              pg_relation_size 가 0 으로 나오지만 실제 색인은 Groonga 파일에 따로 있어 08장 SQL 로 잰 크기를 함께 적었다.
            </p>
          }
        >
          <IndexTable status={status} />
        </LearnBlock>
      )}
    </div>
  );
}

export default function BenchPage({ searchParams }: PageProps<"/bench">) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-12">
      <Link href="/" className={`${link} text-sm`}>
        ← 홈으로
      </Link>
      <h1 className="text-3xl font-semibold">성능 — 100만 건 인덱스 전/후 (08장)</h1>
      <Suspense fallback={<p>불러오는 중...</p>}>
        <Bench searchParams={searchParams} />
      </Suspense>
      <p className="text-sm">
        개념과 SQL 전체는{" "}
        <a href="/guide/08-perf.html" className={link}>
          08장 성능 가이드
        </a>{" "}
        에서 본다.
      </p>
    </main>
  );
}
