// Bygger testläget (en sida som kör appen helt i webbläsaren) till mappen sim-build/.
// Kör: node tools/build-sim.js
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'sim-build');
fs.mkdirSync(out, { recursive: true });
const app = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
const marker = '<script>\n\'use strict\';';
if (!app.includes(marker)) throw new Error('Hittade inte appens skript i public/index.html');
fs.writeFileSync(path.join(out, 'app.html'), app.replace(marker, '<script src="bridge.js"></script>\n' + marker));
fs.copyFileSync(path.join(root, 'sim/shell.html'), path.join(out, 'index.html'));
fs.copyFileSync(path.join(root, 'sim/bridge.js'), path.join(out, 'bridge.js'));
fs.copyFileSync(path.join(root, 'public/engine.js'), path.join(out, 'engine.js'));
console.log('Testläget byggt i', out);
