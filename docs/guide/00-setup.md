# 00. 환경 세팅

이 장에서는 학습에 사용할 PostgreSQL 18(Docker)과 Next.js 웹 화면(로컬 실행)을 띄운다.

## 1. 사전 준비

| 도구 | 확인 명령 | 비고 |
| :--- | :--- | :--- |
| Docker (Compose 포함) | `docker compose version` | Docker Desktop 이 실행 중이어야 한다 |
| Node.js 24 이상 | `node -v` | |
| pnpm 10 이상 | `pnpm -v` | 없으면 `corepack enable pnpm` |

## 2. 환경변수 파일 만들기

저장소 루트와 `web/` 에 있는 `.env.example` 을 복사한다. `.env` 는 Git 에 올라가지 않는다.

```bash
cp .env.example .env
cp web/.env.example web/.env.local
```

> Windows PowerShell: `Copy-Item .env.example .env`, `Copy-Item web/.env.example web/.env.local`

루트 `.env` 는 Postgres 컨테이너 설정(`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`)이고,
`web/.env.local` 의 `DATABASE_URL` 은 Next.js 가 접속할 주소다. 두 파일의 사용자·비밀번호·DB 이름·포트를 맞춰 둔다.

## 3. PostgreSQL 기동

```bash
docker compose up -d db
```

설정은 루트의 `compose.yaml` 에 있다. 처음 실행하면 `docker/postgres/Dockerfile` 로 이미지를 빌드한다.

상태 확인 — `STATUS` 가 `healthy` 가 될 때까지 몇 초 기다린다.

```bash
docker compose ps
```

## 4. psql 로 접속해 보기

```bash
docker compose exec db psql -U search -d search_guide
```

`.env` 에서 사용자·DB 이름을 바꿨다면 그 값으로 바꿔 입력한다. 접속 후 다음을 실행해 본다.

```sql
select version();   -- PostgreSQL 18.x 확인
\dx                 -- 설치된 확장 목록, pg_trgm 이 보여야 한다
\q                  -- 종료
```

## 5. 초기화 스크립트는 언제 실행되나

`db/init/*.sql` 은 컨테이너의 `/docker-entrypoint-initdb.d` 에 마운트되어 **데이터 볼륨이 비어 있는 최초 기동 때만** 파일명 순서로 실행된다.
이미 데이터가 있는 볼륨으로 다시 띄우면 실행되지 않는다.

스크립트를 수정했거나 처음 상태로 되돌리고 싶다면 볼륨까지 지우고 다시 띄운다. **DB 데이터가 모두 삭제된다.**

```bash
docker compose down -v
docker compose up -d db
```

## 6. 웹 화면 실행

```bash
cd web
pnpm install
pnpm dev
```

브라우저에서 <http://localhost:3000> 을 연다. 홈 화면에 PostgreSQL 버전과 설치된 확장 목록이 보이면 성공이다.
DB 가 꺼져 있으면 연결 실패 안내가 표시된다.

## 7. 문제 해결 — 포트 충돌

- **5432 포트 사용 중**(로컬에 Postgres 가 이미 설치된 경우 등): 루트 `.env` 의 `POSTGRES_PORT` 를 `5433` 등으로 바꾸고, `web/.env.local` 의 `DATABASE_URL` 포트도 같이 바꾼 뒤 `docker compose up -d db` 를 다시 실행한다.
- **3000 포트 사용 중**: `pnpm dev --port 3001` 처럼 다른 포트로 실행한다.
