(function () {
  "use strict";

  var DATA_URL = "data/items.json";
  var state = { data: null, category: "all", sort: "save" };
  var SHOPS = ["amazon", "rakuten"];

  var SORT_DEFS = [
    { id: "save", label: "節約額が大きい順" },
    { id: "pct", label: "節約率が高い順" },
    { id: "cat", label: "カテゴリ別" }
  ];

  function yen(n) {
    return "¥" + Number(n).toLocaleString("ja-JP");
  }

  function formatUnit(value) {
    if (!isFinite(value)) return "-";
    if (value >= 100) return Math.round(value).toLocaleString("ja-JP");
    var rounded = Math.round(value * 10) / 10;
    return rounded.toLocaleString("ja-JP", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 送料が「未確認（null）」の出品は、送料込みの実支払額を確定できないため
  // 比較対象から外し、確認できた価格だけを表示する。
  function effective(shop) {
    if (!shop || shop.price == null) return null;
    if (shop.shipping == null) return null;
    return shop.price + (shop.shipping || 0);
  }

  // 商品検索用のキーワード。コピーして各モールの検索窓にはりつける想定。
  function searchTerm(item) {
    var name = item.amazon && item.amazon.name ? String(item.amazon.name) : "";
    if (!name) name = String(item.title || "");
    return name
      .replace(/（[^）]*）/g, " ")
      .replace(/\([^)]*\)/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s、,]+|[\s、,]+$/g, "")
      .trim();
  }

  var toastTimer = null;
  function showToast(html) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.innerHTML = html;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3600);
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-1000px";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(
        function () { return true; },
        function () { return legacyCopy(text); }
      );
    }
    return Promise.resolve(legacyCopy(text));
  }

  function unitPrice(item, shop) {
    var eff = effective(shop);
    if (eff == null) return null;
    return (eff / item.total) * item.unit_size;
  }

  function evaluate(item) {
    var a = effective(item.amazon);
    var r = effective(item.rakuten);
    var au = unitPrice(item, item.amazon);
    var ru = unitPrice(item, item.rakuten);

    if (a == null || r == null) {
      return { cheaper: "unknown", a: a, r: r, au: au, ru: ru, save: null, pct: null };
    }
    if (a === r) {
      return { cheaper: "tie", a: a, r: r, au: au, ru: ru, save: 0, pct: 0 };
    }
    var cheaper = a < r ? "amazon" : "rakuten";
    var save = Math.abs(a - r);
    var pct = (save / Math.max(a, r)) * 100;
    return { cheaper: cheaper, a: a, r: r, au: au, ru: ru, save: save, pct: pct };
  }

  function pctLabel(pct) {
    if (pct >= 10) return String(Math.round(pct));
    return (Math.round(pct * 10) / 10).toLocaleString("ja-JP", { maximumFractionDigits: 1 });
  }

  function shopLabel(key) { return key === "amazon" ? "Amazon.co.jp" : "楽天市場"; }
  function shopShort(key) { return key === "amazon" ? "アマゾン" : "楽天"; }

  // ── 価格の再確認バッジ：最後の確認日から7日以上たつとカードに表示する ──
  var STALE_DAYS = 7;
  var STALE_TEXT = "要再確認";
  var STALE_HINT = "最後の価格確認から7日以上経過しています。購入前に最新価格をご確認ください。";
  function latestCheckedMs(shops) {
    var latest = null;
    for (var i = 0; i < shops.length; i++) {
      var s = shops[i];
      var m = s && s.checked_at ? /(\d{4})-(\d{2})-(\d{2})/.exec(String(s.checked_at)) : null;
      if (!m) continue;
      var t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
      if (latest == null || t > latest) latest = t;
    }
    return latest;
  }
  function staleBadgeHtml(shops) {
    var t = latestCheckedMs(shops);
    if (t == null) return "";
    var now = new Date();
    var today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    var days = Math.floor((today - t) / 86400000);
    if (days < STALE_DAYS) return "";
    return '<span class="stale-badge" role="note" title="' + esc(STALE_HINT) + '">⚠ ' + esc(STALE_TEXT) + "</span>";
  }

  function calcLine(item, key, shop) {
    var unit = unitPrice(item, shop);
    var head;
    if (shop.price == null) {
      head = "価格 確認中";
      return head;
    }
    if (shop.shipping == null) {
      var unitOnly = (shop.price / item.total) * item.unit_size;
      return "商品 " + yen(shop.price) + " ＋ 送料別（未確認） ・ " + item.unit_label + " " + yen(formatUnit(unitOnly)) + "（商品価格ベース・送料除く）";
    } else if (shop.shipping > 0) {
      head = "商品 " + yen(shop.price) + " ＋ 送料 " + yen(shop.shipping) + " ＝ " + yen(shop.price + shop.shipping);
    } else {
      head = "商品 " + yen(shop.price) + " ＋ 送料無料 ＝ " + yen(shop.price);
    }
    if (unit == null) return head + " ・ " + item.unit_label + " −";
    return head + " ・ " + item.unit_label + " " + yen(formatUnit(unit));
  }

  function detailShop(item, key, res) {
    var shop = item[key];
    var eff = effective(shop);
    var isWin = res.cheaper === key;
    var label = shopLabel(key);
    var priceHtml = shop.price == null
      ? '<span class="d-price na">確認中</span>'
      : '<span class="d-price">' + yen(shop.price) + (shop.shipping == null ? '<small class="d-ship">＋送料別</small>' : "") + "</span>";
    var cls = key === "rakuten" ? "rakuten" : "amazon";
    var meta = [];
    if (shop.checked_at) meta.push("確認 " + esc(shop.checked_at));
    if (shop.source_url) {
      var linkText = key === "amazon"
        ? (eff == null && shop.price == null ? "Amazon を見る ↗" : "Amazon の価格ページを見る ↗")
        : "楽天市場の検索結果を見る ↗";
      meta.push('<a href="' + esc(shop.source_url) + '" target="_blank" rel="noopener noreferrer">' + linkText + "</a>");
    }
    var winText = isWin ? " · 比較時点で安い方" : "";
    return (
      '<div class="d-shop' + (isWin ? " win " + (key === "rakuten" ? "rakuten" : "") : "") + '">' +
        '<div class="d-head"><span class="d-name ' + cls + '">' + label + winText + "</span>" + priceHtml + "</div>" +
        '<p class="d-prod">' + esc(shop.name) + "</p>" +
        (shop.shop ? '<p class="d-store">販売: ' + esc(shop.shop) + "</p>" : "") +
        '<p class="d-calc">' + esc(calcLine(item, key, shop)) + "</p>" +
        (shop.source_note ? '<p class="d-note">' + esc(shop.source_note) + "</p>" : "") +
        '<p class="d-meta">' + meta.join("") + '<a class="d-buy" href="#" data-soon="1">リンク準備中</a></p>' +
      "</div>"
    );
  }

  function detailHtml(item, res, data) {
    var saveLine;
    if (res.cheaper === "amazon" || res.cheaper === "rakuten") {
      saveLine = '<p class="d-save">同じ量に換算すると ' + yen(res.save) + "（" + res.pct.toFixed(1) + "%）お得です · " + shopLabel(res.cheaper) + " が比較時点で安い方</p>";
    } else if (res.cheaper === "tie") {
      saveLine = '<p class="d-save neutral">送料込みの実支払額は両方 ' + yen(res.a) + " で同じです。</p>";
    } else {
      saveLine = '<p class="d-save neutral">Amazon.co.jp の送料を確認できていないため、楽天市場の送料込み価格を基準に単価を表示しています。</p>';
    }
    var notice = data.meta.image_notice || "※ 商品画像はイメージです。";
    return (
      saveLine +
      detailShop(item, "amazon", res) +
      detailShop(item, "rakuten", res) +
      '<p class="d-rule">' + esc(data.meta.price_rule) + "</p>" +
      '<p class="d-warn">' + esc(data.meta.disclaimer) + "</p>" +
      '<p class="d-img">' + esc(notice) + "</p>"
    );
  }

  function cardHtml(item, data) {
    var res = evaluate(item);
    var sid = esc(item.id);
    var img = item.image ? esc(item.image) : "icons/icon-192.png";

    // 1行目: 安い方のバッジ + 節約額
    var line1 = "";
    var mainPrice, otherHtml;
    if (res.cheaper === "amazon") {
      line1 =
        '<span class="win-badge amazon">アマゾンが安い</span>' +
        '<span class="discount">−' + pctLabel(res.pct) + "%</span>" +
        '<span class="save">' + yen(res.save) + " 節約</span>";
      mainPrice = yen(res.a);
      otherHtml = '<span class="other">楽天 <s>' + yen(res.r) + "</s></span>";
    } else if (res.cheaper === "rakuten") {
      line1 =
        '<span class="win-badge rakuten">楽天が安い</span>' +
        '<span class="discount">−' + pctLabel(res.pct) + "%</span>" +
        '<span class="save">' + yen(res.save) + " 節約</span>";
      mainPrice = yen(res.r);
      otherHtml = '<span class="other">アマゾン <s>' + yen(res.a) + "</s></span>";
    } else if (res.cheaper === "tie") {
      line1 =
        '<span class="win-badge tie">同額</span>' +
        '<span class="save neutral">同じ価格</span>';
      mainPrice = yen(res.a);
      otherHtml = '<span class="other">アマゾンも ' + yen(res.a) + "</span>";
    } else {
      line1 =
        '<span class="win-badge unknown">アマゾン送料未確認</span>' +
        '<span class="save neutral">楽天の送料込み価格</span>';
      mainPrice = res.r != null ? yen(res.r) : "確認中";
      otherHtml = '<span class="other warn">アマゾン ' + (item.amazon.price != null ? yen(item.amazon.price) + " ＋送料別" : "価格確認中") + "</span>";
    }

    var unitShown = res.cheaper === "rakuten" ? res.ru : res.au;
    if (unitShown == null) unitShown = res.ru != null ? res.ru : res.au;
    var unitHtml = unitShown != null
      ? '<span class="unit-pill">' + esc(item.unit_label) + " " + yen(formatUnit(unitShown)) + "</span>"
      : "";

    var checked = (item.amazon.checked_at || item.rakuten.checked_at || "");
    var micro = res.cheaper === "unknown"
      ? "PR · 確認 " + esc(checked) + "（JST） · 出典 Amazon.co.jp・楽天市場 · 送料未確認のため楽天の送料込み価格で表示 · 価格変動あり"
      : "PR · 確認 " + esc(checked) + "（JST） · 出典 Amazon.co.jp・楽天市場 · 税込・送料込みで換算 · 価格変動あり";

    return (
      '<article class="item" id="item-' + sid + '" data-category="' + esc(item.category) + '">' +
        '<div class="item-main">' +
          '<div class="thumb"><img src="' + img + '" alt="' + esc(item.title) + ' のイメージ画像" width="88" height="88" loading="lazy" decoding="async"></div>' +
          '<div class="info">' +
            '<div class="line1">' + line1 + staleBadgeHtml([item.amazon, item.rakuten]) + "</div>" +
            '<h2 class="title">' + esc(item.title) + "</h2>" +
            '<div class="prices"><span class="now">' + mainPrice + "</span></div>" +
            '<div class="sub">' + unitHtml + otherHtml + "</div>" +
            '<div class="actions">' +
              '<button type="button" class="btn-search" data-search="' + esc(searchTerm(item)) + '">商品名をコピー</button>' +
              '<button type="button" class="btn-detail" aria-expanded="false" aria-controls="d-' + sid + '">詳細 ▾</button>' +
            "</div>" +
          "</div>" +
        "</div>" +
        '<p class="micro">' + micro + "</p>" +
        '<div class="detail" id="d-' + sid + '" hidden>' + detailHtml(item, res, data) + "</div>" +
      "</article>"
    );
  }

  function bestHtml(list) {
    var ranked = list
      .map(function (it) { return { item: it, res: evaluate(it) }; })
      .filter(function (x) { return x.res.save != null && x.res.save > 0; })
      .sort(function (a, b) { return b.res.save - a.res.save; })
      .slice(0, 3);
    if (!ranked.length) return "";
    var cards = ranked.map(function (x, i) {
      var w = x.res.cheaper;
      var wLabel = w === "amazon" ? "アマゾンが安い" : w === "rakuten" ? "楽天が安い" : "";
      return (
        '<button type="button" class="best-card" data-goto="item-' + esc(x.item.id) + '">' +
          '<span class="best-rank">' + (i + 1) + "</span>" +
          '<span class="best-name">' + esc(x.item.short || x.item.title) + "</span>" +
          '<span class="best-save">−' + yen(x.res.save) + "</span>" +
          '<span class="best-sub"><b class="' + w + '">' + wLabel + "</b> " + pctLabel(x.res.pct) + "% 節約</span>" +
        "</button>"
      );
    }).join("");
    return (
      '<div class="best-head"><h2>節約できる順 <em>トップ' + ranked.length + "</em></h2><span>タップでその商品へ</span></div>" +
      '<div class="best-row">' + cards + "</div>"
    );
  }

  function statsHtml(list) {
    var counts = { amazon: 0, rakuten: 0, tie: 0, unknown: 0 };
    list.forEach(function (it) {
      var r = evaluate(it).cheaper;
      if (counts[r] != null) counts[r] += 1;
    });
    var out = ['<span class="stat">全 <strong>' + list.length + "品目</strong></span>"];
    out.push('<span class="stat amazon">アマゾンが安い <strong>' + counts.amazon + "</strong></span>");
    out.push('<span class="stat rakuten">楽天が安い <strong>' + counts.rakuten + "</strong></span>");
    out.push('<span class="stat tie">同額 <strong>' + counts.tie + "</strong></span>");
    if (counts.unknown) out.push('<span class="stat unknown">アマゾン送料未確認 <strong>' + counts.unknown + "</strong></span>");
    return out.join("");
  }

  function flash(el) {
    if (!el) return;
    el.classList.add("is-flash");
    setTimeout(function () { el.classList.remove("is-flash"); }, 1800);
  }

  // 並び替え: 節約額が大きい順 / 節約率が高い順 / カテゴリ別（もとのカテゴリ順を維持）
  function sortedList(list, data) {
    var arr = list.slice();
    if (state.sort === "cat") {
      var order = data.categories.map(function (c) { return c.id; });
      arr.sort(function (x, y) {
        return order.indexOf(x.category) - order.indexOf(y.category);
      });
      return arr;
    }
    arr.sort(function (x, y) {
      var rx = evaluate(x);
      var ry = evaluate(y);
      var vx = state.sort === "pct" ? rx.pct : rx.save;
      var vy = state.sort === "pct" ? ry.pct : ry.save;
      if (vx == null && vy == null) return 0;
      if (vx == null) return 1;
      if (vy == null) return -1;
      return vy - vx;
    });
    return arr;
  }

  function render() {
    var data = state.data;
    if (!data) return;

    document.getElementById("updated").textContent = "価格確認 " + data.meta.updated_label;
    document.getElementById("rule").textContent = data.meta.price_rule;
    document.getElementById("disclosure").textContent = data.meta.disclosure;
    document.getElementById("disclaimer").textContent = data.meta.disclaimer;
    if (data.meta.image_notice) document.getElementById("image-notice").textContent = data.meta.image_notice;
    if (data.meta.pr_notice) document.getElementById("pr-notice").textContent = data.meta.pr_notice;
    if (data.meta.affiliate_note) document.getElementById("affiliate-note").textContent = data.meta.affiliate_note;
    if (data.meta.sources) document.getElementById("sources").textContent = data.meta.sources;

    var chips = document.getElementById("chips");
    chips.innerHTML = data.categories
      .map(function (c) {
        return (
          '<button type="button" class="chip" role="tab" data-cat="' + esc(c.id) + '" aria-selected="' +
          (state.category === c.id ? "true" : "false") + '">' + esc(c.label) + "</button>"
        );
      })
      .join("");

    var list = data.items.filter(function (it) {
      return state.category === "all" || it.category === state.category;
    });

    var sortrow = document.getElementById("sortrow");
    if (sortrow) {
      sortrow.innerHTML =
        '<span class="sort-label">並び替え</span>' +
        SORT_DEFS.map(function (s) {
          return (
            '<button type="button" class="sort-chip" data-sort="' + s.id + '" aria-pressed="' +
            (state.sort === s.id ? "true" : "false") + '">' + s.label + "</button>"
          );
        }).join("");
      Array.prototype.forEach.call(sortrow.querySelectorAll(".sort-chip"), function (btn) {
        btn.addEventListener("click", function () {
          state.sort = btn.getAttribute("data-sort");
          render();
        });
      });
    }

    var shown = sortedList(list, data);

    document.getElementById("best").innerHTML = bestHtml(list);
    document.getElementById("stats").innerHTML = statsHtml(list);
    document.getElementById("cards").innerHTML = shown.map(function (it) { return cardHtml(it, data); }).join("");

    Array.prototype.forEach.call(chips.querySelectorAll(".chip"), function (btn) {
      btn.addEventListener("click", function () {
        state.category = btn.getAttribute("data-cat");
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll(".best-card"), function (btn) {
      btn.addEventListener("click", function () {
        var target = document.getElementById(btn.getAttribute("data-goto"));
        if (!target) return;
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        flash(target);
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll(".btn-detail"), function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.getAttribute("aria-controls");
        var box = document.getElementById(id);
        if (!box) return;
        var open = box.hasAttribute("hidden");
        if (open) {
          box.removeAttribute("hidden");
          btn.setAttribute("aria-expanded", "true");
          btn.textContent = "閉じる ▴";
        } else {
          box.setAttribute("hidden", "");
          btn.setAttribute("aria-expanded", "false");
          btn.textContent = "詳細 ▾";
        }
      });
    });

    Array.prototype.forEach.call(document.querySelectorAll("[data-search]"), function (btn) {
      btn.addEventListener("click", function () {
        var term = btn.getAttribute("data-search") || "";
        var widget = document.getElementById("search-widget");
        if (widget) {
          widget.scrollIntoView({ behavior: "smooth", block: "start" });
          flash(widget);
        }
        copyText(term).then(function (ok) {
          if (ok) {
            showToast("商品名をコピーしました<br>Amazon・楽天の検索窓にはりつけて検索してください<br><strong>“" + esc(term) + "”</strong>");
          } else {
            showToast("検索窓に商品名を入力してください<br><strong>“" + esc(term) + "”</strong>");
          }
        });
      });
    });

    // 購入リンクは提携前のため準備中（href="#" のまま、遷移させない）
    Array.prototype.forEach.call(document.querySelectorAll("[data-soon]"), function (a) {
      a.addEventListener("click", function (ev) {
        ev.preventDefault();
        showToast("購入リンクはアフィリエイト提携後に設置予定です（現在 準備中）");
      });
    });
  }

  // ── GA4 トラッキングヘルパー：window.DANGA_GA4_ID が空なら何も送らない ──
  var SITE_COUNTRY = "jp";
  var GA4 = (function () {
    var id = "";
    try { id = String(window.DANGA_GA4_ID || "").trim(); } catch (e) { id = ""; }
    var valid = /^G-[A-Z0-9]{6,}$/.test(id) && !/X{4,}/.test(id);
    var started = false;
    function start() {
      if (!valid || started) return;
      started = true;
      var s = document.createElement("script");
      s.async = true;
      s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", id, { anonymize_ip: true, site_country: SITE_COUNTRY });
    }
    function track(name, params) {
      if (!valid) return false;
      start();
      var data = {};
      for (var k in (params || {})) { if (Object.prototype.hasOwnProperty.call(params, k)) data[k] = params[k]; }
      data.site_country = SITE_COUNTRY;
      try { window.gtag("event", name, data); } catch (e) {}
      return true;
    }
    if (valid) start();
    return { track: track, ready: function () { return valid; } };
  })();
  window.DANGA_TRACK = GA4.track;

  function hostOf(href) {
    try { return new URL(href, location.href).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }
  function storeFromLink(a) {
    var shop = a.closest ? a.closest(".d-shop") : null;
    var nameEl = shop ? shop.querySelector(".d-name") : null;
    if (nameEl) {
      if (/(^|\s)rakuten(\s|$)/.test(nameEl.className)) return "rakuten";
      if (/(^|\s)amazon(\s|$)/.test(nameEl.className)) return "amazon";
    }
    var host = hostOf(a.getAttribute("href") || "");
    if (/amazon/.test(host)) return "amazon";
    if (/rakuten/.test(host)) return "rakuten";
    return host;
  }
  function cardIdOf(el) {
    var card = el.closest ? el.closest(".item") : null;
    return card ? String(card.id || "").replace(/^item-/, "") : "";
  }

  // クリック委譲：外部リンク（提携・出典）・検索ウィジェット・計算ツール
  document.addEventListener("click", function (ev) {
    var t = ev.target;
    if (!t || !t.closest) return;
    var a = t.closest("a[href]");
    if (a) {
      var href = a.getAttribute("href") || "";
      if (/^https?:\/\//.test(href)) {
        GA4.track("outbound_affiliate_click", {
          link_url: href,
          link_domain: hostOf(href),
          store: storeFromLink(a),
          item_id: cardIdOf(a),
          affiliate: a.getAttribute("data-affiliate") === "1" ? 1 : 0
        });
      }
    }
    var searchBtn = t.closest("[data-search]");
    if (searchBtn) {
      GA4.track("search_widget_click", { surface: "copy_search_button", item_id: cardIdOf(searchBtn), store: "amazon" });
    } else if (t.closest("#search-widget")) {
      GA4.track("search_widget_click", { surface: "search_widget", store: "amazon" });
    }
    if (t.closest("#calc-example")) GA4.track("calculator_use", { surface: "calculator", trigger: "example" });
    else if (t.closest("#calc-reset")) GA4.track("calculator_use", { surface: "calculator", trigger: "reset" });
    else if (t.closest("#calc-toggle")) GA4.track("calculator_use", { surface: "calculator", trigger: "toggle" });
    else if (t.closest(".calc-unit")) GA4.track("calculator_use", { surface: "calculator", trigger: "unit" });
  }, false);

  var calcInputTimer = null;
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!t || !t.closest || !t.closest("#calc")) return;
    clearTimeout(calcInputTimer);
    calcInputTimer = setTimeout(function () {
      GA4.track("calculator_use", { surface: "calculator", trigger: "input" });
    }, 700);
  });

  // ── PWA インストール誘導スリムバナー（beforeinstallprompt / iOS Safari 案内） ──
  (function () {
    var banner = document.getElementById("pwa-banner");
    if (!banner) return;
    var DISMISS_KEY = "danga_pwa_dismissed_at";
    var DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
    var standalone = false;
    try {
      standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
    } catch (e) {}
    if (standalone) return;
    var dismissed = 0;
    try { dismissed = parseInt(window.localStorage.getItem(DISMISS_KEY) || "0", 10) || 0; } catch (e) {}
    if (dismissed && (Date.now() - dismissed) < DISMISS_MS) return;

    var textEl = document.getElementById("pwa-text");
    var installBtn = document.getElementById("pwa-install");
    var closeBtn = document.getElementById("pwa-close");
    var deferred = null;
    var shown = false;
    var closed = false;
    var iosText = banner.getAttribute("data-ios-text") || "";
    var installText = banner.getAttribute("data-install-text") || "";
    var inappText = banner.getAttribute("data-inapp-text") || "";
    var ua = navigator.userAgent || "";
    var isIOS = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
    var inApp = /instagram/i.test(ua) ? "instagram"
      : /\bbarcelona\b/i.test(ua) ? "threads"
      : /fbav|fban|fb_iab/i.test(ua) ? "facebook"
      : /kakaotalk/i.test(ua) ? "kakaotalk"
      : /naver\(inapp/i.test(ua) ? "naver_inapp" : "";
    var isSafari = !inApp && isIOS && /safari/i.test(ua) && !/crios|fxios|chrome|edgios/i.test(ua);

    function show(mode) {
      if (shown || closed) return;
      shown = true;
      if (mode === "inapp") {
        if (textEl) textEl.textContent = inappText;
        if (installBtn) installBtn.hidden = true;
      } else if (mode === "ios") {
        if (textEl) textEl.textContent = iosText;
        if (installBtn) installBtn.hidden = true;
      } else {
        if (textEl) textEl.textContent = installText;
        if (installBtn) installBtn.hidden = false;
      }
      banner.removeAttribute("hidden");
      document.body.classList.add("has-pwa-banner");
      return true;
    }
    function hide() {
      shown = false;
      banner.setAttribute("hidden", "");
      document.body.classList.remove("has-pwa-banner");
    }

    window.addEventListener("beforeinstallprompt", function (ev) {
      ev.preventDefault();
      deferred = ev;
      show("install");
    });
    if (inApp) {
      window.setTimeout(function () {
        if (show("inapp")) GA4.track("pwa_inapp_notice_shown", { surface: "banner", app_browser: inApp });
      }, 1200);
    } else if (isSafari) window.setTimeout(function () { show("ios"); }, 1200);
    window.addEventListener("appinstalled", function () {
      GA4.track("pwa_installed", { surface: "banner" });
      hide();
      try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
    });
    if (installBtn) {
      installBtn.addEventListener("click", function () {
        GA4.track("pwa_install_prompt_click", { surface: "banner" });
        if (!deferred) return;
        var p = deferred;
        deferred = null;
        try {
          p.prompt();
          if (p.userChoice && p.userChoice.then) {
            p.userChoice.then(function (choice) {
              if (choice && choice.outcome === "accepted") hide();
            });
          }
        } catch (e) {}
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        closed = true;
        try { window.localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
        hide();
      });
    }
  })();

  fetch(DATA_URL)
    .then(function (r) { return r.json(); })
    .then(function (json) { state.data = json; render(); })
    .catch(function (err) {
      document.getElementById("cards").innerHTML =
        '<p class="d-warn">データを読み込めませんでした。（ローカルサーバーで開いているか確認してください） ' + esc(err) + "</p>";
    });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    });
  }
})();
