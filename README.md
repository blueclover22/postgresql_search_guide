# PostgreSQL 검색 기능 학습 가이드

PostgreSQL 의 검색 기능을 **세팅 → 기본 검색 → 고급 검색 → 한국어 → 실무 기능 → 성능** 순서로 익히는 학습용 프로젝트입니다.
각 장은 문서(`docs/guide/`), SQL(`db/`), Next.js 화면(`web/`)이 짝을 이루어, 읽고 → 실행하고 → 화면에서 확인하는 흐름으로 진행합니다.

- PostgreSQL 18 (Docker, 커스텀 이미지 — `pg_trgm`, `pg_bigm`, PGroonga 포함)
- Next.js 16 (로컬 실행, `pg` 드라이버 직접 사용)

## 빠른 시작

```bash
cp .env.example .env
cp web/.env.example web/.env.local
docker compose up -d db
cd web
pnpm install
pnpm dev
```

<http://localhost:3000> 에서 DB 연결 상태와 가이드 목록을 확인할 수 있습니다. 자세한 내용은 [00. 환경 세팅](docs/guide/00-setup.html) 을 참고하세요.

## 가이드 보기

가이드는 `docs/guide/*.html` 에 있는 독립 HTML 문서입니다 (그림 위주, 외부 리소스 없음, 라이트/다크 모드 지원). 두 가지 방법으로 열 수 있습니다.

- **파일로 직접 열기**: 브라우저에서 `docs/guide/00-setup.html` 을 엽니다 (예: `file:///C:/.../docs/guide/00-setup.html`). 앱을 띄우지 않아도 읽을 수 있습니다.
- **앱에서 열기**: `pnpm dev` 실행 후 <http://localhost:3000/guide/00-setup.html>

가이드 안의 "playground 에서 해보기" 링크는 `http://localhost:3000/playground?...` 로 연결되므로 앱이 실행 중이어야 열립니다.

### 팀 공유용 통합본

`docs/postgresql-search-guide.html` 은 00~10장을 한 파일로 묶은 공유용 문서입니다. 스타일·스크립트·그림이 파일 안에 들어 있어 Docker·서버·인터넷 없이 열립니다. 실습 링크는 결과 설명과 `[로컬 앱]` 표시로 바뀌어 앱 없이도 읽을 수 있습니다.

원본 가이드를 고친 뒤에는 저장소 루트에서 다시 만듭니다 (Node.js 만 필요).

```bash
node scripts/build-onefile.js docs/guide docs/postgresql-search-guide.html
```

## 장별 실습 SQL

`db/chapters/*.sql` 은 컨테이너의 `/chapters` 에 마운트되어 있습니다. 저장소 루트에서 실행합니다 (여러 번 실행해도 됩니다).

```bash
docker compose exec db psql -U search -d search_guide -f /chapters/02_like.sql
```

> Windows Git Bash 에서는 `/chapters/...` 경로가 변환되어 실패하므로 `MSYS_NO_PATHCONV=1 docker compose exec ...` 처럼 앞에 붙이거나 PowerShell 에서 실행하세요.

### 06장 (한국어 검색) — 이미지 재빌드

06장은 `pg_bigm`·PGroonga 확장이 들어 있는 P2 이미지가 필요합니다. P1 까지 쓰던 DB 라면 먼저 이미지를 다시 빌드합니다 (볼륨·데이터는 유지됩니다).
새 볼륨으로 처음 띄우면 `db/init/001_extensions.sql` 이 세 확장을 만들고, 기존 볼륨이면 06장 SQL 이 `CREATE EXTENSION IF NOT EXISTS` 로 만듭니다.

```bash
docker compose up -d --build db
docker compose exec db psql -U search -d search_guide -f /chapters/06_korean.sql
```

### 07장 (실무 기능) — 동의어 사전 파일

07장의 동의어 기능은 이미지에 들어 있는 사전 파일 `docker/postgres/tsearch_data/ko_synonym.syn` 을 씁니다. 이 파일이 없던 이미지라면 먼저 다시 빌드합니다 (볼륨·데이터는 유지됩니다).
사전 파일을 바꾼 뒤에도 이미지를 다시 빌드하고 07장 SQL 을 다시 실행해야 동의어용 컬럼(`search_vector_syn`)이 새 사전으로 다시 만들어집니다.

```bash
docker compose up -d --build db
docker compose exec db psql -U search -d search_guide -f /chapters/07_features.sql
```

### 08장 (성능과 운영) — 100만 건, 처음 실행은 1~2분

08장 SQL 은 상품 100만 건을 담은 별도 테이블 `products_big` 을 만들고, 인덱스 5개를 지웠다가 다시 만들며 인덱스 전/후 시간을 잽니다. 기존 `products`(1만 건)는 바뀌지 않습니다.
처음 실행하면 데이터 생성·통계·인덱스 생성으로 **약 1~2분** 걸리고 **DB 가 약 1 GB 늘어납니다** (177 MB → 1,217 MB). 다시 실행하면 데이터 생성을 건너뛰고 인덱스만 다시 만들며, DB 크기는 그대로입니다.

```bash
docker compose exec db psql -U search -d search_guide -f /chapters/08_perf.sql
```

## playground

<http://localhost:3000/playground> 에서 같은 검색어를 ILIKE / pg_trgm / FTS / FTS+순위·하이라이트 / pg_bigm / PGroonga 6가지 방식과 글(articles 120건) / 상품(products 10,000건) 대상으로 바꿔 가며 실행할 수 있습니다. 결과와 함께 실행 SQL·파라미터, `EXPLAIN (ANALYZE, BUFFERS)` 결과, 실행 시간이 표시됩니다. pg_bigm·PGroonga 방식은 위 06장 이미지 재빌드와 06장 SQL 실행 후에 동작합니다.

## 실무 기능 화면 (07장)

07장 SQL 실행 후 상품(products) 대상으로 동작합니다. 화면마다 미션을 따라 하며 결과·SQL·EXPLAIN 을 확인합니다.

- <http://localhost:3000/features/autocomplete> — 자동완성 (앞부분 일치 단어 후보, `/api/suggest`)
- <http://localhost:3000/features/typo> — 오타 교정("혹시 ○○?")과 동의어(simple / ko_search 비교)
- <http://localhost:3000/features/facets> — 패싯 (카테고리·브랜드별 건수와 필터)
- <http://localhost:3000/features/pagination> — 페이지네이션 (OFFSET vs keyset)

## 성능 비교 화면 (08장)

<http://localhost:3000/bench> 에서 100만 건(`products_big`)을 대상으로 7가지 검색 방식을 "인덱스 사용 / 인덱스 끔" 두 번 실행해 시간·scan 방식·Buffers·건수를 비교합니다. 미션 5개와 자유 검색이 있고, 인덱스 끔 쪽은 15초(`statement_timeout`)를 넘으면 시간 초과로 표시됩니다. 08장 SQL 실행 후에 동작합니다.

## 챕터 로드맵

> 현재 상태: **P0(뼈대)·P1(기본·FTS)·P2(한국어)·P3(실무 기능)·P4(성능·비교)·P5(정리) 작성** — 00~10장과 playground(6방식), 실무 기능 화면 4개, 성능 비교 화면(/bench)이 작성되어 있습니다.

| 장 | 주제 | 상태 |
| :--- | :--- | :--- |
| 00 | 환경 세팅 | 작성됨 |
| 01 | 검색 확장 (확장 지도·검색 설정·설치 확인) | 작성됨 |
| 02 | `LIKE` / `ILIKE` 기본 검색 | 작성됨 |
| 03 | `pg_trgm` 유사도 검색 | 작성됨 |
| 04 | 전문 검색(FTS) 기초 | 작성됨 |
| 05 | 랭킹과 하이라이트 | 작성됨 |
| 06 | 한국어 검색 (`pg_bigm`, PGroonga) | 작성됨 |
| 07 | 실무 기능 (자동완성·오타 교정·동의어·패싯·페이지네이션) | 작성됨 |
| 08 | 성능과 운영 (100만 건 인덱스 전/후·생성 비용·순위 비용·정기 작업) | 작성됨 |
| 09 | 검색엔진 비교와 선택 (Elasticsearch·OpenSearch·Solr·Meilisearch·Typesense 와 장단점) | 작성됨 |
| 10 | 검색 방식 총정리 (원리·처리 과정·장단점·기능별 조합) | 작성됨 |

## 디렉터리 구조

```
.
├── compose.yaml           # Postgres 서비스 정의
├── .env.example           # compose 용 환경변수 예시
├── docker/postgres/       # Postgres 커스텀 이미지 (Dockerfile — pg_bigm 소스 빌드, PGroonga)
├── db/init/               # 최초 기동 시 실행되는 SQL (확장, 테이블, 샘플 데이터)
├── db/chapters/           # 장별 실습 SQL (01~08)
├── docs/guide/            # 가이드 문서 (HTML + guide.css)
├── docs/postgresql-search-guide.html  # 팀 공유용 통합본 (scripts/build-onefile.js 로 생성)
├── scripts/build-onefile.js           # 가이드 00~10장 → 단독 HTML 한 파일
└── web/                   # Next.js 앱
    ├── app/               # 화면 (홈, /playground, /features/*, /bench, /guide/[file] 원본 전달)
    └── lib/               # DB 연결, 가이드 로더, playground·실무 기능·성능 비교 쿼리
```
