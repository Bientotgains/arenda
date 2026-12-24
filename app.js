/* Аренда мест: витрина для всех + админка для владельца.
   Данные админки лежат в облачном хранилище Телеграма владельца (CloudStorage),
   вне Телеграма (для проверки в браузере) — в localStorage этого браузера. */
(function () {
  "use strict";

  // ---------- Телеграм и права ----------
  var tg = window.Telegram && window.Telegram.WebApp;
  var inTG = !!(tg && tg.initData);
  if (tg) { try { tg.ready(); tg.expand(); } catch (e) {} }
  var tgUser = inTG && tg.initDataUnsafe ? tg.initDataUnsafe.user : null;
  var uid = tgUser ? String(tgUser.id) : null;
  var owners = ((window.CONFIG && CONFIG.ownerIds) || []).map(String);
  var params = new URLSearchParams(location.search);
  var setupMode = owners.length === 0;
  var isOwner = (uid && owners.indexOf(uid) >= 0) || (setupMode && inTG);

  // ---------- Яндекс Метрика ----------
  // Номер счётчика берётся из config.js (metrikaId). Пусто — ничего не грузится.
  // Владелец в статистику не попадает. Источник перехода — из метки startapp в ссылке.
  var MID = Number((window.CONFIG && CONFIG.metrikaId) || 0);
  var SRC = (inTG && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || params.get("startapp") || (inTG ? "telegram" : "web");
  function metrikaInit() {
    if (!MID || isOwner) return;
    (function (m, e, t, r, i, k, a) { m[i] = m[i] || function () { (m[i].a = m[i].a || []).push(arguments); }; m[i].l = 1 * new Date();
      k = e.createElement(t); a = e.getElementsByTagName(t)[0]; k.async = 1; k.src = r; a.parentNode.insertBefore(k, a);
    })(window, document, "script", "https://mc.yandex.ru/metrika/tag.js", "ym");
    window.ym(MID, "init", { clickmap: true, trackLinks: true, accurateTrackBounce: true, webvisor: true,
      params: { source: SRC, telegram: inTG ? "да" : "нет" } });
  }
  function goal(name, extra) {
    if (!MID || isOwner || typeof window.ym !== "function") return;
    try { window.ym(MID, "reachGoal", name, Object.assign({ source: SRC }, extra || {})); } catch (e) {}
  }
  metrikaInit();

  var PLATFORMS = [
    { id: "avito", name: "Авито" },
    { id: "cian", name: "Циан" },
    { id: "prokladovki", name: "Прокладовки" },
    { id: "yandex", name: "Яндекс Недв." },
    { id: "domclick", name: "ДомКлик" }
  ];
  var CAT_MAINT = "Обслуживание / ЖКУ";
  var EXPENSE_CATS = [CAT_MAINT, "Налог", "Оборудование / ремонт", "Пропуск", "Реклама", "Прочее"];

  // ---------- Утилиты ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function money(n) { n = Math.round(Number(n) || 0); return n.toLocaleString("ru-RU").replace(/,/g, " ") + " ₽"; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoOf(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseIso(s) { var p = String(s).split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function today() { return params.get("today") || isoOf(new Date()); }
  function fmtDate(s) { if (!s) return "—"; var p = s.split("-"); return p[2] + "." + p[1] + "." + p[0]; }
  function fmtShort(s) { if (!s) return "—"; var p = s.split("-"); return p[2] + "." + p[1]; }
  function daysBetween(a, b) { return Math.round((parseIso(b) - parseIso(a)) / 86400000); }
  function addDays(s, n) { var d = parseIso(s); d.setDate(d.getDate() + n); return isoOf(d); }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function ym(s) { return s.slice(0, 7); }
  function addMonthsYm(ymStr, n) { var y = +ymStr.slice(0, 4), m = +ymStr.slice(5, 7) - 1 + n; var d = new Date(y, m, 1); return d.getFullYear() + "-" + pad(d.getMonth() + 1); }
  var MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  var MONTHS_FULL = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"];
  function ymLabel(s, full) { var m = +s.slice(5, 7) - 1; return (full ? MONTHS_FULL[m] + " " + s.slice(0, 4) : MONTHS[m]); }
  function uidGen(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function toast(t) { var el = $("#toast"); el.textContent = t; el.classList.remove("hidden"); clearTimeout(toast._t); toast._t = setTimeout(function () { el.classList.add("hidden"); }, 2200); }
  function haptic(type) { try { tg && tg.HapticFeedback && tg.HapticFeedback.notificationOccurred(type || "success"); } catch (e) {} }
  function openLink(url) {
    if (inTG && /^https:\/\/t\.me\//.test(url)) { tg.openTelegramLink(url); return; }
    if (inTG) { tg.openLink(url); return; }
    window.open(url, "_blank");
  }

  // ---------- Хранилище ----------
  // В CloudStorage значение до 4096 символов, поэтому состояние режется на куски.
  // Не-ASCII символы экранируются, чтобы не упереться в лимит по байтам.
  // Два буфера (a/b): сначала пишем в свободный, потом переключаем указатель — так данные не бьются при обрыве.
  var Store = {
    cloud: !!(inTG && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast("6.9")),
    call: function (fn, a, b) {
      return new Promise(function (res, rej) {
        var cb = function (err, val) { err ? rej(err) : res(val); };
        b === undefined ? tg.CloudStorage[fn](a, cb) : tg.CloudStorage[fn](a, b, cb);
      });
    },
    getMany: function (keys) {
      var self = this, out = {}, i = 0, batches = [];
      for (i = 0; i < keys.length; i += 20) batches.push(keys.slice(i, i + 20));
      return batches.reduce(function (p, batch) {
        return p.then(function () { return self.call("getItems", batch).then(function (v) { Object.assign(out, v); }); });
      }, Promise.resolve()).then(function () { return out; });
    },
    load: function () {
      if (!this.cloud) { try { var s = localStorage.getItem("arenda_state"); return Promise.resolve(s ? JSON.parse(s) : null); } catch (e) { return Promise.resolve(null); } }
      var self = this;
      return this.getMany(["ptr"]).then(function (v) {
        if (!v.ptr) return null;
        var p = v.ptr.split(":"), buf = p[0], n = +p[1], keys = [];
        for (var i = 0; i < n; i++) keys.push(buf + i);
        return self.getMany(keys).then(function (vals) { return JSON.parse(keys.map(function (k) { return vals[k] || ""; }).join("")); });
      });
    },
    _chain: Promise.resolve(),
    save: function (state) {
      var self = this;
      var json = JSON.stringify(state).replace(/[\u0080-\uffff]/g, function (c) { return "\\u" + ("0000" + c.charCodeAt(0).toString(16)).slice(-4); });
      if (!this.cloud) { try { localStorage.setItem("arenda_state", json); } catch (e) { toast("Не удалось сохранить"); } return Promise.resolve(); }
      this._chain = this._chain.then(function () {
        return self.getMany(["ptr"]).then(function (v) {
          var cur = v.ptr ? v.ptr.split(":") : ["b", "0"];
          var buf = cur[0] === "a" ? "b" : "a", oldN = +cur[1], size = 3900, chunks = [];
          for (var i = 0; i < json.length; i += size) chunks.push(json.slice(i, i + size));
          if (chunks.length > 500) throw new Error("too big");
          return chunks.reduce(function (p, c, i) { return p.then(function () { return self.call("setItem", buf + i, c); }); }, Promise.resolve())
            .then(function () { return self.call("setItem", "ptr", buf + ":" + chunks.length); })
            .then(function () {
              var old = [], ob = cur[0];
              for (var i = 0; i < oldN; i++) old.push(ob + i);
              return old.length ? self.call("removeItems", old).catch(function () {}) : null;
            });
        });
      }).catch(function (e) { console.error(e); toast("Ошибка сохранения в облако Телеграма"); });
      return this._chain;
    }
  };

  // ---------- Состояние ----------
  var S = null; // данные админки
  function emptyState() {
    return { v: 1, settings: { taxRate: 0 }, meta: {}, objects: [], units: [], leases: [], payments: [], expenses: [], listings: {} };
  }
  var saveTimer = null;
  function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(function () { Store.save(S); }, 300); }

  function objectOf(id) { return S.objects.filter(function (o) { return o.id === id; })[0]; }
  function unitOf(id) { return S.units.filter(function (u) { return u.id === id; })[0]; }
  function leaseOf(id) { return S.leases.filter(function (l) { return l.id === id; })[0]; }
  function unitName(u) { var o = objectOf(u.objectId); return (o ? o.name + " · " : "") + u.name; }
  function activeOn(l, d) { return l.start <= d && (!l.end || d < l.end); }
  function activeLease(unitId, d) { d = d || today(); return S.leases.filter(function (l) { return l.unitId === unitId && activeOn(l, d); })[0]; }
  function nextLease(unitId, d) { d = d || today(); return S.leases.filter(function (l) { return l.unitId === unitId && l.start > d; }).sort(function (a, b) { return a.start < b.start ? -1 : 1; })[0]; }
  function listingOf(unitId, pid) { var L = S.listings[unitId] || (S.listings[unitId] = {}); return L[pid] || (L[pid] = { status: "unknown", url: "", price: "" }); }

  // Начислено по договору за месяц (пропорционально дням)
  function accrual(l, ymStr) {
    var y = +ymStr.slice(0, 4), m = +ymStr.slice(5, 7) - 1, dim = daysInMonth(y, m);
    var first = ymStr + "-01", last = ymStr + "-" + pad(dim), endEx = l.end || "9999-12-31";
    var from = l.start > first ? l.start : first;
    var toEx = endEx <= last ? endEx : addDays(last, 1);
    var days = daysBetween(from, toEx);
    if (days <= 0) return 0;
    return (Number(l.rent) || 0) * Math.min(days, dim) / dim;
  }
  function sumBy(arr, f) { return arr.reduce(function (s, x) { return s + (Number(f(x)) || 0); }, 0); }
  function monthStats(ymStr) {
    var acc = sumBy(S.leases, function (l) { return accrual(l, ymStr); });
    var cash = sumBy(S.payments.filter(function (p) { return ym(p.date) === ymStr; }), function (p) { return p.amount; });
    var exp = sumBy(S.expenses.filter(function (e) { return ym(e.date) === ymStr; }), expAttr);
    return { acc: acc, cash: cash, exp: exp };
  }
  function currentMonthly(objectId) {
    var t = today();
    return sumBy(S.units.filter(function (u) { return !objectId || u.objectId === objectId; }), function (u) { var l = activeLease(u.id, t); return l ? l.rent : 0; });
  }
  // Доля объекта под аренду (у Ленинградки часть места занимает своя машина)
  function shareOf(o) { var s = Number(o && o.rentShare); return s > 0 && s <= 1 ? s : 1; }
  function expAttr(e) { return (Number(e.amount) || 0) * shareOf(objectOf(e.objectId)); }
  function costsSum(o, kind) { return sumBy((o.costs || []).filter(function (c) { return !kind || c.kind === kind; }), function (c) { return c.amount; }); }
  function investFull(o) { return (Number(o.purchasePrice) || 0) + costsSum(o); }
  function investAttr(o) { return investFull(o) * shareOf(o); }
  // Обслуживание в месяц: среднее по внесённым за 12 мес, иначе типовая сумма. Уже с учётом доли.
  function maintMonthly(o) {
    var t = today(), months = rangeYm(12), by = {};
    S.expenses.forEach(function (e) { if (e.objectId === o.id && e.category === CAT_MAINT && months.indexOf(ym(e.date)) >= 0 && e.date <= t) by[ym(e.date)] = (by[ym(e.date)] || 0) + Number(e.amount || 0); });
    var ks = Object.keys(by);
    var full = ks.length ? sumBy(ks, function (k) { return by[k]; }) / ks.length : (Number(o.typicalMaint) || 0);
    return { value: full * shareOf(o), actual: ks.length > 0 };
  }
  function potentialMonthly(o) {
    var t = today();
    return sumBy(S.units.filter(function (u) { return u.objectId === o.id && u.active !== false; }), function (u) { var l = activeLease(u.id, t); return l ? l.rent : u.askRent; });
  }
  function yieldFor(o, monthlyRent) {
    var inv = investAttr(o); if (!inv) return null;
    var tax = monthlyRent * (Number(S.settings.taxRate) || 0) / 100;
    var netYear = (monthlyRent - tax - maintMonthly(o).value) * 12;
    return { netYear: netYear, pct: netYear / inv * 100, invest: inv };
  }
  function objectYield(o) { return yieldFor(o, currentMonthly(o.id)); }

  // Ожидаемые оплаты: текущий и прошлый срок по каждому действующему договору
  function dueItems() {
    var t = today(), out = [];
    S.leases.forEach(function (l) {
      if (!activeOn(l, t) || !l.payDay) return;
      if (l.prepaidUntil && t < l.prepaidUntil) return;
      [0, -1].forEach(function (shift) {
        var mYm = addMonthsYm(ym(t), shift), y = +mYm.slice(0, 4), m = +mYm.slice(5, 7) - 1;
        var due = mYm + "-" + pad(Math.min(l.payDay, daysInMonth(y, m)));
        if (due < l.start || (l.prepaidUntil && due < l.prepaidUntil)) return;
        var lo = addDays(due, -12), hi = addDays(due, 20);
        var paid = S.payments.some(function (p) { return p.leaseId === l.id && p.date >= lo && p.date <= hi; });
        if (paid) return;
        var d = daysBetween(t, due);
        if (d < 0) out.push({ kind: "late", lease: l, due: due, days: -d });
        else if (d <= 5 && shift === 0) out.push({ kind: "soon", lease: l, due: due, days: d });
      });
    });
    return out;
  }

  function listingAlerts() {
    var t = today(), out = [];
    S.units.forEach(function (u) {
      if (u.active === false) return;
      var l = activeLease(u.id, t), nl = nextLease(u.id, t);
      var ending = l && l.end && daysBetween(t, l.end) <= 30 && !(nl && nl.start <= l.end);
      var busy = l && !ending;
      var needOff = [], needOn = [], unknown = [], priceDiff = [];
      PLATFORMS.forEach(function (p) {
        var st = listingOf(u.id, p.id);
        if (busy && st.status === "active") needOff.push(p.name);
        if (!busy && st.status !== "active") needOn.push(p.name);
        if (busy && st.status === "unknown") unknown.push(p.name);
        if (!busy && st.status === "active" && st.price && u.askRent && Number(st.price) !== Number(u.askRent)) priceDiff.push(p.name);
      });
      var name = unitName(u);
      if (needOff.length) out.push({ color: "red", unit: u, text: "<b>" + esc(name) + "</b>: сдано, а объявление висит на " + esc(needOff.join(", ")) + ". Сними." });
      if (needOn.length) {
        var why = ending ? "аренда кончается " + fmtDate(l.end) + ", пора выложить на " : "свободно, нет объявления на ";
        out.push({ color: ending ? "amber" : "red", unit: u, text: "<b>" + esc(name) + "</b>: " + why + esc(needOn.join(", ")) + "." });
      }
      if (priceDiff.length) out.push({ color: "amber", unit: u, text: "<b>" + esc(name) + "</b>: цена в объявлении на " + esc(priceDiff.join(", ")) + " отличается от " + money(u.askRent) + "." });
    });
    return out;
  }

  // ---------- Рендер ----------
  var view = { mode: isOwner ? "admin" : "public", tab: "home", month: ym(today()) };
  var app = $("#app");

  function render() {
    var h = "";
    if (view.mode === "public") h = renderPublic();
    else h = renderAdmin();
    app.innerHTML = h;
    window.scrollTo(0, view.scroll || 0); view.scroll = 0;
  }

  function modeSwitch() {
    if (!isOwner) return "";
    return '<div class="seg"><button data-act="mode" data-v="admin" class="' + (view.mode === "admin" ? "on" : "") + '">Админка</button>' +
      '<button data-act="mode" data-v="public" class="' + (view.mode === "public" ? "on" : "") + '">Витрина</button></div>';
  }

  // ----- Витрина -----
  var TYPES = [["all", "Все"], ["free", "Свободные"], ["moto", "Мотоместа"], ["storage", "Хранение"]];
  view.filter = "all"; view.detail = null;
  function catalog() { return (window.CATALOG || []).slice(); }
  function itemOf(id) { return catalog().filter(function (x) { return x.id === id; })[0]; }
  function statusBadge(it, cls) {
    cls = cls || "";
    if (it.status === "free") return '<span class="badge ok ' + cls + '">Свободно</span>';
    if (it.status === "soon") return '<span class="badge warn ' + cls + '">С ' + fmtShort(it.freeFrom) + "</span>";
    return '<span class="badge ' + cls + '">Занято</span>';
  }
  function ctaText(it) { return it.status === "busy" ? "Встать в очередь" : it.status === "soon" ? "Забронировать" : "Написать"; }
  function priceStr(n) { return money(n).replace(" ₽", "\u00a0₽"); }
  function renderPublic() {
    if (view.detail) return renderDetail(itemOf(view.detail));
    var C = window.CONFIG || {}, items = catalog();
    var order = { free: 0, soon: 1, busy: 2 };
    items.sort(function (a, b) { return order[a.status] - order[b.status] || a.price - b.price; });
    var sp = inTG && tg.initDataUnsafe ? tg.initDataUnsafe.start_param : params.get("startapp");
    var h = '<div class="wrap pub">';
    if (sp === "id") h += '<div class="banner">Твой Telegram ID: <b>' + esc(uid || "открой из Телеграма") + "</b>. Отправь эти цифры владельцу.</div>";
    // шапка
    h += '<div class="appbar"><img class="ava" src="avatar.png?v=3" alt=""><div class="grow"><div class="ttl">Аренда мест</div><div class="sub">Москва · от собственника</div></div>' +
      '<button class="icon-btn" data-act="c-share" aria-label="Поделиться">' + ICON.share + "</button>" +
      (isOwner ? '<button class="icon-btn" data-act="mode" data-v="admin" aria-label="Админка">' + ICON.gear + "</button>" : "") + "</div>";
    // сводка
    var free = items.filter(function (x) { return x.status === "free"; });
    var minP = free.length ? Math.min.apply(null, free.map(function (x) { return x.price; })) : 0;
    h += '<div class="summary">' + (free.length ? "<b>" + free.length + " " + plural(free.length, "место свободно", "места свободно", "мест свободно") + "</b> · от " + priceStr(minP) + "/мес" : "<b>Сейчас всё занято</b> · можно встать в очередь") + "</div>";
    // фильтры
    h += '<div class="chips">' + TYPES.map(function (t) {
      return '<button class="fchip' + (view.filter === t[0] ? " on" : "") + '" data-act="filter" data-v="' + t[0] + '">' + t[1] + "</button>";
    }).join("") + "</div>";
    var list = items.filter(function (it) {
      if (view.filter === "all") return true;
      if (view.filter === "free") return it.status === "free";
      return (it.types || []).indexOf(view.filter) >= 0;
    });
    if (!list.length) h += '<div class="empty">Ничего не нашлось. <button class="link" data-act="filter" data-v="all">Показать все</button></div>';
    h += '<div class="grid">' + list.map(function (it) {
      return '<button class="tile" data-act="open" data-id="' + esc(it.id) + '">' +
        '<div class="ph"><img loading="lazy" src="' + esc((it.photos || [])[0] || "") + '" alt="">' + statusBadge(it, "on-photo") +
        ((it.photos || []).length > 1 ? '<span class="cnt">' + ICON.cam + it.photos.length + "</span>" : "") + "</div>" +
        '<div class="tp">' + priceStr(it.price) + '<span>/мес</span></div>' +
        '<div class="tt">' + esc(it.short || it.title) + "</div>" +
        '<div class="tm">' + esc(it.place || it.object) + "</div></button>";
    }).join("") + "</div>";
    // промо-баннер
    h += '<div class="promo"><img src="hero.gif?v=4" alt=""></div>';
    // собственник
    h += ownerCard();
    h += '<div class="foot">Пишите в Telegram — отвечу и покажу место.</div>' + (MID ? '<div class="foot small muted">Для подсчёта посещений используется Яндекс Метрика.</div>' : '') + '</div>';
    return h;
  }
  function plural(n, a, b, c) { var m = n % 10, mm = n % 100; return m === 1 && mm !== 11 ? a : m >= 2 && m <= 4 && (mm < 10 || mm >= 20) ? b : c; }
  function renderDetail(it) {
    if (!it) { view.detail = null; return renderPublic(); }
    var C = window.CONFIG || {}, ph = digits(C.phone);
    var h = '<div class="detail">';
    h += '<div class="dgal-wrap"><div class="dgal" id="dgal">' + (it.photos || []).map(function (p, i) {
      return '<img src="' + esc(p) + '" data-act="photo" data-id="' + esc(it.id) + '" data-i="' + i + '" alt="">';
    }).join("") + '</div><span class="cnt big" id="dcnt">1 / ' + (it.photos || []).length + "</span>" +
      (!inTG ? '<button class="back-fab" data-act="close-detail" aria-label="Назад">' + ICON.back + "</button>" : "") + "</div>";
    h += '<div class="wrap dbody">';
    h += '<div class="row between"><div class="dprice">' + priceStr(it.price) + '<span> / месяц</span></div>' + statusBadge(it) + "</div>";
    h += '<h1 class="dtitle">' + esc(it.title) + "</h1>";
    h += '<div class="daddr">' + esc(it.object) + ", " + esc(it.address) + '<br><button class="link" data-act="ext" data-url="https://yandex.ru/maps/?text=' + encodeURIComponent("Москва, " + it.address.split(",").slice(0, 2).join(",")) + '">Показать на карте</button></div>';
    if (it.status === "soon") h += '<div class="note">Сейчас занято, освобождается ' + fmtDate(it.freeFrom) + ". Можно забронировать заранее.</div>";
    if (it.status === "busy") h += '<div class="note">Сейчас занято. Напишите — сообщу, когда освободится.</div>';
    var prm = it.params || [];
    if (prm.length) h += '<div class="dsec">Характеристики</div><div class="params">' + prm.map(function (r) { return '<div class="pr"><span>' + esc(r[0]) + "</span><b>" + esc(r[1]) + "</b></div>"; }).join("") + "</div>";
    h += '<div class="dsec">Описание</div><div class="dtext">' + esc(it.text) + "</div>";
    if ((it.tags || []).length) h += '<div class="dtags">' + it.tags.map(function (t) { return '<span class="chip">' + esc(t) + "</span>"; }).join("") + "</div>";
    var L = it.links || {}, xs = PLATFORMS.filter(function (p) { return L[p.id]; });
    if (xs.length) h += '<div class="dsec">Это объявление на площадках</div><div class="dtags">' + xs.map(function (p) {
      return '<button class="chip linkchip" data-act="ext" data-url="' + esc(L[p.id]) + '">' + esc(p.name) + " ↗</button>"; }).join("") + "</div>";
    h += '<div class="dsec">Собственник</div>' + ownerRow();
    h += "</div>";
    // липкая панель действий
    h += '<div class="actionbar">' + (ph ? '<a class="btn sec" href="tel:+' + ph + '">' + ICON.phone + "Позвонить</a>" : "") +
      '<button class="btn" data-act="contact" data-id="' + esc(it.id) + '">' + ICON.tg + esc(ctaText(it)) + "</button></div>";
    h += "</div>";
    return h;
  }
  function ownerRow() {
    var C = window.CONFIG || {}, user = (C.contactUsername || "").replace(/^@/, "");
    return '<div class="owner"><img class="ava sm" src="avatar.png?v=3" alt=""><div class="grow"><b>' + esc(C.ownerName || "Собственник") + '</b><div class="small muted">' + esc(C.ownerNote || "Сдаю сам") + (user ? " · @" + esc(user) : "") + "</div></div></div>";
  }
  function ownerCard() {
    var C = window.CONFIG || {}, user = (C.contactUsername || "").replace(/^@/, ""), ph = digits(C.phone);
    var b = [];
    if (user) b.push('<button class="qa" data-act="c-tg"><span class="qi">' + ICON.tg + "</span>Telegram</button>");
    if (ph && C.whatsapp) b.push('<button class="qa" data-act="c-wa"><span class="qi">' + ICON.wa + "</span>WhatsApp</button>");
    if (ph) b.push('<a class="qa" href="tel:+' + ph + '"><span class="qi">' + ICON.phone + "</span>Позвонить</a>");
    b.push('<button class="qa" data-act="c-vcf"><span class="qi">' + ICON.user + "</span>В контакты</button>");
    return '<div class="sec-title">Связаться</div><div class="card">' + ownerRow() + '<div class="qas">' + b.join("") + "</div></div>";
  }
  var ICON = {
    share: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M12 3v12"/><path d="M7 8l5-5 5 5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    cam: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/></svg>',
    back: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>',
    tg: '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M21.5 4.3 18.4 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.3.3-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.6 13 2 11.6c-1-.3-1-1 .2-1.5l18-6.9c.8-.3 1.6.2 1.3 1.1z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21l1.7-4.9A9 9 0 1 1 8 19.4L3 21z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-1.8-.9-.9.8a4 4 0 0 1-2.2-2.2l.8-.9-.9-1.8L9 9.5z"/></svg>',
    user: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>'
  };
  function openDetail(id) { view.listScroll = window.scrollY; view.detail = id; render(); window.scrollTo(0, 0); showBack(true); if (!inTG) try { history.pushState({ d: id }, ""); } catch (e) {}
    var g = $("#dgal"), c = $("#dcnt");
    if (g && c) g.addEventListener("scroll", function () { var i = Math.round(g.scrollLeft / g.clientWidth); c.textContent = (i + 1) + " / " + g.children.length; }, { passive: true });
  }
  function closeDetail() { view.detail = null; view.scroll = view.listScroll || 0; render(); showBack(backNeeded()); }
  window.addEventListener("popstate", function () { if (view.detail) closeDetail(); });
  function digits(p) { var d = String(p || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1); if (d.length === 10) d = "7" + d; return d; }
  function saveVcard() {
    var C = window.CONFIG || {}, user = (C.contactUsername || "").replace(/^@/, ""), ph = digits(C.phone);
    var v = ["BEGIN:VCARD", "VERSION:3.0", "FN:" + (C.ownerName || "Аренда") + " — аренда мест", "N:;" + (C.ownerName || "Аренда") + ";;;", "ORG:Аренда мест"];
    if (ph) v.push("TEL;TYPE=CELL:+" + ph);
    if (user) v.push("URL;TYPE=Telegram:https://t.me/" + user);
    if (C.appLink) v.push("URL:" + C.appLink);
    v.push("NOTE:Кладовки, мотоместа и места для хранения в Москве" + (C.appLink ? ". Свободные места: " + C.appLink : ""), "END:VCARD");
    var a = document.createElement("a");
    a.href = "data:text/vcard;charset=utf-8," + encodeURIComponent(v.join("\r\n")); a.download = "arenda.vcf";
    document.body.appendChild(a); a.click(); a.remove();
  }
  function shareApp() {
    var C = window.CONFIG || {}, url = C.appLink || location.href.split("?")[0];
    var t = "Кладовки, мотоместа и места для хранения в Москве от собственника";
    if (inTG) { openLink("https://t.me/share/url?url=" + encodeURIComponent(url) + "&text=" + encodeURIComponent(t)); return; }
    if (navigator.share) { navigator.share({ title: "Аренда мест", text: t, url: url }).catch(function () {}); return; }
    try { navigator.clipboard.writeText(url); toast("Ссылка скопирована"); } catch (e) { toast(url); }
  }
  function contact(id) {
    var it = (window.CATALOG || []).filter(function (x) { return x.id === id; })[0];
    var user = (window.CONFIG && CONFIG.contactUsername || "").replace(/^@/, "");
    if (!user) { var ph = digits(CONFIG.phone); if (ph) { location.href = "tel:+" + ph; return; } toast("Контакт пока не настроен"); return; }
    var text = "Здравствуйте! Интересует: " + (it ? it.title + " (" + it.object + ")" : "аренда места");
    openLink("https://t.me/" + user + "?text=" + encodeURIComponent(text));
  }
  function openViewer(id, i) {
    var it = (window.CATALOG || []).filter(function (x) { return x.id === id; })[0];
    if (!it) return;
    var v = $("#viewer");
    v.innerHTML = '<button class="close" data-act="close-viewer">✕</button>' + it.photos.map(function (p) { return '<img src="' + esc(p) + '" alt="">'; }).join("");
    v.classList.remove("hidden");
    setTimeout(function () { v.scrollLeft = v.clientWidth * i; }, 0);
    showBack(true);
  }

  // ----- Админка -----
  function renderAdmin() {
    if (!S) return '<div class="loading">Загружаю данные…</div>';
    var h = '<div class="wrap">' + modeSwitch();
    if (setupMode && inTG) {
      h += '<div class="banner"><b>Режим настройки.</b> ' +
        (uid ? "Твой Telegram ID: <b>" + esc(uid) + "</b>. Впиши его в config.js в ownerIds и залей на GitHub — после этого админку будешь видеть только ты."
          : "Открой приложение из Телеграма, здесь появится твой Telegram ID.") + "</div>";
    }
    if (!inTG) h += '<div class="banner small">Открыто в браузере: данные хранятся только в этом браузере. Основная админка — в Телеграме.</div>';
    if (!S.units.length) {
      h += '<div class="card"><h2>Пока пусто</h2><p class="muted">Загрузи стартовый файл из папки «3_Бэкапы» на вкладке «Ещё» → «Загрузить бэкап».</p>' +
        '<button class="btn" data-act="tab" data-v="more">Перейти</button></div>';
    }
    if (view.tab === "home") h += adminHome();
    else if (view.tab === "units") h += adminUnits();
    else if (view.tab === "money") h += adminMoney();
    else h += adminMore();
    h += "</div>";
    var tabs = [["home", "◉", "Сводка"], ["units", "▦", "Места"], ["money", "₽", "Деньги"], ["more", "⋯", "Ещё"]];
    h += '<div class="tabbar">' + tabs.map(function (t) {
      return '<button data-act="tab" data-v="' + t[0] + '" class="' + (view.tab === t[0] ? "on" : "") + '"><span class="ic">' + t[1] + "</span>" + t[2] + "</button>";
    }).join("") + "</div>";
    return h;
  }

  function adminHome() {
    var t = today(), cur = ym(t), ms = monthStats(cur);
    var active = S.units.filter(function (u) { return u.active !== false; });
    var busy = active.filter(function (u) { return activeLease(u.id, t); }).length;
    var monthly = currentMonthly();
    var potential = sumBy(active.filter(function (u) { return !activeLease(u.id, t); }), function (u) { return u.askRent; });
    var h = '<div class="kpis">' +
      kpi("Доход в месяц сейчас", money(monthly), "по действующим договорам") +
      kpi("Получено за " + ymLabel(cur, true), money(ms.cash), ms.exp ? "расходы " + money(ms.exp) : "") +
      kpi("Занято мест", busy + " из " + active.length, potential ? "свободные дали бы +" + money(potential) : "") +
      kpi("Доход за год", money(sumBy(rangeYm(12), function (m) { return monthStats(m).acc; })), "начислено за 12 мес") +
      "</div>";

    // Что сделать
    var G = { pay: [], deal: [], ads: [], misc: [] };
    dueItems().forEach(function (d) {
      var u = unitOf(d.lease.unitId);
      G.pay.push('<div class="todo"><span class="dot ' + (d.kind === "late" ? "red" : "amber") + '"></span><div class="grow"><b>' + esc(d.lease.tenant) + "</b> · " + esc(u ? unitName(u) : "") +
        '<div class="small muted">' + (d.kind === "late" ? "ждём оплату с " + fmtDate(d.due) + " (" + d.days + " дн.)" : "оплата " + fmtDate(d.due)) + ", " + money(d.lease.rent) + "</div></div>" +
        '<button class="btn sm" data-act="quickpay" data-id="' + d.lease.id + '" data-due="' + d.due + '">Получено</button></div>');
    });
    S.leases.forEach(function (l) {
      if (l.end && activeOn(l, t)) {
        var left = daysBetween(t, l.end);
        if (left <= 45) {
          var u = unitOf(l.unitId);
          G.deal.push('<button class="todo tbtn" data-act="unit" data-id="' + l.unitId + '"><span class="dot amber"></span><div class="grow"><b>' + esc(u ? unitName(u) : "") + "</b>: аренда " + esc(l.tenant) + " кончается " + fmtDate(l.end) +
            ' <span class="muted">(через ' + left + " дн.)</span>. Договорись о продлении или ищи нового.</div><span class=chev>›</span></button>");
        }
      }
    });
    listingAlerts().forEach(function (a) {
      G.ads.push('<button class="todo tbtn" data-act="unit" data-id="' + a.unit.id + '"><span class="dot ' + a.color + '"></span><div class="grow">' + a.text + '</div><span class="chev">›</span></button>');
    });
    var missing = S.objects.filter(function (o) { return (o.typicalMaint || hasMaint(o)) && !S.expenses.some(function (e) { return e.objectId === o.id && e.category === CAT_MAINT && ym(e.date) === ym(t); }); });
    if (missing.length) G.misc.push('<div class="todo"><span class="dot blue"></span><div class="grow">Внеси обслуживание за ' + ymLabel(ym(t), true) + ': ' + esc(missing.map(function (o) { return o.name; }).join(", ")) + '.</div><button class="btn sm" data-act="maint">Внести</button></div>');
    var le = S.meta.lastExport;
    if (!le || daysBetween(le, t) > 30) G.misc.push('<button class="todo tbtn" data-act="export"><span class="dot blue"></span><div class="grow">Сделай бэкап данных' + (le ? " (последний " + fmtDate(le) + ")" : "") + ".</div></button>");

    var groups = [["pay", "Оплаты"], ["deal", "Договоры"], ["ads", "Объявления"], ["misc", "Учёт"]].filter(function (g) { return G[g[0]].length; });
    var total = groups.reduce(function (n, g) { return n + G[g[0]].length; }, 0);
    h += '<div class="sec-title">Нужно сделать' + (total ? " · " + total : "") + "</div>";
    if (!total) h += '<div class="card"><div class="muted">Всё в порядке 👌</div></div>';
    groups.forEach(function (g) { h += '<div class="card"><div class="grp">' + g[1] + '</div>' + G[g[0]].join("") + "</div>"; });

    // График
    var months = rangeYm(12), stats = months.map(monthStats);
    var max = Math.max.apply(null, stats.map(function (s) { return Math.max(s.acc, s.cash); }).concat([1]));
    h += '<div class="sec-title">Доход по месяцам</div><div class="card"><div class="chart">' + months.map(function (m, i) {
      var s = stats[i];
      return '<div class="col" title="' + ymLabel(m, true) + ": начислено " + money(s.acc) + ", получено " + money(s.cash) + '"><div class="bars">' +
        '<div class="b acc" style="height:' + (s.acc / max * 100) + '%"></div><div class="b cash" style="height:' + (s.cash / max * 100) + '%"></div></div><div class="m">' + ymLabel(m) + "</div></div>";
    }).join("") + '</div><div class="legend"><span><i style="background:var(--sep)"></i>начислено (аренда за месяц)</span><span><i style="background:var(--btn)"></i>получено деньгами</span></div></div>';

    // Доходность по объектам
    h += '<div class="sec-title">Объекты</div><div class="card"><table class="t"><tr><th>Объект</th><th class="r">Вложено</th><th class="r">Сейчас</th><th class="r">Если всё сдать</th></tr>';
    var tInv = 0, tNow = 0, tFull = 0;
    S.objects.forEach(function (o) {
      var y = objectYield(o), yf = yieldFor(o, potentialMonthly(o));
      if (y) { tInv += y.invest; tNow += y.netYear; tFull += yf.netYear; }
      h += '<tr data-act="object" data-id="' + o.id + '"><td>' + esc(o.name) + '<div class="small muted">' + money(currentMonthly(o.id)) + "/мес" + (shareOf(o) < 1 ? " · доля " + Math.round(shareOf(o) * 100) + "%" : "") + '</div></td><td class="r">' + (y ? money(y.invest) : "—") + '</td><td class="r">' +
        (y ? pctCell(y.pct) : '<span class="muted small">нет цены</span>') + '</td><td class="r">' + (yf ? pctCell(yf.pct) : "") + "</td></tr>";
    });
    if (tInv) h += '<tr><td><b>Портфель</b></td><td class="r"><b>' + money(tInv) + '</b></td><td class="r"><b>' + pctCell(tNow / tInv * 100) + '</b></td><td class="r"><b>' + pctCell(tFull / tInv * 100) + "</b></td></tr>";
    h += '</table><div class="small muted" style="margin-top:6px">Годовых, чистыми: (аренда − налог − обслуживание) × 12 / (цена + оформление + оборудование). Для Ленинградки всё умножено на долю под аренду. Тапни объект — подробности.</div></div>';
    return h;
  }
  function pctCell(p) { return '<span style="color:' + (p < 0 ? "var(--red)" : "inherit") + '">' + p.toFixed(1) + "%</span>"; }
  function kpi(l, v, sub) { return '<div class="kpi"><div class="l">' + esc(l) + '</div><div class="v">' + v + "</div>" + (sub ? '<div class="small muted">' + esc(sub) + "</div>" : "") + "</div>"; }
  function rangeYm(n) { var cur = ym(today()), out = []; for (var i = n - 1; i >= 0; i--) out.push(addMonthsYm(cur, -i)); return out; }

  function platChips(u) {
    return '<div class="plats">' + PLATFORMS.map(function (p) { var st = listingOf(u.id, p.id).status; return '<span class="plat ' + st + '">' + esc(p.name) + "</span>"; }).join("") + "</div>";
  }
  function adminUnits() {
    var t = today(), h = "";
    S.objects.forEach(function (o) {
      var units = S.units.filter(function (u) { return u.objectId === o.id; });
      h += '<div class="sec-title">' + esc(o.name) + "</div><div class=\"card\">";
      units.forEach(function (u) {
        var l = activeLease(u.id, t);
        var st = u.active === false ? '<span class="chip">не сдаётся</span>' : l ? (l.end && daysBetween(t, l.end) <= 30 ? '<span class="chip warn">до ' + fmtShort(l.end) + "</span>" : '<span class="chip ok">сдано</span>') : '<span class="chip bad">свободно</span>';
        h += '<button class="list-item" data-act="unit" data-id="' + u.id + '"><div class="grow"><div class="row between"><b>' + esc(u.name) + "</b>" + st + "</div>" +
          '<div class="small muted">' + (l ? esc(l.tenant) + " · " + money(l.rent) + (l.end ? " · до " + fmtDate(l.end) : "") : "цена " + money(u.askRent)) + "</div>" +
          (u.active === false ? "" : platChips(u)) + "</div></button>";
      });
      h += '<div class="btns"><button class="btn sec sm" data-act="object" data-id="' + o.id + '">Объект: вложения, обслуживание</button><button class="btn sec sm" data-act="add-unit" data-id="' + o.id + '">+ место</button></div></div>';
    });
    h += '<div class="btns"><button class="btn sec" data-act="add-object">+ Новый объект</button></div>';
    return h;
  }

  function adminMoney() {
    var m = view.month, ms = monthStats(m);
    var h = '<div class="btns"><button class="btn" data-act="add-payment">+ Оплата</button><button class="btn sec" data-act="add-expense">+ Расход</button></div>';
    h += '<div class="card"><div class="row between"><button class="btn sec sm" data-act="month" data-v="-1">‹</button><b>' + ymLabel(m, true) + '</b><button class="btn sec sm" data-act="month" data-v="1">›</button></div>' +
      '<div class="kpis" style="margin-top:10px">' + kpi("Получено", money(ms.cash)) + kpi("Расходы", money(ms.exp)) + kpi("Начислено аренды", money(ms.acc)) + kpi("Чистыми (деньги)", money(ms.cash - ms.exp)) + "</div>";
    var ops = S.payments.filter(function (p) { return ym(p.date) === m; }).map(function (p) { return { t: "p", d: p.date, x: p }; })
      .concat(S.expenses.filter(function (e) { return ym(e.date) === m; }).map(function (e) { return { t: "e", d: e.date, x: e }; }))
      .sort(function (a, b) { return a.d < b.d ? 1 : -1; });
    if (!ops.length) h += '<div class="muted">Операций нет</div>';
    else {
      h += '<table class="t"><tr><th>Дата</th><th>Что</th><th class="r">Сумма</th></tr>';
      ops.forEach(function (o) {
        if (o.t === "p") {
          var l = leaseOf(o.x.leaseId), u = unitOf(o.x.unitId);
          h += '<tr data-act="edit-payment" data-id="' + o.x.id + '"><td class="nowrap">' + fmtShort(o.d) + "</td><td>" + esc(l ? l.tenant : "Оплата") + '<div class="small muted">' + esc(u ? unitName(u) : "") + (o.x.note ? " · " + esc(o.x.note) : "") + '</div></td><td class="r" style="color:var(--green)">+' + money(o.x.amount) + "</td></tr>";
        } else {
          var ob = objectOf(o.x.objectId);
          h += '<tr data-act="edit-expense" data-id="' + o.x.id + '"><td class="nowrap">' + fmtShort(o.d) + "</td><td>" + esc(o.x.category) + '<div class="small muted">' + esc(ob ? ob.name : "Общее") + (o.x.note ? " · " + esc(o.x.note) : "") + (shareOf(ob) < 1 ? " · в учёт " + money(expAttr(o.x)) : "") + '</div></td><td class="r" style="color:var(--red)">−' + money(o.x.amount) + "</td></tr>";
        }
      });
      h += "</table>";
    }
    h += "</div>";

    // Итоги за 12 месяцев по объектам
    var months = rangeYm(12);
    h += '<div class="sec-title">За 12 месяцев по объектам</div><div class="card"><table class="t"><tr><th>Объект</th><th class="r">Аренда</th><th class="r">Расходы</th><th class="r">Чистыми</th></tr>';
    var tA = 0, tE = 0;
    S.objects.forEach(function (o) {
      var units = S.units.filter(function (u) { return u.objectId === o.id; }).map(function (u) { return u.id; });
      var a = sumBy(S.leases.filter(function (l) { return units.indexOf(l.unitId) >= 0; }), function (l) { return sumBy(months, function (mm) { return accrual(l, mm); }); });
      var e = sumBy(S.expenses.filter(function (x) { return x.objectId === o.id && months.indexOf(ym(x.date)) >= 0; }), expAttr);
      tA += a; tE += e;
      h += "<tr><td>" + esc(o.name) + '</td><td class="r">' + money(a) + '</td><td class="r">' + money(e) + '</td><td class="r">' + money(a - e) + "</td></tr>";
    });
    h += '<tr><td><b>Итого</b></td><td class="r"><b>' + money(tA) + '</b></td><td class="r"><b>' + money(tE) + '</b></td><td class="r"><b>' + money(tA - tE) + "</b></td></tr></table>" +
      (S.settings.taxRate ? '<div class="small muted" style="margin-top:6px">Налог ' + S.settings.taxRate + "% ≈ " + money(tA * S.settings.taxRate / 100) + " за 12 мес. (если не вносишь его расходом)</div>" : "") + "</div>";
    return h;
  }

  function adminMore() {
    var h = '<div class="card"><h3>Бэкап</h3><p class="small muted">Все данные админки лежат в облаке Телеграма, привязанном к этому боту. Раз в месяц выгружай копию и клади в папку «3_Бэкапы».</p>' +
      '<div class="btns"><button class="btn" data-act="export">Выгрузить бэкап</button><button class="btn sec" data-act="import">Загрузить бэкап</button></div></div>';
    h += '<div class="card"><h3>Налог</h3><p class="small muted">Ставка для расчёта доходности: 4% для самозанятого, 13% НДФЛ, 0 — не учитывать.</p>' +
      '<div class="row"><input id="tax" type="number" inputmode="decimal" value="' + esc(S.settings.taxRate || 0) + '" style="max-width:120px"><span>%</span><button class="btn sm" data-act="save-tax">Сохранить</button></div></div>';
    h += '<div class="card small muted">Хранилище: ' + (Store.cloud ? "облако Телеграма" : "этот браузер") + (uid ? " · твой ID " + esc(uid) : "") + " · сегодня " + fmtDate(today()) + "</div>";
    return h;
  }

  // ---------- Шторка и формы ----------
  var sheet = $("#sheet"), sheetBody = $(".sheet-body", sheet), sheetHandlers = {};
  function showBack(on) { try { if (!tg || !tg.BackButton) return; on ? tg.BackButton.show() : tg.BackButton.hide(); } catch (e) {} }
  function openSheet(html, handlers) { sheetBody.innerHTML = html; sheetHandlers = handlers || {}; sheet.classList.remove("hidden"); sheetBody.scrollTop = 0; showBack(true); }
  function backNeeded() { return !$("#viewer").classList.contains("hidden") || !sheet.classList.contains("hidden") || !!(view.mode === "public" && view.detail); }
  function closeSheet() { sheet.classList.add("hidden"); sheetHandlers = {}; showBack(backNeeded()); }
  function closeAll() {
    if (!$("#viewer").classList.contains("hidden")) { $("#viewer").classList.add("hidden"); showBack(backNeeded()); return; }
    if (!sheet.classList.contains("hidden")) { closeSheet(); return; }
    if (view.detail) { if (!inTG) { try { history.back(); return; } catch (e) {} } closeDetail(); }
  }
  if (tg && tg.BackButton) tg.BackButton.onClick(closeAll);
  sheet.addEventListener("click", function (e) { if (e.target === sheet) closeSheet(); });

  // fields: [{k, label, type, options:[[v,label]], required}]
  function form(title, fields, init, onSave, extra) {
    init = init || {};
    var h = "<h2>" + esc(title) + "</h2>";
    fields.forEach(function (f) {
      var v = init[f.k] == null ? (f.def == null ? "" : f.def) : init[f.k];
      h += '<div class="field"><label>' + esc(f.label) + "</label>";
      if (f.type === "select") h += '<select name="' + f.k + '">' + f.options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select>";
      else if (f.type === "textarea") h += '<textarea name="' + f.k + '">' + esc(v) + "</textarea>";
      else h += '<input name="' + f.k + '" type="' + (f.type || "text") + '"' + (f.type === "number" ? ' inputmode="decimal"' : "") + ' value="' + esc(v) + '"' + (f.ph ? ' placeholder="' + esc(f.ph) + '"' : "") + ">";
      if (f.hint) h += '<div class="small muted" style="margin-top:3px">' + esc(f.hint) + "</div>";
      h += "</div>";
    });
    h += '<div class="btns"><button class="btn" data-sh="save">Сохранить</button><button class="btn sec" data-sh="cancel">Отмена</button></div>';
    if (extra) h += '<div class="btns">' + extra.map(function (x, i) { return '<button class="btn ' + (x.cls || "sec") + '" data-sh="x' + i + '">' + esc(x.label) + "</button>"; }).join("") + "</div>";
    var hs = {
      save: function () {
        var out = {};
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i], el = sheetBody.querySelector('[name="' + f.k + '"]'), val = el.value.trim();
          if (f.type === "number") val = val === "" ? null : Number(val.replace(",", "."));
          if (f.required && (val === "" || val == null)) { toast("Заполни: " + f.label); el.focus(); return; }
          out[f.k] = val;
        }
        if (onSave(out) !== false) { closeSheet(); persist(); render(); haptic(); }
      },
      cancel: closeSheet
    };
    (extra || []).forEach(function (x, i) { hs["x" + i] = x.fn; });
    openSheet(h, hs);
  }
  function confirmBox(text, fn) {
    var go = function (ok) { if (ok) fn(); };
    if (inTG && tg.showConfirm) tg.showConfirm(text, go); else go(window.confirm(text));
  }

  function unitOptions() { return S.units.map(function (u) { return [u.id, unitName(u)]; }); }
  function objectOptions(withNone) { var o = S.objects.map(function (x) { return [x.id, x.name]; }); return withNone ? [["", "Общее"]].concat(o) : o; }

  function openUnit(id) {
    var u = unitOf(id); if (!u) return;
    var t = today(), l = activeLease(u.id, t), nl = nextLease(u.id, t);
    var h = "<h2>" + esc(unitName(u)) + "</h2>";
    h += '<div class="small muted">' + (u.area ? u.area + " м² · " : "") + "цена в объявлениях " + money(u.askRent) + (u.note ? " · " + esc(u.note) : "") + "</div>";
    h += '<div class="btns"><button class="btn sec sm" data-sh="editunit">Изменить место</button></div>';
    h += '<div class="sec-title">Аренда</div>';
    if (l) {
      h += '<div class="card" style="background:var(--bg2)"><b>' + esc(l.tenant) + "</b> · " + money(l.rent) + "/мес" +
        '<div class="small">' + (l.phone ? phoneLinks(l.phone) + " · " : "") + esc(l.messenger || "") + "</div>" +
        '<div class="small muted">с ' + fmtDate(l.start) + (l.end ? " до " + fmtDate(l.end) : ", бессрочно") + (l.payDay ? " · платит " + l.payDay + " числа" : "") + (l.prepaidUntil ? " · оплачено до " + fmtDate(l.prepaidUntil) : "") + "</div>" +
        (l.note ? '<div class="small" style="margin-top:4px">' + esc(l.note) + "</div>" : "") +
        '<div class="btns"><button class="btn sm" data-sh="pay">+ Оплата</button><button class="btn sec sm" style="background:var(--bg)" data-sh="editlease">Изменить</button><button class="btn danger sm" data-sh="endlease">Съезжает</button></div></div>';
    } else h += '<div class="muted">Сейчас свободно.</div>';
    if (nl) h += '<div class="small" style="margin-top:6px">Следующий: <b>' + esc(nl.tenant) + "</b> с " + fmtDate(nl.start) + ' <button class="btn sec sm" data-sh="editnext">Изменить</button></div>';
    h += '<div class="btns"><button class="btn sec" data-sh="newlease">+ Новый арендатор</button></div>';

    h += '<div class="sec-title">Объявления</div>';
    PLATFORMS.forEach(function (p) {
      var L = listingOf(u.id, p.id);
      h += '<div class="plat-edit"><div class="row between"><b>' + esc(p.name) + "</b>" + (L.url ? '<a href="#" data-sh="open-' + p.id + '" class="small">открыть ↗</a>' : "") + "</div>" +
        '<div class="status-seg" style="margin:6px 0">' + [["active", "Висит"], ["off", "Снято"], ["unknown", "?"]].map(function (s) {
          return '<button data-sh="st-' + p.id + "-" + s[0] + '" class="' + s[0] + (L.status === s[0] ? " on" : "") + '">' + s[1] + "</button>";
        }).join("") + "</div>" +
        '<div class="row"><input data-url="' + p.id + '" placeholder="ссылка на объявление" value="' + esc(L.url) + '"><input data-price="' + p.id + '" type="number" inputmode="numeric" placeholder="цена" value="' + esc(L.price) + '" style="max-width:110px"></div>' +
        (L.updated ? '<div class="small muted" style="margin-top:3px">обновлено ' + fmtDate(L.updated) + "</div>" : "") + "</div>";
    });
    h += '<div class="btns"><button class="btn" data-sh="savelinks">Сохранить ссылки и цены</button></div>';

    var pays = S.payments.filter(function (p) { return p.unitId === u.id; }).sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 12);
    if (pays.length) {
      h += '<div class="sec-title">Последние оплаты</div><table class="t">' + pays.map(function (p) {
        var pl = leaseOf(p.leaseId);
        return "<tr><td>" + fmtDate(p.date) + "</td><td>" + esc(pl ? pl.tenant : "") + '</td><td class="r">' + money(p.amount) + "</td></tr>";
      }).join("") + "</table>";
    }
    h += '<div class="btns" style="margin-top:16px"><button class="btn sec" data-sh="close">Закрыть</button></div>';

    var hs = {
      close: closeSheet,
      editunit: function () { editUnit(u); },
      pay: function () { addPayment({ leaseId: l.id }); },
      editlease: function () { editLease(l); },
      editnext: function () { editLease(nl); },
      newlease: function () { editLease(null, u.id); },
      endlease: function () {
        form("Арендатор съезжает", [{ k: "end", label: "Последний день аренды (освобождает место)", type: "date", required: true, def: t }], {}, function (o) {
          l.end = addDays(o.end, 1);
        });
      },
      savelinks: function () {
        PLATFORMS.forEach(function (p) {
          var L = listingOf(u.id, p.id);
          var url = sheetBody.querySelector('[data-url="' + p.id + '"]').value.trim();
          var price = sheetBody.querySelector('[data-price="' + p.id + '"]').value.trim();
          if (url !== L.url || String(price) !== String(L.price)) { L.url = url; L.price = price; L.updated = t; }
        });
        persist(); toast("Сохранено"); haptic(); render(); openUnit(u.id);
      }
    };
    PLATFORMS.forEach(function (p) {
      ["active", "off", "unknown"].forEach(function (s) {
        hs["st-" + p.id + "-" + s] = function () { var L = listingOf(u.id, p.id); L.status = s; L.updated = t; persist(); render(); var sc = sheetBody.scrollTop; openUnit(u.id); sheetBody.scrollTop = sc; };
      });
      hs["open-" + p.id] = function () { openLink(listingOf(u.id, p.id).url); };
    });
    openSheet(h, hs);
  }

  function phoneLinks(txt) {
    return esc(txt).replace(/\+?[78][\d\s\-()]{9,16}\d/g, function (m) { return '<a href="tel:+7' + m.replace(/\D/g, "").slice(-10) + '">' + m + "</a>"; });
  }
  function editUnit(u) {
    var isNew = !u.id;
    form(isNew ? "Новое место" : "Место", [
      { k: "name", label: "Название", required: true, ph: "Мотоместо 1" },
      { k: "objectId", label: "Объект", type: "select", options: objectOptions() },
      { k: "area", label: "Площадь, м²", type: "number" },
      { k: "askRent", label: "Цена аренды для объявлений, ₽/мес", type: "number" },
      { k: "active", label: "Сдаётся?", type: "select", options: [["1", "Да"], ["0", "Нет, пока не сдаю"]] },
      { k: "note", label: "Заметка", type: "textarea" }
    ], Object.assign({}, u, { active: u.active === false ? "0" : "1" }), function (o) {
      o.active = o.active !== "0";
      if (isNew) { o.id = uidGen("u"); S.units.push(o); } else Object.assign(u, o);
    }, isNew ? null : [{ label: "Удалить место", cls: "danger", fn: function () {
      confirmBox("Удалить место вместе с его договорами и оплатами?", function () {
        var lids = S.leases.filter(function (l) { return l.unitId === u.id; }).map(function (l) { return l.id; });
        S.units = S.units.filter(function (x) { return x !== u; });
        S.leases = S.leases.filter(function (l) { return l.unitId !== u.id; });
        S.payments = S.payments.filter(function (p) { return lids.indexOf(p.leaseId) < 0; });
        delete S.listings[u.id]; closeSheet(); persist(); render();
      });
    } }]);
  }
  function hasMaint(o) { return S.expenses.some(function (e) { return e.objectId === o.id && e.category === CAT_MAINT; }); }
  var COST_KINDS = [["acq", "Оформление (пошлина, проверка)"], ["equip", "Оборудование"], ["other", "Прочее вложение"]];
  function kindName(k) { var f = COST_KINDS.filter(function (x) { return x[0] === k; })[0]; return f ? f[1] : k; }
  function openObject(o) {
    if (!o) return;
    var y = objectYield(o), yf = yieldFor(o, potentialMonthly(o)), m = maintMonthly(o), sh = shareOf(o);
    var h = "<h2>" + esc(o.name) + "</h2><div class=\"small muted\">" + esc(o.address || "") + (o.area ? " · " + o.area + " м²" : "") + "</div>";
    if (o.note) h += '<div class="small" style="margin-top:6px">' + esc(o.note) + "</div>";
    var ounits = S.units.filter(function (u) { return u.objectId === o.id; });
    h += '<div class="sec-title">Места и аренда</div>';
    ounits.forEach(function (u) {
      var l = activeLease(u.id);
      h += '<div class="urow"><button class="grow ulink" data-sh="u_' + u.id + '"><b>' + esc(u.name) + '</b><div class="small muted">' + (l ? esc(l.tenant) + " · " + money(l.rent) + "/мес" + (l.end ? " · до " + fmtDate(l.end) : "") : (u.active === false ? "не сдаётся" : "свободно · цена " + money(u.askRent))) + '</div></button>' +
        '<button class="btn sec sm" data-sh="l_' + u.id + '">' + (l ? "Изменить" : "+ Арендатор") + "</button></div>";
    });
    h += '<div class="sec-title">Вложения</div><table class="t"><tr><td>Цена покупки' + (o.purchaseDate ? '<div class="small muted">' + fmtDate(o.purchaseDate) + "</div>" : "") + '</td><td class="r">' + (o.purchasePrice ? money(o.purchasePrice) : "—") + "</td><td></td></tr>";
    (o.costs || []).forEach(function (c, i) {
      h += "<tr><td>" + esc(c.name) + '<div class="small muted">' + esc(kindName(c.kind)) + (c.date ? " · " + fmtDate(c.date) : "") + '</div></td><td class="r">' + money(c.amount) + '</td><td class="r"><button class="btn sec sm" data-sh="cost' + i + '">✎</button></td></tr>';
    });
    h += '<tr><td><b>Всего вложено</b></td><td class="r"><b>' + money(investFull(o)) + "</b></td><td></td></tr>";
    if (sh < 1) h += '<tr><td>Под аренду (доля ' + Math.round(sh * 100) + '%)</td><td class="r"><b>' + money(investAttr(o)) + "</b></td><td></td></tr>";
    h += '</table><div class="btns"><button class="btn sec sm" data-sh="addcost">+ Оборудование / расход на покупку</button></div>';
    h += '<div class="sec-title">Обслуживание</div><div class="small">' + (m.actual ? "В среднем по внесённым: " : "Типовая сумма (пока нет внесённых): ") + "<b>" + money(m.value / sh) + "</b>/мес" + (sh < 1 ? ", в учёт аренды " + money(m.value) : "") + "</div>";
    h += '<div class="sec-title">Доходность</div><div class="small">Аренда сейчас ' + money(currentMonthly(o.id)) + "/мес → <b>" + (y ? y.pct.toFixed(1) + "%" : "—") + "</b> годовых.<br>Если сдать всё по ценам из объявлений: " + money(potentialMonthly(o)) + "/мес → <b>" + (yf ? yf.pct.toFixed(1) + "%" : "—") + "</b>." +
      (y && y.netYear > 0 ? "<br>Окупится примерно за " + (y.invest / y.netYear).toFixed(1) + " г." : "") + "</div>";
    h += '<div class="btns"><button class="btn" data-sh="edit">Изменить объект</button><button class="btn sec" data-sh="close">Закрыть</button></div>';
    var hs = { close: closeSheet, edit: function () { editObject(o); }, addcost: function () { editCost(o, null); } };
    (o.costs || []).forEach(function (c, i) { hs["cost" + i] = function () { editCost(o, c); }; });
    ounits.forEach(function (u) {
      hs["u_" + u.id] = function () { openUnit(u.id); };
      hs["l_" + u.id] = function () { var l = activeLease(u.id); l ? editLease(l) : editLease(null, u.id); };
    });
    openSheet(h, hs);
  }
  function editCost(o, c) {
    form(c ? "Вложение" : "Новое вложение", [
      { k: "name", label: "Что", required: true, ph: "Рольставня" },
      { k: "kind", label: "Тип", type: "select", options: COST_KINDS },
      { k: "amount", label: "Сумма, ₽", type: "number", required: true },
      { k: "date", label: "Дата", type: "date" }
    ], c || { kind: "equip" }, function (v) {
      o.costs = o.costs || [];
      if (c) Object.assign(c, v); else o.costs.push(v);
      setTimeout(function () { openObject(o); }, 0);
    }, c ? [{ label: "Удалить", cls: "danger", fn: function () { o.costs = o.costs.filter(function (x) { return x !== c; }); persist(); render(); openObject(o); } }] : null);
  }
  function editObject(o) {
    var isNew = !o.id;
    var init = Object.assign({}, o, { rentSharePct: o.rentShare ? Math.round(o.rentShare * 1000) / 10 : 100 });
    form(isNew ? "Новый объект" : "Объект", [
      { k: "name", label: "Название", required: true },
      { k: "address", label: "Адрес" },
      { k: "area", label: "Площадь по выписке, м²", type: "number" },
      { k: "purchasePrice", label: "Цена покупки (только само место), ₽", type: "number", hint: "Пошлины, проверку и оборудование добавляй отдельными строками в карточке объекта" },
      { k: "purchaseDate", label: "Дата покупки", type: "date" },
      { k: "rentSharePct", label: "Доля под аренду, %", type: "number", hint: "100, если сдаётся целиком. Если часть занимаешь сам — какая часть сдаётся" },
      { k: "typicalMaint", label: "Обслуживание обычно в месяц, ₽", type: "number", hint: "Подставляется в напоминание, считается в доходности, пока нет внесённых сумм" },
      { k: "note", label: "Заметка", type: "textarea" }
    ], init, function (v) {
      v.rentShare = v.rentSharePct ? Math.max(1, Math.min(100, v.rentSharePct)) / 100 : 1; delete v.rentSharePct;
      if (isNew) { v.id = uidGen("o"); v.costs = []; S.objects.push(v); } else Object.assign(o, v);
      if (!isNew) setTimeout(function () { openObject(o); }, 0);
    });
  }
  function maintForm() {
    var t = today(), cur = ym(t);
    var objs = S.objects.filter(function (o) { return o.typicalMaint || hasMaint(o); });
    var h = "<h2>Обслуживание за " + ymLabel(cur, true) + '</h2><p class="small muted">Подставлены обычные суммы, поправь на фактические. Пустое поле — пропустить.</p>';
    objs.forEach(function (o) {
      var done = S.expenses.some(function (e) { return e.objectId === o.id && e.category === CAT_MAINT && ym(e.date) === cur; });
      h += '<div class="field"><label>' + esc(o.name) + (done ? " (уже внесено)" : "") + '</label><input type="number" inputmode="numeric" data-m="' + o.id + '" value="' + (done ? "" : esc(o.typicalMaint || "")) + '"></div>';
    });
    h += '<div class="field"><label>Дата</label><input type="date" id="mdate" value="' + t + '"></div>';
    h += '<div class="btns"><button class="btn" data-sh="save">Сохранить</button><button class="btn sec" data-sh="close">Отмена</button></div>';
    openSheet(h, {
      close: closeSheet,
      save: function () {
        var d = $("#mdate").value || t, n = 0;
        sheetBody.querySelectorAll("[data-m]").forEach(function (el) {
          var v = Number(el.value.replace(",", "."));
          if (v > 0) { S.expenses.push({ id: uidGen("e"), objectId: el.getAttribute("data-m"), category: CAT_MAINT, amount: v, date: d, note: "" }); n++; }
        });
        closeSheet(); persist(); render(); toast("Внесено: " + n); haptic();
      }
    });
  }
  function editLease(l, unitId) {
    var isNew = !l;
    l = l || { unitId: unitId, start: today(), payDay: +today().slice(8, 10) };
    var u = unitOf(l.unitId);
    form(isNew ? "Новый арендатор" : "Договор", [
      { k: "tenant", label: "Арендатор", required: true },
      { k: "phone", label: "Телефон" },
      { k: "messenger", label: "Где переписка", type: "select", options: [["Telegram", "Telegram"], ["WhatsApp", "WhatsApp"], ["Звонки/СМС", "Звонки/СМС"], ["Другое", "Другое"]] },
      { k: "rent", label: "Аренда в месяц, ₽", type: "number", required: true, def: u && u.askRent },
      { k: "payDay", label: "Число месяца, когда платит", type: "number" },
      { k: "start", label: "Начало аренды", type: "date", required: true },
      { k: "end", label: "Освобождает место (пусто = бессрочно)", type: "date" },
      { k: "prepaidUntil", label: "Оплачено вперёд до (если платил сразу за период)", type: "date" },
      { k: "note", label: "Заметка", type: "textarea" }
    ], l, function (o) {
      if (o.payDay) o.payDay = Math.max(1, Math.min(31, Math.round(o.payDay)));
      if (o.end && o.end <= o.start) { toast("Конец раньше начала"); return false; }
      if (isNew) { o.id = uidGen("l"); o.unitId = l.unitId; S.leases.push(o); } else Object.assign(l, o);
    }, isNew ? null : [{ label: "Удалить договор", cls: "danger", fn: function () {
      confirmBox("Удалить договор и все его оплаты? Если человек просто съехал — лучше нажми «Съезжает».", function () {
        S.leases = S.leases.filter(function (x) { return x !== l; });
        S.payments = S.payments.filter(function (p) { return p.leaseId !== l.id; });
        closeSheet(); persist(); render();
      });
    } }]);
  }
  function leaseOptions() {
    var t = today();
    return S.leases.slice().sort(function (a, b) { return (activeOn(b, t) ? 1 : 0) - (activeOn(a, t) ? 1 : 0); }).map(function (l) {
      var u = unitOf(l.unitId); return [l.id, l.tenant + " — " + (u ? unitName(u) : "") + (activeOn(l, t) ? "" : " (архив)")];
    });
  }
  function addPayment(init, existing) {
    init = init || {};
    var l0 = leaseOf(init.leaseId);
    form(existing ? "Оплата" : "Получена оплата", [
      { k: "leaseId", label: "От кого", type: "select", options: leaseOptions() },
      { k: "amount", label: "Сумма, ₽", type: "number", required: true, def: l0 ? l0.rent : "" },
      { k: "date", label: "Дата", type: "date", required: true, def: today() },
      { k: "note", label: "Комментарий" }
    ], existing || init, function (o) {
      var l = leaseOf(o.leaseId); o.unitId = l ? l.unitId : null;
      if (existing) Object.assign(existing, o); else { o.id = uidGen("p"); S.payments.push(o); }
    }, existing ? [{ label: "Удалить оплату", cls: "danger", fn: function () { S.payments = S.payments.filter(function (p) { return p !== existing; }); closeSheet(); persist(); render(); } }] : null);
  }
  function addExpense(existing) {
    form(existing ? "Расход" : "Новый расход", [
      { k: "objectId", label: "Объект", type: "select", options: objectOptions(true) },
      { k: "category", label: "Категория", type: "select", options: EXPENSE_CATS.map(function (c) { return [c, c]; }) },
      { k: "amount", label: "Сумма, ₽", type: "number", required: true },
      { k: "date", label: "Дата", type: "date", required: true, def: today() },
      { k: "note", label: "Комментарий" }
    ], existing, function (o) {
      if (existing) Object.assign(existing, o); else { o.id = uidGen("e"); S.expenses.push(o); }
    }, existing ? [{ label: "Удалить расход", cls: "danger", fn: function () { S.expenses = S.expenses.filter(function (e) { return e !== existing; }); closeSheet(); persist(); render(); } }] : null);
  }

  function exportData() {
    var json = JSON.stringify(S, null, 1), name = "arenda_backup_" + today() + ".json";
    var h = "<h2>Бэкап</h2><p class=\"small muted\">Скопируй текст и сохрани в файл " + esc(name) + " в папку «3_Бэкапы» (или просто перешли себе в «Избранное»).</p>" +
      '<textarea id="exp" readonly style="min-height:200px;font-family:monospace;font-size:11px">' + esc(json) + "</textarea>" +
      '<div class="btns"><button class="btn" data-sh="copy">Скопировать</button><button class="btn sec" data-sh="file">Скачать файл</button></div>' +
      '<div class="btns"><button class="btn sec" data-sh="close">Закрыть</button></div>';
    var mark = function () { S.meta.lastExport = today(); persist(); };
    openSheet(h, {
      close: function () { closeSheet(); render(); },
      copy: function () {
        var ta = $("#exp"); ta.select();
        var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
        if (navigator.clipboard) navigator.clipboard.writeText(json).then(function () { toast("Скопировано"); }, function () { if (!ok) toast("Выдели текст и скопируй вручную"); });
        else toast(ok ? "Скопировано" : "Выдели текст и скопируй вручную");
        mark();
      },
      file: function () {
        try {
          var a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([json], { type: "application/json" })); a.download = name;
          document.body.appendChild(a); a.click(); a.remove(); mark();
        } catch (e) { toast("Скачивание не поддерживается, скопируй текст"); }
      }
    });
  }
  function importData() {
    var h = "<h2>Загрузить бэкап</h2><p class=\"small muted\">Выбери файл .json или вставь его текст. Текущие данные в админке заменятся.</p>" +
      '<input type="file" id="impf" accept=".json,.txt,application/json,text/plain" style="margin-bottom:10px">' +
      '<textarea id="impt" placeholder="или вставь текст бэкапа сюда"></textarea>' +
      '<div class="btns"><button class="btn" data-sh="go">Загрузить</button><button class="btn sec" data-sh="close">Отмена</button></div>';
    openSheet(h, {
      close: closeSheet,
      go: function () {
        var f = $("#impf").files[0], txt = $("#impt").value.trim();
        var apply = function (text) {
          var d; try { d = JSON.parse(text); } catch (e) { toast("Это не похоже на бэкап"); return; }
          if (!d || !Array.isArray(d.units) || !Array.isArray(d.leases)) { toast("В файле нет мест и договоров"); return; }
          confirmBox("Заменить данные админки данными из бэкапа?", function () {
            S = Object.assign(emptyState(), d); closeSheet(); persist(); render(); toast("Загружено"); haptic();
          });
        };
        if (f) { var r = new FileReader(); r.onload = function () { apply(String(r.result)); }; r.readAsText(f); }
        else if (txt) apply(txt);
        else toast("Выбери файл или вставь текст");
      }
    });
  }

  // ---------- События ----------
  document.addEventListener("click", function (e) {
    var sh = e.target.closest("[data-sh]");
    if (sh && sheetBody.contains(sh)) { e.preventDefault(); var fn = sheetHandlers[sh.getAttribute("data-sh")]; if (fn) fn(); return; }
    var el = e.target.closest("[data-act]");
    if (!el) return;
    var act = el.getAttribute("data-act"), id = el.getAttribute("data-id"), v = el.getAttribute("data-v");
    switch (act) {
      case "mode": view.mode = v; view.detail = null; render(); showBack(backNeeded()); break;
      case "tab": view.tab = v; render(); break;
      case "photo": openViewer(id, +el.getAttribute("data-i")); break;
      case "close-viewer": closeAll(); break;
      case "contact": goal("napisat", { place: id }); contact(id); break;
      case "open": goal("otkryl_mesto", { place: id }); openDetail(id); break;
      case "close-detail": closeAll(); break;
      case "filter": view.filter = v; render(); break;
      case "ext": goal("ploshchadka", { url: el.getAttribute("data-url") }); openLink(el.getAttribute("data-url")); break;
      case "c-tg": goal("napisat", { place: "obshchee" }); openLink("https://t.me/" + (CONFIG.contactUsername || "").replace(/^@/, "")); break;
      case "c-wa": openLink("https://wa.me/" + digits(CONFIG.phone)); break;
      case "c-vcf": goal("v_kontakty"); saveVcard(); break;
      case "c-share": goal("podelilsya"); shareApp(); break;
      case "unit": openUnit(id); break;
      case "quickpay": addPayment({ leaseId: id, date: today() }); break;
      case "add-payment": addPayment({}); break;
      case "add-expense": addExpense(null); break;
      case "edit-payment": addPayment(null, S.payments.filter(function (p) { return p.id === id; })[0]); break;
      case "edit-expense": addExpense(S.expenses.filter(function (x) { return x.id === id; })[0]); break;
      case "object": openObject(objectOf(id)); break;
      case "maint": maintForm(); break;
      case "add-object": editObject({}); break;
      case "add-unit": editUnit({ objectId: id, active: true }); break;
      case "month": view.month = addMonthsYm(view.month, +v); render(); break;
      case "export": exportData(); break;
      case "import": importData(); break;
      case "save-tax": S.settings.taxRate = Number(($("#tax").value || "0").replace(",", ".")) || 0; persist(); toast("Сохранено"); render(); break;
    }
  });

  // ---------- Старт ----------
  render();
  if (isOwner) {
    Store.load().then(function (d) { S = d ? Object.assign(emptyState(), d) : emptyState(); render(); })
      .catch(function (e) { console.error(e); S = emptyState(); toast("Не удалось загрузить данные"); render(); });
  }
  window.__arenda = { get state() { return S; }, set state(v) { S = v; render(); }, dueItems: function () { return dueItems(); }, alerts: function () { return listingAlerts(); }, monthStats: function (m) { return monthStats(m); } };
})();
