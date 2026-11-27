// docs/guide/*.html → 팀 공유용 단독 HTML 한 파일
// 사용 (저장소 루트에서): node scripts/build-onefile.js docs/guide docs/postgresql-search-guide.html
// 가이드 장을 고치거나 추가한 뒤 다시 실행한다. 원본 docs/guide/*.html 은 바꾸지 않는다.
const fs = require("fs");
const path = require("path");
const dir = process.argv[2];
const out = process.argv[3];

const PARTS = [
  { name: "1부 · 준비", gain: "실습 환경을 띄우고, 검색 기능이 PostgreSQL 어디에 있는지 지도로 본다", chapters: ["00", "01"] },
  { name: "2부 · 글자 맞추기 검색", gain: "가장 단순한 검색과 오타까지 잡는 유사도 검색", chapters: ["02", "03"] },
  { name: "3부 · 단어 검색", gain: "문서를 단어로 바꿔 찾고, 관련도 순으로 줄 세운다", chapters: ["04", "05"] },
  { name: "4부 · 한국어", gain: "조사와 2글자 단어 문제를 pg_bigm · PGroonga 로 푼다", chapters: ["06"] },
  { name: "5부 · 실무와 운영", gain: "검색창에 붙는 기능, 100만 건 성능, 정기 작업", chapters: ["07", "08"] },
  { name: "6부 · 선택과 정리", gain: "전용 검색엔진과 비교해 고르고, 배운 방식을 한 장에 모아 본다", chapters: ["09", "10"] },
];
const SUMMARY = {
  "00": "Docker · psql · 웹 실행",
  "01": "확장 지도 · 설정 · \\dx",
  "02": "앞부분 일치와 B-tree 인덱스",
  "03": "3글자 조각 유사도 · 오타 허용",
  "04": "tsvector · tsquery · @@",
  "05": "ts_rank · ts_headline",
  "06": "pg_bigm · PGroonga",
  "07": "자동완성 · 오타 · 동의어 · 패싯 · 페이지",
  "08": "100만 건 인덱스 전/후 · 정기 작업",
  "09": "Elasticsearch 등과 장단점 · 선택",
  "10": "원리 · 처리 과정 · 장단점 · 기능별 조합",
};

const files = fs.readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
const css = fs.readFileSync(path.join(dir, "guide.css"), "utf8");
const defs = fs.readFileSync(path.join(dir, files[0]), "utf8").match(/<svg class="defs"[\s\S]*?<\/svg>/)[0];
const no = (f) => f.slice(0, 2);
const chId = (f) => "ch-" + no(f);
const partOf = (n) => PARTS.findIndex((p) => p.chapters.includes(n));
const strip = (s) => s.replace(/<\/span>/g, " ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const short = (s) => s.split(" — ")[0];

const APP_NOTE =
  "앱 없이 읽어도 된다 — 각 항목 뒤 설명이 화면에서 보게 될 결과다. 직접 해 보려면 00장대로 앱을 띄우고 <span class=\"app-open\">로컬 앱</span> 링크를 연다.";

const chapters = files.map((f) => {
  const html = fs.readFileSync(path.join(dir, f), "utf8");
  const title = html.match(/<title>([^<]*)<\/title>/)[1];
  let body = html.match(/<main>([\s\S]*?)<\/main>/)[1];

  // 장별 이동 막대 · 장 목차 카드 (사이드 목차와 장 끝 이전/다음이 대신한다)
  body = body.replace(/<nav class="nav[^"]*">[\s\S]*?<\/nav>\s*/g, "");
  body = body.replace(/<h3>장 목차<\/h3>\s*<div class="cards">[\s\S]*?<\/div>\s*/g, "");
  // 01~09 에 반복된 Git Bash 안내 (00장에 원문이 있다)
  if (no(f) !== "00") body = body.replace(/<p class="callout warn">Git Bash 에서는 <code>MSYS_NO_PATHCONV=1[\s\S]*?\(00장 참고\)\.<\/p>\s*/g, "");
  // 앱 실행 안내 문구를 한 문장으로 통일
  body = body.replace(/<p class="callout">아래 링크는 <code>pnpm dev<\/code> 로 앱이 실행 중일 때만 열린다\. 가이드를 파일로 직접 열었을 때도 마찬가지다\.<\/p>/, `<p class="callout app">${APP_NOTE}</p>`);
  body = body.replace(/<p class="callout">링크는 앱\(<code>pnpm dev<\/code>, <code>localhost:3000<\/code>\)이 실행 중이어야 열린다\. 가이드를 파일로 열었을 때도 같다\.\s*/g, `<p class="callout app">${APP_NOTE} `);
  // 실습 링크: 이름은 글로 남기고, 로컬 앱 링크는 작게 뒤에 붙인다
  body = body.replace(/<a href="(http:\/\/localhost:3000[^"]*)">([\s\S]*?)<\/a>/g, (_, href, label) => `<b class="app-label">${label}</b> <a class="app-open" href="${href}" title="로컬에서 앱을 띄웠을 때 열린다">로컬 앱</a>`);
  // 00장 구성도: 학습용 테스트 환경이라는 안내
  if (no(f) === "00") {
    const cap = /(<figcaption>그림 0-1\.[\s\S]*?<\/figcaption>\s*<\/figure>)/;
    if (!cap.test(body)) throw new Error("그림 0-1 을 찾지 못함");
    body = body.replace(cap, `$1\n<p class="callout warn"><strong>참고용 구성</strong> — 그림 0-1 은 이 가이드를 실습하려고 내 PC 한 대에 세팅한 <strong>테스트 환경</strong>이다. 실제 서비스의 운영 구성(서버 분리·이중화·보안 설정 등)을 제안하는 그림이 아니다.</p>`);
  }
  // 절 제목 통일
  body = body.replace(/(<h2><span class="step-no">[^<]*<\/span>)(playground 에서 해보기|화면에서 해보기)<\/h2>/g, "$1화면 실습 — 무엇이 보이나</h2>");
  // 장 사이 링크 → 문서 안 앵커
  body = body.replace(/href="(\d\d-[a-z-]+\.html)(#[^"]*)?"/g, (_, file, frag) => `href="${frag || "#" + chId(file)}"`);
  if (/href="(?!#|https?:)/.test(body)) throw new Error("남은 상대 링크: " + f);

  // 절(h2)에 id 를 붙이고 사이드 목차용으로 모은다
  const subs = [];
  body = body.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner) => {
    const id = `${chId(f)}-s${subs.length + 1}`;
    subs.push({ id, text: short(strip(inner)) });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  return { f, n: no(f), title, body: body.trim(), subs };
});

// 장 머리(몇 부 · n/10장)와 장 끝(이전/다음)
const sections = chapters.map((c, i) => {
  const p = PARTS[partOf(c.n)];
  const prev = chapters[i - 1];
  const next = chapters[i + 1];
  const pager = `<nav class="pager" aria-label="장 이동">
  ${prev ? `<a class="prev" href="#${chId(prev.f)}"><small>← 이전 장</small>${prev.title}</a>` : `<a class="prev" href="#top"><small>← 처음</small>표지와 학습 지도</a>`}
  ${next ? `<a class="next" href="#${chId(next.f)}"><small>다음 장 →</small>${next.title}</a>` : `<a class="next" href="#top"><small>끝 ↑</small>표지로 돌아가기</a>`}
</nav>`;
  return `<section class="chapter" id="${chId(c.f)}" data-ch="${c.n}">
<p class="ch-meta"><span>${p.name}</span><span>${i + 1} / ${chapters.length}장</span></p>
${c.body}
${pager}
</section>`;
});

const sidebar = PARTS.map((p) => `<div class="side-part"><p>${p.name}</p><ol>
${p.chapters.map((n) => {
  const c = chapters.find((x) => x.n === n);
  return `<li data-ch="${n}"><a class="side-ch" href="#${chId(c.f)}">${c.title.split(" — ")[0]}</a><ol class="side-subs">${c.subs.map((s) => `<li><a href="#${s.id}">${s.text}</a></li>`).join("")}</ol></li>`;
}).join("\n")}
</ol></div>`).join("\n");

const map = PARTS.map((p) => `<div class="map-part"><p class="map-name">${p.name}</p><p class="map-gain">${p.gain}</p><ul>
${p.chapters.map((n) => {
  const c = chapters.find((x) => x.n === n);
  return `<li><a href="#${chId(c.f)}">${c.title.split(" — ")[0]}</a><small>${SUMMARY[n]}</small></li>`;
}).join("\n")}
</ul></div>`).join("\n");

const extraCss = `
/* ── 통합본 레이아웃: 왼쪽 고정 목차 + 본문 ── */
.layout { display: grid; grid-template-columns: 290px minmax(0, 1fr); }
.side { position: sticky; top: 0; height: 100vh; overflow-y: auto; padding: 20px 16px 40px; border-right: 1px solid var(--border); background: var(--panel); font-size: 0.9rem; box-sizing: border-box; }
.side-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 12px; }
.side-head a { font-weight: 700; color: var(--fg); text-decoration: none; }
.side-part > p { margin: 18px 0 4px; font-size: 0.8rem; font-weight: 700; color: var(--muted); letter-spacing: 0.02em; }
.side ol { list-style: none; margin: 0; padding: 0; }
.side-ch { display: block; padding: 4px 8px; border-radius: 6px; color: var(--fg); text-decoration: none; }
.side-ch:hover { background: var(--accent-soft); }
.side li.active > .side-ch { background: var(--accent); color: #fff; }
.side-subs { display: none; margin: 2px 0 6px 10px !important; border-left: 2px solid var(--border); }
.side li.active > .side-subs { display: block; }
.side-subs a { display: block; padding: 2px 10px; color: var(--muted); text-decoration: none; font-size: 0.85rem; }
.side-subs a.on { color: var(--accent); font-weight: 600; }
main { max-width: 880px; }
main a, main code { overflow-wrap: anywhere; }
.menu-btn { display: none; }

/* 표지 */
.cover h1 { font-size: 2.3rem; margin-top: 0.3em; }
.cover .who { color: var(--muted); }
.map { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; margin: 16px 0; counter-reset: part; }
.map-part { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--panel); }
.map-name { margin: 0; font-weight: 700; }
.map-gain { margin: 4px 0 8px; font-size: 0.9rem; color: var(--muted); }
.map-part ul { margin: 0; padding-left: 1.1rem; }
.map-part li { margin: 3px 0; }
.map-part small { display: block; color: var(--muted); font-size: 0.8rem; }
.tracks { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }
.tracks div { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; }
.tracks b { display: block; margin-bottom: 4px; }
.tracks p { margin: 0; font-size: 0.92rem; }

/* 장 */
.chapter { margin-top: 4rem; padding-top: 1.5rem; border-top: 4px solid var(--accent); }
.ch-meta { display: flex; justify-content: space-between; margin: 0; font-size: 0.85rem; font-weight: 600; color: var(--accent); }
.chapter h1 { margin-top: 0.3em; }
h2, .chapter { scroll-margin-top: 16px; }
.pager { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 48px; }
.pager a { display: block; padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; text-decoration: none; color: var(--fg); }
.pager a:hover { border-color: var(--accent); }
.pager small { display: block; color: var(--muted); }
.pager .next { text-align: right; }

/* 실습 링크: 앱 없이도 읽히게 이름은 글로, 링크는 작게 */
.callout.app { border-color: var(--violet); background: var(--violet-soft); }
.app-open { display: inline-block; padding: 0 6px; border: 1px solid var(--border); border-radius: 4px; font-size: 0.75rem; color: var(--muted); text-decoration: none; vertical-align: 1px; white-space: nowrap; }
a.app-open:hover { color: var(--link); border-color: var(--link); }
a.app-open::after { content: " ↗"; }

/* 좁은 화면: 목차는 버튼으로 연다 */
@media (max-width: 1100px) {
  .layout { display: block; }
  table { display: block; overflow-x: auto; }
  .side { position: fixed; z-index: 20; left: 0; top: 0; width: min(320px, 85vw); transform: translateX(-100%); transition: transform 0.2s; box-shadow: 0 0 24px rgba(0,0,0,0.25); }
  body.menu-open .side { transform: none; }
  .menu-btn { display: block; position: fixed; z-index: 21; right: 14px; bottom: 14px; padding: 8px 14px; border: 1px solid var(--border); border-radius: 999px; background: var(--bg); color: var(--fg); font: inherit; box-shadow: 0 2px 10px rgba(0,0,0,0.2); cursor: pointer; }
}
@media print {
  .side, .menu-btn, .pager, .app-open { display: none !important; }
  .layout { display: block; }
  .chapter { break-before: page; border-top: 0; }
}
`;

const js = `
(function () {
  var root = document.documentElement;
  try { root.setAttribute("data-theme", localStorage.getItem("theme") === "dark" ? "dark" : "light"); } catch (e) { root.setAttribute("data-theme", "light"); }
  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.querySelector(".theme-toggle");
    function render() { btn.textContent = root.getAttribute("data-theme") === "dark" ? "라이트" : "다크"; }
    btn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem("theme", next); } catch (e) {}
      render();
    });
    render();

    var body = document.body;
    document.querySelector(".menu-btn").addEventListener("click", function () { body.classList.toggle("menu-open"); });
    document.querySelectorAll(".side a").forEach(function (a) { a.addEventListener("click", function () { body.classList.remove("menu-open"); }); });

    // 지금 읽는 장·절을 목차에 표시
    var items = {}; document.querySelectorAll(".side li[data-ch]").forEach(function (li) { items[li.dataset.ch] = li; });
    var subLinks = {}; document.querySelectorAll(".side-subs a").forEach(function (a) { subLinks[a.getAttribute("href").slice(1)] = a; });
    var heads = Array.prototype.slice.call(document.querySelectorAll(".chapter, .chapter h2"));
    var current = null, currentSub = null;
    function update() {
      var y = 80, ch = null, sub = null;
      for (var i = 0; i < heads.length; i++) {
        if (heads[i].getBoundingClientRect().top > y) break;
        if (heads[i].classList.contains("chapter")) { ch = heads[i].dataset.ch; sub = null; } else sub = heads[i].id;
      }
      if (ch !== current) {
        if (current && items[current]) items[current].classList.remove("active");
        if (ch && items[ch]) { items[ch].classList.add("active"); items[ch].scrollIntoView({ block: "nearest" }); }
        current = ch;
      }
      if (sub !== currentSub) {
        if (currentSub && subLinks[currentSub]) subLinks[currentSub].classList.remove("on");
        if (sub && subLinks[sub]) subLinks[sub].classList.add("on");
        currentSub = sub;
      }
    }
    var queued = false;
    window.addEventListener("scroll", function () { if (!queued) { queued = true; requestAnimationFrame(function () { queued = false; update(); }); } }, { passive: true });
    update();
  });
})();
`;

const doc = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PostgreSQL 검색 학습 가이드 (00~${chapters[chapters.length - 1].n}장 통합본)</title>
<style>
${css}
${extraCss}
</style>
<script>${js}</script>
</head>
<body>
${defs}
<button type="button" class="menu-btn" aria-label="목차 열기">☰ 목차</button>
<div class="layout">
<aside class="side" aria-label="목차">
  <div class="side-head"><a href="#top">PostgreSQL 검색 가이드</a><button type="button" class="theme-toggle"></button></div>
  ${sidebar}
</aside>
<main>
<header class="cover" id="top">
<p class="ch-meta"><span>팀 공유용 통합본</span><span>00 ~ ${chapters[chapters.length - 1].n}장</span></p>
<h1>PostgreSQL 검색 학습 가이드</h1>
<p class="lead">PostgreSQL 18 하나로 검색 기능을 만드는 방법을 처음부터 익힌다.
LIKE 에서 시작해 유사도 검색 · 전문 검색 · 한국어 검색 · 실무 기능 · 100만 건 성능을 거쳐,
Elasticsearch 같은 전용 검색엔진과 비교해 무엇을 고를지 정하고, 마지막 장에서 배운 방식을 원리 · 장단점 · 기능별 조합으로 한데 모은다.</p>
<p class="who">각 장은 <b>그림 → 단계별 도식 → 실행할 SQL → 화면 실습 → 정리</b> 순서다.
그림과 실제 실행 결과가 본문에 들어 있어 이 파일만으로 끝까지 읽을 수 있다.</p>

<h2>학습 지도 — 앞 장이 다음 장의 바탕이 된다</h2>
<div class="map">
${map}
</div>

<h2>읽는 법 — 목적에 맞게 고른다</h2>
<div class="tracks">
  <div><b>개념만 빠르게</b><p>02~06장의 ①그림 · ②도식 · 정리 표만 읽는다. SQL 과 화면 실습은 건너뛰어도 흐름이 이어진다.</p></div>
  <div><b>직접 따라 하기</b><p>00장대로 Docker 와 앱을 띄우고 장마다 SQL 을 실행한다. 화면 실습의 <span class="app-open">로컬 앱</span> 링크가 바로 열린다.</p></div>
  <div><b>도입을 검토하는 경우</b><p>10장(검색 방식 총정리)으로 전체를 본 뒤 09장(비교와 선택)을 읽고, 근거가 필요하면 08장(성능·운영)과 06장(한국어)으로 돌아간다.</p></div>
</div>
</header>

${sections.join("\n\n")}
</main>
</div>
</body>
</html>
`;
fs.writeFileSync(out, doc);
console.log("ok", chapters.length, "chapters,", Buffer.byteLength(doc), "bytes");
