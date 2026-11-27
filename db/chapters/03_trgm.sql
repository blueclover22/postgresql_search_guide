-- =====================================================================
-- 03장. pg_trgm — 3글자 조각(trigram)으로 유사도 검색
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/03_trgm.sql
-- 여러 번 실행해도 된다 — 시작할 때 이 장의 인덱스를 지우고 다시 만든다.
-- =====================================================================

-- pg_trgm 은 db/init/001_extensions.sql 에서 이미 설치했다 (이미 있으면 아무 일도 하지 않음)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

\echo '== 1. show_trgm: 문자열을 trigram 으로 분해 =='
-- 단어 앞에 공백 2개, 뒤에 공백 1개를 붙인 뒤 3글자씩 자른다
-- 'cat' → "  c", " ca", "cat", "at "
SELECT show_trgm('cat');
-- 한글도 같은 방식으로 자른다. 다만 여러 바이트 문자 조각은 해시값(0x...)으로 표시된다
-- '검색어' → "  검", " 검색", "검색어", "색어 " 4개
SELECT show_trgm('검색어');

\echo '== 2. similarity: 겹치는 trigram 비율 (0 ~ 1) =='
-- 공통 조각 수 / 전체 조각 수(합집합)
SELECT similarity('포스트그레스', '포스트그래스') AS typo,     -- 오타: 한 글자 다름
       similarity('포스트그레스', '데이터베이스') AS other;   -- 전혀 다른 단어

\echo '== 3. % 연산자와 pg_trgm.similarity_threshold =='
-- a % b 는 similarity(a, b) >= pg_trgm.similarity_threshold (기본 0.3) 이면 참
SHOW pg_trgm.similarity_threshold;
SELECT '포스트그레스' % '포스트그래스' AS is_similar;

-- 문턱값을 올리면 더 엄격해진다 (이 세션에서만 적용)
SET pg_trgm.similarity_threshold = 0.5;
SELECT '포스트그레스' % '포스트그래스' AS is_similar_at_05;
RESET pg_trgm.similarity_threshold;

\echo '== 4. word_similarity: 긴 본문 속 "가장 비슷한 부분" 과 비교 =='
-- similarity 는 본문 전체와 비교하므로 긴 글에서는 점수가 낮다.
-- word_similarity(검색어, 본문) 은 본문 안에서 검색어와 가장 닮은 구간만 본다.
SELECT id, title,
       round(similarity('포스트그래스', body)::numeric, 3)      AS sim,
       round(word_similarity('포스트그래스', body)::numeric, 3) AS word_sim
FROM articles
ORDER BY word_sim DESC
LIMIT 5;

-- <% 연산자: word_similarity >= pg_trgm.word_similarity_threshold (기본 0.6)
-- '포스트그래스' 는 약 0.57 이라 기본값에서는 0건, 0.5 로 낮추면 찾는다 (playground trgm 모드도 0.5 사용)
SELECT count(*) AS default_06 FROM articles WHERE '포스트그래스' <% body;
SET pg_trgm.word_similarity_threshold = 0.5;
SELECT count(*) AS at_05 FROM articles WHERE '포스트그래스' <% body;
RESET pg_trgm.word_similarity_threshold;

\echo '== 5. 인덱스 없이 실행 계획 확인 (products 10,000건) =='
DROP INDEX IF EXISTS products_name_trgm_idx;

-- 부분 일치 ILIKE: 02장의 B-tree 로는 불가 → Seq Scan
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name ILIKE '%이어폰%';

\echo '== 6. GIN 인덱스 (gin_trgm_ops) 생성 =='
-- trigram 마다 그 조각이 들어 있는 행 목록을 저장하는 역색인
CREATE INDEX IF NOT EXISTS products_name_trgm_idx ON products USING gin (name gin_trgm_ops);
ANALYZE products;

\echo '== 7. 인덱스 생성 후 실행 계획 비교 =='
-- 부분 일치 ILIKE 도 Bitmap Index Scan 으로 처리된다
EXPLAIN ANALYZE
SELECT id, name FROM products WHERE name ILIKE '%이어폰%';

-- 오타 검색(% 연산자)도 같은 인덱스를 쓴다: '이어펀' 은 '이어폰' 의 오타
EXPLAIN ANALYZE
SELECT id, name, similarity(name, '무선 이어펀') AS sim
FROM products
WHERE name % '무선 이어펀'
ORDER BY sim DESC
LIMIT 10;
