# P3 실무 기능 — 미션형 학습 화면 틀, 07장 SQL·가이드, /features 4화면

> Target: `web/app/playground/page.tsx`, `web/app/_learn/*`(신규), `web/app/features/*`(신규), `web/app/api/suggest/route.ts`(신규), `web/lib/features.ts`(신규), `docker/postgres/Dockerfile`, `docker/postgres/tsearch_data/*`(신규), `db/chapters/07_features.sql`(신규), `docs/guide/07-features.html`(신규), `docs/guide/06-korean.html`(다음 장 링크), `web/app/page.tsx`, `README.md`
> Related rules: `.claude/mak/plan/search-guide.md` (마스터 — 충돌 시 마스터 우선), `.claude/mak/plan/search-guide-2-korean.md` §10 (좌우 2단 — 이 문서 §3.1 이 대체)
> Date: 2026-11-27
> Status: approved

---

## 1. 목적 / 비목표

### 목적

- 처음 보는 사람이 **따로 설명을 듣지 않고** 화면의 미션을 따라 하며 배울 수 있는 공통 학습 화면 틀을 만들고, playground 와 P3 화면 모두에 적용한다.
- 07장 실무 기능을 다룬다: 자동완성, 오타 교정, 동의어, 패싯, 페이지네이션(OFFSET vs keyset). 대상은 products (10,000건).

### 비목표

- 검색 로그·인기 검색어 수집(쓰기 작업), 사용자별 상태 저장
- 대량 데이터 성능 측정 (P4 08장)
- articles 대상 실무 기능 (products 만)

---

## 2. 현재 상태 분석

- playground 는 좌우 2단 구조다 (P2 §10). 오른쪽 가이드 칸이 약 435px 라서 표를 넣으면 가로 스크롤이 생긴다. `d5bc2a9` 에서 특징표를 카드로 바꿔 임시로 해결했다.
  - 남은 구조 문제: 결과와 설명이 서로 다른 칸에 있어, 무엇이 무엇을 설명하는지 사용자가 직접 맞춰 봐야 한다.
- `fuzzystrmatch` 1.2·`btree_gin` 1.3 은 이미지에 있지만 아직 활성화하지 않았다 (`pg_available_extensions` 확인).
- products 의 `ts_stat` 단어는 1,115개다.
  - 한 글자 오타의 trigram 유사도가 0.33 이다 (노트븍/노트북, 이어펀/이어폰). 기본 임계값 0.3 을 겨우 넘는다.
- 데이터에 동의어 쌍이 이미 들어 있다: 노트북/랩탑, 스마트폰/휴대폰, 이어폰·헤드폰.
- products 의 `created_at` 은 모두 같은 값이다 (시드에서 now()). 그래서 keyset 정렬 키로 쓸 수 없다.

---

## 3. 설계 방향

### 3.1 공통 학습 화면 틀 (사용자 선택: 미션 + 한 칸)

```
[미션으로 배우기] [자유 검색]   ← 탭 (view=free)
┌ 미션 2/6 ───────────────────────────────────┐
│ 할 일: '검색은' 을 FTS 로 검색해 보세요  [실행하기] │
│ 볼 것: 건수가 11 → 2 로 줄어든다                  │
│ (실행 후) ✅ 지금 이 미션을 실행했다 — 왜: 조사가… │
│ [이전]  ● ● ○ ○ ○ ○  [다음]                    │
└──────────────────────────────────────────────┘
[검색어] [방식] [대상] [검색] [전체 방식 비교]   ← 자유 실습 폼
① 결과 — (2줄 해설)        전체 폭 표
② 실행한 SQL — (2줄 해설)
③ EXPLAIN — (2줄 해설)     ▸ 더 알아보기 (접힘)
④ 방식 비교 / 특징표 / 대상 소개 — 전체 폭, 접힘
```

- **한 칸 구조**: 좌우 2단과 sticky 가이드 칸을 없앤다. 각 블록(결과·SQL·EXPLAIN·비교표) 제목 바로 아래에 1~2줄 해설을 두고, 긴 설명은 그 블록의 `▸ 더 알아보기` 에 접어 둔다. 표는 전체 폭을 쓴다.
- **미션 카드**:
  - 장(화면)마다 4~6개를 정적 데이터로 둔다. 미션 하나는 `{ 할 일, 실행 파라미터, 볼 것, 왜 }` 로 이루어진다.
  - 상태는 URL 에만 둔다 (`m=<번호>`). 서버 컴포넌트로 렌더링하고 localStorage 는 쓰지 않는다.
  - `[실행하기]` 는 그 미션의 파라미터(q·mode·target·compare 등)와 `m` 을 담은 링크다.
  - 현재 URL 파라미터가 미션의 파라미터와 같으면 "✅ 실행했다"와 `왜` 를 펼쳐 보여 준다. 실행 전에는 `왜` 를 숨겨, 직접 결과를 보고 확인하게 한다.
  - 자유 실습 폼에는 hidden `m` 을 넣는다. 그래서 직접 검색해도 미션 카드가 유지된다.
  - 처음 들어오면(파라미터 없음) 미션 1을 보여 준다.
- **자유 검색 화면 (사용자 요청)**:
  - 화면 맨 위에 `[미션으로 배우기] [자유 검색]` 전환 탭을 둔다. 탭은 링크이고, 자유 검색은 `view=free` 다.
  - 자유 검색에서는 미션 카드가 없고 폼과 결과 블록만 전체 폭으로 보인다. 블록 해설은 1줄만 남기고, 더 알아보기는 접어 둔다. 추천 검색어와 전체 방식 비교는 유지한다.
  - 미션 탭은 `view` 가 없을 때의 기본값이다. 미션 카드의 `[미션 접기]` 는 없애고, 자유 검색 탭으로 대신한다. 자유 검색 탭에서 검색하면 폼에 hidden `view=free` 가 들어가 탭이 유지된다.
  - playground 와 /features/* 모두 같은 탭을 쓴다.
- **미션 문구 규칙 (사용자 피드백)**: `볼 것` 은 건수 증감만 적지 않고 결과에서 직접 확인할 내용을 가리킨다. `왜` 는 그 방식의 장점과 대가를 함께 적는다. 건수가 줄어드는 것이 "나쁜 결과"로 읽히지 않게 한다. 실행 후에는 `contrast`(다른 방식과 비교: 같은 검색을 다른 방식으로 했을 때 결과가 어떻게 다르고 이 방식이 어디에 효과가 있는지)와, playground 에서는 같은 검색어의 6방식 건수·시간·scan 표를 미션 카드 안에 보여 준다 (비교 미션은 ④ 비교표를 쓴다).
- **공통 컴포넌트** `web/app/_learn/`:
  - `ViewTabs`: 미션 / 자유 검색 탭을 그린다.
  - `MissionCard`: 미션 목록, 현재 번호, 현재 파라미터, 링크 생성 함수를 받는다.
  - `LearnBlock`: 번호·제목·해설·더 알아보기를 그린다.
  - playground 와 /features/* 가 함께 쓴다. `_` 접두사라 라우트가 되지 않는다.
- **playground 미션 (6)**:
  1. `검색` ILIKE/articles (28건)
  2. `검색` FTS (11건 — 단어 단위)
  3. `검색은` FTS (2건 — 조사)
  4. `포스트그래스` trgm (오타 3건)
  5. `검색은` bigm (2건, ILIKE 와 다름)
  6. 전체 방식 비교 `compare=1`
- 기존 가이드 칸의 내용(사용법·필드 도움말·추천어 설명·비교표 해석·SQL/EXPLAIN 읽는 법·특징표·대상표·0건 안내·장 링크)은 문구를 유지하고, 각 내용이 설명하는 블록 아래로 옮긴다.
  - 특징표는 전체 폭이 되므로 6열 표로 되돌린다. 지금 방식 열은 강조한다.
  - 기능·쿼리·`compare` 동작은 바뀌지 않는다.

### 3.2 07장 SQL (`db/chapters/07_features.sql`, 멱등)

| 절 | 만드는 것 | 배우는 것 |
| :--- | :--- | :--- |
| 7-1 자동완성 | `product_terms` MATERIALIZED VIEW (`ts_stat` → word, ndoc) + `word text_pattern_ops` btree | 앞부분 일치 인덱스, MV `REFRESH` |
| 7-2 오타 교정 | `CREATE EXTENSION fuzzystrmatch`, `product_terms.word` trgm GIN | `levenshtein` + `similarity` 조합 |
| 7-3 동의어 | `ko_synonym` 사전 + `ko_search` 텍스트 검색 설정 + products `search_vector_syn` 생성 컬럼과 GIN | FTS synonym 사전, 색인·쿼리 양쪽 정규화 |
| 7-4 패싯 | `CREATE EXTENSION btree_gin`, `(search_vector, category)` 복합 GIN | GROUP BY 건수 집계, 필터 결합 |
| 7-5 페이지네이션 | `(price, id)` btree | OFFSET 과 keyset 의 EXPLAIN·시간 비교 |

- 각 절에 EXPLAIN 예시를 넣는다. 기존 장과 같이 `DROP ... IF EXISTS` 후 다시 만든다.
- **동의어 (사용자 선택: FTS 사전 파일 방식)**:
  - `docker/postgres/tsearch_data/ko_synonym.syn` 를 둔다. `랩탑 노트북`, `휴대폰 스마트폰`, `헤드폰 이어폰` 처럼 각 단어를 대표 단어 하나로 바꾼다.
  - Dockerfile 에서 이 파일을 `/usr/share/postgresql/18/tsearch_data/` 로 COPY 한다. 이미지를 다시 빌드해야 하고, 볼륨은 그대로 유지된다.
  - 07장 SQL 에서 다음을 만든다:
    - `CREATE TEXT SEARCH DICTIONARY ko_syn (TEMPLATE = synonym, SYNONYMS = ko_synonym)`
    - `CREATE TEXT SEARCH CONFIGURATION ko_search (COPY = simple)`
    - `ALTER ... MAPPING FOR word, asciiword WITH ko_syn, simple`
  - `products.search_vector_syn` 생성 컬럼을 추가한다. 기존 `search_vector` 와 02~06장 동작은 건드리지 않는다.
  - 사전 파일을 바꾼 뒤에는 컬럼을 다시 만들어야 한다. 가이드에 이 점을 적는다.
  - 화면에서는 같은 검색어를 `simple` 과 `ko_search` 로 나란히 실행해 건수 차이를 보여 준다.
- **keyset 정렬 키**:
  - `(price, id)` 를 쓴다. `created_at` 이 모두 같기 때문이다.
  - 관련도(rank) 정렬은 인덱스로 keyset 을 할 수 없다. 가이드에서 설명만 한다.

### 3.3 화면 (`/features/*`, 서버 컴포넌트 + URL 파라미터)

| 경로 | 실행 | 미션 예시 |
| :--- | :--- | :--- |
| `/features/autocomplete` | 클라이언트 입력(200ms debounce) → `GET /api/suggest?q=` → 후보 10개 + SQL + 실행 시간 | '가' 입력 → 후보가 등장 횟수순(가는·가성비가·가온에서…) / '휴' → 휴대가·휴대용·휴대폰 |
| `/features/typo` | 검색 0건이면 "혹시 ○○?" 후보(levenshtein ≤ 2, similarity·ndoc 순), 동의어 on/off 비교 | 노트븍 → 노트북 제안 / 랩탑: simple 336건 vs ko_search 669건(랩탑+노트북) |
| `/features/facets` | 검색 + 카테고리·브랜드 건수, 필터 클릭(`category=`, `brand=`) | '무선' → 카테고리별 건수 → 전자기기 클릭 |
| `/features/pagination` | 같은 검색·정렬을 OFFSET(`page=`)과 keyset(`after_price=&after_id=`)으로 실행 | 1페이지 vs 50페이지 시간·EXPLAIN 비교 |

- 쿼리는 `web/lib/features.ts` 에 사전 정의한다. 사용자 입력은 `$n` 로만 받고, 숫자 파라미터는 정수로 검증한다. 실행은 `BEGIN READ ONLY`/`ROLLBACK` 이며 기존 `runSearch` 패턴을 따른다.
  - 필터 값(category·brand)도 `$n` 으로 받는다. 허용값 화이트리스트는 두지 않는다. 바인딩이라 안전하고, 없는 값이면 0건이 나온다.
- 07장 객체(`product_terms`·`ko_search`·`search_vector_syn`)가 없으면 각 화면 상단에 "07장 SQL 을 먼저 실행하세요"와 명령을 보여 준다. 확인은 `to_regclass`, `pg_ts_config` 조회로 한다. 동의어 사전 파일이 없으면 "이미지 재빌드" 안내를 보여 준다.
- `/features` 목록 페이지는 만들지 않는다. 홈과 07장 가이드에서 4개 화면으로 바로 연결한다.

### 3.4 07장 가이드 (`docs/guide/07-features.html`)

- 기존 장의 형식을 따른다. 그림(인라인 SVG) 위주, `guide.css`/`guide.js` 공용, 라이트/다크.
- 그림은 5개다: 자동완성 앞부분 일치 B-tree 탐색, 오타 후보 거리, 동의어 사전 변환 흐름(색인·쿼리 양쪽), 패싯 집계, OFFSET vs keyset 읽는 행 수.
- 06장의 "다음 장" 링크를 07로 바꾼다. 홈 목록은 `listGuides` 가 자동으로 보여 준다. 홈 실습 섹션과 README 에 /features 링크를 추가한다.

### 3.5 오류 처리

- DB 오류는 기존 `ErrorBox` 패턴으로 원문을 표시한다.
- 07장 객체가 없을 때만 위 안내로 바꾼다. 그 외 상황을 위한 별도 처리는 추가하지 않는다.

---

## 4. 변경 범위

### 4.1 수정 파일

- `web/app/playground/page.tsx`: 한 칸 + 미션 구조로 재배치. 기능·쿼리는 바꾸지 않는다.
- `docker/postgres/Dockerfile`: tsearch_data COPY 한 줄.
- `docs/guide/06-korean.html`: 다음 장 링크.
- `web/app/page.tsx`, `README.md`: 링크.
- `.claude/mak/plan/search-guide.md`: §5.0 P3 상태, §3.7 확장 시점 확정.

### 4.2 신규 파일

- `web/app/_learn/mission-card.tsx`, `web/app/_learn/learn-block.tsx`, `web/app/_learn/view-tabs.tsx`
- `web/app/features/{autocomplete,typo,facets,pagination}/page.tsx`, `web/app/features/autocomplete/suggest-box.tsx`(클라이언트), `web/app/features/_shared.tsx`(4화면 공용 조각 — 구현 중 추가, 라우트 아님)
- `web/app/api/suggest/route.ts`, `web/lib/features.ts`
- `docker/postgres/tsearch_data/ko_synonym.syn`, `db/chapters/07_features.sql`, `docs/guide/07-features.html`

---

## 5. 검증 계획

### 5.0 Step → verify

| # | Step | verify (성공 기준) | Status |
| :-- | :--- | :--- | :--- |
| 1 | 공통 틀 + playground 재구성 | lint·build 통과. ego-browser 1280px 에서 가이드 칸 없음, 페이지·블록 가로 넘침 0. 미션 1→6 `[실행하기]` 마다 기대 건수 일치(28/11/2/3/2/비교표)와 "✅ 실행했다" 표시. 자유 검색 후에도 미션 유지. `view=free` 탭에서 미션 카드 없음·검색 후 탭 유지. 라이트/다크 확인 | ✅ done |
| 2 | 이미지 + 07장 SQL | `docker compose up -d --build db` → healthy, 데이터 유지. `-v ON_ERROR_STOP=1` 2회 연속 성공. `to_tsvector('ko_search','랩탑')` = `'노트북'`. EXPLAIN 에 `product_terms` prefix 인덱스·keyset `(price,id)` 인덱스 사용 | ✅ done |
| 3 | 쿼리 모듈 + `/api/suggest` | curl `/api/suggest?q=무` → JSON 후보·SQL·시간. 07장 SQL 전 상태 안내 메시지 확인(별도 DB 객체 DROP 없이 코드 경로 검토로 대체 가능) | ✅ done |
| 4 | /features 4화면 | lint·build 통과. 각 페이지 200. ego-browser 로 화면별 미션 실행 결과 확인: 자동완성 후보, 노트븍→노트북 제안, 랩탑 동의어 건수 차이, 패싯 필터, OFFSET 50페이지와 keyset 시간·EXPLAIN | ✅ done |
| 5 | 07장 가이드 + 링크 | ego-browser 로 http·file:// 그림·라이트/다크 확인. 06→07 링크, 홈 목록 07장, 홈·README /features 링크 | ✅ done |
| 6 | 리뷰 + 문서 갱신 | mak:reviewer Critical 0. 마스터 §5.0 P3 ✅ | ✅ done |

- 단계마다 검증한 뒤 커밋한다. push 는 별도 요청이 있을 때만 한다.

### 5.1 자동 검증

- `web/` 에서 `pnpm lint`, `pnpm build`. 종료 코드를 직접 확인하고 파이프로 가리지 않는다.

### 5.2 회귀 주의

- playground 재구성 후에도 `compare` 가 "1" 일 때만 켜지는지, 기본 검색이 1개 방식만 실행하는지, `$1` 바인딩과 READ ONLY 가 그대로인지 확인한다.
- `search_vector_syn` 추가 후에도 02~06장 SQL 이 다시 실행되는지(products 인덱스 DROP/CREATE) 확인한다.

---

## 6. 결정 필요 사항

- 없음 (화면 4개 분리, 동의어 FTS 사전 방식, 미션 + 한 칸 구조 모두 사용자 확정).

---

## 7. 가정 / 미검증 영역

- **추정**: 한국어 단어는 `simple` 파서에서 `word` 토큰이므로 `word, asciiword` 매핑만으로 동의어가 적용된다. Step 2 에서 `ts_debug` 로 확인한다.
- **미검증**: 데이터 1만 건에서는 패싯 복합 GIN(btree_gin)의 효과가 작을 수 있다. 그래도 EXPLAIN 에서 사용 여부를 보여 주고, 체감 효과는 P4 로 넘긴다.

## 8. 리뷰 결과 (2026-11-27, mak:reviewer)

- Critical 0 / Warning 2 / Info 3.
- W1 (수정): 07장의 복합 GIN `products_search_category_idx` 가 04·05장 "인덱스 없이" 시연에서 search_vector 검색을 가로챘다 (Seq Scan 대신 Bitmap Index Scan). 04·05장 SQL 이 이 인덱스도 함께 지운다. 07장 가이드에 "07장 SQL 다시 실행으로 복원" 안내를 넣었다. 04→05→07 재실행 exit 0, 04장 Seq Scan 복원을 확인했다.
- W2 (그대로 둠): 07장을 다시 실행하면 생성 컬럼 재추가로 1만 행을 다시 쓴다. 학습용 규모라 허용한다.
- I1 (수정): 루트 `.gitattributes` 를 추가했다. `*.syn`·`*.sql`·`*.sh`·`Dockerfile` 은 LF 로 체크아웃한다 (Windows autocrlf=true 로 새로 clone 할 때를 대비).
- I2 (기록만): `features.ts` `readOnly` 는 ROLLBACK 이 실패해도 연결을 풀에 반환한다. 기존 `runSearch` 와 같은 패턴이라 이번 범위에서는 고치지 않았다.
