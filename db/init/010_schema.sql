-- 실습용 테이블. 인덱스는 만들지 않는다 — db/chapters/*.sql 에서 학습자가 직접 만든다.

-- 직접 작성한 한국어 글 (약 120건)
CREATE TABLE articles (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title      text NOT NULL,
  body       text NOT NULL,
  category   text NOT NULL,          -- IT, 여행, 요리, 건강, 경제 등
  created_at timestamptz NOT NULL DEFAULT now(),
  -- 제목은 가중치 A, 본문은 B 로 묶은 검색용 벡터 (입력·수정 시 자동 계산)
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', title), 'A') ||
    setweight(to_tsvector('simple', body),  'B')
  ) STORED
);

-- generate_series 로 만든 가상 상품 (10,000건) — 인덱스 효과 실습용
CREATE TABLE products (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL,
  category    text NOT NULL,
  brand       text NOT NULL,
  price       integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  search_vector tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('simple', name), 'A') ||
    setweight(to_tsvector('simple', description), 'B')
  ) STORED
);
