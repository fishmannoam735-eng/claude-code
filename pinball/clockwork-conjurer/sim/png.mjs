// Render an SVG file to PNG with the pre-installed Playwright. Usage: node sim/png.mjs in.svg out.png
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
const svg = fs.readFileSync(inp, 'utf8');
const m = svg.match(/width="([\d.]+)" height="([\d.]+)"/);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Math.ceil(+m[1]), height: Math.ceil(+m[2]) } });
await p.setContent(`<body style="margin:0;background:#111">${svg}</body>`);
await p.screenshot({ path: out });
await b.close();
