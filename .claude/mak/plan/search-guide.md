# PostgreSQL 검색엔진 학습 가이드 — 마스터 설계

> Target: 프로젝트 전체 (`compose.yaml`, `docker/`, `db/`, `docs/guide/`, `web/`)
> Related rules: 없음 (신규 프로젝트)
> Date: 2026-11-27
> Status: approved

> 장 번호는 2026-11-27 재편(00 세팅 / 01 검색 확장 / 02~06 기존 01~05) 기준이다 — `search-guide-2-korean.md` §11. 하위 문서의 완료 기록은 당시 번호를 유지한다.

> 이 문서는 Phase 전체의 결정·정책·의존 관계만 고정한다. Phase별 파일·검증 상세는 하위 문서(`search-guide-<n>-<slug>.md`)에 두며, 충돌 시 이 마스터 문서가 우선한다.

---

## 1. 목적 / 비목표

### 목적

- PostgreSQL 검색 기능을 **세팅 → 기본 검색 → 고급 검색 → 한국어 → 실무 기능 → 성능** 순서로 학습할 수 있는 가이드를 제공한다.
- 각 장(chapter)은 **문서(`docs/guide/`) · SQL(`db/`) · Next.js 화면**을 1:1로 대응시켜, 읽고 → 실행하고 → 화면에서 운용해 보는 흐름을 만든다.

### 비목표

- 인증, 사용자 관리, 배포(클라우드) 구성
- ORM 도입, 범용 SQL 콘솔(사용자 임의 SQL 입력)
- 벡터 검색(pgvector)·하이브리드 검색 — 기본 구조 안정 후 별도 검토 (브레인스토밍 G안)

---

## 2. 현재 상태 분석

- 저장소는 빈 상태(커밋 없음)의 신규 프로젝트다.
- 로컬 환경: Docker 29.9 / Compose v5.7, Node 24.22, npm 11.19, pnpm 10.34 확인.
- 2026-11 기준 최신: PostgreSQL 19.0 / 18.7, Next.js 16.4.6, `pg` 8.23.1. PGroonga 공식 이미지는 PG 18 까지 제공.

---

## 3. 설계 방향

### 3.1 전체 구조

```
[브라우저] → Next.js 16 (App Router, 로컬 pnpm dev)
                 │  pg Pool — 사전 정의 쿼리 + $n 파라미터만 실행
                 ▼
          PostgreSQL 18 (Docker, 커스텀 이미지)
                 ▲  db/init/*.sql (최초 기동 시 자동 실행)
docs/guide/*.html ─→ Next.js /guide/[file] 가 원본 그대로 전달 (파일로 직접 열어도 동일)
```

### 3.2 실행 방식

| 옵션 | 설명 | 장점 | 단점 |
| :--- | :--- | :--- | :--- |
| **A. DB만 Docker** (채택) | Postgres는 compose, Next.js는 로컬 `pnpm dev` | 구성 단순, Windows HMR 빠름 | 명령이 2단계 |
| B. DB+웹 모두 Docker | `docker compose up` 하나로 전체 기동 | 단일 명령 | Windows bind mount HMR 느림 |
| C. 둘 다 지원 | 로컬 dev + compose web 서비스 | 유연 | 설정·문서 관리 증가 |

**결정**: **A** (사용자 선택).

### 3.2.1 패키지 매니저

**결정**: **pnpm** (사용자 지정). 실행·검증 명령은 모두 `pnpm` 기준으로 표기한다.

### 3.3 PostgreSQL 버전

**결정**: **18** (`postgres:18-bookworm` 기반 커스텀 이미지). PGroonga 공식 지원 범위 안이며, P2 한국어 확장 추가가 용이하다 (사용자 선택).

### 3.4 SQL 실행 안전 원칙

- 클라이언트는 SQL 문자열을 보내지 않는다. 서버에 정의된 쿼리(ID)와 파라미터만 전달한다.
- 실행된 SQL 원문·`EXPLAIN` 결과는 학습 목적으로 응답에 포함해 화면에 **표시만** 한다.

### 3.5 가이드 렌더링

- SSOT는 `docs/guide/*.html` (+ 공통 `docs/guide/guide.css`). 그림(인라인 SVG)·도형 위주로, 처음 보는 사람이 이해할 수 있게 작성한다. 외부 라이브러리·CDN 금지.
- 파일을 브라우저로 직접 열어도, Next.js `/guide/[file]` Route Handler 가 원본 그대로 전달해도 동일하게 보여야 한다 (상대 링크·상대 CSS 경로).
- 변경 이력: P0 에서는 `*.md` + `react-markdown` 렌더링이었으나 P1 진입 시 사용자 요청으로 HTML 로 전환 (2026-11-27).

### 3.7 검색 관련 확장 적용 시점

| 확장 / 기능 | 적용 Phase |
| :--- | :--- |
| FTS (내장, 확장 아님) | P1 |
| `pg_trgm` (contrib) | P0 설치, P1 사용 |
| `pg_bigm`, PGroonga (커스텀 이미지) | P2 |
| `fuzzystrmatch`, `btree_gin` (contrib) | P3 (07장 SQL 에서 활성화) |
| `pgvector` | 범위 밖 |

- 01장(검색 확장) 가이드에 위 내용을 "검색 확장 지도" 그림으로 포함한다 (2026-11-27 장 번호 재편으로 00장에서 분리 — `search-guide-2-korean.md` §11).

### 3.6 샘플 데이터 (P1 이후)

- 한국어 샘플 글(직접 작성, 약 120건 — 라이선스 이슈 없음) + 가상 상품 데이터(`generate_series` 생성 스크립트) 두 종류를 사용한다 (P1 진입 시 사용자 확정).

---

## 4. Phase 구성 및 의존 관계

```
P0 뼈대 → P1 기본·FTS(00~05장 + /playground) → P2 한국어(06장) → P3 실무 기능(07장) → P4 성능·비교(08·09장) → P5 정리(10장)
```

| Phase | 하위 문서 | 범위 | 브레인스토밍 대응 |
| :--- | :--- | :--- | :--- |
| P0 | `search-guide-0-skeleton.md` | compose, Postgres, Next.js, DB 연결, 가이드 렌더링, 00장 | 공통 |
| P1 | `search-guide-1-basic-fts.md` | 샘플 데이터, 01장(검색 확장)·02~05장, `/playground` | A, C |
| P2 | `search-guide-2-korean.md` | 06장, 한국어 확장 이미지 | B |
| P3 | `search-guide-3-features.md` | 07장, `/features/*` | D |
| P4 | `search-guide-4-perf.md` | 08장, 대량 데이터, `/bench`, 09장 검색엔진 비교(사용자 요청 추가) | E |
| P5 | `search-guide-5-summary.md` | 10장 검색 방식 총정리 (사용자 요청 추가) | — |

- 각 Phase는 이전 Phase 완료 후 진입하며, 진입 시점에 하위 문서를 작성한다. 하위 문서 없이 구현하지 않는다.
- 각 Phase 결과물을 사용자가 확인한 뒤 추가 작업 여부를 결정한다.

---

## 5. 검증 계획

### 5.0 Phase별 성공 기준

| # | Phase | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | P0 뼈대 | `docker compose up -d db` → healthy, `/` 에 PG 18.x·확장 목록 표시, `/guide/00-setup` 렌더링 | ✅ done |
| 2 | P1 기본·FTS | `/playground` 에서 LIKE / trigram / FTS 방식별 결과 + 실행 SQL + EXPLAIN 표시 | ✅ done |
| 3 | P2 한국어 | 한국어 샘플에서 확장별 검색 결과 차이 확인 가능 | ✅ done |
| 4 | P3 실무 기능 | 자동완성·오타 교정·패싯·페이지네이션 데모 동작 | ✅ done |
| 5 | P4 성능·비교 | 100만 건 기준 인덱스 전/후 실행 시간 비교 표시 (+ 09장 검색엔진 비교) | ✅ done |
| 6 | P5 정리 | 10장 한 장에서 방식별 원리·처리 과정·장단점·기능별 조합 확인 | ✅ done |

### 5.1 자동 검증

- `web/` 에서 `pnpm lint`, `pnpm build` (P0 기준). 테스트 프레임워크는 쿼리 로직이 생기는 P1에서 도입 여부 재검토.

---

## 6. 결정 필요 사항

- 없음 (실행 방식·PG 버전·데이터·가이드 위치·Phase 순서 모두 사용자 확정).

---

## 7. 가정 / 미검증 영역

- **가정**: 스타일은 Next.js 기본 템플릿의 Tailwind CSS 사용, 별도 UI 라이브러리 없음.
- **확인됨**: `pg_bigm` 1.2 의 PG 18 소스 빌드 동작 (P2, 멀티스테이지 Dockerfile).

---

## 8. 참고

- `.claude/mak/plan/search-guide-0-skeleton.md` — P0 하위 설계
- PostgreSQL 문서: Full Text Search (ch.12), `pg_trgm`
- Next.js 16 App Router 문서
