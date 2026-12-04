"""Build the standalone Midway Derby app into dist/ (a static site: Netlify, or the Capacitor web folder)."""
import hashlib, os, shutil, subprocess
here = os.path.dirname(os.path.abspath(__file__)); os.chdir(here)
subprocess.run(['npx', 'esbuild', 'src/main.js', '--bundle', '--minify', '--format=iife', '--target=es2020', '--outfile=bundle.js',
                '--log-level=warning', '--loader:.webp=dataurl', '--loader:.mp3=dataurl'], check=True)
ls = "try{localStorage.getItem('x')}catch(e){Object.defineProperty(window,'localStorage',{value:{getItem:()=>null,setItem:()=>{}}})}"
html = open('shell.html', encoding='utf-8').read() + '<script>' + ls + '</script>\n<script>' + open('bundle.js', encoding='utf-8').read() + '</script>\n</body></html>\n'
shutil.rmtree('dist', ignore_errors=True); shutil.copytree('static', 'dist')
open('dist/index.html', 'w', encoding='utf-8').write(html)
ver = hashlib.sha1(html.encode() + open('static/accessibility.html', 'rb').read() + open('static/privacy.html', 'rb').read()).hexdigest()[:10]
sw = open('dist/sw.js').read().replace('__VERSION__', 'derby-' + ver); open('dist/sw.js', 'w').write(sw)
print('dist/index.html', len(html) // 1024, 'KB, version', ver)
