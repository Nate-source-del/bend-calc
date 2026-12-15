(function () {
  "use strict";
  var B = window.BendCalc;
  var KEY = "bendcalc.v1";
  var D = B.DEFAULTS;
  var S = {};
  Object.keys(D).forEach(function (k) { S[k] = D[k]; });
  S.flip1 = false; S.flip2 = false; S.dieTargetUi = "";
  // Restore the last inputs. Anything odd in storage (bad JSON, wrong type, unknown choice) is ignored field by field.
  var skipNoteClear = false;
  var ENUMS = (window.BendJobLog && window.BendJobLog.INPUT_ENUMS) ? window.BendJobLog.INPUT_ENUMS : {
    mode: ["standalone", "fit"], fitBy: ["radius", "width"], shape: ["single", "channel"], angleMeaning: ["bend", "included"],
    legConvention: ["outside", "inside"], method: ["ac", "k", "ba"], dieTargetUi: ["", "inside", "outside"],
    alloy: B.ALLOYS.map(function (x) { return x.id; })
  };
  function restore() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
      Object.keys(saved).forEach(function (k) {
        if (!(k in S)) return;
        var v = saved[k];
        if (typeof S[k] === "boolean") { if (typeof v === "boolean") S[k] = v; return; }
        if (typeof v !== "string" || v.length > 40) return;
        if (ENUMS[k] && ENUMS[k].indexOf(v) < 0) return;
        S[k] = v;
      });
    } catch (e) {}
  }
  restore();

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
  var f3 = B.f3, f4 = B.f4;
  function trim(s) { return String(s).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""); }
  function sh(v, n) { return trim(Number(v).toFixed(n)); }

  // ---- build static bits
  var alloySel = $("alloy");
  B.ALLOYS.forEach(function (a) { var o = document.createElement("option"); o.value = a.id; o.textContent = a.label; alloySel.appendChild(o); });

  function effShape() { return (S.mode === "fit" && S.fitBy === "width") ? "channel" : S.shape; }
  function dieType() { return S.dieTargetUi || (S.mode === "fit" ? "outside" : "inside"); }
  function show(id, on) { $(id).classList.toggle("hidden", !on); }

  function syncInputs() {
    document.querySelectorAll("[data-key]").forEach(function (el) {
      if (el.tagName === "INPUT" || el.tagName === "SELECT") { if (document.activeElement !== el) el.value = S[el.getAttribute("data-key")]; }
    });
  }

  function paintSegs() {
    document.querySelectorAll(".seg").forEach(function (seg) {
      var key = seg.getAttribute("data-key");
      var cur = key === "dieTargetUi" ? dieType() : S[key];
      seg.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-val") === String(cur) ? "true" : "false"); });
    });
    var tn = B.toNum(S.T);
    document.querySelectorAll("#gauges button").forEach(function (b) {
      b.setAttribute("aria-pressed", (!isNaN(tn) && Math.abs(tn - parseFloat(b.getAttribute("data-val"))) < 1e-9) ? "true" : "false");
    });
  }

  function visibility() {
    var fit = S.mode === "fit", rad = fit && S.fitBy === "radius", wid = fit && S.fitBy === "width";
    var shape = effShape();
    show("fitPanel", fit); show("fitRadiusFields", rad); show("fitWidthFields", wid);
    show("rGroup", !rad); show("rDerived", rad);
    show("convGroup", !fit); // fit-inside always uses OUTSIDE legs (inside would count T twice), so the toggle is hidden
    show("shapeGroup", !wid); show("angleGroup", shape === "single");
    show("singleDims", shape === "single"); show("channelDims", shape === "channel"); show("webGroup", shape === "channel" && !wid);
    show("kGroup", S.method === "k"); show("baGroup", S.method === "ba");
    var inside = S.legConvention === "inside";
    $("leg1Lbl").textContent = "Leg 1 (" + (inside ? "inside" : "outside") + ")";
    $("leg2Lbl").textContent = "Leg 2 (" + (inside ? "inside" : "outside") + ")";
    $("f1Lbl").textContent = "Flange 1 height (" + (inside ? "inside" : "outside") + ")";
    $("f2Lbl").textContent = "Flange 2 height (" + (inside ? "inside" : "outside") + ")";
    $("webLbl").textContent = inside ? "Web inside width" : "Web outside width";
    $("convHint").textContent = inside ? "Inside: measured from the edge to the inside face of the other leg (or the web)." : "Outside: measured from the edge to the sharp outside corner (mold line).";
    $("angleHint").textContent = S.angleMeaning === "included"
      ? "Included angle = the angle between the two legs after forming. 90 = square corner. 135 = a gentle bend."
      : "Bend angle = how far the metal is bent from flat. 90 = square corner. 45 = a gentle bend.";
  }

  function fitFormula() {
    var el = $("fitFormula"), note = $("fitNote");
    if (S.mode !== "fit") return;
    var T = B.toNum(S.T);
    if (S.fitBy === "radius") {
      var oR = B.toNum(S.outerR);
      el.innerHTML = "<b>Required inside radius</b> = existing part's inside radius - NEW part's thickness<br>" +
        (isNaN(oR) || isNaN(T) ? "Fill in the radius and thickness." : "= " + sh(oR, 4) + " - " + sh(T, 4) + " = <b>" + sh(oR - T, 4) + "</b>");
      note.textContent = B.SHORTHAND_NOTE;
    } else {
      var w = B.toNum(S.fitWidth);
      el.innerHTML = "<b>New part's outside width</b> = existing channel's inside width<br><b>New part's inside width</b> = that width - 2 x T<br>" +
        (isNaN(w) || isNaN(T) ? "Fill in the width and thickness." : "= " + sh(w, 4) + " and " + sh(w, 4) + " - 2 x " + sh(T, 4) + " = <b>" + sh(w - 2 * T, 4) + "</b>");
      note.textContent = "";
    }
  }

  function minHint() {
    var h = B.minRadiusHint(S.alloy, S.T);
    var el = $("minHint");
    if (S.alloy === "steel") el.textContent = "No verified minimum-radius table for steel in this tool. Check your drawing.";
    else if (h) el.textContent = B.minRadiusText(h) + " That table is for 90° bends. Alclad can go a bit tighter.";
    else el.textContent = "Thickness is outside the AC 43.13-1B table. Check your drawing for the minimum radius.";
  }

  // ---- die helper
  var dieRes = null;
  function renderDie() {
    dieRes = B.dieComp({ dieTarget: dieType(), dieTargetR: S.dieTargetR, dieR: S.dieR, T: S.T });
    var o = $("dieOut");
    if (!dieRes.ok) { o.innerHTML = '<div class="box err">' + dieRes.errors.map(function (e) { return esc(e.msg); }).join("<br>") + "</div>"; return; }
    var h = '<div class="kvs"><span>Required inside R</span><span class="v" data-testid="die-req">' + sh(dieRes.requiredR, 4) + '</span>' +
      '<span>Shim (stack) needed</span><span class="v" data-testid="die-shim">' + sh(dieRes.shim, 4) + "</span></div>";
    h += '<p class="small mono" data-testid="die-math">' + esc(dieRes.steps.map(function (s) { return s.text; }).join(" | ")) + "</p>";
    dieRes.warnings.forEach(function (w) { h += '<div class="box warn">' + esc(w) + "</div>"; });
    var sg = dieRes.suggestion;
    if (sg && sg.noShim) {
      h += '<div class="box good" data-testid="die-noshrim"><b>' + esc(sg.message) + "</b> " + esc(sg.offText) + "</div>";
    } else if (sg) {
      h += '<div class="box good" data-testid="die-suggest">Nearest stock to stack: <b>' + fmtG(sg.gauge) + "</b>. Inside R = die + stock = " + sh(dieRes.dieR, 4) + " + " + fmtG(sg.gauge) + " = <b>" + sh(sg.resultingR, 4) + "</b>." +
        (sg.useScrap ? " <b>Use a scrap of the same material.</b> Your " + fmtG(sg.scrapT) + " scrap gives an inside R of " + sh(sg.scrapResultingR, 4) + "." : "") +
        (sg.tooThick ? " That's a lot of shim. You'll need more than one layer." : "") + "</div>";
    }
    var canUse = !(S.mode === "fit" && S.fitBy === "radius");
    if (canUse) {
      h += '<button class="btn primary" id="useRad" data-testid="use-radius" style="width:100%">Use this radius (' + sh(dieRes.requiredR, 4) + ")</button>";
      if (sg && !sg.noShim) h += '<button class="btn" id="useStack" data-testid="use-stack-radius" style="width:100%;margin-top:8px">Use the stacked radius (' + sh(sg.resultingR, 4) + ")</button>";
    } else {
      h += '<p class="hint">In "by radius" mode the radius comes from the existing part, so there is nothing to feed in here.</p>';
    }
    o.innerHTML = h;
    var u = $("useRad"); if (u) u.onclick = function () { S.R = sh(dieRes.requiredR, 4); save(); syncInputs(); update(); };
    var u2 = $("useStack"); if (u2) u2.onclick = function () { S.R = sh(sg.resultingR, 4); save(); syncInputs(); update(); };
  }
  function fmtG(g) { return sh(g, 3).replace(/^0\./, "."); }

  // ---- diagrams
  function shortLbl(o) {
    var m = { web: "web", leg: "leg", long: "long", short: "short", leg1: "Leg 1", leg2: "Leg 2" };
    return m[o.kind] + (o.current ? "" : "");
  }
  function clampX(x) { return Math.min(318, Math.max(42, x)).toFixed(1); }
  function flatSvg(r) {
    var x0 = 18, x1 = 342, sc = (x1 - x0) / r.total;
    function X(v) { return x0 + v * sc; }
    var segs = [], i;
    segs.push({ t: "flat", len: r.flats[0].flat, name: r.flats[0].label });
    if (r.shape === "single") { segs.push({ t: "ba", len: r.BA }); segs.push({ t: "flat", len: r.flats[1].flat, name: r.flats[1].label }); }
    else { segs.push({ t: "ba", len: r.BA }); segs.push({ t: "flat", len: r.flats[1].flat, name: "Web" }); segs.push({ t: "ba", len: r.BA }); segs.push({ t: "flat", len: r.flats[2].flat, name: r.flats[2].label }); }
    var s = '<svg viewBox="0 0 360 286" role="img" aria-label="Flat blank with bend lines and both sight lines for each bend" data-testid="flat-svg">';
    s += '<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#f6b04a"/><line x1="0" y1="0" x2="0" y2="6" stroke="#14202b" stroke-width="1.2"/></pattern></defs>';
    var p = 0;
    segs.forEach(function (g) {
      var xa = X(p), w = g.len * sc;
      s += '<rect x="' + xa.toFixed(1) + '" y="94" width="' + Math.max(w, 0.5).toFixed(1) + '" height="46" fill="' + (g.t === "ba" ? "url(#hatch)" : "#dfe6ee") + '" stroke="#14202b" stroke-width="1.5"/>';
      if (g.t === "flat" && w >= 70) s += '<text x="' + (xa + w / 2).toFixed(1) + '" y="112" text-anchor="middle" font-size="11" font-weight="700" fill="#14202b">' + esc(g.name) + '</text><text x="' + (xa + w / 2).toFixed(1) + '" y="128" text-anchor="middle" font-size="11" fill="#14202b">flat ' + f3(g.len) + "</text>";
      else if (g.t === "flat" && w >= 28) s += '<text x="' + (xa + w / 2).toFixed(1) + '" y="121" text-anchor="middle" font-size="10" fill="#14202b">' + f3(g.len) + "</text>";
      p += g.len;
    });
    // bend lines (red, solid) with labels below, start and end at two heights
    var redLabs = [];
    r.bends.forEach(function (b) {
      [[b.start, 158], [b.end, 174]].forEach(function (q) {
        var lx = X(q[0]);
        b.options.forEach(function (o) { if (!o.current && Math.abs(X(o.sight) - lx) < 24) lx += (X(o.sight) <= lx ? 22 : -22); });
        redLabs.push(lx);
        s += '<line x1="' + X(q[0]).toFixed(1) + '" y1="88" x2="' + X(q[0]).toFixed(1) + '" y2="' + (q[1] - 12) + '" stroke="#c0151f" stroke-width="2"/>';
        s += '<text x="' + lx.toFixed(1) + '" y="' + q[1] + '" text-anchor="middle" font-size="11" font-weight="800" fill="#c0151f">' + f3(q[0]) + "</text>";
      });
    });
    // Sight-line labels. Your setup (blue dashed) is labelled ABOVE the blank; the other side clamped (purple solid,
    // triangle marker) is labelled BELOW the bend-line labels. Each label has a thin leader to its line, so no label is crossed.
    var marks = [];
    r.bends.forEach(function (b) {
      b.options.forEach(function (o) {
        var kindTxt = { web: "web", leg: "leg", long: "long side", short: "short side", leg1: "Leg 1", leg2: "Leg 2" }[o.kind];
        marks.push({ x: X(o.sight), cur: o.current, n: b.n, text: (r.bends.length > 1 ? "B" + b.n + " " : "") + kindTxt + " " + f3(o.sight) });
      });
    });
    function placeRows(list, nrows) {
      list.sort(function (p, q) { return p.x - q.x; });
      var rows = []; for (var i = 0; i < nrows; i++) rows.push([]);
      list.forEach(function (m) {
        m.w = m.text.length * 6.6 + 8;
        var row = -1;
        for (var k = 0; k < nrows && row < 0; k++) {
          var ok = rows[k].every(function (o) { return Math.abs(o.x - m.x) >= (o.w + m.w) / 2; });
          if (ok) row = k;
        }
        if (row < 0) row = nrows - 1;
        rows[row].push(m);
        m.row = row;
      });
    }
    var curMarks = marks.filter(function (m) { return m.cur; });
    var altMarks = marks.filter(function (m) { return !m.cur; });
    placeRows(curMarks, 2);
    placeRows(altMarks, 2);
    var topY = [16, 36];          // label baselines above the blank
    var botY = [204, 222];        // label baselines below the bend-line labels
    function labX(m) { return Math.min(360 - m.w / 2 - 2, Math.max(m.w / 2 + 2, m.x)); }
    curMarks.forEach(function (m) {
      var ty = topY[m.row], x = m.x.toFixed(1), lx = labX(m);
      s += '<line x1="' + x + '" y1="' + (ty + 4) + '" x2="' + x + '" y2="140" stroke="#1a4fd8" stroke-width="2.6" stroke-dasharray="7 4" data-testid="svg-sight-' + m.n + '"/>';
      if (Math.abs(lx - m.x) > 1) s += '<line x1="' + lx.toFixed(1) + '" y1="' + (ty + 4) + '" x2="' + x + '" y2="' + (ty + 4) + '" stroke="#1a4fd8" stroke-width="1.2"/>';
      s += '<text x="' + lx.toFixed(1) + '" y="' + ty + '" text-anchor="middle" font-size="12" font-weight="800" fill="#1a4fd8">' + esc(m.text) + "</text>";
    });
    altMarks.forEach(function (m) {
      var ty = botY[m.row], x = m.x.toFixed(1), lx = labX(m);
      s += '<line x1="' + x + '" y1="94" x2="' + x + '" y2="' + (ty - 12) + '" stroke="#7b2cbf" stroke-width="2.2" data-testid="svg-alt-' + m.n + '"/>';
      s += '<path d="M' + (m.x - 5).toFixed(1) + " 84 L" + (m.x + 5).toFixed(1) + " 84 L" + x + ' 94 z" fill="#7b2cbf"/>';
      if (Math.abs(lx - m.x) > 1) s += '<line x1="' + x + '" y1="' + (ty - 12) + '" x2="' + lx.toFixed(1) + '" y2="' + (ty - 12) + '" stroke="#7b2cbf" stroke-width="1.2"/>';
      s += '<text x="' + lx.toFixed(1) + '" y="' + ty + '" text-anchor="middle" font-size="12" font-weight="800" fill="#7b2cbf">' + esc(m.text) + "</text>";
    });
    s += '<line x1="' + x0 + '" y1="246" x2="' + x1 + '" y2="246" stroke="#14202b" stroke-width="1.5"/>';
    s += '<path d="M' + x0 + ' 246 l7 -4 v8 z M' + x1 + ' 246 l-7 -4 v8 z" fill="#14202b"/>';
    s += '<text x="180" y="270" text-anchor="middle" font-size="13" font-weight="800" fill="#14202b">cut blank ' + f3(r.total) + '"</text>';
    return s + "</svg>";
  }

  function formedSvg(r) {
    var s = '<svg viewBox="0 0 360 170" role="img" aria-label="Formed part" data-testid="formed-svg">';
    function lab(x, y, t, anchor) { return '<text x="' + x + '" y="' + y + '" text-anchor="' + (anchor || "middle") + '" font-size="12" font-weight="700" fill="#14202b">' + esc(t) + "</text>"; }
    if (r.shape === "channel") {
      var f1 = r.flats[0].dim, f2 = r.flats[2].dim, mx = Math.max(f1, f2);
      var h1 = 90, h2 = Math.max(18, 90 * f2 / mx); if (f2 > f1) { h2 = 90; h1 = Math.max(18, 90 * f1 / mx); }
      var xl = 95, xr = 265, yb = 130;
      s += '<path d="M' + xl + " " + (yb - h1) + " V" + yb + " H" + xr + " V" + (yb - h2) + '" fill="none" stroke="#0b5cab" stroke-width="9" stroke-linejoin="round" stroke-linecap="butt"/>';
      s += lab(xl - 10, yb - h1 / 2, "Flange 1", "end") + lab(xl - 10, yb - h1 / 2 + 14, f3(r.flats[0].dim), "end");
      s += lab(xr + 10, yb - h2 / 2, "Flange 2", "start") + lab(xr + 10, yb - h2 / 2 + 14, f3(r.flats[2].dim), "start");
      s += lab((xl + xr) / 2, yb + 22, "Web " + f3(r.flats[1].dim));
    } else {
      var A = r.A, rad = A * Math.PI / 180, L1 = 120, L2 = 90, x = 50, y = 125;
      var bx = x + L1, ex = bx + L2 * Math.cos(rad), ey = y - L2 * Math.sin(rad);
      s += '<path d="M' + x + " " + y + " H" + bx + " L" + ex.toFixed(1) + " " + ey.toFixed(1) + '" fill="none" stroke="#0b5cab" stroke-width="9" stroke-linejoin="round"/>';
      s += lab(x + L1 / 2, y + 24, "Leg 1 " + f3(r.flats[0].dim));
      s += lab(ex + (Math.cos(rad) >= 0 ? 12 : -12), ey + 4, "Leg 2 " + f3(r.flats[1].dim), Math.cos(rad) >= 0 ? "start" : "end");
      s += lab(bx - 4, y - 14, "bend " + f3(A) + "\u00b0", "end");
    }
    return s + "</svg>";
  }

  // ---- results
  var last = null;
  function renderResults() {
    var inp = {}; Object.keys(S).forEach(function (k) { inp[k] = S[k]; });
    var r = B.compute(inp); last = r;
    var el = $("results");
    document.querySelectorAll("[aria-invalid]").forEach(function (n) { n.removeAttribute("aria-invalid"); });
    if (!r.ok) {
      r.errors.forEach(function (e) { var f = document.getElementById(e.field); if (f) f.setAttribute("aria-invalid", "true"); });
      var h = "<h2>Result</h2>";
      h += '<div class="box err" data-testid="errors"><b>Fix this to see the answer:</b><ul style="margin:6px 0 0;padding-left:20px">' + r.errors.map(function (e) { return "<li>" + esc(e.msg) + "</li>"; }).join("") + "</ul></div>";
      (r.notes || []).forEach(function (n) { h += '<div class="box info">' + esc(n) + "</div>"; });
      el.innerHTML = h; return;
    }
    var h2 = "<h2>Result</h2>";
    h2 += '<p class="note" data-testid="r-note">Leg heights treated as ' + (r.convention === "inside" ? "inside" : "outside") + " measurements.</p>";
    h2 += '<div class="small">Flat cut length</div><div class="big" data-testid="r-total">' + f3(r.total) + '"</div>';
    h2 += '<button type="button" class="btn primary block" id="openSaveBtn" data-testid="save-to-job-log">Save to job log</button>';
    h2 += '<p class="hint">Saves this part on this phone. Nothing is uploaded.</p>';
    h2 += '<div class="kvs" style="margin-top:10px"><span>Bend allowance BA (each bend)</span><span class="v" data-testid="r-ba">' + f4(r.BA) + "</span>" +
      "<span>Setback SB (mold line)</span><span class=\"v\" data-testid=\"r-sb\">" + f3(r.SB) + "</span>" +
      "<span>Inside setback</span><span class=\"v\" data-testid=\"r-sbin\">" + f3(r.SBin) + "</span>" +
      "<span>Inside radius used</span><span class=\"v\" data-testid=\"r-R\">" + sh(r.R, 4) + "</span></div>";
    h2 += "<h3>Flat lengths (edge to bend line)</h3><div class=\"kvs\">";
    r.flats.forEach(function (f, i) { h2 += "<span>" + esc(f.label) + '</span><span class="v" data-testid="r-flat' + (i + 1) + '">' + f3(f.flat) + "</span>"; });
    h2 += "</div>";
    h2 += "<h3>Bend lines and sight lines <span class=\"small\">(measured from the " + esc(r.flats[0].label) + " edge)</span></h3>";
    r.bends.forEach(function (b) {
      h2 += '<div class="bend" data-testid="bend-' + b.n + '"><b>Bend ' + b.n + '</b><div>Bend line <span class="bendline mono"><span data-testid="b' + b.n + '-start">' + f3(b.start) + '</span> to <span data-testid="b' + b.n + '-end">' + f3(b.end) + "</span></span></div>" +
        '<div>Sight line <span class="sightline mono" data-testid="b' + b.n + '-sight">' + f3(b.sight) + "</span> <span class=\"small\">Line this up straight under the brake nose edge.</span></div>" +
        '<div class="opts" data-testid="opts-' + b.n + '">' + b.options.map(function (o, k) {
          return '<div class="opt' + (o.current ? " cur" : "") + '" data-testid="opt-' + b.n + '-' + k + '"><span class="mk ' + (o.current ? "mk-cur" : "mk-alt") + '"></span><span class="optlbl">' + esc(o.label) + (o.current ? ' <b class="tag">your setup</b>' : "") + '</span><span class="optval mono">' + f3(o.sight) + "</span></div>";
        }).join("") + "</div>" +
        '<p class="small" style="margin:4px 0">Clamp ' + esc(b.clampedName) + (b.flipped ? " (you flipped it)" : " (the larger piece)") + "; " + esc(b.freeName) + " sticks out. The " + f3(b.underNose) + " bend line is on the clamped side; line the sight line (one R into the bend) up under the nose edge.</p>" +
        (b.sightOutside ? '<div class="box warn" data-testid="sight-outside-' + b.n + '">&#9888; ' + esc(b.sightNote) + "</div>" : "") +
        '<button class="btn small" data-flip="' + b.n + '" data-testid="flip-' + b.n + '">Flip clamped side</button></div>';
    });
    r.warnings.forEach(function (w) { h2 += '<div class="box warn" data-testid="warning">&#9888; ' + esc(w) + "</div>"; });
    r.notes.forEach(function (n) { h2 += '<div class="box info">' + esc(n) + "</div>"; });
    h2 += '<div class="box warn"><b>Check this on a scrap test bend before cutting real parts.</b></div>';
    h2 += '<div class="seq" data-testid="sequence"><h3>Bend sequence</h3><ol class="seqlist">' + r.sequence.map(function (st) {
      return "<li><b>" + esc(st.title) + "</b><span>" + esc(st.text) + "</span></li>";
    }).join("") + '</ol><div class="trouble" data-testid="troubleshoot"><b>If a leg comes out wrong</b><ul>' + r.troubleshoot.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul></div></div>";
    h2 += "<h3>Flat blank</h3>" + flatSvg(r);
    h2 += '<p class="small"><span class="bendline">Red lines</span> = bend lines. <span class="sightline">Blue dashed lines</span> = sight line for your setup. <span class="altline">Purple solid lines</span> = sight line if you clamp the other side. Hatched = metal that curves in the bend.</p>';
    h2 += "<h3>Formed part</h3>" + formedSvg(r) + '<p class="small">Not to scale.</p>';
    h2 += '<details open data-testid="math"><summary>Show the math</summary><ol class="math">' + r.steps.map(function (st) { return "<li><b>" + esc(st.label) + "</b>" + esc(st.text) + "</li>"; }).join("") + "</ol></details>";
    el.innerHTML = h2;
    el.querySelectorAll("[data-flip]").forEach(function (b) {
      b.onclick = function () { var k = "flip" + b.getAttribute("data-flip"); S[k] = !S[k]; save(); update(); };
    });
    var saveBtn = $("openSaveBtn");
    if (saveBtn) saveBtn.onclick = function () { if (window.BendJobLogUI && window.BendJobLogUI.openSave) window.BendJobLogUI.openSave(); };
  }

  function update() {
    if (!skipNoteClear) {
      var note = $("calcMsg");
      if (note) { note.textContent = ""; note.classList.add("hidden"); }
    }
    if (S.mode === "fit") S.legConvention = "outside";
    visibility(); paintSegs(); fitFormula(); minHint();
    if (S.mode === "fit" && S.fitBy === "radius") {
      var oR = B.toNum(S.outerR), T = B.toNum(S.T), d = $("rDerived");
      d.innerHTML = "Inside radius R (worked out from the existing part): <b data-testid=\"derived-R\">" + (isNaN(oR) || isNaN(T) ? "-" : sh(oR - T, 4)) + "</b>";
    }
    renderDie(); renderResults();
    if (S.flip1 === undefined) S.flip1 = false;
  }

  // ---- events
  document.querySelectorAll(".seg").forEach(function (seg) {
    var key = seg.getAttribute("data-key");
    seg.addEventListener("click", function (ev) {
      var b = ev.target.closest("button"); if (!b || !seg.contains(b)) return;
      var v = b.getAttribute("data-val");
      S[key] = v;
      if (key === "mode") { S.legConvention = "outside"; S.dieTargetUi = ""; }
      if (key === "mode" || key === "fitBy" || key === "shape") { S.flip1 = false; S.flip2 = false; }
      save(); syncInputs(); update();
    });
  });
  $("gauges").addEventListener("click", function (ev) {
    var b = ev.target.closest("button"); if (!b) return;
    S.T = b.getAttribute("data-val"); save(); syncInputs(); update();
  });
  document.querySelectorAll("input[data-key]").forEach(function (el) {
    el.addEventListener("input", function () { S[el.getAttribute("data-key")] = el.value; save(); update(); });
  });
  document.querySelectorAll("select[data-key]").forEach(function (el) {
    el.addEventListener("change", function () { S[el.getAttribute("data-key")] = el.value; save(); update(); });
  });
  function reset() {
    Object.keys(D).forEach(function (k) { S[k] = D[k]; });
    S.flip1 = false; S.flip2 = false; S.dieTargetUi = "";
    try { localStorage.removeItem(KEY); } catch (e) {}
    syncInputs(); update();
  }
  $("resetBtn").addEventListener("click", reset);
  $("resetBtn").addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); reset(); } });

  window.__bendState = S;
  if (window.BendJobLog && window.BendJobLogUI) {
    try {
      window.BendJobLogUI.mount({
        getInputs: function () {
          var o = {};
          window.BendJobLog.INPUT_KEYS.forEach(function (k) { o[k] = S[k]; });
          return o;
        },
        resultReady: function () { return !!(last && last.ok); },
        applyInputs: function (inputs) {
          skipNoteClear = true;
          var next = window.BendJobLog.applyOver(D, inputs, ENUMS);
          Object.keys(next).forEach(function (k) { S[k] = next[k]; });
          save();
          syncInputs();
          update();
          skipNoteClear = false;
        }
      });
    } catch (err) {
      window.__jobLogMountError = String(err && err.stack || err);
    }
  }
  syncInputs(); update();
})();
