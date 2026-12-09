// Builds a single self-contained HTML file (dist-single/index.html) from the SINGLE=1 Vite output
// in dist-single/build,
// handy for sharing the game as one file.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = 'dist-single/build';
let html = readFileSync(join(dist, 'index.html'), 'utf8');
const jsFile = html.match(/src="\.\/(assets\/[^"]+\.js)"/)[1];
html = html.replace(/<script type="module" crossorigin src="[^"]+"><\/script>/, '').replace(/<link rel="stylesheet" crossorigin href="\.\/(assets\/[^"]+)">/, (_, f) => `<style>${readFileSync(join(dist, f), 'utf8')}</style>`);
const js = readFileSync(join(dist, jsFile), 'utf8').replace(/<\/script/g, '<\\/script');
html = html.replace("</body>", () => `<script type="module">${js}</script>\n</body>`);
mkdirSync('dist-single', { recursive: true });
writeFileSync('dist-single/index.html', html);
console.log(`dist-single/index.html ${(html.length / 1024).toFixed(1)} KB`);
