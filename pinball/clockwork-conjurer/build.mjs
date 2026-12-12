// Bundle src/main.js with esbuild.
//   node build.mjs        ONE self-contained HTML file, dist/index.html (the claude.ai preview)
//   node build.mjs site   the Puzzle Break page: dist-site/clockwork.html opens the table, and the
//                         recorded sound and the Derby come after it as separate files in
//                         dist-site/clockwork/ (a phone starts playing sooner)
import { build } from 'esbuild';
import fs from 'node:fs';

const site = process.argv[2] === 'site';
const common = {
  entryPoints: ['src/main.js'], bundle: true, minify: true, target: 'es2020', legalComments: 'none',
  loader: { '.webp': 'dataurl', '.jpg': 'dataurl', '.png': 'dataurl', '.glb': 'dataurl', '.mp4': 'dataurl', '.mp3': 'dataurl' },
};
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const page = fs.readFileSync('src/index.html', 'utf8').replace('__BUILD__', stamp);

if (!site) {
  const r = await build({ ...common, format: 'iife', write: false });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const html = page.replace('/*APP*/', () => js);
  fs.mkdirSync('dist', { recursive: true });
  fs.writeFileSync('dist/index.html', html);
  console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
} else {
  fs.rmSync('dist-site', { recursive: true, force: true });
  const r = await build({ ...common, format: 'esm', splitting: true, outdir: 'dist-site/clockwork', entryNames: 'table-[hash]', chunkNames: 'part-[hash]', metafile: true });
  const entry = Object.keys(r.metafile.outputs).find((f) => r.metafile.outputs[f].entryPoint);
  const html = page.replace('<script>/*APP*/</script>', `<script type="module" src="clockwork/${entry.split('/').pop()}"></script>`);
  fs.writeFileSync('dist-site/clockwork.html', html);
  for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(`${f.replace('dist-site/', '')} ${(o.bytes / 1024).toFixed(0)} KB`);
}
