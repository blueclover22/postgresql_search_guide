-- 가상 상품 10,000건.
-- 형용사 · 상품명 · 브랜드 · 특징 단어 배열을 무작위로 조합한다.
-- setseed() 로 난수 시작값을 고정해 컨테이너를 다시 만들어도 같은 데이터가 생성된다.

SELECT setseed(0.42);

INSERT INTO products (name, description, category, brand, price)
SELECT
  -- 예: '무선 이어폰 K-102'
  w.adjs[r.ai] || ' ' || w.items[r.ii] || ' ' || chr(65 + r.code_letter) || '-' || lpad(r.code_num::text, 3, '0'),
  -- 예: '누리에서 만든 무선 이어폰 제품입니다. 배터리가 오래 가는 제품으로 출퇴근길에 쓰기 좋습니다.'
  w.brands[r.bi] || '에서 만든 ' || w.adjs[r.ai] || ' ' || w.items[r.ii] || ' 제품입니다. '
    || w.feats[r.fi] || ' 제품으로 ' || w.uses[r.ui] || ' 쓰기 좋습니다.',
  w.item_cats[r.ii],
  w.brands[r.bi],
  r.price
FROM (
  SELECT
    ARRAY['가벼운','무선','휴대용','고급','실속형','접이식','대용량','초소형','프리미엄','스마트',
          '방수','저소음','친환경','클래식','미니','고속','슬림','충전식','다용도','튼튼한'] AS adjs,
    -- items 와 item_cats 는 같은 위치끼리 짝이다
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
  -- 행마다 배열 위치를 무작위로 고른다 (1부터 시작)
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
  FROM generate_series(1, 10000) AS g
) AS r
ORDER BY r.g;

-- 플래너 통계를 바로 갱신해 장별 실습의 EXPLAIN 결과를 안정시킨다
ANALYZE articles;
ANALYZE products;
