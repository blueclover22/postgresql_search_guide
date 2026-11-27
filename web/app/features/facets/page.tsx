import Link from "next/link";
import { connection } from "next/server";
import { LearnBlock } from "@/app/_learn/learn-block";
import { MissionCard, parseMission, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";
import { getFeaturesStatus, MAX_QUERY_LENGTH, searchWithFacets, type FacetResult, type FeaturesStatus, type FeatureResult } from "@/lib/features";
import { button, cell, Code, ErrorBox, FeaturePage, field, first, Hidden, link, Params, ResultTable, SetupNotice } from "../_shared";

const PATH = "/features/facets";

// 미션. 건수는 샘플 데이터(db/init) + 07장 SQL 기준으로 확인한 값이다
const MISSIONS: Mission[] = [
  {
    task: "'무선' 을 검색해 보자.",
    params: { q: "무선" },
    look: "‘패싯 건수’ 의 카테고리 목록 — 전자기기 170 · 아웃도어 95 · 건강 85 · 주방 85 · 패션 59. 모두 더하면 결과 전체 494건이 된다.",
    why: "같은 검색 조건으로 GROUP BY category 를 실행해 센다. 장점: 결과를 넘겨 보기 전에 어디에 몇 건 있는지 알려 준다. 대가: 결과 쿼리와 별도로 패싯마다 집계 쿼리가 한 번씩 더 돈다 (여기서는 결과 1 + 카테고리 1 + 브랜드 1 = 3번).",
    contrast:
      "카테고리마다 WHERE category = … 로 count(*) 를 따로 실행하면 카테고리 5번 + 브랜드 10번 = 15번이 필요하다. GROUP BY 는 패싯 하나당 1번이라 쿼리 수가 적은 점이 낫다. 화면에 보이는 20건만 세면 쿼리는 필요 없지만 494건 중 20건만 센 틀린 건수가 된다.",
  },
  {
    task: "카테고리 '전자기기' 를 눌러 필터를 걸어 보자.",
    params: { q: "무선", category: "전자기기" },
    look: "결과가 170건으로 좁혀진다. 그런데 카테고리 건수는 그대로(아웃도어 95 …)이고, 브랜드 건수만 하늘상사 24 · 한빛 23 · 별빛 20 … 으로 바뀐다.",
    why: "패싯 건수는 자기 자신의 필터는 빼고 센다. 장점: 전자기기를 골라도 다른 카테고리 건수가 남아 있어 바로 바꿔 고를 수 있다. 대가: 패싯마다 WHERE 조건이 달라 쿼리를 하나로 합칠 수 없다.",
    contrast:
      "필터를 건 결과(170건)로 카테고리를 그대로 세면 ‘전자기기 170’ 하나만 남아 다른 카테고리로 바꿀 수 없다. 자기 필터를 뺀 집계는 패싯마다 쿼리가 달라지는 대가가 있지만, 다른 선택지와 그 건수를 남겨 두는 점이 낫다.",
  },
  {
    task: "이어서 브랜드 '하늘상사' 를 눌러 필터를 겹쳐 보자.",
    params: { q: "무선", category: "전자기기", brand: "하늘상사" },
    look: "결과 24건 = 브랜드 목록에 보이던 하늘상사 24. 이번에는 카테고리 건수가 하늘상사 상품만 센 값(전자기기 24 · 주방 7 · 건강 5 · 패션 4 · 아웃도어 4)으로 바뀐다.",
    why: "두 필터는 AND 로 결합된다. 장점: 필터를 겹칠수록 원하는 상품만 남는다. 대가: 겹칠수록 0건이 되기 쉽다 — 건수를 미리 보여 주는 패싯이 바로 그 막다른 클릭을 막아 준다.",
    contrast:
      "필터 없이 ‘무선’ 494건을 넘겨 보면 20건씩 25페이지다. 패싯 두 번으로 24건(2페이지)이 됐다. 검색어를 ‘무선 하늘상사’ 로 늘리면 0건이다 — search_vector 는 name·description 만 담아 brand 컬럼을 모른다. 패싯은 값이 정해진 컬럼(category·brand)을 정확히 거르는 점이 낫고, 대신 거를 컬럼마다 집계 쿼리가 하나씩 는다.",
  },
  {
    task: "'무선' 에 카테고리 '주방' 필터를 걸고 EXPLAIN 을 보자.",
    params: { q: "무선", category: "주방" },
    look: "‘EXPLAIN’ 의 Bitmap Index Scan on products_search_category_idx — Index Cond 에 search_vector @@ '무선' 과 category = '주방' 이 함께 들어 있다 (결과 85건).",
    why: "btree_gin 확장으로 (search_vector, category) 를 한 GIN 인덱스에 묶었다. 장점: 단어와 카테고리 조건을 인덱스 한 번에 거른다. 대가: 인덱스가 하나 더 늘어 쓰기가 느려지고, 상품 1만 건에서는 체감 차이가 작다 (효과는 데이터가 클수록 커진다).",
    contrast:
      "브랜드 필터(하늘상사)만 걸면 brand 는 이 인덱스에 없어서 인덱스로 ‘무선’ 을 찾은 뒤 Filter: (brand = '하늘상사') 로 한 행씩 거른다. 카테고리는 인덱스 안에서, 브랜드는 인덱스 밖에서 거르는 차이다. 자주 거르는 컬럼만 인덱스에 넣는 것이 쓰기 비용과의 균형이다.",
  },
];

type Filter = { category: string | null; brand: string | null };

const DISPLAY_COLUMNS = ["id", "name", "category", "brand", "price"];

function SearchForm({ q, keep }: { q: string; keep: Record<string, string> }) {
  // 새 검색어로 검색하면 필터는 풀린다 (category·brand 는 hidden 으로 싣지 않는다)
  return (
    <form action={PATH} method="get" className="flex flex-wrap items-start gap-3">
      <Hidden keep={keep} />
      <label className="flex flex-col gap-1 text-sm">
        검색어
        <input name="q" defaultValue={q} maxLength={MAX_QUERY_LENGTH} className={`${field} w-64`} />
      </label>
      <button type="submit" className={button}>
        검색
      </button>
    </form>
  );
}

function FacetList({
  title,
  facet,
  name,
  selected,
  href,
}: {
  title: string;
  facet: FeatureResult;
  name: "category" | "brand";
  selected: string | null;
  href: (value: string) => { pathname: string; query: Record<string, string> };
}) {
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <table className="w-full border-collapse text-sm" data-testid={`facet-${name}`}>
        <tbody>
          {facet.rows.map((row) => {
            const value = String(row[name]);
            const active = value === selected;
            return (
              <tr key={value} className={active ? "bg-blue-50 dark:bg-blue-950" : undefined}>
                <td className={cell}>
                  {active ? (
                    <strong>{value} (선택됨)</strong>
                  ) : (
                    <Link href={href(value)} className={link}>
                      {value}
                    </Link>
                  )}
                </td>
                <td className={cell}>{String(row.count)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// 미션 카드 안의 비교표: 이번에 실행한 쿼리 수·시간과, 패싯 값마다 따로 셌을 때의 쿼리 수
function MissionCompare({ result }: { result: FacetResult }) {
  const separate = result.categories.rows.length + result.brands.rows.length;
  const grouped = result.categories.elapsedMs + result.brands.elapsedMs;
  return (
    <div className="space-y-1">
      <p>
        <strong>패싯 건수를 세는 방법별로 보면</strong>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" data-testid="mission-compare">
          <thead>
            <tr>
              <th className={cell}>방법</th>
              <th className={cell}>집계 쿼리 수</th>
              <th className={cell}>시간</th>
            </tr>
          </thead>
          <tbody>
            <tr className="bg-blue-50 font-medium dark:bg-blue-950">
              <td className={cell}>패싯마다 GROUP BY 1번 (이 화면)</td>
              <td className={cell}>2번</td>
              <td className={cell}>{grouped.toFixed(1)} ms (카테고리 + 브랜드)</td>
            </tr>
            <tr>
              <td className={cell}>값마다 count(*) 따로</td>
              <td className={cell}>
                {separate}번 (카테고리 {result.categories.rows.length} + 브랜드 {result.brands.rows.length})
              </td>
              <td className={cell}>쿼리 수만큼 늘어난다</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Facets({ searchParams }: { searchParams: PageProps<"/features/facets">["searchParams"] }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const q = first(params.q).trim();
  // 필터 값은 화이트리스트 없이 $n 으로 바인딩한다 (없는 값이면 0건). 빈 값은 필터 없음
  const filter: Filter = { category: first(params.category) || null, brand: first(params.brand) || null };
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);
  const keep: Record<string, string> = free ? { view: "free" } : { m: String(missionNumber) };
  const current: Record<string, string> = {
    q,
    ...(filter.category ? { category: filter.category } : {}),
    ...(filter.brand ? { brand: filter.brand } : {}),
  };
  const facetHref = (change: Record<string, string>) => ({ pathname: PATH, query: { ...current, ...change, ...keep } });

  const validQuery = q.length > 0 && q.length <= MAX_QUERY_LENGTH;
  let error = "";
  let status: FeaturesStatus | null = null;
  let result: FacetResult | null = null;
  try {
    status = await getFeaturesStatus();
    if (status.ready && validQuery) {
      result = await searchWithFacets(q, filter.category, filter.brand);
    }
  } catch (e) {
    error = String(e);
  }
  const ready = status?.ready ?? false;

  const total = result && result.results.rows.length > 0 ? Number(result.results.rows[0].total) : 0;
  const filtered = filter.category !== null || filter.brand !== null;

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
          doneExtra={result && <MissionCompare result={result} />}
        />
      )}
      <SearchForm key={q} q={q} keep={keep} />
      {ready && q.length === 0 && <p className="text-sm">검색어를 입력하자. 예: 무선, 스마트, 휴대용</p>}
      {ready && q.length > MAX_QUERY_LENGTH && <p className="text-sm">검색어는 {MAX_QUERY_LENGTH}자 이하로 입력하세요.</p>}
      {error && <ErrorBox message={error} />}

      {result && (
        <>
          <LearnBlock
            number={next()}
            title="패싯 건수 — 카테고리 · 브랜드"
            summary="검색 결과를 카테고리별·브랜드별로 센 건수다. 이름을 누르면 그 값으로 필터를 건다."
            detail="각 패싯은 자기 자신의 필터는 빼고 센다 — 카테고리 건수에는 브랜드 필터만, 브랜드 건수에는 카테고리 필터만 적용한다."
            compact={free}
          >
            <p className="text-sm">
              필터: 카테고리 <strong>{filter.category ?? "전체"}</strong> · 브랜드 <strong>{filter.brand ?? "전체"}</strong>
              {filtered && (
                <>
                  {" "}
                  ·{" "}
                  <Link href={{ pathname: PATH, query: { q, ...keep } }} className={link}>
                    필터 해제
                  </Link>
                </>
              )}
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <FacetList
                title="카테고리"
                facet={result.categories}
                name="category"
                selected={filter.category}
                href={(value) => facetHref({ category: value })}
              />
              <FacetList
                title="브랜드"
                facet={result.brands}
                name="brand"
                selected={filter.brand}
                href={(value) => facetHref({ brand: value })}
              />
            </div>
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="검색 결과"
            summary="검색어와 고른 필터를 AND 로 결합한 결과다. id 순으로 최대 20건을 보여 준다."
            compact={free}
          >
            <p className="text-sm">
              결과 <strong data-testid="facet-total">{total}</strong>건 (표는 최대 20건) · 실행 시간{" "}
              <strong>{result.results.elapsedMs.toFixed(1)} ms</strong>
            </p>
            <ResultTable columns={DISPLAY_COLUMNS} rows={result.results.rows} />
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="실행한 SQL — 결과 1 + 패싯 2"
            summary={
              <>
                필터를 고르지 않았으면 <code className="font-mono">$2</code>·<code className="font-mono">$3</code> 이 null 이고,
                <code className="font-mono"> $2::text IS NULL OR …</code> 조건이 통째로 참이 된다.
              </>
            }
            detail="필터 값도 SQL 에 이어 붙이지 않고 $n 으로 보낸다. 없는 카테고리를 넣으면 0건이 나올 뿐이다."
            compact={free}
            more={
              <>
                <p>카테고리 건수 (브랜드 필터만 적용)</p>
                <Code>{result.categories.sql}</Code>
                <Params params={result.categories.params} />
                <p>브랜드 건수 (카테고리 필터만 적용)</p>
                <Code>{result.brands.sql}</Code>
                <Params params={result.brands.params} />
              </>
            }
          >
            <Code>{result.results.sql}</Code>
            <Params params={result.results.params} />
          </LearnBlock>

          <LearnBlock
            number={next()}
            title="EXPLAIN (ANALYZE, BUFFERS) — 결과 쿼리"
            summary="카테고리 필터를 걸면 (search_vector, category) 복합 GIN 인덱스 products_search_category_idx 가 두 조건을 함께 거른다."
            detail="필터가 없어도 이 인덱스를 search_vector 조건만으로 쓴다. 브랜드는 인덱스에 없어 Filter 줄에서 한 행씩 거른다."
            compact={free}
          >
            <Code>{result.results.plan}</Code>
          </LearnBlock>
        </>
      )}
    </div>
  );
}

export default function FacetsPage({ searchParams }: PageProps<"/features/facets">) {
  return (
    <FeaturePage title="패싯 검색 (07장 7-4)">
      <Facets searchParams={searchParams} />
    </FeaturePage>
  );
}
