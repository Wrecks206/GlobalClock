// Local preview: runs worker/worker.js under Node with an in-memory KV holding dist/site.json.
// Usage: node scripts/dev.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 8787);
// A fresh copy of the worker on each reload, so its in-memory cache starts empty.
let worker = null;
const load = async () => { worker = (await import(pathToFileURL(path.join(ROOT, 'worker/worker.js')).href + '?t=' + Date.now())).default; };
await load();
const store = new Map();
function reload() { const s = fs.readFileSync(path.join(ROOT, 'dist/site.json'), 'utf8'); store.set('site', s); store.set('site:version', JSON.parse(s).version); }
reload();
const env = {
  SYNC_KEY: 'dev',
  SITE: {
    async get(k, o) { const v = store.get(k); if (v == null) return null; return (o && (o.type === 'json' || o === 'json')) ? JSON.parse(v) : v; },
    async put(k, v) { store.set(k, v); },
  },
};
http.createServer(async (req, res) => {
  try {
    if (req.url === '/__reload') { reload(); await load(); res.end('reloaded'); return; }
    // live readings come from the agencies in production; locally they come from test fixtures
    const lv = req.url.match(/^\/api\/live\/([a-z0-9-]+)/);
    if (lv) { const f = path.join(ROOT, 'scripts/fixtures/live', lv[1] + '.json'); if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(fs.readFileSync(f)); } else { res.writeHead(503, { 'content-type': 'application/json' }); res.end('{"error":"no fixture"}'); } return; }
    const og = req.url.match(/^\/img\/og\/([a-z0-9-]+\.png)$/); // served from GitHub in production
    if (og) { const f = path.join(ROOT, 'og', og[1]); if (fs.existsSync(f)) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(fs.readFileSync(f)); } else { res.writeHead(404); res.end(); } return; }
    const r = await worker.fetch(new Request('http://localhost:' + port + req.url, { method: req.method, headers: req.headers }), env, { waitUntil() {} });
    const h = {}; r.headers.forEach((v, k) => { h[k] = v; });
    res.writeHead(r.status, h);
    res.end(r.body ? Buffer.from(await r.arrayBuffer()) : undefined);
  } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
}).listen(port, () => console.log('dev on http://localhost:' + port));
