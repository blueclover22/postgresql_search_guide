-- =====================================================================
-- 05장. 검색 결과 순위(ts_rank)와 하이라이트(ts_headline)
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/05_ranking.sql
-- 여러 번 실행해도 된다 — 시작할 때 04장과 같은 이름의 인덱스를 지우고 다시 만든다.
-- =====================================================================

\echo '== 1. ts_rank: 단어 빈도·가중치로 점수 계산 =='
-- 점수가 높은 순으로 정렬하면 "더 잘 맞는" 글이 위로 온다
SELECT id, title,
       round(ts_rank(search_vector, q)::numeric, 4)    AS rank,
       round(ts_rank_cd(search_vector, q)::numeric, 4) AS rank_cd
FROM articles, to_tsquery('simple', '검색') AS q
WHERE search_vector @@ q
ORDER BY rank DESC, id
LIMIT 10;
-- ts_rank_cd(cover density) 는 검색어들이 서로 가까이 붙어 있을수록 점수를 더 준다
SELECT id, title,
       round(ts_rank(search_vector, q)::numeric, 4)    AS rank,
       round(ts_rank_cd(search_vector, q)::numeric, 4) AS rank_cd
FROM articles, to_tsquery('simple', '포스트그레스 | Docker') AS q
WHERE search_vector @@ q
ORDER BY rank_cd DESC, id;

\echo '== 2. 가중치 A/B 효과 =='
-- search_vector 는 제목=A, 본문=B 로 저장되어 있다
SELECT to_tsvector('simple', '검색') AS plain,
       setweight(to_tsvector('simple', '검색'), 'A') AS weighted;

-- 기본 가중치 배열 {D, C, B, A} = {0.1, 0.2, 0.4, 1.0} → 제목에 나온 단어가 본문보다 2.5배 높다
-- 같은 검색어로 B 를 A 와 같게(1.0) 바꾸면 제목 우대가 사라져 순위가 바뀐다
SELECT id, title,
       round(ts_rank(search_vector, q)::numeric, 4)                            AS title_first,
       round(ts_rank('{0.1, 0.2, 1.0, 1.0}', search_vector, q)::numeric, 4)    AS same_weight
FROM articles, to_tsquery('simple', '스마트폰') AS q
WHERE search_vector @@ q
ORDER BY title_first DESC, id;

-- :A 를 붙이면 가중치 A(제목)에 나온 경우만 찾는다
SELECT id, title FROM articles
WHERE search_vector @@ to_tsquery('simple', '스마트폰:A')
ORDER BY id;

\echo '== 3. ts_headline: 찾은 단어 강조 =='
-- 기본값: 찾은 단어를 <b> ... </b> 로 감싼다
SELECT ts_headline('simple', body, to_tsquery('simple', 'Docker')) AS default_opts
FROM articles WHERE search_vector @@ to_tsquery('simple', 'Docker') ORDER BY id LIMIT 2;

-- StartSel/StopSel: 강조 기호 변경, MaxWords/MinWords: 잘라 낼 길이
SELECT ts_headline('simple', body, to_tsquery('simple', 'Docker'),
                   'StartSel=[, StopSel=], MaxWords=8, MinWords=3') AS custom
FROM articles WHERE search_vector @@ to_tsquery('simple', 'Docker') ORDER BY id LIMIT 2;

-- MaxFragments: 본문에서 여러 조각을 뽑아 FragmentDelimiter 로 잇는다
SELECT ts_headline('simple', body, to_tsquery('simple', '노트북 | 랩탑'),
                   'MaxFragments=2, MaxWords=6, MinWords=2, FragmentDelimiter=" ... "') AS fragments
FROM articles WHERE search_vector @@ to_tsquery('simple', '노트북 | 랩탑') ORDER BY id LIMIT 3;
-- 참고: playground 는 HTML 주입을 피하려고 StartSel/StopSel 에 제어 문자를 지정하고
--       화면에서 <mark> 로 바꿔 그린다.

\echo '== 4. 순위 쿼리의 실행 계획 (products 10,000건) =='
-- 04장과 같은 인덱스를 지우고 시작한다 (05장만 따로 실행해도 비교가 되도록)
DROP INDEX IF EXISTS products_search_vector_idx;
-- 07장의 복합 GIN(search_vector, category)도 함께 지운다 (07장 SQL 을 다시 실행하면 복원)
DROP INDEX IF EXISTS products_search_category_idx;

-- 인덱스 없음: 모든 행에 @@ 를 검사 → Seq Scan, 이후 점수 순 정렬
EXPLAIN ANALYZE
SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products, to_tsquery('simple', '이어폰') AS q
WHERE search_vector @@ q
ORDER BY rank DESC
LIMIT 10;

CREATE INDEX IF NOT EXISTS products_search_vector_idx ON products USING gin (search_vector);
ANALYZE products;

-- 인덱스 있음: 후보 행만 Bitmap Index Scan 으로 가져온 뒤 점수를 계산한다.
-- ts_rank 는 인덱스로 계산되지 않으므로 후보가 많을수록 정렬 비용은 남는다.
EXPLAIN ANALYZE
SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products, to_tsquery('simple', '이어폰') AS q
WHERE search_vector @@ q
ORDER BY rank DESC
LIMIT 10;
