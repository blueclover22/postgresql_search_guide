/* PostgreSQL 검색 학습 가이드 — 라이트/다크 전환
   <head> 에서 불러 첫 화면이 그려지기 전에 저장된 테마를 적용하고, 상단 이동 막대에 전환 버튼을 붙인다.
   기본은 라이트이고 OS 설정은 따르지 않는다. 앱(localhost:3000)과 같은 localStorage 키(theme)를 쓴다. */
(function () {
  var root = document.documentElement;

  function saved() {
    try {
      return localStorage.getItem("theme") === "dark" ? "dark" : "light";
    } catch (e) {
      return "light";
    }
  }

  root.setAttribute("data-theme", saved());

  document.addEventListener("DOMContentLoaded", function () {
    var nav = document.querySelector("nav.nav");
    if (!nav) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";

    function render() {
      var dark = root.getAttribute("data-theme") === "dark";
      button.textContent = dark ? "라이트 모드" : "다크 모드";
      button.setAttribute("aria-label", dark ? "라이트 모드로 전환" : "다크 모드로 전환");
    }

    button.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      root.setAttribute("data-theme", next);
      try {
        localStorage.setItem("theme", next);
      } catch (e) {}
      render();
    });

    render();
    nav.appendChild(button);
  });
})();
