-- =====================================================================
-- 02장. LIKE / ILIKE 검색과 B-tree 인덱스
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/02_like.sql
-- 여러 번 실행해도 된다 — 시작할 때 이 장의 인덱스를 지우고 다시 만든다.
-- =====================================================================

\echo '== 1. LIKE 기본: 앞부분 일치(검색%) 와 부분 일치(%검색%) =='
-- '검색%'   : "검색" 으로 시작하는 제목만 찾는다
SELECT id, title FROM articles WHERE title LIKE '검색%' ORDER BY id;

-- '%검색%'  : 제목 어디든 "검색" 이 들어 있으면 찾는다 (검색은 / 검색엔진 / 맛집 검색 ...)
SELECT id, title FROM articles WHERE title LIKE '%검색%' ORDER BY id;

\echo '== 2. ILIKE: 대소문자를 구분하지 않는다 (영문에만 의미가 있다) =='
-- LIKE 는 대소문자를 구분하므로 'postgresql' 로는 'PostgreSQL' 을 못 찾는다
SELECT count(*) AS like_count  FROM articles WHERE body LIKE  '%postgresql%';
SELECT count(*) AS ilike_count FROM articles WHERE body ILIKE '%postgresql%';

\echo '== 3. 인덱스 없이 실행 계획 확인 (products 10,000건) =='
-- 이전 실행에서 만든 인덱스를 지우고 "인덱스 없음" 상태에서 시작한다.
-- 03장의 trigram 인덱스도 LIKE 에 쓰일 수 있어 비교가 흐려지므로 함께 지운다 (03장을 실행하면 다시 생긴다)
DROP INDEX IF EXISTS products_name_pattern_idx;
DROP INDEX IF EXISTS products_name_trgm_idx;

-- 앞부분 일치: 인덱스가 없으니 Seq Scan (테이블 전체를 한 줄씩 읽음)
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name LIKE '무선 이어폰%';

\echo '== 4. B-tree 인덱스 (text_pattern_ops) 생성 =='
-- 일반 B-tree 는 DB 정렬 규칙(en_US.utf8)으로 정렬되어 LIKE 앞부분 일치에 쓸 수 없다.
-- text_pattern_ops 는 문자를 바이트 순서로 비교하는 B-tree 를 만들어 LIKE '...%' 를 범위 탐색으로 바꾼다.
CREATE INDEX IF NOT EXISTS products_name_pattern_idx ON products (name text_pattern_ops);
ANALYZE products;

\echo '== 5. 인덱스 생성 후 실행 계획 비교 =='
-- 앞부분 일치: Index Scan 또는 Bitmap Index Scan 으로 바뀐다
-- (Index Cond 에서 LIKE 가 name ~>=~ '무선 이어폰' AND name ~<~ ... 같은 범위 조건으로 바뀐 것도 확인해 보자)
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name LIKE '무선 이어폰%';

-- 부분 일치: 시작 글자를 모르니 B-tree 로는 범위를 정할 수 없다 → 여전히 Seq Scan
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name LIKE '%이어폰%';

-- ILIKE 도 마찬가지로 이 인덱스를 쓰지 못한다 → Seq Scan (해결책은 03장 pg_trgm)
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name ILIKE '%k-1%';
