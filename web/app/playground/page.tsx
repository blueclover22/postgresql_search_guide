import Link from "next/link";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import {
  getQuery,
  getTableInfo,
  HIGHLIGHT_START,
  HIGHLIGHT_STOP,
  MODE_LABELS,
  MODES,
  runAllModes,
  runSearch,
  TARGET_LABELS,
  TARGETS,
  type Mode,
  type ModeRun,
  type QueryDef,
  type SearchResult,
  type TableInfo,
  type Target,
} from "@/lib/queries";
import { LearnBlock, LearnMore } from "@/app/_learn/learn-block";
import { MissionCard, parseMission, sameParams, type Mission } from "@/app/_learn/mission-card";
import { parseView, ViewTabs } from "@/app/_learn/view-tabs";

const MAX_QUERY_LENGTH = 100;

const cell = "border border-zinc-400 px-2 py-1 text-left align-top";
const selected = "bg-blue-50 dark:bg-blue-950";
const link = "text-blue-600 underline dark:text-blue-400";
const help = "text-xs text-zinc-600 dark:text-zinc-400";

// 방식별 관련 가이드 장
const MODE_GUIDES: Record<Mode, { file: string; label: string }> = {
  ilike: { file: "02-like.html", label: "02장" },
  trgm: { file: "03-trgm.html", label: "03장" },
  fts: { file: "04-fts.html", label: "04장" },
  fts_rank: { file: "05-ranking.html", label: "05장" },
  bigm: { file: "06-korean.html", label: "06장" },
  pgroonga: { file: "06-korean.html", label: "06장" },
};

// 추천 검색어. 건수는 샘플 데이터(db/init) 기준으로 확인한 값이다
const RECOMMENDED: { q: string; mode: Mode; target: Target; point: string }[] = [
  { q: "검색", mode: "fts", target: "articles", point: "단어가 정확히 같은 글만 찾는다 — 11건. 다음 추천어 \"검색은\" 과 비교해 보자." },
  { q: "검색은", mode: "fts", target: "articles", point: "조사가 붙으면 다른 단어 — 2건뿐. simple 설정은 조사를 떼지 않는다 (06장)." },
  { q: "검색", mode: "bigm", target: "articles", point: "줄기만 넣는 부분 일치 — 검색은·검색을·검색엔진까지 28건 (FTS 11건, 화면에는 최대 20건). 한국어 조사 문제를 n-gram 으로 푸는 방법." },
  { q: "검색은", mode: "pgroonga", target: "articles", point: "조사까지 넣으면 PGroonga·pg_bigm 도 2건 — \"검색은\" 이 그대로 있는 글만 찾는다 (n-gram 의 한계). 조사를 떼려면 형태소 분석이 필요하다 (06장)." },
  { q: "검색 OR 노트북", mode: "pgroonga", target: "articles", point: "&@~ 쿼리 문법의 OR — 34건 중 20건을 pgroonga_score 높은 순으로. EXPLAIN 은 Index Scan using articles_pgroonga_idx." },
  { q: "포스트그래스", mode: "trgm", target: "articles", point: "오타 허용 — \"포스트그레스\" 글까지 3건. 전체 방식 비교에서 ILIKE 1건, FTS 0건과 비교." },
  { q: "노트북", mode: "fts", target: "articles", point: "노트북 4건 — 다음 \"랩탑\" 과 겹치는 글이 없다." },
  { q: "랩탑", mode: "fts", target: "articles", point: "랩탑 3건 — 뜻이 같아도 다른 단어로 본다 (동의어 사전 없음)." },
  { q: "postgresql", mode: "ilike", target: "articles", point: "ILIKE 는 대소문자를 무시해 본문의 PostgreSQL 7건을 찾는다 (LIKE 였다면 0건)." },
  { q: "\"전문 검색\"", mode: "fts_rank", target: "articles", point: "큰따옴표 = 구절 검색: 두 단어가 이 순서로 붙어야 한다 ('전문' <-> '검색'). 이 데이터에서는 따옴표 없이도 1건이라 건수는 같다." },
  { q: "무선 이어폰", mode: "fts_rank", target: "products", point: "두 단어가 모두 있는 상품 17건을 ts_rank 순으로, 찾은 단어는 강조. 인덱스가 있으면 Bitmap Index Scan." },
  { q: "이어펀", mode: "trgm", target: "products", point: "오타로 이어폰 상품을 찾지만 Seq Scan — trgm 인덱스는 name 에만 있어 description 과의 OR 조건은 인덱스를 못 탄다." },
  { q: "무선 이어폰", mode: "pgroonga", target: "products", point: "상품에도 06장 SQL 이 PGroonga 인덱스(products_pgroonga_idx)를 만든다 — Index Scan 으로 약 1 ms, score 가 나온다. 인덱스를 지우면 Seq Scan 약 1.7초·score 0." },
];

// 미션. 건수는 샘플 데이터(db/init) 기준으로 확인한 값이다
const MISSIONS: Mission[] = [
  {
    task: "'검색' 을 ILIKE 로 글(articles)에서 검색해 보자.",
    params: { q: "검색", mode: "ilike", target: "articles" },
    look: "① 결과의 body 를 훑어보자. '검색' 이 단어로 쓰인 글뿐 아니라 '검색은'·'검색을'(12건), '검색엔진'(4건)처럼 다른 말과 붙은 글까지 모두 나온다 (실제 28건, 표는 20건까지).",
    why: "ILIKE 는 '%검색%' 글자 패턴이라 글자만 들어 있으면 찾는다. 장점: 빠뜨리는 글이 거의 없다. 대가: 순서가 id 순이라 중요한 글이 위로 오지 않고, ③ EXPLAIN 처럼 표 전체를 훑는다(Seq Scan).",
    contrast:
      "ILIKE·pg_trgm·pg_bigm·PGroonga 는 모두 20건(상한)으로 넓게 찾고, FTS·FTS+순위만 11건이다. ILIKE 의 강점은 확장·인덱스 준비 없이 바로 쓸 수 있다는 것이다. 같은 넓이로 찾으면서 인덱스와 score 정렬까지 되는 방식은 pg_bigm·PGroonga 이고, 단어로 쓰인 글만 정확히 고르려면 FTS 를 쓴다.",
  },
  {
    task: "같은 '검색' 을 FTS 로 검색해 보자.",
    params: { q: "검색", mode: "fts", target: "articles" },
    look: "11건 — '검색' 이 띄어쓰기로 떨어진 하나의 단어로 쓰인 글만 남는다. 빠진 글은 '검색은'·'검색엔진' 처럼 붙여 쓴 글이다.",
    why: "FTS 는 글을 단어 목록(tsvector)으로 바꿔 단어끼리 비교한다. 장점: 단어 단위라 엉뚱한 일치가 없고, GIN 인덱스와 순위(ts_rank, 05장)를 쓸 수 있다. 대가: 한국어는 조사가 단어에 붙어 있어 같은 뜻의 글을 놓친다 — 다음 미션에서 확인한다.",
    contrast:
      "넓게 찾는 4방식(ILIKE·pg_trgm·pg_bigm·PGroonga, 20건 이상)과 달리 '검색' 이 단어로 쓰인 11건만 고른다. 잡음이 가장 적은 것이 FTS 의 효과다. FTS+순위는 같은 11건을 제목 가중치 순으로 정렬해 준다. 대신 조사가 붙은 글은 pg_bigm·PGroonga 처럼 부분 일치로 찾는 방식만 찾는다.",
  },
  {
    task: "조사를 붙인 '검색은' 을 FTS 로 검색해 보자.",
    params: { q: "검색은", mode: "fts", target: "articles" },
    look: "2건 — 사람이 보기엔 '검색' 과 같은 뜻인데, 미션 2 의 11건을 대부분 놓친다.",
    why: "simple 설정은 조사를 떼지 않아 '검색은' 을 통째로 다른 단어로 본다. 이것이 한국어 FTS 의 가장 큰 한계다. 06장의 pg_bigm·PGroonga 가 이 문제를 다른 방법으로 푼다 (미션 5).",
    contrast:
      "조사를 붙여 넣으면 ILIKE·FTS·pg_bigm·PGroonga 가 모두 2건이다. 어느 방식이든 '검색은' 이라는 글자 그대로만 찾는다. pg_trgm 만 20건 이상을 찾는데, 3글자 조각이 '검색' 과 충분히 겹쳐 비슷한 단어로 보기 때문이다(넓지만 잡음도 섞인다). 그래서 한국어에서는 검색어에서 조사를 빼는 것이 어느 방식보다 효과가 크다 (미션 5).",
  },
  {
    task: "오타 '포스트그래스' 를 pg_trgm 으로 검색해 보자.",
    params: { q: "포스트그래스", mode: "trgm", target: "articles" },
    look: "오타인데도 3건을 찾는다 — 본문의 '포스트그레스' 를 비슷한 단어로 알아본다 (ILIKE 는 1건).",
    why: "pg_trgm 은 문자열을 3글자 조각으로 잘라 겹치는 비율을 본다 (문턱값 0.5). 장점: 오타를 허용한다. 대가: 비슷하기만 하면 걸리므로 문턱값이 낮으면 엉뚱한 결과가 섞인다.",
    contrast:
      "오타를 그대로 넣으면 FTS·FTS+순위는 0건이다. ILIKE·pg_bigm·PGroonga 는 그 글자가 그대로 있는 1건만 찾는다. 비슷한 '포스트그레스' 글까지 3건을 찾는 것은 pg_trgm 뿐이다. 오타 허용이 pg_trgm 만의 효과이고, 07장의 오타 교정(혹시 ○○?)도 이 원리를 쓴다.",
  },
  {
    task: "한국어 해법: 조사를 빼고 줄기 '검색' 만 pg_bigm 으로 검색해 보자.",
    params: { q: "검색", mode: "bigm", target: "articles" },
    look: "ILIKE 처럼 '검색은'·'검색엔진' 글까지 다시 찾는다. 그리고 score(제목과 검색어가 비슷한 정도) 순이라 '정규 표현식 검색'·'검색 결과 순위 매기기' 처럼 제목에 '검색' 이 들어간 글이 위로 온다.",
    why: "pg_bigm 은 2글자 조각 인덱스로 LIKE '%검색%' 를 처리한다. 한국어는 조사를 떼려 하지 말고 줄기만 넣어 부분 일치로 찾는 것이 실용적인 해법이다. 장점: 2글자 단어도 인덱스로 찾고 정렬 기준이 생긴다. 대가: 부분 일치라 넓게 찾는 성질은 ILIKE 와 같다 (06장). 120건짜리 작은 표라 EXPLAIN 은 Seq Scan 일 수 있고, 인덱스 효과는 products 에서 본다.",
    contrast:
      "ILIKE 와 같은 넓이(20건 이상)로 찾는다. 그런데 ILIKE 는 id 순이고, pg_bigm 은 score 순이라 관련 있는 글이 위로 온다. 조사 붙은 글을 놓치는 FTS(11건)보다 한국어에 강하다. PGroonga 도 같은 넓이에 score 정렬이 되고, 검색 문법(OR, -제외)까지 지원한다. 둘 다 06장 인덱스를 쓴다.",
  },
  {
    task: "'검색' 으로 전체 방식 비교를 실행해 보자.",
    params: { q: "검색", mode: "fts", target: "articles", compare: "1" },
    look: "④ 방식 비교 표에서 건수·실행 시간·scan 방식을 함께 보자. 넓게 찾는 방식(ILIKE·pg_trgm·pg_bigm·PGroonga, 20건 상한)과 좁고 정확하게 찾는 방식(FTS·FTS+순위, 11건)으로 나뉜다.",
    why: "건수는 '얼마나 넓게 찾나' 일 뿐 품질 점수가 아니다. 놓치지 않기, 엉뚱한 글 안 섞기, 순위, 속도 사이에서 용도에 맞게 고른다. 실무에서는 순위가 있는 방식(FTS+순위, PGroonga)에 자동완성·오타 교정·동의어(07장)를 더해 단점을 메운다.",
    contrast:
      "용도별로 정리하면 이렇다. 정확한 단어 검색과 순위가 필요하면 FTS+순위, 한국어 부분 일치와 정렬이 필요하면 pg_bigm·PGroonga, 오타 허용이 필요하면 pg_trgm, 인덱스 없이 잠깐 쓸 때는 ILIKE 다. 실무에서는 하나로 정하기보다 07장 기능(자동완성·오타 교정·동의어)을 더해 약점을 메운다.",
  },
];

// 방식 특징표 (02~06장 내용 요약)
const FEATURES: Record<Mode, { how: string; typo: string; particle: string; rank: string; index: string; fit: string }> = {
  ilike: {
    how: "'%검색어%' 패턴으로 글자 일부가 들어 있는지 본다. 대소문자 무시.",
    typo: "X — 글자가 그대로 있어야 한다",
    particle: "부분 일치라 '검색' 으로 검색은·검색엔진도 찾는다 (너무 넓을 수 있음)",
    rank: "없음 (id 순)",
    index: "B-tree(text_pattern_ops) 는 LIKE '검색%' 앞부분 일치만. '%..%' 와 ILIKE 는 pg_trgm GIN 인덱스(gin_trgm_ops)가 있으면 사용 가능",
    fit: "짧은 값의 정확한 부분 문자열 검색, 작은 표",
  },
  trgm: {
    how: "문자열을 3글자 조각(trigram)으로 잘라 겹치는 비율(word_similarity)을 본다.",
    typo: "O — 한두 글자 오타도 찾는다 (문턱값 0.5)",
    particle: "조각이 겹치면 비슷하다고 보므로 조사가 붙어도 찾는다",
    rank: "유사도 점수(score) 순",
    index: "GIN (gin_trgm_ops) 또는 GiST (gist_trgm_ops). 검색하는 모든 컬럼에 있어야 OR 조건에도 쓰인다",
    fit: "상품명·이름처럼 짧은 값, 오타·자동완성",
  },
  fts: {
    how: "문서를 단어(lexeme) 목록 tsvector 로, 검색어를 tsquery 로 만들어 @@ 로 비교한다.",
    typo: "X — 단어가 정확히 같아야 한다",
    particle: "simple 설정은 조사를 떼지 않는다 — '검색' ≠ '검색은' (06장)",
    rank: "없음 (id 순)",
    index: "GIN (search_vector)",
    fit: "긴 본문의 단어 검색, \"구절\"·-제외·or 문법",
  },
  fts_rank: {
    how: "FTS 결과에 ts_rank 점수를 매기고 ts_headline 으로 찾은 단어를 강조한다.",
    typo: "X — FTS 와 같다",
    particle: "FTS 와 같다 (조사 처리 없음)",
    rank: "ts_rank 순 (제목 A 가중치 > 본문 B)",
    index: "GIN (search_vector) 로 후보를 찾고, 점수 계산·정렬은 인덱스로 하지 않는다",
    fit: "검색 결과 화면 — 잘 맞는 글을 위로, 찾은 단어 표시",
  },
  bigm: {
    how: "문자열을 2글자 조각(bigram)으로 색인하고, 평범한 LIKE '%검색어%' 를 그 인덱스로 처리한다.",
    typo: "X — LIKE 라 글자가 그대로 있어야 한다 (bigm_similarity 로 유사도 계산은 가능)",
    particle: "줄기만 넣으면 부분 일치로 찾는다 ('검색' → 검색은·검색을 28건). 조사까지 넣으면 그 형태만 ('검색은' 2건)",
    rank: "LIKE 자체는 점수 없음. 여기서는 bigm_similarity(검색어, 제목) 순",
    index: "GIN (gin_bigm_ops) — articles 의 title·body 에 06장 SQL 이 만든다. products 에는 없어 Seq Scan",
    fit: "2글자 한국어 단어가 많은 부분 일치 검색 — pg_trgm 인덱스가 거르지 못하는 '%검색%'",
  },
  pgroonga: {
    how: "Groonga 엔진이 2글자 조각(TokenBigram)으로 색인하고, &@~ 가 검색어를 쿼리 문법으로 해석해 찾는다.",
    typo: "X — 조각이 그대로 이어져 있어야 한다",
    particle: "pg_bigm 과 같다 — 줄기 부분 일치로 해결, 조사까지 넣으면 그 형태만 ('검색은' 2건)",
    rank: "pgroonga_score 순 — PGroonga 인덱스로 처리될 때만 값이 있고, 그 외(Seq Scan)는 모두 0",
    index: "pgroonga — 06장 SQL 이 articles 의 ARRAY[title, body], products 의 ARRAY[name, description] 식 인덱스를 만든다",
    fit: "한국어·다국어 전문 검색, OR·-제외 문법과 점수가 함께 필요한 검색",
  },
};

// 대상 소개표의 고정 설명
const TARGET_INFO: Record<Target, { columnA: string; columnB: string; traits: string; point: string }> = {
  articles: {
    columnA: "title (제목)",
    columnB: "body (본문)",
    traits: "직접 작성한 한국어 글. 카테고리 IT·여행·요리·건강·경제·생활. 조사가 붙은 형태, 동의어(노트북/랩탑), 영문(PostgreSQL), 오타 표기가 섞여 있다.",
    point: "방식마다 결과가 어떻게 다른지 본다. 행이 적어 인덱스가 있어도 Seq Scan 이 나오는 것이 정상이다 (PGroonga 인덱스는 예외로 120건에서도 쓰인다).",
  },
  products: {
    columnA: "name (상품명)",
    columnB: "description (설명)",
    traits: "generate_series 로 만든 가상 상품. '무선 이어폰 K-102' 처럼 형용사 + 상품 + 코드 조합이고 설명은 정해진 문장의 조합이다.",
    point: "행이 많아 인덱스 효과가 보인다. 02~05장 SQL 로 인덱스를 만들고 지우며 실행 계획·시간을 비교한다. pg_bigm 인덱스는 만들지 않아 bigm 방식은 Seq Scan 이고, PGroonga 는 06장 SQL 이 products_pgroonga_idx 를 만든다.",
  },
};

// 0건일 때 방식별로 다음에 해 볼 것
const EMPTY_HINTS: Record<Mode, string> = {
  ilike: "오타가 있을 수 있다 — pg_trgm 방식으로 바꿔 보자 (예: 포스트그래스).",
  trgm: "비슷한 조각이 충분히 겹치지 않는다 — 검색어를 조금 더 길게 쓰거나 ILIKE 로 바꿔 보자.",
  fts: "조사가 붙었거나(검색은) 단어 일부만 썼을 수 있다 — ILIKE 나 pg_trgm 으로 바꿔 보거나 조사를 뺀 단어로 검색하자.",
  fts_rank: "조사가 붙었거나(검색은) 단어 일부만 썼을 수 있다 — ILIKE 나 pg_trgm 으로 바꿔 보거나 조사를 뺀 단어로 검색하자.",
  bigm: "LIKE 라 글자가 그대로 있어야 한다 — 조사를 빼고 줄기만(검색은 → 검색) 넣거나, 오타라면 pg_trgm 으로 바꿔 보자.",
  pgroonga: "&@~ 는 공백으로 나눈 단어를 모두(AND) 찾는다 — 단어 수를 줄이거나 OR 를 쓰고, 조사를 뺀 줄기로 검색하자. 오타라면 pg_trgm 으로.",
};

// 확장 미설치(이미지 재빌드 전) 오류인지: pg_bigm·PGroonga 의 함수·연산자가 없다는 오류
function needsRebuild(mode: Mode, message: string): boolean {
  return (mode === "bigm" || mode === "pgroonga") && message.includes("does not exist");
}

const REBUILD_HINT = "이미지 재빌드 필요: docker compose up -d --build db 후 06장 SQL 실행";

const SCAN_PATTERN = /\b(Seq Scan|Index Only Scan|Index Scan|Bitmap Index Scan) (?:using (\S+) )?on (\S+)/g;

// EXPLAIN 텍스트에서 scan 노드와 대상(테이블 또는 인덱스) 이름을 뽑는다
function extractScans(plan: string): string[] {
  const scans = [...plan.matchAll(SCAN_PATTERN)].map(([, node, index, name]) =>
    index ? `${node} using ${index}` : `${node} on ${name}`,
  );
  return [...new Set(scans)];
}

function GuideLink({ mode }: { mode: Mode }) {
  return (
    <a href={`/guide/${MODE_GUIDES[mode].file}`} className={`${link} text-xs`}>
      {MODE_GUIDES[mode].label}
    </a>
  );
}

type SearchParams = Awaited<PageProps<"/playground">["searchParams"]>;

// 검색 후에도 화면(탭·미션)을 유지하려고 폼·링크에 함께 싣는 파라미터
type Keep = Record<string, string>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

// 허용 목록에 없는 값은 기본값으로 대체한다
function parseMode(value: string): Mode {
  return (MODES as readonly string[]).includes(value) ? (value as Mode) : "ilike";
}

function parseTarget(value: string): Target {
  return (TARGETS as readonly string[]).includes(value) ? (value as Target) : "articles";
}

function ErrorBox({ message, rebuild = false }: { message: string; rebuild?: boolean }) {
  return (
    <div className="rounded border border-red-300 bg-red-50 p-4 text-red-800">
      <p className="font-medium">쿼리를 실행할 수 없습니다.</p>
      <p className="mt-2 text-sm">
        DB 연결 문제라면 저장소 루트에서 <code className="font-mono">docker compose up -d db</code> 로
        Postgres 를 실행한 뒤 새로고침하세요. <code className="font-mono">web/.env.local</code> 의{" "}
        <code className="font-mono">DATABASE_URL</code> 도 확인하세요.
      </p>
      {rebuild && <p className="mt-2 text-sm font-medium">{REBUILD_HINT} (06장 가이드 참고)</p>}
      <p className="mt-2 font-mono text-xs">{message}</p>
    </div>
  );
}

// ts_headline 이 제어 문자로 감싼 부분만 <mark> 로 그린다 (HTML 을 해석하지 않으므로 원문에 태그가 있어도 안전)
function Highlight({ text }: { text: string }) {
  return text.split(HIGHLIGHT_START).map((chunk, i) => {
    if (i === 0) return <span key={i}>{chunk}</span>;
    const [hit, ...rest] = chunk.split(HIGHLIGHT_STOP);
    return (
      <span key={i}>
        <mark className="rounded bg-yellow-200 px-0.5 text-black">{hit}</mark>
        {rest.join(HIGHLIGHT_STOP)}
      </span>
    );
  });
}

function formatCell(column: string, value: unknown) {
  if (value === null || value === undefined) return "";
  if (column === "headline") return <Highlight text={String(value)} />;
  if (column === "score" && typeof value === "number") return value.toFixed(4);
  return String(value);
}

function SearchForm({ q, mode, target, keep }: { q: string; mode: Mode; target: Target; keep: Keep }) {
  const field = "rounded border border-zinc-400 bg-white px-2 py-1 text-black dark:bg-zinc-900 dark:text-zinc-100";
  return (
    <form action="/playground" method="get" className="flex flex-wrap items-start gap-3">
      {/* 미션 화면이면 m, 자유 검색이면 view=free 를 함께 보내 검색 후에도 화면이 유지된다 */}
      {Object.entries(keep).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="flex flex-col gap-1 text-sm">
        검색어
        <input name="q" defaultValue={q} maxLength={MAX_QUERY_LENGTH} className={`${field} w-64`} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        방식
        <select name="mode" defaultValue={mode} className={field}>
          {MODES.map((m) => (
            <option key={m} value={m}>
              {MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        대상
        <select name="target" defaultValue={target} className={field}>
          {TARGETS.map((t) => (
            <option key={t} value={t}>
              {TARGET_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="mt-6 rounded bg-blue-600 px-4 py-1.5 text-white hover:bg-blue-700">
        검색
      </button>
      {/* 같은 폼 값(q·mode·target)에 compare=1 을 더해 보낸다 */}
      <button
        type="submit"
        name="compare"
        value="1"
        className="mt-6 rounded border border-blue-600 px-4 py-1.5 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950"
      >
        전체 방식 비교
      </button>
    </form>
  );
}

// 해설 항목 (주로 더 알아보기 안). 짧고 늘 볼 내용은 GuideSection, 긴 내용은 접히는 GuideDetails 로 둔다
function GuideSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function GuideDetails({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open}>
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <div className="mt-2 space-y-2">{children}</div>
    </details>
  );
}

// 결과 표의 컬럼 설명 (방식마다 다른 컬럼만)
const COLUMN_HELP: Record<Mode, string> = {
  ilike: "id 순으로 정렬했다. 본문(body/description) 컬럼에서 검색어가 들어 있는 위치를 직접 확인해 보자.",
  trgm: "score = word_similarity (0~1). 제목·본문 중 검색어와 가장 닮은 구간의 점수 중 큰 값이고, 1 에 가까울수록 비슷하다.",
  fts: "id 순으로 정렬했다 (FTS 는 일치 여부만 판단하고 점수를 매기지 않는다).",
  fts_rank:
    "headline = ts_headline 이 본문에서 찾은 단어 주변을 잘라 낸 발췌(노란 표시가 찾은 단어). score = ts_rank 점수 — 클수록 잘 맞고, 제목(A)에 나온 단어가 본문(B)보다 높다.",
  bigm:
    "score = bigm_similarity(검색어, 제목) — 두 문자열의 2글자 조각이 겹치는 비율(0~1). 문자열 전체끼리 비교하므로 짧은 제목에서만 의미 있는 값이 나온다. 긴 본문과 비교하면 0.03 안팎으로 아주 작아 점수로 쓰지 않았다 — 그래서 본문에만 검색어가 있는 글은 score 가 0 에 가깝고 아래쪽에 온다.",
  pgroonga:
    "score = pgroonga_score — Groonga 가 계산한 점수로, 검색어가 많이 나올수록 크다. PGroonga 인덱스(articles_pgroonga_idx · products_pgroonga_idx)로 처리될 때만 값이 있고, 인덱스 없이 Seq Scan 으로 찾으면 모두 0 이다 (06장 SQL 을 실행하지 않아 인덱스가 없으면 products 도 0 — 이때 순서는 id 순).",
};

// PGroonga 방식인데 score 가 모두 0 이면 인덱스 없이(Seq Scan) 찾은 것이다
function pgroongaWithoutIndex(mode: Mode, result: SearchResult): boolean {
  return mode === "pgroonga" && result.rows.length > 0 && result.rows.every((row) => row.score === 0);
}

function ResultView({
  mode,
  def,
  q,
  result,
  compact,
}: {
  mode: Mode;
  def: QueryDef;
  q: string;
  result: SearchResult;
  compact: boolean;
}) {
  const sqlText = def.setup ? `${def.setup};\n\n${def.sql}` : def.sql;
  return (
    <>
      <LearnBlock
        number={1}
        title={
          <>
            결과 — {MODE_LABELS[mode]} <GuideLink mode={mode} />
          </>
        }
        summary={def.description}
        detail="최대 20건 = SQL 끝의 LIMIT 20 — 실제로 일치하는 행이 더 많아도 20건까지만 가져온다."
        compact={compact}
        more={<ResultGuide mode={mode} result={result} />}
      >
        <p className="text-sm">
          결과 <strong>{result.rows.length}</strong>건 (최대 20건) · 실행 시간{" "}
          <strong>{result.elapsedMs.toFixed(1)} ms</strong>
        </p>
        {pgroongaWithoutIndex(mode, result) && (
          <p className="rounded border border-amber-500 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            score 모두 0 — PGroonga 인덱스 없이 Seq Scan
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                {result.columns.map((column) => (
                  <th key={column} className="border border-zinc-400 px-2 py-1 text-left font-mono">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, i) => (
                <tr key={i}>
                  {result.columns.map((column) => (
                    <td key={column} className="border border-zinc-400 px-2 py-1 align-top">
                      {formatCell(column, row[column])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {result.rows.length === 0 && (
          <p className="rounded border border-amber-500 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100">
            <strong>다음 할 일</strong> — 검색 결과가 없다. {EMPTY_HINTS[mode]} <strong>전체 방식 비교</strong> 를 눌러
            결과가 있는 방식을 골라도 된다.
          </p>
        )}
      </LearnBlock>

      <LearnBlock
        number={2}
        title="실행한 SQL"
        summary={
          <>
            <code className="font-mono">$1</code> 은 검색어 자리다 — 입력값을 SQL 문자열에 이어 붙이지 않고 따로 보낸다
            (파라미터 바인딩).
          </>
        }
        detail="모든 쿼리는 읽기 전용 트랜잭션(BEGIN READ ONLY ... ROLLBACK) 안에서 실행한다."
        compact={compact}
        more={<SqlGuide def={def} />}
      >
        <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
          {sqlText}
        </pre>
        <p className="font-mono text-xs">$1 = {JSON.stringify(q)}</p>
      </LearnBlock>

      <LearnBlock
        number={3}
        title="EXPLAIN (ANALYZE, BUFFERS)"
        summary="PostgreSQL 이 이 쿼리를 어떻게 실행했는지(실행 계획)를 보여 준다."
        detail="가장 안쪽 scan 줄이 Seq Scan 인지 Index / Bitmap Index Scan 인지, 어떤 인덱스 이름이 쓰였는지 먼저 본다."
        compact={compact}
        more={<ExplainGuide />}
      >
        <pre className="overflow-x-auto rounded bg-zinc-100 p-4 font-mono text-xs text-black dark:bg-zinc-900 dark:text-zinc-100">
          {result.plan}
        </pre>
      </LearnBlock>
    </>
  );
}

// 가이드: 결과 컬럼 의미 (검색 결과가 있을 때)
function ResultGuide({ mode, result }: { mode: Mode; result: SearchResult }) {
  return (
    <GuideSection title="결과 컬럼 의미">
      <p>
        최대 20건 = SQL 끝의 LIMIT 20 — 실제로 일치하는 행이 더 많아도 20건까지만 가져온다. {COLUMN_HELP[mode]}
      </p>
      {pgroongaWithoutIndex(mode, result) && (
        <p className="rounded border border-amber-500 bg-amber-50 p-2 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          score 가 모두 0 이다 — 이번 검색은 PGroonga 인덱스를 쓰지 않고 Seq Scan 으로 찾았다 (③ EXPLAIN 확인).
          06장 SQL 을 실행하면 articles_pgroonga_idx · products_pgroonga_idx 가
          만들어져 점수가 나온다.
        </p>
      )}
    </GuideSection>
  );
}

function SqlGuide({ def }: { def: QueryDef }) {
  return (
    <GuideDetails title="SQL 읽는 법">
      <p>
        <code className="font-mono">$1</code> 은 검색어 자리다. 입력값을 SQL 문자열에 이어 붙이지 않고 따로 보내므로(파라미터
        바인딩) SQL 주입이 일어나지 않는다. 모든 쿼리는 읽기 전용 트랜잭션(BEGIN READ ONLY ... ROLLBACK) 안에서 실행한다.
        {def.setup && (
          <>
            {" "}
            <code className="font-mono">SET LOCAL</code> 은 이 트랜잭션 안에서만 설정을 바꾼다 — 여기서는 word_similarity
            문턱값을 기본 0.6 에서 0.5 로 낮췄다.
          </>
        )}
      </p>
    </GuideDetails>
  );
}

function ExplainGuide() {
  return (
    <GuideDetails title="EXPLAIN 읽는 법">
      <p>
        PostgreSQL 이 이 쿼리를 어떻게 실행했는지(실행 계획)를, 쿼리를 한 번 더 실제로 실행해 보여 준다. 들여쓰기가 깊은
        줄(-&gt;)이 먼저 실행되고 결과가 위 단계로 올라간다.
      </p>
      <ul className="list-disc space-y-1 pl-6">
        <li>
          <strong>Seq Scan</strong> — 테이블 전체를 처음부터 끝까지 읽는다. 쓸 인덱스가 없거나, 행이 적어 전체를 읽는 편이
          싸다고 판단한 경우.
        </li>
        <li>
          <strong>Index Scan</strong> — 인덱스로 행 위치를 찾아 테이블에서 한 줄씩 읽는다. <strong>Index Only Scan</strong> 은
          테이블을 읽지 않고 인덱스만으로 끝낸다.
        </li>
        <li>
          <strong>Bitmap Index Scan → Bitmap Heap Scan</strong> — 인덱스에서 후보 행 위치를 모두 모은 뒤(비트맵) 테이블을 블록
          순서대로 읽는다. GIN 인덱스(pg_trgm, FTS, pg_bigm)는 이 방식으로 쓰인다. Recheck Cond 는 후보를 다시 확인하는
          조건이고, <strong>Rows Removed by Index Recheck</strong> 는 인덱스가 후보로 냈지만 실제로는 맞지 않아 버린 행 수다.
        </li>
        <li>
          <strong>Index Scan using articles_pgroonga_idx</strong> — PGroonga 인덱스는 Bitmap 이 아니라 Index Scan 으로 나온다.
          Index Cond 의 <code className="font-mono">&amp;@~</code> 를 Groonga 가 처리하고, 이때만 pgroonga_score 가 계산된다.
        </li>
        <li>
          <strong>actual time=시작..끝</strong> — 그 단계에서 첫 행·마지막 행이 나온 시점(ms). <strong>rows</strong> — 실제로
          나온 행 수. <strong>Rows Removed by Filter</strong> — 읽었지만 조건에 맞지 않아 버린 행 수.
        </li>
        <li>
          <strong>Buffers: shared hit=N</strong> — 메모리(공유 버퍼)에서 읽은 8KB 페이지 수. read=N 이 보이면 디스크에서 읽은
          것이다. 숫자가 작을수록 덜 읽었다.
        </li>
        <li>
          <strong>Execution Time</strong> — DB 안에서 걸린 시간. 상세 결과 줄의 실행 시간(앱에서 잰 왕복 시간)과는 조금 다르다.
        </li>
      </ul>
      <p>
        이 결과에서 확인할 것: 가장 안쪽 scan 줄이 Seq Scan 인지 Index / Bitmap Index Scan 인지, 어떤 인덱스 이름이 쓰였는지,
        Execution Time 과 Buffers 숫자. <code className="font-mono">*_pkey</code> 를 쓰는 Index Scan 은 id 순 정렬용이고, 검색
        조건은 Filter 줄에서 한 줄씩 검사한 것이다.
      </p>
    </GuideDetails>
  );
}

const INDEX_COMMANDS = `docker compose exec db psql -U search -d search_guide -f /chapters/02_like.sql
docker compose exec db psql -U search -d search_guide -f /chapters/03_trgm.sql
docker compose exec db psql -U search -d search_guide -f /chapters/04_fts.sql
docker compose exec db psql -U search -d search_guide -f /chapters/06_korean.sql`;

function Usage() {
  return (
    <GuideDetails title="이 화면 사용법" open>
      <p>
        같은 검색어를 6가지 검색 방식(ILIKE / pg_trgm / FTS / FTS+순위 / pg_bigm / PGroonga)으로 실행해 결과와 실행 계획을
        비교하는 실습 화면이다. 각 블록에는 실행한 내용을, 블록 아래 더 알아보기에는 그 내용을 읽는 법을 모았다.
      </p>
      <ol className="list-decimal space-y-1 pl-6">
        <li>추천 검색어를 누르거나 검색어를 직접 입력한다.</li>
        <li>방식과 대상(글 / 상품)을 고른다.</li>
        <li>검색을 누른다 — 고른 방식 1개만 실행한다.</li>
        <li>고른 방식의 ① 결과 → ② 실행한 SQL → ③ EXPLAIN 순서로 읽는다.</li>
        <li>
          6방식을 나란히 보려면 <strong>전체 방식 비교</strong> 를 누른다 — 6방식을 모두 실행해 건수·시간·scan 을 한 표로
          보여 준다. <strong>비교표 숨기기</strong> 로 다시 끈다.
        </li>
      </ol>
      <p>
        준비: DB 가 실행 중이어야 한다 (저장소 루트에서 <code className="font-mono">docker compose up -d db</code>). 실행 계획은
        현재 인덱스에 따라 달라진다 — 아래 ‘방식 비교 · 특징표 · 대상 소개’ 블록의 대상 소개표에서 지금 있는 인덱스를 확인할 수 있다. pg_bigm·PGroonga 방식은 두
        확장이 들어 있는 P2 이미지가 필요하다 — 실행 실패가 나오면 {REBUILD_HINT}.
      </p>
      <details>
        <summary className="cursor-pointer font-medium">인덱스 만들기 / 다시 만들기</summary>
        <div className="mt-2 space-y-2">
          <p>
            처음에는 기본키 인덱스만 있다. 각 장 SQL 은 products 에 그 장의 인덱스를 지우고 다시 만든다. 저장소 루트에서 02 →
            03 → 04 순서로 실행하면 세 인덱스(text_pattern_ops B-tree, trgm GIN, search_vector GIN)가 모두 생긴다 (05장은
            04장과 같은 인덱스를 다시 만든다). 06장은 articles 에 pg_bigm(title·body)·PGroonga 인덱스를, products 에 PGroonga 인덱스(products_pgroonga_idx)를
            만든다 (products 에 pg_bigm 인덱스는 만들지 않는다).
          </p>
          <pre className="whitespace-pre-wrap rounded bg-zinc-100 p-4 font-mono text-xs text-black [overflow-wrap:anywhere] dark:bg-zinc-900 dark:text-zinc-100">
            {INDEX_COMMANDS}
          </pre>
          <p>
            02장은 비교를 위해 trgm 인덱스도 지우므로, 02장만 다시 실행하면 03장 인덱스가 사라진다. Windows Git Bash 에서는
            명령 앞에 <code className="font-mono">MSYS_NO_PATHCONV=1</code> 을 붙인다 (/chapters 경로 변환 방지). 실행한 뒤 이
            화면을 새로고침하면 대상 소개표의 인덱스 칸이 바뀐다.
          </p>
        </div>
      </details>
    </GuideDetails>
  );
}

function FieldGuide() {
  return (
    <GuideDetails title="입력 항목 도움말">
      <ul className="list-disc space-y-1 pl-6">
        <li>
          <strong>검색어</strong> — 1~{MAX_QUERY_LENGTH}자. FTS 방식은 &quot;구절&quot;, -제외, or(또는) 문법을, PGroonga 는
          &quot;구절&quot;, -제외, OR(대문자) 문법을 쓸 수 있다.
        </li>
        <li>
          <strong>방식</strong> — 검색은 고른 방식 1개만 실행해 상세 결과를 보여 준다. 전체 방식 비교는 6가지를 모두 실행해
          비교표에 싣고, 상세 결과는 고른 방식만 보여 준다.
        </li>
        <li>
          <strong>대상</strong> — 글은 결과 차이, 상품은 인덱스 효과를 보기 좋다.
        </li>
        <li>
          <strong>추천 검색어</strong> — 누르면 검색어·방식·대상이 채워진 채로 바로 실행된다 (비교표 없이). 건수는 샘플 데이터
          기준이다.
        </li>
      </ul>
    </GuideDetails>
  );
}

function RecommendedGuide({ q, mode, target }: { q: string; mode: Mode; target: Target }) {
  const activeItem = RECOMMENDED.find((item) => item.q === q && item.mode === mode && item.target === target);
  return (
    <GuideDetails title="추천 검색어 학습 포인트" open={activeItem !== undefined}>
      {activeItem && (
        <p className={`rounded p-2 ${selected}`}>
          지금 검색어 <strong>{activeItem.q}</strong> — {activeItem.point}
        </p>
      )}
      <ul className="list-disc space-y-1 pl-6">
        {RECOMMENDED.map((item) => (
          <li key={`${item.q}-${item.mode}-${item.target}`}>
            <strong>{item.q}</strong>{" "}
            <span className="font-mono text-xs">
              {item.mode}/{item.target}
            </span>{" "}
            — {item.point}
          </li>
        ))}
      </ul>
    </GuideDetails>
  );
}

function Recommended({ q, mode, target, keep }: { q: string; mode: Mode; target: Target; keep: Keep }) {
  return (
    <section className="space-y-2">
      <h3 className="text-lg font-semibold">추천 검색어</h3>
      <ul className="flex flex-wrap gap-2 text-sm">
        {RECOMMENDED.map((item) => {
          const active = item.q === q && item.mode === mode && item.target === target;
          return (
            <li key={`${item.q}-${item.mode}-${item.target}`}>
              <Link
                href={{ pathname: "/playground", query: { q: item.q, mode: item.mode, target: item.target, ...keep } }}
                title={item.point}
                className={`inline-block rounded border border-blue-600 px-2 py-0.5 text-blue-700 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-950 ${active ? selected : ""}`}
              >
                {item.q}{" "}
                <span className="font-mono text-xs text-zinc-600 dark:text-zinc-400">
                  {item.mode}/{item.target}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// 미션 카드 안의 방식별 결과 표 — 같은 검색어를 6방식으로 실행한 건수·시간·scan
function MissionModeTable({ runs, mode }: { runs: ModeRun[]; mode: Mode }) {
  return (
    <div className="space-y-1">
      <p>
        <strong>같은 검색어를 방식별로 실행하면</strong> <span className={help}>(건수는 최대 20건)</span>
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse" data-testid="mission-modes">
          <thead>
            <tr>
              <th className={cell}>방식</th>
              <th className={cell}>건수</th>
              <th className={cell}>시간</th>
              <th className={cell}>scan</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.mode} className={r.mode === mode ? `${selected} font-medium` : ""}>
                <td className={cell}>
                  {MODE_LABELS[r.mode]}
                  {r.mode === mode && <span className="ml-1 text-xs">(이 미션)</span>}
                </td>
                {r.result ? (
                  <>
                    <td className={cell}>{r.result.rows.length}건</td>
                    <td className={cell}>{r.result.elapsedMs.toFixed(1)} ms</td>
                    <td className={`${cell} font-mono text-xs`}>{extractScans(r.result.plan).join(", ")}</td>
                  </>
                ) : (
                  <td className={cell} colSpan={3}>
                    오류
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RunCompare({
  runs,
  mode,
  q,
  target,
  keep,
}: {
  runs: ModeRun[];
  mode: Mode;
  q: string;
  target: Target;
  keep: Keep;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">방식 실행 비교 (같은 검색어·대상)</h3>
        <Link href={{ pathname: "/playground", query: { q, mode, target, ...keep } }} className={`${link} text-sm`}>
          비교표 숨기기
        </Link>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm" data-testid="run-compare">
          <thead>
            <tr>
              <th className={cell}>방식</th>
              <th className={cell}>결과 건수 (최대 20)</th>
              <th className={cell}>실행 시간</th>
              <th className={cell}>실행 계획의 scan 노드</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.mode} className={run.mode === mode ? `${selected} font-medium` : ""}>
                <td className={cell}>
                  {MODE_LABELS[run.mode]} <GuideLink mode={run.mode} />
                  {run.mode === mode && <span className="ml-1 text-xs">(선택)</span>}
                </td>
                {run.result ? (
                  <>
                    <td className={cell}>{run.result.rows.length}건</td>
                    <td className={cell}>{run.result.elapsedMs.toFixed(1)} ms</td>
                    <td className={`${cell} font-mono text-xs`}>
                      {extractScans(run.result.plan).map((scan) => (
                        <div key={scan}>{scan}</div>
                      ))}
                    </td>
                  </>
                ) : (
                  <td colSpan={3} className={`${cell} text-red-700`}>
                    실행 실패: {run.error}
                    {needsRebuild(run.mode, run.error) && <div className="font-medium">{REBUILD_HINT}</div>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CompareGuide({ open }: { open: boolean }) {
  return (
    <GuideDetails title="비교표 읽는 법" open={open}>
      <p>
        비교표는 <strong>전체 방식 비교</strong> 를 눌렀을 때만 6방식을 모두 실행해 보여 준다. 상품(products)에서는 인덱스가
        없는 PGroonga 가 1~2초 걸려 검색 전체가 그만큼 느려진다.
      </p>
      <ul className="list-disc space-y-1 pl-6">
        <li>
          <strong>결과 건수 ≠ 검색 품질</strong> — 건수가 많다고 좋은 검색이 아니다. 품질은 재현율(찾아야 할 것을 빠짐없이
          찾는가), 정확도(엉뚱한 것이 섞이지 않는가), 순위(잘 맞는 것이 위에 오는가), 속도로 본다. 예: ILIKE &apos;%노트%&apos;
          는 노트북도 찾으므로 필기용 &quot;노트&quot; 를 찾는 사람에게는 건수만 늘고 정확도는 떨어진다. 반대로 FTS 는
          &quot;검색&quot; 으로 &quot;검색은&quot; 이 들어 있는 글을 놓치지만(재현율↓) 찾은 글은 단어가 정확히 같다.
        </li>
        <li>
          <strong>건수는 LIMIT 20 상한</strong> — 모든 쿼리가 LIMIT 20 이라 20건 이상 일치하면 모두 20건으로 보인다. 20건은
          &quot;20건 이상&quot; 으로 읽는다 (예: &quot;검색&quot; 은 pg_bigm·PGroonga 가 실제 28건, FTS 11건).
        </li>
        <li>
          건수가 다른 이유: ILIKE 는 글자 일부만 같아도(검색 → 검색은·검색엔진), pg_trgm 은 비슷하기만 해도(유사도 0.5 이상),
          FTS 는 단어 전체가 같아야 찾는다. pg_bigm·PGroonga 는 글자 그대로의 부분 일치라 줄기 &quot;검색&quot; 으로는 28건,
          조사까지 넣은 &quot;검색은&quot; 으로는 2건이다.
        </li>
        <li>
          PGroonga 인덱스는 플래너가 비용을 아주 낮게 보기 때문에 120건뿐인 글(articles)에서도 Index Scan 을 고른다. pg_bigm 은
          다른 GIN 인덱스처럼 작은 표에서는 Seq Scan 이 정상이다. 상품(products)에는 pg_bigm 인덱스가 없어 bigm 은 Seq Scan 이다. products 의 PGroonga 는 06장 SQL 이 인덱스를 만들어 약 1 ms 지만, 인덱스가 없으면
          &amp;@~ 를 한 행씩 검사해 1~2초가 걸린다.
        </li>
        <li>
          글(articles)처럼 작은 표는 인덱스가 있어도 Seq Scan 이 더 싸다고 판단하는 것이 정상이다. 인덱스 효과는
          상품(products)에서 본다.
        </li>
        <li>
          <code className="font-mono">*_pkey</code> 를 쓰는 Index Scan 은 id 순 정렬용이다 — 검색 조건을 인덱스로 처리했다는
          뜻은 아니다.
        </li>
        <li>시간은 ms 단위 왕복 시간이라 실행마다 흔들린다. 첫 실행은 캐시 때문에 느릴 수 있으니 새로고침해 다시 비교하자.</li>
      </ul>
    </GuideDetails>
  );
}

const FEATURE_ROWS: { label: string; key: keyof (typeof FEATURES)[Mode] }[] = [
  { label: "원리", key: "how" },
  { label: "오타 허용", key: "typo" },
  { label: "조사 처리", key: "particle" },
  { label: "순위", key: "rank" },
  { label: "사용 가능 인덱스", key: "index" },
  { label: "적합한 상황", key: "fit" },
];

function FeatureTable({ mode }: { mode: Mode }) {
  const col = (m: Mode) => `${cell} ${m === mode ? selected : ""}`;
  return (
    <GuideDetails title="방식 특징표 (6방식)">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <thead>
            <tr>
              <th className={cell}></th>
              {MODES.map((m) => (
                <th key={m} className={col(m)}>
                  {MODE_LABELS[m]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FEATURE_ROWS.map((row) => (
              <tr key={row.key}>
                <th className={`${cell} whitespace-nowrap`}>{row.label}</th>
                {MODES.map((m) => (
                  <td key={m} className={col(m)}>
                    {FEATURES[m][row.key]}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th className={`${cell} whitespace-nowrap`}>관련 장</th>
              {MODES.map((m) => (
                <td key={m} className={col(m)}>
                  <GuideLink mode={m} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </GuideDetails>
  );
}

function TargetTable({ info, target }: { info: Record<Target, TableInfo>; target: Target }) {
  const col = (t: Target) => `${cell} ${t === target ? selected : ""}`;
  const textRows: { label: string; render: (t: Target) => string; mono?: boolean }[] = [
    { label: "검색 컬럼 A (가중치 A)", render: (t) => TARGET_INFO[t].columnA, mono: true },
    { label: "검색 컬럼 B (가중치 B)", render: (t) => TARGET_INFO[t].columnB, mono: true },
  ];
  return (
    <GuideDetails title="대상 소개 (지금 DB 기준)">
      <p className={help}>
        건수와 인덱스는 지금 DB 에서 조회한 값이다 (count(*), pg_indexes). 장별 SQL 을 실행한 뒤 새로고침하면 바뀐다.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm [overflow-wrap:anywhere]">
          <thead>
            <tr>
              <th className={cell}></th>
              {TARGETS.map((t) => (
                <th key={t} className={col(t)}>
                  {t}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th className={cell}>건수</th>
              {TARGETS.map((t) => (
                <td key={t} className={col(t)}>
                  {info[t].count.toLocaleString("ko-KR")}건
                </td>
              ))}
            </tr>
            {textRows.map((row) => (
              <tr key={row.label}>
                <th className={cell}>{row.label}</th>
                {TARGETS.map((t) => (
                  <td key={t} className={`${col(t)} ${row.mono ? "font-mono" : ""}`}>
                    {row.render(t)}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th className={cell}>현재 인덱스</th>
              {TARGETS.map((t) => (
                <td key={t} className={col(t)} data-testid={`indexes-${t}`}>
                  <ul className="space-y-1">
                    {info[t].indexes.map((index) => (
                      <li key={index.name}>
                        <span className="font-mono">{index.name}</span>
                        <div className="font-mono text-xs text-zinc-600 dark:text-zinc-400">{index.def}</div>
                      </li>
                    ))}
                  </ul>
                </td>
              ))}
            </tr>
            <tr>
              <th className={cell}>데이터 특징</th>
              {TARGETS.map((t) => (
                <td key={t} className={col(t)}>
                  {TARGET_INFO[t].traits}
                </td>
              ))}
            </tr>
            <tr>
              <th className={cell}>학습 포인트</th>
              {TARGETS.map((t) => (
                <td key={t} className={col(t)}>
                  {TARGET_INFO[t].point}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className={help}>
        search_vector 는 컬럼 A·B 를 to_tsvector(&apos;simple&apos;, ...) 로 바꿔 가중치 A·B 를 붙인 생성 컬럼이다 (FTS 방식이
        사용). ILIKE·pg_trgm 은 두 컬럼을 직접 검색한다.
      </p>
    </GuideDetails>
  );
}

// 선택한 방식 1개만 실행한다 (전체 방식 비교가 꺼져 있을 때)
async function runSelectedMode(mode: Mode, def: QueryDef, q: string): Promise<ModeRun> {
  try {
    return { mode, def, result: await runSearch(def, q), error: "" };
  } catch (e) {
    return { mode, def, result: null, error: String(e) };
  }
}

function ChapterLinks() {
  const chapters = [
    { file: "00-setup.html", label: "00장 환경 세팅" },
    { file: "01-extensions.html", label: "01장 검색 확장" },
  ];
  return (
    <GuideSection title="관련 장">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {chapters.map((chapter) => (
          <li key={chapter.file}>
            <a href={`/guide/${chapter.file}`} className={link}>
              {chapter.label}
            </a>
          </li>
        ))}
        {MODES.map((m) => (
          <li key={m}>
            {MODE_LABELS[m]} <GuideLink mode={m} />
          </li>
        ))}
      </ul>
    </GuideSection>
  );
}

async function Playground({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // 빌드 시점이 아니라 요청 시점에 실행한다
  await connection();
  const params = await searchParams;
  const mode = parseMode(first(params.mode));
  const target = parseTarget(first(params.target));
  const q = first(params.q).trim();
  // 허용 목록: "1" 일 때만 6방식 비교를 실행한다
  const compare = first(params.compare) === "1";
  const def = getQuery(mode, target);
  // 허용 목록: view 는 "free" 만 자유 검색, m 은 1~미션 수 정수만 (그 외는 미션 1)
  const view = parseView(first(params.view));
  const free = view === "free";
  const missionNumber = parseMission(first(params.m), MISSIONS.length);
  // 폼과 링크가 함께 보내 검색 후에도 탭·미션이 유지된다
  const keep: Keep = free ? { view: "free" } : { m: String(missionNumber) };
  // 미션 실행 여부를 판단할 현재 파라미터 (compare 는 켜졌을 때만 넣는다)
  const current: Keep = { q, mode, target, ...(compare ? { compare: "1" } : {}) };

  const mission = MISSIONS[missionNumber - 1];
  const missionDone = !free && sameParams(mission.params, current);

  let notice: ReactNode = null;
  let missionRuns: ModeRun[] | null = null;
  let runs: ModeRun[] | null = null;
  let run: ModeRun | null = null;
  if (q.length === 0) {
    notice = <p className="text-sm">검색어를 입력하거나 추천 검색어를 누르세요.</p>;
  } else if (q.length > MAX_QUERY_LENGTH) {
    notice = <p className="text-sm">검색어는 {MAX_QUERY_LENGTH}자 이하로 입력하세요.</p>;
  } else {
    // 비교가 켜져 있으면 6방식을 모두 실행하고, 상세 결과는 선택한 방식의 실행 결과를 그대로 쓴다
    // 미션을 실행한 경우(비교 미션 제외)에도 6방식을 실행해 미션 카드에서 방식별 결과를 보여 준다
    runs = compare ? await runAllModes(target, q) : null;
    missionRuns = missionDone && !compare ? await runAllModes(target, q) : null;
    const all = runs ?? missionRuns;
    run = all ? all.find((r) => r.mode === mode)! : await runSelectedMode(mode, def, q);
  }

  let tableInfo: Record<Target, TableInfo> | null = null;
  let tableError = "";
  try {
    tableInfo = await getTableInfo();
  } catch (e) {
    tableError = String(e);
  }

  return (
    <div className="space-y-8">
      <ViewTabs pathname="/playground" view={view} />
      {!free && (
        <MissionCard
          missions={MISSIONS}
          current={missionNumber}
          params={current}
          href={(query) => ({ pathname: "/playground", query })}
          doneExtra={missionRuns && <MissionModeTable runs={missionRuns} mode={mode} />}
        />
      )}

      <section aria-label="검색" className="space-y-4">
        {/* 추천 검색어(Link)로 이동하면 폼이 유지되므로, key 로 다시 만들어 defaultValue 를 새 값으로 채운다 */}
        <SearchForm key={`${q}|${mode}|${target}`} q={q} mode={mode} target={target} keep={keep} />
        <Recommended q={q} mode={mode} target={target} keep={keep} />
        {free && q.length === 0 && (
          <div className="text-sm">
            <GuideSection title="다음 할 일">
              <p>
                처음이라면 추천 검색어에서 <strong>검색</strong> 과 <strong>검색은</strong> 을 차례로 눌러 결과 건수를 비교해
                보자. 이어서 <strong>전체 방식 비교</strong> 를 누르면 FTS(11건 → 2건)와 pg_bigm·PGroonga(28건 → 2건, 표에는
                최대 20건)가 어떻게 달라지는지도 함께 본다.
              </p>
            </GuideSection>
          </div>
        )}
        <LearnMore>
          <Usage />
          <GuideSection title={`지금 방식 — ${MODE_LABELS[mode]}`}>
            <p>
              {def.description} <GuideLink mode={mode} />
            </p>
          </GuideSection>
          <FieldGuide />
          <RecommendedGuide q={q} mode={mode} target={target} />
        </LearnMore>
      </section>

      {notice}
      {run &&
        (run.result ? (
          <ResultView mode={mode} def={run.def} q={q} result={run.result} compact={free} />
        ) : (
          <ErrorBox message={run.error} rebuild={needsRebuild(mode, run.error)} />
        ))}

      <LearnBlock
        // 검색 전·오류일 때는 ①~③ 블록이 없으므로 ① 부터 센다
        number={run?.result ? 4 : 1}
        title="방식 비교 · 특징표 · 대상 소개"
        summary="같은 검색어를 6방식으로 모두 실행해 건수·시간·scan 을 한 표로 비교한다."
        detail="건수는 LIMIT 20 상한이라 20건은 '20건 이상' 으로 읽는다. 건수가 많다고 좋은 검색은 아니다."
        compact={free}
        more={<CompareGuide open={compare} />}
      >
        {runs ? (
          <RunCompare runs={runs} mode={mode} q={q} target={target} keep={keep} />
        ) : (
          <p className="text-sm">
            폼의 <strong>전체 방식 비교</strong> 를 누르면 비교표가 여기 나온다.
          </p>
        )}
        <div className="space-y-3 text-sm">
          <FeatureTable mode={mode} />
          {tableInfo ? <TargetTable info={tableInfo} target={target} /> : <ErrorBox message={tableError} />}
        </div>
      </LearnBlock>

      <div className="text-sm">
        <ChapterLinks />
      </div>
    </div>
  );
}

export default function PlaygroundPage({ searchParams }: PageProps<"/playground">) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-6 py-12">
      <Link href="/" className="text-sm text-blue-600 underline dark:text-blue-400">
        ← 홈으로
      </Link>
      <h1 className="text-3xl font-semibold">검색 방식 비교 (playground)</h1>
      <Suspense fallback={<p>불러오는 중...</p>}>
        <Playground searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
