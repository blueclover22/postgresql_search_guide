# P1 기본·FTS — 샘플 데이터, 00~04장 HTML 가이드, /playground

> Target: `compose.yaml`, `db/init/`, `db/chapters/`, `docs/guide/`, `web/lib/`, `web/app/page.tsx`, `web/app/guide/`, `web/app/playground/`, `web/package.json`, `README.md`
> Related rules: `.claude/mak/plan/search-guide.md` (마스터 문서 — 충돌 시 마스터 우선)
> Date: 2026-11-27
> Status: approved

---

## 1. 목적 / 비목표

### 목적

- 한국어 샘플 글(`articles`)과 가상 상품(`products`) 데이터를 준비한다.
- 01~04장 실습 SQL 을 제공하고, `/playground` 에서 ILIKE / pg_trgm / FTS / FTS+랭킹·하이라이트 4가지 방식을 비교한다.
- 가이드를 그림·도형 위주의 독립 HTML(`docs/guide/*.html`)로 작성한다 (00장 재작성 + 01~04장 신규). 00장에 "검색 확장 지도"를 포함한다.

### 비목표

- 한국어 확장(`pg_bigm`, PGroonga) 설치 — P2
- 자동완성·오타 교정·패싯·페이지네이션 — P3
- 100만 건 데이터·벤치마크 화면 — P4
- 테스트 프레임워크 도입

---

## 2. 현재 상태 분석

- P0 완료: `compose.yaml`(db), `postgres:18-bookworm` 이미지, `pg_trgm` 설치, Next.js 16(`cacheComponents: true`), `web/lib/db.ts`(Pool), `web/lib/guide.ts`(`*.md` 로더), `web/app/guide/[slug]/page.tsx`(react-markdown 렌더링, `ensureStatic = "navigation"`), `docs/guide/00-setup.md`.
- 가이드 형식이 Markdown → HTML 로 바뀌므로 `guide.ts`·가이드 라우트·`react-markdown` 의존성을 교체한다.

---

## 3. 설계 방향

### 3.1 데이터 모델 (`db/init/010_schema.sql`, `020_seed_articles.sql`, `030_seed_products.sql`)

```sql
CREATE TABLE articles (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title      text NOT NULL,
  body       text NOT NULL,
  category   text NOT NULL,          -- IT, 여행, 요리, 건강, 경제 등
  created_at timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', title), 'A') ||
    setweight(to_tsvector('simple', body),  'B')
  ) STORED
);

CREATE TABLE products (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL,
  category    text NOT NULL,
  brand       text NOT NULL,
  price       integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', name), 'A') ||
    setweight(to_tsvector('simple', description), 'B')
  ) STORED
);
```

- `articles`: 직접 작성한 한국어 글 약 120건. 예제 의도를 담은 케이스를 의도적으로 포함: 오타 대상 단어, 동의어(노트북/랩탑, 휴대폰/스마트폰), 조사가 붙은 형태("검색은/검색을/검색엔진"), 영문 혼용(PostgreSQL, Docker).
- `products`: `generate_series(1, 10000)` + 한국어 단어 배열(형용사·상품명·카테고리·브랜드) 조합으로 생성. 재현성을 위해 `setseed()` 고정.
- `db/init/` 는 **테이블·데이터만** 만든다. 인덱스는 장별 SQL 에서 학습자가 직접 생성한다.

### 3.2 장별 실습 SQL (`db/chapters/`)

| 파일 | 내용 |
| :--- | :--- |
| `01_like.sql` | `LIKE '검색%'`/`'%검색%'`/`ILIKE`, B-tree(`text_pattern_ops`) 생성 전후 `EXPLAIN ANALYZE` (products.name) |
| `02_trgm.sql` | `show_trgm`, `similarity`, `%` 연산자, `pg_trgm.similarity_threshold`, GIN `gin_trgm_ops` 생성 전후 비교 |
| `03_fts.sql` | `to_tsvector`/`to_tsquery`/`plainto_tsquery`/`websearch_to_tsquery`, `simple` vs `english`, `search_vector` GIN 인덱스 |
| `04_ranking.sql` | `ts_rank`/`ts_rank_cd`, 가중치 A/B 효과, `ts_headline` 옵션 |

- 각 파일은 여러 번 실행해도 오류가 없도록 `CREATE INDEX IF NOT EXISTS` / `DROP INDEX IF EXISTS` 를 쓴다.
- `compose.yaml` 에 `./db/chapters:/chapters:ro` 마운트 추가. 실행: `docker compose exec db psql -U search -d search_guide -f /chapters/01_like.sql`.

### 3.3 /playground (`web/app/playground/page.tsx`, `web/lib/queries.ts`)

- GET 폼 (`q`, `mode`, `target`). 서버 컴포넌트에서 실행, 클라이언트 JS 없음. 요청 시점 실행은 P0 홈과 동일하게 `Suspense` + `connection()`.
- `mode`: `ilike` / `trgm` / `fts` / `fts_rank`. `target`: `articles` / `products`. 허용 목록 외 값은 기본값(`ilike`, `articles`)으로 대체.
- `q`: 공백 제거 후 1~100자. 비어 있으면 실행하지 않음. 모든 쿼리는 `$1` 파라미터 바인딩.
- `queries.ts`: `(mode, target)` → `{ sql, description }` 정의. 테이블·컬럼명은 코드 상수로만 결정(사용자 입력으로 조립 금지).

| mode | 쿼리 핵심 | 정렬 |
| :--- | :--- | :--- |
| `ilike` | `title ILIKE '%' \|\| $1 \|\| '%' OR body ILIKE ...` | id |
| `trgm` | `title % $1 OR body % $1` (또는 `word_similarity`), `similarity()` 표시 | similarity DESC |
| `fts` | `search_vector @@ websearch_to_tsquery('simple', $1)` | id |
| `fts_rank` | 위 + `ts_rank(search_vector, q)` + `ts_headline('simple', body, q)` | rank DESC |

- 화면 표시: 결과(최대 20건, 점수 컬럼 포함), 실행 SQL 원문 + 파라미터, `EXPLAIN (ANALYZE, BUFFERS)` 결과 텍스트, 결과 건수·실행 시간.
- `ts_headline` 결과의 `<b>` 강조는 HTML 로 렌더링해야 하므로, 서버에서 기본 `StartSel/StopSel` 대신 제어 문자 구분자를 지정하고 React 에서 `<mark>` 로 변환한다 (`dangerouslySetInnerHTML` 금지 — 원문에 HTML 이 섞여도 안전).

### 3.4 가이드 HTML (`docs/guide/`)

- 파일: `00-setup.html`, `01-like.html`, `02-trgm.html`, `03-fts.html`, `04-ranking.html`, 공통 `guide.css`. `00-setup.md` 삭제.
- 구성(장마다): ① 한 장 개념 그림 → ② 단계별 도식 → ③ 실행할 SQL(`db/chapters/*.sql` 인용) → ④ playground 에서 해보기(`/playground?mode=...&q=...` 링크) → ⑤ 정리 표 → 이전/다음 장 링크.
- 그림: 인라인 SVG + CSS 도형. 외부 리소스 없음. 라이트/다크 모두 읽히도록 `currentColor`·CSS 변수 사용.
- 장별 핵심 그림:
  - 00: 구성도(브라우저 → Next.js → Postgres in Docker), **검색 확장 지도**(FTS 내장 / pg_trgm contrib / pg_bigm·PGroonga 커스텀 설치 / fuzzystrmatch·btree_gin / pgvector 범위 밖 — 각 확장이 쓰이는 장 표시), 검색 관련 설정(`default_text_search_config`, `pg_trgm.similarity_threshold`, GIN `fastupdate`) 소개, 실행 절차 흐름도
  - 01: `LIKE '검색%'`(B-tree 범위 탐색) vs `'%검색%'`(전체 스캔) 비교
  - 02: "검색어" → trigram 분해, 겹침 비율로 유사도, GIN 역색인 구조
  - 03: 문서 → tsvector / 검색어 → tsquery → `@@` 파이프라인, `simple` 설정의 조사 한계(→ 05장 예고)
  - 04: 가중치 A/B 와 순위, `ts_headline` 하이라이트
- 가이드 안 링크: 장 사이는 상대 경로(`01-like.html`), 앱 화면은 `http://localhost:3000/playground?...` 절대 주소 (`/playground` 는 파일로 열면 `file:///playground` 로 풀려 동작하지 않음 — 구현 중 확인). 앱 실행 필요·포트 변경 시 주소 수정 안내 문구 포함.

### 3.5 Next.js 가이드 전달

| 옵션 | 설명 | 장점 | 단점 |
| :--- | :--- | :--- | :--- |
| **A. Route Handler 원본 전달** (채택) | `web/app/guide/[file]/route.ts` 가 `docs/guide` 의 `.html`/`.css` 를 그대로 응답 | 파일 열기와 동일 화면, 상대 링크·CSS 동작, 가장 단순 | 앱 공통 레이아웃 미적용 |
| B. iframe | 앱 페이지 안에 iframe | 레이아웃 유지 | 이중 스크롤, 높이 처리 |
| C. innerHTML 삽입 | 본문을 앱에 주입 | 한 화면 | CSS 충돌, 파일 열기와 화면 불일치 |

- 파일명 검증 `^[a-z0-9-]+\.(html|css)$`, 불일치·없음 → 404. `Content-Type` 은 확장자별 `text/html; charset=utf-8` / `text/css; charset=utf-8`.
- URL 변경: `/guide/00-setup` → `/guide/00-setup.html`.
- `web/lib/guide.ts`: `.html` 목록 + 각 파일 `<title>` 추출(정규식) 함수로 교체. 홈 가이드 목록은 title 표시, 링크 색상을 다크 배경에서도 읽히게 수정. 홈에 `/playground` 링크 추가.
- `react-markdown`, `remark-gfm` 제거, `web/app/guide/[slug]/page.tsx` 삭제.

### 3.6 오류 처리

- DB 연결 실패 → playground 에 홈과 같은 안내.
- 쿼리 실행 오류 → DB 연결 실패와 같은 안내 박스에 오류 메시지 표시 (별도 재시도·분기 없음).

---

## 4. 변경 범위

### 4.1 수정 파일

| # | 파일 | 변경 | 내용 |
| :-- | :--- | :--- | :--- |
| 1 | `compose.yaml` | modify | `./db/chapters:/chapters:ro` 마운트 |
| 2 | `web/lib/guide.ts` | modify | `.html` 목록·title 추출, 파일 읽기(html/css) |
| 3 | `web/app/page.tsx` | modify | 가이드 title 표시, 링크 색, `/playground` 링크 |
| 4 | `web/package.json` (+ lockfile) | modify | `react-markdown`, `remark-gfm` 제거 |
| 5 | `README.md` | modify | 가이드 경로(`.html`), 장별 SQL 실행법, playground 소개, 진행 상태 |

### 4.2 신규 파일

| # | 파일 | 내용 |
| :-- | :--- | :--- |
| 1 | `db/init/010_schema.sql` | articles, products 테이블 |
| 2 | `db/init/020_seed_articles.sql` | 한국어 글 약 120건 |
| 3 | `db/init/030_seed_products.sql` | 가상 상품 10,000건 생성 |
| 4 | `db/chapters/01_like.sql` ~ `04_ranking.sql` | 장별 실습 SQL 4개 |
| 5 | `web/lib/queries.ts` | playground 사전 정의 쿼리 |
| 6 | `web/app/playground/page.tsx` | playground 화면 |
| 7 | `web/app/guide/[file]/route.ts` | 가이드 원본 전달 |
| 8 | `docs/guide/guide.css` | 공통 스타일 |
| 9 | `docs/guide/00-setup.html` ~ `04-ranking.html` | 가이드 5개 |

### 4.3 삭제 파일

- `docs/guide/00-setup.md` — HTML 로 대체
- `web/app/guide/[slug]/page.tsx` — Route Handler 로 대체

---

## 5. 검증 계획

### 5.0 Step → verify

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | 스키마 + seed | `docker compose down -v` → `up -d db` → healthy, `count(*)` articles 100~150 / products 10000, `search_vector IS NULL` 0건, `show_trgm('검색어')` 에 한글 trigram 출력 | ✅ done |
| 2 | 장별 SQL 01~04 | 4개 파일 `psql -v ON_ERROR_STOP=1 -f` 2회 연속 실행 성공, 인덱스 생성 후 products 대상 EXPLAIN 에 `Index Scan` 또는 `Bitmap Index Scan` | ✅ done |
| 3 | /playground | `pnpm lint`·`pnpm build` 통과, ego-browser 로 4 mode × 2 target 결과·SQL·EXPLAIN 표시 확인, `fts_rank` 에서 `<mark>` 하이라이트, 허용 외 `mode` 는 기본값 처리 | ✅ done |
| 4 | 가이드 HTML 00~04 + 라우트 | ego-browser 로 `file:///.../docs/guide/00-setup.html` 과 `/guide/00-setup.html` 모두 그림·CSS·이전/다음 링크 정상 (5개 장), `/guide/..%2Fpackage.json`·`/guide/nope.html` 404 | ✅ done |
| 5 | 정리·문서 | `react-markdown`·`remark-gfm` 제거 후 build 통과, 홈에 가이드 title 5개 + playground 링크, README 절차 일치 | ✅ done |

### 5.1 자동 검증

- `web/`: `pnpm lint` → `pnpm build`

### 5.2 수동 검증 (ego-browser)

| # | 시나리오 | 기대 결과 |
| :-- | :--- | :--- |
| V1 | playground 에서 오타 검색어(예: "포스트그래스") `trgm` | 유사 단어 결과가 similarity 순으로 표시 |
| V2 | `fts` 로 "검색" vs "검색은" | `simple` 설정의 조사 한계로 결과 차이 확인 (03장 설명과 일치) |
| V3 | `q` 에 `'; DROP TABLE articles; --` | 정상 검색(0건 등), 테이블 영향 없음 |

### 5.3 회귀 주의

- 홈 DB 상태 표시(P0) 유지
- 없는 가이드 404 유지

---

## 6. 결정 필요 사항

- 없음 (HTML 독립 파일·직접 작성 데이터·Route Handler 방식 사용자 승인).

---

## 7. 가정 / 미검증 영역

- **가정**: 이미지 기본 로케일(`en_US.utf8`)에서 `pg_trgm` 이 한글을 문자로 인식한다. Step 1 에서 `show_trgm` 으로 확인, 실패 시 로케일 설정(`LANG`/`POSTGRES_INITDB_ARGS`) 조정.
- **가정**: articles 약 120건에서는 플래너가 Seq Scan 을 택하므로 인덱스 효과 실습은 products 10,000건으로 한다.
- **미검증**: Next.js 16 Route Handler 가 `cacheComponents` 환경에서 동적 `[file]` 파라미터를 요청 시점에 처리하는 방식 — 구현 시 확인, 404 상태 코드 유지.

---

## 8. 참고

- `.claude/mak/plan/search-guide.md` — 마스터 설계 (§3.5 가이드 HTML, §3.7 확장 적용 시점)
- `.claude/mak/plan/search-guide-0-skeleton.md` — P0
- PostgreSQL 18 문서: Chapter 12 Full Text Search, F.35 pg_trgm
