/* Job log screens. The calculator stays in app.js. Numbers are read back from a saved job; they are not recalculated here. */
(function () {
  "use strict";
  var JL = window.BendJobLog;
  if (!JL) return;

  var INPUT_LABELS = {
    mode: "Mode", fitBy: "Fit by", shape: "Shape", alloy: "Alloy", T: "Thickness T", R: "Inside radius R typed",
    angle: "Angle", angleMeaning: "Angle means", legConvention: "Leg heights", leg1: "Leg 1", leg2: "Leg 2",
    flange1: "Flange 1 height", flange2: "Flange 2 height", web: "Web width",
    outerR: "Existing inside radius", outerT: "Existing thickness", fitWidth: "Existing inside width", existingR: "Existing corner radius",
    method: "Bend allowance method", K: "K-factor", customBA: "Typed bend allowance",
    dieTargetUi: "Die target is", dieTargetR: "Die target radius", dieR: "Die (nose) radius",
    flip1: "Bend 1 clamped side flipped", flip2: "Bend 2 clamped side flipped"
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function kv(label, value, unit) {
    if (value === undefined || value === null || value === "") return "";
    return "<span>" + esc(label) + '</span><span class="v">' + esc(value) + (unit || "") + "</span>";
  }

  function shrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      if (!file) { reject(new Error("file")); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("read")); };
      reader.onload = function () {
        var url = typeof reader.result === "string" ? reader.result : "";
        if (url.indexOf("data:image/") !== 0) { reject(new Error("type")); return; }
        var img = new Image();
        img.onload = function () {
          var max = 900;
          var w = img.naturalWidth || img.width || 1;
          var h = img.naturalHeight || img.height || 1;
          var scale = Math.min(1, max / Math.max(w, h));
          var c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(w * scale));
          c.height = Math.max(1, Math.round(h * scale));
          var ctx = c.getContext("2d");
          if (!ctx) { reject(new Error("canvas")); return; }
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, c.width, c.height);
          ctx.drawImage(img, 0, 0, c.width, c.height);
          var out = c.toDataURL("image/jpeg", 0.72);
          if (!out || out.indexOf("data:image/jpeg") !== 0) { reject(new Error("encode")); return; }
          resolve(out);
        };
        img.onerror = function () { reject(new Error("img")); };
        img.src = url;
      };
      reader.readAsDataURL(file);
    });
  }

  function mount(api) {
    api = api || {};
    var jobs = [];
    var store = null;
    var status = "loading";
    var ready = false;
    var detailId = "";
    var confirmDelete = false;
    var pendingPhoto = "";
    var photoBusy = false;
    var chain = Promise.resolve();
    var saving = false;
    var storagePersistAsked = false;

    fillMaterials();
    bindStatic();
    var storeReady = JL.openStore().then(function (opened) {
      store = opened.store;
      if (jobs.length) {
        var seen = {};
        jobs.forEach(function (j) { seen[j.id] = true; });
        (opened.jobs || []).forEach(function (j) { if (j && !seen[j.id]) jobs.push(j); });
      } else {
        jobs = opened.jobs || [];
      }
      status = opened.status || "ok";
      ready = true;
      paintNotice();
      if (!$("logRoot").classList.contains("hidden") && !detailId) renderList();
      return opened;
    }).catch(function () {
      store = JL.createMemoryStore(jobs);
      status = "unavailable";
      ready = true;
      paintNotice();
    });

    function setSaveMsg(text) {
      var el = $("saveMsg");
      if (el) el.textContent = text || "";
    }
    function setLogMsg(text) {
      var el = $("logMsg");
      if (el) el.textContent = text || "";
    }
    function setCalcMsg(text) {
      var el = $("calcMsg");
      if (!el) return;
      if (!text) { el.textContent = ""; el.classList.add("hidden"); return; }
      el.textContent = text;
      el.classList.remove("hidden");
    }
    function paintNotice() {
      var el = $("storageNotice");
      if (!el) return;
      var text = JL.storageMessage(status);
      if (!text) { el.textContent = ""; el.classList.add("hidden"); return; }
      el.textContent = text;
      el.classList.remove("hidden");
    }
    function askStoragePersist() {
      if (storagePersistAsked) return;
      storagePersistAsked = true;
      try {
        if (navigator.storage && typeof navigator.storage.persist === "function") navigator.storage.persist();
      } catch (e) {}
    }
    function writeJobs(buildNext) {
      var resultP = chain.then(function () { return storeReady; }).then(function () {
        var previous = jobs.map(function (j) { return JL.cloneJob(j); });
        var next = typeof buildNext === "function" ? buildNext(previous) : buildNext;
        var snapshot = JL.ensureIds((next || []).map(function (j) { return JL.cloneJob(j); }));
        if (!store) return JL.settleWrite(previous, snapshot, { ok: false, reason: "unavailable" });
        return store.persist(snapshot).then(function (res) {
          return JL.settleWrite(previous, snapshot, res || { ok: false, reason: "unavailable" });
        });
      }).catch(function () {
        return JL.settleWrite(jobs.map(function (j) { return JL.cloneJob(j); }), [], { ok: false, reason: "unavailable" });
      }).then(function (settled) {
        jobs = (settled.jobs || []).map(function (j) { return JL.cloneJob(j); });
        status = settled.ok ? "ok" : (settled.status || "unavailable");
        paintNotice();
        return settled;
      });
      chain = resultP.then(function () { return null; }, function () { return null; });
      return resultP;
    }
    function findJob(id) {
      for (var i = 0; i < jobs.length; i++) if (jobs[i].id === id) return jobs[i];
      return null;
    }
    function press(calcOn) {
      $("tabCalc").setAttribute("aria-pressed", calcOn ? "true" : "false");
      $("tabLog").setAttribute("aria-pressed", calcOn ? "false" : "true");
    }
    function showCalc() {
      $("calcRoot").classList.remove("hidden");
      $("logRoot").classList.add("hidden");
      press(true);
      detailId = "";
      confirmDelete = false;
      window.scrollTo(0, 0);
    }
    function showLogList() {
      $("calcRoot").classList.add("hidden");
      $("logRoot").classList.remove("hidden");
      $("jobListWrap").classList.remove("hidden");
      $("jobDetail").classList.add("hidden");
      press(false);
      detailId = "";
      confirmDelete = false;
      renderList();
      window.scrollTo(0, 0);
    }
    function showLogDetail(id) {
      detailId = id;
      confirmDelete = false;
      $("calcRoot").classList.add("hidden");
      $("logRoot").classList.remove("hidden");
      $("jobListWrap").classList.add("hidden");
      $("jobDetail").classList.remove("hidden");
      press(false);
      renderDetail();
      window.scrollTo(0, 0);
    }

    function renderList() {
      var list = $("jobList");
      var count = $("jobCount");
      if (!list || !count) return;
      if (!ready) {
        count.textContent = "";
        list.innerHTML = '<p class="hint">Loading saved jobs...</p>';
        return;
      }
      if (!jobs.length) {
        count.textContent = "No saved jobs yet.";
        list.innerHTML = '<p class="hint" data-testid="job-empty">No saved jobs yet. On the calculator, tap Save to job log.</p>';
        return;
      }
      var shown = JL.filterJobs(jobs, {
        text: $("jobSearch").value,
        material: $("jobMaterial").value,
        from: $("jobFrom").value,
        to: $("jobTo").value
      });
      if (!shown.length) {
        count.textContent = "0 of " + jobs.length + " shown.";
        list.innerHTML = '<p class="hint" data-testid="job-empty">No jobs match that search.</p>';
        return;
      }
      count.textContent = shown.length + " of " + jobs.length + " shown, newest first.";
      list.innerHTML = shown.map(function (j) { return cardHtml(j); }).join("");
      var cards = list.querySelectorAll("[data-open]");
      for (var i = 0; i < cards.length; i++) {
        cards[i].addEventListener("click", function () { showLogDetail(this.getAttribute("data-open")); });
      }
    }
    function cardHtml(j) {
      var photo = JL.safePhoto(j.photo);
      var thumb = photo
        ? '<img class="thumb" data-testid="job-thumb" alt="" src="' + photo + '">'
        : '<span class="thumb-empty">No photo</span>';
      var part = j.partNo ? esc(j.partNo) + " · " : "";
      var total = j.result && j.result.total ? esc(j.result.total) : "—";
      return '<button type="button" class="jobcard" data-testid="job-card" data-open="' + esc(j.id) + '"><span class="jobrow">' + thumb +
        '<span class="jobtext"><span class="jobname">' + esc(j.name) + "</span>" +
        '<span class="jobmeta">' + part + esc(JL.formatDate(j.date)) + "</span>" +
        '<span class="jobmeta">' + esc(JL.alloyLabel(j.inputs.alloy)) + " · T " + esc(j.inputs.T) + " · " + esc(JL.shapeLabel(j.inputs)) + "</span>" +
        '<span class="jobflat"><span class="small">Flat cut </span>' + total + '"</span></span></span></button>';
    }

    function renderDetail() {
      var host = $("jobDetail");
      var job = findJob(detailId);
      if (!job) { showLogList(); return; }
      host.innerHTML = detailHtml(job);
      var buttons = host.querySelectorAll("[data-act]");
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].addEventListener("click", onDetailAct);
      }
    }
    function onDetailAct() {
      var act = this.getAttribute("data-act");
      var job = findJob(detailId);
      if (act === "back") { showLogList(); return; }
      if (!job) { showLogList(); return; }
      if (act === "load") {
        if (api.applyInputs) api.applyInputs(job.inputs);
        showCalc();
        setCalcMsg('Loaded "' + job.name + '" into the calculator.');
        $("saveCard").classList.add("hidden");
        return;
      }
      if (act === "delete") { confirmDelete = true; renderDetail(); return; }
      if (act === "keep") { confirmDelete = false; renderDetail(); return; }
      if (act === "confirm-delete") {
        var name = job.name;
        var id = job.id;
        writeJobs(function (current) {
          return current.filter(function (j) { return j.id !== id; });
        }).then(function (settled) {
          if (!settled.ok) {
            confirmDelete = false;
            setLogMsg(settled.message);
            if (findJob(id)) renderDetail();
            else showLogList();
            return;
          }
          confirmDelete = false;
          detailId = "";
          setLogMsg('Deleted "' + name + '".');
          showLogList();
        });
      }
    }
    function detailHtml(job) {
      var inputs = job.inputs || {};
      var result = job.result || {};
      var fit = inputs.mode === "fit";
      var byWidth = fit && inputs.fitBy === "width";
      var byRadius = fit && inputs.fitBy === "radius";
      var channel = inputs.shape === "channel" || byWidth;
      var h = '<button type="button" class="btn" data-act="back">Back to jobs</button>';
      h += '<section class="card" style="margin-top:12px">';
      h += '<div class="jobname" style="font-size:24px">' + esc(job.name) + "</div>";
      h += '<p class="small">' + (job.partNo ? "Part " + esc(job.partNo) + " · " : "") + esc(JL.formatDate(job.date)) + "</p>";
      h += '<div class="small">Flat cut length</div><div class="big" data-testid="shop-total">' + esc(result.total || "—") + '"</div>';
      var photo = JL.safePhoto(job.photo);
      if (photo) h += '<img class="shopphoto" data-testid="shop-photo" alt="Photo of ' + esc(job.name) + '" src="' + photo + '">';
      h += "<h3>Inputs</h3><div class=\"kvs\">";
      h += kv("Mode", JL.shapeLabel(inputs));
      h += kv("Alloy", JL.alloyLabel(inputs.alloy));
      h += kv("Thickness T", inputs.T, '"');
      if (!byRadius) h += kv("Inside bend radius R", inputs.R, '"');
      if (byRadius) {
        h += kv("Existing inside radius", inputs.outerR, '"');
        h += kv("Existing thickness", inputs.outerT, '"');
      }
      if (channel) h += kv("Bend angle", "90", "\u00b0");
      else h += kv("Bend angle (" + (inputs.angleMeaning === "included" ? "included" : "bend") + ")", inputs.angle, "\u00b0");
      h += kv("Leg heights measured", inputs.legConvention === "inside" ? "Inside" : "Outside (mold line)");
      if (channel) {
        h += kv("Flange 1 height", inputs.flange1, '"');
        if (byWidth) h += kv("Existing inside width", inputs.fitWidth, '"');
        else h += kv("Web width", inputs.web, '"');
        h += kv("Flange 2 height", inputs.flange2, '"');
        if (byWidth) h += kv("Existing corner radius", inputs.existingR, '"');
      } else {
        h += kv("Leg 1", inputs.leg1, '"');
        h += kv("Leg 2", inputs.leg2, '"');
      }
      h += kv("Bend allowance method", JL.methodLabel(inputs.method));
      if (inputs.method === "k") h += kv("K-factor", inputs.K);
      if (inputs.method === "ba") h += kv("Typed bend allowance", inputs.customBA, '"');
      h += "</div>";

      h += "<h3>Calculated results</h3><div class=\"kvs\">";
      h += kv("Bend allowance BA (each bend)", result.BA, '"');
      h += kv("Setback SB (mold line)", result.SB, '"');
      h += kv("Inside setback", result.SBin, '"');
      h += kv("Inside radius used", result.R, '"');
      h += "</div>";
      h += "<h3>Flat lengths (edge to bend line)</h3><div class=\"kvs\">";
      (result.flats || []).forEach(function (f) { h += kv(f.label, f.value, '"'); });
      h += "</div>";

      h += "<h3>Bend lines and sight lines</h3>";
      h += '<p class="small">Measured from the ' + esc((result.flats && result.flats[0] && result.flats[0].label) || "first") + " edge. Your setup is the line that was selected. The other line is if you clamp the other side.</p>";
      (result.bends || []).forEach(function (b) {
        h += '<div class="bend" data-testid="shop-bend-' + esc(b.n) + '"><b>Bend ' + esc(b.n) + "</b>";
        h += '<div>Bend line <span class="bendline mono">' + esc(b.start) + '</span> to <span class="bendline mono">' + esc(b.end) + "</span></div>";
        h += '<div class="opts">';
        (b.options || []).forEach(function (o) {
          h += '<div class="opt' + (o.current ? " cur" : "") + '"><span class="mk ' + (o.current ? "mk-cur" : "mk-alt") + '"></span><span class="optlbl">' +
            esc(o.label) + (o.current ? ' <b class="tag">your setup</b>' : "") + '</span><span class="optval mono">' + esc(o.sight) + "</span></div>";
        });
        h += "</div>";
        if (b.sightOutside && b.sightNote) h += '<div class="box warn">&#9888; ' + esc(b.sightNote) + "</div>";
        h += "</div>";
      });

      (result.warnings || []).forEach(function (w) { h += '<div class="box warn">&#9888; ' + esc(w) + "</div>"; });
      (result.notes || []).forEach(function (n) { h += '<div class="box info">' + esc(n) + "</div>"; });
      h += '<div class="box warn"><b>Check this on a scrap test bend before cutting real parts.</b></div>';

      if ((result.sequence && result.sequence.length) || (result.troubleshoot && result.troubleshoot.length)) {
        h += '<div class="seq"><h3>Bend sequence</h3>';
        if (result.sequence && result.sequence.length) {
          h += '<ol class="seqlist">';
          result.sequence.forEach(function (s) {
            h += "<li><b>" + esc(s.title) + "</b><span>" + esc(s.text) + "</span></li>";
          });
          h += "</ol>";
        }
        if (result.troubleshoot && result.troubleshoot.length) {
          h += '<div class="trouble"><b>If a leg comes out wrong</b><ul>';
          result.troubleshoot.forEach(function (t) { h += "<li>" + esc(t) + "</li>"; });
          h += "</ul></div>";
        }
        h += "</div>";
      }

      if (result.die) {
        h += "<h3>Die and shim notes</h3>";
        if (result.die.ok === false) {
          h += '<p class="hint">Die compensation wasn\'t filled in, so there\'s no shim note on this job.</p>';
        } else {
          var targetWord = result.die.targetUi === "outside" ? "outside" : (result.die.targetUi === "inside" ? "inside" : "");
          h += '<div class="kvs">';
          h += kv("Target radius" + (targetWord ? " (" + targetWord + ")" : ""), result.die.targetR, '"');
          h += kv("Die (nose) radius", result.die.dieR, '"');
          h += kv("Required inside R", result.die.requiredR, '"');
          h += kv("Shim (stack) needed", result.die.shim, '"');
          h += "</div>";
          if (result.die.suggestion) h += "<p>" + esc(result.die.suggestion) + "</p>";
          (result.die.warnings || []).forEach(function (w) { h += '<div class="box warn">&#9888; ' + esc(w) + "</div>"; });
          if (result.die.steps && result.die.steps.length) {
            h += '<p class="small mono">' + result.die.steps.map(function (s) { return esc(s.text || s.title || ""); }).join(" | ") + "</p>";
          }
        }
      }

      h += "<h3>Shop notes</h3><p>" + (job.notes ? esc(job.notes) : "No notes.") + "</p>";
      h += '<details><summary>All saved inputs</summary><div class="kvs">';
      JL.INPUT_KEYS.forEach(function (k) {
        var v = inputs[k];
        if (v === "" || v === false || v === null || v === undefined) return;
        h += kv(INPUT_LABELS[k] || k, v === true ? "Yes" : String(v));
      });
      h += "</div></details>";
      h += '<p class="hint">To change the numbers, load this part into the calculator, then save it again.</p>';
      h += '<div class="stackbtns"><button type="button" class="btn primary" data-act="load" data-testid="load-job">Load into calculator</button></div>';
      h += '<div class="stackbtns">';
      if (confirmDelete) {
        h += '<button type="button" class="btn danger" data-act="confirm-delete" data-testid="confirm-delete">Yes, delete this job</button>';
        h += '<button type="button" class="btn" data-act="keep">Keep it</button>';
      } else {
        h += '<button type="button" class="btn" data-act="delete" data-testid="delete-job">Delete this job</button>';
      }
      h += "</div></section>";
      return h;
    }

    function hidePreview() {
      pendingPhoto = "";
      var img = $("jobPhotoPreview");
      img.classList.add("hidden");
      img.removeAttribute("src");
      $("jobPhotoClear").classList.add("hidden");
    }
    function showPreview(url) {
      var img = $("jobPhotoPreview");
      img.src = url;
      img.classList.remove("hidden");
      $("jobPhotoClear").classList.remove("hidden");
    }
    function openSave() {
      if (!api.resultReady || !api.resultReady()) {
        setSaveMsg("Fix the numbers first. There's no answer to save yet.");
        $("saveCard").classList.remove("hidden");
        $("saveCard").scrollIntoView(true);
        return;
      }
      if (!$("jobDate").value) $("jobDate").value = JL.todayIso();
      setSaveMsg("");
      $("saveCard").classList.remove("hidden");
      $("saveCard").scrollIntoView(true);
      $("jobName").focus();
    }
    function confirmSave() {
      if (photoBusy) { setSaveMsg("Still reading the photo."); return; }
      if (!api.resultReady || !api.resultReady()) {
        setSaveMsg("Fix the numbers first. There's no answer to save yet.");
        return;
      }
      var res = JL.capture(api.getInputs ? api.getInputs() : {}, {
        name: $("jobName").value,
        partNo: $("jobPartNo").value,
        date: $("jobDate").value,
        notes: $("jobNotes").value,
        photo: pendingPhoto
      });
      if (!res.ok) {
        setSaveMsg(res.error);
        if (res.error.indexOf("name") !== -1) $("jobName").focus();
        return;
      }
      if (saving) return;
      saving = true;
      askStoragePersist();
      var saved = res.job;
      setSaveMsg("Saving...");
      writeJobs(function (current) { return [saved].concat(current); }).then(function (settled) {
        saving = false;
        if (!settled.ok) {
          setSaveMsg(settled.message);
          $("saveCard").classList.remove("hidden");
          return;
        }
        $("jobName").value = "";
        $("jobPartNo").value = "";
        $("jobNotes").value = "";
        $("jobDate").value = "";
        hidePreview();
        $("saveCard").classList.add("hidden");
        setSaveMsg('Saved "' + saved.name + '".');
        setLogMsg('Saved "' + saved.name + '".');
        showLogDetail(saved.id);
      });
    }
    function onPhoto(e) {
      var file = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!file) return;
      photoBusy = true;
      setSaveMsg("Reading the photo...");
      shrinkPhoto(file).then(function (url) {
        photoBusy = false;
        pendingPhoto = url;
        showPreview(url);
        setSaveMsg("");
      }, function () {
        photoBusy = false;
        setSaveMsg("That picture couldn't be read. Try another one.");
      });
    }
    function download(name, text) {
      var blob = new Blob([text], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.parentNode.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }
    function fillMaterials() {
      var sel = $("jobMaterial");
      if (!sel || sel.options.length) return;
      var first = document.createElement("option");
      first.value = "all";
      first.textContent = "All materials";
      sel.appendChild(first);
      window.BendCalc.ALLOYS.forEach(function (a) {
        var opt = document.createElement("option");
        opt.value = a.id;
        opt.textContent = a.label;
        sel.appendChild(opt);
      });
    }
    function bindStatic() {
      $("tabCalc").addEventListener("click", showCalc);
      $("tabLog").addEventListener("click", showLogList);
      $("cancelSaveBtn").addEventListener("click", function () {
        $("saveCard").classList.add("hidden");
        setSaveMsg("");
      });
      $("confirmSaveBtn").addEventListener("click", confirmSave);
      $("jobName").addEventListener("keydown", function (e) {
        if (e.key === "Enter") { e.preventDefault(); confirmSave(); }
      });
      $("jobCameraBtn").addEventListener("click", function () { $("jobCamera").click(); });
      $("jobFileBtn").addEventListener("click", function () { $("jobFile").click(); });
      $("jobCamera").addEventListener("change", onPhoto);
      $("jobFile").addEventListener("change", onPhoto);
      $("jobPhotoClear").addEventListener("click", hidePreview);
      $("jobSearch").addEventListener("input", renderList);
      $("jobMaterial").addEventListener("change", renderList);
      $("jobFrom").addEventListener("change", renderList);
      $("jobTo").addEventListener("change", renderList);
      $("clearFiltersBtn").addEventListener("click", function () {
        $("jobSearch").value = "";
        $("jobMaterial").value = "all";
        $("jobFrom").value = "";
        $("jobTo").value = "";
        renderList();
      });
      $("exportJobsBtn").addEventListener("click", function () {
        download("bend-job-log-" + JL.todayIso() + ".json", JL.exportJson(jobs));
        setLogMsg("Exported " + jobs.length + " job" + (jobs.length === 1 ? "" : "s") + ". Copy that file to the Black Box drive.");
      });
      $("importJobsBtn").addEventListener("click", function () { $("importFile").click(); });
      $("importFile").addEventListener("change", function () {
        var file = $("importFile").files && $("importFile").files[0];
        $("importFile").value = "";
        if (!file) return;
        var reader = new FileReader();
        reader.onerror = function () { setLogMsg("That file couldn't be read."); };
        reader.onload = function () {
          var parsed = JL.parseImport(String(reader.result || ""));
          if (!parsed.ok) { setLogMsg(parsed.error); return; }
          var merged = null;
          writeJobs(function (current) {
            merged = JL.mergeJobs(current, parsed.jobs);
            return merged.jobs;
          }).then(function (settled) {
            if (!settled.ok) {
              setLogMsg(settled.message);
              if (!detailId) renderList();
              return;
            }
            var msg = "Imported " + merged.added + " job" + (merged.added === 1 ? "" : "s") + ".";
            if (merged.already) msg += " " + merged.already + (merged.already === 1 ? " is already here." : " are already here.");
            if (merged.reidentified) msg += " " + merged.reidentified + " matched an id already saved but the numbers differ, so " + (merged.reidentified === 1 ? "it got a new id." : "they got new ids.");
            var skipped = (parsed.skipped || 0) + (merged.skipped || 0);
            if (skipped) msg += " " + skipped + " row" + (skipped === 1 ? " was" : "s were") + " skipped.";
            if (parsed.truncated) msg += " Only the first 2000 jobs were read.";
            setLogMsg(msg);
            if (!detailId) renderList();
          });
        };
        reader.readAsText(file);
      });
    }

    window.BendJobLogUI.openSave = openSave;
  }

  window.BendJobLogUI = { mount: mount, shrinkPhoto: shrinkPhoto };
})();
