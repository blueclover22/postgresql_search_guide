import Link from "next/link";
import { connection } from "next/server";
import { LearnBlock } from "@/app/_learn/learn-block";
import { MissionCard, parseMission, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";
import {
  compareSynonyms,
  getFeaturesStatus,
  MAX_QUERY_LENGTH,
  searchWithTypo,
  type FeaturesStatus,
  type SynonymResult,
  type TypoResult,
} from "@/lib/features";
import { button, cell, Code, ErrorBox, FeaturePage, field, first, Hidden, link, note, Params, ResultTable, SetupNotice } from "../_shared";

const PATH = "/features/typo";

// 미션. 건수·후보는 샘플 데이터(db/init) + 07장 SQL 기준으로 확인한 값이다
const MISSIONS: Mission[] = [
  {
    task: "오타 '노트븍' 을 검색해 보자.",
    params: { q: "노트븍" },
    look: "‘검색 결과’ 가 0건이고 바로 아래에 ‘혹시 노트북?’ 링크가 나온다. ‘오타 후보’ 표에서 노트북의 distance 1, sim 0.33 을 확인하자.",
    why: "levenshtein 은 몇 글자를 고치면 같아지는지(븍→북, 1번), similarity 는 3글자 조각이 겹치는 비율이다. 장점: 0건 화면에서 끝나지 않고 고칠 방향을 준다. 대가: 0건일 때 후보 쿼리를 한 번 더 실행하고, 후보가 사용자의 뜻이라는 보장이 없어 자동으로 바꾸지 않고 ‘혹시’ 로 묻는다.",
    contrast:
      "그냥 FTS 는 0건에서 끝나고, 동의어 사전(ko_search)도 오타는 모르므로 0건이다. playground 의 pg_trgm(상품, 문턱값 0.5)은 오타 그대로 333건을 바로 찾지만 상품 1만 건을 Seq Scan 해 약 85ms 가 걸린다. 오타 제안은 FTS 1번 + 단어 1,115개짜리 사전 조회라 몇 ms 안에 끝나는 점이 낫고, 클릭 한 번이 더 필요한 점은 pg_trgm 보다 못하다.",
  },
  {
    task: "제안을 따라 '노트북' 으로 다시 검색해 보자 (‘혹시 노트북?’ 링크를 눌러도 같다).",
    params: { q: "노트북" },
    look: "‘검색 결과’ 의 name 열에 ‘슬림 노트북 A-119’ 같은 노트북 상품이 나오고(333건), 결과가 있으니 오타 후보 칸은 나오지 않는다.",
    why: "후보는 결과가 0건일 때만 찾는다. 장점: 결과가 있는 대부분의 검색에는 추가 비용이 없다. 대가: 오타가 우연히 다른 진짜 단어와 같아 결과가 몇 건이라도 나오면 교정을 제안하지 못한다.",
    contrast:
      "같은 ‘노트북’ 도 simple 은 333건, 동의어 사전이 있는 ko_search 는 랩탑 상품까지 합쳐 669건이다. simple 은 입력한 단어 그대로라 결과가 예측 가능한 점이 낫고, ko_search 는 다른 이름으로 등록된 같은 상품을 놓치지 않는 점이 낫다.",
  },
  {
    task: "또 다른 오타 '이어펀' 을 검색해 보자.",
    params: { q: "이어펀" },
    look: "‘혹시 이어폰?’ 이 나온다. playground 의 pg_trgm 은 오타 그대로 이어폰 상품을 바로 찾았지만, 여기서는 고친 단어를 제안한다.",
    why: "후보 사전(product_terms, 단어 1,115개)에서만 비슷한 단어를 찾는다. 장점: 상품 1만 건이 아니라 작은 단어 목록을 뒤지므로 가볍고, 고친 뒤에는 빠른 FTS + GIN 검색을 그대로 쓴다. 대가: 사용자가 링크를 한 번 더 눌러야 결과를 본다.",
    contrast:
      "그냥 FTS 는 0건이고, playground 의 pg_trgm(상품)은 오타 그대로 343건(= 이어폰 343건)을 찾지만 Seq Scan 이라 약 85ms 가 걸린다. 제안 방식은 빠르고 ‘이어폰’ 이라는 맞는 단어를 사용자에게 알려 주는 점이 낫고, 한 번에 결과를 보여 주지 못하는 점은 pg_trgm 보다 못하다.",
  },
  {
    task: "동의어: '랩탑' 을 검색해 보자.",
    params: { q: "랩탑" },
    look: "‘동의어 비교’ 에서 simple 336건, ko_search 669건. ko_search 결과에는 ‘슬림 노트북 A-119’ 처럼 이름에 랩탑이 없는 노트북 상품이 섞여 있다.",
    why: "ko_synonym 사전이 색인할 때와 검색할 때 모두 ‘랩탑’ 을 ‘노트북’ 으로 바꿔 같은 단어로 맞춘다 (랩탑 336 + 노트북 333 = 669). 장점: 사용자가 어느 말을 써도 같은 상품에 닿는다. 대가: 사전은 사람이 관리해야 하고, 사전을 바꾸면 색인(search_vector_syn)을 다시 만들어야 한다.",
    contrast:
      "simple(동의어 없음)은 336건으로 이름에 ‘랩탑’ 이 든 상품만 찾는다. ko_search 는 669건으로 노트북 333건을 더한다. 오타 제안은 이 경우 나오지 않는다 — 랩탑은 오타가 아니라 결과가 있는 진짜 단어이기 때문이다. 오타 교정과 동의어는 서로 다른 문제를 푼다.",
  },
  {
    task: "동의어: '휴대폰' 을 검색해 보자.",
    params: { q: "휴대폰" },
    look: "‘동의어 비교’ 에서 simple 338건, ko_search 655건. ko_search 결과 표 20건 중 13건이 ‘클래식 스마트폰 P-436’ 같은 스마트폰 상품이다 (이름에 휴대폰이 든 상품은 7건).",
    why: "사전이 휴대폰과 스마트폰을 한 단어로 묶었다. 장점: 결과를 놓치지 않는다. 대가: 뜻이 완전히 같지 않은 말을 묶으면 원하지 않는 상품까지 섞인다 — 사전에는 꼭 필요한 쌍만 넣는다. (헤드폰도 같은 방식으로 이어폰과 묶여 683건)",
    contrast:
      "simple 은 338건으로 휴대폰 상품만, ko_search 는 655건으로 스마트폰 317건을 더한다. 놓치지 않는 쪽은 ko_search 가 낫고, ‘휴대폰’ 이라고 쓴 상품만 정확히 보고 싶을 때는 simple 이 낫다. 같은 사이트에서도 검색창은 ko_search, 관리자 정확 조회는 simple 처럼 나눠 쓸 수 있다.",
  },
];

function total(rows: Record<string, unknown>[]): number {
  return rows.length > 0 ? Number(rows[0].total) : 0;
}

const DISPLAY_COLUMNS = ["id", "name", "brand", "price"];

function SearchForm({ q, keep }: { q: string; keep: Record<string, string> }) {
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

function SynonymCompare({ result }: { result: SynonymResult }) {
  const runs = [
    { name: "simple", column: "search_vector", run: result.simple },
    { name: "ko_search", column: "search_vector_syn", run: result.ko_search },
  ];
  return (
    <>
      <div className="overflow-x-auto">
        <table className="w-full max-w-2xl border-collapse text-sm" data-testid="synonym-compare">
          <thead>
            <tr>
              <th className={cell}>설정</th>
              <th className={cell}>검색 컬럼</th>
              <th className={cell}>건수</th>
              <th className={cell}>실행 시간</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.name}>
                <td className={`${cell} font-mono`}>{r.name}</td>
                <td className={`${cell} font-mono`}>{r.column}</td>
                <td className={cell}>
                  <strong>{r.run.total}</strong>건
                </td>
                <td className={cell}>{r.run.result.elapsedMs.toFixed(1)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {runs.map((r) => (
          <div key={r.name} className="min-w-0 space-y-2">
            <h3 className="font-mono text-sm font-semibold">{r.name} (최대 20건)</h3>
            <ResultTable columns={DISPLAY_COLUMNS} rows={r.run.result.rows} />
          </div>
        ))}
      </div>
    </>
  );
}

// 미션 카드 안의 비교표: 같은 검색어를 방식별로 실행한 결과 (이 화면에서 이미 실행한 값만 쓴다)
function MissionCompare({ typo, synonyms }: { typo: TypoResult; synonyms: SynonymResult }) {
  const candidate = typo.candidates?.rows[0];
  const rows = [
    { approach: "FTS simple (입력 그대로)", result: `${total(typo.search.rows)}건 · ${typo.search.elapsedMs.toFixed(1)} ms` },
    {
      approach: "오타 제안 (0건일 때만)",
      result: !typo.candidates
        ? "실행 안 함 (결과가 있음)"
        : candidate
          ? `혹시 ${String(candidate.word)}? (distance ${String(candidate.distance)}, sim ${String(candidate.sim)}) · ${typo.candidates.elapsedMs.toFixed(1)} ms`
          : "후보 없음",
    },
    {
      approach: "동의어 사전 ko_search",
      result: `${synonyms.ko_search.total}건 · ${synonyms.ko_search.result.elapsedMs.toFixed(1)} ms`,
    },
  ];
  return (
    <div className="space-y-1">
      <p>
        <strong>같은 검색어를 방식별로 실행하면</strong>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" data-testid="mission-compare">
          <thead>
            <tr>
              <th className={cell}>방식</th>
              <th className={cell}>결과</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.approach}>
                <td className={cell}>{row.approach}</td>
                <td className={cell}>{row.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function Typo({ searchParams }: { searchParams: PageProps<"/features/typo">["searchParams"] }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const q = first(params.q).trim();
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);
  const keep: Record<string, string> = free ? { view: "free" } : { m: String(missionNumber) };

  const validQuery = q.length > 0 && q.length <= MAX_QUERY_LENGTH;
  let error = "";
  let status: FeaturesStatus | null = null;
  let typo: TypoResult | null = null;
  let synonyms: SynonymResult | null = null;
  try {
    status = await getFeaturesStatus();
    if (status.ready && validQuery) {
      typo = await searchWithTypo(q);
      synonyms = await compareSynonyms(q);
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
          params={{ q }}
          href={(query) => ({ pathname: PATH, query })}
          doneExtra={typo && synonyms && <MissionCompare typo={typo} synonyms={synonyms} />}
        />
      )}
      <SearchForm key={q} q={q} keep={keep} />
      {ready && q.length === 0 && (
        <p className="text-sm">검색어를 입력하자. 오타(노트븍)나 동의어(랩탑)를 넣어 보면 차이가 잘 보인다.</p>
      )}
      {ready && q.length > MAX_QUERY_LENGTH && <p className="text-sm">검색어는 {MAX_QUERY_LENGTH}자 이하로 입력하세요.</p>}
      {error && <ErrorBox message={error} />}

      {typo && (
        <LearnBlock
          number={next()}
          title="검색 결과 — FTS (simple)"
          summary="search_vector 에서 단어가 정확히 같은 상품을 찾는다. 오타가 있으면 0건이다."
          detail="0건이면 후보 사전(product_terms)에서 비슷한 단어를 찾아 ‘혹시 ○○?’ 로 제안한다. 누르면 그 단어로 다시 검색한다."
          compact={free}
        >
          <p className="text-sm">
            결과 <strong data-testid="typo-total">{total(typo.search.rows)}</strong>건 (표는 최대 20건) · 실행 시간{" "}
            <strong>{typo.search.elapsedMs.toFixed(1)} ms</strong>
          </p>
          {typo.candidates &&
            (typo.candidates.rows.length > 0 ? (
              <p className={note} data-testid="did-you-mean">
                혹시{" "}
                {typo.candidates.rows.map((row, i) => (
                  <span key={String(row.word)}>
                    {i > 0 && ", "}
                    <Link href={{ pathname: PATH, query: { q: String(row.word), ...keep } }} className={`${link} font-semibold`}>
                      {String(row.word)}
                    </Link>
                  </span>
                ))}
                ?
              </p>
            ) : (
              <p className={note}>결과가 없고, 편집 거리 2 이하인 비슷한 단어도 후보 사전에 없다.</p>
            ))}
          {typo.search.rows.length > 0 && <ResultTable columns={DISPLAY_COLUMNS} rows={typo.search.rows} />}
        </LearnBlock>
      )}

      {typo?.candidates && (
        <LearnBlock
          number={next()}
          title="오타 후보"
          summary="% 연산자(trgm 유사도 0.3 이상)로 trgm GIN 인덱스에서 후보를 거르고, 편집 거리(levenshtein) 2 이하만 남긴다."
          detail="정렬은 distance(고칠 글자 수) 작은 순 → sim(유사도) 큰 순 → ndoc(상품 수) 큰 순이다."
          compact={free}
          more={
            <>
              <p>
                levenshtein(a, b) 는 fuzzystrmatch 확장의 함수로, 글자 하나를 넣기·빼기·바꾸기를 몇 번 해야 a 가 b 가 되는지
                센다. 인덱스를 쓸 수 없어 단독으로는 모든 단어와 계산해야 한다.
              </p>
              <p>
                similarity 는 pg_trgm 의 3글자 조각 겹침 비율(0~1)이고 % 연산자는 GIN 인덱스를 쓴다. 그래서 % 로 먼저
                후보를 좁힌 뒤 levenshtein 으로 거른다. 한국어 3글자 단어는 조각이 적어 한 글자만 틀려도 sim 이 0.33 처럼
                문턱값(0.3) 가까이 떨어진다 — 오타가 두 글자면 후보가 안 나올 수 있다.
              </p>
            </>
          }
        >
          <ResultTable columns={typo.candidates.columns} rows={typo.candidates.rows} testId="typo-candidates" />
          <Code>{typo.candidates.sql}</Code>
          <Params params={typo.candidates.params} />
        </LearnBlock>
      )}

      {synonyms && (
        <LearnBlock
          number={next()}
          title="동의어 비교 — simple vs ko_search"
          summary="같은 검색어를 동의어 사전이 없는 simple 과 사전이 있는 ko_search 로 실행해 건수를 나란히 본다."
          detail="ko_search 는 랩탑→노트북, 휴대폰→스마트폰, 헤드폰→이어폰 으로 바꾼다. 색인(search_vector_syn)과 검색어 양쪽에 같은 사전을 쓴다."
          compact={free}
          more={
            <>
              <p>
                ko_search 는 simple 을 복사한 텍스트 검색 설정에 synonym 사전(ko_syn)을 먼저 끼운 것이다. 사전 파일
                ko_synonym.syn 은 이미지 안의 tsearch_data 폴더에 있다.
              </p>
              <p>
                색인에는 바뀐 단어(노트북)가 저장된다. 그래서 사전 파일을 고치면 이미지를 다시 빌드하고 search_vector_syn
                컬럼을 다시 만들어야 새 사전이 반영된다 (07장 SQL 을 다시 실행).
              </p>
              <Code>{synonyms.ko_search.result.sql}</Code>
              <Params params={synonyms.ko_search.result.params} />
            </>
          }
        >
          <SynonymCompare result={synonyms} />
        </LearnBlock>
      )}

      {typo && (
        <LearnBlock
          number={next()}
          title="실행한 SQL — 검색"
          summary={
            <>
              <code className="font-mono">$1</code> 은 검색어 자리다 — 입력값을 SQL 문자열에 이어 붙이지 않고 따로 보낸다.
            </>
          }
          detail="모든 쿼리는 읽기 전용 트랜잭션(BEGIN READ ONLY ... ROLLBACK) 안에서 실행한다. total 은 LIMIT 전 전체 건수(count(*) OVER ())다."
          compact={free}
        >
          <Code>{typo.search.sql}</Code>
          <Params params={typo.search.params} />
        </LearnBlock>
      )}
    </div>
  );
}

export default function TypoPage({ searchParams }: PageProps<"/features/typo">) {
  return (
    <FeaturePage title="오타 교정 · 동의어 (07장 7-2 · 7-3)">
      <Typo searchParams={searchParams} />
    </FeaturePage>
  );
}
