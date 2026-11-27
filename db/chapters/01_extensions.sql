-- =====================================================================
-- 01장. 검색 확장 — 설치된 확장과 검색 관련 설정 확인
-- 실행: docker compose exec db psql -U search -d search_guide -f /chapters/01_extensions.sql
-- 읽기 전용이다 — 조회만 하고 아무것도 만들거나 바꾸지 않는다. 여러 번 실행해도 된다.
-- =====================================================================

\echo '== 1. 지금 켜진 확장 (\\dx) =='
\dx

\echo '== 2. 설치할 수 있는(이미지에 들어 있는) 검색 관련 확장 =='
-- installed_version 이 비어 있으면 "설치할 수는 있지만 아직 켜지 않음"
-- vector(pgvector) 는 이미지에 없으므로 결과에 나오지 않는다
SELECT name, default_version, installed_version
FROM pg_available_extensions
WHERE name IN ('pg_trgm', 'pg_bigm', 'pgroonga', 'fuzzystrmatch', 'btree_gin', 'vector')
ORDER BY name;

\echo '== 3. FTS 기본 언어 설정 (default_text_search_config) =='
-- 이 가이드는 FTS 함수에 항상 'simple' 을 명시하므로 이 값의 영향을 받지 않는다
SHOW default_text_search_config;
