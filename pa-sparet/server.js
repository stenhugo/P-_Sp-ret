// På spåret – liten realtidsserver utan beroenden (Node >= 18).
// Starta: node server.js   (PORT kan sättas via miljövariabel)
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createEngine } = require('./public/engine.js');

const PORT = Number(process.env.PORT) || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------- Tillstånd ----------
let games = {};
try { games = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { games = {}; }

const engine = createEngine(games, { isOnline: (code, pid) => online(code, pid) });

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.writeFile(DATA_FILE, JSON.stringify(games), () => {});
  }, 300);
}

// ---------- Realtid via Server-Sent Events ----------
const clients = new Map(); // code -> Set<{res, role, pid, token}>
function online(code, pid) {
  const set = clients.get(code);
  if (!set) return false;
  for (const c of set) if (c.pid === pid) return true;
  return false;
}
function push(code) {
  const g = games[code];
  const set = clients.get(code);
  if (!g || !set) return;
  for (const c of set) {
    const view = engine.viewFor(code, c.token) || { role: 'kicked' };
    c.res.write(`data: ${JSON.stringify(view)}\n\n`);
  }
}
setInterval(() => { for (const set of clients.values()) for (const c of set) c.res.write(': ping\n\n'); }, 25000);
// Timern: lås in utkast när tiden gått ut.
setInterval(() => { const changed = engine.tick(); if (changed.length) { save(); changed.forEach(push); } }, 250);

// ---------- HTTP ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 10000) { reject(new engine.HttpError(413, 'För stor förfrågan.')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new engine.HttpError(400, 'Ogiltig JSON.')); } });
    req.on('error', reject);
  });
}
function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/events') {
      const a = engine.auth(url.searchParams.get('code'), url.searchParams.get('token'));
      if (!a) return json(res, 401, { error: 'Okänd grupp eller sessionen har gått ut.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2000\n\n');
      const c = { res, role: a.role, pid: a.pid, token: url.searchParams.get('token') };
      if (!clients.has(a.g.code)) clients.set(a.g.code, new Set());
      clients.get(a.g.code).add(c);
      push(a.g.code);
      req.on('close', () => { clients.get(a.g.code)?.delete(c); push(a.g.code); });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/healthz') return json(res, 200, { ok: true });

    if (req.method === 'GET' && url.pathname === '/api/check') {
      const a = engine.auth(url.searchParams.get('code'), url.searchParams.get('token'));
      return json(res, a ? 200 : 401, a ? { ok: true, role: a.role } : { error: 'Okänd grupp.' });
    }

    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5);
      const body = await readBody(req);
      const { code, result, silent } = engine.perform(name, body);
      save();
      if (!silent) push(code);
      return json(res, 200, result);
    }

    if (req.method === 'GET') {
      let p = url.pathname === '/' ? '/index.html' : url.pathname;
      const file = path.normalize(path.join(PUBLIC_DIR, p));
      if (!file.startsWith(PUBLIC_DIR)) return json(res, 404, { error: 'Hittades inte.' });
      fs.readFile(file, (err, buf) => {
        if (err) {
          // Okända sökvägar (t.ex. /join/ABCDE) får appen.
          return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, b2) => {
            if (e2) return json(res, 404, { error: 'Hittades inte.' });
            res.writeHead(200, { 'Content-Type': MIME['.html'] });
            res.end(b2);
          });
        }
        res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
        res.end(buf);
      });
      return;
    }
    json(res, 405, { error: 'Metoden stöds inte.' });
  } catch (e) {
    json(res, e.status || 500, { error: e.status ? e.message : 'Något gick fel på servern.' });
    if (!e.status) console.error(e);
  }
});

server.listen(PORT, () => console.log(`På spåret körs på http://localhost:${PORT}`));
