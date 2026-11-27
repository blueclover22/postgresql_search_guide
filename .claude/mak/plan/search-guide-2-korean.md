# P2 한국어 검색 — pg_bigm·PGroonga 이미지, 05장 SQL·가이드, playground 모드 추가

> Target: `docker/postgres/Dockerfile`, `db/init/001_extensions.sql`, `db/chapters/05_korean.sql`, `docs/guide/05-korean.html`, `docs/guide/00-setup.html`, `docs/guide/04-ranking.html`, `web/lib/queries.ts`, `web/app/playground/page.tsx`, `README.md`
> Related rules: `.claude/mak/plan/search-guide.md` (마스터 — 충돌 시 마스터 우선), `.claude/mak/plan/search-guide-1-basic-fts.md` (P1 — 가이드 형식·playground 구조·테마)
> Date: 2026-11-27
> Status: approved

---

## 1. 목적 / 비목표

### 목적

- PostgreSQL 18 이미지에 `pg_bigm`, PGroonga 를 설치한다.
- 05장에서 한국어 검색의 핵심 문제(조사가 붙은 어절, 2글자 단어)를 FTS `simple` / `pg_trgm` / `pg_bigm` / PGroonga 4방식으로 비교한다.
- playground 에 `bigm`, `pgroonga` 모드를 추가해 6방식을 화면에서 비교한다.

### 비목표

- 형태소 분석(`textsearch_ko`, mecab-ko-dic, PGroonga TokenMecab) 설치 — 소개만 (apt 패키지 없음, 빌드 복잡)
- products 대상 한국어 확장 인덱스 실습 (articles 로 충분, products 는 playground 모드에서 Seq Scan 허용)
- 자동완성·오타 교정·페이지네이션 (P3)

---

## 2. 현재 상태 분석

- `docker/postgres/Dockerfile` 은 `FROM postgres:18-bookworm` 한 줄. `001_extensions.sql` 은 `pg_trgm` 만 생성.
- 확인 사실 (2026-11-27):
  - PGDG apt 에 pg_bigm 패키지 없음 → 소스 빌드 필요. 최신 릴리스 `v1.2-20261118` (2026-11-17), 직전 `v1.2-20250903`.
  - Groonga apt 저장소(`groonga-apt-source-latest-bookworm.deb`)에 `postgresql-18-pgdg-pgroonga` 4.0.6-1 존재.
  - mecab-ko-dic apt 패키지 없음.
- 기존 DB 볼륨에는 articles 120 / products 10,000 과 01~04장 인덱스가 있다. init 스크립트는 빈 볼륨에서만 실행된다.

---

## 3. 설계 방향

### 3.1 이미지 빌드

| 옵션 | 설명 | 장점 | 단점 |
| :--- | :--- | :--- | :--- |
| **A. 멀티 스테이지** (채택) | builder 스테이지(`postgresql-server-dev-18`, `make`, `gcc`)에서 pg_bigm 컴파일 → 최종 스테이지에 `.so`·`.control`·`.sql` 만 복사. PGroonga 는 최종 스테이지에서 Groonga apt 소스 등록 후 설치 | 최종 이미지에 빌드 도구 없음 | Dockerfile 이 조금 길다 |
| B. 단일 스테이지 | 빌드 후 도구 purge | 짧다 | 레이어 비대, 정리 누락 위험 |

- pg_bigm 버전은 `ARG PG_BIGM_VERSION=1.2-20261118` 로 고정. 빌드·동작 실패 시 `1.2-20250903` 으로 내리고 기록.
- 복사 경로는 `pg_config --pkglibdir` / `--sharedir`/extension 기준.
- `shared_preload_libraries` 는 설정하지 않는다 (두 확장 모두 `CREATE EXTENSION` 만으로 동작). pg_bigm GUC(`pg_bigm.similarity_limit`)는 세션에서 확장 로드 후 `SET` 가능 — 구현 시 확인.

### 3.2 기존 DB 적용

- `docker compose up -d --build db` 로 이미지 교체, 볼륨·데이터 유지.
- `db/init/001_extensions.sql` 에 `pg_bigm`, `pgroonga` 추가 (새 볼륨용). `05_korean.sql` 첫 부분에도 `CREATE EXTENSION IF NOT EXISTS` (기존 볼륨용).

### 3.3 05장 SQL (`db/chapters/05_korean.sql`)

- 대상: `articles` (title, body).
- 순서: 확장 확인 → ① FTS `simple` 한계(검색 11 / 검색은 2) → ② `pg_trgm` 과 2글자 단어(`show_trgm('검색')`, 인덱스 사용 여부) → ③ `pg_bigm`(`show_bigm('검색은')`, `LIKE '%검색%'` + `gin_bigm_ops` 인덱스 전후 EXPLAIN, `bigm_similarity`) → ④ PGroonga(`&@~` 연산자, `pgroonga` 인덱스 전후 EXPLAIN, `pgroonga_score`) → ⑤ 4방식 건수·인덱스 크기(`pg_relation_size`) 비교 쿼리.
- 인덱스 이름: `articles_body_bigm_idx`, `articles_pgroonga_idx` (title·body). `DROP INDEX IF EXISTS` → EXPLAIN(전) → `CREATE INDEX IF NOT EXISTS` + `ANALYZE` → EXPLAIN(후). 2회 연속 실행 가능.
- articles 120건은 플래너가 Seq Scan 을 고를 수 있으므로, 인덱스 효과 EXPLAIN 은 `SET LOCAL enable_seqscan = off` 를 트랜잭션 안에서 사용해 "인덱스로 처리 가능함"을 보여주고 주석으로 이유를 설명한다.

### 3.4 05장 가이드 (`docs/guide/05-korean.html`)

- P1 가이드 형식(§3.4)·테마(§9.2, `guide.js`) 그대로.
- 핵심 그림: ① 어절 구조("검색은" = 체언 + 조사, 공백 분리 결과) ② "검색은" 2-gram vs 3-gram 분해 ③ 4방식 처리 비교(조사 처리·2글자 단어·순위·인덱스) ④ PGroonga 동작 개요(Groonga 인덱스 연동) ⑤ 형태소 분석 소개(textsearch_ko, mecab-ko-dic — 설치하지 않는 이유)
- 실측 수치표(건수·인덱스 크기·실행 시간)와 playground 링크(`mode=bigm|pgroonga`).
- 연결: `04-ranking.html` 다음 링크 → 05, 05 의 다음 링크 없음(06 예정 문구), `00-setup.html` 확장 지도의 05장 표기·링크 갱신. 홈 목록은 자동 반영.

### 3.5 playground 모드 추가 (`queries.ts`, `playground/page.tsx`)

| mode | 쿼리 핵심 | 정렬 / score |
| :--- | :--- | :--- |
| `bigm` | `title LIKE '%' \|\| $1 \|\| '%' OR body LIKE ...` (pg_bigm 인덱스가 LIKE 를 처리), `bigm_similarity($1, title/body)` 표시 | similarity DESC, id |
| `pgroonga` | `ARRAY[title, body] &@~ $1` (또는 컬럼별 `&@~`), `pgroonga_score(tableoid, ctid)` | score DESC, id |

- `MODES`·`MODE_LABELS`·특징표·추천 검색어·0건 안내·관련 장 링크(05장)에 반영. 비교표는 6행.
- 추천어: `검색`(bigm·pgroonga 28건 vs FTS 11건 — 줄기 부분 일치로 조사 문제 해결), `검색은`(bigm·pgroonga 도 2건 — 조사까지 넣으면 그대로 일치하는 글만 찾는 한계, trgm word_similarity 만 28건). 그 외 실측 후 확정.
- products 는 한국어 확장 인덱스가 없으므로 Seq Scan — 특징표/해석 문구에 명시.
- `pgroonga_score` 는 pgroonga 인덱스 사용 시에만 의미 있는 값 — 인덱스 없을 때 0 이 나오면 화면 설명에 명시 (구현 시 확인).
- 안전 원칙(P1 §3.3) 유지: 사용자 입력은 `$1` 만, READ ONLY 트랜잭션.

### 3.6 오류 처리

- 확장 미설치(이미지 재빌드 전) 상태에서 bigm/pgroonga 모드 실행 → 기존 오류 박스 + "이미지 재빌드 필요 (`docker compose up -d --build db` 후 05장 SQL 실행)" 안내 한 줄.

---

## 4. 변경 범위

### 4.1 수정 파일

| # | 파일 | 변경 | 내용 |
| :-- | :--- | :--- | :--- |
| 1 | `docker/postgres/Dockerfile` | modify | 멀티 스테이지 pg_bigm 빌드 + PGroonga apt 설치 |
| 2 | `db/init/001_extensions.sql` | modify | `pg_bigm`, `pgroonga` 확장 추가 |
| 3 | `web/lib/queries.ts` | modify | `bigm`, `pgroonga` 모드 |
| 4 | `web/app/playground/page.tsx` | modify | 특징표·추천어·안내·장 링크 반영, 확장 미설치 안내 |
| 5 | `docs/guide/00-setup.html` | modify | 확장 지도 05장 링크·설치 상태 갱신 |
| 6 | `docs/guide/04-ranking.html` | modify | 다음 장 링크 |
| 7 | `README.md` | modify | 진행 상태, 이미지 재빌드 안내 |

### 4.2 신규 파일

| # | 파일 | 내용 |
| :-- | :--- | :--- |
| 1 | `db/chapters/05_korean.sql` | 05장 실습 SQL |
| 2 | `docs/guide/05-korean.html` | 05장 가이드 |

---

## 5. 검증 계획

### 5.0 Step → verify

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | 이미지 빌드 | `docker compose up -d --build db` → healthy, `\dx` 에 pg_trgm·pg_bigm·pgroonga, articles 120 / products 10,000 유지, 이미지에 gcc 없음(`which gcc` 실패) | ✅ done |
| 2 | 05장 SQL | `-v ON_ERROR_STOP=1` 2회 연속 성공, 인덱스 생성 후 EXPLAIN 에 `articles_body_bigm_idx`·`articles_pgroonga_idx` 사용, "검색은" 이 bigm·pgroonga 에서 "검색" 포함 글을 찾음 | ✅ done |
| 3 | 가이드 05 + 연결 | ego-browser 로 http·file:// 그림·CSS·라이트/다크·04→05 링크 정상, 00장 확장 지도 갱신, 홈 목록에 05장 | ✅ done |
| 4 | playground 6모드 | `pnpm lint`·`pnpm build` 통과, ego-browser 로 비교표 6행·특징표·추천어(검색·검색은) 동작, bigm·pgroonga 결과·score 표시 | ✅ done |
| 5 | 새 볼륨 재현 | `docker compose down -v` → `up -d --build db` 후 init 에서 확장 3개 생성, 01~05장 SQL 순서대로 성공 | ✅ done |

### 5.1 자동 검증

- `web/`: `pnpm lint` → `pnpm build`

### 5.2 회귀 주의

- 01~04장 SQL·playground 기존 4모드 결과 유지
- 테마 전환·가이드 라우트 동작 유지

---

## 6. 결정 필요 사항

- 없음 (멀티 스테이지, 기존 DB 유지, playground 2모드 추가 — 사용자 승인).

---

## 7. 가정 / 미검증 영역

- **가정**: `pg_bigm v1.2-20261118` 이 PG 18 에서 빌드·동작한다. 실패 시 `v1.2-20250903`.
- **가정**: `postgresql-18-pgdg-pgroonga` 가 공식 이미지의 PG 18 마이너 버전(18.7)과 호환된다 (apt 의존성 해석으로 확인).
- **미검증**: `pgroonga_score` 가 Seq Scan 일 때 반환하는 값, `&@~` 의 인덱스 없는 동작.
- **미검증**: 120건에서 bigm/pgroonga 인덱스를 플래너가 선택하는지 — `enable_seqscan = off` 보조 사용.

---

## 8. 참고

- `.claude/mak/plan/search-guide.md` §3.7 — 확장 적용 시점
- `.claude/mak/plan/search-guide-1-basic-fts.md` §3.3~3.5, §9 — playground·가이드·테마 구조
- pg_bigm: https://github.com/pgbigm/pg_bigm
- PGroonga: https://pgroonga.github.io/ , Groonga apt: https://packages.groonga.org/

---

## 9. 실측에 따른 설계 보정 (2026-11-27, Step 1–2 결과)

- **전제 수정**: "bigm·PGroonga 는 조사와 무관하게 찾는다"는 틀렸다. `LIKE '%검색은%'`·`&@~ '검색은'` 은 "검색은" 이 그대로 있는 2건만 찾는다. 조사 문제를 푸는 방법은 **줄기만 넣는 부분 일치**(`검색` → FTS 11건 vs bigm·pgroonga 28건). 05장 가이드는 이 사실을 중심으로 설명하고, "검색은" 은 n-gram 방식의 한계 예시로 쓴다. 형태소 분석이 필요한 이유(조사 분리)로 연결.
- `pgroonga_score` 는 PGroonga 인덱스로 처리될 때만 값이 있다(그 외 0). playground pgroonga 모드는 인덱스 식과 같은 `ARRAY[title, body] &@~ $1` 을 쓰고, products(인덱스 없음)는 score 0 임을 화면에 명시.
- `&@~` 는 인덱스 없이도 동작(Seq Scan, 느림).
- PGroonga 인덱스 크기는 `pg_relation_size` 가 0 — Groonga 파일(`pgrn*`) 합산으로 측정(약 119 MB, 사전 할당).
- 2글자 패턴 `'%검색%'` 에서 trgm 인덱스는 후보를 거르지 못함(120행 후보, Recheck 93 제거) vs bigm 인덱스 27행 — 05장 핵심 비교 수치.
- 05장 SQL 에 `articles_body_trgm_idx` 추가(비교용). playground bigm 모드의 `title OR body` 가 인덱스를 타도록 `articles_title_bigm_idx` 도 05장 SQL 에 추가한다 (2차 구현).

---

## 10. playground 실행/가이드 영역 분리 (2026-11-27, 사용자 요청 — P2 Step 3–5 이후 별도 커밋)

- 문제: 결과와 설명이 위아래로 섞여 처음 보는 사람이 구분하기 어렵다.
- 결정(사용자 선택): **좌우 2단**. 왼쪽 = 실행 영역(폼·추천어·방식 비교표·상세 결과·SQL·EXPLAIN), 오른쪽 = 가이드 패널(📘 사용법·필드 도움말·비교표 해석·결과 컬럼 의미·SQL/EXPLAIN 읽는 법·특징표·대상표·0건 안내). 가이드 패널은 스크롤을 따라오는 고정(sticky) 패널, 좁은 화면(`lg` 미만)에서는 위아래로 쌓임.
- 두 영역은 배경색·제목 라벨("실행 결과" / "📘 가이드")로 시각적으로 구분하고, 실행 영역 안에는 설명 문단을 두지 않는다(짧은 라벨만).
- 비교표 해석에 "결과 건수 ≠ 검색 품질(재현율·정확도·순위·속도), 비교표 건수는 20건 상한" 설명 추가.
- 기능·쿼리는 변경 없음 (레이아웃·문구만).

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 6 | 실행/가이드 2단 분리 | lint·build 통과, ego-browser 로 1280px 에서 좌우 2단·가이드 패널 sticky, 800px 에서 세로 쌓임, 실행 영역에 설명 문단 없음, 라이트/다크 모두 구분 명확 | ✅ done |

---

## 11. 장 번호 재편 — 환경 세팅과 검색 확장 분리 (2026-11-27, 사용자 요청)

- 00장에서 검색 확장 내용(확장 지도·확장 표·검색 관련 설정·확장 확인 방법)을 분리해 **01장 "검색 확장"** 을 신설하고, 기존 01~05장을 02~06장으로 한 칸씩 민다. 예정 장도 실무 기능 07 / 성능·운영 08 로 바뀐다.
- **일괄 변경**(사용자 선택): 가이드 HTML 파일명·제목·장 번호 표기·이전/다음 링크, `db/chapters/*.sql` 파일명과 내부 장 번호 주석·`\echo`, 01장용 확인 SQL `db/chapters/01_extensions.sql` 신규(`\dx`, `pg_available_extensions` 조회 — 읽기 전용), playground 장 링크·설명 문구, 홈, README, 마스터·P1·P2 설계 문서의 장 번호 표기, 가이드 안의 `docker compose exec ... -f /chapters/NN_*.sql` 명령.
- 파일 이동은 `git mv` 로 이력 유지. 내용 변경은 번호·링크·분리에 한정(문장 재작성 없음).

| 새 | 기존 | 가이드 파일 | SQL 파일 |
| :-- | :-- | :--- | :--- |
| 00 | 00(세팅 부분) | `00-setup.html` | — |
| 01 | 00(확장 부분) | `01-extensions.html` (신규) | `01_extensions.sql` (신규) |
| 02 | 01 | `02-like.html` | `02_like.sql` |
| 03 | 02 | `03-trgm.html` | `03_trgm.sql` |
| 04 | 03 | `04-fts.html` | `04_fts.sql` |
| 05 | 04 | `05-ranking.html` | `05_ranking.sql` |
| 06 | 05 | `06-korean.html` | `06_korean.sql` |
| 07 / 08 | 06 / 07 (예정) | — | — |

- 순서: P2 Step 3–5 커밋 → **§11 장 번호 재편** → §10 2단 분리 (모두 playground 를 건드리므로 순차).

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 7 | 장 번호 재편 | 구 파일명(`01-like.html`, `/chapters/01_like.sql` 등) 참조 0건(grep), 새 가이드 7개 http 200·이전/다음 링크 연속, 02→06 SQL 순서 실행 성공(+01 확인 SQL), lint·build 통과, 홈 목록 00~06 | ✅ done |

### 10.1 §10 보정 — 비교표는 요청 시에만 (2026-11-27, 사용자 선택 B)

- 실행 영역 기본 화면: 폼·추천어·**선택한 방식의 상세 결과**·SQL·EXPLAIN 만. 6방식 실행 비교표는 **"전체 방식 비교" 버튼**(GET 파라미터 `compare=1`)을 눌렀을 때만 실행·표시한다. 기본 검색은 선택 방식 1개만 실행.
- 가이드 패널: 사용법, 방식 특징표(정적, 6방식), 대상 소개표, 비교표 읽는 법(건수 ≠ 품질, 20건 상한), 결과·SQL·EXPLAIN 읽는 법.
- §10 의 나머지(좌우 2단, sticky, 좁은 화면 쌓임, 시각 구분, 기능·쿼리 불변 — 단 `compare` 파라미터 추가는 예외)는 유지.

### 10.2 products PGroonga 인덱스 (사용자 선택 a)

- 06장 SQL 에 `products_pgroonga_idx` (`USING pgroonga ((ARRAY[name, description]))`) 추가 — 멱등. playground pgroonga/products 가 인덱스로 처리되어 score 가 의미 있는 값이 되고 수 ms 로 빨라진다. Groonga 파일 증가분을 실측해 06장 가이드 인덱스 크기 표에 반영.
- verify: EXPLAIN 에 `products_pgroonga_idx`, `무선 이어폰` pgroonga/products score ≠ 0, 실행 시간 측정값 기록.
- 결과(2026-11-27 ✅): EXPLAIN `Index Scan using products_pgroonga_idx`, 1722 ms → 1.03 ms, "무선 이어폰" score 4. Groonga 파일 15개 119 MB → 20개 157 MB(+38 MB). playground products 전체 방식 비교 4.3 초 → 0.47 초.
