/* Страницы для поисковиков: подтягивает актуальные цену и статус из catalog.js
   и считает посещения в Яндекс Метрике (если в config.js указан metrikaId). */
(function () {
  "use strict";
  var C = window.CONFIG || {}, CAT = window.CATALOG || [];
  var MONTHS = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
  function rub(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") + "\u00a0₽"; }
  function date(s) { var p = String(s || "").split("-"); return p.length === 3 ? (+p[2]) + " " + MONTHS[+p[1] - 1] + " " + p[0] : ""; }
  function status(it) { return it.status === "free" ? "Свободно" : it.status === "soon" ? "Освобождается " + date(it.freeFrom) : "Занято, можно встать в очередь"; }
  CAT.forEach(function (it) {
    document.querySelectorAll('[data-price="' + it.id + '"]').forEach(function (el) { el.textContent = rub(it.price) + " / мес"; });
    document.querySelectorAll('[data-status="' + it.id + '"]').forEach(function (el) { el.textContent = status(it); el.className = "st st-" + it.status; });
  });

  var MID = Number(C.metrikaId || 0);
  if (!MID) return;
  (function (m, e, t, r, i, k, a) { m[i] = m[i] || function () { (m[i].a = m[i].a || []).push(arguments); }; m[i].l = 1 * new Date();
    k = e.createElement(t); a = e.getElementsByTagName(t)[0]; k.async = 1; k.src = r; a.parentNode.insertBefore(k, a);
  })(window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");
  window.ym(MID, "init", { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true, params: { source: "poisk_sait" } });
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest("[data-goal]") : null;
    if (a) try { window.ym(MID, "reachGoal", a.getAttribute("data-goal"), { place: a.getAttribute("data-place") || "", source: "poisk_sait" }); } catch (x) {}
  });
})();
