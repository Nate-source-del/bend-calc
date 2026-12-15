#!/usr/bin/env python3
"""PWA checks for pwa/ . Mobile 412x915 (isMobile, touch), served over http://localhost (a secure context), under the
sub-path /bend-calc/ like GitHub Pages. Needs the server from: cd /tmp/pwa-sub && python3 -m http.server 18765
(/tmp/pwa-sub/bend-calc is a symlink to pwa/).  Run: python3 pwa-check.py"""
import json, os, re, shutil, sys, threading, functools, http.server, socketserver, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIR = ROOT
SHOTS = os.environ.get("PWA_SHOTS") or "/tmp/bend-pwa-shots"
os.makedirs(SHOTS, exist_ok=True)
EXE = next(p for p in [os.environ.get("CHROME"), "/usr/local/bin/google-chrome", "/usr/bin/google-chrome",
    "/home/box/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"] if p and os.path.exists(p))
# Serve this repo at /bend-calc/ the way GitHub Pages does, unless a server is already up.
if os.environ.get("PWA_URL"):
    BASE = os.environ["PWA_URL"]
else:
    sub = "/tmp/pwa-sub"
    shutil.rmtree(sub, ignore_errors=True)
    os.makedirs(sub)
    os.symlink(ROOT, os.path.join(sub, "bend-calc"))
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=sub)
    handler.log_message = lambda *a, **k: None
    socketserver.TCPServer.allow_reuse_address = True
    boot = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=boot.serve_forever, daemon=True).start()
    BASE = "http://127.0.0.1:%d/bend-calc/" % boot.server_address[1]
fails, n = [], 0
def check(c, name, extra=""):
    global n; n += 1
    if not c: fails.append(name); print("FAIL:", name, extra)
    else: print("ok  :", name)
def num(p, tid): return p.locator("[data-testid=%s]" % tid).first.inner_text().replace('"', "").strip()

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=EXE, args=["--no-sandbox", "--disable-dev-shm-usage"])
    ctx = b.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=2)
    errs, reqs = [], []
    p = ctx.new_page()
    p.on("console", lambda m: errs.append(m.type + ": " + m.text) if m.type in ("error", "warning") else None)
    p.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
    p.on("request", lambda r: reqs.append(r.url))
    p.goto(BASE); p.wait_for_selector("[data-testid=r-total]")
    check(p.evaluate("window.isSecureContext") is True, "localhost is a secure context")
    check(num(p, "r-total") == "2.405", "page renders and calculates (2.405)")

    # ---- manifest
    href = p.evaluate("document.querySelector('link[rel=manifest]').href")
    man = p.evaluate("u => fetch(u).then(r => r.json())", href)
    check(href == BASE + "manifest.webmanifest", "manifest link is relative to the sub-path", href)
    check(man["name"] == "Bend Calculator" and man["short_name"] == "Bend Calc", "manifest name / short_name")
    check(man["display"] == "standalone" and man["start_url"] == "./" and man["scope"] == "./", "manifest display standalone, start_url ./ scope ./")
    check(bool(re.match(r"^#[0-9a-f]{6}$", man["theme_color"])) and bool(re.match(r"^#[0-9a-f]{6}$", man["background_color"])), "manifest theme + background colors", (man["theme_color"], man["background_color"]))
    sizes = {(i["sizes"], i["purpose"]) for i in man["icons"]}
    check(sizes == {("192x192", "any"), ("512x512", "any"), ("512x512", "maskable")}, "manifest icons 192 / 512 / maskable 512", sizes)
    for i in man["icons"]:
        u = BASE + i["src"]
        info = p.evaluate("""u => new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res(null); im.src = u; })""", u)
        want = int(i["sizes"].split("x")[0])
        check(info == [want, want], "icon loads at declared size: " + i["src"], info)
    ati = p.evaluate("document.querySelector('link[rel=apple-touch-icon]').href")
    ai = p.evaluate("""u => new Promise(res => { const im = new Image(); im.onload = () => res([im.naturalWidth, im.naturalHeight]); im.onerror = () => res(null); im.src = u; })""", ati)
    check(ai == [180, 180], "apple-touch-icon loads, 180x180", ai)
    metas = p.evaluate("Object.fromEntries(Array.from(document.querySelectorAll('meta[name]')).map(m => [m.name, m.content]))")
    check(metas.get("apple-mobile-web-app-capable") == "yes" and metas.get("apple-mobile-web-app-status-bar-style") and metas.get("apple-mobile-web-app-title") == "Bend Calc", "iOS meta tags", metas)

    # ---- service worker
    st = p.evaluate("""async () => { const reg = await navigator.serviceWorker.ready; return { state: reg.active && reg.active.state, scope: reg.scope, script: reg.active && reg.active.scriptURL, controlled: !!navigator.serviceWorker.controller }; }""")
    check(st["state"] == "activated" and st["scope"] == BASE and st["script"] == BASE + "sw.js", "service worker registered and active", st)
    p.reload(); p.wait_for_selector("[data-testid=r-total]")
    check(p.evaluate("!!navigator.serviceWorker.controller"), "page is controlled by the service worker after reload")
    cinfo = p.evaluate("""async () => { const keys = await caches.keys(); const out = {}; for (const k of keys) { const c = await caches.open(k); out[k] = (await c.keys()).map(r => new URL(r.url).pathname); } return out; }""")
    names = list(cinfo.keys())
    check(len(names) == 1 and re.match(r"^bend-calc-[0-9a-f]{10}$", names[0]), "one versioned cache", names)
    cached = set(cinfo[names[0]])
    need = {"/bend-calc/", "/bend-calc/index.html", "/bend-calc/styles.css", "/bend-calc/bend.js", "/bend-calc/app.js", "/bend-calc/joblog.js", "/bend-calc/joblog-ui.js", "/bend-calc/register-sw.js", "/bend-calc/manifest.webmanifest",
            "/bend-calc/icons/icon-192.png", "/bend-calc/icons/icon-512.png", "/bend-calc/icons/icon-maskable-512.png", "/bend-calc/icons/apple-touch-icon.png"}
    check(need <= cached, "everything is precached", need - cached)
    check("Saved on this phone" in p.locator("[data-testid=sw-status]").inner_text(), "page says it is saved for offline", p.locator("[data-testid=sw-status]").inner_text())
    p.screenshot(path=SHOTS + "/pwa-01-main.png", full_page=True)

    # ---- installability (Chrome DevTools Protocol)
    cdp = ctx.new_cdp_session(p)
    cdp.send("Page.enable")
    time.sleep(1.5)
    try:
        res = cdp.send("Page.getInstallabilityErrors")
        print("Page.getInstallabilityErrors ->", json.dumps(res))
        # Headless Chrome reports in-incognito, which is the browser, not the manifest.
        install_errs = [e for e in (res.get("installabilityErrors") or []) if e.get("errorId") != "in-incognito"]
        check(install_errs == [], "installability errors list is empty", res)
    except Exception as ex:
        print("Page.getInstallabilityErrors raised:", ex); check(False, "getInstallabilityErrors ran", str(ex))
    try:
        am = cdp.send("Page.getAppManifest")
        print("Page.getAppManifest url:", am.get("url"), "errors:", json.dumps(am.get("errors")))
        check(am.get("errors") == [] and am.get("url") == BASE + "manifest.webmanifest", "Chrome parsed the manifest with no errors", am.get("errors"))
    except Exception as ex:
        print("getAppManifest raised:", ex)

    cdp.detach()
    # ---- offline: reload still renders and calculates
    ctx.set_offline(True)
    p.reload(); p.wait_for_selector("[data-testid=r-total]")
    check(num(p, "r-total") == "2.405" and p.locator("h1").inner_text() == "Bend Calculator", "OFFLINE reload renders + calculates")
    check("No signal right now" in p.locator("[data-testid=sw-status]").inner_text(), "OFFLINE: status line says so", p.locator("[data-testid=sw-status]").inner_text())
    p.fill("#leg1", "2.0")
    check(num(p, "r-total") == "2.905", "OFFLINE: editing a field recalculates (leg1 2.0 -> 2.905)", num(p, "r-total"))
    p.tap(".seg[data-key=mode] button[data-val=fit]"); p.tap(".seg[data-key=fitBy] button[data-val=width]")
    p.fill("#fitWidth", "0.95"); p.fill("#flange1", "0.73"); p.fill("#flange2", "0.25")
    check(num(p, "r-total") == "1.739" and num(p, "b1-sight") == "0.667" and num(p, "b2-sight") == "1.553", "OFFLINE: fit-by-width acceptance case (1.739 / .667 / 1.553)")
    p.evaluate("window.scrollTo(0,0)")
    p.screenshot(path=SHOTS + "/pwa-02-offline.png", full_page=True)
    off_reqs = [u for u in reqs if not u.startswith(BASE)]
    check(not off_reqs, "no requests left the app origin", off_reqs)

    # ---- persistence across reload (still offline), then Reset
    p.fill("#T", "0.040"); p.select_option("#alloy", "7075-T6"); p.tap("[data-testid=flip-1]")
    exp_total, exp_sight = num(p, "r-total"), num(p, "b1-sight")
    p.reload(); p.wait_for_selector("[data-testid=r-total]")
    ok_state = (p.input_value("#T") == "0.040" and p.input_value("#alloy") == "7075-T6" and p.input_value("#fitWidth") == "0.95"
                and p.locator(".seg[data-key=mode] button[data-val=fit]").get_attribute("aria-pressed") == "true"
                and p.locator(".seg[data-key=fitBy] button[data-val=width]").get_attribute("aria-pressed") == "true")
    check(ok_state, "inputs, modes, toggles persist across a reload")
    check(num(p, "r-total") == exp_total and num(p, "b1-sight") == exp_sight, "restored answer matches (flip kept)", (num(p, "r-total"), exp_total, num(p, "b1-sight"), exp_sight))
    p.evaluate("window.scrollTo(0,0)")
    p.screenshot(path=SHOTS + "/pwa-03-restored.png", full_page=True)
    p.tap("#resetBtn")
    check(p.evaluate("localStorage.getItem('bendcalc.v1')") is None, "Reset clears the saved state")
    check(p.input_value("#T") == "0.032" and num(p, "r-total") == "2.405", "Reset restores the examples")
    p.reload(); p.wait_for_selector("[data-testid=r-total]")
    check(p.input_value("#T") == "0.032" and p.input_value("#leg1") == "1.5", "after Reset + reload: still the examples")
    # corrupted storage
    p.evaluate("localStorage.setItem('bendcalc.v1', '{oops')"); p.reload(); p.wait_for_selector("[data-testid=r-total]")
    check(num(p, "r-total") == "2.405", "corrupted storage: app still loads with the examples")
    ctx.set_offline(False)
    check(not [e for e in errs if "favicon" not in e], "no console errors/warnings", errs)
    check(p.evaluate("document.documentElement.scrollWidth") <= 412, "no sideways overflow at 412 px")
    b.close()

    # ---- update path: new version installs, old cache is deleted on activate (own copy + own server)
    tmp = "/tmp/pwa-upd"; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    shutil.copytree(ROOT, tmp + "/bend-calc", ignore=shutil.ignore_patterns(".git", "shots"))
    H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=tmp)
    H.log_message = lambda *a, **k: None
    class Q(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a, **k): pass
    srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Q, directory=tmp)); port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    b2 = pw.chromium.launch(executable_path=EXE, args=["--no-sandbox", "--disable-dev-shm-usage"])
    c2 = b2.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True)
    q = c2.new_page(); U = "http://localhost:%d/bend-calc/" % port
    q.goto(U); q.evaluate("navigator.serviceWorker.ready.then(() => 1)")
    old = q.evaluate("caches.keys()")
    q.evaluate("caches.open('bend-calc-stale').then(c => c.put('/x', new Response('x')))")      # an old cache that must be cleaned up
    q.evaluate("caches.open('someone-elses-cache').then(c => c.put('/y', new Response('y')))")  # not ours: must be left alone
    s = open(tmp + "/bend-calc/sw.js").read(); open(tmp + "/bend-calc/sw.js", "w").write(re.sub(r'var VERSION = "[0-9a-f]+"', 'var VERSION = "0000newver"', s))
    q.evaluate("navigator.serviceWorker.getRegistration().then(r => r.update())")
    keys = []
    for _ in range(60):
        try:
            keys = q.evaluate("caches.keys()")
        except Exception:
            time.sleep(0.25)
            continue
        if "bend-calc-0000newver" in keys and "bend-calc-stale" not in keys: break
        time.sleep(0.25)
    time.sleep(0.5)
    try:
        keys = sorted(q.evaluate("caches.keys()"))
    except Exception:
        time.sleep(0.5)
        keys = sorted(q.evaluate("caches.keys()"))
    check(keys == ["bend-calc-0000newver", "someone-elses-cache"], "update: new cache created, old versioned caches deleted, foreign cache untouched", keys)
    b2.close(); srv.shutdown()

print("PWA CHECKS:", "ALL PASS (%d checks)" % n if not fails else "%d FAILED of %d: %s" % (len(fails), n, fails))
sys.exit(1 if fails else 0)
