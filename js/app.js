/* Alibi menu app: static, no backend. See ../README.md (hub/README.md).
   Storage: Telegram CloudStorage (Bot API 6.9+), mirrored in localStorage, then memory.
   Keys: lang, c01_started, c01_finished, c01_ending, c01_endings (comma list of labels).
   "Play again" (c01): a sheet that explains how to clear the chats; then Anna's link with
   ?start=R_<code> (R = replay; L_<code> is a first start). Nothing deletes messages.
   Tips in Telegram Stars: tips.json (made by hub_bot.py --make-tip-links) holds one invoice link per
   language and amount. No file, a bad file, tips off, or no WebApp.openInvoice: no tip button anywhere. */
(function () {
  "use strict";

  var ANNA = "alibi_lowtide_anna_bot";
  // the people of Low Tide, in the order the player meets them (named only once the case is finished)
  var CAST = ["alibi_lowtide_anna_bot", "alibi_lowtide_max_bot", "alibi_lowtide_greg_bot"];
  // ending ids that may arrive as start_param, and the neutral label the player sees
  var ENDINGS = { full: "A", half: "B", lost: "C" };
  var ENDING_TOTAL = 3;
  var KEYS = ["lang", "c01_started", "c01_finished", "c01_ending", "c01_endings"];

  var wa = (window.Telegram && window.Telegram.WebApp) || null;
  function ver(v) {
    try { return !!(wa && wa.isVersionAtLeast && wa.isVersionAtLeast(v)); } catch (e) { return false; }
  }

  // ---------------- storage ----------------
  var Store = (function () {
    var cloud = !!(wa && wa.CloudStorage && ver("6.9"));
    var ls = null, mem = {};
    try { localStorage.setItem("alibi__t", "1"); localStorage.removeItem("alibi__t"); ls = localStorage; } catch (e) { ls = null; }
    function localGet(k) {
      if (ls) { try { var v = ls.getItem("alibi_" + k); if (v !== null) return v; } catch (e) {} }
      return mem[k] || "";
    }
    function cloudGetAll(keys) {
      return new Promise(function (resolve) {
        if (!cloud) return resolve(null);
        var done = false;
        var t = setTimeout(function () { if (!done) { done = true; cloud = false; resolve(null); } }, 2500);
        try {
          wa.CloudStorage.getItems(keys, function (err, values) {
            if (done) return;
            done = true; clearTimeout(t);
            if (err) { cloud = false; return resolve(null); }
            resolve(values || {});
          });
        } catch (e) { done = true; clearTimeout(t); cloud = false; resolve(null); }
      });
    }
    var api = {
      backend: function () { return cloud ? "cloud" : (ls ? "local" : "memory"); },
      load: function (keys) {
        return cloudGetAll(keys).then(function (c) {
          var out = {};
          keys.forEach(function (k) {
            var v = c && typeof c[k] === "string" ? c[k] : "";
            out[k] = v || localGet(k);
          });
          return out;
        });
      },
      del: function (k) {
        delete mem[k];
        if (ls) { try { ls.removeItem("alibi_" + k); } catch (e) {} }
        if (cloud) {
          try { wa.CloudStorage.removeItem(k, function () {}); } catch (e) { cloud = false; }
        }
      },
      set: function (k, v) {
        v = String(v);
        mem[k] = v;
        if (ls) { try { ls.setItem("alibi_" + k, v); } catch (e) {} }
        if (cloud) {
          try { wa.CloudStorage.setItem(k, v, function () {}); } catch (e) { cloud = false; }
        }
      }
    };
    return api;
  })();
  window.__alibi = { store: Store };

  // ---------------- language ----------------
  var STR = null, ORDER = [];
  // Telegram gives an IETF-like tag ("it", "pt-br", "zh-hans"). Keep it whole for the story.
  function normCode(c) {
    if (typeof c !== "string") return "";
    c = c.trim().toLowerCase().replace(/_/g, "-");
    return /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/.test(c) ? c : "";
  }
  function uiLang(code) {
    var base = (code || "").split("-")[0];
    return STR[base] ? base : "en";
  }
  function startLink(code, replay) {
    // ?start= allows A-Z a-z 0-9 _ - up to 64 characters. L_ = first start, R_ = replay.
    var c = normCode(code) || "en";
    return "https://t.me/" + ANNA + "?start=" + (replay ? "R_" : "L_") + c;
  }

  // ---------------- haptics, toast ----------------
  function haptic(kind) {
    if (!wa || !wa.HapticFeedback || !ver("6.1")) return;
    try {
      if (kind === "select") wa.HapticFeedback.selectionChanged();
      else if (kind === "success") wa.HapticFeedback.notificationOccurred("success");
      else wa.HapticFeedback.impactOccurred(kind || "light");
    } catch (e) {}
  }
  var toastTimer = 0;
  function toast(text) {
    var el = document.getElementById("toast");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3200);
  }

  // ---------------- state ----------------
  var S = {};          // stored values
  var tgCode = "";     // language from Telegram
  var lang = "en";     // the player's language code (may be outside the 17)
  var L = null;        // strings for the interface

  function t(key, vars) {
    var s = (L && L[key]) || STR.en[key] || "";
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(vars[k]); });
    return s;
  }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d)) return iso;
    try { return new Intl.DateTimeFormat(uiLang(lang), { day: "numeric", month: "short" }).format(d); }
    catch (e) { return d.toISOString().slice(0, 10); }
  }

  function applyLang() {
    var ui = uiLang(lang);
    L = STR[ui];
    document.documentElement.lang = ui;
    document.documentElement.dir = L.dir === "rtl" ? "rtl" : "ltr";
    var nodes = document.querySelectorAll("[data-t]");
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = t(nodes[i].getAttribute("data-t"));
    document.title = t("app_name");
    var base = lang.split("-")[0];
    document.getElementById("lang-pill-name").textContent = STR[base] ? STR[base].name : lang;
    renderProgress();
    renderLangList();
  }

  function renderProgress() {
    var started = S.c01_started, finished = S.c01_finished, ending = S.c01_ending;
    var dot = document.getElementById("prog-dot");
    var text = document.getElementById("prog-text");
    var chip = document.getElementById("prog-ending");
    dot.className = "dot" + (finished ? " finished" : started ? " started" : "");
    text.textContent = finished ? t("st_finished", { date: fmtDate(finished) })
                     : started ? t("st_started", { date: fmtDate(started) }) : t("st_new");
    if (finished && ending) { chip.textContent = t("ending", { label: ending }); chip.hidden = false; }
    else chip.hidden = true;
    var found = (S.c01_endings || "").split(",").filter(function (x) { return x; });
    document.getElementById("endings-text").textContent = t("endings", { n: found.length, total: ENDING_TOTAL });
    var dots = document.getElementById("end-dots");
    dots.innerHTML = "";
    var labels = Object.keys(ENDINGS).map(function (k) { return ENDINGS[k]; });
    labels.forEach(function (lab) {
      var i = document.createElement("i");
      if (found.indexOf(lab) >= 0) i.className = "on";
      dots.appendChild(i);
    });
    document.getElementById("done-badge").hidden = !finished;
    document.getElementById("play-label").textContent = started ? t("continue") : t("play");
    document.getElementById("replay").hidden = !(started || finished);
    if (sheetOpen) fillSheet();
    renderTips();
  }

  // ---------------- tips in Telegram Stars ----------------
  var TIPS = null;     // {amounts: [..], links: {lang: {amount: url}}} when tips are on
  var tipOpen = false, tipBusy = false;
  function canPay() { return !!(wa && typeof wa.openInvoice === "function" && ver("6.1")); }
  function readTips(j) {
    if (!j || j.enabled !== true || !Array.isArray(j.amounts) || !j.links || typeof j.links !== "object") return null;
    var amounts = j.amounts.filter(function (n) { return typeof n === "number" && n > 0 && n === Math.floor(n); });
    var ok = amounts.length && Object.keys(j.links).some(function (l) {
      return amounts.every(function (n) { return typeof (j.links[l] || {})[String(n)] === "string"; });
    });
    return ok ? { amounts: amounts, links: j.links } : null;
  }
  function tipLink(n) {
    var l = TIPS.links[uiLang(lang)] || {}, en = TIPS.links.en || {};
    var u = l[String(n)] || en[String(n)];
    if (!u) { for (var k in TIPS.links) { if (TIPS.links[k][String(n)]) { u = TIPS.links[k][String(n)]; break; } } }
    return u || "";
  }
  function renderTips() {
    var on = !!TIPS && canPay(), finished = !!S.c01_finished;
    // the clearer entry once the case is finished; otherwise a quiet one at the bottom
    document.getElementById("tip-done").hidden = !(on && finished);
    document.getElementById("tip-quiet").hidden = !(on && !finished);
    var top = document.getElementById("tip-top");
    top.hidden = !on;
    if (on) top.setAttribute("aria-label", t("tip_entry"));
    if (!on) return;
    var box = document.getElementById("tip-amounts");
    box.innerHTML = "";
    TIPS.amounts.forEach(function (n) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "tip-amount";
      b.setAttribute("aria-label", t("tip_amount", { n: n }));
      b.insertAdjacentHTML("beforeend", STAR);
      var num = document.createElement("span");
      num.textContent = String(n);
      b.appendChild(num);
      b.addEventListener("click", function () { payTip(n, b); });
      box.appendChild(b);
    });
  }
  var STAR = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 2.6l2.9 6 6.5.8-4.8 4.5 1.2 6.5L12 17.2l-5.8 3.2 1.2-6.5L2.6 9.4l6.5-.8L12 2.6Z"/></svg>';
  function showTipSheet(open) {
    tipOpen = open;
    var el = document.getElementById("tip-sheet");
    el.hidden = !open;
    el.setAttribute("aria-hidden", open ? "false" : "true");
    document.documentElement.classList.toggle("sheet-open", open || sheetOpen);
    syncBack();
  }
  function payTip(n, btn) {
    var url = tipLink(n);
    if (!url || tipBusy) return;
    haptic("medium");
    tipBusy = true;
    btn.setAttribute("aria-busy", "true");
    window.__alibi.lastInvoice = url;
    var done = function (status) {
      tipBusy = false;
      btn.removeAttribute("aria-busy");
      window.__alibi.lastInvoiceStatus = status;
      if (status === "paid") { showTipSheet(false); haptic("success"); toast(t("tip_thanks")); }
      else if (status === "failed") toast(t("tip_failed"));
      else if (status === "pending") { showTipSheet(false); toast(t("tip_pending")); }
      // "cancelled": the player closed Telegram's sheet; ours stays open, nothing to say
    };
    try { wa.openInvoice(url, done); } catch (e) { done("failed"); }
  }

  // ---------------- "Play again" sheet ----------------
  var sheetOpen = false;
  function fillSheet() {
    var finished = !!S.c01_finished;
    // a player who only started may not have met everyone yet: no names, no links
    document.getElementById("rp-step1").textContent = finished ? t("rp_step1_done") : t("rp_step1");
    var box = document.getElementById("rp-chats");
    box.innerHTML = "";
    box.hidden = !finished;
    if (!finished) return;
    var names = t("rp_names").split(",");
    CAST.forEach(function (bot, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chat-link";
      var av = document.createElement("i");
      var nm = (names[i] || "").trim();
      av.textContent = nm.charAt(0);
      var label = document.createElement("bdi");
      label.textContent = nm;
      b.appendChild(av);
      b.appendChild(label);
      b.addEventListener("click", function () { haptic("light"); openLink("https://t.me/" + bot); });
      box.appendChild(b);
    });
  }
  function showSheet(open) {
    sheetOpen = open;
    var el = document.getElementById("sheet");
    if (open) fillSheet();
    el.hidden = !open;
    el.setAttribute("aria-hidden", open ? "false" : "true");
    document.documentElement.classList.toggle("sheet-open", open || tipOpen);
    syncBack();
    if (open) { var p = el.querySelector(".sheet-panel"); if (p) p.scrollTop = 0; }
  }
  function replayGo() {
    haptic("medium");
    var url = startLink(lang, true);
    // a new run: started again; the ending of the last run is cleared, endings found stay
    S.c01_started = new Date().toISOString();
    Store.set("c01_started", S.c01_started);
    S.c01_finished = ""; S.c01_ending = "";
    Store.del("c01_finished"); Store.del("c01_ending");
    showSheet(false);
    renderProgress();
    window.__alibi.lastLink = url;
    openLink(url);
    toast(t("toast_play"));
  }

  var CHECK = '<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z"/></svg>';
  function renderLangList() {
    var list = document.getElementById("lang-list");
    list.innerHTML = "";
    var base = lang.split("-")[0];
    var tgBase = tgCode.split("-")[0];
    var unknown = !STR[base];
    var note = document.getElementById("lang-unknown");
    note.hidden = !unknown;
    if (unknown) note.textContent = t("lang_unknown", { code: lang });
    var codes = ORDER.slice();
    if (unknown) codes.unshift(lang);
    codes.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "row";
      b.setAttribute("role", "option");
      var sel = unknown ? c === lang : c === base;
      b.setAttribute("aria-selected", sel ? "true" : "false");
      var nm = document.createElement("span");
      nm.className = "native";
      var bdi = document.createElement("bdi");  // isolates right-to-left names without moving them
      bdi.textContent = STR[c] ? STR[c].name : c;
      nm.appendChild(bdi);
      b.appendChild(nm);
      if (c === tgBase || c === tgCode) {
        var bd = document.createElement("span");
        bd.className = "badge";
        bd.textContent = t("lang_tg");
        b.appendChild(bd);
      }
      b.insertAdjacentHTML("beforeend", CHECK);
      b.addEventListener("click", function () { pickLang(c); });
      list.appendChild(b);
    });
  }

  function pickLang(c) {
    haptic("select");
    if (c === lang) { go("home"); return; }
    lang = c;
    Store.set("lang", c);
    window.__alibi.lang = c;
    applyLang();
    haptic("success");
    toast(t("saved"));
    setTimeout(function () { go("home"); }, 350);
  }

  // ---------------- navigation ----------------
  var screen = "home";
  function onBack() { haptic("light"); if (tipOpen) showTipSheet(false); else if (sheetOpen) showSheet(false); else go("home"); }
  function syncBack() {
    var nativeBack = wa && wa.BackButton && ver("6.1");
    if (nativeBack) { try { if (sheetOpen || tipOpen || screen !== "home") wa.BackButton.show(); else wa.BackButton.hide(); } catch (e) {} }
  }
  function go(name) {
    screen = name;
    var home = document.getElementById("screen-home"), lng = document.getElementById("screen-lang");
    home.hidden = name !== "home"; lng.hidden = name !== "lang";
    home.setAttribute("aria-hidden", name !== "home"); lng.setAttribute("aria-hidden", name !== "lang");
    var nativeBack = wa && wa.BackButton && ver("6.1");
    if (nativeBack) {
      try { if (name === "home") wa.BackButton.hide(); else wa.BackButton.show(); } catch (e) {}
    }
    document.getElementById("back-fallback").hidden = !!nativeBack || name === "home";
    window.scrollTo(0, 0);
  }

  function play() {
    haptic("medium");
    var url = startLink(lang);
    var first = !S.c01_started;
    if (first) {
      S.c01_started = new Date().toISOString();
      Store.set("c01_started", S.c01_started);
      renderProgress();
    }
    window.__alibi.lastLink = url;
    openLink(url);
    if (first) toast(t("toast_play"));
  }
  function openLink(url) {
    if (wa && wa.openTelegramLink) {
      try { wa.openTelegramLink(url); } catch (e) { window.location.href = url; }
    } else {
      window.open(url, "_blank");
    }
  }

  // An ending link opens the app with start_param, e.g. c01_full / c01_half / c01_lost
  function readStartParam() {
    var p = "";
    try { p = (wa && wa.initDataUnsafe && wa.initDataUnsafe.start_param) || ""; } catch (e) {}
    if (!p) {
      var m = /[?&#]tgWebAppStartParam=([^&#]*)/.exec(window.location.search + "&" + window.location.hash);
      if (m) { try { p = decodeURIComponent(m[1]); } catch (e) { p = m[1]; } }
    }
    var mm = /^c01_(full|half|lost)$/.exec(p || "");
    if (!mm) return;
    var label = ENDINGS[mm[1]];
    var now = new Date().toISOString();
    if (!S.c01_started) { S.c01_started = now; Store.set("c01_started", now); }
    if (!S.c01_finished || S.c01_ending !== label) { S.c01_finished = now; Store.set("c01_finished", now); }
    S.c01_ending = label; Store.set("c01_ending", label);
    var found = (S.c01_endings || "").split(",").filter(function (x) { return x; });
    if (found.indexOf(label) < 0) { found.push(label); S.c01_endings = found.join(","); Store.set("c01_endings", S.c01_endings); }
    window.__alibi.ending = label;
  }

  function themeSync() {
    var dark = wa && wa.colorScheme ? wa.colorScheme === "dark"
             : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", !!dark);
    if (wa && ver("6.1")) {
      try { wa.setHeaderColor("secondary_bg_color"); wa.setBackgroundColor("secondary_bg_color"); } catch (e) {}
    }
  }

  function boot(strings) {
    STR = strings;
    ORDER = strings._order || Object.keys(strings).filter(function (k) { return k[0] !== "_"; });
    try { tgCode = normCode(wa && wa.initDataUnsafe && wa.initDataUnsafe.user && wa.initDataUnsafe.user.language_code); } catch (e) { tgCode = ""; }
    themeSync();
    if (wa) {
      try { wa.ready(); wa.expand(); } catch (e) {}
      try { wa.onEvent("themeChanged", themeSync); } catch (e) {}
      if (wa.BackButton && ver("6.1")) { try { wa.BackButton.onClick(onBack); } catch (e) {} }
      if (ver("7.7")) { try { wa.disableVerticalSwipes(); } catch (e) {} }
    }
    Promise.all([Store.load(KEYS), tipsP]).then(function (both) {
      var v = both[0];
      TIPS = both[1];
      S = v;
      var stored = normCode(S.lang);
      if (stored) lang = stored;
      else if (tgCode) { lang = tgCode; Store.set("lang", tgCode); S.lang = tgCode; }  // first open: no question asked
      else lang = "en";
      readStartParam();
      applyLang();
      window.__alibi.lang = lang;
      window.__alibi.link = function () { return startLink(lang); };
      document.getElementById("app").classList.remove("loading");
      window.__alibi.tips = !!TIPS && canPay();
      window.__alibi.ready = true;
    });
    document.getElementById("play").addEventListener("click", play);
    document.getElementById("lang-pill").addEventListener("click", function () { haptic("light"); go("lang"); });
    document.getElementById("back-fallback").addEventListener("click", onBack);
    document.getElementById("replay").addEventListener("click", function () { haptic("light"); showSheet(true); });
    document.getElementById("rp-go").addEventListener("click", replayGo);
    document.getElementById("rp-close").addEventListener("click", function () { haptic("light"); showSheet(false); });
    document.getElementById("sheet-backdrop").addEventListener("click", function () { showSheet(false); });
    document.getElementById("tip-quiet").addEventListener("click", function () { haptic("light"); showTipSheet(true); });
    document.getElementById("tip-top").addEventListener("click", function () { haptic("light"); showTipSheet(true); });
    document.getElementById("tip-done-btn").addEventListener("click", function () { haptic("light"); showTipSheet(true); });
    document.getElementById("tip-close").addEventListener("click", function () { haptic("light"); showTipSheet(false); });
    document.getElementById("tip-backdrop").addEventListener("click", function () { showTipSheet(false); });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (tipOpen) showTipSheet(false); else if (sheetOpen) showSheet(false);
    });
  }

  // tips.json is optional: any failure (404, empty, bad JSON, slow) means no tips, never a broken app
  var tipsP = new Promise(function (resolve) {
    var t0 = setTimeout(function () { resolve(null); }, 3000);
    fetch("tips.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.text() : ""; })
      .then(function (txt) { var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {} clearTimeout(t0); resolve(readTips(j)); })
      .catch(function () { clearTimeout(t0); resolve(null); });
  });
  fetch("strings.json", { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(boot)
    .catch(function () {
      document.getElementById("app").classList.remove("loading");
    });
})();
