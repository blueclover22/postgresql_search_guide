# PostgreSQL 18 + 한국어 검색 확장 (pg_bigm, PGroonga)
# - pg_bigm: apt 패키지가 없어 builder 스테이지에서 소스 빌드 → 결과 파일만 최종 이미지로 복사
# - PGroonga: Groonga 공식 apt 저장소에서 설치
# - 두 확장 모두 shared_preload_libraries 없이 CREATE EXTENSION 만으로 동작한다

# ---------------------------------------------------------------------
# 1단계: pg_bigm 빌드 (컴파일러·헤더는 이 스테이지에만 있다)
# ---------------------------------------------------------------------
FROM postgres:18-bookworm AS builder

# 빌드·동작 실패 시 1.2-20250903 으로 내린다
ARG PG_BIGM_VERSION=1.2-20261118

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential postgresql-server-dev-18 curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /build
RUN curl -fsSL "https://github.com/pgbigm/pg_bigm/archive/refs/tags/v${PG_BIGM_VERSION}.tar.gz" \
      | tar xz --strip-components=1 \
 && make USE_PGXS=1 \
 && make USE_PGXS=1 install DESTDIR=/out \
 # 최종 이미지에 필요한 파일(.so, .control, .sql)만 남기고 정리한다 (bitcode 등 제외)
 && mkdir -p /dist/lib /dist/extension \
 && cp /out"$(pg_config --pkglibdir)"/pg_bigm.so /dist/lib/ \
 && cp /out"$(pg_config --sharedir)"/extension/pg_bigm* /dist/extension/

# ---------------------------------------------------------------------
# 2단계: 최종 이미지 (빌드 도구 없음)
# ---------------------------------------------------------------------
FROM postgres:18-bookworm

# pg_bigm: builder 결과 복사 (경로는 pg_config --pkglibdir / --sharedir 기준)
COPY --from=builder /dist/lib/ /usr/lib/postgresql/18/lib/
COPY --from=builder /dist/extension/ /usr/share/postgresql/18/extension/

# PGroonga: Groonga apt 저장소 등록 후 설치, 설치용 파일과 apt 목록은 정리
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && curl -fsSL -o /tmp/groonga-apt-source.deb \
      https://packages.groonga.org/debian/groonga-apt-source-latest-bookworm.deb \
 && apt-get install -y --no-install-recommends /tmp/groonga-apt-source.deb \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-18-pgdg-pgroonga \
 && rm -f /tmp/groonga-apt-source.deb \
 && apt-get purge -y --auto-remove curl \
 && rm -rf /var/lib/apt/lists/*

# 07장 동의어 사전: CREATE TEXT SEARCH DICTIONARY ... (SYNONYMS = ko_synonym) 가 이 경로의 .syn 파일을 읽는다
# (파일을 고친 뒤에는 이미지를 다시 빌드하고, 07장 SQL 로 search_vector_syn 을 다시 만들어야 한다)
COPY tsearch_data/ko_synonym.syn /usr/share/postgresql/18/tsearch_data/
