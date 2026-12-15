// Registers the service worker (offline copy) and keeps a small status line current. Skipped on file:// where workers don't exist.
(function () {
  "use strict";
  var el = document.getElementById("swStatus");
  var ready = false, failed = false;
  function paint() {
    if (!el) return;
    if (!navigator.onLine) el.textContent = ready ? "No signal right now. It still works." : "No signal right now.";
    else if (failed) el.textContent = "Offline copy could not be saved on this browser. It still works while you have signal.";
    else if (ready) el.textContent = "Saved on this phone. It works with no signal.";
    else el.textContent = "";
  }
  window.addEventListener("online", paint);
  window.addEventListener("offline", paint);
  if (!("serviceWorker" in navigator) || location.protocol === "file:") return;
  var hadController = !!navigator.serviceWorker.controller;
  var refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", function () {
    if (!hadController) { hadController = true; return; }
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () { failed = true; paint(); });
    navigator.serviceWorker.ready.then(function () { ready = true; paint(); });
  });
})();
