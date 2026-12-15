/*
 * joblog.js - save a bend-calculator part on this phone.
 * Numbers come from bend.js (BendCalc.compute and BendCalc.dieComp). This file does not redo the math.
 * Jobs live in IndexedDB so photos have room. If that isn't there, it tries localStorage.
 * Nothing is uploaded.
 */
(function (root, factory) {
  var api = factory(typeof module === "object" && module.exports ? require("./bend.js") : root.BendCalc);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.BendJobLog = api;
})(typeof self !== "undefined" ? self : this, function (B) {
  "use strict";
  if (!B) throw new Error("BendCalc is missing");

  var LS_KEY = "bendcalc.joblog.v1";
  var DB_NAME = "bendcalc.joblog";
  var DB_STORE = "jobs";
  var INPUT_KEYS = [
    "mode", "fitBy", "shape", "alloy", "T", "R", "angle", "angleMeaning", "legConvention",
    "leg1", "leg2", "flange1", "flange2", "web",
    "outerR", "outerT", "fitWidth", "existingR",
    "method", "K", "customBA",
    "dieTargetUi", "dieTargetR", "dieR",
    "flip1", "flip2"
  ];
  var INPUT_ENUMS = {
    mode: ["standalone", "fit"],
    fitBy: ["radius", "width"],
    shape: ["single", "channel"],
    angleMeaning: ["bend", "included"],
    legConvention: ["outside", "inside"],
    method: ["ac", "k", "ba"],
    dieTargetUi: ["", "inside", "outside"],
    alloy: B.ALLOYS.map(function (a) { return a.id; })
  };

  function two(n) { return (n < 10 ? "0" : "") + n; }
  function todayIso(d) {
    d = d || new Date();
    return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
  }
  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "";
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var mi = +m[2] - 1;
    if (mi < 0 || mi > 11) return iso;
    return months[mi] + " " + (+m[3]) + ", " + m[1];
  }
  function cleanDate(s) {
    if (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)) {
      var mo = +s.slice(5, 7), da = +s.slice(8, 10);
      if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) return s;
    }
    return todayIso();
  }
  function clip(v, max) {
    if (typeof v !== "string") {
      if (typeof v === "number" && isFinite(v)) v = String(v);
      else return "";
    }
    v = v.replace(/^\s+|\s+$/g, "");
    if (max && v.length > max) v = v.slice(0, max);
    return v;
  }
  function sh(v, n) {
    return String(Number(v).toFixed(n)).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  }
  function newId(prefix) {
    return (prefix || "j") + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function freshId(seen) {
    var id = newId("imp");
    while (seen[id]) id = newId("imp");
    return id;
  }
  function cloneJob(job) { return JSON.parse(JSON.stringify(job)); }
  function isQuota(e) {
    if (!e) return false;
    if (e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED") return true;
    if (e.code === 22 || e.code === 1014) return true;
    var msg = String(e.message || "");
    return msg.indexOf("quota") !== -1 || msg.indexOf("Quota") !== -1;
  }
  function cleanPhoto(p, strict) {
    if (p === undefined || p === null || p === "") return { ok: true, photo: "" };
    if (typeof p !== "string") return strict ? { ok: false, error: "That photo couldn't be saved. Try another one." } : { ok: true, photo: "" };
    if (p.length > 3000000) return strict ? { ok: false, error: "That photo is still too big. Try another one." } : { ok: true, photo: "" };
    if (/^data:image\/(jpeg|jpg|png|webp);base64,[a-z0-9+/=\s]+$/i.test(p)) return { ok: true, photo: p };
    return strict ? { ok: false, error: "That photo couldn't be saved. Try another one." } : { ok: true, photo: "" };
  }
  function stringList(list, maxN, maxLen) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && out.length < maxN; i++) {
      var s = clip(list[i], maxLen);
      if (s) out.push(s);
    }
    return out;
  }
  function copyInputs(inputs) {
    var out = {};
    inputs = inputs || {};
    INPUT_KEYS.forEach(function (k) {
      if (k === "flip1" || k === "flip2") {
        out[k] = inputs[k] === true || inputs[k] === "true";
        return;
      }
      var v = inputs[k];
      if (v === undefined || v === null) out[k] = "";
      else out[k] = String(v).slice(0, 80);
    });
    return out;
  }
  function sanitizeInputs(inputs) {
    var out = copyInputs(inputs);
    Object.keys(INPUT_ENUMS).forEach(function (k) {
      if (INPUT_ENUMS[k].indexOf(out[k]) >= 0) return;
      var fallback = B.DEFAULTS[k];
      out[k] = (typeof fallback === "string" && INPUT_ENUMS[k].indexOf(fallback) >= 0) ? fallback : INPUT_ENUMS[k][0];
    });
    return out;
  }
  function dieType(inputs) {
    inputs = inputs || {};
    if (inputs.dieTargetUi) return inputs.dieTargetUi === "inside" ? "inside" : "outside";
    return inputs.mode === "fit" ? "outside" : "inside";
  }
  function dieSuggestionText(dieRes) {
    var sg = dieRes.suggestion;
    if (!sg) return "";
    if (sg.noShim) return sg.message + " " + sg.offText;
    function fmtG(g) { return sh(g, 3).replace(/^0\./, "."); }
    var t = "Nearest stock to stack: " + fmtG(sg.gauge) + ". Inside R = die + stock = " + sh(dieRes.dieR, 4) + " + " + fmtG(sg.gauge) + " = " + sh(sg.resultingR, 4) + ".";
    if (sg.useScrap) t += " Use a scrap of the same material. Your " + fmtG(sg.scrapT) + " scrap gives an inside R of " + sh(sg.scrapResultingR, 4) + ".";
    if (sg.tooThick) t += " That's a lot of shim. You'll need more than one layer.";
    return t;
  }
  function snapshotDie(inputs) {
    var type = dieType(inputs);
    var dieRes = B.dieComp({ dieTarget: type, dieTargetR: inputs.dieTargetR, dieR: inputs.dieR, T: inputs.T });
    if (!dieRes.ok) {
      return {
        ok: false,
        targetUi: type,
        errors: (dieRes.errors || []).map(function (e) { return e.msg; })
      };
    }
    return {
      ok: true,
      targetUi: dieRes.type,
      targetR: sh(dieRes.target, 4),
      dieR: sh(dieRes.dieR, 4),
      requiredR: sh(dieRes.requiredR, 4),
      shim: sh(dieRes.shim, 4),
      suggestion: dieSuggestionText(dieRes),
      warnings: (dieRes.warnings || []).slice(),
      steps: (dieRes.steps || []).map(function (s) { return { label: s.label, text: s.text }; })
    };
  }
  function snapshotResult(r, die) {
    return {
      ok: true,
      total: B.f3(r.total),
      BA: B.f4(r.BA),
      SB: B.f3(r.SB),
      SBin: B.f3(r.SBin),
      R: sh(r.R, 4),
      convention: r.convention,
      shape: r.shape,
      mode: r.mode,
      fitBy: r.fitBy,
      alloy: r.alloy,
      method: r.method,
      A: r.A,
      flats: r.flats.map(function (f) { return { key: f.key, label: f.label, value: B.f3(f.flat) }; }),
      bends: r.bends.map(function (b) {
        return {
          n: b.n,
          start: B.f3(b.start),
          end: B.f3(b.end),
          sight: B.f3(b.sight),
          clampedName: b.clampedName,
          freeName: b.freeName,
          flipped: !!b.flipped,
          underNose: B.f3(b.underNose),
          sightOutside: !!b.sightOutside,
          sightNote: b.sightNote || "",
          options: (b.options || []).map(function (o) {
            return { side: o.side, kind: o.kind, label: o.label, name: o.name, sight: B.f3(o.sight), current: !!o.current, sightOutside: !!o.sightOutside };
          })
        };
      }),
      warnings: (r.warnings || []).slice(),
      notes: (r.notes || []).slice(),
      sequence: (r.sequence || []).map(function (s) { return { title: s.title, text: s.text }; }),
      troubleshoot: (r.troubleshoot || []).slice(),
      die: die
    };
  }
  function capture(inputs, meta) {
    meta = meta || {};
    var name = clip(meta.name, 1000);
    if (!name) return { ok: false, error: "Give the part a name first." };
    if (name.length > 120) return { ok: false, error: "That name is too long." };
    var notes = clip(meta.notes, 10000);
    if (notes.length > 5000) return { ok: false, error: "Those notes are too long." };
    var partNo = clip(meta.partNo, 200);
    if (partNo.length > 40) return { ok: false, error: "That part number is too long." };
    var photo = cleanPhoto(meta.photo, true);
    if (!photo.ok) return { ok: false, error: photo.error };
    var stored = sanitizeInputs(inputs);
    var r = B.compute(stored);
    if (!r.ok) return { ok: false, error: "Fix the numbers first. There's no answer to save yet." };
    return {
      ok: true,
      job: {
        version: 1,
        id: newId("j"),
        savedAt: new Date().toISOString(),
        name: name,
        partNo: partNo,
        date: cleanDate(meta.date),
        notes: notes,
        photo: photo.photo,
        inputs: stored,
        result: snapshotResult(r, snapshotDie(stored))
      }
    };
  }

  function normalizeSteps(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && i < 12; i++) {
      var s = list[i];
      if (!s || typeof s !== "object") continue;
      var text = clip(s.text || s.detail, 2000);
      var title = clip(s.title || s.label, 120);
      if (!text && !title) continue;
      out.push({ title: title || ("Step " + (i + 1)), text: text });
    }
    return out;
  }
  function normalizeFlats(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && i < 6; i++) {
      var f = list[i];
      if (!f || typeof f !== "object") continue;
      out.push({ key: clip(f.key, 20), label: clip(f.label, 40) || "Flat", value: clip(f.value !== undefined ? f.value : f.flat, 40) });
    }
    return out;
  }
  function normalizeBends(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length && i < 8; i++) {
      var b = list[i];
      if (!b || typeof b !== "object") continue;
      var opts = b.options || b.opts || [];
      var options = [];
      if (Array.isArray(opts)) {
        for (var k = 0; k < opts.length && options.length < 4; k++) {
          var o = opts[k];
          if (!o || typeof o !== "object") continue;
          options.push({ label: clip(o.label, 80) || "Sight line", sight: clip(o.sight, 40), current: !!o.current, kind: clip(o.kind, 20) });
        }
      }
      out.push({
        n: typeof b.n === "number" ? b.n : i + 1,
        start: clip(b.start, 40),
        end: clip(b.end, 40),
        sight: clip(b.sight, 40),
        sightOutside: !!b.sightOutside,
        sightNote: clip(b.sightNote, 2000),
        options: options
      });
    }
    return out;
  }
  function normalizeDie(d) {
    if (!d || typeof d !== "object") return null;
    if (d.ok === false) {
      var failUi = d.targetUi === "outside" ? "outside" : "inside";
      return { ok: false, targetUi: failUi, errors: stringList(d.errors, 8, 400) };
    }
    var ui = String(d.targetUi || d.type || "").toLowerCase();
    if (ui.indexOf("out") === 0) ui = "outside";
    else if (ui.indexOf("in") === 0) ui = "inside";
    else ui = "";
    var targetR = clip(d.targetR !== undefined ? d.targetR : d.target, 40);
    var dieR = clip(d.dieR, 40);
    var requiredR = clip(d.requiredR, 40);
    var shim = clip(d.shim, 40);
    var suggestion = clip(d.suggestion, 1000);
    if (!targetR && !dieR && !requiredR && !shim && !suggestion && d.ok !== true) return null;
    return {
      ok: true,
      targetUi: ui,
      targetR: targetR,
      dieR: dieR,
      requiredR: requiredR,
      shim: shim,
      suggestion: suggestion,
      warnings: stringList(d.warnings, 8, 2000),
      steps: normalizeSteps(d.steps)
    };
  }
  function normalizeResult(r) {
    if (!r || typeof r !== "object") return null;
    var total = clip(r.total, 40);
    if (!total) return null;
    return {
      ok: r.ok !== false,
      total: total,
      BA: clip(r.BA, 40),
      SB: clip(r.SB, 40),
      SBin: clip(r.SBin, 40),
      R: clip(r.R, 40),
      convention: r.convention === "inside" ? "inside" : "outside",
      shape: r.shape === "channel" ? "channel" : "single",
      mode: r.mode === "fit" ? "fit" : "standalone",
      fitBy: r.fitBy === "width" ? "width" : "radius",
      flats: normalizeFlats(r.flats),
      bends: normalizeBends(r.bends),
      warnings: stringList(r.warnings, 30, 2000),
      notes: stringList(r.notes, 30, 2000),
      sequence: normalizeSteps(r.sequence),
      troubleshoot: stringList(r.troubleshoot, 10, 2000),
      die: normalizeDie(r.die)
    };
  }
  function jobShell(raw, inputs, result) {
    var photo = cleanPhoto(raw.photo, false);
    var id = "";
    if (typeof raw.id === "string" && raw.id.length && raw.id.length <= 80) id = raw.id;
    return {
      version: 1,
      id: id,
      savedAt: typeof raw.savedAt === "string" ? raw.savedAt.slice(0, 40) : "",
      name: clip(raw.name, 120),
      partNo: clip(raw.partNo, 40),
      date: cleanDate(raw.date),
      notes: clip(raw.notes, 5000),
      photo: photo.photo,
      inputs: inputs,
      result: result
    };
  }
  function normalizeJob(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    if (typeof raw.name !== "string" || !clip(raw.name, 1000)) return null;
    if (raw.inputs && typeof raw.inputs === "object" && raw.result && typeof raw.result === "object") {
      var result = normalizeResult(raw.result);
      if (!result) return null;
      return jobShell(raw, sanitizeInputs(raw.inputs), result);
    }
    if (typeof raw.total === "string" || typeof raw.total === "number") {
      var drafted = normalizeResult({
        ok: true,
        total: raw.total,
        BA: raw.BA,
        SB: raw.SB,
        SBin: raw.SBin,
        R: raw.R,
        convention: raw.legConvention,
        shape: raw.shape,
        mode: raw.mode,
        fitBy: raw.fitBy,
        flats: raw.flats,
        bends: raw.bends,
        warnings: raw.warnings,
        sequence: raw.sequence,
        troubleshoot: raw.troubleshoot,
        die: raw.die
      });
      if (!drafted) return null;
      return jobShell(raw, sanitizeInputs(raw), drafted);
    }
    return null;
  }

  function pickInputs(inputs, enums) {
    var out = {};
    if (!inputs || typeof inputs !== "object") return out;
    INPUT_KEYS.forEach(function (k) {
      var v = inputs[k];
      if (k === "flip1" || k === "flip2") {
        if (v === true || v === false) out[k] = v;
        else if (v === "true" || v === "false") out[k] = v === "true";
        return;
      }
      if (typeof v !== "string") {
        if (typeof v === "number" && isFinite(v)) v = String(v);
        else return;
      }
      if (v.length > 40) return;
      if (enums && enums[k] && enums[k].indexOf(v) < 0) return;
      out[k] = v;
    });
    return out;
  }
  function applyOver(base, inputs, enums) {
    var next = {};
    var src = base || {};
    Object.keys(src).forEach(function (k) { next[k] = src[k]; });
    next.flip1 = false;
    next.flip2 = false;
    if (!next.dieTargetUi) next.dieTargetUi = "";
    var picked = pickInputs(inputs, enums);
    Object.keys(picked).forEach(function (k) { next[k] = picked[k]; });
    return next;
  }

  function byNewest(a, b) {
    if ((a.date || "") !== (b.date || "")) return a.date < b.date ? 1 : -1;
    var as = a.savedAt || "", bs = b.savedAt || "";
    if (as !== bs) return as < bs ? 1 : -1;
    return 0;
  }
  function alloyLabel(id) {
    for (var i = 0; i < B.ALLOYS.length; i++) if (B.ALLOYS[i].id === id) return B.ALLOYS[i].label;
    return id || "";
  }
  function shapeLabel(inputs) {
    inputs = inputs || {};
    var fit = inputs.mode === "fit";
    var byWidth = inputs.fitBy === "width";
    var channel = inputs.shape === "channel" || (fit && byWidth);
    var name = channel ? "U-channel" : "One bend";
    if (!fit) return name;
    return name + (byWidth ? ", fit by width" : ", fit by radius");
  }
  function methodLabel(method) {
    if (method === "k") return "K-factor";
    if (method === "ba") return "Typed bend allowance";
    return "AC 43.13 formula (standard)";
  }
  function filterJobs(jobs, q) {
    q = q || {};
    var needle = String(q.text || "").replace(/^\s+|\s+$/g, "").toLowerCase();
    var mat = q.material || "all";
    var from = q.from || "";
    var to = q.to || "";
    var out = [];
    (jobs || []).forEach(function (j) {
      if (!j || !j.inputs) return;
      if (mat !== "all" && j.inputs.alloy !== mat) return;
      if (from && (!j.date || j.date < from)) return;
      if (to && (!j.date || j.date > to)) return;
      if (needle) {
        var hay = [j.name, j.partNo, j.inputs.alloy, alloyLabel(j.inputs.alloy), j.date, formatDate(j.date), j.notes].join(" ").toLowerCase();
        if (hay.indexOf(needle) === -1) return;
      }
      out.push(j);
    });
    out.sort(byNewest);
    return out;
  }

  function exportJson(jobs) {
    return JSON.stringify({ app: "Bend Calculator Job Log", version: 1, exported: new Date().toISOString(), jobs: jobs || [] }, null, 2);
  }
  function parseImport(text) {
    if (typeof text !== "string") return { ok: false, error: "That file couldn't be read as JSON." };
    if (text.length > 30000000) return { ok: false, error: "That file is too big to import on this phone." };
    var parsed;
    try { parsed = JSON.parse(text); }
    catch (e) { return { ok: false, error: "That file couldn't be read as JSON." }; }
    var list = null;
    if (Array.isArray(parsed)) list = parsed;
    else if (parsed && typeof parsed === "object" && Array.isArray(parsed.jobs)) list = parsed.jobs;
    if (!list) return { ok: false, error: "That file isn't a job log export." };
    var jobs = [];
    var skipped = 0;
    var limit = Math.min(list.length, 2000);
    for (var i = 0; i < limit; i++) {
      var job = normalizeJob(list[i]);
      if (!job) skipped++;
      else jobs.push(job);
    }
    return { ok: true, jobs: jobs, skipped: skipped, truncated: list.length > 2000 };
  }
  function contentKey(job) {
    var norm = normalizeJob(job);
    if (!norm) return "";
    norm.id = "";
    return JSON.stringify(norm);
  }
  function mergeJobs(existing, incoming) {
    var seen = {};
    var byId = {};
    var base = (existing || []).map(cloneJob);
    for (var i = 0; i < base.length; i++) {
      if (!base[i].id) continue;
      seen[base[i].id] = true;
      byId[base[i].id] = base[i];
    }
    var added = 0, reidentified = 0, skipped = 0, already = 0;
    (incoming || []).forEach(function (raw) {
      var job = normalizeJob(raw);
      if (!job) { skipped++; return; }
      if (job.id && byId[job.id]) {
        if (contentKey(byId[job.id]) === contentKey(job)) { already++; return; }
        reidentified++;
        job.id = freshId(seen);
      } else if (!job.id || seen[job.id]) {
        job.id = freshId(seen);
      }
      seen[job.id] = true;
      byId[job.id] = job;
      base.push(job);
      added++;
    });
    return { jobs: base, added: added, skipped: skipped, reidentified: reidentified, already: already };
  }
  function settleWrite(previous, next, writeResult) {
    if (!writeResult || !writeResult.ok) {
      var reason = (writeResult && writeResult.reason) || "unavailable";
      return { ok: false, jobs: previous || [], status: reason, message: storageMessage(reason) };
    }
    return { ok: true, jobs: next || [], status: "ok", message: "" };
  }
  function ensureIds(jobs) {
    var seen = {};
    var out = [];
    (jobs || []).forEach(function (j) {
      if (!j || typeof j !== "object") return;
      var copy = cloneJob(j);
      if (!copy.id || seen[copy.id]) copy.id = freshId(seen);
      seen[copy.id] = true;
      out.push(copy);
    });
    return out;
  }
  function writeStoreRecords(objectStore, jobs) {
    var prepared = ensureIds(jobs);
    prepared.forEach(function (j) { objectStore.put(j); });
    return prepared;
  }

  function storageMessage(status) {
    if (status === "full") return "This phone is out of room for the job log. Photos can be big. Delete an old job or remove a photo, then try again. Use Export all jobs to copy what you have onto the Black Box drive.";
    if (status === "unavailable") return "This browser can't store the job log. Jobs stay on screen for this visit only, and they're gone when you close the page. Use Export all jobs to keep a copy.";
    if (status === "unreadable") return "The saved job log on this phone couldn't be read. Saving a new job replaces that unreadable copy. Export isn't available for the old data.";
    return "";
  }

  function createMemoryStore(initial) {
    var data = [];
    (initial || []).forEach(function (j) { data.push(cloneJob(j)); });
    return {
      kind: "memory",
      load: function () {
        var jobs = [];
        data.forEach(function (j) { jobs.push(cloneJob(j)); });
        return Promise.resolve({ jobs: jobs, warning: "" });
      },
      persist: function (jobs) {
        data = [];
        (jobs || []).forEach(function (j) { data.push(cloneJob(j)); });
        return Promise.resolve({ ok: true });
      }
    };
  }
  function createLocalStore(ls, key) {
    var storeKey = key || LS_KEY;
    return {
      kind: "local",
      load: function () {
        var raw;
        try { raw = ls.getItem(storeKey); }
        catch (e) { return Promise.resolve({ jobs: [], warning: "unavailable" }); }
        if (!raw) return Promise.resolve({ jobs: [], warning: "" });
        try {
          var parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) return Promise.resolve({ jobs: [], warning: "unreadable" });
          var jobs = [];
          parsed.forEach(function (row) { var job = normalizeJob(row); if (job) jobs.push(job); });
          return Promise.resolve({ jobs: jobs, warning: "" });
        } catch (e2) {
          return Promise.resolve({ jobs: [], warning: "unreadable" });
        }
      },
      persist: function (jobs) {
        try {
          ls.setItem(storeKey, JSON.stringify(ensureIds(jobs)));
          return Promise.resolve({ ok: true });
        } catch (e) {
          return Promise.resolve({ ok: false, reason: isQuota(e) ? "full" : "unavailable" });
        }
      }
    };
  }

  function openIdb() {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE, { keyPath: "id" });
      };
      req.onsuccess = function () {
        var db = req.result;
        db.onversionchange = function () { db.close(); };
        resolve(db);
      };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error("blocked")); };
    });
  }
  function createIdbStore(db) {
    return {
      kind: "idb",
      load: function () {
        return new Promise(function (resolve, reject) {
          var tx;
          try { tx = db.transaction(DB_STORE, "readonly"); }
          catch (e) { reject(e); return; }
          var settled = false;
          function fail(err) {
            if (settled) return;
            settled = true;
            reject(err || tx.error || new Error("idb"));
          }
          tx.onerror = function () { fail(tx.error); };
          tx.onabort = function () { fail(tx.error); };
          var req = tx.objectStore(DB_STORE).getAll();
          req.onsuccess = function () {
            if (settled) return;
            settled = true;
            var jobs = [];
            (req.result || []).forEach(function (row) { var job = normalizeJob(row); if (job) jobs.push(job); });
            resolve({ jobs: jobs, warning: "" });
          };
          req.onerror = function () { fail(req.error); };
        });
      },
      persist: function (jobs) {
        return new Promise(function (resolve) {
          var tx;
          try { tx = db.transaction(DB_STORE, "readwrite"); }
          catch (e) { resolve({ ok: false, reason: "unavailable" }); return; }
          var store = tx.objectStore(DB_STORE);
          var prepared = ensureIds(jobs);
          var clearReq = store.clear();
          clearReq.onsuccess = function () { writeStoreRecords(store, prepared); };
          tx.oncomplete = function () { resolve({ ok: true }); };
          tx.onerror = function () { resolve({ ok: false, reason: isQuota(tx.error) ? "full" : "unavailable" }); };
          tx.onabort = function () { resolve({ ok: false, reason: isQuota(tx.error) ? "full" : "unavailable" }); };
        });
      }
    };
  }
  function localOrMemory() {
    var ls = null;
    try { ls = (typeof localStorage !== "undefined") ? localStorage : null; }
    catch (e) { ls = null; }
    if (!ls) return Promise.resolve({ store: createMemoryStore(), jobs: [], status: "unavailable" });
    var local = createLocalStore(ls);
    return local.load().then(function (loaded) {
      if (loaded.warning === "unavailable") return { store: createMemoryStore(), jobs: [], status: "unavailable" };
      return { store: local, jobs: loaded.jobs, status: loaded.warning === "unreadable" ? "unreadable" : "ok" };
    });
  }
  function openStore() {
    if (typeof indexedDB === "undefined" || !indexedDB) return localOrMemory();
    return openIdb().then(function (db) {
      var idbStore = createIdbStore(db);
      return idbStore.load().then(function (loaded) {
        if (loaded.jobs.length) return { store: idbStore, jobs: loaded.jobs, status: "ok" };
        var ls = null;
        try { ls = (typeof localStorage !== "undefined") ? localStorage : null; }
        catch (e) { ls = null; }
        if (!ls) return { store: idbStore, jobs: [], status: "ok" };
        var local = createLocalStore(ls);
        return local.load().then(function (fromLocal) {
          if (!fromLocal.jobs.length) {
            return { store: idbStore, jobs: [], status: fromLocal.warning === "unreadable" ? "unreadable" : "ok" };
          }
          return idbStore.persist(fromLocal.jobs).then(function (res) {
            if (!res.ok) return { store: local, jobs: fromLocal.jobs, status: res.reason || "full" };
            try { ls.removeItem(LS_KEY); } catch (e2) {}
            return { store: idbStore, jobs: fromLocal.jobs, status: "ok" };
          });
        });
      });
    }).catch(function () { return localOrMemory(); });
  }

  return {
    INPUT_KEYS: INPUT_KEYS,
    INPUT_ENUMS: INPUT_ENUMS,
    LS_KEY: LS_KEY,
    DB_NAME: DB_NAME,
    capture: capture,
    pickInputs: pickInputs,
    applyOver: applyOver,
    filterJobs: filterJobs,
    exportJson: exportJson,
    parseImport: parseImport,
    mergeJobs: mergeJobs,
    settleWrite: settleWrite,
    ensureIds: ensureIds,
    writeStoreRecords: writeStoreRecords,
    normalizeJob: normalizeJob,
    cloneJob: cloneJob,
    createMemoryStore: createMemoryStore,
    createLocalStore: createLocalStore,
    openStore: openStore,
    storageMessage: storageMessage,
    alloyLabel: alloyLabel,
    shapeLabel: shapeLabel,
    methodLabel: methodLabel,
    formatDate: formatDate,
    todayIso: todayIso,
    dieType: dieType,
    safePhoto: function (p) { return cleanPhoto(p, false).photo; }
  };
});
