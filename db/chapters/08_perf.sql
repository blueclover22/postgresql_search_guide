-- =====================================================================
-- 08장. 성능 — 100만 건에서 인덱스 전/후 비교, 인덱스 생성 비용, 운영
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/08_perf.sql
-- 여러 번 실행해도 된다 — 데이터는 products_big 이 비어 있을 때만 만들고,
-- 인덱스는 8-2 에서 지우고 8-3 에서 다시 만든다.
-- 대상: products_big (1,000,000건, products 와 같은 생성기로 만든 별도 테이블)
-- =====================================================================

-- 실행마다 걸린 시간을 "Time: ..." 으로 표시한다
\timing on

\echo '== 8-1. 대량 데이터: products_big 100만 건 =='
-- LIKE products INCLUDING ALL: 컬럼, identity, 생성 컬럼(search_vector), NOT NULL, 기본값을 그대로 복사한다.
-- 확인 결과: INCLUDING ALL 은 인덱스도 복사한다 (products 의 02~07장 인덱스 7개 + 기본 키).
-- 그러면 "인덱스 전" 비교가 안 되므로 EXCLUDING INDEXES 로 빼고, 기본 키만 따로 둔다
CREATE TABLE IF NOT EXISTS products_big (
  LIKE products INCLUDING ALL EXCLUDING INDEXES,
  PRIMARY KEY (id)
);
-- 07장을 실행한 DB 에서는 동의어용 생성 컬럼 search_vector_syn 도 복사된다.
-- 이 장은 쓰지 않고, 남겨 두면 07장을 다시 실행할 때 ko_search 설정을 지우지 못한다
-- (확인 결과: "cannot drop text search configuration ko_search because other objects depend on it").
-- 그래서 데이터를 넣기 전에 지운다
ALTER TABLE products_big DROP COLUMN IF EXISTS search_vector_syn;

-- 비어 있을 때만 100만 건을 만든다 (다시 실행할 때 수십 초씩 기다리지 않도록)
SELECT NOT EXISTS (SELECT 1 FROM products_big) AS need_seed \gset
\if :need_seed
\echo '-- products_big 이 비어 있다: 100만 건을 만든다'
-- db/init/030_seed_products.sql 과 같은 생성기, 같은 시작값이다.
-- 그래서 앞 10,000건은 products 와 같은 내용이 된다 (확인 결과: id 1~10000 의 name·description·price 일치).
-- 확인 결과: INSERT 약 11~14초 (search_vector 생성 컬럼 계산 포함)
SELECT setseed(0.42);

INSERT INTO products_big (name, description, category, brand, price)
SELECT
  w.adjs[r.ai] || ' ' || w.items[r.ii] || ' ' || chr(65 + r.code_letter) || '-' || lpad(r.code_num::text, 3, '0'),
  w.brands[r.bi] || '에서 만든 ' || w.adjs[r.ai] || ' ' || w.items[r.ii] || ' 제품입니다. '
    || w.feats[r.fi] || ' 제품으로 ' || w.uses[r.ui] || ' 쓰기 좋습니다.',
  w.item_cats[r.ii],
  w.brands[r.bi],
  r.price
FROM (
  SELECT
    ARRAY['가벼운','무선','휴대용','고급','실속형','접이식','대용량','초소형','프리미엄','스마트',
          '방수','저소음','친환경','클래식','미니','고속','슬림','충전식','다용도','튼튼한'] AS adjs,
    ARRAY['노트북','랩탑','스마트폰','휴대폰','이어폰','헤드폰','키보드','마우스','모니터','태블릿',
          '냄비','프라이팬','믹서기','전기포트','에어프라이어','도마',
          '텐트','침낭','캠핑의자','등산화','배낭',
          '운동화','후드티','청바지','가방','우산',
          '요가매트','덤벨','물병','마사지기'] AS items,
    ARRAY['전자기기','전자기기','전자기기','전자기기','전자기기','전자기기','전자기기','전자기기','전자기기','전자기기',
          '주방','주방','주방','주방','주방','주방',
          '아웃도어','아웃도어','아웃도어','아웃도어','아웃도어',
          '패션','패션','패션','패션','패션',
          '건강','건강','건강','건강'] AS item_cats,
    ARRAY['한빛','누리','바다전자','솔빛','가온','다온','미르','하늘상사','별빛','온새미'] AS brands,
    ARRAY['배터리가 오래 가는','세척이 쉬운','선물용으로 좋은','가성비가 뛰어난','디자인이 세련된',
          '내구성이 좋은','휴대가 편한','소음이 적은'] AS feats,
    ARRAY['출퇴근길에','집에서','캠핑장에서','사무실에서','여행 중에','운동할 때'] AS uses
) AS w
CROSS JOIN LATERAL (
  SELECT
    g,
    1 + floor(random() * 20)::int  AS ai,
    1 + floor(random() * 30)::int  AS ii,
    1 + floor(random() * 10)::int  AS bi,
    1 + floor(random() * 8)::int   AS fi,
    1 + floor(random() * 6)::int   AS ui,
    floor(random() * 26)::int      AS code_letter,
    floor(random() * 1000)::int    AS code_num,
    (5 + floor(random() * 500)::int) * 1000 AS price
  FROM generate_series(1, 1000000) AS g
) AS r
ORDER BY r.g;

-- VACUUM: 방금 넣은 행을 "모두에게 보임" 으로 표시해 둔다. 하지 않으면 첫 Seq Scan 이
-- 이 표시(hint bit)를 쓰느라 페이지를 다시 기록해 8-2 의 첫 측정만 느려진다.
-- ANALYZE: 행 수·값 분포 통계를 만든다. 없으면 플래너가 100만 건인 줄 모르고 계획을 세운다.
-- 확인 결과: 약 30초 — 대부분 ANALYZE 의 description 열 통계다 (8-6 참고)
VACUUM (ANALYZE) products_big;
\else
\echo '-- products_big 에 이미 데이터가 있다: 생성을 건너뛴다'
\endif

SELECT count(*) AS rows FROM products_big;
-- 테이블(힙) 크기와 TOAST 등을 포함한 크기, 인덱스 크기.
-- 확인 결과: 힙 464 MB. 처음 실행하면 인덱스는 기본 키 21 MB 뿐이고,
-- 다시 실행하면 이전 실행에서 만든 인덱스까지 더해 185 MB 로 나온다 (PGroonga 는 0 으로 셈)
SELECT pg_size_pretty(pg_relation_size('products_big'))       AS heap_size,
       pg_size_pretty(pg_table_size('products_big'))          AS table_size,
       pg_size_pretty(pg_indexes_size('products_big'))        AS index_size;

-- 8-2 / 8-4 에서 쓰는 검색어 — 일치하는 행이 수십 건뿐인 것으로 골랐다.
-- LIMIT 20 은 20건을 찾으면 멈춘다. 일치가 많으면 Seq Scan 도 앞쪽에서 20건을 찾고 일찍 끝나서
-- 인덱스의 효과가 가려진다. 일치가 적을수록 Seq Scan 은 테이블을 끝까지(또는 대부분) 읽어야 한다.
-- 일치가 많은 경우('무선' 약 5만 건)는 8-5 에서 따로 본다.
-- pg_trgm 유사도 기준은 03장·playground 와 같은 word_similarity 0.5
SET pg_trgm.word_similarity_threshold = 0.5;

\echo '== 8-2. 인덱스 전: 100만 건 Seq Scan =='
-- 이 장이 만드는 인덱스 5개를 지우고 "인덱스 없음" 에서 시작한다 (기본 키는 남긴다).
-- 인덱스 5개로 7가지 방식을 처리한다: trgm GIN 은 ILIKE 와 유사도(<%)가, search_vector GIN 은
-- FTS 와 FTS+순위가 함께 쓴다
DROP INDEX IF EXISTS products_big_name_pattern_idx;
DROP INDEX IF EXISTS products_big_name_trgm_idx;
DROP INDEX IF EXISTS products_big_search_vector_idx;
DROP INDEX IF EXISTS products_big_desc_bigm_idx;
DROP INDEX IF EXISTS products_big_pgroonga_idx;

-- BUFFERS: 읽은 페이지(8KB) 수. shared hit 는 PostgreSQL 메모리(shared_buffers)에서,
-- read 는 디스크(또는 OS 캐시)에서 읽은 것이다. 테이블이 464 MB 라 128 MB 인 shared_buffers 에 다 들어가지 않는다.
-- Seq Scan 은 CPU 여러 개로 나눠 읽기도 한다 (Gather + Parallel Seq Scan, Workers Launched).
-- 확인 결과: (1)~(6) 모두 Parallel Seq Scan(작업자 2 + 본 프로세스)으로 100만 행을 모두 검사하고
-- 약 59,000 페이지(464 MB)를 읽는다. 아래 각 쿼리의 시간은 두 번 실행한 Execution Time 이다

-- (1) LIKE 앞부분 일치 (02장) — 확인 결과: 118 / 96 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE name LIKE '무선 이어폰 K-1%' LIMIT 20;

-- (2) ILIKE 부분 일치 (02·03장) — 소문자 k 로 찾아도 'K-10x' 가 나온다. 확인 결과: 189 / 202 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE name ILIKE '%이어폰 k-10%' LIMIT 20;

-- (3) pg_trgm 유사도 (03장) — 오타 '이어펀' 으로도 비슷한 상품명을 찾는다.
-- 행마다 trigram 을 만들고 비교하므로 Seq Scan 일 때 가장 무거운 쪽에 속한다. 확인 결과: 760 / 863 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE '이어펀 K-102' <% name LIMIT 20;

-- (4) FTS (04장) — search_vector 는 저장된 생성 컬럼이라 행마다 @@ 비교만 한다. 확인 결과: 119 / 120 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE search_vector @@ websearch_to_tsquery('simple', '하늘상사에서 무선 이어폰 캠핑장에서') LIMIT 20;

-- (5) FTS + 순위 (05장) — 점수 순으로 정렬하려면 일치한 행을 모두 찾아야 하므로 LIMIT 으로 일찍 멈출 수 없다.
-- 확인 결과: 114 / 127 ms (일치가 35건뿐이라 정렬 비용은 작다)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products_big, websearch_to_tsquery('simple', '하늘상사에서 무선 이어폰 캠핑장에서') AS q
WHERE search_vector @@ q
ORDER BY rank DESC, id LIMIT 20;

-- (6) pg_bigm (06장) — 설명(description) 부분 일치. 평범한 LIKE 이다. 확인 결과: 131 / 142 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE description LIKE '%하늘상사에서 만든 무선 이어폰 제품입니다. 배터리가%' LIMIT 20;

-- (7) PGroonga (06장) — 인덱스 없이 &@~ 를 행마다 계산하면 매우 느리다 (06장: 1만 건에 약 1.7초).
-- 100만 건 전체를 EXPLAIN ANALYZE 하면 오래 기다려야 하므로, 실행 계획만 보고(ANALYZE 없음)
-- 시간은 앞 2만 건(id <= 20000)으로 잰다.
-- 확인 결과: 2만 건에 약 2.6초 (병렬 없이 한 프로세스). 이 스크립트 밖에서 인덱스가 있는 상태로
-- enable_indexscan·enable_bitmapscan = off 를 두고 100만 건 전체를 한 번 재 보니
-- Parallel Seq Scan 으로 43.9초가 걸렸다 (/bench 의 15초 제한을 넘는다)
EXPLAIN
SELECT id, name FROM products_big
WHERE ARRAY[name, description] &@~ '하늘상사에서 무선 이어폰 캠핑장에서' LIMIT 20;

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE id <= 20000 AND ARRAY[name, description] &@~ '하늘상사에서 무선 이어폰 캠핑장에서' LIMIT 20;

-- 100만 건 전체는 statement_timeout 으로 5초에서 끊어 본다 (/bench 화면은 15초).
-- 시간 초과는 오류라서 그냥 실행하면 ON_ERROR_STOP 으로 스크립트가 멈춘다.
-- DO 블록 안에서 query_canceled 를 받아 안내만 출력하고 다음으로 넘어간다.
-- statement_timeout 은 문장이 시작될 때 정해지므로 DO 블록 안이 아니라 밖에서 SET 한다
-- (확인 결과: DO 블록 안에서 SET LOCAL 하면 그 DO 문장에는 적용되지 않는다).
-- 확인 결과: 5.0초에 깔끔하게 취소되고 NOTICE 가 나온다
SET statement_timeout = '5s';
DO $$
BEGIN
  PERFORM id FROM products_big
  WHERE ARRAY[name, description] &@~ '하늘상사에서 무선 이어폰 캠핑장에서' LIMIT 20;
  RAISE NOTICE 'PGroonga 인덱스 없음: 5초 안에 끝났다';
EXCEPTION WHEN query_canceled THEN
  RAISE NOTICE 'PGroonga 인덱스 없음: 5초 안에 끝나지 않아 중단했다 (%)', SQLERRM;
END $$;
RESET statement_timeout;

\echo '== 8-3. 인덱스 생성: 시간과 크기 =='
-- maintenance_work_mem: CREATE INDEX 가 정렬·GIN 단어 목록을 모을 때 쓰는 메모리 상한 (기본 64MB).
-- 100만 건에서는 64MB 로 부족해 모은 것을 여러 번 나눠 인덱스에 쓰게 되어 생성이 느려진다.
-- 확인 결과(64MB → 512MB): bigm 6.6초 → 4.0초, trgm 1.8초 → 1.2초, FTS GIN 1.3초 → 0.9초,
-- B-tree 0.56초 → 0.51초 (B-tree 는 64MB 안에서 정렬이 거의 끝나 차이가 작다).
-- SET 은 이 세션에만 적용된다 (서버 설정은 바꾸지 않는다). 동시에 여러 인덱스를 만들면
-- 그만큼씩 메모리를 쓰므로 서버 설정을 크게 올릴 때는 메모리 여유를 따져야 한다
SET maintenance_work_mem = '512MB';

-- 아래 "Time:" 이 각 인덱스 생성 시간이다.
-- 확인 결과(두 번 실행): B-tree 0.51 / 0.50초, trgm GIN 1.28 / 1.43초, FTS GIN 1.02 / 1.14초,
-- bigm GIN 4.17 / 4.18초, PGroonga 5.3 / 6.0초
CREATE INDEX products_big_name_pattern_idx  ON products_big (name text_pattern_ops);
CREATE INDEX products_big_name_trgm_idx     ON products_big USING gin (name gin_trgm_ops);
CREATE INDEX products_big_search_vector_idx ON products_big USING gin (search_vector);
CREATE INDEX products_big_desc_bigm_idx     ON products_big USING gin (description gin_bigm_ops);
CREATE INDEX products_big_pgroonga_idx      ON products_big USING pgroonga ((ARRAY[name, description]));
RESET maintenance_work_mem;
-- CREATE INDEX 는 열 통계를 바꾸지 않으므로 여기서 ANALYZE 를 다시 하지 않는다 (8-1 에서 했다).
-- 확인 결과: 이 테이블의 ANALYZE 는 약 29초 걸리고 거의 전부 description 열이다 (8-6 참고)

-- 확인 결과: PGroonga 는 DROP INDEX 때 Groonga 파일을 바로 지우지 않는다. 다음에 PGroonga 인덱스가 있는
-- 테이블을 VACUUM 할 때 쓰지 않는 파일을 지운다. 이 장을 다시 실행할 때마다 8-2 에서 지운 이전 인덱스의
-- 파일이 쌓이지 않도록 여기서 VACUUM 한다 (모든 행이 이미 정리되어 있어 테이블은 거의 읽지 않는다).
-- 확인 결과: 0.1초 정도. 두 번째 실행 뒤에도 DB 크기가 그대로였다 (VACUUM 이 없으면 실행마다 약 390 MB 씩 늘어난다)
VACUUM products_big;

-- 인덱스 크기. 테이블(힙) 크기 464 MB 와 비교해 본다.
-- 확인 결과: bigm 60 MB, B-tree(name) 43 MB, trgm 35 MB, FTS GIN 26 MB, 기본 키 21 MB, PGroonga 0 bytes
SELECT i.indexrelid::regclass AS index_name,
       am.amname              AS method,
       pg_size_pretty(pg_relation_size(i.indexrelid)) AS size
FROM pg_index i
JOIN pg_class c ON c.oid = i.indexrelid
JOIN pg_am am   ON am.oid = c.relam
WHERE i.indrelid = 'products_big'::regclass
ORDER BY pg_relation_size(i.indexrelid) DESC, 1;

-- PGroonga 는 위에서 0 bytes 다: 색인이 Groonga 파일(pgrn*)에 따로 저장되기 때문이다 (06장 6절).
-- Groonga 의 object_list 에서 이 인덱스의 객체(Sources<파일번호>, Lexicon<파일번호>_0 ...)와
-- 그 파일 경로를 찾아 크기를 더한다. 파일번호는 pg_relation_filenode 다.
-- 확인 결과: 파일 5개, 390 MB — 다른 인덱스를 모두 더한 것(164 MB)보다 크고 힙(464 MB)에 가깝다.
-- 내역: Sources<번호>.array 256 MB, Lexicon<번호>_0.index(단어별 위치 목록) 94 MB, Sources 32 MB, Lexicon 8 MB.
-- 추정: Sources...array 는 색인할 값(ARRAY[name, description])을 Groonga 쪽에 한 벌 더 저장한 것이다
SELECT count(*) AS groonga_files,
       pg_size_pretty(sum((pg_stat_file('base/' || d.oid || '/' || f)).size)) AS pgroonga_idx_size
FROM pg_database d,
     pg_ls_dir('base/' || d.oid) AS f,
     jsonb_each(pgroonga_command('object_list')::jsonb -> 1) AS o
WHERE d.datname = current_database()
  AND o.key ~ ('^(Sources|Lexicon)' || pg_relation_filenode('products_big_pgroonga_idx') || '([_.]|$)')
  AND (f = split_part(o.value ->> 'path', '/', 3) OR f LIKE split_part(o.value ->> 'path', '/', 3) || '.%');

\echo '== 8-4. 인덱스 후: 같은 쿼리 =='
-- 확인 결과의 시간은 두 번 실행한 Execution Time 이고, 괄호 안은 8-2(인덱스 없음) 대비 배수다
-- (1) LIKE 앞부분 일치 → B-tree 범위 검색 (name ~>=~ '무선 이어폰 K-1' AND name ~<~ '무선 이어폰 K-2').
-- 확인 결과: Index Scan, 0.18 / 0.14 ms (약 700배), 읽은 페이지 13개
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE name LIKE '무선 이어폰 K-1%' LIMIT 20;

-- (2) ILIKE → trgm GIN 으로 후보를 줄이고 Recheck 로 확인.
-- 확인 결과: Bitmap Index Scan, 2.7 / 2.9 ms (약 70배)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE name ILIKE '%이어폰 k-10%' LIMIT 20;

-- (3) 유사도 → 같은 trgm GIN (Index Cond 는 name %> '이어펀 K-102' 로 바뀐다).
-- 확인 결과: Bitmap Index Scan, 7.0 / 8.5 ms (약 100배). 후보 234건 중 73건을 Filter 에서 버린다
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big WHERE '이어펀 K-102' <% name LIMIT 20;

-- (4) FTS → search_vector GIN. 확인 결과: Bitmap Index Scan, 5.3 / 5.4 ms (약 22배)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE search_vector @@ websearch_to_tsquery('simple', '하늘상사에서 무선 이어폰 캠핑장에서') LIMIT 20;

-- (5) FTS + 순위 → 같은 GIN 으로 일치한 행만 가져와 점수를 계산·정렬한다.
-- 확인 결과: Bitmap Index Scan + Sort, 4.5 / 5.0 ms (약 25배)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products_big, websearch_to_tsquery('simple', '하늘상사에서 무선 이어폰 캠핑장에서') AS q
WHERE search_vector @@ q
ORDER BY rank DESC, id LIMIT 20;

-- (6) pg_bigm → description bigm GIN.
-- 확인 결과: Bitmap Index Scan, 51 / 54 ms (약 2.6배), 인덱스 페이지를 약 3,800개 읽는다.
-- 추정: 검색어가 길어 bigram 조각이 많고, '에서'·'제품' 처럼 거의 모든 행에 있는 조각의 목록까지 읽어 맞춰 보기 때문이다
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE description LIKE '%하늘상사에서 만든 무선 이어폰 제품입니다. 배터리가%' LIMIT 20;

-- (7) PGroonga → 이번에는 100만 건 전체를 그대로 실행한다.
-- 확인 결과: Index Scan, 49 / 51 ms (전체 Seq Scan 43.9초 대비 약 900배)
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE ARRAY[name, description] &@~ '하늘상사에서 무선 이어폰 캠핑장에서' LIMIT 20;

-- 검색어별 실제 일치 건수 (인덱스가 있으니 빠르다).
-- 확인 결과: like_prefix 10, ilike 11, trgm 48, fts 35, bigm 34, pgroonga 35
SELECT (SELECT count(*) FROM products_big WHERE name LIKE '무선 이어폰 K-1%')    AS like_prefix,
       (SELECT count(*) FROM products_big WHERE name ILIKE '%이어폰 k-10%')     AS ilike,
       (SELECT count(*) FROM products_big WHERE '이어펀 K-102' <% name)         AS trgm,
       (SELECT count(*) FROM products_big
         WHERE search_vector @@ websearch_to_tsquery('simple', '하늘상사에서 무선 이어폰 캠핑장에서')) AS fts,
       (SELECT count(*) FROM products_big
         WHERE description LIKE '%하늘상사에서 만든 무선 이어폰 제품입니다. 배터리가%') AS bigm,
       (SELECT count(*) FROM products_big
         WHERE ARRAY[name, description] &@~ '하늘상사에서 무선 이어폰 캠핑장에서')       AS pgroonga;
RESET pg_trgm.word_similarity_threshold;

\echo '== 8-5. 많이 일치할 때: id 순 vs 순위 순 =='
-- '무선' 은 상품명 형용사 20개 중 하나라 약 5만 건(1/20)이 일치한다. 확인 결과: 50,257건
SELECT count(*) AS match_무선 FROM products_big
WHERE search_vector @@ websearch_to_tsquery('simple', '무선');

-- id 순 LIMIT 20: 순서가 정해진 열(기본 키)을 따라가며 일치하는 행 20건만 찾으면 끝난다.
-- 확인 결과: 플래너는 GIN 대신 기본 키 Index Scan 을 고르고, 앞에서 약 580행만 보고 끝난다. 0.46 / 0.33 ms
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name FROM products_big
WHERE search_vector @@ websearch_to_tsquery('simple', '무선')
ORDER BY id LIMIT 20;

-- 순위 순 LIMIT 20: 어느 행의 점수가 가장 높은지 미리 알 수 없으므로
-- 일치한 행을 모두 읽어 점수를 계산하고 정렬해야 한다 (top-N heapsort).
-- 확인 결과: Bitmap Heap Scan 으로 50,257행(약 34,500 페이지)을 모두 읽고 점수를 계산한다. 205 / 219 ms —
-- id 순보다 수백 배 느리고, 인덱스 없는 8-2 의 Seq Scan(약 0.1초)보다도 느리다.
-- 많이 일치하는 검색어에는 인덱스가 순위 정렬 비용을 줄여 주지 못한다
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name, ts_rank(search_vector, q) AS rank
FROM products_big, websearch_to_tsquery('simple', '무선') AS q
WHERE search_vector @@ q
ORDER BY rank DESC, id LIMIT 20;

\echo '== 8-6. 운영: 인덱스 사용 통계, CONCURRENTLY, ANALYZE =='
-- idx_scan: 이 인덱스를 쓴 횟수 (서버 통계. 인덱스를 다시 만들면 0 부터 센다).
-- 오래 운영했는데 0 인 인덱스는 쓰기만 느리게 하고 공간만 차지하므로 지울 후보다.
-- 확인 결과: 사용 횟수는 세션 안에 잠시 모아 두었다가 서버 통계로 넘기기 때문에, 쉬지 않고 이어 실행하는
-- 이 스크립트에서는 8-4 에서 쓴 인덱스도 0 으로 나온다. 아래 함수로 바로 넘기게 한다
SELECT pg_stat_force_next_flush();
-- 확인 결과: PGroonga 인덱스는 8-4 에서 쓰였는데도 idx_scan 이 0 이다 (idx_tup_read 만 늘어난다).
-- EXPLAIN 의 "Index Searches: 0" 과 같은 이유로, PGroonga 는 검색 횟수를 이 통계에 올리지 않는다 (추정).
-- PGroonga 인덱스의 사용 여부는 idx_tup_read 로 본다
SELECT indexrelname AS index_name, idx_scan, idx_tup_read, idx_tup_fetch,
       pg_size_pretty(pg_relation_size(indexrelid)) AS size
FROM pg_stat_user_indexes
WHERE relname = 'products_big'
ORDER BY indexrelname;

-- CREATE INDEX 는 만드는 동안 테이블 쓰기(INSERT/UPDATE/DELETE)를 막는다.
-- CONCURRENTLY 는 쓰기를 막지 않는 대신 테이블을 두 번 훑고 진행 중인 트랜잭션을 기다려서 더 오래 걸린다.
-- 트랜잭션 블록(BEGIN ... COMMIT) 안에서는 실행할 수 없다. psql 은 이 파일의 문장을 하나씩
-- 자동 커밋으로 실행하므로 여기서는 그대로 된다 (웹 화면의 BEGIN READ ONLY 안에서는 불가능).
-- 예시용 작은 인덱스(price)로 해 보고 지운다. 확인 결과: 약 0.55~0.6초
DROP INDEX CONCURRENTLY IF EXISTS products_big_price_idx;
CREATE INDEX CONCURRENTLY products_big_price_idx ON products_big (price);
-- 중간에 실패(취소·오류)하면 INVALID 인덱스가 남는다. indisvalid 가 false 면 지우고 다시 만든다
SELECT indexrelid::regclass AS index_name, indisvalid FROM pg_index
WHERE indexrelid = 'products_big_price_idx'::regclass;
DROP INDEX CONCURRENTLY products_big_price_idx;

-- ANALYZE 가 모은 통계: 플래너는 이것으로 "몇 건이 나올지" 추정해 Seq Scan / 인덱스를 고른다.
-- reltuples 는 추정 행 수, n_distinct·most_common_vals 는 열의 값 분포다
SELECT reltuples::bigint AS est_rows FROM pg_class WHERE oid = 'products_big'::regclass;
SELECT attname, n_distinct, most_common_vals
FROM pg_stats
WHERE tablename = 'products_big' AND attname IN ('category', 'brand')
ORDER BY attname;
-- 추정(rows=)과 실제(actual rows=)가 가까우면 통계가 맞는 것이다 (Parallel 노드의 값은 작업자 1개당이다).
-- 확인 결과: 추정 약 5.5만~5.6만 / 실제 44,600 (3개 합계 133,800). 표본으로 만든 통계라 정확히 같지는 않다.
-- 대량 INSERT·DELETE 직후에는 통계가 낡아 추정이 크게 틀릴 수 있다. autovacuum 이 변경량이
-- 일정 비율(기본 10%)을 넘으면 자동으로 ANALYZE 하지만, 8-1 처럼 대량으로 넣은 직후에는 직접 실행한다
EXPLAIN ANALYZE
SELECT count(*) FROM products_big WHERE category = '건강';
-- ANALYZE 는 전체가 아니라 표본 30,000행(default_statistics_target 100 × 300)만 읽는다.
-- 확인 결과: 그래도 products_big 은 약 29초가 걸리고 그중 description 열이 28.5초다 (name 은 0.4초).
-- 추정: 긴 한글 문장을 정렬 규칙(en_US.utf8)으로 비교·정렬하는 비용이다.
-- 조건에 쓰지 않아 통계가 필요 없는 열은 ALTER TABLE ... ALTER COLUMN ... SET STATISTICS 0 으로 수집에서 뺄 수 있다
-- (이 장은 description 을 LIKE 로 찾으므로 그대로 둔다)
SELECT last_analyze, last_autoanalyze FROM pg_stat_user_tables WHERE relname = 'products_big';
