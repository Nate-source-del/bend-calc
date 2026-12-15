#!/usr/bin/env python3
"""Playwright check for the bend calculator page. Mobile 412x915 (touch) + desktop 1280, network blocked."""
import json, re, subprocess, sys, os
from playwright.sync_api import sync_playwright

DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Default: this repo's page, opened from disk. To run the same suite over http:
#   E2E_URL=http://127.0.0.1:8765/ E2E_SHOTS=/tmp/e2e-shots python3 tests/e2e.py
URL = os.environ.get("E2E_URL") or ("file://" + DIR + "/index.html")
ORIGIN = URL if URL.startswith("http") else "file://"
SHOTS = os.environ.get("E2E_SHOTS") or "/tmp/bend-e2e-shots"
CHROME = next(p for p in [os.environ.get("CHROME"), "/usr/local/bin/google-chrome", "/usr/bin/google-chrome",
    "/home/box/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell"] if p and os.path.exists(p))
os.makedirs(SHOTS, exist_ok=True)
fails = []
checks = 0

def check(cond, name, extra=""):
    global checks
    checks += 1
    if not cond:
        fails.append(name + " " + str(extra))
        print("FAIL:", name, extra)

def num(page, tid):
    return page.locator("[data-testid=%s]" % tid).first.inner_text().replace('"', "").strip()

def node_expect(expr):
    out = subprocess.run(["node", "-e", 'const B=require("%s/bend.js");const f3=B.f3,f4=B.f4;%s' % (DIR, expr)], capture_output=True, text=True)
    return json.loads(out.stdout)

def run(p, mobile):
    browser = p.chromium.launch(executable_path=CHROME, args=["--no-sandbox", "--disable-dev-shm-usage"])
    if mobile:
        ctx = browser.new_context(viewport={"width": 412, "height": 915}, is_mobile=True, has_touch=True, device_scale_factor=2)
    else:
        ctx = browser.new_context(viewport={"width": 1280, "height": 900})
    tag = "mobile" if mobile else "desktop"
    requests, errors = [], []
    # network blocked: abort anything that is not the local file
    ctx.route("**/*", lambda route: (route.continue_() if route.request.url.startswith(ORIGIN) else route.abort()))
    page = ctx.new_page()
    page.on("request", lambda r: requests.append(r.url))
    page.on("console", lambda m: errors.append("console." + m.type + ": " + m.text) if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    page.goto(URL)
    page.wait_for_selector("[data-testid=r-total]")
    click = (lambda sel: page.tap(sel)) if mobile else (lambda sel: page.click(sel))

    # ---- standalone defaults
    check(page.input_value("#T") == "0.032", tag + " default T .032", page.input_value("#T"))
    check(page.input_value("#R") == "0.125", tag + " default R 0.125", page.input_value("#R"))
    gauges = page.locator("#gauges button").all_inner_texts()
    check(gauges == [".025", ".032", ".040", ".050", ".071"], tag + " quick-pick gauges exactly", gauges)
    exp = node_expect('const r=B.compute(B.DEFAULTS);console.log(JSON.stringify({t:f3(r.total),ba:f4(r.BA),sb:f3(r.SB)}))')
    check(num(page, "r-total") == exp["t"], tag + " standalone total matches unit-test engine", (num(page, "r-total"), exp))
    check(num(page, "r-ba") == exp["ba"] and num(page, "r-sb") == exp["sb"], tag + " standalone BA/SB")
    check(page.locator("[data-testid=r-note]").inner_text() == "Leg heights treated as outside measurements.", tag + " outside note default", page.locator("[data-testid=r-note]").inner_text())
    page.screenshot(path=SHOTS + "/%s-01-standalone.png" % tag, full_page=True)
    click("#gauges button[data-val='0.050']")
    check(page.input_value("#T") == "0.050", tag + " gauge pick sets T")
    click("#gauges button[data-val='0.032']")

    # ---- fit inside, by width (acceptance case 1, R 0.125)
    click(".seg[data-key=mode] button[data-val=fit]")
    click(".seg[data-key=fitBy] button[data-val=width]")
    page.fill("#fitWidth", "0.95"); page.fill("#R", "0.125")
    page.fill("#flange1", "0.73"); page.fill("#flange2", "0.25")
    want = {"r-sb": "0.157", "r-ba": "0.2186", "r-flat1": "0.573", "r-flat2": "0.636", "r-flat3": "0.093", "r-total": "1.739",
            "b1-start": "0.573", "b1-end": "0.792", "b2-start": "1.428", "b2-end": "1.646", "b1-sight": "0.667", "b2-sight": "1.553"}
    for k, v in want.items():
        check(num(page, k) == v, tag + " acceptance 1 " + k, (num(page, k), v))
    check(page.locator("[data-testid=r-note]").inner_text() == "Leg heights treated as outside measurements.", tag + " note outside (fit)")
    warns = page.locator("[data-testid=warning]").all_inner_texts()
    check(any("Short flange, may be hard to hold in the brake. Consider trimming after forming." in w for w in warns), tag + " short flange warning on screen", warns)
    check("0.886" in page.locator("[data-testid=fit-formula]").inner_text(), tag + " fit formula shows 0.886 inside width")
    check(page.locator("[data-testid=math]").is_visible() and "Flat cut length" in page.locator("[data-testid=math]").inner_text(), tag + " show-the-math visible")
    page.screenshot(path=SHOTS + "/%s-02-fit-by-width-R125.png" % tag, full_page=True)
    # flip clamped side for bend 1
    click("[data-testid=flip-1]")
    check(num(page, "b1-sight") == "0.698", tag + " flipped bend 1 sight 0.698", num(page, "b1-sight"))
    check(num(page, "b2-sight") == "1.553", tag + " bend 2 sight untouched")
    click("[data-testid=flip-1]")
    check(num(page, "b1-sight") == "0.667", tag + " flip back")
    # fit-inside: the Inside/Outside leg toggle is hidden and the answer is the outside one (Inside would count T twice)
    check(not page.locator("#convGroup").is_visible(), tag + " leg Inside/Outside toggle hidden in fit mode")
    check(page.locator("[data-testid=r-note]").inner_text() == "Leg heights treated as outside measurements.", tag + " fit mode note says outside")
    check(num(page, "r-total") == "1.739", tag + " fit mode total still 1.739")
    # a stale 'inside' in saved state cannot sneak into fit mode
    page.evaluate("window.__bendState.legConvention = 'inside'"); page.fill("#flange2", "0.25")
    check(num(page, "r-total") == "1.739" and page.locator("[data-testid=r-note]").inner_text() == "Leg heights treated as outside measurements.", tag + " stale inside is forced back to outside")

    # ---- die helper (fit mode defaults to Outside)
    check(page.locator(".seg[data-key=dieTargetUi] button[data-val=outside]").get_attribute("aria-pressed") == "true", tag + " die target defaults to Outside in fit mode")
    page.fill("#dieTargetR", "0.125"); page.fill("#dieR", "0.0625")
    check((num(page, "die-req"), num(page, "die-shim")) == ("0.093", "0.0305"), tag + " die required / shim", (num(page, "die-req"), num(page, "die-shim")))
    sug = page.locator("[data-testid=die-suggest]").inner_text()
    check(".032" in sug and "0.0945" in sug and "scrap of the same material" in sug, tag + " die suggestion text", sug)
    page.locator("#dieCard").scroll_into_view_if_needed()
    page.locator("#dieCard").screenshot(path=SHOTS + "/%s-04-die-helper.png" % tag)
    click("[data-testid=use-radius]")
    check(page.input_value("#R") == "0.093", tag + " Use this radius feeds R", page.input_value("#R"))
    want2 = {"r-sb": "0.125", "r-ba": "0.1684", "r-flat1": "0.605", "r-flat2": "0.700", "r-flat3": "0.125", "r-total": "1.767",
             "b1-start": "0.605", "b1-end": "0.773", "b2-start": "1.473", "b2-end": "1.642", "b1-sight": "0.680", "b2-sight": "1.566"}
    for k, v in want2.items():
        check(num(page, k) == v, tag + " acceptance 2 " + k, (num(page, k), v))
    warns = page.locator("[data-testid=warning]").all_inner_texts()
    check(any("Short flange" in w for w in warns), tag + " short flange warning on 0.125 flat")
    svgt = page.locator("[data-testid=flat-svg]").text_content()
    check("0.680" in svgt and "1.566" in svgt, tag + " sight lines labeled on the SVG", svgt)
    check(page.locator("[data-testid=flat-svg] line[stroke-dasharray]").count() == 2, tag + " two dashed sight lines in SVG")
    page.screenshot(path=SHOTS + "/%s-05-fit-by-width-R093.png" % tag, full_page=True)
    # negative-shim warning
    page.fill("#dieR", "0.125")
    check("use a smaller nose" in page.locator("[data-testid=die-out]").inner_text(), tag + " negative shim warning")
    page.fill("#dieR", "0.0625")

    # ---- fit by radius (case A)
    click(".seg[data-key=fitBy] button[data-val=radius]")
    page.fill("#outerR", "0.95"); page.fill("#outerT", "0.032")
    click(".seg[data-key=shape] button[data-val=channel]")
    page.fill("#flange1", "1.5"); page.fill("#flange2", "1.5"); page.fill("#web", "3")
    check((num(page, "derived-R"), num(page, "r-ba"), num(page, "r-sb")) == ("0.918", "1.4625", "0.950"), tag + " case A R/BA/SB", (num(page, "derived-R"), num(page, "r-ba"), num(page, "r-sb")))
    check("Nate's shorthand of subtracting the outer part's thickness only matches when both parts are the same gauge. This uses the new part's thickness." in page.locator("#fitNote").inner_text(), tag + " shorthand note")
    check("0.95 - 0.032 = 0.918" in page.locator("[data-testid=fit-formula]").inner_text(), tag + " formula with numbers", page.locator("[data-testid=fit-formula]").inner_text())
    page.screenshot(path=SHOTS + "/%s-03-fit-by-radius-A.png" % tag, full_page=True)
    page.fill("#outerR", "0.020")
    check("Too tight to nest" in page.locator("[data-testid=errors]").inner_text(), tag + " too-tight message")
    page.fill("#outerR", "0.95")

    # ---- friendly errors, never NaN
    click(".seg[data-key=mode] button[data-val=standalone]")
    check(page.locator("#convGroup").is_visible(), tag + " leg toggle is back in standalone mode")
    click(".seg[data-key=legConvention] button[data-val=inside]")
    check(page.locator("[data-testid=r-note]").inner_text() == "Leg heights treated as inside measurements.", tag + " standalone inside note")
    check("inside heights plus T" in page.locator("[data-testid=math]").inner_text(), tag + " inside sanity check is labelled")
    click(".seg[data-key=legConvention] button[data-val=outside]")
    check("mold-line (outside) total" in page.locator("[data-testid=math]").inner_text(), tag + " outside sanity check says mold-line total")
    for bad in ["", "0", "-1", "abc", "1e9"]:
        page.fill("#T", bad)
        txt = page.locator("#results").inner_text()
        check(page.locator("[data-testid=errors]").count() == 1 and "NaN" not in txt and "Infinity" not in txt, tag + " friendly error for T=" + repr(bad), txt[:120])
    page.fill("#T", "0.032")
    click(".seg[data-key=shape] button[data-val=single]")
    page.fill("#angle", "180")
    check("hem" in page.locator("[data-testid=errors]").inner_text(), tag + " 180 degree message")
    page.fill("#angle", "90")

    # ---- Kernel review items
    page.fill("#angle", "20"); page.fill("#R", "0.5"); page.fill("#leg1", "3"); page.fill("#leg2", "1")
    check((num(page, "b1-start"), num(page, "b1-end"), num(page, "b1-sight")) == ("2.906", "3.085", "3.406"), tag + " open 20 deg numbers", (num(page, "b1-start"), num(page, "b1-end"), num(page, "b1-sight")))
    so = page.locator("[data-testid=sight-outside-1]")
    check(so.count() == 1 and "outside the bend area" in so.inner_text() and "3.406" in so.inner_text(), tag + " open angle: sight-line warning shown", so.count())
    check("bend line is on the clamped side; line the sight line (one R into the bend) up under the nose edge." in page.locator("[data-testid=bend-1]").inner_text(), tag + " new sight-line wording")
    check("line goes under the nose" not in page.locator("#results").inner_text(), tag + " old wording gone")
    page.fill("#T", "0.064"); page.fill("#R", "0.25"); page.fill("#angle", "45"); page.fill("#leg1", "2")
    check((num(page, "b1-start"), num(page, "b1-end"), num(page, "b1-sight")) == ("1.870", "2.088", "2.120") and page.locator("[data-testid=sight-outside-1]").count() == 1, tag + " open 45 deg numbers + warning", (num(page, "b1-start"), num(page, "b1-end"), num(page, "b1-sight")))
    page.fill("#angle", "90"); page.fill("#R", "0.125")
    check(page.locator("[data-testid=sight-outside-1]").count() == 0, tag + " no sight warning at 90 deg")
    page.fill("#T", "0.032"); page.fill("#leg1", "0.157")
    check("no flat left" in page.locator("[data-testid=errors]").inner_text(), tag + " flat of exactly 0 is blocked")
    page.fill("#leg1", "1.5")
    page.select_option("#method", "k"); page.fill("#K", "1.5")
    kt = page.locator("[data-testid=errors]").inner_text()
    check("K-factor of 1.5 looks too big" in kt and "inches" not in kt and "units" not in kt, tag + " K out of range message", kt)
    page.select_option("#method", "ba"); page.fill("#customBA", "0")
    check("can't be zero" in page.locator("[data-testid=errors]").inner_text(), tag + " custom BA 0 rejected")
    page.select_option("#method", "ac")
    page.fill("#T", "0.010")
    check("outside the table" in page.locator("#minHint").inner_text() and ".016" in page.locator("#minHint").inner_text(), tag + " thin-sheet min-R hint says outside the table", page.locator("#minHint").inner_text())
    page.fill("#T", "0.032")
    page.fill("#dieTargetR", "0.063"); page.fill("#dieR", "0.0625"); click(".seg[data-key=dieTargetUi] button[data-val=inside]")
    check("0.0005" in page.locator("[data-testid=die-math]").inner_text() and num(page, "die-shim") == "0.0005", tag + " die helper shows 0.0005 not 0.000", page.locator("[data-testid=die-math]").inner_text())
    page.fill("#dieTargetR", "0.125"); page.fill("#dieR", "0.0625")

    # ---- Nate's U-channel: bend sequence, both sight lines, troubleshooting, diagram marks
    click("#resetBtn")
    click(".seg[data-key=shape] button[data-val=channel]")
    page.fill("#flange1", "0.75"); page.fill("#flange2", "0.75"); page.fill("#web", "1.5")
    check(num(page, "r-total") == "2.809", tag + " nate blank 2.809", num(page, "r-total"))
    seq = page.locator("[data-testid=sequence]")
    check(seq.count() == 1 and seq.is_visible(), tag + " bend sequence card renders")
    st = seq.inner_text()
    check("Bend sequence" in st and "Mark the flat blank first" in st, tag + " sequence step 1")
    check("0.687" in st and "0.718" in st and "2.123" in st and "2.091" in st, tag + " sequence lists both sight lines per bend")
    check("either leg can go first" in st and "web under the clamp both times" in st, tag + " sequence symmetric order note")
    tr = page.locator("[data-testid=troubleshoot]").inner_text()
    check("both legs are off by the same amount" in tr and "only the second leg is off" in tr and "springback" in tr, tag + " troubleshooting note")
    o1 = page.locator("[data-testid=opts-1]").inner_text(); o2 = page.locator("[data-testid=opts-2]").inner_text()
    check("Web clamped" in o1 and "Leg clamped (flipped)" in o1 and "0.687" in o1 and "0.718" in o1, tag + " bend 1 shows both sight lines labelled", o1)
    check("Web clamped" in o2 and "Leg clamped (flipped)" in o2 and "2.123" in o2 and "2.091" in o2, tag + " bend 2 shows both sight lines labelled", o2)
    check(page.locator("[data-testid=opts-2] .opt.cur").count() == 1 and "2.123" in page.locator("[data-testid=opts-2] .opt.cur").inner_text() and "your setup" in page.locator("[data-testid=opts-2] .opt.cur").inner_text(), tag + " current setup marked (web clamped 2.123)")
    svg = page.locator("[data-testid=flat-svg]")
    svgt = svg.text_content()
    check(all(x in svgt for x in ["B1 web 0.687", "B1 leg 0.718", "B2 web 2.123", "B2 leg 2.091"]), tag + " diagram labels both sight lines", svgt)
    check(svg.locator("line[stroke-dasharray]").count() == 2, tag + " diagram: 2 blue dashed (your setup) lines", svg.locator("line[stroke-dasharray]").count())
    check(svg.locator("[data-testid^=svg-alt-]").count() == 2, tag + " diagram: 2 purple (other side) lines", svg.locator("[data-testid^=svg-alt-]").count())
    check(svg.locator("path[fill='#7b2cbf']").count() == 2, tag + " diagram: 2 purple triangle markers")
    check(page.evaluate("document.documentElement.scrollWidth") <= (412 if mobile else 1280), tag + " no sideways overflow with sequence card")
    if mobile:
        page.locator("[data-testid=sequence]").screenshot(path=SHOTS + "/pwa-04-sequence.png")
        svg.screenshot(path=SHOTS + "/pwa-05-layout-both-sightlines.png")
    # flip bend 2 -> current becomes leg clamped 2.091, and the sequence follows
    click("[data-testid=flip-2]")
    check("2.091" in page.locator("[data-testid=opts-2] .opt.cur").inner_text(), tag + " flip bend 2: current setup is leg clamped 2.091")
    check("you flipped it" in page.locator("[data-testid=sequence]").inner_text(), tag + " sequence follows the flip")
    click("[data-testid=flip-2]")
    # single bend wording: long side / short side, no 'web'
    click(".seg[data-key=shape] button[data-val=single]")
    o = page.locator("[data-testid=opts-1]").inner_text()
    check("Long side clamped" in o and "Short side clamped" in o and "eb clamped" not in o, tag + " single bend uses long/short side labels", o)
    click("#resetBtn")

    # ---- persistence
    page.fill("#leg1", "2.25")
    page.reload(); page.wait_for_selector("[data-testid=r-total]")
    check(page.input_value("#leg1") == "2.25", tag + " inputs saved in localStorage", page.input_value("#leg1"))
    # modes, toggles and flips come back too
    click(".seg[data-key=mode] button[data-val=fit]"); click(".seg[data-key=fitBy] button[data-val=width]")
    page.fill("#fitWidth", "0.95"); page.fill("#flange1", "0.73"); page.fill("#flange2", "0.25")
    click("[data-testid=flip-1]")
    page.select_option("#alloy", "6061-T6")
    before = num(page, "b1-sight")
    page.reload(); page.wait_for_selector("[data-testid=r-total]")
    check(page.locator(".seg[data-key=mode] button[data-val=fit]").get_attribute("aria-pressed") == "true" and page.locator(".seg[data-key=fitBy] button[data-val=width]").get_attribute("aria-pressed") == "true", tag + " mode + fit-by restored")
    check(page.input_value("#fitWidth") == "0.95" and page.input_value("#alloy") == "6061-T6" and num(page, "b1-sight") == before == "0.698", tag + " fields, alloy and flip restored", (page.input_value("#alloy"), num(page, "b1-sight")))
    # corrupted storage: garbage JSON, wrong types, unknown choices -> defaults, no crash
    for junk in ['{not json', '[1,2,3]', '"hi"', 'null', '{"mode":"bogus","T":{"a":1},"alloy":5,"flip1":"yes","R":"' + "9" * 80 + '","method":"zzz"}']:
        page.evaluate("j => localStorage.setItem('bendcalc.v1', j)", junk)
        page.reload(); page.wait_for_selector("[data-testid=r-total]")
        check(page.input_value("#T") == "0.032" and page.input_value("#R") == "0.125" and page.locator("[data-testid=errors]").count() == 0, tag + " corrupted storage ignored: " + junk[:20], page.input_value("#T"))
    # Reset clears the saved state and restores the examples
    page.fill("#leg1", "3.5")
    check(page.evaluate("localStorage.getItem('bendcalc.v1')") is not None, tag + " state is saved before reset")
    click("#resetBtn")
    check(page.evaluate("localStorage.getItem('bendcalc.v1')") is None, tag + " Reset clears the saved state")
    check(page.input_value("#leg1") == "1.5" and num(page, "r-total") == "2.405" and page.locator(".seg[data-key=mode] button[data-val=standalone]").get_attribute("aria-pressed") == "true", tag + " Reset restores the examples")
    page.reload(); page.wait_for_selector("[data-testid=r-total]")
    check(page.input_value("#leg1") == "1.5", tag + " after Reset + reload still the examples")
    page.fill("#leg1", "2.25"); page.reload(); page.wait_for_selector("[data-testid=r-total]")

    # ---- layout: no sideways scroll, 48px tap targets
    if mobile:
        sw = page.evaluate("document.documentElement.scrollWidth")
        check(sw <= 412, tag + " no horizontal overflow", sw)
        small = page.evaluate("""() => Array.from(document.querySelectorAll('button, input, select, summary')).filter(e => e.offsetParent !== null).map(e => [e.tagName + '#' + (e.id || e.textContent.trim().slice(0,12)), e.getBoundingClientRect().height]).filter(x => x[1] < 47.5)""")
        check(not small, tag + " all controls >= 48px tall", small)
        check(page.evaluate("Array.from(document.querySelectorAll('#calcRoot input[type=text][data-key]')).every(e => e.getAttribute('inputmode') === 'decimal')"), tag + " inputmode=decimal on calculator number fields")
    else:
        page.screenshot(path=SHOTS + "/desktop-06-standalone.png", full_page=True)

    bad = [u for u in requests if not u.startswith(ORIGIN)]
    check(not bad, tag + " no network requests", bad)
    check(not errors, tag + " zero console errors/warnings", errors)
    browser.close()

with sync_playwright() as p:
    run(p, True)
    run(p, False)
print("PLAYWRIGHT:", "ALL PASS (%d checks)" % checks if not fails else "%d FAILED of %d" % (len(fails), checks))
sys.exit(1 if fails else 0)
