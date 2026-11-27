-- =====================================================================
-- 06장. 한국어 검색 — FTS simple / pg_trgm / pg_bigm / PGroonga 비교
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/06_korean.sql
-- 여러 번 실행해도 된다 — 시작할 때 이 장의 인덱스를 지우고 다시 만든다.
-- 대상: articles (120건)
-- =====================================================================

-- 새 볼륨은 db/init/001_extensions.sql 에서 이미 설치했다.
-- 이미지 재빌드 전부터 쓰던 볼륨은 여기서 설치된다 (이미 있으면 아무 일도 하지 않음)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pg_bigm;
CREATE EXTENSION IF NOT EXISTS pgroonga;

\echo '== 0. 설치된 확장 확인 =='
SELECT extname, extversion FROM pg_extension
WHERE extname IN ('pg_trgm', 'pg_bigm', 'pgroonga')
ORDER BY extname;

\echo '== 1. FTS simple 의 한계: 조사가 붙은 어절 =='
-- simple 은 공백으로만 자른다. "검색은" 은 '검색' 이 아니라 '검색은' 이라는 별개의 단어가 된다
SELECT to_tsvector('simple', '검색은 빠르다. 검색을 하면 검색엔진이 답한다.');

-- 그래서 '검색' 으로 찾으면 "검색" 이 단독 어절인 글만, '검색은' 으로 찾으면 "검색은" 인 글만 나온다
SELECT count(*) AS fts_검색   FROM articles WHERE search_vector @@ to_tsquery('simple', '검색');
SELECT count(*) AS fts_검색은 FROM articles WHERE search_vector @@ to_tsquery('simple', '검색은');
-- 접두사 검색(:*)으로 "검색으로 시작하는 어절" 은 찾을 수 있다 (이 데이터에서는 LIKE '%검색%' 과 같은 28건).
-- 다만 어절 중간에 들어간 경우(예: "한국어검색")는 접두사가 아니라서 못 찾는다
SELECT count(*) AS fts_검색_prefix FROM articles WHERE search_vector @@ to_tsquery('simple', '검색:*');

\echo '== 2. pg_trgm 과 2글자 단어 =='
-- '검색' 은 앞뒤 공백을 붙여 "  검", " 검색", "검색 " 3조각이 된다 (한글 조각은 해시값으로 표시)
SELECT show_trgm('검색');
-- 그런데 LIKE '%검색%' 패턴에서는 앞뒤가 % 라 공백 조각을 쓸 수 없고,
-- 2글자만으로는 온전한 3글자 조각이 하나도 나오지 않는다 → 인덱스가 후보를 거르지 못한다
DROP INDEX IF EXISTS articles_body_trgm_idx;
-- 다시 실행할 때 이전 실행의 bigm 인덱스(3절)가 남아 있으면 플래너가 그쪽을 고르므로 먼저 지운다
DROP INDEX IF EXISTS articles_body_bigm_idx;
DROP INDEX IF EXISTS articles_title_bigm_idx;
CREATE INDEX IF NOT EXISTS articles_body_trgm_idx ON articles USING gin (body gin_trgm_ops);
ANALYZE articles;

-- articles 는 120건뿐이라 플래너는 인덱스가 있어도 Seq Scan 이 더 싸다고 판단하기 쉽다.
-- 아래처럼 트랜잭션 안에서만 enable_seqscan = off 로 두면 "인덱스로 처리할 수 있는지" 를 볼 수 있다.
-- (SET LOCAL 은 COMMIT 과 함께 원래 값으로 돌아온다. 실서비스 튜닝 방법이 아니라 관찰용이다)
BEGIN;
SET LOCAL enable_seqscan = off;
-- 2글자: 인덱스를 타더라도 모든 행이 후보가 되고 Recheck 에서 대부분 버려진다
EXPLAIN ANALYZE SELECT id FROM articles WHERE body LIKE '%검색%';
-- 3글자 이상: 조각이 생기므로 인덱스가 후보를 줄인다
EXPLAIN ANALYZE SELECT id FROM articles WHERE body LIKE '%검색엔진%';
COMMIT;

\echo '== 3. pg_bigm: 2글자 조각(bigram) =='
-- 앞뒤 공백 1개를 붙여 2글자씩 자른다. "검색은" → " 검", "검색", "색은", "은 "
-- 2글자 단어 "검색" 도 온전한 조각 "검색" 을 가지므로 LIKE '%검색%' 을 인덱스로 거를 수 있다
SELECT show_bigm('검색은');

-- 인덱스 없음 (bigm 인덱스는 2절에서 지웠다): Seq Scan 으로 모든 행의 본문을 확인
EXPLAIN ANALYZE SELECT id FROM articles WHERE body LIKE '%검색%';

-- pg_bigm 은 별도 연산자 없이 평범한 LIKE 를 인덱스로 처리한다 (gin_bigm_ops)
CREATE INDEX IF NOT EXISTS articles_body_bigm_idx ON articles USING gin (body gin_bigm_ops);
-- title LIKE ... OR body LIKE ... 처럼 두 컬럼을 OR 로 찾으려면 두 컬럼 모두 인덱스가 있어야 한다
-- (playground bigm 모드가 이 조건을 쓴다. 한쪽만 있으면 OR 전체가 Seq Scan 이 된다)
CREATE INDEX IF NOT EXISTS articles_title_bigm_idx ON articles USING gin (title gin_bigm_ops);
ANALYZE articles;

-- 인덱스 있음 (120건이라 enable_seqscan = off 로 인덱스 경로를 확인)
-- 3장의 trgm 인덱스와 달리 Recheck 로 버려지는 행이 거의 없다
BEGIN;
SET LOCAL enable_seqscan = off;
EXPLAIN ANALYZE SELECT id FROM articles WHERE body LIKE '%검색%';
-- 제목 인덱스까지 있으면 OR 조건도 두 인덱스를 BitmapOr 로 합쳐 처리한다
EXPLAIN ANALYZE SELECT id FROM articles WHERE title LIKE '%검색%' OR body LIKE '%검색%';
COMMIT;

-- 조사가 붙은 "검색은" 도 그대로 부분 일치로 찾지만, LIKE 는 글자 그대로 일치라
-- "검색은" 이 들어 있는 글만 나온다. 조사 문제는 "검색" 처럼 줄기만 넣어 부분 일치로 푼다
SELECT count(*) AS like_검색   FROM articles WHERE title LIKE '%검색%'   OR body LIKE '%검색%';
SELECT count(*) AS like_검색은 FROM articles WHERE title LIKE '%검색은%' OR body LIKE '%검색은%';

-- bigm_similarity: 겹치는 bigram 비율 (0 ~ 1). 문자열 전체를 비교하므로 짧은 제목에서 의미가 크다
SELECT id, title, round(bigm_similarity('검색은', title)::numeric, 3) AS sim
FROM articles
WHERE title LIKE '%검색%'
ORDER BY sim DESC, id
LIMIT 5;

-- =% 연산자: bigm_similarity >= pg_bigm.similarity_limit (기본 0.3)
-- 확인 결과: shared_preload_libraries 없이도 SET 은 된다. 다만 새 세션에서 pg_bigm 라이브러리가
-- 아직 로드되지 않았을 때 SHOW pg_bigm.similarity_limit 를 먼저 하면
-- "unrecognized configuration parameter" 오류가 난다. 함수·연산자를 한 번 쓰면(위 show_bigm) 로드된다.
SET pg_bigm.similarity_limit = 0.2;
SHOW pg_bigm.similarity_limit;
SELECT id, title FROM articles WHERE title =% '검색은' ORDER BY id;
RESET pg_bigm.similarity_limit;

\echo '== 4. PGroonga: Groonga 전문 검색 엔진 연동 =='
-- 기본 토크나이저(TokenBigram)는 한글을 pg_bigm 처럼 2글자씩 자른다
SELECT pgroonga_command('tokenize', ARRAY['tokenizer', 'TokenBigram', 'string', '검색은'])::jsonb -> 1 AS tokens;

DROP INDEX IF EXISTS articles_pgroonga_idx;

-- &@~ 는 검색어를 쿼리 문법으로 해석한다 ("검색 OR 노트북", "-제외어" 등).
-- 확인 결과: 인덱스가 없어도 &@~ 는 Seq Scan 으로 동작하며 결과 건수도 같다.
EXPLAIN ANALYZE SELECT id FROM articles WHERE ARRAY[title, body] &@~ '검색';

-- 확인 결과: 인덱스 없이 찾으면 pgroonga_score 는 항상 0 이다 (점수는 Groonga 인덱스가 계산)
SELECT id, title, pgroonga_score(tableoid, ctid) AS score
FROM articles WHERE ARRAY[title, body] &@~ '검색'
ORDER BY id LIMIT 3;

-- title·body 를 배열로 묶은 식 인덱스 하나로 두 컬럼을 함께 검색한다
CREATE INDEX IF NOT EXISTS articles_pgroonga_idx ON articles USING pgroonga ((ARRAY[title, body]));
ANALYZE articles;

-- 인덱스 있음: PGroonga 인덱스는 플래너 추정 비용이 매우 낮아서
-- 120건에서도 enable_seqscan = off 없이 Index Scan 을 고른다 (확인 결과)
EXPLAIN ANALYZE SELECT id FROM articles WHERE ARRAY[title, body] &@~ '검색';
-- 인덱스로 찾으면 pgroonga_score 가 의미 있는 값을 낸다 (검색어가 많이 나올수록 높음)
SELECT id, title, pgroonga_score(tableoid, ctid) AS score
FROM articles WHERE ARRAY[title, body] &@~ '검색'
ORDER BY score DESC, id LIMIT 5;
-- 확인 결과: 인덱스가 있어도 Seq Scan 으로 처리되면 점수는 0 이다.
-- 인덱스와 다른 식(예: title &@~ '검색' 만 단독으로)으로 쓰면 이 인덱스를 못 써서 역시 0 이 된다
SELECT id, title, pgroonga_score(tableoid, ctid) AS score
FROM articles WHERE title &@~ '검색'
ORDER BY id LIMIT 3;

-- PGroonga 도 "검색은" 은 "검색"+"색은" 이 이어진 곳만 찾는다 (LIKE 와 같은 2건).
-- 쿼리 문법으로 여러 표현을 한 번에: "검색 OR 노트북"
SELECT count(*) AS pgroonga_검색은 FROM articles WHERE ARRAY[title, body] &@~ '검색은';
SELECT count(*) AS pgroonga_or     FROM articles WHERE ARRAY[title, body] &@~ '검색 OR 노트북';

\echo '== 5. 4방식 비교: 검색어별 건수 =='
-- trgm 은 03장·playground 와 같은 word_similarity 0.5 기준
SET pg_trgm.word_similarity_threshold = 0.5;
SELECT w AS 검색어,
       (SELECT count(*) FROM articles WHERE search_vector @@ plainto_tsquery('simple', w))       AS fts_simple,
       (SELECT count(*) FROM articles WHERE w <% title OR w <% body)                            AS trgm_word_sim,
       (SELECT count(*) FROM articles WHERE title LIKE '%' || w || '%' OR body LIKE '%' || w || '%') AS bigm_like,
       (SELECT count(*) FROM articles WHERE ARRAY[title, body] &@~ w)                           AS pgroonga
FROM unnest(ARRAY['검색', '검색은', '검색엔진', '노트북', '랩탑', '포스트그래스']) AS w;
RESET pg_trgm.word_similarity_threshold;

\echo '== 5-1. products 에도 PGroonga 인덱스 (playground pgroonga/products 용) =='
-- 인덱스가 없으면 1만 건을 Seq Scan 하며 &@~ 를 행마다 계산해 약 1.7초가 걸리고 score 는 0 이다.
-- articles 와 같은 식(ARRAY[name, description])으로 만들어야 playground 쿼리가 이 인덱스를 쓴다.
DROP INDEX IF EXISTS products_pgroonga_idx;
EXPLAIN (ANALYZE, COSTS OFF)
SELECT count(*) FROM products WHERE ARRAY[name, description] &@~ '무선 이어폰';

CREATE INDEX IF NOT EXISTS products_pgroonga_idx ON products USING pgroonga ((ARRAY[name, description]));
ANALYZE products;

EXPLAIN (ANALYZE, COSTS OFF)
SELECT count(*) FROM products WHERE ARRAY[name, description] &@~ '무선 이어폰';
SELECT id, name, pgroonga_score(tableoid, ctid) AS score
FROM products WHERE ARRAY[name, description] &@~ '무선 이어폰'
ORDER BY score DESC, id LIMIT 3;

\echo '== 6. 인덱스 크기 비교 (articles) =='
SELECT c.relname AS index_name,
       pg_size_pretty(pg_relation_size(c.oid)) AS size
FROM pg_class c
WHERE c.relname IN ('articles_body_trgm_idx', 'articles_body_bigm_idx', 'articles_title_bigm_idx', 'articles_pgroonga_idx')
ORDER BY c.relname;
-- PGroonga 는 0 bytes 로 나온다: 실제 색인은 PostgreSQL 테이블 파일이 아니라
-- 데이터베이스 디렉터리의 Groonga 파일(pgrn*)에 저장되기 때문이다.
-- Groonga 파일 크기 합계 (pg_ls_dir 은 superuser 권한 필요 — 이 실습의 search 계정은 superuser).
-- Groonga 는 파일을 미리 크게 잡아 두므로 데이터 양에 비해 크게 나온다
SELECT count(*) AS groonga_files,
       pg_size_pretty(sum((pg_stat_file('base/' || d.oid || '/' || f)).size)) AS groonga_size
FROM pg_database d, pg_ls_dir('base/' || d.oid) AS f
WHERE d.datname = current_database() AND f LIKE 'pgrn%';
