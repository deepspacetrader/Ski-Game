// Bundles the game into dist/ so it runs by double-clicking dist/index.html — no server needed.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });

esbuild.buildSync({
  entryPoints: [path.join(root, 'js/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  outfile: path.join(dist, 'game.js'),
  logLevel: 'info',
});

// index.html with the module script swapped for the bundled file
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(
  '<script type="module" src="./js/main.js"></script>',
  `<script src="./game.js?v=${Date.now()}"></script>`
);
fs.writeFileSync(path.join(dist, 'index.html'), html);

// PWA assets — manifest + icons must ship alongside index.html
for (const f of ['manifest.webmanifest', 'icon-192.png', 'icon-512.png',
                 'icon-maskable-512.png', 'apple-touch-icon.png']) {
  fs.copyFileSync(path.join(root, f), path.join(dist, f));
}

console.log('Built dist/ — open dist/index.html directly in a browser.');
