# P0 뼈대 — Docker Postgres + Next.js + 가이드 렌더링

> Target: `compose.yaml`, `docker/postgres/`, `db/init/`, `web/`, `docs/guide/00-setup.md`, `README.md`, `.env.example`, `.gitignore`
> Related rules: `.claude/mak/plan/search-guide.md` (마스터 문서 — 충돌 시 마스터 우선)
> Date: 2026-11-27
> Status: approved

---

## 1. 목적 / 비목표

### 목적

- `docker compose up -d db` + `pnpm dev` 두 단계로 학습 환경이 기동되는 뼈대를 만든다.
- Next.js에서 DB 연결을 확인하고(PG 버전·확장 목록), `docs/guide/*.md` 를 화면에서 읽을 수 있게 한다.
- 00장(환경 세팅) 가이드를 작성한다.

### 비목표

- 샘플 데이터, 검색 쿼리, `/playground` (P1)
- 한국어 확장(`pg_bigm`, PGroonga) 설치 (P2)
- 테스트 프레임워크 도입 (P1에서 재검토)

---

## 2. 현재 상태 분석

- 빈 저장소. 기존 코드·규칙 문서 없음.

---

## 3. 설계 방향

### 3.1 Postgres 이미지

- `docker/postgres/Dockerfile`: `FROM postgres:18-bookworm`. P0에서는 추가 설치 없음(`pg_trgm` 은 contrib 포함). P2에서 확장 설치 단계를 이 파일에 추가하기 위해 커스텀 이미지로 시작한다.
- `db/init/` 를 `/docker-entrypoint-initdb.d` 에 마운트 → 볼륨이 비어 있는 최초 기동 시 실행.
- healthcheck: `pg_isready`.
- 포트: 호스트 `5432` (`.env` 의 `POSTGRES_PORT` 로 변경 가능 — 로컬 Postgres 충돌 대비).
- PG 18 공식 이미지의 데이터 경로는 `/var/lib/postgresql` (18+ 변경 사항) 로 볼륨을 마운트한다.

### 3.2 Next.js 앱 (`web/`)

- `create-next-app` (TypeScript, App Router, Tailwind, ESLint, `src/` 미사용) 로 생성 후 최소 수정.
- `web/lib/db.ts`: `pg.Pool` 싱글턴(dev HMR 중복 생성 방지용 `globalThis` 캐시), `DATABASE_URL` 사용.
- `web/app/page.tsx` (Server Component): `SELECT version()` 과 `pg_extension` 목록 표시, 실패 시 안내 메시지. 가이드 목록 링크.
- `web/lib/guide.ts`: `../docs/guide` 디렉터리의 `*.md` 목록·내용 읽기. slug는 `^[a-z0-9-]+$` 로 검증(경로 탐색 방지), 없으면 `notFound()`.
- `web/app/guide/[slug]/page.tsx`: `react-markdown` + `remark-gfm` 렌더링.
- 환경변수: 루트 `.env.example` 은 compose용, `web/.env.example` 에 `DATABASE_URL`.

### 3.3 오류 처리

- DB 연결 실패 → 홈에 오류 메시지 + `docker compose up -d db` 안내. 재시도 로직 없음.
- 잘못된/없는 가이드 slug → 404.

---

## 4. 변경 범위

### 4.2 신규 파일

| # | 파일 | 내용 |
| :-- | :--- | :--- |
| 1 | `compose.yaml` | `db` 서비스, named volume, healthcheck, init 마운트 |
| 2 | `docker/postgres/Dockerfile` | `postgres:18-bookworm` 기반 |
| 3 | `db/init/001_extensions.sql` | `CREATE EXTENSION IF NOT EXISTS pg_trgm;` |
| 4 | `.env.example` | `POSTGRES_USER/PASSWORD/DB/PORT` |
| 5 | `.gitignore` | `.env`, `node_modules`, `.next` 등 |
| 6 | `web/` (create-next-app 산출물) | Next.js 16 앱 |
| 7 | `web/lib/db.ts` | pg Pool |
| 8 | `web/lib/guide.ts` | 가이드 파일 로더 |
| 9 | `web/app/page.tsx` | 홈 (DB 상태 + 가이드 목록) — 템플릿 파일 교체 |
| 10 | `web/app/guide/[slug]/page.tsx` | 가이드 렌더링 |
| 11 | `web/.env.example` | `DATABASE_URL` |
| 12 | `docs/guide/00-setup.md` | 00장 환경 세팅 |
| 13 | `README.md` | 프로젝트 소개, 빠른 시작, 챕터 로드맵 |

### 4.3 수정하지 않음

- `.claude/mak/plan/search-guide.md` — Phase Status 갱신 외 변경 없음.

---

## 5. 검증 계획

### 5.0 Step → verify

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | compose + Postgres 이미지 | `docker compose up -d db` 후 `healthy`, `psql -c "select version()"` 결과가 PostgreSQL 18.x | ✅ done |
| 2 | 초기화 SQL | `psql -c "\dx"` 에 `pg_trgm` 표시 | ✅ done |
| 3 | Next.js 뼈대 + DB 연결 | `pnpm lint`, `pnpm build` 성공, `/` 응답 HTML에 `PostgreSQL 18` 과 `pg_trgm` 포함 | ✅ done |
| 4 | 가이드 렌더링 | `/guide/00-setup` 200 + 제목 렌더링, `/guide/nope` 404 | ✅ done |
| 5 | 문서 | README·00-setup 의 명령 순서로 볼륨 삭제 후 재기동 재현 성공 | ✅ done |

### 5.1 자동 검증

- `web/`: `pnpm lint` → `pnpm build`

### 5.2 수동 검증

| # | 시나리오 | 기대 결과 |
| :-- | :--- | :--- |
| V1 | DB 중지 상태에서 `/` 접속 | 오류 대신 연결 실패 안내 표시 |
| V2 | `/guide/..%2F..%2Fpackage` 접속 | 404 |

---

## 6. 결정 필요 사항

- 없음.

---

## 7. 가정 / 미검증 영역

- **가정**: 호스트 5432 포트가 비어 있다. 충돌 시 `.env` 의 `POSTGRES_PORT` 로 변경.
- **가정**: `create-next-app` 최신(16.x) 기본 템플릿이 Tailwind·ESLint 를 포함한다.

---

## 8. 참고

- `.claude/mak/plan/search-guide.md` — 마스터 설계
- Docker Hub `postgres` 공식 이미지 문서 (initdb.d, PG 18 데이터 경로)
