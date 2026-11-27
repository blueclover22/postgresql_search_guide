import { connection } from "next/server";
import { MissionCard, parseMission, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";
import { getFeaturesStatus, MAX_QUERY_LENGTH, type FeaturesStatus } from "@/lib/features";
import { Code, ErrorBox, FeaturePage, first, SetupNotice } from "../_shared";
import { SuggestBox, type ConceptBlock } from "./suggest-box";

const PATH = "/features/autocomplete";

// 미션. 후보와 ndoc 는 샘플 데이터(db/init) + 07장 SQL 기준으로 확인한 값이다.
// 입력 미션이라 [실행하기] 는 q 를 싣고, 검색어 칸이 그 값으로 채워진 채 열린다
const MISSIONS: Mission[] = [
  {
    task: "검색어 칸에 '가' 한 글자를 입력해 보자.",
    params: { q: "가" },
    look: "‘자동완성 후보’ 표의 순서 — 가는(1303) · 가성비가(1253) · 가온에서(1004) · 가벼운(521) · 가방(343). 가나다순이면 가방이 두 번째였을 텐데, ndoc 큰 순으로 놓였다.",
    why: "많은 상품에 나오는 단어를 위로 올린다. 장점: 사용자가 고를 가능성이 큰 후보가 먼저 보인다. 대가: ndoc 는 product_terms(MATERIALIZED VIEW)를 만들 때 센 값이라, 상품이 바뀌어도 REFRESH 전까지는 옛 건수로 정렬된다.",
    contrast:
      "가운데 일치 LIKE '%가%' 로 찾으면 후보가 8개로 늘어 배터리가·휴대가·요가매트처럼 ‘가’ 로 시작하지 않는 단어까지 섞이고, 인덱스 없이 단어 1,115개를 모두 훑는다(Seq Scan). 앞부분 일치는 인덱스로 5행만 읽는다. 단어가 1,115개뿐이라 지금은 둘 다 0.1ms 안팎이지만, 읽는 행 수의 차이는 단어 사전이 커질수록 시간 차이가 된다. 자동완성에는 ‘입력한 글자로 시작하는’ 후보가 맞으므로 앞부분 일치가 낫고, 단어 중간 글자로 찾아야 할 때만 가운데 일치(pg_trgm 인덱스)가 낫다.",
  },
  {
    task: "'휴' 를 입력해 보자.",
    params: { q: "휴" },
    look: "후보는 휴대가(1273) · 휴대용(475) · 휴대폰(338) 세 개. 맨 위 ‘휴대가’ 는 ‘휴대’ 에 조사 ‘가’ 가 붙은 형태다.",
    why: "후보 사전은 search_vector 의 단어를 ts_stat 으로 모은 것이라 상품 설명에 나온 형태 그대로 후보가 된다. 장점: 실제 데이터에 있는 단어만 제안하므로 고르면 반드시 결과가 있다. 대가: simple 설정은 조사를 떼지 않아 ‘휴대가’ 같은 어색한 후보도 섞인다. 실무에서는 불용어를 거르거나 검색 로그로 후보를 만든다.",
    contrast:
      "'%휴%' 로 찾아도 후보는 같은 3개지만, 앞부분 일치는 인덱스에서 ‘휴’ 범위 3행만 읽고 가운데 일치는 1,115개를 모두 읽어 1,112개를 버린다. 결과가 같을 때는 읽는 양이 적은 앞부분 일치가 낫다. 상품 1만 건을 직접 ILIKE '휴%' 로 찾는 방식과 달리 단어 사전은 중복 없는 단어만 담아 후보가 겹치지 않는다.",
  },
  {
    task: "'스' 를 입력한 뒤, 이어서 '스마트' 까지 입력해 보자.",
    params: { q: "스" },
    look: "‘실행한 SQL’ 의 $1 이 \"스%\" 에서 \"스마트%\" 로 바뀌어도 후보는 스마트(458) · 스마트폰(317) 그대로다 — 입력한 단어 ‘스마트’ 자신도 후보에 든다.",
    why: "LIKE '스마트%' 는 B-tree(text_pattern_ops)에서 ‘스마트’ 로 시작하는 범위만 읽는다. 장점: 글자를 칠 때마다 실행해도 1ms 안팎으로 빠르다. 대가: 앞부분 일치라 단어 가운데 글자(예: ‘마트’)로는 후보가 0개다. 가운데 일치는 pg_trgm(03장)의 몫이다.",
    contrast:
      "'마트' 를 앞부분 일치로 찾으면 0개, 가운데 일치 '%마트%' 로 찾으면 스마트·스마트폰 2개다. 또 '스' 를 가운데 일치로 찾으면 마우스가 함께 나온다. 앞부분 일치는 입력 중인 단어를 이어서 완성하는 데 낫고, 사용자가 단어 뒷부분만 기억할 때는 가운데 일치가 낫다(대신 인덱스가 text_pattern_ops B-tree 가 아니라 trgm GIN 이어야 한다).",
  },
  {
    task: "'무' 를 입력해 보자.",
    params: { q: "무" },
    look: "후보는 무선(494) 하나뿐이다. 494 는 패싯 화면에서 ‘무선’ 을 검색했을 때의 전체 건수와 같다.",
    why: "ndoc 는 그 단어가 들어 있는 문서(상품) 수다. 장점: 후보 옆에 ‘고르면 몇 건 나오는지’ 를 미리 보여 줄 수 있다. 대가: 미리 계산해 둔 값이라 products 를 고친 뒤에는 REFRESH MATERIALIZED VIEW product_terms 를 다시 실행해야 맞는다.",
    contrast:
      "MATERIALIZED VIEW 없이 입력마다 ts_stat('SELECT search_vector FROM products') 를 바로 실행하면 상품 1만 건의 단어를 매번 세어 약 8.5ms 가 걸린다. 미리 저장한 product_terms + 인덱스는 약 0.1ms 다. 바로 세는 쪽은 늘 최신 건수라는 점이 낫고, 저장해 둔 쪽은 글자마다 부르는 자동완성에 충분히 빠르다는 점이 낫다.",
  },
];

// 미션별 비교표 — 07장 SQL 실행 후 psql 의 EXPLAIN ANALYZE 로 잰 값.
// 단어 1,115개짜리 사전이라 LIKE 두 방식의 시간은 둘 다 0.1ms 안팎으로 잡음 수준이어서 읽은 행 수만 적는다

const MISSION_COMPARE: Record<string, { approach: string; words: string; read: string; time?: string }[]> = {
  가: [
    { approach: "앞부분 일치 LIKE '가%' (B-tree 인덱스)", words: "5개", read: "Index Scan 5행" },
    { approach: "가운데 일치 LIKE '%가%'", words: "8개 (배터리가·휴대가·요가매트 포함)", read: "Seq Scan 1,115행" },
  ],
  휴: [
    { approach: "앞부분 일치 LIKE '휴%' (B-tree 인덱스)", words: "3개", read: "Index Scan 3행" },
    { approach: "가운데 일치 LIKE '%휴%'", words: "3개 (같음)", read: "Seq Scan 1,115행" },
  ],
  스: [
    { approach: "앞부분 일치 LIKE '스%' (B-tree 인덱스)", words: "2개", read: "Index Scan 2행" },
    { approach: "가운데 일치 LIKE '%스%'", words: "3개 (마우스 포함)", read: "Seq Scan 1,115행" },
  ],
  무: [
    { approach: "product_terms + 앞부분 일치 인덱스", words: "1개", read: "Index Scan 1행", time: "0.1 ms 안팎" },
    { approach: "가운데 일치 LIKE '%무%'", words: "2개 (사무실에서 포함)", read: "Seq Scan 1,115행" },
    { approach: "입력마다 ts_stat 직접 실행", words: "1개", read: "상품 1만 건의 단어 전체", time: "8.5 ms 안팎" },
  ],
};

const compareCell = "border border-zinc-400 px-2 py-1 text-left align-top";

function MissionCompare({ prefix }: { prefix: string }) {
  const rows = MISSION_COMPARE[prefix];
  if (!rows) return null;
  return (
    <div className="space-y-1">
      <p>
        <strong>같은 입력을 방식별로 실행하면</strong> (07장 SQL 실행 후 psql 로 잰 값)
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" data-testid="mission-compare">
          <thead>
            <tr>
              <th className={compareCell}>방식</th>
              <th className={compareCell}>후보</th>
              <th className={compareCell}>읽은 행</th>
              <th className={compareCell}>시간</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={row.approach} className={i === 0 ? "bg-blue-50 font-medium dark:bg-blue-950" : ""}>
                <td className={compareCell}>{row.approach}</td>
                <td className={compareCell}>{row.words}</td>
                <td className={compareCell}>{row.read}</td>
                <td className={compareCell}>{row.time ?? "0.1 ms 안팎 (차이 작음)"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const EXAMPLE_PLAN = `Limit  (actual time=0.090..0.092 rows=5.00 loops=1)
  ->  Sort  (actual time=0.090..0.090 rows=5.00 loops=1)
        Sort Key: ndoc DESC, word
        ->  Index Scan using product_terms_word_prefix_idx on product_terms  (actual time=0.020..0.021 rows=5.00 loops=1)
              Index Cond: ((word ~>=~ '가'::text) AND (word ~<~ '각'::text))
              Filter: (word ~~ '가%'::text)
Execution Time: 0.114 ms`;

const CONCEPT: ConceptBlock = {
  title: "개념 — 앞부분 일치 B-tree · ndoc 정렬 · REFRESH",
  summary:
    "후보 사전 product_terms 는 상품의 단어와 ndoc 를 미리 모아 둔 MATERIALIZED VIEW 이고, word 에 text_pattern_ops B-tree 인덱스가 있다.",
  detail: "아래는 07장 SQL 실행 후 '가' 로 확인한 EXPLAIN 예시다. Index Cond 의 범위(가 이상 각 미만)가 앞부분 일치를 인덱스로 처리한 흔적이다.",
  body: <Code>{EXAMPLE_PLAN}</Code>,
  more: (
    <>
      <section className="space-y-2">
        <h3 className="font-semibold">왜 text_pattern_ops 인가</h3>
        <p>
          보통 B-tree 는 DB 의 정렬 규칙(collation)대로 문자열을 비교한다. 정렬 규칙에 따라서는 LIKE 앞부분 일치를 범위
          조건으로 바꿀 수 없어서, 글자 코드 순으로 비교하는 text_pattern_ops 로 인덱스를 만든다. 그러면 LIKE
          &lsquo;가%&rsquo; 가 &lsquo;가 이상, 각 미만&rsquo; 범위 읽기가 된다.
        </p>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">왜 ndoc 순인가</h3>
        <p>
          ndoc 는 ts_stat 이 센 &lsquo;그 단어가 들어 있는 문서 수&rsquo; 다. 인덱스는 범위만 찾고, 정렬(Sort Key: ndoc
          DESC)은 찾은 몇 행에 대해서만 한다. 후보가 적어 정렬 비용이 작다.
        </p>
      </section>
      <section className="space-y-2">
        <h3 className="font-semibold">왜 REFRESH 가 필요한가</h3>
        <p>
          ts_stat 은 매번 상품 1만 건의 단어를 모두 세므로 입력마다 실행하기엔 느리다. 그래서 결과를 MATERIALIZED VIEW 로
          저장해 두었다. 저장한 결과라 products 가 바뀌어도 저절로 갱신되지 않는다 — 상품을 고친 뒤에는{" "}
          <code className="font-mono">REFRESH MATERIALIZED VIEW product_terms;</code> 를 실행한다 (실무에서는 야간 배치 등으로
          주기적으로).
        </p>
      </section>
    </>
  ),
};

async function Autocomplete({ searchParams }: { searchParams: PageProps<"/features/autocomplete">["searchParams"] }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const q = first(params.q).trim().slice(0, MAX_QUERY_LENGTH);
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);

  let status: FeaturesStatus | null = null;
  let error = "";
  try {
    status = await getFeaturesStatus();
  } catch (e) {
    error = String(e);
  }

  return (
    <div className="space-y-8">
      <ViewTabs pathname={PATH} view={view} />
      {error && <ErrorBox message={error} />}
      {status && !status.ready && <SetupNotice status={status} />}
      {!free && (
        <MissionCard
          missions={MISSIONS}
          current={missionNumber}
          params={{ q }}
          href={(query) => ({ pathname: PATH, query })}
          doneExtra={<MissionCompare prefix={q} />}
        />
      )}
      {/* 미션 [실행하기] 로 q 가 바뀌면 key 로 다시 만들어 검색어 칸을 새 값으로 채운다 */}
      <SuggestBox key={q} initialQuery={q} maxLength={MAX_QUERY_LENGTH} compact={free} concept={CONCEPT} />
    </div>
  );
}

export default function AutocompletePage({ searchParams }: PageProps<"/features/autocomplete">) {
  return (
    <FeaturePage title="자동완성 (07장 7-1)">
      <Autocomplete searchParams={searchParams} />
    </FeaturePage>
  );
}
