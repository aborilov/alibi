/* Alibi menu app: static, no backend. See ../README.md (hub/README.md).
   Storage: Telegram CloudStorage (Bot API 6.9+), mirrored in localStorage, then memory.
   Keys: lang, and per case cNN_started, cNN_stopped, cNN_finished, cNN_ending, cNN_endings (comma list of labels).
   Cases: cases.json (display order); if it cannot be read, the built-in c01 entry below, so Low Tide
   never depends on that file. The c01 card is the markup in index.html; each further case gets a copy
   of it, its element ids ending in -cNN and its data-t keys caseNN_*.
   "Play again": a short sheet, then the client's link with ?start=R_<code> (R = replay; L_<code> is a
   first start). On R_ the characters' bots delete the old messages themselves (director/clean.py).
   "Stop the game": the same button while the app believes a game runs. The link carries ?start=X_<code>; the player's
   Start in the chat is the one guard, and it ends the game (director/stop.py). Then the button is "Play again".
   The app cannot know whether Start was pressed, so on a stopped case the main button opens the chat with the same X_ code:
   it ends a game that still runs and does nothing to one that is over. It never starts a game under the old messages.
   Tips in Telegram Stars: tips.json (made by hub_bot.py --make-tip-links) holds one invoice link per
   language and amount. No file, a bad file, tips off, or no WebApp.openInvoice: no tip button anywhere. */
(function () {
  "use strict";

  // Low Tide, built in: the client's bot, the people in the order the player meets them (named only once
  // the case is finished), ending ids that may arrive as start_param and the neutral label the player sees
  var C01 = { id: "c01", n: "01", bot: "alibi_lowtide_anna_bot",
    cast: [{ key: "anna", bot: "alibi_lowtide_anna_bot" }, { key: "max", bot: "alibi_lowtide_max_bot" },
           { key: "greg", bot: "alibi_lowtide_greg_bot" }],
    endings: { full: "A", half: "B", lost: "C" }, img: "img/lowtide.jpg" };
  var CASES = [C01];
  function readCases(j) {
    if (!Array.isArray(j)) return [C01];
    var ok = j.filter(function (c) {
      return c && /^c\d\d$/.test(c.id) && typeof c.bot === "string" && Array.isArray(c.cast) && c.endings && typeof c.img === "string";
    });
    if (!ok.some(function (c) { return c.id === "c01"; })) ok.unshift(C01);
    return ok;
  }
  function caseKeys(c) { return [c.id + "_started", c.id + "_stopped", c.id + "_finished", c.id + "_ending", c.id + "_endings"]; }
  function allKeys() { var k = ["lang"]; CASES.forEach(function (c) { k = k.concat(caseKeys(c)); }); return k; }
  function sfx(c) { return c.id === "c01" ? "" : "-" + c.id; }
  function el(c, id) { return document.getElementById(id + sfx(c)); }
  function caseById(id) { for (var i = 0; i < CASES.length; i++) if (CASES[i].id === id) return CASES[i]; return null; }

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
  function stopLink(cs, code) { return "https://t.me/" + cs.bot + "?start=X_" + (normCode(code) || "en"); }
  function startLink(cs, code, replay) {
    // ?start= allows A-Z a-z 0-9 _ - up to 64 characters. L_ = first start, R_ = replay.
    // A tagged story link (c02-<tag>) that opened the app: the tag follows the code after "__" (hub/sources.py).
    // First starts only: on Play again the player's source is long known.
    var c = normCode(code) || "en", src = window.__alibi.src;
    return "https://t.me/" + cs.bot + "?start=" + (replay ? "R_" : "L_") + c + (src && !replay ? "__" + src : "");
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
    CASES.forEach(renderMinutes);
    CASES.forEach(renderProgress);
    renderLangList();
  }

  // how long a game takes (cases.json: "minutes": [from, to]); without the field the chip stays hidden
  function renderMinutes(c) {
    var m = c.minutes, ok = Array.isArray(m) && m.length === 2 && m[0] > 0 && m[1] >= m[0];
    el(c, "mins").textContent = ok ? t("chip_minutes", { from: m[0], to: m[1] }) : "";
    el(c, "mins-chip").hidden = !ok;
  }

  function isStopped(c) { return !!S[c.id + "_stopped"] && !S[c.id + "_finished"]; }
  function isRunning(c) { return !!S[c.id + "_started"] && !S[c.id + "_stopped"] && !S[c.id + "_finished"]; }  // as far as the app knows
  var ICON = { stop: "M6 6h12v12H6V6Z", again: "M12 5V2L8 6l4 4V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7Z" };
  function renderProgress(c) {
    var started = S[c.id + "_started"], finished = S[c.id + "_finished"], ending = S[c.id + "_ending"];
    var stopped = isStopped(c), running = isRunning(c);
    var dot = el(c, "prog-dot");
    var text = el(c, "prog-text");
    var chip = el(c, "prog-ending");
    dot.className = "dot" + (finished ? " finished" : started && !stopped ? " started" : "");
    text.textContent = finished ? t("st_finished", { date: fmtDate(finished) })
                     : stopped ? t("st_stopped", { date: fmtDate(S[c.id + "_stopped"]) })
                     : started ? t("st_started", { date: fmtDate(started) }) : t("st_new");
    if (finished && ending) { chip.textContent = t("ending", { label: ending }); chip.hidden = false; }
    else chip.hidden = true;
    var found = (S[c.id + "_endings"] || "").split(",").filter(function (x) { return x; });
    var labels = Object.keys(c.endings).map(function (k) { return c.endings[k]; });
    el(c, "endings-text").textContent = t("endings", { n: found.length, total: labels.length });
    var dots = el(c, "end-dots");
    dots.innerHTML = "";
    labels.forEach(function (lab) {
      var i = document.createElement("i");
      if (found.indexOf(lab) >= 0) i.className = "on";
      dots.appendChild(i);
    });
    el(c, "done-badge").hidden = !finished;
    el(c, "play-label").textContent = stopped ? t("open_chat") : started ? t("continue") : t("play");
    el(c, "replay").hidden = !(started || finished);
    el(c, "replay-label").textContent = running ? t("stop") : t("replay");
    el(c, "replay-icon").setAttribute("d", running ? ICON.stop : ICON.again);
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
    var on = !!TIPS && canPay(), finished = CASES.some(function (c) { return !!S[c.id + "_finished"]; });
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
  var sheetOpen = false, sheetCase = C01;
  function showSheet(open, c) {
    if (c) sheetCase = c;
    sheetOpen = open;
    var el = document.getElementById("sheet");
    el.hidden = !open;
    el.setAttribute("aria-hidden", open ? "false" : "true");
    document.documentElement.classList.toggle("sheet-open", open || tipOpen);
    syncBack();
    if (open) { var p = el.querySelector(".sheet-panel"); if (p) p.scrollTop = 0; }
  }
  function replayGo() {
    haptic("medium");
    var c = sheetCase, id = c.id;
    var url = startLink(c, lang, true);
    // a new run: started again; the ending of the last run is cleared, endings found stay
    S[id + "_started"] = new Date().toISOString();
    Store.set(id + "_started", S[id + "_started"]);
    S[id + "_finished"] = ""; S[id + "_ending"] = ""; S[id + "_stopped"] = "";
    Store.del(id + "_finished"); Store.del(id + "_ending"); Store.del(id + "_stopped");
    showSheet(false);
    renderProgress(c);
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

  // "Stop the game": no sheet here, the press on Start in the chat is the guard
  function stopGo(c) {
    haptic("medium");
    var url = stopLink(c, lang);
    S[c.id + "_stopped"] = new Date().toISOString();
    Store.set(c.id + "_stopped", S[c.id + "_stopped"]);
    renderProgress(c);
    window.__alibi.lastLink = url;
    openLink(url);
    toast(t("toast_stop"));
  }
  function play(c) {
    haptic("medium");
    if (isStopped(c)) { window.__alibi.lastLink = stopLink(c, lang); openLink(window.__alibi.lastLink); return; }
    var url = startLink(c, lang);
    var first = !S[c.id + "_started"];
    if (first) {
      S[c.id + "_started"] = new Date().toISOString();
      Store.set(c.id + "_started", S[c.id + "_started"]);
      renderProgress(c);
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

  // An ending link opens the app with start_param, e.g. c01_full / c02_half / c03_lost_adam; only that case is marked
  function readStartParam() {
    var p = "";
    try { p = (wa && wa.initDataUnsafe && wa.initDataUnsafe.start_param) || ""; } catch (e) {}
    if (!p) {
      var m = /[?&#]tgWebAppStartParam=([^&#]*)/.exec(window.location.search + "&" + window.location.hash);
      if (m) { try { p = decodeURIComponent(m[1]); } catch (e) { p = m[1]; } }
    }
    var sm = /^(c\d\d)(?:-([A-Za-z0-9][A-Za-z0-9_-]{0,31}))?$/.exec(p || "");
    if (sm) { storyFirst(sm[1], sm[2]); return; }
    var mm = /^(c\d\d)_([a-z]+(?:_[a-z]+)?)$/.exec(p || "");
    var c = mm && caseById(mm[1]);
    if (!c || !Object.prototype.hasOwnProperty.call(c.endings, mm[2])) return;
    var id = c.id, label = c.endings[mm[2]];
    var now = new Date().toISOString();
    if (!S[id + "_started"]) { S[id + "_started"] = now; Store.set(id + "_started", now); }
    if (!S[id + "_finished"] || S[id + "_ending"] !== label) { S[id + "_finished"] = now; Store.set(id + "_finished", now); }
    S[id + "_ending"] = label; Store.set(id + "_ending", label);
    if (S[id + "_stopped"]) { S[id + "_stopped"] = ""; Store.del(id + "_stopped"); }
    var found = (S[id + "_endings"] || "").split(",").filter(function (x) { return x; });
    if (found.indexOf(label) < 0) { found.push(label); S[id + "_endings"] = found.join(","); Store.set(id + "_endings", S[id + "_endings"]); }
    window.__alibi.ending = label;
    window.__alibi.endingCase = id;
  }

  // A story link (startapp=c02, or c02-<tag> to name the source): that case's card and progress row go first.
  // The nodes are moved, not rebuilt; nothing is stored; an unknown case or a missing card leaves the plain menu.
  function storyFirst(id, src) {
    var c = caseById(id), card = c && document.getElementById("case-" + c.n);
    var first = document.querySelector("#screen-home article.case");
    if (!card || !first) return;
    window.__alibi.story = c.id;
    if (src) window.__alibi.src = src;
    if (card !== first) first.parentNode.insertBefore(card, first);
    var dot = el(c, "prog-dot"), prog = dot && dot.closest(".card.progress"), p1 = document.querySelector(".card.progress");
    if (prog && prog !== p1) p1.parentNode.insertBefore(prog, p1);
    window.scrollTo(0, 0);
  }

  function themeSync() {
    var dark = wa && wa.colorScheme ? wa.colorScheme === "dark"
             : (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", !!dark);
    if (wa && ver("6.1")) {
      try { wa.setHeaderColor("secondary_bg_color"); wa.setBackgroundColor("secondary_bg_color"); } catch (e) {}
    }
  }

  // one card and one progress row per case after c01: copies of c01's, ids ending in -cNN, caseNN_* keys
  function stampCases() {
    var card = document.getElementById("case-01"), prog = document.querySelector(".card.progress");
    var afterCard = card, afterProg = prog;
    CASES.forEach(function (c) {
      if (c.id === "c01") return;
      [[card, "afterCard"], [prog, "afterProg"]].forEach(function (pair) {
        var node = pair[0].cloneNode(true);
        if (pair[0] === card) node.id = "case-" + c.n;
        var all = [node].concat(Array.prototype.slice.call(node.querySelectorAll("*")));
        all.forEach(function (n) {
          if (n !== node && n.id) n.id = n.id + "-" + c.id;
          var k = n.getAttribute && n.getAttribute("data-t");
          if (k && k.indexOf("case01_") === 0) n.setAttribute("data-t", "case" + c.n + "_" + k.slice(7));
          if (n.tagName === "IMG" && /lowtide\.jpg$/.test(n.getAttribute("src") || "")) n.setAttribute("src", c.img);
        });
        node.setAttribute("data-case", c.id);
        if (pair[1] === "afterCard") { afterCard.parentNode.insertBefore(node, afterCard.nextSibling); afterCard = node; }
        else { afterProg.parentNode.insertBefore(node, afterProg.nextSibling); afterProg = node; }
      });
    });
    CASES.forEach(function (c) {
      el(c, "play").addEventListener("click", function () { play(c); });
      el(c, "replay").addEventListener("click", function () {
        if (isRunning(c)) { stopGo(c); return; }
        haptic("light"); showSheet(true, c);
      });
    });
  }

  function boot(both) {
    var strings = both[0];
    CASES = readCases(both[1]);
    window.__alibi.cases = CASES.map(function (c) { return c.id; });
    stampCases();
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
    Promise.all([Store.load(allKeys()), tipsP]).then(function (both) {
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
      window.__alibi.link = function (id) { return startLink(caseById(id || "c01") || C01, lang); };
      document.getElementById("app").classList.remove("loading");
      window.__alibi.tips = !!TIPS && canPay();
      window.__alibi.ready = true;
    });
    document.getElementById("lang-pill").addEventListener("click", function () { haptic("light"); go("lang"); });
    document.getElementById("back-fallback").addEventListener("click", onBack);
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
  // cases.json is optional too: any failure means the built-in Low Tide entry alone
  var casesP = new Promise(function (resolve) {
    var t0 = setTimeout(function () { resolve(null); }, 3000);
    fetch("cases.json", { cache: "no-cache" })
      .then(function (r) { return r.ok ? r.text() : ""; })
      .then(function (txt) { var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {} clearTimeout(t0); resolve(j); })
      .catch(function () { clearTimeout(t0); resolve(null); });
  });
  var stringsP = fetch("strings.json", { cache: "no-cache" }).then(function (r) { return r.json(); });
  Promise.all([stringsP, casesP])
    .then(boot)
    .catch(function () {
      document.getElementById("app").classList.remove("loading");
    });
})();
