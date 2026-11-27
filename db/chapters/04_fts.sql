-- =====================================================================
-- 04장. 전문 검색(FTS) — tsvector / tsquery / @@
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/04_fts.sql
-- 여러 번 실행해도 된다 — 시작할 때 이 장의 인덱스를 지우고 다시 만든다.
-- =====================================================================

\echo '== 1. to_tsvector: 문서를 "단어(lexeme) + 위치" 목록으로 =='
-- simple 설정: 소문자로 바꾸고 공백·기호로만 자른다 (형태 변화 처리 없음)
SELECT to_tsvector('simple', 'PostgreSQL 검색은 검색엔진 없이도 빠르다');

\echo '== 2. simple vs english 설정 =='
-- english 설정은 어간 추출(searching → search)과 불용어(the, is) 제거를 한다
SELECT to_tsvector('english', 'The database is searching documents quickly') AS english,
       to_tsvector('simple',  'The database is searching documents quickly') AS simple;
-- 한국어에는 english 같은 설정이 기본 제공되지 않는다 → 이 가이드는 simple 을 쓴다
SHOW default_text_search_config;

\echo '== 3. tsquery 를 만드는 네 가지 함수 =='
-- to_tsquery: 연산자(& | ! <->)를 직접 쓴다
SELECT to_tsquery('simple', '검색 & 기능');
-- plainto_tsquery: 평범한 문장 → 모든 단어 AND
SELECT plainto_tsquery('simple', '검색 기능');
-- phraseto_tsquery: 단어가 순서대로 붙어 있어야 함 (<->)
SELECT phraseto_tsquery('simple', '전문 검색');
-- websearch_to_tsquery: 검색창 문법 ("구문", or, -제외) — playground fts 모드가 사용
SELECT websearch_to_tsquery('simple', '"전문 검색" or 인덱스 -느린');

\echo '== 4. @@ 연산자로 검색 =='
-- articles.search_vector 는 제목(A)+본문(B) 을 미리 계산해 둔 생성 컬럼이다
SELECT id, title FROM articles
WHERE search_vector @@ websearch_to_tsquery('simple', 'PostgreSQL 검색엔진')
ORDER BY id;

\echo '== 5. simple 설정의 한계: 조사가 붙으면 다른 단어 =='
-- "검색" 과 "검색은" 은 서로 다른 lexeme 이라 결과가 다르다 (→ 06장 한국어 확장에서 해결)
SELECT '검색'   AS q, count(*) FROM articles WHERE search_vector @@ to_tsquery('simple', '검색')
UNION ALL
SELECT '검색은' AS q, count(*) FROM articles WHERE search_vector @@ to_tsquery('simple', '검색은')
UNION ALL
-- 접두사 검색(:*) 으로 "검색..." 으로 시작하는 모든 형태를 모을 수는 있다
SELECT '검색:*' AS q, count(*) FROM articles WHERE search_vector @@ to_tsquery('simple', '검색:*');
-- 동의어도 모른다: 노트북 과 랩탑 은 별개
SELECT '노트북' AS q, count(*) FROM articles WHERE search_vector @@ to_tsquery('simple', '노트북')
UNION ALL
SELECT '랩탑'   AS q, count(*) FROM articles WHERE search_vector @@ to_tsquery('simple', '랩탑');

\echo '== 6. 인덱스 없이 실행 계획 확인 (products 10,000건) =='
DROP INDEX IF EXISTS products_search_vector_idx;
-- 07장의 복합 GIN(search_vector, category)도 search_vector 검색에 쓰이므로 함께 지운다 (07장 SQL 을 다시 실행하면 복원)
DROP INDEX IF EXISTS products_search_category_idx;

EXPLAIN ANALYZE
SELECT id, name FROM products WHERE search_vector @@ to_tsquery('simple', '이어폰');

\echo '== 7. search_vector GIN 인덱스 생성 =='
-- lexeme 마다 그 단어가 들어 있는 행 목록을 저장하는 역색인
CREATE INDEX IF NOT EXISTS products_search_vector_idx ON products USING gin (search_vector);
ANALYZE products;

\echo '== 8. 인덱스 생성 후 실행 계획 비교 =='
-- Bitmap Index Scan on products_search_vector_idx 가 보인다
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE search_vector @@ to_tsquery('simple', '이어폰');

-- 여러 단어 AND 도 같은 인덱스로 처리한다
EXPLAIN ANALYZE
SELECT id, name FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', '무선 이어폰 누리에서');
