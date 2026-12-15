# Bend Calculator (installable app)

Sheet-metal bend calculator for the shop: flat cut length, bend lines, sight lines, die shim. Inches. Works with no signal once it is on the phone. Holds no personal data.

**Check every answer on a scrap test bend before cutting real parts.**

## Put it on your phone

**Android (Chrome):** open the link, tap the three dots (top right), tap **Install app** (or **Add to Home screen**), tap **Install**. Open it from the home screen like any other app.

**iPhone (Safari):** open the link in Safari, tap the Share button (square with an arrow), scroll down, tap **Add to Home Screen**, tap **Add**.

Open it once with signal. After that it runs with no signal. It remembers what you typed last time. **Reset to examples** at the bottom puts the starting numbers back.

## Job log

**Save to job log** keeps the part on this phone: the name, the numbers on the screen, shop notes, and an optional photo. Open **Job log** to search and open a part. **Load into calculator** puts that part back on the calculator. **Export all jobs** writes one file you can copy to the Black Box drive. **Import JSON** brings that file back and keeps the jobs already on the phone. Photos stay on the phone. Nothing is uploaded.

## Updates

When this folder changes, the phone picks up the new copy the next time you open it with signal. Close and reopen the app once to see it.

## Hosting (GitHub Pages)

This folder is the site. Put these files at the root of a public repo named `bend-calc`, turn on Pages for the main branch (root), and the link is `https://<account>.github.io/bend-calc/`. Every path is relative, so it works under that subfolder. `.nojekyll` stops GitHub from rewriting the files.

## What is in here

| File | What it does |
|---|---|
| `index.html`, `styles.css` | the page |
| `bend.js` | the math (unit-tested) |
| `joblog.js` | saving a part, search, and the backup file |
| `joblog-ui.js` | the job log screens |
| `app.js` | the screen, and remembering your last numbers |
| `sw.js` | the offline copy (cache name changes whenever a file changes) |
| `test-joblog.mjs` | checks on a computer (`node --test test-joblog.mjs`). Not part of the phone app. |
| `register-sw.js` | turns the offline copy on |
| `manifest.webmanifest`, `icons/` | name, colors and icons for the home screen |

Sources and tests live one folder up (`/workspace/forge/bend-calc/`). Rebuild this folder there with `python3 make-icons.py && node build-pwa.mjs`.
