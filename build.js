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
  '<script src="./game.js"></script>'
);
fs.writeFileSync(path.join(dist, 'index.html'), html);

console.log('Built dist/ — open dist/index.html directly in a browser.');
