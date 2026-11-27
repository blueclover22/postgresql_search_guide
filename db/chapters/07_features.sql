-- =====================================================================
-- 07장. 실무 검색 기능 — 자동완성 / 오타 교정 / 동의어 / 패싯 / 페이지네이션
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/07_features.sql
-- 여러 번 실행해도 된다 — 각 절을 시작할 때 이 장의 객체를 지우고 다시 만든다.
-- 대상: products (10,000건)
-- 7-3 동의어는 이미지에 들어 있는 사전 파일(docker/postgres/tsearch_data/ko_synonym.syn)을 쓴다.
-- "could not open synonym file" 오류가 나면 이미지를 다시 빌드한다: docker compose up -d --build db
-- =====================================================================

\echo '== 7-1. 자동완성: 단어 목록 + 앞부분 일치 인덱스 =='
-- ts_stat 은 tsvector 컬럼의 모든 단어(word)와 그 단어가 들어 있는 행 수(ndoc)를 센다.
-- 매번 1만 건을 훑으면 느리므로 결과를 MATERIALIZED VIEW 로 저장해 둔다.
-- 확인 결과: PG 17 부터 MATERIALIZED VIEW 를 만들거나 REFRESH 할 때 search_path 가 pg_catalog 로 고정된다.
-- ts_stat 안의 SQL 문자열은 그 search_path 로 실행되므로 public.products 처럼 스키마를 붙여야 한다
DROP MATERIALIZED VIEW IF EXISTS product_terms;
CREATE MATERIALIZED VIEW product_terms AS
SELECT word, ndoc FROM ts_stat('SELECT search_vector FROM public.products');

-- 정렬 규칙(en_US.utf8)이 있는 text 컬럼의 기본 B-tree 는 LIKE '무%' 에 쓰이지 않는다.
-- text_pattern_ops 는 글자 코드 순으로 비교해 "무 이상 ~ 무 다음 글자 미만" 범위로 찾게 해 준다
CREATE INDEX product_terms_word_prefix_idx ON product_terms (word text_pattern_ops);
ANALYZE product_terms;

SELECT count(*) AS terms FROM product_terms;

-- 입력한 앞부분으로 시작하는 단어를 많이 나온 순서로 (웹 /api/suggest 가 쓰는 쿼리)
SELECT word, ndoc FROM product_terms WHERE word LIKE '이어%' ORDER BY ndoc DESC, word LIMIT 10;

-- Index Cond 에 word ~>=~ '이어' AND word ~<~ '이억' 처럼 범위 조건으로 바뀐 것이 보인다.
-- 확인 결과: 단어가 1,115개뿐이어도 앞부분이 맞는 행이 적어 플래너가 이 인덱스를 고른다
EXPLAIN ANALYZE
SELECT word, ndoc FROM product_terms WHERE word LIKE '이어%' ORDER BY ndoc DESC, word LIMIT 10;

-- MATERIALIZED VIEW 는 만든 시점의 결과다. 상품이 바뀌면 다시 계산해야 한다
REFRESH MATERIALIZED VIEW product_terms;

\echo '== 7-2. 오타 교정: levenshtein + similarity =='
-- fuzzystrmatch: 두 문자열의 편집 거리(levenshtein — 글자를 몇 번 바꾸고 넣고 빼야 같아지는지)
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch;

SELECT levenshtein('노트븍', '노트북') AS 한글자_오타,
       levenshtein('노트북', '랩탑')   AS 다른_단어,
       round(similarity('노트븍', '노트북')::numeric, 2) AS trgm_유사도;

-- 단어 목록에 trigram GIN 인덱스: % 연산자(similarity >= 0.3)로 후보를 먼저 줄인다
DROP INDEX IF EXISTS product_terms_word_trgm_idx;
CREATE INDEX product_terms_word_trgm_idx ON product_terms USING gin (word gin_trgm_ops);
ANALYZE product_terms;

-- 검색 결과가 0건일 때 보여 줄 "혹시 ○○?" 후보.
-- 인덱스로 비슷한 단어를 거르고(%), 편집 거리 2 이하만 남겨 거리 → 유사도 → 많이 나온 순으로 정렬한다
SELECT word, ndoc,
       levenshtein(word, '노트븍') AS distance,
       round(similarity(word, '노트븍')::numeric, 2) AS sim
FROM product_terms
WHERE word % '노트븍' AND levenshtein(word, '노트븍') <= 2
ORDER BY distance, sim DESC, ndoc DESC
LIMIT 5;

SELECT word, ndoc,
       levenshtein(word, '이어펀') AS distance,
       round(similarity(word, '이어펀')::numeric, 2) AS sim
FROM product_terms
WHERE word % '이어펀' AND levenshtein(word, '이어펀') <= 2
ORDER BY distance, sim DESC, ndoc DESC
LIMIT 5;

-- Bitmap Index Scan on product_terms_word_trgm_idx 로 후보를 줄인 뒤, 남은 행에만 levenshtein 을 계산한다
EXPLAIN ANALYZE
SELECT word, ndoc FROM product_terms
WHERE word % '노트븍' AND levenshtein(word, '노트븍') <= 2;

\echo '== 7-3. 동의어: synonym 사전 + ko_search 설정 =='
-- 다시 실행할 때: 생성 컬럼이 ko_search 설정을, 설정이 ko_syn 사전을 참조하므로
-- 컬럼(과 그 인덱스) → 설정 → 사전 순서로 지워야 한다
ALTER TABLE products DROP COLUMN IF EXISTS search_vector_syn;
DROP TEXT SEARCH CONFIGURATION IF EXISTS ko_search;
DROP TEXT SEARCH DICTIONARY IF EXISTS ko_syn;

-- ko_synonym.syn 의 "랩탑 노트북" 같은 줄은 앞 단어를 뒤의 대표 단어로 바꾼다
CREATE TEXT SEARCH DICTIONARY ko_syn (TEMPLATE = synonym, SYNONYMS = ko_synonym);
SELECT ts_lexize('ko_syn', '랩탑') AS 랩탑, ts_lexize('ko_syn', '노트북') AS 노트북;  -- 사전에 없는 단어는 NULL

-- simple 설정을 복사하고, 단어 토큰은 ko_syn 을 먼저 거치게 한다 (사전에 없으면 다음 simple 이 처리)
CREATE TEXT SEARCH CONFIGURATION ko_search (COPY = simple);
-- 어떤 토큰 종류에 매핑할지 확인: 한글 단어는 word, 영문 단어는 asciiword 로 나온다
SELECT alias, token, dictionaries FROM ts_debug('simple', '랩탑 노트북 laptop');
ALTER TEXT SEARCH CONFIGURATION ko_search
  ALTER MAPPING FOR word, asciiword WITH ko_syn, simple;

-- 색인할 때와 검색할 때 모두 같은 설정을 쓰면 양쪽이 대표 단어로 맞춰진다
SELECT to_tsvector('ko_search', '가벼운 랩탑 K-102') AS 색인,
       to_tsquery('ko_search', '랩탑') AS 검색어;

-- 기존 search_vector(simple)는 그대로 두고, 같은 모양(이름 A + 설명 B)의 동의어용 컬럼을 따로 만든다.
-- 사전 파일을 바꾼 뒤에는 이 컬럼을 다시 만들어야 한다 (이미 저장된 값은 자동으로 바뀌지 않는다)
ALTER TABLE products ADD COLUMN search_vector_syn tsvector GENERATED ALWAYS AS (
  setweight(to_tsvector('ko_search', name), 'A') ||
  setweight(to_tsvector('ko_search', description), 'B')
) STORED;
CREATE INDEX products_search_vector_syn_idx ON products USING gin (search_vector_syn);
ANALYZE products;

-- 같은 검색어 '랩탑': simple 은 랩탑만, ko_search 는 랩탑 + 노트북 상품을 찾는다
SELECT 'simple'    AS config, count(*) FROM products WHERE search_vector     @@ to_tsquery('simple',    '랩탑')
UNION ALL
SELECT 'ko_search' AS config, count(*) FROM products WHERE search_vector_syn @@ to_tsquery('ko_search', '랩탑');

EXPLAIN ANALYZE
SELECT id, name FROM products WHERE search_vector_syn @@ to_tsquery('ko_search', '랩탑');

\echo '== 7-4. 패싯: 검색 결과의 카테고리·브랜드별 건수 =='
-- btree_gin: GIN 인덱스에 = 비교용 일반 컬럼(category)을 함께 넣을 수 있게 한다
CREATE EXTENSION IF NOT EXISTS btree_gin;

DROP INDEX IF EXISTS products_search_category_idx;
CREATE INDEX products_search_category_idx ON products USING gin (search_vector, category);
ANALYZE products;

-- 검색 결과를 GROUP BY 로 묶으면 화면 옆 "카테고리 (건수)" 목록이 된다
SELECT category, count(*) FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', '무선')
GROUP BY category ORDER BY count(*) DESC, category;

SELECT brand, count(*) FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', '무선')
GROUP BY brand ORDER BY count(*) DESC, brand;

-- 카테고리를 고르면 검색 조건과 필터를 AND 로 묶는다.
-- 복합 GIN 은 두 조건을 인덱스 한 번에 처리할 수 있다. 다만 1만 건에서는 04장의
-- products_search_vector_idx 와 비용 차이가 작아 플래너가 어느 쪽을 고를지는 실행해 봐야 안다
EXPLAIN ANALYZE
SELECT count(*) FROM products
WHERE search_vector @@ websearch_to_tsquery('simple', '무선') AND category = '전자기기';

\echo '== 7-5. 페이지네이션: OFFSET vs keyset =='
-- created_at 은 모든 행이 같은 값이라 정렬 키로 쓸 수 없다 → (price, id) 로 정렬한다 (id 로 동점 정리)
DROP INDEX IF EXISTS products_price_id_idx;
CREATE INDEX products_price_id_idx ON products (price, id);
ANALYZE products;

-- OFFSET: 50페이지(한 페이지 20건)를 보려면 앞의 980행을 읽고 버린다. 뒤 페이지일수록 느려진다
EXPLAIN ANALYZE
SELECT id, name, price FROM products ORDER BY price, id LIMIT 20 OFFSET 980;

-- keyset: 앞 페이지 마지막 행의 (price, id) 다음부터 읽는다. 몇 페이지든 20행만 읽는다.
-- 49페이지 마지막 행(980번째)의 값을 psql 변수로 받아 둔다
SELECT price AS after_price, id AS after_id FROM products ORDER BY price, id LIMIT 1 OFFSET 979 \gset
EXPLAIN ANALYZE
SELECT id, name, price FROM products
WHERE (price, id) > (:after_price, :after_id)
ORDER BY price, id LIMIT 20;

-- 차이가 더 잘 보이는 450페이지 (OFFSET 8980).
-- 확인 결과: 9,000행을 읽어야 하니 플래너가 인덱스 대신 Seq Scan + Sort(1만 건 전체 정렬)를 고른다
EXPLAIN ANALYZE
SELECT id, name, price FROM products ORDER BY price, id LIMIT 20 OFFSET 8980;
SELECT price AS after_price, id AS after_id FROM products ORDER BY price, id LIMIT 1 OFFSET 8979 \gset
EXPLAIN ANALYZE
SELECT id, name, price FROM products
WHERE (price, id) > (:after_price, :after_id)
ORDER BY price, id LIMIT 20;

-- 관련도(ts_rank) 순 정렬은 검색어마다 값이 달라 인덱스에 미리 담을 수 없으므로 keyset 인덱스를 만들 수 없다.
