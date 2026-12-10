/*
 * bend.js - sheet-metal bend math for the Bend Calculator. Pure functions, no page code,
 * so it can be tested with node (test.mjs) and inlined into index.html (build.mjs).
 * All lengths are inches, all angles are degrees.
 *
 * CONVENTIONS (read these before touching the math)
 *  T   = metal thickness.   R = INSIDE bend radius (aviation "bend radius" always means inside).
 *  A   = BEND angle: how far the metal is turned from flat. 90 = square corner, 0 = still flat.
 *        The "included" angle is the angle between the two legs after forming = 180 - A.
 *        The page can take either; the engine converts included -> bend first.
 *  Mold line = the flat outside face of each leg extended to the sharp corner (the corner the
 *        part would have with no radius). "Outside" dimensions are mold-line dimensions.
 *  Setback SB = tan(A/2) * (R + T)  - distance from the mold-line corner back to the bend
 *        tangent line (where the flat stops and the curve starts). At 90 deg tan(45)=1 so SB = R + T.
 *        AC 43.13-1B para 4-56 uses K = tan(A/2) ("K-chart", Table 4-7) and SB = K(R + T).
 *  Inside setback SBin = tan(A/2) * R - same idea but measured from the sharp INSIDE corner
 *        (= R at 90 deg).
 *  Flat length of a leg (edge to the bend tangent line):
 *        measured OUTSIDE (mold line):  flat = dimension - SB
 *        measured INSIDE (to the inside face of the other leg): flat = dimension - SBin
 *        Inside and outside dimensions of the same leg differ by T * tan(A/2) (= T at 90 deg).
 *  A flat between two bends (the web of a channel) loses a setback at BOTH ends: web - 2*SB.
 *  Bend allowance BA = arc length of the metal in the bend (along the neutral axis):
 *        AC 43.13 / FAA AMT Airframe handbook: BA = (0.01743 R + 0.0078 T) * A
 *        K-factor method (Machinery's Handbook style): BA = (pi/180) * A * (R + K*T)
 *        (the AC formula is the same thing with K about 0.4469 - 0.00134 R/T, i.e. the
 *         handbook's neutral axis at about 0.445 T from the inside face)
 *  Flat cut length (total developed width) = sum of flats + BA * number of bends.
 *  Bend lines are measured from the Leg 1 / Flange 1 edge along the flat blank:
 *        bend tangent lines = where each bend starts and ends; one tangent line is the
 *        start-of-bend (flat1) and the other is flat1 + BA.
 *  Sight line = a line inside the bend allowance, one radius R away from the tangent line
 *        that sits under the brake nose bar (FAA AMT Airframe handbook, ch. 4, step 7).
 *        Here: start tangent + R, measured from the Leg 1 edge.
 *  Fit-inside mode: for a snug nest the new part's OUTSIDE radius equals the existing part's
 *        INSIDE radius, so new inside radius R = existing inside radius - NEW part thickness T.
 *        (Subtracting the existing part's thickness only matches when both parts are the same gauge.)
 *        By inside width: the new part's outside width = existing channel's inside width.
 *  Channels (two bends) are 90 deg only in v1. Single bends can be any bend angle up to 175.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.BendCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SHORT_FLAT = 0.25;
  var EPS = 1e-9;
  var SHORT_MSG = "Short flange, may be hard to hold in the brake. Consider trimming after forming.";
  var SHORTHAND_NOTE = "Nate's shorthand of subtracting the outer part's thickness only matches when both parts are the same gauge. This uses the new part's thickness.";

  // AC 43.13-1B Table 4-6, recommended radii for 90-degree bends: [low, high] in multiples of t.
  var TABLE_COLS = [0.016, 0.032, 0.064, 0.128, 0.182, 0.258];
  var TABLE = {
    "2024-T3": [[1.5, 3], [2, 4], [3, 5], [4, 6], [4, 6], [5, 7]],
    "6061-T6": [[0, 1], [0.5, 1.5], [1, 2], [1.5, 3], [2, 4], [3, 4]],
    "5052-H32": [[0, 0], [0, 0], [0.5, 1], [0.5, 1.5], [0.5, 1.5], [0.5, 1.5]],
    "7075-T6": [[2, 4], [3, 5], [4, 6], [5, 7], [5, 7], [6, 10]]
  };
  var ALLOYS = [
    { id: "2024-T3", label: "2024-T3 aluminum", k: 0.445 },
    { id: "6061-T6", label: "6061-T6 aluminum", k: 0.445 },
    { id: "5052-H32", label: "5052-H32 aluminum", k: 0.445 },
    { id: "7075-T6", label: "7075-T6 aluminum", k: 0.445 },
    { id: "steel", label: "Steel", k: 0.445 }
  ];

  function fmt(v, d) {
    if (typeof v !== "number" || !isFinite(v)) return "-";
    var s = v.toFixed(d);
    if (/^-0(\.0*)?$/.test(s)) s = s.slice(1);
    return s;
  }
  function f3(v) { return fmt(v, 3); }
  function f4(v) { return fmt(v, 4); }
  function t4(v) { return f4(v).replace(/0$/, ""); } // 4 decimals, one trailing zero trimmed: 0.0005 stays 0.0005, 0.1250 -> 0.125
  function fShort(v) { return (v > 0 && v < 0.001) ? fmt(v, 4) : f3(v); } // tiny flats keep 4 decimals so they never read 0.000

  // Accepts ".125", "0.125", "1/8", "1 1/2", 1/8 typed with a trailing inch mark.
  function toNum(v) {
    if (typeof v === "number") return isFinite(v) ? v : NaN;
    if (v === null || v === undefined) return NaN;
    var s = String(v).trim().replace(/["”]$/, "").trim();
    if (!s) return NaN;
    var m = s.match(/^(-?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
    if (m) { var d = +m[4]; return d ? (m[1] ? -1 : 1) * (+m[2] + (+m[3]) / d) : NaN; }
    m = s.match(/^(-?\d+)\s*\/\s*(\d+)$/);
    if (m) { var d2 = +m[2]; return d2 ? (+m[1]) / d2 : NaN; }
    if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    return parseFloat(s);
  }

  function tanHalf(a) { return a === 90 ? 1 : Math.tan((a * Math.PI) / 360); }

  // Min-radius hint from AC 43.13-1B Table 4-6 (blended between the table's thickness columns).
  function minRadiusHint(alloy, T) {
    var rows = TABLE[alloy];
    var t = toNum(T);
    if (!rows || !(t > 0)) return null;
    if (t > TABLE_COLS[TABLE_COLS.length - 1] + EPS) return null;
    var i = 0;
    while (i < TABLE_COLS.length - 2 && t > TABLE_COLS[i + 1]) i++;
    var c0 = TABLE_COLS[i], c1 = TABLE_COLS[i + 1];
    var w = Math.min(1, Math.max(0, (t - c0) / (c1 - c0)));
    var lo = rows[i][0] + (rows[i + 1][0] - rows[i][0]) * w;
    var hi = rows[i][1] + (rows[i + 1][1] - rows[i][1]) * w;
    return { alloy: alloy, T: t, lowMult: lo, highMult: hi, lowR: lo * t, highR: hi * t, cols: [c0, c1], blended: w > EPS && w < 1 - EPS, belowTable: t < TABLE_COLS[0] - EPS };
  }

  function minRadiusText(h) {
    if (!h) return "";
    var note = h.belowTable ? " Note: " + f3(h.T) + " is thinner than the table's thinnest column (.016), so this is outside the table; it uses the .016 column's multiples. Check your drawing." : "";
    if (h.highMult === 0) return "AC 43.13-1B Table 4-6: no minimum radius listed for " + h.alloy + " at this thickness (a sharp bend is OK per the table)." + note;
    var m = function (x) { return (Math.round(x * 100) / 100) + "t"; };
    return "AC 43.13-1B Table 4-6 recommends " + m(h.lowMult) + " to " + m(h.highMult) + " for " + h.alloy +
      " at " + f3(h.T) + " (about " + f3(h.lowR) + " to " + f3(h.highR) + " inside radius)." + note;
  }

  function compute(inp) {
    inp = inp || {};
    var errors = [], warnings = [], notes = [], steps = [];
    function err(field, msg) { errors.push({ field: field, msg: msg }); }

    var mode = inp.mode === "fit" ? "fit" : "standalone";
    var fitBy = inp.fitBy === "width" ? "width" : "radius";
    var shape = (mode === "fit" && fitBy === "width") ? "channel" : (inp.shape === "channel" ? "channel" : "single");
    var conv = (mode !== "fit" && inp.legConvention === "inside") ? "inside" : "outside"; // fit-inside always uses OUTSIDE legs: an inside leg would count T twice
    var fitForcedOutside = mode === "fit" && inp.legConvention === "inside";
    var method = inp.method === "k" || inp.method === "ba" ? inp.method : "ac";
    var alloy = inp.alloy || "2024-T3";

    function need(key, label, opt) {
      opt = opt || {};
      var raw = inp[key];
      var v = toNum(raw);
      if (isNaN(v)) {
        var blank = raw === "" || raw === null || raw === undefined;
        err(key, blank ? "Enter " + label + "." : "That isn't a number. Enter " + label + " like .125 or 1/8.");
        return null;
      }
      if (v < 0) { err(key, label.charAt(0).toUpperCase() + label.slice(1) + " can't be negative."); return null; }
      if (v === 0 && !opt.zeroOk) { err(key, label.charAt(0).toUpperCase() + label.slice(1) + " can't be zero."); return null; }
      var max = opt.max || 1000;
      if (v > max) { err(key, label.charAt(0).toUpperCase() + label.slice(1) + " of " + v + " looks too big (max " + max + ")." + (opt.noUnits ? "" : " This works in inches. Check the units.")); return null; }
      if (opt.min && v < opt.min) { err(key, label.charAt(0).toUpperCase() + label.slice(1) + " of " + v + " looks too small (min " + opt.min + "). This works in inches."); return null; }
      return v;
    }

    var T = need("T", "the material thickness", { max: 0.5, min: 0.004 });

    // ---- bend angle
    var A = 90;
    if (shape === "single") {
      var raw = toNum(inp.angle);
      var meaning = inp.angleMeaning === "included" ? "included" : "bend";
      if (isNaN(raw)) err("angle", (inp.angle === "" || inp.angle === null || inp.angle === undefined) ? "Enter the bend angle in degrees." : "That isn't a number. Enter the bend angle in degrees, like 90.");
      else if (raw <= 0) err("angle", raw === 0 ? "A 0\u00b0 angle means no bend at all. Enter an angle above 0." : "The angle can't be negative.");
      else if (raw >= 180) err("angle", meaning === "bend"
        ? "A 180\u00b0 bend folds the metal flat back on itself (a hem). The setback blows up, so this calculator can't do it. Try 175\u00b0 or less."
        : "A 180\u00b0 included angle is just flat metal, so there's no bend. Enter less than 180.");
      else {
        A = meaning === "included" ? 180 - raw : raw;
        if (A > 175) { err("angle", "That's a bend of " + f3(A) + "\u00b0, nearly a full fold. This calculator handles up to 175\u00b0."); }
        if (meaning === "included") steps.push({ label: "Bend angle from included angle", text: "bend = 180 - included = 180 - " + f3(raw) + " = " + f3(A) + "\u00b0" });
      }
    }

    // ---- radius
    var R = null, outerR = null, outerT = null, existingR = null, fitW = null;
    if (mode === "fit" && fitBy === "radius") {
      outerR = need("outerR", "the existing part's inside radius");
      if (inp.outerT !== undefined && inp.outerT !== null && String(inp.outerT).trim() !== "") outerT = need("outerT", "the existing part's thickness", { max: 0.5, min: 0.004 });
      if (outerR !== null && T !== null) {
        var rr = outerR - T;
        if (rr < -EPS) {
          err("outerR", "Too tight to nest: the existing part's inside radius (" + f3(outerR) + ") is smaller than the new part's thickness (" + f3(T) + "), so the new inside radius would be " + f3(rr) + ". It can't nest with a real radius. Use thinner metal or a different fit.");
        } else {
          R = rr < EPS ? 0 : rr;
          steps.push({ label: "Required inside radius (fit inside)", text: "R = existing inside radius - NEW part thickness = " + f3(outerR) + " - " + f3(T) + " = " + f3(rr) });
          if (R === 0) warnings.push("The result is 0: a sharp bend. It can't nest snugly with a real radius. Pick thinner metal, or accept a loose fit.");
          if (outerT !== null && Math.abs(outerT - T) > EPS) {
            notes.push("The two parts are different gauges (existing " + f3(outerT) + ", new " + f3(T) + "). Subtracting the existing part's thickness would give " + f3(outerR - outerT) + ", not " + f3(rr) + ". Use " + f3(rr) + ".");
          }
        }
      }
      notes.push(SHORTHAND_NOTE);
    } else {
      R = need("R", "the inside bend radius", { zeroOk: true, max: 10 });
    }
    if (mode === "fit" && fitBy === "width") {
      fitW = need("fitWidth", "the existing channel's inside width");
      if (inp.existingR !== undefined && inp.existingR !== null && String(inp.existingR).trim() !== "") existingR = need("existingR", "the existing channel's inside corner radius", { zeroOk: true, max: 10 });
    }

    // ---- bend allowance method inputs
    var K = null, customBA = null;
    if (method === "k") K = need("K", "the K-factor", { zeroOk: true, max: 1, noUnits: true });
    if (method === "ba") customBA = need("customBA", "the bend allowance", { max: 50 });

    // ---- dimensions
    var d1 = null, d2 = null, web = null;
    if (shape === "single") {
      d1 = need("leg1", "Leg 1");
      d2 = need("leg2", "Leg 2");
    } else {
      d1 = need("flange1", "Flange 1 height");
      d2 = need("flange2", "Flange 2 height");
      if (!(mode === "fit" && fitBy === "width")) web = need("web", conv === "inside" ? "the web's inside width" : "the web's outside width");
    }

    if (errors.length) return { ok: false, errors: errors, warnings: [], notes: notes, steps: steps };

    // ---- core math
    var th = tanHalf(A);
    var SB = th * (R + T);
    var SBin = th * R;
    steps.push({ label: "Setback (mold line to bend tangent line)", text: "SB = tan(A/2) x (R + T) = tan(" + f3(A / 2) + "\u00b0) x (" + f3(R) + " + " + f3(T) + ") = " + f3(th) + " x " + f3(R + T) + " = " + f3(SB) });
    steps.push({ label: "Inside setback", text: "SB inside = tan(A/2) x R = " + f3(th) + " x " + f3(R) + " = " + f3(SBin) });

    var BA;
    if (method === "ac") {
      BA = (0.01743 * R + 0.0078 * T) * A;
      steps.push({ label: "Bend allowance (AC 43.13 formula)", text: "BA = (0.01743 x R + 0.0078 x T) x A = (0.01743 x " + f3(R) + " + 0.0078 x " + f3(T) + ") x " + f3(A) + " = " + f4(BA) });
    } else if (method === "k") {
      BA = (Math.PI / 180) * A * (R + K * T);
      steps.push({ label: "Bend allowance (K-factor)", text: "BA = (\u03c0/180) x A x (R + K x T) = 0.017453 x " + f3(A) + " x (" + f3(R) + " + " + f3(K) + " x " + f3(T) + ") = " + f4(BA) });
    } else {
      BA = customBA;
      steps.push({ label: "Bend allowance (your number)", text: "BA = " + f4(BA) + " per bend" });
    }

    var flats = [];
    var sbUsed = conv === "inside" ? SBin : SB;
    var sbName = conv === "inside" ? "inside setback" : "setback";
    function addFlat(key, label, dim, subtr, nSub, dimLabel) {
      var flat = dim - subtr * nSub;
      var txt = label + " flat = " + f3(dim) + " - " + (nSub === 2 ? "2 x " : "") + f3(subtr) + " = " + f3(flat);
      if (flat < EPS) {
        err(key, label + " (" + f3(dim) + ") is not longer than the " + (nSub === 2 ? "two setbacks" : "setback") + " (" + f3(subtr * nSub) + "), so there's no flat left. Make it longer or use a smaller radius.");
        return;
      }
      flats.push({ key: key, label: label, dim: dim, flat: flat, text: txt });
    }

    var webWidth = null;
    if (shape === "single") {
      addFlat("leg1", "Leg 1", d1, sbUsed, 1);
      addFlat("leg2", "Leg 2", d2, sbUsed, 1);
    } else {
      var webConv = conv;
      var webDim = web;
      var webSub = sbUsed;
      if (mode === "fit" && fitBy === "width") {
        webWidth = { outside: fitW, inside: fitW - 2 * T };
        webDim = fitW; webSub = SB; webConv = "outside";
        steps.push({ label: "New part's widths (fit inside channel)", text: "outside width = existing inside width = " + f3(fitW) + "; inside width = " + f3(fitW) + " - 2 x " + f3(T) + " = " + f3(fitW - 2 * T) });
      }
      addFlat("flange1", "Flange 1", d1, sbUsed, 1);
      addFlat("web", "Web", webDim, webSub, 2);
      addFlat("flange2", "Flange 2", d2, sbUsed, 1);
    }
    steps.push.apply(steps, flats.map(function (f) { return { label: "Flat: " + f.label, text: f.text }; }));
    if (errors.length) return { ok: false, errors: errors, warnings: [], notes: notes, steps: steps };

    var nBends = shape === "single" ? 1 : 2;
    var sumFlats = flats.reduce(function (s, f) { return s + f.flat; }, 0);
    var total = sumFlats + nBends * BA;
    steps.push({ label: "Flat cut length", text: flats.map(function (f) { return f3(f.flat); }).join(" + ") + " + " + (nBends === 2 ? "2 x " : "") + f4(BA) + " = " + f3(total) });

    var bends = [];
    var pos = flats[0].flat;
    var names = shape === "single"
      ? [["Leg 1", "Leg 2"]]
      : [["Flange 1", "the web side"], ["the Flange 1 + web side", "Flange 2"]];
    for (var b = 0; b < nBends; b++) {
      var start = pos, end = pos + BA;
      // Sight line rule: clamp the LARGER piece (the shorter flange sticks out of the brake). The bend tangent
      // line on the clamped side goes under the nose; the sight line is one inside radius R from it, toward the free side.
      var left, right;
      if (shape === "single") { left = flats[0].flat; right = flats[1].flat; }
      else if (b === 0) { left = flats[0].flat; right = flats[1].flat + BA + flats[2].flat; }
      else { left = flats[0].flat + BA + flats[1].flat; right = flats[2].flat; }
      var auto = left >= right ? "left" : "right";
      var flip = inp["flip" + (b + 1)] === true || inp["flip" + (b + 1)] === "true";
      var clamped = flip ? (auto === "left" ? "right" : "left") : auto;
      var under = clamped === "left" ? start : end;
      var sight = clamped === "left" ? start + R : end - R;
      var nm = names[b];
      bends.push({ n: b + 1, start: start, end: end, sight: sight, underNose: under, clamped: clamped, autoClamped: auto, flipped: flip,
        leftLen: left, rightLen: right,
        clampedName: clamped === "left" ? nm[0] : nm[1], freeName: clamped === "left" ? nm[1] : nm[0],
        sightOutside: sight < start - EPS || sight > end + EPS, sightNote: "" });
      if (b === 0 && nBends === 2) pos = end + flats[1].flat; else pos = end;
    }
    bends.forEach(function (bd) {
      steps.push({ label: "Bend " + bd.n + " lines (from the " + flats[0].label + " edge)", text: "start " + f3(bd.start) + ", end " + f3(bd.start) + " + " + f4(BA) + " = " + f3(bd.end) });
      if (bd.sightOutside) bd.sightNote = "Sight line " + f3(bd.sight) + " is outside the bend area (" + f3(bd.start) + " to " + f3(bd.end) + "). That happens on open angles, where the bend allowance (" + f4(BA) + ") is shorter than the radius (" + f3(R) + "). It is still one radius from the " + f3(bd.underNose) + " bend line on the clamped side, but it lands out on the free side (" + bd.freeName + "), not on the curve. Mark it from the bend line and check it on a scrap bend.";
      steps.push({ label: "Bend " + bd.n + " sight line", text: "Clamp " + bd.clampedName + (bd.flipped ? " (flipped by you)" : " (the larger piece)") + "; " + bd.freeName + " sticks out. The " + f3(bd.underNose) + " bend line is on the clamped side; line the sight line (one R into the bend) up under the nose edge. Sight line = " +
        f3(bd.underNose) + (bd.clamped === "left" ? " + " : " - ") + f3(R) + " = " + f3(bd.sight) + (bd.sightOutside ? " (outside the bend area, see the note)" : "") });
    });

    // ---- both sight lines for each bend, the bend sequence and the troubleshooting note
    // Each bend can be clamped from either side. Left side clamped: sight = start + R. Right side clamped: sight = end - R.
    // Channel: the side toward the web is "web clamped", the side toward the flange is "leg clamped".
    // Single bend: the side with more flat is the "long side", the other is the "short side". Equal flats: "Leg 1 side" / "Leg 2 side".
    var chan = shape === "channel";
    function sideKind(bIdx, side) {
      if (chan) {
        var webSide = bIdx === 0 ? "right" : "left";
        return side === webSide ? "web" : "leg";
      }
      var lf = flats[0].flat, rf = flats[1].flat;
      if (Math.abs(lf - rf) < EPS) return side === "left" ? "leg1" : "leg2";
      return (side === "left") === (lf > rf) ? "long" : "short";
    }
    var KIND_LABEL = { web: "Web clamped", leg: "Leg clamped", long: "Long side clamped", short: "Short side clamped", leg1: "Leg 1 side clamped", leg2: "Leg 2 side clamped" };
    bends.forEach(function (bd, bIdx) {
      bd.options = ["left", "right"].map(function (side) {
        var kind = sideKind(bIdx, side);
        var name = kind === "web" ? "the web" : kind === "leg" ? (bIdx === 0 ? "Flange 1" : "Flange 2") : kind === "long" ? "the long side" : kind === "short" ? "the short side" : kind === "leg1" ? "Leg 1" : "Leg 2";
        var sight = side === "left" ? bd.start + R : bd.end - R;
        return { side: side, kind: kind, label: KIND_LABEL[kind] + (bd.autoClamped !== side ? " (flipped)" : ""), name: name, sight: sight, underNose: side === "left" ? bd.start : bd.end,
          current: bd.clamped === side, flipped: bd.autoClamped !== side, sightOutside: sight < bd.start - EPS || sight > bd.end + EPS };
      });
      bd.currentOption = bd.options.filter(function (o) { return o.current; })[0];
      bd.otherOption = bd.options.filter(function (o) { return !o.current; })[0];
    });
    var symmetric = chan && Math.abs(flats[0].flat - flats[2].flat) < 1e-6;
    var allWeb = bends.every(function (bd) { return bd.currentOption.kind === "web"; });
    var seqSteps = [];
    seqSteps.push({ title: "Mark the flat blank first", text: "Before you bend anything, mark every bend line and both sight lines for each bend on the flat blank. Measure from the " + (chan ? "Flange 1" : "Leg 1") + " edge." +
      (chan ? " Lines marked on the flat stay good after bend 1, because the web doesn't move." : "") });
    bends.forEach(function (bd) {
      var cur = bd.currentOption, other = bd.otherOption;
      var t = "Clamp " + cur.name + " (" + cur.label.toLowerCase().replace(" (flipped)", "") + (bd.flipped ? ", you flipped it" : "") + "). Line up sight line " + f3(bd.sight) + " under the nose edge.";
      t += " If you clamp " + other.name + " instead (" + other.label.toLowerCase().replace(" (flipped)", "") + "), use sight line " + f3(other.sight) + ".";
      if (cur.sightOutside) t += " Note: sight line " + f3(bd.sight) + " is outside the bend area (see the warning).";
      seqSteps.push({ title: "Bend " + bd.n + (chan ? (bd.n === 1 ? " (Flange 1)" : " (Flange 2)") : ""), text: t, bend: bd.n });
    });
    if (chan && symmetric) seqSteps.push({ title: "Order", text: "This U is symmetric, so either leg can go first." + (allWeb ? " Keep the web under the clamp both times, with the formed leg standing up behind the nose." : "") });
    var rTxt = Math.abs(R - 0.125) < 1e-9 ? "1/8 (0.125)" : t4(R);
    var angTxt = Math.abs(A - 90) < 1e-9 ? "90\u00b0" : f3(A) + "\u00b0";
    var trouble = [];
    trouble.push("If both legs are off by the same amount: check that the brake nose radius really is " + rTxt + ", the R entered here. Check that the legs were measured " + (conv === "inside" ? "inside (your setting)" : "outside") + ". Allow for springback: bend slightly past " + angTxt + ".");
    trouble.push(chan
      ? "If only the second leg is off: the part was clamped on the opposite side from the sight line you used. Check which sight line goes with the side you clamped."
      : "If the bend is off: check whether the part was clamped on the opposite side from the sight line you used. The two sight lines for this bend are " + f3(bends[0].options[0].sight) + " and " + f3(bends[0].options[1].sight) + ".");

    // sanity (90 deg only): the flat blank must be shorter than the sum of the mold-line (outside) dimensions.
    // Inside heights are converted first: +T on each outside face, so the check stays valid for tight radii.
    if (A === 90) {
      var insideHts = conv === "inside";
      var ml = (shape === "single") ? d1 + d2 : d1 + d2 + webDim;
      if (insideHts) ml += (shape === "single") ? 2 * T : 4 * T;
      steps.push({ label: "Sanity check", text: "flat length " + f3(total) + " should be less than the mold-line (outside) total " + f3(ml) + (insideHts ? " (your inside heights plus T on each outside face)" : "") + (total < ml ? " - OK" : " - CHECK YOUR NUMBERS") });
    }

    // ---- warnings
    flats.forEach(function (f) {
      if (f.flat < SHORT_FLAT - EPS) {
        warnings.push(f.key === "web" ? SHORT_MSG.replace("Short flange", "Short web") + " (" + fShort(f.flat) + ")" : SHORT_MSG + " (" + f.label + " flat is " + fShort(f.flat) + ")");
      }
    });
    var hint = minRadiusHint(alloy, T);
    if (hint && hint.lowR > EPS && R < hint.lowR - EPS) {
      warnings.push("Inside radius " + f3(R) + " is below the " + alloy + " minimum recommended for " + f3(T) + " sheet (AC 43.13-1B Table 4-6: about " + f3(hint.lowR) + " or more). The metal may crack. Check your drawing or manufacturer's chart." + (hint.belowTable ? " (This sheet is thinner than the table's .016 column, so the .016 column's multiples were used.)" : ""));
    }
    if (existingR !== null && R + T < existingR - EPS) {
      warnings.push("Corners will hit the radius: the new part's outside corner radius (R + T = " + f3(R + T) + ") is tighter than the existing channel's inside corner radius (" + f3(existingR) + "), so the part won't seat. Try R of " + f3(Math.max(0, existingR - T)) + " or more (existing radius - T).");
    }
    if (fitForcedOutside) notes.push("Fit-inside mode always uses Outside leg heights, so Inside was ignored. (Inside would count the thickness twice.)");
    if (A !== 90 && shape === "single") notes.push("Bend angle " + f3(A) + "\u00b0 (included angle between legs " + f3(180 - A) + "\u00b0).");

    var out = { ok: true, mode: mode, fitBy: fitBy, shape: shape, convention: conv, alloy: alloy, method: method,
      T: T, R: R, A: A, tanHalf: th, SB: SB, SBin: SBin, BA: BA, K: K,
      equivK: T > 0 ? ((0.01743 * R + 0.0078 * T) * (180 / Math.PI) - R) / T : null,
      flats: flats, total: total, bends: bends, webWidth: webWidth, existingR: existingR, sequence: seqSteps, troubleshoot: trouble, symmetric: symmetric,
      minHint: hint, minHintText: minRadiusText(hint),
      warnings: warnings, notes: notes, steps: steps, errors: [] };
    // never let a NaN/Infinity reach the screen
    var nums = [out.T, out.R, out.A, out.SB, out.SBin, out.BA, out.total];
    flats.forEach(function (f) { nums.push(f.flat); });
    bends.forEach(function (bd) { nums.push(bd.start, bd.end, bd.sight); });
    for (var i = 0; i < nums.length; i++) {
      if (typeof nums[i] !== "number" || !isFinite(nums[i])) return { ok: false, errors: [{ field: "", msg: "Those numbers don't work out to a real answer. Check the entries." }], warnings: [], notes: [], steps: [] };
    }
    return out;
  }


  // Die compensation: the brake nose radius is fixed, so a bigger inside radius is made by
  // shimming (stacking stock) over the nose. Required inside R = target (minus T if the target is
  // an OUTSIDE radius); shim = required inside R - die R.
  var GAUGES = [0.025, 0.032, 0.040, 0.050, 0.071];
  function dieComp(inp) {
    inp = inp || {};
    var errors = [], warnings = [], steps = [];
    var type = inp.dieTarget === "inside" ? "inside" : "outside";
    function get(key, label, zeroOk) {
      var raw = inp[key], v = toNum(raw);
      if (isNaN(v)) { errors.push({ field: key, msg: (raw === "" || raw === null || raw === undefined) ? "Enter " + label + "." : "That isn't a number. Enter " + label + " like .125 or 1/8." }); return null; }
      if (v < 0 || (v === 0 && !zeroOk)) { errors.push({ field: key, msg: label.charAt(0).toUpperCase() + label.slice(1) + (v < 0 ? " can't be negative." : " can't be zero.") }); return null; }
      if (v > 10) { errors.push({ field: key, msg: label.charAt(0).toUpperCase() + label.slice(1) + " of " + v + " looks too big. This works in inches." }); return null; }
      return v;
    }
    var target = get("dieTargetR", "the target radius", true);
    var dieR = get("dieR", "the die (brake nose) radius", true);
    var T = type === "outside" ? get("T", "the material thickness") : toNum(inp.T);
    if (errors.length) return { ok: false, errors: errors, warnings: [], steps: [] };
    var required = type === "outside" ? target - T : target;
    if (required < -EPS) return { ok: false, errors: [{ field: "dieTargetR", msg: "An outside radius of " + f3(target) + " is smaller than the thickness " + f3(T) + ", so the inside radius would be negative. Pick a bigger target." }], warnings: [], steps: [] };
    if (required < 0) required = 0;
    steps.push({ label: "Required inside R", text: type === "outside"
      ? "required inside R = target outside R - T = " + t4(target) + " - " + t4(T) + " = " + t4(required)
      : "required inside R = target inside R = " + t4(required) });
    var shim = required - dieR;
    steps.push({ label: "Shim", text: "shim = required inside R - die R = " + t4(required) + " - " + t4(dieR) + " = " + t4(shim) });
    var suggestion = null;
    if (shim < -EPS) {
      warnings.push("Die radius is already bigger than needed. You can't shim down, so use a smaller nose.");
    } else if (shim > EPS) {
      // No shim is a choice too: pick whichever is closer to the needed shim, no shim (0) or the smallest stock (.025).
      // Under .0125, no shim is closer. At exactly .0125 it is a tie, and the tie goes to the .025 stock.
      if (shim < 0.0125 - 1e-9) {
        suggestion = { noShim: true, gauge: 0, resultingR: dieR, offBy: shim, useScrap: false, scrapT: null, scrapResultingR: null, tooThick: false,
          message: "No shim needed: the die is within .0125 of the target. Or use tape or foil.",
          offText: "No shim leaves you " + t4(shim) + " under the target radius." };
        steps.push({ label: "No shim", text: "needed shim " + t4(shim) + " is under .0125, closer to no shim than to .025 stock. " + suggestion.offText });
      } else {
      var best = GAUGES[0];
      GAUGES.forEach(function (g) { if (Math.abs(g - shim) < Math.abs(best - shim) - 1e-12) best = g; });
      var resulting = dieR + best;
      var tNum = toNum(inp.T);
      var scrap = tNum > 0 && Math.abs(tNum - shim) <= 0.005;
      suggestion = { gauge: best, resultingR: resulting, useScrap: scrap, scrapT: scrap ? tNum : null, scrapResultingR: scrap ? dieR + tNum : null, tooThick: shim > 0.071 * 1.5 };
      steps.push({ label: "Stack stock", text: "nearest quick-pick gauge to " + t4(shim) + " is " + fmt(best, 3) + "; inside R = die + gauge = " + t4(dieR) + " + " + fmt(best, 3) + " = " + t4(resulting) });
      }
    }
    return { ok: true, type: type, target: target, dieR: dieR, T: T, requiredR: required, shim: shim, suggestion: suggestion, warnings: warnings, steps: steps, errors: [] };
  }

  return { dieComp: dieComp, GAUGES: GAUGES, compute: compute, toNum: toNum, f3: f3, f4: f4, minRadiusHint: minRadiusHint, minRadiusText: minRadiusText,
    tanHalf: tanHalf, ALLOYS: ALLOYS, TABLE: TABLE, TABLE_COLS: TABLE_COLS, SHORT_FLAT: SHORT_FLAT, SHORT_MSG: SHORT_MSG, SHORTHAND_NOTE: SHORTHAND_NOTE,
    DEFAULTS: { mode: "standalone", fitBy: "radius", shape: "single", T: "0.032", R: "0.125", angle: "90", angleMeaning: "bend", legConvention: "outside",
      alloy: "2024-T3", method: "ac", K: "0.445", customBA: "", leg1: "1.5", leg2: "1", flange1: "0.73", flange2: "0.25", web: "1.5",
      outerR: "0.95", outerT: "0.032", fitWidth: "0.95", existingR: "", dieTarget: "", dieTargetR: "0.125", dieR: "0.0625" } };
});
