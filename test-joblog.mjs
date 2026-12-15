import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const B = require("./bend.js");
const JL = require("./joblog.js");

const PHOTO = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAGf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPwB//9k=";

function uInputs() {
  return Object.assign({}, B.DEFAULTS, {
    shape: "channel",
    flange1: "0.75",
    flange2: "0.75",
    web: "1.5",
    T: "0.032",
    R: "0.125",
    alloy: "2024-T3",
    mode: "standalone",
    method: "ac",
    angle: "90",
    angleMeaning: "bend",
    legConvention: "outside",
    flip1: false,
    flip2: false,
    dieTargetUi: ""
  });
}

function bracketInputs() {
  return Object.assign({}, B.DEFAULTS, { flip1: false, flip2: false, dieTargetUi: "" });
}

function opt(bend, labelStart) {
  return bend.options.find((o) => o.label.indexOf(labelStart) === 0);
}

function assertMatchesCalculator(job, inputs) {
  const r = B.compute(inputs);
  assert.equal(r.ok, true);
  assert.equal(job.result.total, B.f3(r.total));
  assert.equal(job.result.BA, B.f4(r.BA));
  assert.equal(job.result.SB, B.f3(r.SB));
  assert.equal(job.result.SBin, B.f3(r.SBin));
  assert.equal(job.result.flats.length, r.flats.length);
  r.flats.forEach((f, i) => {
    assert.equal(job.result.flats[i].label, f.label);
    assert.equal(job.result.flats[i].value, B.f3(f.flat));
  });
  assert.equal(job.result.bends.length, r.bends.length);
  r.bends.forEach((b, i) => {
    const saved = job.result.bends[i];
    assert.equal(saved.start, B.f3(b.start));
    assert.equal(saved.end, B.f3(b.end));
    assert.equal(saved.sight, B.f3(b.sight));
    assert.equal(saved.options.length, 2);
    b.options.forEach((o, k) => {
      assert.equal(saved.options[k].label, o.label);
      assert.equal(saved.options[k].sight, B.f3(o.sight));
      assert.equal(saved.options[k].current, o.current);
      assert.equal(saved.options[k].kind, o.kind);
    });
  });
  assert.deepEqual(job.result.warnings, r.warnings);
  assert.deepEqual(job.result.notes, r.notes);
  assert.deepEqual(job.result.sequence, r.sequence.map((s) => ({ title: s.title, text: s.text })));
  assert.deepEqual(job.result.troubleshoot, r.troubleshoot);
  const die = B.dieComp({ dieTarget: JL.dieType(inputs), dieTargetR: inputs.dieTargetR, dieR: inputs.dieR, T: inputs.T });
  assert.equal(job.result.die.ok, die.ok);
  if (die.ok) {
    assert.equal(job.result.die.requiredR, trimFixed(die.requiredR, 4));
    assert.equal(job.result.die.shim, trimFixed(die.shim, 4));
    assert.equal(job.result.die.targetUi, die.type);
  }
}

function trimFixed(v, n) {
  return String(Number(v).toFixed(n)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}

test("calculator examples: U-channel flat 2.809 and bracket flat 2.405", () => {
  const u = uInputs();
  const uBefore = JSON.stringify(u);
  const uJob = JL.capture(u, { name: "U-channel 2024-T3", partNo: "S-001", date: "2026-12-08", notes: "brake", photo: PHOTO });
  assert.equal(uJob.ok, true);
  assert.equal(JSON.stringify(u), uBefore);
  assert.equal(uJob.job.result.total, "2.809");
  assert.equal(uJob.job.result.BA, "0.2186");
  assert.equal(uJob.job.result.SB, "0.157");
  assert.equal(uJob.job.result.SBin, "0.125");
  assert.deepEqual(uJob.job.result.flats.map((f) => f.value), ["0.593", "1.186", "0.593"]);
  assert.equal(opt(uJob.job.result.bends[0], "Web clamped").sight, "0.687");
  assert.equal(opt(uJob.job.result.bends[0], "Web clamped").current, true);
  assert.equal(opt(uJob.job.result.bends[0], "Leg clamped").sight, "0.718");
  assert.equal(opt(uJob.job.result.bends[1], "Web clamped").sight, "2.123");
  assert.equal(opt(uJob.job.result.bends[1], "Leg clamped").sight, "2.091");
  assert.match(uJob.job.result.sequence[1].text, /0\.687/);
  assert.match(uJob.job.result.sequence[1].text, /0\.718/);
  assert.equal(uJob.job.photo, PHOTO);
  assert.equal(uJob.job.inputs.shape, "channel");
  assert.equal(uJob.job.inputs.flange1, "0.75");
  assert.equal(uJob.job.inputs.method, "ac");
  assertMatchesCalculator(uJob.job, u);

  const bracket = bracketInputs();
  const bJob = JL.capture(bracket, { name: "Bracket angle", partNo: "S-002", date: "2026-12-09" });
  assert.equal(bJob.ok, true);
  assert.equal(bJob.job.result.total, "2.405");
  assert.equal(bJob.job.result.BA, "0.2186");
  assert.deepEqual(bJob.job.result.flats.map((f) => f.value), ["1.343", "0.843"]);
  assert.equal(opt(bJob.job.result.bends[0], "Long side clamped").sight, "1.468");
  assert.equal(opt(bJob.job.result.bends[0], "Long side clamped").current, true);
  assert.equal(opt(bJob.job.result.bends[0], "Short side clamped").sight, "1.437");
  assert.equal(bJob.job.result.die.requiredR, "0.125");
  assert.equal(bJob.job.result.die.shim, "0.0625");
  assertMatchesCalculator(bJob.job, bracket);
});

test("load into calculator reproduces the saved numbers, including a flipped sight line", () => {
  const inputs = Object.assign({}, bracketInputs(), { flip1: true });
  const first = JL.capture(inputs, { name: "Flipped bracket" });
  assert.equal(first.ok, true);
  assert.equal(first.job.inputs.flip1, true);
  assert.equal(opt(first.job.result.bends[0], "Short side clamped").current, true);
  assert.equal(opt(first.job.result.bends[0], "Short side clamped").sight, "1.437");
  const next = JL.applyOver(B.DEFAULTS, first.job.inputs, JL.INPUT_ENUMS);
  assert.equal(next.flip1, true);
  assert.equal(next.leg1, "1.5");
  assert.equal(next.leg2, "1");
  const again = JL.capture(next, { name: "Flipped bracket" });
  assert.equal(again.job.result.total, first.job.result.total);
  assert.equal(opt(again.job.result.bends[0], "Short side clamped").sight, "1.437");
  assert.equal(opt(again.job.result.bends[0], "Long side clamped").sight, "1.468");
  assertMatchesCalculator(again.job, next);
});

test("a bad alloy is not loaded back into the calculator", () => {
  const picked = JL.pickInputs({ alloy: "nope", T: "0.032", flip1: "true", leg1: "x".repeat(41) }, JL.INPUT_ENUMS);
  assert.equal(picked.alloy, undefined);
  assert.equal(picked.T, "0.032");
  assert.equal(picked.flip1, true);
  assert.equal(picked.leg1, undefined);
});

test("part name is required and a bad photo is refused", () => {
  const res = JL.capture(bracketInputs(), { name: "   " });
  assert.equal(res.ok, false);
  const photo = JL.capture(bracketInputs(), { name: "Bracket", photo: "javascript:alert(1)" });
  assert.equal(photo.ok, false);
  assert.equal(JL.safePhoto("data:text/html;base64,aaaa"), "");
});

test("save, export, and import round trip keeps the photo and re-ids duplicates", async () => {
  const job = JL.capture(uInputs(), { name: "U-channel 2024-T3", partNo: "S-001", date: "2026-12-08", notes: "nest", photo: PHOTO }).job;
  const memory = JL.createMemoryStore();
  assert.deepEqual((await memory.load()).jobs, []);
  assert.deepEqual(await memory.persist([job]), { ok: true });
  const loaded = await memory.load();
  assert.equal(loaded.jobs.length, 1);
  assert.equal(loaded.jobs[0].result.total, "2.809");
  assert.equal(loaded.jobs[0].photo, PHOTO);
  assert.equal(loaded.jobs[0].notes, "nest");

  const text = JL.exportJson(loaded.jobs);
  const parsed = JL.parseImport(text);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.skipped, 0);
  const merged = JL.mergeJobs([], parsed.jobs);
  assert.equal(merged.added, 1);
  assert.equal(merged.reidentified, 0);
  assert.equal(merged.jobs[0].id, job.id);
  assert.equal(merged.jobs[0].photo, PHOTO);
  assert.equal(merged.jobs[0].result.total, "2.809");
  assert.equal(merged.jobs[0].result.BA, job.result.BA);
  assert.equal(merged.jobs[0].inputs.flange1, "0.75");
  assert.equal(merged.jobs[0].inputs.web, "1.5");
  assert.deepEqual(merged.jobs[0].result.sequence, job.result.sequence);
  assert.deepEqual(merged.jobs[0].result.warnings, job.result.warnings);
  assert.deepEqual(merged.jobs[0].result.troubleshoot, job.result.troubleshoot);
  assert.equal(merged.jobs[0].result.die.shim, job.result.die.shim);
  assert.equal(merged.jobs[0].result.die.suggestion, job.result.die.suggestion);
  merged.jobs[0].result.bends.forEach((b, i) => {
    assert.equal(b.start, job.result.bends[i].start);
    assert.equal(b.end, job.result.bends[i].end);
    b.options.forEach((o, k) => {
      assert.equal(o.label, job.result.bends[i].options[k].label);
      assert.equal(o.sight, job.result.bends[i].options[k].sight);
      assert.equal(o.current, job.result.bends[i].options[k].current);
    });
  });

  const again = JL.mergeJobs(merged.jobs, parsed.jobs);
  assert.equal(again.jobs.length, 1);
  assert.equal(again.added, 0);
  assert.equal(again.already, 1);
  assert.equal(again.reidentified, 0);
  assert.equal(again.jobs[0].id, job.id);
  assert.equal(again.jobs[0].photo, PHOTO);

  const changed = JL.cloneJob(again.jobs[0]);
  changed.name = "U-channel revised";
  const revised = JL.mergeJobs(again.jobs, [changed]);
  assert.equal(revised.jobs.length, 2);
  assert.equal(revised.reidentified, 1);
  assert.equal(revised.already, 0);
  assert.notEqual(revised.jobs[0].id, revised.jobs[1].id);
  assert.equal(revised.jobs[1].name, "U-channel revised");

  const dupFile = JL.parseImport(JSON.stringify({ jobs: [job, Object.assign({}, job)] }));
  const dupMerged = JL.mergeJobs([], dupFile.jobs);
  assert.equal(dupMerged.jobs.length, 1);
  assert.equal(dupMerged.already, 1);
  assert.equal(dupMerged.added, 1);
});

test("import accepts the draft flat job shape and skips junk", () => {
  const draft = {
    id: "s1", name: "Sample: Nate's U-channel", partNo: "S-001", date: "2026-12-08",
    mode: "standalone", fitBy: "radius", shape: "channel", alloy: "2024-T3", T: "0.032", R: "0.125",
    angle: "90", angleMeaning: "bend", legConvention: "outside", flange1: "0.75", flange2: "0.75", web: "1.5",
    method: "ac", total: "2.809", BA: "0.2186", SB: "0.157", SBin: "0.125",
    flats: [{ label: "Flange 1", value: "0.593" }, { label: "Web", value: "1.186" }, { label: "Flange 2", value: "0.593" }],
    bends: [{ n: 1, start: "0.593", end: "0.812", opts: [{ label: "Web clamped", sight: "0.687", current: true }, { label: "Leg clamped (flipped)", sight: "0.718", current: false }] }],
    sequence: [{ title: "Bend 1 (Flange 1)", text: "Clamp the web." }],
    warnings: [], notes: "from the draft", photo: ""
  };
  const parsed = JL.parseImport(JSON.stringify([draft, { nope: true }, null]));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.jobs.length, 1);
  assert.equal(parsed.skipped, 2);
  assert.equal(parsed.jobs[0].result.total, "2.809");
  assert.equal(parsed.jobs[0].inputs.flange1, "0.75");
  assert.equal(parsed.jobs[0].result.bends[0].options[0].sight, "0.687");
  assert.equal(JL.parseImport("{").ok, false);
  assert.equal(JL.parseImport('{"foo":1}').ok, false);
});

test("search, material, and date filters, newest first", () => {
  const older = JL.capture(bracketInputs(), { name: "Bracket angle", partNo: "S-002", date: "2026-01-02", notes: "left bay" }).job;
  const newer = JL.capture(uInputs(), { name: "Door jamb", partNo: "UJ-9", date: "2026-06-15", notes: "customer rib" }).job;
  newer.inputs.alloy = "6061-T6";
  const mid = JL.capture(bracketInputs(), { name: "Hinge", partNo: "H-1", date: "2026-03-01", notes: "" }).job;
  const shown = JL.filterJobs([older, newer, mid], {});
  assert.deepEqual(shown.map((j) => j.name), ["Door jamb", "Hinge", "Bracket angle"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { text: "uj-9" }).map((j) => j.name), ["Door jamb"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { text: "left bay" }).map((j) => j.name), ["Bracket angle"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { text: "6061" }).map((j) => j.name), ["Door jamb"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { text: "2026-03-01" }).map((j) => j.name), ["Hinge"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { text: "Mar 1, 2026" }).map((j) => j.name), ["Hinge"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { material: "6061-T6" }).map((j) => j.name), ["Door jamb"]);
  assert.deepEqual(JL.filterJobs([older, newer, mid], { from: "2026-03-01", to: "2026-06-01" }).map((j) => j.name), ["Hinge"]);
});

test("local storage round trip, full storage, and a blocked browser", async () => {
  const job = JL.capture(bracketInputs(), { name: "Bracket angle", photo: PHOTO }).job;
  const data = {};
  const ls = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; }
  };
  const store = JL.createLocalStore(ls);
  assert.equal((await store.load()).warning, "");
  assert.deepEqual(await store.persist([job]), { ok: true });
  assert.equal((await store.load()).jobs[0].photo, PHOTO);
  assert.ok(data[JL.LS_KEY]);
  assert.equal(JL.LS_KEY, "bendcalc.joblog.v1");

  const full = JL.createLocalStore({
    getItem() { return null; },
    setItem() { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
  });
  assert.deepEqual(await full.persist([job]), { ok: false, reason: "full" });

  const blocked = JL.createLocalStore({
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); }
  });
  assert.equal((await blocked.load()).warning, "unavailable");
  assert.equal((await blocked.persist([job])).reason, "unavailable");

  const bad = JL.createLocalStore({
    getItem() { return "{"; },
    setItem() {}
  });
  assert.equal((await bad.load()).warning, "unreadable");
  assert.match(JL.storageMessage("full"), /out of room/);
  assert.match(JL.storageMessage("unavailable"), /can't store/);
  assert.equal(JL.storageMessage("ok"), "");
});

test("the phone copy lists the new files and a new cache name", () => {
  const sw = fs.readFileSync(new URL("./sw.js", import.meta.url), "utf8");
  const html = fs.readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.doesNotMatch(sw, /324df6b7d4/);
  assert.match(sw, /bend-calc-/);
  const block = sw.match(/var FILES = \[([\s\S]*?)\];/);
  const files = block[1].match(/"([^"]+)"/g).map((s) => s.slice(1, -1));
  assert.ok(files.includes("joblog.js"));
  assert.ok(files.includes("joblog-ui.js"));
  for (const f of files) {
    if (f === "./") continue;
    assert.equal(fs.existsSync(new URL("./" + f, import.meta.url)), true, f);
  }
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const src = match[1];
    if (/^https?:/.test(src) || src.startsWith("data:")) continue;
    assert.ok(files.includes(src), src + " is missing from the service worker");
  }
  const appSrc = fs.readFileSync(new URL("./joblog.js", import.meta.url), "utf8")
    + fs.readFileSync(new URL("./joblog-ui.js", import.meta.url), "utf8")
    + fs.readFileSync(new URL("./app.js", import.meta.url), "utf8");
  assert.equal(appSrc.includes("Sample:"), false);
  assert.equal(appSrc.includes("gears.bendJobLog"), false);
  assert.match(html, /manifest\.webmanifest/);
  const hash = createHash("sha256");
  for (const f of files) {
    if (f === "./") continue;
    hash.update(f);
    hash.update(fs.readFileSync(new URL("./" + f, import.meta.url)));
  }
  const version = hash.digest("hex").slice(0, 10);
  assert.match(sw, new RegExp('var VERSION = "' + version + '"'));
});

test("a failed write rolls the list back and says the phone is out of room", () => {
  const kept = JL.capture(bracketInputs(), { name: "Bracket angle" }).job;
  const incoming = JL.capture(uInputs(), { name: "U-channel 2024-T3" }).job;
  const settled = JL.settleWrite([kept], [incoming, kept], { ok: false, reason: "full" });
  assert.equal(settled.ok, false);
  assert.equal(settled.status, "full");
  assert.deepEqual(settled.jobs.map((j) => j.id), [kept.id]);
  assert.match(settled.message, /out of room/);
  assert.doesNotMatch(settled.message, /^Saved/);
  const unavailable = JL.settleWrite([kept], [], { ok: false, reason: "unavailable" });
  assert.equal(unavailable.jobs.length, 1);
  assert.match(unavailable.message, /can't store/);
});

test("importing the same export twice does not duplicate jobs", () => {
  const job = JL.capture(uInputs(), { name: "U-channel 2024-T3", partNo: "S-001", date: "2026-12-08", photo: PHOTO }).job;
  const text = JL.exportJson([job]);
  const first = JL.mergeJobs([], JL.parseImport(text).jobs);
  const second = JL.mergeJobs(first.jobs, JL.parseImport(text).jobs);
  assert.equal(first.jobs.length, 1);
  assert.equal(second.jobs.length, 1);
  assert.equal(second.already, 1);
  assert.equal(second.added, 0);
  assert.equal(second.reidentified, 0);
  assert.equal(second.jobs[0].id, job.id);
  assert.equal(second.jobs[0].photo, PHOTO);
  assert.equal(second.jobs[0].result.total, "2.809");
});

test("imported mode and alloy values are checked against the calculator", () => {
  const parsed = JL.parseImport(JSON.stringify({
    jobs: [{
      id: "bad1",
      name: "Mystery metal",
      inputs: { mode: "evil", alloy: "unobtainium", fitBy: "nope", method: "magic", T: "0.032", shape: "channel" },
      result: { total: "2.809", BA: "0.2186", SB: "0.157", SBin: "0.125" }
    }]
  }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.jobs.length, 1);
  assert.equal(parsed.jobs[0].inputs.mode, "standalone");
  assert.equal(parsed.jobs[0].inputs.alloy, "2024-T3");
  assert.equal(parsed.jobs[0].inputs.fitBy, "radius");
  assert.equal(parsed.jobs[0].inputs.method, "ac");
  assert.equal(parsed.jobs[0].inputs.shape, "channel");
  assert.equal(parsed.jobs[0].inputs.T, "0.032");
  assert.ok(JL.INPUT_ENUMS.mode.includes(parsed.jobs[0].inputs.mode));
  assert.ok(JL.INPUT_ENUMS.alloy.includes(parsed.jobs[0].inputs.alloy));
});

test("a job with no id is still written, not skipped after a clear", async () => {
  const job = JL.capture(bracketInputs(), { name: "Bracket angle", photo: PHOTO }).job;
  job.id = "";
  const puts = [];
  const prepared = JL.writeStoreRecords({ put(row) { puts.push(row); } }, [null, job]);
  assert.equal(prepared.length, 1);
  assert.equal(puts.length, 1);
  assert.ok(puts[0].id);
  assert.equal(puts[0].name, "Bracket angle");
  assert.equal(puts[0].photo, PHOTO);
  const data = {};
  const ls = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); }
  };
  const blank = JL.capture(uInputs(), { name: "U-channel 2024-T3" }).job;
  blank.id = "";
  assert.deepEqual(await JL.createLocalStore(ls).persist([blank]), { ok: true });
  const loaded = await JL.createLocalStore(ls).load();
  assert.equal(loaded.jobs.length, 1);
  assert.ok(loaded.jobs[0].id);
  assert.equal(loaded.jobs[0].name, "U-channel 2024-T3");
  assert.equal(loaded.jobs[0].result.total, "2.809");
});

test("die target follows the calculator: inside unless fit mode or the switch says otherwise", () => {
  assert.equal(JL.dieType({ mode: "standalone", dieTargetUi: "" }), "inside");
  assert.equal(JL.dieType({ mode: "fit", dieTargetUi: "" }), "outside");
  assert.equal(JL.dieType({ mode: "standalone", dieTargetUi: "outside" }), "outside");
});
