// Convert the Mixamo Paladin (T-Pose.fbx "With Skin", and the Sword And
// Shield clips "Without Skin") into public/models/enemy.gltf.json, the
// enemy the game loads: his body, textures and clips in one file.
//
//   node tools/convert-enemy.mjs <folder with the .fbx files>
//
// Or another Mixamo character (T-Pose, "With Skin") into a body of its own,
// without clips: the game fits the Paladin's to it.
//
//   node tools/convert-enemy.mjs <character.fbx> <name>
//
// FBX's embedded textures need a browser to decode, so this runs the
// conversion (tools/enemy/main.js) in headless Chromium through Playwright
// (installed separately). Like the knight, the model is stored as glTF JSON
// with its binary embedded, which the game turns back into a GLB.
// The raw FBX files are Mixamo's and stay out of the repository.
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { createServer } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = process.argv[2];
const body = process.argv[3];
if (!dir) throw new Error('usage: node tools/convert-enemy.mjs <fbx folder>, or <character.fbx> <name>');
const out = path.join(here, `../public/models/${body ?? 'enemy'}.gltf.json`);
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await createServer({ root: path.join(here, 'enemy'), server: { port: 4199, strictPort: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.route('**/fbx/*', (r) => {
    if (body) return r.fulfill({ body: fs.readFileSync(dir), contentType: 'application/octet-stream' });
    const b = fs.readFileSync(path.join(dir, decodeURIComponent(r.request().url().split('/fbx/')[1])));
    // Some files end in more padding than the loader expects (see bake-mixamo.mjs).
    return r.fulfill({ body: b.subarray(0, b.length - 32), contentType: 'application/octet-stream' });
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.ready, null, { timeout: 120000 });
  const { log, glb } = await page.evaluate((b) => (b ? window.convertBody(b) : window.convert()), body);
  log.forEach((l) => console.log(l));

  // GLB to glTF JSON with the binary chunk as a data URI.
  const b = Buffer.from(glb, 'base64');
  const jsonLen = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8'));
  const binAt = 20 + jsonLen;
  const bin = b.subarray(binAt + 8, binAt + 8 + b.readUInt32LE(binAt));
  json.buffers = [{ byteLength: bin.length, uri: `data:application/octet-stream;base64,${bin.toString('base64')}` }];
  fs.writeFileSync(out, JSON.stringify(json));
  console.log('wrote', out, (fs.statSync(out).size / 1048576).toFixed(2), 'MB');
} finally {
  await browser.close();
  await server.close();
}
