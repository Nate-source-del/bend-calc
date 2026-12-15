// Unit tests for bend.js. Run: node test.mjs
// Every expected number below is worked by hand in the comment above it.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const B = require("./bend.js");
const { compute, f3, f4, dieComp } = B;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) pass++; else { fail++; console.log("FAIL:", name, extra === undefined ? "" : extra); }
}
function eq(actual, expected, name, tol = 5e-4) {
  ok(typeof actual === "number" && Math.abs(actual - expected) <= tol, name, "got " + actual + " want " + expected);
}
function eqs(actual, expected, name) { ok(actual === expected, name, "got '" + actual + "' want '" + expected + "'"); }
function clean(res, name) { const s = JSON.stringify(res); ok(!/NaN|Infinity/.test(s), name + " has no NaN/Infinity", s.slice(0, 160)); }
const base = (o) => Object.assign({}, B.DEFAULTS, o);

// ---- 1. FAA AMT Airframe Handbook ch.4 U-channel: 0.040 2024-T3, R=0.16, mold lines 1 / 2 / 1, two 90 deg bends
// SB = 1*(0.16+0.040) = 0.200. Flats: 1-0.2=0.8; 2-2*0.2=1.6; 0.8.
// BA = (0.01743*0.16 + 0.0078*0.040)*90 = (0.0027888+0.000312)*90 = 0.0031008*90 = 0.279072 (handbook prints 0.27)
// Total = 0.8+1.6+0.8 + 2*0.279072 = 3.2 + 0.558144 = 3.758144 (handbook prints 3.74 because it rounds BA to 0.27 first)
{
  const r = compute(base({ shape: "channel", T: "0.040", R: "0.16", flange1: "1", web: "2", flange2: "1" }));
  ok(r.ok, "handbook channel ok");
  eq(r.SB, 0.2, "handbook SB");
  eq(r.flats[0].flat, 0.8, "handbook flat1"); eq(r.flats[1].flat, 1.6, "handbook web"); eq(r.flats[2].flat, 0.8, "handbook flat3");
  eq(r.BA, 0.279072, "handbook BA", 1e-6);
  eq(r.total, 3.758144, "handbook total", 1e-6);
  ok(Math.abs(r.total - 3.74) < 0.02, "handbook total within 0.02 of printed 3.74 (printed rounds BA to .27)");
  ok(r.total < 4, "total < mold-line total (handbook sanity)");
}

// ---- 2. Single bend, standalone: T=0.032, R=0.125, 90 deg, outside legs 1.5 and 1.0
// SB = 0.125+0.032 = 0.157; flats 1.5-0.157 = 1.343 and 1.0-0.157 = 0.843
// BA = (0.01743*0.125 + 0.0078*0.032)*90 = (0.00217875+0.0002496)*90 = 0.00242835*90 = 0.2185515
// total = 1.343+0.843+0.2185515 = 2.4045515. Bend lines: 1.343 to 1.5615515. Sight line = 1.343 + 0.125 = 1.468.
{
  const r = compute(base({ leg1: "1.5", leg2: "1" }));
  ok(r.ok, "single ok");
  eq(r.SB, 0.157, "single SB"); eq(r.BA, 0.2185515, "single BA", 1e-6);
  eq(r.flats[0].flat, 1.343, "single flat1"); eq(r.flats[1].flat, 0.843, "single flat2");
  eq(r.total, 2.4045515, "single total", 1e-6);
  eq(r.bends[0].start, 1.343, "single bend start"); eq(r.bends[0].end, 1.5615515, "single bend end", 1e-6);
  eq(r.bends[0].sight, 1.468, "sight line = start + R");
  eqs(r.convention, "outside", "outside is the default leg convention");
}

// ---- 3. Same part with INSIDE legs 1.5 and 1.0: inside setback = R*tan45 = 0.125
// flats 1.375 and 0.875; total = 2.25 + 0.2185515 = 2.4685515
{
  const r = compute(base({ leg1: "1.5", leg2: "1", legConvention: "inside" }));
  eq(r.flats[0].flat, 1.375, "inside flat1"); eq(r.flats[1].flat, 0.875, "inside flat2"); eq(r.total, 2.4685515, "inside total", 1e-6);
  eq(r.SBin, 0.125, "inside setback at 90 = R");
}

// ---- 4. Angles other than 90 (AC 43.13-1B para 4-56, Table 4-7)
// 45 deg bend (open angle 135), 0.064, R=0.25: K = tan(22.5) = 0.41421; SB = 0.41421*(0.25+0.064) = 0.41421*0.314 = 0.13006 (AC prints 0.130)
// 135 deg bend (closed angle 45): K = tan(67.5) = 2.4142; SB = 2.4142*0.314 = 0.75806 (AC prints 0.758)
// BA at 135 = (0.01743*0.25+0.0078*0.064)*135 = (0.0043575+0.0004992)*135 = 0.0048567*135 = 0.655655
// inside setback at 45 = R*tan(22.5) = 0.25*0.41421 = 0.10355
{
  const a = compute(base({ T: "0.064", R: "0.25", angle: "45", leg1: "2", leg2: "2" }));
  eq(a.SB, 0.13006, "45deg SB", 2e-5); eq(a.tanHalf, 0.41421, "45deg K", 1e-5); eq(a.SBin, 0.10355, "45deg inside setback", 1e-4);
  const b = compute(base({ T: "0.064", R: "0.25", angle: "135", leg1: "3", leg2: "3" }));
  eq(b.SB, 0.75806, "135deg SB", 2e-5); eq(b.tanHalf, 2.4142, "135deg K", 1e-4); eq(b.BA, 0.655655, "135deg BA", 1e-5);
  const c = compute(base({ T: "0.064", R: "0.25", angle: "45", angleMeaning: "included", leg1: "3", leg2: "3" }));
  eq(c.A, 135, "included 45 -> bend 135"); eq(c.SB, b.SB, "included SB same", 1e-9);
  const d = compute(base({ angle: "120", angleMeaning: "included", leg1: "2", leg2: "2" }));
  eq(d.A, 60, "included 120 -> bend 60"); eq(d.tanHalf, 0.57735, "60deg K", 1e-5);
}

// ---- 5. K-factor and custom BA
// K=0.445: BA = (pi/180)*90*(0.125+0.445*0.032) = 1.570796*(0.125+0.01424) = 1.570796*0.13924 = 0.218716
{
  const r = compute(base({ method: "k", K: "0.445" }));
  eq(r.BA, 0.218716, "K-factor BA", 2e-6);
  ok(Math.abs(r.BA - compute(base({})).BA) < 0.0005, "K=0.445 agrees with AC formula within 0.0005");
  const c = compute(base({ method: "ba", customBA: "0.25" }));
  eq(c.BA, 0.25, "custom BA"); eq(c.total, 1.343 + 0.843 + 0.25, "custom BA total", 1e-9);
  ok(!compute(base({ method: "k", K: "" })).ok, "blank K is a friendly error");
}

// ---- 6. ACCEPTANCE CASE 1 (Nate/Atlas): fit inside, BY WIDTH. Existing channel inside width 0.95, T 0.032, R 0.125,
// two 90 bends, OUTSIDE heights 0.73 (tall) and 0.25 (short).
// SB = 0.125+0.032 = 0.157.  BA = 0.2185515 (shows 0.2186).
// flat1 = 0.73-0.157 = 0.573; web = 0.95-2*0.157 = 0.636; flat2 = 0.25-0.157 = 0.093
// total = 0.573+0.636+0.093 + 2*0.2185515 = 1.302 + 0.437103 = 1.739103
// bend 1: 0.573 -> 0.7915515 ; bend 2: 0.7915515+0.636 = 1.4275515 -> 1.646103
const ACC = { mode: "fit", fitBy: "width", fitWidth: "0.95", T: "0.032", R: "0.125", flange1: "0.73", flange2: "0.25", legConvention: "outside" };
{
  const r = compute(base(ACC));
  ok(r.ok, "acceptance 1 ok");
  eqs(f3(r.SB), "0.157", "acc1 SB"); eqs(f4(r.BA), "0.2186", "acc1 BA");
  eqs(f3(r.flats[0].flat), "0.573", "acc1 tall flat"); eqs(f3(r.flats[1].flat), "0.636", "acc1 web"); eqs(f3(r.flats[2].flat), "0.093", "acc1 short flat");
  eqs(f3(r.total), "1.739", "acc1 total");
  eqs(f3(r.bends[0].start), "0.573", "acc1 b1 start"); eqs(f3(r.bends[0].end), "0.792", "acc1 b1 end");
  eqs(f3(r.bends[1].start), "1.428", "acc1 b2 start"); eqs(f3(r.bends[1].end), "1.646", "acc1 b2 end");
  eqs(f3(r.webWidth.outside), "0.950", "acc1 new OD width"); eqs(f3(r.webWidth.inside), "0.886", "acc1 new ID width");
  const shorts = r.warnings.filter((w) => /^Short/.test(w));
  ok(shorts.length === 1 && shorts[0].startsWith("Short flange, may be hard to hold in the brake. Consider trimming after forming."), "acc1 short-flange warning fires on the 0.093 flat only", JSON.stringify(shorts));
  // INSIDE heights are ignored in fit mode (they would count T twice): see section 13c
}

// ---- 6b. ACCEPTANCE CASE 2 (die-compensated radius): R = 0.093, T 0.032, width-based, outside width 0.95, outside legs 0.73 / 0.25
// SB = 0.093+0.032 = 0.125. BA = (0.01743*0.093 + 0.0078*0.032)*90 = (0.00162099+0.0002496)*90 = 0.00187059*90 = 0.1683531 (shows 0.1684)
// flats: 0.73-0.125 = 0.605; web = 0.95-0.25 = 0.700; 0.25-0.125 = 0.125
// total = 0.605+0.7+0.125 + 2*0.1683531 = 1.43 + 0.3367062 = 1.7667062 (shows 1.767)
// bend 1: 0.605 -> 0.7733531 ; bend 2: 0.7733531+0.7 = 1.4733531 -> 1.6417062? (1.4733531+0.1683531 = 1.6417062)
{
  const r = compute(base(Object.assign({}, ACC, { R: "0.093" })));
  ok(r.ok, "acceptance 2 ok");
  eqs(f3(r.SB), "0.125", "acc2 SB"); eqs(f4(r.BA), "0.1684", "acc2 BA");
  eqs(f3(r.flats[0].flat), "0.605", "acc2 flat1"); eqs(f3(r.flats[1].flat), "0.700", "acc2 web"); eqs(f3(r.flats[2].flat), "0.125", "acc2 flat2");
  eqs(f3(r.total), "1.767", "acc2 total");
  eqs(f3(r.bends[0].start), "0.605", "acc2 b1 start"); eqs(f3(r.bends[0].end), "0.773", "acc2 b1 end");
  eqs(f3(r.bends[1].start), "1.473", "acc2 b2 start"); eqs(f3(r.bends[1].end), "1.642", "acc2 b2 end");
  ok(r.warnings.some((w) => /^Short flange/.test(w)), "acc2 short-flange warning fires on the 0.125 flat");
}

// ---- 7. Fit inside, BY RADIUS
// Case A: existing inside radius 0.95, new T 0.032 -> R = 0.918. SB = 0.918+0.032 = 0.950.
// BA = (0.01743*0.918+0.0078*0.032)*90 = (0.01600074+0.0002496)*90 = 0.01625034*90 = 1.4625306 (shows 1.463)
{
  const r = compute(base({ mode: "fit", fitBy: "radius", shape: "channel", outerR: "0.95", outerT: "0.032", T: "0.032", flange1: "1.5", flange2: "1.5", web: "3" }));
  ok(r.ok, "case A ok");
  eqs(f3(r.R), "0.918", "A R"); eqs(f3(r.BA), "1.463", "A BA (3 dec)"); eqs(f4(r.BA), "1.4625", "A BA (screen, 4 dec)"); eqs(f3(r.SB), "0.950", "A SB");
  // flats 1.5-0.95 = 0.55; web 3-1.9 = 1.1; total = 0.55+1.1+0.55 + 2*1.4625306 = 2.2 + 2.9250612 = 5.1250612
  eq(r.total, 5.1250612, "A total", 1e-6);
  ok(r.notes.includes(B.SHORTHAND_NOTE), "A shows the same-gauge shorthand note");
}
// equal gauge: existing inside radius 0.1875, both 0.032 -> R = 0.1555 (subtracting either thickness gives the same)
{
  const r = compute(base({ mode: "fit", fitBy: "radius", outerR: "0.1875", outerT: "0.032", T: "0.032", leg1: "1", leg2: "1" }));
  eq(r.R, 0.1555, "equal gauge R", 1e-9);
  ok(!r.notes.some((n) => /different gauges/.test(n)), "equal gauge: no different-gauge note");
}
// different gauge: existing 0.063 thick, inside radius 0.1875, new part 0.032 -> R = 0.1875-0.032 = 0.1555 (NOT 0.1875-0.063 = 0.1245)
{
  const r = compute(base({ mode: "fit", fitBy: "radius", outerR: "0.1875", outerT: "0.063", T: "0.032", leg1: "1", leg2: "1" }));
  eq(r.R, 0.1555, "different gauge uses NEW part thickness", 1e-9);
  ok(r.notes.some((n) => /different gauges/.test(n) && n.includes("0.124")), "different-gauge note shows the wrong shorthand value 0.124");
}
// <= 0: outer radius 0.032 with T 0.032 -> R = 0 (sharp): computes with a warning. Outer 0.020 -> R = -0.012: blocked with a friendly message.
{
  const z = compute(base({ mode: "fit", fitBy: "radius", outerR: "0.032", outerT: "0.032", T: "0.032", leg1: "1", leg2: "1" }));
  ok(z.ok && z.R === 0 && z.warnings.some((w) => /sharp bend/.test(w)), "R = 0 warns sharp bend", JSON.stringify(z.warnings));
  eq(z.BA, 0.0078 * 0.032 * 90, "R=0 BA", 1e-9); eq(z.SB, 0.032, "R=0 SB = T", 1e-9);
  const n = compute(base({ mode: "fit", fitBy: "radius", outerR: "0.020", T: "0.032", leg1: "1", leg2: "1" }));
  ok(!n.ok && /Too tight to nest/.test(n.errors[0].msg), "negative R is blocked with a plain message", JSON.stringify(n.errors));
}

// ---- 8. Fit by width: existing corner radius warning
// R=0.125, T=0.032 -> new outside radius 0.157. Existing inside corner 0.2 -> 0.157 < 0.2 -> warn, suggest R >= 0.2-0.032 = 0.168
{
  const w = compute(base(Object.assign({}, ACC, { existingR: "0.2" })));
  ok(w.warnings.some((x) => /won't seat/.test(x) && x.includes("0.168")), "corner radius warning with 0.168 suggestion", JSON.stringify(w.warnings));
  const n = compute(base(Object.assign({}, ACC, { existingR: "0.1" })));
  ok(!n.warnings.some((x) => /won't seat/.test(x)), "no corner warning when new part's outside radius is bigger");
}

// ---- 9. Minimum radius hint (AC 43.13-1B Table 4-6)
// 2024-T3 at 0.032 column: 2t-4t = 0.064-0.128. At 0.064: 3t-5t = 0.192-0.320.
// 2024-T3 at 0.040: blend 25% of the way from .032 to .064: low 2+0.25*(3-2)=2.25t = 0.090, high 4+0.25*(5-4)=4.25t = 0.170
{
  const h1 = B.minRadiusHint("2024-T3", 0.032); eq(h1.lowR, 0.064, "2024 .032 low"); eq(h1.highR, 0.128, "2024 .032 high");
  const h2 = B.minRadiusHint("2024-T3", 0.064); eq(h2.lowR, 0.192, "2024 .064 low"); eq(h2.highR, 0.32, "2024 .064 high");
  const h3 = B.minRadiusHint("2024-T3", 0.040); eq(h3.lowR, 0.09, "2024 .040 low"); eq(h3.highR, 0.17, "2024 .040 high");
  const h4 = B.minRadiusHint("5052-H32", 0.032); eq(h4.highR, 0, "5052-H32 .032 no minimum");
  ok(B.minRadiusHint("steel", 0.032) === null, "steel: no table, no hint");
  ok(B.minRadiusHint("2024-T3", 0.4) === null, "thicker than the table: no hint");
  const w = compute(base({ alloy: "7075-T6", R: "0.05", leg1: "1", leg2: "1" }));
  ok(w.warnings.some((x) => /below the 7075-T6 minimum/.test(x)), "below-min-radius warning");
  const q = compute(base({ alloy: "steel", R: "0.01", leg1: "1", leg2: "1" }));
  ok(!q.warnings.some((x) => /minimum/.test(x)), "steel never warns from the table");
}

// ---- 10. Die compensation
// Nate's case: target OUTSIDE 0.125, T 0.032, die 0.0625 -> required inside R = 0.125-0.032 = 0.093; shim = 0.093-0.0625 = 0.0305
// nearest quick-pick gauge to 0.0305 is 0.032; inside R = 0.0625+0.032 = 0.0945; |T - shim| = 0.0015 -> "use a scrap of the same material"
{
  const d = dieComp({ dieTarget: "outside", dieTargetR: "0.125", dieR: "0.0625", T: "0.032" });
  ok(d.ok, "die ok"); eq(d.requiredR, 0.093, "die required inside R", 1e-9); eq(d.shim, 0.0305, "die shim", 1e-9);
  eq(d.suggestion.gauge, 0.032, "die nearest gauge"); eq(d.suggestion.resultingR, 0.0945, "die resulting R", 1e-9);
  ok(d.suggestion.useScrap, "die: T ~ shim -> use a scrap of the same material");
  // inside target 0.125 with die 0.0625 -> required 0.125, shim 0.0625 -> nearest gauge 0.071 (|0.0625-0.071|=0.0085 vs |0.0625-0.050|=0.0125) -> inside 0.1335; T 0.032 is not near -> no scrap
  const e = dieComp({ dieTarget: "inside", dieTargetR: "0.125", dieR: "0.0625", T: "0.032" });
  eq(e.requiredR, 0.125, "die inside target"); eq(e.shim, 0.0625, "die inside shim", 1e-9); eq(e.suggestion.gauge, 0.071, "die inside nearest gauge"); eq(e.suggestion.resultingR, 0.1335, "die inside resulting R", 1e-9);
  ok(!e.suggestion.useScrap, "no scrap hint when T far from shim");
  // negative shim: die 0.125 bigger than required 0.093
  const n = dieComp({ dieTarget: "outside", dieTargetR: "0.125", dieR: "0.125", T: "0.032" });
  ok(n.ok && n.shim < 0 && n.warnings[0] === "Die radius is already bigger than needed. You can't shim down, so use a smaller nose.", "negative shim warning text");
  ok(n.suggestion === null, "no stacking suggestion for negative shim");
  ok(!dieComp({ dieTarget: "outside", dieTargetR: "0.02", dieR: "0.0625", T: "0.032" }).ok, "outside target smaller than T is blocked");
  ok(!dieComp({ dieTarget: "outside", dieTargetR: "", dieR: "0.0625", T: "0.032" }).ok, "blank target is a friendly error");
  clean(d, "die result");
}


// ---- 13. SIGHT LINES. Rule: clamp the LARGER piece (shorter flange sticks out); the bend tangent line on the clamped side goes
// under the nose; sight line = that line moved one inside radius R toward the free side (into the bend allowance).
// R=0.093 case: bend 1 left piece = flange1 0.605, right piece = 0.700+0.1684+0.125 = 0.993 -> clamp right, end line 0.7733531 under nose,
//   sight = 0.7733531 - 0.093 = 0.6803531 (0.680). Bend 2 left = 0.605+0.1683531+0.7 = 1.4733531 vs right 0.125 -> clamp left,
//   start line 1.4733531 under nose, sight = 1.4733531 + 0.093 = 1.5663531 (1.566).
{
  const r = compute(base(Object.assign({}, ACC, { R: "0.093" })));
  eqs(r.bends[0].clamped, "right", "R.093 bend1 clamps the web side"); eqs(f3(r.bends[0].underNose), "0.773", "R.093 bend1 line under nose");
  eqs(f3(r.bends[0].sight), "0.680", "R.093 bend1 sight");
  eqs(r.bends[1].clamped, "left", "R.093 bend2 clamps the long side"); eqs(f3(r.bends[1].underNose), "1.473", "R.093 bend2 line under nose");
  eqs(f3(r.bends[1].sight), "1.566", "R.093 bend2 sight");
  // flip bend 1: clamp left (the tall flange), start line 0.605 under nose, sight = 0.605 + 0.093 = 0.698
  const f = compute(base(Object.assign({}, ACC, { R: "0.093", flip1: true })));
  eqs(f.bends[0].clamped, "left", "flip bend1"); eqs(f3(f.bends[0].sight), "0.698", "flipped bend1 sight"); eqs(f3(f.bends[1].sight), "1.566", "bend 2 unaffected by flip 1");
  // R=0.125 case: bend 1 clamp right, end line 0.7915515 - 0.125 = 0.6665515 (0.667); bend 2 clamp left, start 1.4275515 + 0.125 = 1.5525515 (1.553)
  const g = compute(base(ACC));
  eqs(f3(g.bends[0].sight), "0.667", "R.125 bend1 sight"); eqs(f3(g.bends[1].sight), "1.553", "R.125 bend2 sight");
  // single bend: longer leg gets clamped. legs 1.5 / 1.0 -> leg 1 clamped -> start line 1.343 + R 0.125 = 1.468; flip -> end 1.5615515 - 0.125 = 1.4365515
  const s1 = compute(base({ leg1: "1.5", leg2: "1" }));
  eqs(s1.bends[0].clamped, "left", "single: longer leg clamped"); eqs(f3(s1.bends[0].sight), "1.468", "single sight");
  const s2 = compute(base({ leg1: "1.5", leg2: "1", flip1: true }));
  eqs(f3(s2.bends[0].sight), "1.437", "single flipped sight");
  const s3 = compute(base({ leg1: "1", leg2: "1.5" }));
  eqs(s3.bends[0].clamped, "right", "single: leg 2 longer -> clamp right"); // flats 0.843 / 1.343, end line = 0.843+0.2185515 = 1.0615515, sight = 1.0615515 - 0.125 = 0.9365515
  eqs(f3(s3.bends[0].sight), "0.937", "single right-clamped sight");
}

// ---- 11. Edge cases: friendly messages, never NaN
{
  const bad = (o, rx, name) => { const r = compute(base(o)); ok(!r.ok && r.errors.length > 0 && rx.test(r.errors.map((e) => e.msg).join(" ")), name, JSON.stringify(r.errors)); clean(r, name); };
  bad({ T: "" }, /Enter the material thickness/, "blank thickness");
  bad({ T: "0" }, /can't be zero/, "zero thickness");
  bad({ T: "-0.032" }, /can't be negative/, "negative thickness");
  bad({ T: "abc" }, /isn't a number/, "text thickness");
  bad({ T: "50" }, /too big/, "absurd thickness");
  bad({ R: "-1" }, /can't be negative/, "negative radius");
  bad({ R: "9999" }, /too big/, "absurd radius");
  bad({ angle: "180" }, /hem/, "180 bend");
  bad({ angle: "180", angleMeaning: "included" }, /no bend/, "180 included");
  bad({ angle: "0" }, /no bend/, "0 angle");
  bad({ angle: "-5" }, /negative/, "negative angle");
  bad({ angle: "179" }, /175/, "179 bend");
  bad({ angle: "1e9" }, /isn't|hem|180/, "absurd angle");
  bad({ leg1: "0.1", R: "0.5" }, /no flat left/, "leg shorter than setback");
  bad({ leg1: "" }, /Enter Leg 1/, "blank leg");
  bad({ leg2: "1e9" }, /isn't a number|too big/, "absurd leg");
  const z = compute(base({ R: "0", leg1: "1", leg2: "1" }));
  ok(z.ok, "R = 0 works"); eq(z.SB, 0.032, "R=0 SB=T"); clean(z, "R=0");
  const big = compute(base({ angle: "175", leg1: "5", leg2: "5" }));
  ok(big.ok, "175 bend works"); clean(big, "175");
  // fuzz: nothing ever prints NaN/Infinity
  const junk = ["", " ", "abc", "-1", "0", "1e309", "Infinity", "NaN", "1/0", "0.0000001", "1e-9", "99999999", "--5", "1/", "1 1/2", ".5", "5."];
  let n = 0;
  for (const a of junk) for (const b2 of junk) {
    for (const mode of [{}, { shape: "channel" }, { mode: "fit", fitBy: "width" }, { mode: "fit", fitBy: "radius" }]) {
      const r = compute(base(Object.assign({ T: a, R: b2, leg1: b2, flange1: a, web: b2, fitWidth: b2, outerR: a, angle: a }, mode)));
      const s = JSON.stringify(r); n++;
      if (/NaN|Infinity/.test(s)) { ok(false, "fuzz NaN", s.slice(0, 200)); }
    }
  }
  ok(n > 1000, "fuzz ran " + n + " combinations");
}

// ---- 12. Number parsing: fractions shop guys type
{
  eq(B.toNum("1/8"), 0.125, "1/8", 1e-12); eq(B.toNum("1 1/2"), 1.5, "1 1/2", 1e-12); eq(B.toNum(".125"), 0.125, ".125", 1e-12);
  eq(B.toNum("0.5\""), 0.5, "inch mark", 1e-12); ok(Number.isNaN(B.toNum("1/0")), "1/0 is NaN (caught upstream)"); ok(Number.isNaN(B.toNum("")), "blank is NaN");
}

// ---- 13. Kernel review fixes (Dec 10)
// 13a. Open angles: the sight line (one R from the clamped bend line) can fall OUTSIDE the bend area when BA < R.
// 20 deg, T .032, R .5, legs 3 / 1: SB = tan(10)*(0.532) = 0.17633*0.532 = 0.09381; flat1 = 3-0.09381 = 2.90619.
//   BA = (0.01743*0.5 + 0.0078*0.032)*20 = (0.008715+0.0002496)*20 = 0.179292. Bend 2.906 to 3.085. Sight = 2.90619+0.5 = 3.40619 (> end, so outside).
// 45 deg, T .064, R .25, legs 2 / 1: SB = 0.41421*0.314 = 0.13006; flat1 = 1.86994; BA = 0.0048567*45 = 0.218552. Bend 1.870 to 2.088. Sight = 2.11994 (> end).
{
  const a = compute(base({ angle: "20", T: "0.032", R: "0.5", leg1: "3", leg2: "1" }));
  const b = a.bends[0];
  eqs(f3(b.start), "2.906", "open 20: start"); eqs(f3(b.end), "3.085", "open 20: end"); eqs(f3(b.sight), "3.406", "open 20: sight");
  ok(b.sightOutside === true, "open 20: sight line flagged outside the bend area");
  ok(/outside the bend area/.test(b.sightNote) && /3\.406/.test(b.sightNote) && /2\.906 to 3\.085/.test(b.sightNote), "open 20: note names the numbers", b.sightNote);
  ok(/outside the bend area/.test(a.steps.filter((s) => /sight line/.test(s.label))[0].text), "open 20: math step says outside the bend area");
  const c = compute(base({ angle: "45", T: "0.064", R: "0.25", leg1: "2", leg2: "1" }));
  const d = c.bends[0];
  eqs(f3(d.start), "1.870", "open 45: start"); eqs(f3(d.end), "2.088", "open 45: end"); eqs(f3(d.sight), "2.120", "open 45: sight");
  ok(d.sightOutside === true, "open 45: flagged");
  // clamped on the right: sight = end - R falls before start
  const e = compute(base({ angle: "20", T: "0.032", R: "0.5", leg1: "1", leg2: "3" }));
  ok(e.bends[0].clamped === "right" && e.bends[0].sightOutside === true && e.bends[0].sight < e.bends[0].start, "open 20, right clamped: sight before the bend start, flagged");
  // 90 deg and a bend with BA > R: no flag, no note
  const f = compute(base({}));
  ok(f.bends[0].sightOutside === false && f.bends[0].sightNote === "", "90 deg: no flag");
  // flag matches BA vs R exactly: R=.5 T=.032 -> BA = R at 55.77 deg
  const flagAt = (ang) => compute(base({ angle: String(ang), T: "0.032", R: "0.5", leg1: "3", leg2: "3" })).bends[0].sightOutside;
  ok(flagAt(55) === true && flagAt(56) === false, "flag flips at the angle where BA = R (about 55.8 deg for R .5 / T .032)");
  // sweep: flag === (R > BA) for every open angle and radius; the engine never contradicts itself
  let sweep = 0, bad = 0;
  for (const ang of [5, 10, 20, 30, 45, 55, 57, 60, 75, 90, 120, 150, 175]) for (const R of ["0.0625", "0.125", "0.25", "0.5", "1"]) for (const flip of [false, true]) {
    const r = compute(base({ angle: String(ang), R, T: "0.04", leg1: "40", leg2: "30", flip1: flip })); const b = r.bends[0]; sweep++;
    const inside = b.sight >= b.start - 1e-9 && b.sight <= b.end + 1e-9;
    if (b.sightOutside === inside) bad++;
    if (b.sightOutside !== (R * 1 > r.BA + 1e-9)) bad++;
  }
  ok(sweep === 130 && bad === 0, "sweep: sightOutside matches geometry in all " + sweep + " cases", bad);
}
// 13b. custom BA of 0 is rejected; a tiny one is fine
{
  const z = compute(base({ method: "ba", customBA: "0" }));
  ok(!z.ok && /bend allowance can't be zero/i.test(z.errors.map((e) => e.msg).join(" ")), "custom BA 0 rejected", JSON.stringify(z.errors));
  ok(compute(base({ method: "ba", customBA: "0.001" })).ok, "custom BA 0.001 ok");
  ok(!compute(base({ method: "ba", customBA: "-1" })).ok, "custom BA negative rejected");
}
// 13c. fit-inside forces OUTSIDE legs (inside would count T twice)
{
  const out = compute(base(ACC));
  const ins = compute(base(Object.assign({}, ACC, { legConvention: "inside" })));
  eqs(ins.convention, "outside", "fit by width + inside request -> outside");
  eqs(f3(ins.total), f3(out.total), "fit by width: inside request gives the outside answer (1.739)");
  ok(ins.notes.some((n) => /always uses Outside/.test(n)), "a note says Inside was ignored");
  ok(!out.notes.some((n) => /always uses Outside/.test(n)), "no note when Outside was already chosen");
  const rad = compute(base({ mode: "fit", fitBy: "radius", outerR: "0.95", T: "0.032", leg1: "1.5", leg2: "1", legConvention: "inside" }));
  eqs(rad.convention, "outside", "fit by radius + inside request -> outside");
  eqs(f3(rad.flats[0].flat), f3(1.5 - rad.SB), "fit by radius flat uses the full setback");
  const std = compute(base({ legConvention: "inside" }));
  eqs(std.convention, "inside", "standalone still honors Inside");
}
// 13d. wording of the sight-line step
{
  const t = compute(base({ leg1: "1.5", leg2: "1" })).steps.filter((s) => /sight line/.test(s.label))[0].text;
  ok(/The 1\.343 bend line is on the clamped side; line the sight line \(one R into the bend\) up under the nose edge\./.test(t), "sight step wording", t);
  ok(!/goes under the nose/.test(t), "old 'line goes under the nose' wording is gone");
}
// 13e. a flat of exactly 0 (or less) is blocked
{
  const bad0 = (o, name) => { const r = compute(base(o)); ok(!r.ok && /no flat left/.test(r.errors.map((e) => e.msg).join(" ")), name, JSON.stringify(r.errors)); clean(r, name); };
  bad0({ leg1: "0.157" }, "leg exactly the setback -> no flat");
  bad0({ leg2: "0.157" }, "leg 2 exactly the setback -> no flat");
  bad0({ shape: "channel", flange1: "1", web: "0.314", flange2: "1" }, "web exactly two setbacks -> no flat");
  bad0(Object.assign({}, ACC, { flange2: "0.157" }), "fit by width: flange exactly the setback -> no flat");
  bad0(Object.assign({}, ACC, { fitWidth: "0.314" }), "fit by width: web exactly two setbacks -> no flat");
  ok(compute(base({ leg1: "0.158" })).ok, "a 0.001 flat still calculates (short flange warning covers it)");
  ok(compute(base({ leg1: "0.158" })).warnings.some((w) => /^Short flange/.test(w)), "0.001 flat warns");
}
// 13f. K out of range: no 'check the units' sentence (it is not an inch value); other fields keep it
{
  const k = compute(base({ method: "k", K: "1.5" }));
  const msg = k.errors.map((e) => e.msg).join(" ");
  ok(!k.ok && /K-factor of 1\.5 looks too big \(max 1\)\./.test(msg) && !/inches|units/i.test(msg), "K 1.5 message has no units sentence", msg);
  ok(/Check the units/.test(compute(base({ T: "50" })).errors[0].msg), "thickness still tells you to check the units");
}
// 13g. die helper prints 4 decimals: 0.063 - 0.0625 must not print 0.000
{
  const d = dieComp({ dieTarget: "inside", dieTargetR: "0.063", dieR: "0.0625", T: "0.032" });
  const txt = d.steps.map((s) => s.text).join(" | ");
  ok(d.ok && Math.abs(d.shim - 0.0005) < 1e-9, "tiny shim = 0.0005", d.shim);
  ok(/= 0\.063 - 0\.0625 = 0\.0005/.test(txt) && !/ 0\.000( |$)/.test(txt), "die steps show 0.0005, not 0.000", txt);
  const e = dieComp({ dieTarget: "outside", dieTargetR: "0.125", dieR: "0.0625", T: "0.032" });
  ok(/0\.125 - 0\.032 = 0\.093/.test(e.steps[0].text) && /0\.093 - 0\.0625 = 0\.0305/.test(e.steps[1].text), "outside-target steps keep the 0.0305 shim", e.steps.map((s) => s.text).join(" | "));
  eq(e.shim, 0.0305, "die shim .0305", 1e-9);
  const g = dieComp({ dieTarget: "outside", dieTargetR: "0.125", dieR: "0.0625", T: "0.032" });
  eq(g.suggestion.scrapResultingR, 0.0945, "die with a .032 scrap = .0945", 1e-9);
}
// 13h. sanity check label: mold-line total only for outside heights; inside heights say so
{
  const o = compute(base({})).steps.filter((s) => s.label === "Sanity check")[0].text;
  ok(/mold-line \(outside\) total 2\.500 - OK/.test(o) && !/inside heights/.test(o), "outside sanity text", o);
  const i = compute(base({ legConvention: "inside", leg1: "1.5", leg2: "1" })).steps.filter((s) => s.label === "Sanity check")[0].text;
  // inside legs 1.5 + 1 + 2T (0.064) = 2.564 mold-line equivalent
  ok(/mold-line \(outside\) total 2\.564 \(your inside heights plus T on each outside face\) - OK/.test(i), "inside sanity text", i);
  const sharp = compute(base({ legConvention: "inside", R: "0", leg1: "1", leg2: "1" })).steps.filter((s) => s.label === "Sanity check")[0].text;
  ok(/ - OK$/.test(sharp), "inside + sharp radius does not false-alarm", sharp);
  const ch = compute(base({ shape: "channel", legConvention: "inside", flange1: "1", web: "2", flange2: "1" })).steps.filter((s) => s.label === "Sanity check")[0].text;
  ok(/4\.128 \(your inside/.test(ch) && / - OK$/.test(ch), "inside channel sanity: 1+2+1 + 4T = 4.128", ch);
  ok(compute(base({ angle: "45" })).steps.every((s) => s.label !== "Sanity check"), "no sanity line off 90 deg");
}
// 13i. min-radius hint under the table's thinnest column (.016): use the .016 column and say it is outside the table
{
  const h = B.minRadiusHint("2024-T3", "0.010");
  ok(h && h.belowTable === true && h.cols[0] === 0.016 && h.lowMult === 1.5 && h.highMult === 3, "T .010 uses the .016 column multiples (1.5t to 3t)", JSON.stringify(h));
  eq(h.lowR, 0.015, ".010 low R = 1.5 x .010", 1e-9);
  ok(/outside the table/.test(B.minRadiusText(h)) && /\.016 column/.test(B.minRadiusText(h)), "text says outside the table");
  ok(B.minRadiusHint("2024-T3", "0.016").belowTable === false && B.minRadiusHint("2024-T3", "0.020").belowTable === false, ".016 and .020 are in the table");
  ok(!/outside the table/.test(B.minRadiusText(B.minRadiusHint("2024-T3", "0.032"))), "normal thickness: no outside-the-table note");
  ok(/outside the table/.test(B.minRadiusText(B.minRadiusHint("5052-H32", "0.010"))), "zero-minimum alloy below the table still gets the note");
  const w = compute(base({ T: "0.010", R: "0.005", leg1: "1", leg2: "1" }));
  ok(w.ok && w.warnings.some((x) => /below the 2024-T3 minimum/.test(x) && /thinner than the table/.test(x)), "R warning on thin sheet carries the note", JSON.stringify(w.warnings));
  ok(B.minRadiusHint("2024-T3", "0.3") === null, "thicker than the table: no hint");
}

// ---- 14. Nate's U-channel (Dec 10): web 1.5, legs 0.75 / 0.75 (outside), 90 deg, R .125, T .032
// SB = .125 + .032 = .157. Leg flat = .75 - .157 = .593. Web flat = 1.5 - 2 x .157 = 1.186.
// BA = (0.01743 x .125 + 0.0078 x .032) x 90 = .2185515. Blank = .593 + 1.186 + .593 + 2 x .2185515 = 2.809103
// Bend 1: .593 to .81155. Bend 2: .81155 + 1.186 = 1.99755 to 2.21610.
// Web clamped: bend 1 sight = .81155 - .125 = .68655 (.687); bend 2 sight = 1.99755 + .125 = 2.12255 (2.123)
// Leg clamped: bend 1 sight = .593 + .125 = .718; bend 2 sight = 2.21610 - .125 = 2.09110 (2.091). Shift = .0314
const NATE = { shape: "channel", T: "0.032", R: "0.125", flange1: "0.75", web: "1.5", flange2: "0.75" };
{
  const r = compute(base(NATE));
  ok(r.ok, "nate U ok");
  eqs(f3(r.total), "2.809", "nate blank 2.809");
  eqs(f3(r.bends[0].start), "0.593", "nate b1 start"); eqs(f3(r.bends[0].end), "0.812", "nate b1 end");
  eqs(f3(r.bends[1].start), "1.998", "nate b2 start"); eqs(f3(r.bends[1].end), "2.216", "nate b2 end");
  const lab = (b, kind) => b.options.filter((o) => o.kind === kind)[0];
  eqs(f3(lab(r.bends[0], "web").sight), "0.687", "nate b1 web-clamped sight .687");
  eqs(f3(lab(r.bends[1], "web").sight), "2.123", "nate b2 web-clamped sight 2.123");
  eqs(f3(lab(r.bends[0], "leg").sight), "0.718", "nate b1 leg-clamped sight .718 (= .593 + .125)");
  eqs(f3(lab(r.bends[1], "leg").sight), "2.091", "nate b2 leg-clamped sight 2.091 (= 2.216 - .125)");
  ok(Math.abs((lab(r.bends[1], "web").sight - lab(r.bends[1], "leg").sight) - 0.0314) < 5e-4, "nate b2 shift web vs leg is .031");
  ok(lab(r.bends[0], "web").current && lab(r.bends[1], "web").current, "nate: web clamped is the current setup on both bends (larger piece)");
  eqs(lab(r.bends[1], "leg").label, "Leg clamped (flipped)", "nate: leg option is labelled (flipped)");
  eqs(lab(r.bends[1], "web").label, "Web clamped", "nate: web option label");
  eqs(f3(r.bends[1].sight), "2.123", "nate b2 current sight 2.123");
  ok(r.symmetric === true, "nate U is symmetric");
  const seq = r.sequence.map((s) => s.title + ": " + s.text).join("\n");
  ok(r.sequence.length === 4 && /^Mark the flat blank first/.test(r.sequence[0].title), "sequence: step 1 marks the flat first", seq);
  ok(/both sight lines for each bend/.test(r.sequence[0].text) && /web doesn't move/.test(r.sequence[0].text), "sequence step 1 text");
  ok(/Clamp the web/.test(r.sequence[1].text) && /0\.687/.test(r.sequence[1].text) && /0\.718/.test(r.sequence[1].text), "sequence bend 1: web clamped .687, leg .718", r.sequence[1].text);
  ok(/Clamp the web/.test(r.sequence[2].text) && /2\.123/.test(r.sequence[2].text) && /2\.091/.test(r.sequence[2].text), "sequence bend 2: web clamped 2.123, leg 2.091", r.sequence[2].text);
  ok(/either leg can go first/.test(r.sequence[3].text) && /web under the clamp both times/.test(r.sequence[3].text) && /standing up behind the nose/.test(r.sequence[3].text), "sequence order step", r.sequence[3].text);
  const tr = r.troubleshoot.join(" ");
  ok(/both legs are off by the same amount/.test(tr) && /1\/8 \(0\.125\)/.test(tr) && /measured outside/.test(tr) && /springback/.test(tr) && /past 90/.test(tr), "troubleshooting: both legs", tr);
  ok(/only the second leg is off/.test(tr) && /opposite side/.test(tr), "troubleshooting: second leg", tr);
  // flip bend 2: the sequence follows the flip
  const f = compute(base(Object.assign({}, NATE, { flip2: true })));
  eqs(f3(f.bends[1].sight), "2.091", "nate flip b2: current sight is the leg-clamped 2.091");
  ok(/Clamp Flange 2 \(leg clamped, you flipped it\)/.test(f.sequence[2].text) && /2\.091/.test(f.sequence[2].text) && /2\.123/.test(f.sequence[2].text), "sequence follows flip on bend 2", f.sequence[2].text);
  ok(!/both times/.test(f.sequence[3].text), "order step drops 'both times' when a bend is flipped", f.sequence[3].text);
  ok(f.bends[1].options.filter((o) => o.current)[0].kind === "leg", "flipped bend 2 current option is leg");
}
// single bend: long side / short side labels, sequence
{
  const r = compute(base({ leg1: "1.5", leg2: "1" }));
  const labels = r.bends[0].options.map((o) => o.label);
  ok(labels.includes("Long side clamped") && labels.includes("Short side clamped (flipped)"), "single: long / short side labels", JSON.stringify(labels));
  ok(!labels.some((l) => /web/i.test(l)), "single: no 'web' wording");
  ok(r.sequence.length === 2 && /Leg 1 edge/.test(r.sequence[0].text), "single: sequence has mark step + one bend", JSON.stringify(r.sequence));
  ok(/long side/.test(r.sequence[1].text) && /1\.468/.test(r.sequence[1].text) && /1\.437/.test(r.sequence[1].text), "single sequence bend step lists both sight lines", r.sequence[1].text);
  const eq2 = compute(base({ leg1: "1", leg2: "1" }));
  ok(eq2.bends[0].options.map((o) => o.label.replace(" (flipped)", "")).join("|") === "Leg 1 side clamped|Leg 2 side clamped", "single equal legs: Leg 1 side / Leg 2 side");
  // fit-by-width channel is a channel too
  const fw = compute(base({ mode: "fit", fitBy: "width", fitWidth: "0.95", T: "0.032", R: "0.125", flange1: "0.73", flange2: "0.25" }));
  ok(fw.ok && fw.sequence.length === 3 && fw.symmetric === false, "fit by width: sequence has 3 steps, not symmetric", fw.sequence.length);
  ok(fw.bends.every((b) => b.options.length === 2), "fit by width: two sight options per bend");
}
// ---- 15. Kernel additions (b) tiny flat never prints 0.000, (c) no-shim rule
{
  const r = compute(base({ leg1: "0.1575", leg2: "1" }));
  const w = r.warnings.join(" ");
  ok(r.ok && /flat is 0\.0005/.test(w) && !/flat is 0\.000\)/.test(w), "tiny flat 0.0005 shows 4 decimals", w);
  const r2 = compute(base({ leg1: "0.2", leg2: "1" }));
  ok(/flat is 0\.043/.test(r2.warnings.join(" ")), "normal short flat keeps 3 decimals", r2.warnings.join(" "));
  const die = (t, d) => dieComp({ dieTarget: "inside", dieTargetR: t, dieR: d, T: "0.032" });
  const a = die("0.063", "0.0625");
  ok(a.suggestion && a.suggestion.noShim === true, "shim .0005 -> no shim");
  ok(a.suggestion.message === "No shim needed: the die is within .0125 of the target. Or use tape or foil.", "no-shim message", a.suggestion.message);
  ok(a.suggestion.offText === "No shim leaves you 0.0005 under the target radius.", "no-shim says how far off", a.suggestion.offText);
  const b = die("0.075", "0.0625");
  ok(Math.abs(b.shim - 0.0125) < 1e-9 && !b.suggestion.noShim && b.suggestion.gauge === 0.025, "shim exactly .0125 (tie) -> .025 stock", JSON.stringify(b.suggestion));
  const c = die("0.0755", "0.0625");
  ok(!c.suggestion.noShim && c.suggestion.gauge === 0.025, "shim .013 -> .025 stock");
  const d = dieComp({ dieTarget: "outside", dieTargetR: "0.125", dieR: "0.0625", T: "0.032" });
  ok(!d.suggestion.noShim && d.suggestion.gauge === 0.032 && Math.abs(d.shim - 0.0305) < 1e-9, "Nate's .0305 case unchanged (nearest .032)", JSON.stringify(d.suggestion));
  const e = die("0.0694", "0.0625");
  ok(e.suggestion.noShim === true, "shim .0069 -> no shim");
}

console.log(fail ? "FAILED: " + fail + " failed, " + pass + " passed" : "ALL PASS: " + pass + " checks");
process.exit(fail ? 1 : 0);
