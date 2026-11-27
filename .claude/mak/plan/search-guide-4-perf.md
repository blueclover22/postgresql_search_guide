# P4 성능 — 100만 건 products_big, 08장 SQL·가이드, /bench 화면

> Target: `db/chapters/08_perf.sql`(신규), `web/lib/bench.ts`(신규), `web/app/bench/page.tsx`(신규), `docs/guide/08-perf.html`(신규), `docs/guide/07-features.html`(다음 장 링크), `docs/guide/00-setup.html`·`01-extensions.html`(목차 카드), `web/app/page.tsx`, `README.md`
> Related rules: `.claude/mak/plan/search-guide.md` (마스터 — 충돌 시 마스터 우선), `.claude/mak/plan/search-guide-3-features.md` §3.1 (공통 학습 화면 틀·미션 문구 규칙)
> Date: 2026-11-27
> Status: approved

---

## 1. 목적 / 비목표

### 목적

- 100만 건에서 **인덱스 전/후 실행 시간**을 직접 비교해, 02~07장 인덱스가 데이터가 커질 때 왜 필요한지 체감하게 한다 (마스터 §5.0 P4 기준).
- 대량 데이터 운영에서 알아야 할 것을 다룬다: 인덱스 생성 시간·크기, 많이 일치할 때 순위 정렬 비용, 통계(ANALYZE), 무중단 인덱스 생성(CONCURRENTLY), 인덱스 사용 통계.

### 비목표

- 서버 튜닝 전반(shared_buffers 등 postgresql.conf 변경), 파티셔닝, 복제
- 동시 접속 부하 테스트(pgbench 등)
- 기존 products(1만 건)와 02~07장 숫자·미션 변경

---

## 2. 현재 상태 분석

- products 1만 건은 상품 단어 배열을 무작위로 조합해 만든다 (`db/init/030_seed_products.sql`, `setseed(0.42)`). 같은 생성기로 100만 건을 만들 수 있다.
- 지금 DB 크기는 177 MB 이고 볼륨 여유는 934 GB 다. `maintenance_work_mem` 64MB, `work_mem` 4MB, `shared_buffers` 128MB(기본값), CPU 32.
- 기존 products 인덱스는 장마다 다르다. 02장은 name B-tree, 03장은 name trgm, 04장은 search_vector GIN, 06장은 PGroonga, 07장은 복합 GIN 등이다.
  - playground 의 ILIKE 쿼리는 `name OR description` 이라 name 인덱스만으로는 처리되지 않는다.
  - 그래서 벤치에서는 **인덱스가 온전히 처리하는 형태의 쿼리**를 따로 정의한다 (§3.2).
- PGroonga 는 products 1만 건에 인덱스 파일 약 38 MB 였다. 100만 건이면 **추정** 3~4 GB 다 (사용자 선택: 포함).

---

## 3. 설계 방향

### 3.1 데이터 (사용자 선택: 별도 테이블 100만 건)

- `products_big` 는 `CREATE TABLE ... (LIKE products INCLUDING ALL)` 로 만든다. 컬럼·생성 컬럼·identity 구조가 products 와 같다.
  - 데이터는 products 와 같은 생성기로 100만 건을 넣는다 (`setseed` 고정).
  - **데이터 생성은 테이블이 비어 있을 때만** 한다. 그래서 08장 SQL 을 다시 실행해도 데이터를 다시 만들지 않는다.
  - 생성이 끝나면 `ANALYZE` 를 실행한다.
- 07장의 `search_vector_syn` 은 `LIKE products` 에 함께 복사되지만 **지운다**. 남겨 두면 07장을 다시 실행할 때 `ko_search` 설정을 DROP 하다가 의존성 오류가 난다 (실측). 인덱스는 `EXCLUDING INDEXES` 로 복사하지 않는다.
  - **추정**: 07장 미실행 DB 에서는 복사되지 않는다. 벤치는 이 컬럼을 쓰지 않는다.

### 3.2 벤치 대상 (방식 × 인덱스)

| 방식 | 쿼리 형태 (products_big) | 인덱스 (08장 SQL 이 생성) | 관련 장 |
| :--- | :--- | :--- | :--- |
| LIKE 앞부분 | `name LIKE $1 \|\| '%'` | B-tree `name text_pattern_ops` | 02 |
| ILIKE 부분 일치 | `name ILIKE '%' \|\| $1 \|\| '%'` | GIN `name gin_trgm_ops` | 02·03 |
| pg_trgm 유사도 | `$1 <% name` (문턱 0.5) | 위 trgm GIN 공용 | 03 |
| FTS | `search_vector @@ websearch_to_tsquery('simple', $1)` | GIN `search_vector` | 04 |
| FTS + 순위 | 위 + `ORDER BY ts_rank DESC, id` | 위 GIN 공용 | 05 |
| pg_bigm | `description LIKE '%' \|\| $1 \|\| '%'` | GIN `description gin_bigm_ops` | 06 |
| PGroonga | `ARRAY[name, description] &@~ $1` | PGroonga `(ARRAY[name, description])` | 06 |

- 인덱스는 5개다. trgm GIN 은 ILIKE 와 `<%` 가, search_vector GIN 은 FTS 와 FTS+순위가 함께 쓴다. 이름은 `products_big_{name_pattern,name_trgm,search_vector,desc_bigm,pgroonga}_idx` 다.
- 모든 쿼리는 `LIMIT 20` 을 붙인다. 화면은 건수(최대 20), 실행 시간, scan 노드, Buffers 를 보여 준다. 실제 일치 건수는 `count(*)` 를 따로 실행한다 (인덱스를 쓰는 경우에만).
- **인덱스 전/후 비교 방법**: 화면에서 DDL 은 하지 않는다 (마스터 §3.4). 같은 `BEGIN READ ONLY` 트랜잭션 안에서 이렇게 실행한다.
  - "인덱스 끔": `SET LOCAL enable_indexscan = off; SET LOCAL enable_bitmapscan = off; SET LOCAL enable_indexonlyscan = off`
  - "인덱스 사용": 기본 설정
  - 두 번 모두 `SET LOCAL statement_timeout = '15s'` 를 둔다. 시간을 넘기면 "15초 넘어 중단" 으로 표시한다. 이것도 학습 결과다. 예를 들어 PGroonga 를 인덱스 없이 1만 건에서 실행하면 1.7초가 걸렸으므로, 100만 건이면 시간 초과가 예상된다.
- 08장 SQL 실행 전(products_big 없음, 또는 인덱스 없음)에는 화면에 "08장 SQL 을 먼저 실행하세요" 안내와 명령을 보여 준다.
  - 일부 인덱스가 없으면 해당 행에 "인덱스 없음" 을 표시한다 (`pg_indexes` 조회).

### 3.3 08장 SQL (`db/chapters/08_perf.sql`, 다시 실행 가능)

| 절 | 내용 |
| :--- | :--- |
| 8-1 대량 데이터 | products_big 생성(비어 있을 때만) + ANALYZE, `\timing` 으로 생성 시간 표시, 테이블 크기 |
| 8-2 인덱스 전 | 인덱스를 모두 DROP 한 상태에서 대표 쿼리 EXPLAIN ANALYZE (Seq Scan·시간) |
| 8-3 인덱스 생성 | `SET maintenance_work_mem = '512MB'` (세션 한정, 이유 주석), 5개 인덱스 생성 시간(`\timing`)·크기(`pg_relation_size`; PGroonga 는 0 으로 나오므로 별도 설명) |
| 8-4 인덱스 후 | 같은 쿼리 EXPLAIN ANALYZE 비교 |
| 8-5 많이 일치할 때 | '무선' 처럼 수만 건이 일치하면 `ORDER BY ts_rank LIMIT 20` 도 일치한 행 전부의 점수를 계산·정렬한다. FTS(id 순) 와 시간 비교 |
| 8-6 운영 | `pg_stat_user_indexes` 사용 횟수, `CREATE INDEX CONCURRENTLY` 예시(쓰기를 막지 않음, 트랜잭션 밖), `ANALYZE` 와 통계 |

- 측정 결과(생성 시간·크기·전후 시간)는 SQL 주석과 08장 가이드에 기록한다. 화면의 인덱스 크기는 요청할 때 `pg_relation_size` 로 조회한 값이다.

### 3.4 /bench 화면 (`web/app/bench/page.tsx`, 공통 학습 틀)

- 탭은 [미션으로 배우기] [자유 검색] 이다. 블록 번호는 보이는 블록 기준으로 ① 부터 센다 (P3 규칙).
- **자유 검색**:
  - 검색어 + 방식을 고르고 [측정] 을 누르면 그 방식만 "인덱스 사용 / 인덱스 끔" 두 번 실행한다. 7방식을 한꺼번에 실행하지 않는다 (시간 초과 누적 방지).
  - 결과는 두 행 비교표(시간·scan·Buffers·건수)와 "몇 배 빠름" 이다. 두 EXPLAIN 은 접어 둔다.
- **미션 (5개)**:
  1. LIKE 앞부분
  2. ILIKE vs trgm 인덱스
  3. FTS
  4. FTS+순위 '무선'(많이 일치)
  5. PGroonga 인덱스 끔(시간 초과)
  - 각 미션의 `볼 것`·`왜`·`contrast` 는 P3 미션 문구 규칙을 따른다 (장점·대가, 다른 방식과 비교, 실측 숫자).
- **인덱스 표**: 인덱스 이름, 크기, 생성 시간을 보인다. 생성 시간은 08장 SQL 실측값이고, 정적 값임을 표시한다.
- 쿼리는 `web/lib/bench.ts` 에 사전 정의한다. 사용자 입력은 `$1` 로만 받고, 방식은 허용 목록으로 검증한다. 패턴은 기존 `readOnly`/`runSearch` 를 따른다.

### 3.5 08장 가이드 (`docs/guide/08-perf.html`)

- 기존 장 형식(인라인 SVG 그림 위주, 라이트/다크, file:// 와 http 둘 다 동작)을 따른다.
- 그림 4~5개:
  - 데이터 1만 → 100만 일 때 Seq Scan 이 읽는 양
  - 방식별 인덱스 전/후 시간 막대(로그 축 또는 배수 표기)
  - 인덱스 크기·생성 시간
  - 순위 정렬 비용 (일치 행 전체 계산)
  - 운영 체크리스트
- 표는 가로 스크롤이 생기지 않게 좁게 만든다. 07장 다음 링크를 08 로 바꾸고, 00·01장 목차 카드도 바꾼다. 홈·README 에 링크를 넣는다.

---

## 4. 변경 범위

### 4.1 수정 파일

- `docs/guide/07-features.html`(다음 장), `docs/guide/00-setup.html`·`01-extensions.html`(목차 카드 08), `web/app/page.tsx`, `README.md`
- `.claude/mak/plan/search-guide.md` §5.0 P4 상태

### 4.2 신규 파일

- `db/chapters/08_perf.sql`, `web/lib/bench.ts`, `web/app/bench/page.tsx`, `docs/guide/08-perf.html`

---

## 5. 검증 계획

### 5.0 Step → verify

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | 08장 SQL + 100만 건 | `-v ON_ERROR_STOP=1` 2회 연속 성공(2회째는 데이터 재생성 없음), `count(*)` = 1,000,000, 8-2 Seq Scan / 8-4 인덱스 scan, 5개 인덱스 생성 시간·크기 기록, 02~07장 재실행 영향 없음 | ✅ done |
| 2 | bench 쿼리 모듈 + /bench | `tsc`·`pnpm lint`·`pnpm build` 통과. 7방식 각각 인덱스 사용/끔 측정이 응답한다. 15초 초과 쿼리는 중단 표시가 나고 화면은 정상이다. 미션 5개 ✅, `view=free` 동작. ego-browser 로 가로 넘침 0·라이트/다크 확인 | ⬜ todo |
| 3 | 08장 가이드 + 링크 | ego-browser 로 http·file:// 그림·라이트/다크 확인. 07→08 링크, 00·01 목차 카드, 홈·README 링크 | ⬜ todo |
| 4 | 리뷰 + 문서 갱신 | mak:reviewer Critical 0, 마스터 §5.0 P4 ✅ | ⬜ todo |

- 단계마다 검증한 뒤 커밋한다. push 는 별도 요청이 있을 때만 한다.

### 5.1 자동 검증

- `web/` 에서 `pnpm lint`, `pnpm build` 를 실행한다. 종료 코드를 직접 확인한다.

### 5.2 회귀 주의

- products(1만 건)와 02~07장 SQL·화면 숫자가 바뀌지 않아야 한다 (products_big 은 별도 테이블).
- /bench 가 느린 쿼리를 실행하는 동안 Pool 연결을 오래 점유한다. `statement_timeout` 으로 상한(15초)을 둔다.

---

## 6. 결정 필요 사항

- 없음 (데이터 위치: 별도 테이블 100만 건, PGroonga 포함 — 사용자 확정).

---

## 7. 가정 / 미검증 영역

- **확인 (Step 1 실측)**: 100만 건 생성은 INSERT 11~14초 + `VACUUM (ANALYZE)` 약 30초다 (ANALYZE 의 description 열 통계가 대부분). 힙 464 MB.
  - PGroonga 인덱스는 3~4 GB·수 분이 아니라 **Groonga 파일 390 MB·5~6초**다. 다른 인덱스는 bigm 60 / B-tree 43 / trgm 35 / FTS GIN 26 MB, 생성 0.5~4.2초.
  - 08장 실행 후 DB 크기는 177 MB → 1,217 MB 이고, 다시 실행해도 그대로다.
- **추정**: `enable_*scan = off` 는 인덱스를 완전히 금지하지 않는다(비용만 크게 올린다). 다른 길이 없으면 플래너가 인덱스를 쓸 수 있다. 하지만 이 쿼리들은 Seq Scan 이 가능하므로 Seq Scan 이 선택된다. Step 2 에서 EXPLAIN 으로 확인한다.
  - Step 1 확인: PGroonga 쿼리는 `READ ONLY` 트랜잭션 + 세 설정 off 에서 Parallel Seq Scan 으로 43.9초가 걸렸다. 나머지 방식은 Step 2 에서 확인한다.
- **미검증**: PGroonga 의 `&@~` 를 인덱스 없이 Seq Scan 할 때 `statement_timeout` 으로 깔끔하게 취소되는지. Step 2 에서 확인한다.
  - Step 1 확인 (psql): 5초·15초 모두 제때 "canceling statement due to statement timeout" 으로 취소되고 세션은 정상이다. 웹(pg Pool)에서의 동작은 Step 2 에서 확인한다.
