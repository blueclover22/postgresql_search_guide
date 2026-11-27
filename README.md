# PostgreSQL 검색 기능 학습 가이드

PostgreSQL 의 검색 기능을 **세팅 → 기본 검색 → 고급 검색 → 한국어 → 실무 기능 → 성능** 순서로 익히는 학습용 프로젝트입니다.
각 장은 문서(`docs/guide/`), SQL(`db/`), Next.js 화면(`web/`)이 짝을 이루어, 읽고 → 실행하고 → 화면에서 확인하는 흐름으로 진행합니다.

- PostgreSQL 18 (Docker)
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

<http://localhost:3000> 에서 DB 연결 상태와 가이드 목록을 확인할 수 있습니다. 자세한 내용은 [00. 환경 세팅](docs/guide/00-setup.md) 을 참고하세요.

## 챕터 로드맵

> 현재 상태: **P0(뼈대)** — 00장만 작성되어 있습니다. 나머지 장은 이후 단계에서 추가됩니다.

| 장 | 주제 | 상태 |
| :--- | :--- | :--- |
| 00 | 환경 세팅 | 작성됨 |
| 01 | `LIKE` / `ILIKE` 기본 검색 | 예정 |
| 02 | `pg_trgm` 유사도 검색 | 예정 |
| 03 | 전문 검색(FTS) 기초 | 예정 |
| 04 | 랭킹과 하이라이트 | 예정 |
| 05 | 한국어 검색 | 예정 |
| 06 | 실무 기능 (자동완성·오타 교정·패싯·페이지네이션) | 예정 |
| 07 | 성능과 운영 | 예정 |

## 디렉터리 구조

```
.
├── compose.yaml           # Postgres 서비스 정의
├── .env.example           # compose 용 환경변수 예시
├── docker/postgres/       # Postgres 커스텀 이미지 (Dockerfile)
├── db/init/               # 최초 기동 시 실행되는 SQL
├── docs/guide/            # 가이드 문서 (Markdown)
└── web/                   # Next.js 앱
    ├── app/               # 화면 (홈, /guide/[slug])
    └── lib/               # DB 연결, 가이드 로더
```
