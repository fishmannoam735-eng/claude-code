# Midway Derby (standalone app)

The funfair roll-a-ball horse race as its own app: accessible (IS 5568 / WCAG 2.1 AA), Hebrew and English, installable (PWA, works offline).
Puzzle Break's copy (`apps/web/public/derby.html`) is separate and is not changed by this folder.

- Build: `npm ci && python3 build.py` → `dist/` (static site).
- Publish: copy `dist/` to the root of the `derby-site` branch and push; Netlify project `midwayderby` deploys it.
- Words: `src/i18n.js` (every string, both languages). Settings and accessibility: top of `src/main.js` (`S`).
- Pages: `static/accessibility.html` (statement, required by law), `static/privacy.html`.
