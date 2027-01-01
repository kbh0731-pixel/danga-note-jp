// リアルタイム単価計算機（A vs B）— サーバー・APIなしでブラウザ内だけで動作
(function () {
  "use strict";

  var root = document.getElementById("calc");
  if (!root) return;

  // 単位定義: factor は内部基準単位（ml・g・m・個）に換算する値
  var UNITS = {
    count: { family: "count", suffix: "個", factor: 1, placeholder: "例: 100", minShow: 0.01,
      basis: [{ mult: 1, label: "1個あたり" }, { mult: 100, label: "100個あたり" }] },
    m: { family: "length", suffix: "m", factor: 1, placeholder: "例: 30", minShow: 0.01,
      basis: [{ mult: 10, label: "10mあたり" }, { mult: 100, label: "100mあたり" }, { mult: 1000, label: "1kmあたり" }] },
    ml: { family: "volume", suffix: "ml", factor: 1, placeholder: "例: 2000", minShow: 0.01,
      basis: [{ mult: 100, label: "100mlあたり" }, { mult: 1000, label: "1Lあたり" }] },
    g: { family: "mass", suffix: "g", factor: 1, placeholder: "例: 400", minShow: 0.01,
      basis: [{ mult: 100, label: "100gあたり" }, { mult: 1000, label: "1kgあたり" }] },
    L: { family: "volume", suffix: "L", factor: 1000, placeholder: "例: 2", minShow: 0.01,
      basis: [{ mult: 100, label: "100mlあたり" }, { mult: 1000, label: "1Lあたり" }] },
    kg: { family: "mass", suffix: "kg", factor: 1000, placeholder: "例: 5", minShow: 0.01,
      basis: [{ mult: 100, label: "100gあたり" }, { mult: 1000, label: "1kgあたり" }] }
  };

  var DEFAULT_A = "Amazon";
  var DEFAULT_B = "楽天";

  var state = { unit: "count" };

  function $(id) { return document.getElementById(id); }
  function el(side, field) { return $("calc-" + side + "-" + field); }

  // 全角数字・全角ピリオドも半角数字として読む
  function normalizeDigits(s) {
    return String(s == null ? "" : s)
      .replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/．/g, ".").replace(/，/g, ",");
  }

  // "1,272" / "1 234" / "2.5L" のような入力から数字だけを安全に読む
  function parseNum(v) {
    var s = normalizeDigits(v).replace(/[\s,\u00a0¥￥円]/g, "");
    if (s === "") return null;
    if (!/^-?\d+(\.\d+)?$/.test(s)) return NaN;
    var n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function fmtNum(n, maxDigits) {
    if (!isFinite(n)) return "-";
    var d = maxDigits == null ? 2 : maxDigits;
    return Number(n).toLocaleString("ja-JP", { maximumFractionDigits: d });
  }

  function fmtYen(n) {
    if (!isFinite(n)) return "-";
    return Math.round(n).toLocaleString("ja-JP") + "円";
  }

  // 単価表示: 100以上は整数、10以上は小数1桁、それ未満は小数1〜2桁
  function fmtUnitValue(v) {
    if (!isFinite(v)) return "-";
    if (v >= 100) return Math.round(v).toLocaleString("ja-JP");
    if (v >= 10) return (Math.round(v * 10) / 10).toLocaleString("ja-JP", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return (Math.round(v * 100) / 100).toLocaleString("ja-JP", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  }

  // 同じ量の基準（比較する量）を見やすい単位で
  function formatQtyBase(base, family) {
    if (family === "volume") {
      return base >= 1000 ? fmtNum(base / 1000, 2) + "L" : fmtNum(base, 2) + "ml";
    }
    if (family === "mass") {
      return base >= 1000 ? fmtNum(base / 1000, 2) + "kg" : fmtNum(base, 2) + "g";
    }
    if (family === "length") {
      return base >= 1000 ? fmtNum(base / 1000, 2) + "km" : fmtNum(base, 2) + "m";
    }
    return fmtNum(base, 2) + "個";
  }

  // 入力単位に合わせた表示倍率。値が細かすぎるときは一段大きい単位へ。
  function pickBasis(def, perBase) {
    var b = def.basis;
    var i = 0;
    while (i < b.length - 1 && perBase * b[i].mult < def.minShow) i += 1;
    return b[i];
  }

  function readSide(side, def) {
    var price = parseNum(el(side, "price").value);
    var qty = parseNum(el(side, "qty").value);
    var countRaw = parseNum(el(side, "count").value);
    var shipRaw = parseNum(el(side, "ship").value);

    var res = { ok: false, state: "ok", msg: "", price: price, qty: qty, count: 1, ship: 0 };

    if (price === null && qty === null) {
      res.state = "empty";
      res.msg = "価格と内容量を入力してください。";
      return res;
    }
    if (price === null || qty === null) {
      res.state = "partial";
      res.msg = (price === null ? "価格" : "内容量・数量") + "を入力してください。";
      return res;
    }
    if (isNaN(price) || isNaN(qty)) {
      res.state = "invalid";
      res.msg = "価格と内容量・数量は数字だけで入力してください。";
      return res;
    }
    if (price <= 0 || qty <= 0) {
      res.state = "invalid";
      res.msg = "価格と内容量・数量は0より大きい数字にしてください。";
      return res;
    }

    var count = countRaw === null ? 1 : countRaw;
    if (isNaN(count)) {
      res.state = "invalid";
      res.msg = "個数は数字だけで入力してください。";
      return res;
    }
    if (count <= 0) {
      res.state = "invalid";
      res.msg = "個数は0より大きい数字にしてください。";
      return res;
    }

    var ship = shipRaw === null ? 0 : shipRaw;
    if (isNaN(ship)) {
      res.state = "invalid";
      res.msg = "送料は数字だけで入力してください。";
      return res;
    }
    if (ship < 0) {
      res.state = "invalid";
      res.msg = "送料は0以上にしてください。";
      return res;
    }

    res.count = count;
    res.ship = ship;
    res.totalQty = qty * count;                 // 入力単位での合計
    res.totalBase = res.totalQty * def.factor;  // 内部基準単位での合計
    res.eff = price + ship;                     // 送料込みの実支払額
    res.perBase = res.eff / res.totalBase;      // 基準1単位あたりの価格
    res.ok = true;
    return res;
  }

  function setLine(side, r, def) {
    var line = $("calc-line-" + side);
    var unitEl = $("calc-" + side + "-unit");
    var totalEl = $("calc-" + side + "-total");
    line.classList.remove("win");
    if (!r.ok) {
      unitEl.textContent = "—";
      totalEl.textContent = "";
      return;
    }
    var basis = pickBasis(def, r.perBase);
    unitEl.textContent = basis.label + " " + fmtUnitValue(r.perBase * basis.mult) + "円";
    var totalText = "合計 " + fmtYen(r.eff);
    if (r.ship > 0) {
      totalText += "（商品 " + fmtYen(r.price) + " + 送料 " + fmtYen(r.ship) + "）";
    }
    totalText += " · " + fmtNum(r.totalQty, 2) + def.suffix;
    totalEl.textContent = totalText;
  }

  function update() {
    var def = UNITS[state.unit];
    var a = readSide("a", def);
    var b = readSide("b", def);
    var nameA = String(el("a", "name").value || "").trim() || "商品A";
    var nameB = String(el("b", "name").value || "").trim() || "商品B";

    $("calc-a-label").textContent = nameA;
    $("calc-b-label").textContent = nameB;
    setLine("a", a, def);
    setLine("b", b, def);

    var result = $("calc-result");
    var badge = $("calc-badge");
    var saveEl = $("calc-save");
    var msgEl = $("calc-msg");
    var lineA = $("calc-line-a");
    var lineB = $("calc-line-b");

    if (a.ok && b.ok) {
      // 同じ量（どちらか大きいほうの合計）に揃えたときの総額で比べる
      var q = Math.max(a.totalBase, b.totalBase);
      var costA = a.perBase * q;
      var costB = b.perBase * q;
      var diff = costA - costB;

      if (Math.abs(diff) < 0.5) {
        result.setAttribute("data-state", "tie");
        badge.textContent = "同じ単価";
        saveEl.textContent = "同じ " + formatQtyBase(q, def.family) + " 基準 差額なし";
        msgEl.textContent = "2つの商品の単価は同じです。";
      } else {
        var aWins = diff < 0;
        var winName = aWins ? nameA : nameB;
        var save = Math.abs(diff);
        var pct = (save / Math.max(costA, costB)) * 100;
        result.setAttribute("data-state", aWins ? "a" : "b");
        badge.textContent = winName + " がお得";
        saveEl.textContent = "同じ " + formatQtyBase(q, def.family) + " 基準 " + fmtYen(save) + "（" + pct.toFixed(1) + "%）お得";
        (aWins ? lineA : lineB).classList.add("win");
        msgEl.textContent = winName + " のほうが同じ量あたり " + fmtYen(save) + " 安いです。";
      }
      return;
    }

    var aEmpty = !a.ok && a.state === "empty";
    var bEmpty = !b.ok && b.state === "empty";
    result.setAttribute("data-state", "idle");
    saveEl.textContent = "";
    if (aEmpty && bEmpty) {
      badge.textContent = "単価くらべ";
      msgEl.textContent = "価格と内容量を入力すると、ボタンなしですぐに単価を比べます。（0より大きい数字）";
      return;
    }
    badge.textContent = "入力待ち";
    var msgs = [];
    if (!a.ok) msgs.push("A · " + nameA + ": " + a.msg);
    if (!b.ok) msgs.push("B · " + nameB + ": " + b.msg);
    msgEl.textContent = msgs.join(" · ");
  }

  function setUnit(unit) {
    if (!UNITS[unit]) return;
    state.unit = unit;
    Array.prototype.forEach.call(root.querySelectorAll(".calc-unit"), function (btn) {
      btn.setAttribute("aria-pressed", btn.getAttribute("data-unit") === unit ? "true" : "false");
    });
    el("a", "qty").setAttribute("placeholder", UNITS[unit].placeholder);
    el("b", "qty").setAttribute("placeholder", UNITS[unit].placeholder);
    update();
  }

  // イベント接続
  Array.prototype.forEach.call(root.querySelectorAll(".calc-unit"), function (btn) {
    btn.addEventListener("click", function () {
      setUnit(btn.getAttribute("data-unit"));
    });
  });

  ["a", "b"].forEach(function (side) {
    ["name", "price", "qty", "count", "ship"].forEach(function (field) {
      var input = el(side, field);
      if (!input) return;
      input.addEventListener("input", update);
    });
  });

  var toggle = $("calc-toggle");
  var body = $("calc-body");
  if (toggle && body) {
    toggle.addEventListener("click", function () {
      var hidden = body.hasAttribute("hidden");
      if (hidden) {
        body.removeAttribute("hidden");
        toggle.setAttribute("aria-expanded", "true");
        toggle.textContent = "閉じる ▴";
      } else {
        body.setAttribute("hidden", "");
        toggle.setAttribute("aria-expanded", "false");
        toggle.textContent = "開く ▾";
      }
    });
  }

  var exampleBtn = $("calc-example");
  if (exampleBtn) {
    exampleBtn.addEventListener("click", function () {
      // エリエール トイレットティシュー 30m×12ロール（Amazon 1,272円 / 楽天 700円＋送料660円）
      setUnit("m");
      el("a", "name").value = "Amazon";
      el("a", "price").value = "1272";
      el("a", "qty").value = "30";
      el("a", "count").value = "12";
      el("a", "ship").value = "0";
      el("b", "name").value = "楽天";
      el("b", "price").value = "700";
      el("b", "qty").value = "30";
      el("b", "count").value = "12";
      el("b", "ship").value = "660";
      update();
    });
  }

  var resetBtn = $("calc-reset");
  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      setUnit("count");
      ["a", "b"].forEach(function (side) {
        el(side, "name").value = side === "a" ? DEFAULT_A : DEFAULT_B;
        ["price", "qty", "count", "ship"].forEach(function (field) {
          el(side, field).value = "";
        });
      });
      update();
    });
  }

  update();
})();
