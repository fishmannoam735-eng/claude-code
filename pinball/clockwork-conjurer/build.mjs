// Bundle src/main.js with esbuild and inline it into ONE self-contained HTML file.
import { build } from 'esbuild';
import fs from 'node:fs';

const r = await build({
  entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2020',
  loader: { '.webp': 'dataurl', '.jpg': 'dataurl', '.png': 'dataurl', '.glb': 'dataurl', '.mp4': 'dataurl' },
  legalComments: 'none',
});
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('src/index.html', 'utf8').replace('/*APP*/', () => js);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
