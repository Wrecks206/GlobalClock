// Global Warming Clock: the Cloudflare Worker.
// The whole site is one bundle (dist/site.json in the GitHub repo), copied into KV.
// A cron checks GitHub every 10 minutes and copies a new bundle when the version changes;
// /__sync?key=… does the same on demand. /api/news serves the weekly summaries from KV.
const REPO = 'Wrecks206/GlobalClock';
const raw = (ref, file) => `https://raw.githubusercontent.com/${REPO}/${ref}/dist/${file}`;
const PAGES = { '/': '/index.html', '/learn': '/learn.html', '/news': '/news.html', '/give': '/give.html', '/about': '/about.html' };
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  'frame-src https://quizlet.com',
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

let memo = null; // { version, files, checked }

async function loadSite(env, ctx) {
  const now = Date.now();
  if (memo && now - memo.checked < 60_000) return memo;
  const version = await env.SITE.get('site:version', { cacheTtl: 60 });
  if (memo && version && version === memo.version) { memo.checked = now; return memo; }
  let bundle = version ? await env.SITE.get('site', { type: 'json', cacheTtl: 60 }) : null;
  if (!bundle) { // first request after deploy: fetch the bundle from GitHub
    const r = await sync(env, 'main', true);
    if (!r.ok) return memo;
    bundle = r.bundle;
  }
  memo = { version: bundle.version, files: bundle.files, checked: now };
  return memo;
}

async function sync(env, ref, force) {
  const head = { 'user-agent': 'globalclock-worker', accept: 'application/json, text/plain' };
  const opts = { headers: head, cf: { cacheTtl: 0, cacheEverything: false } };
  let want = null;
  if (!force) {
    const v = await fetch(raw(ref, 'version.txt') + '?t=' + Date.now(), opts);
    if (!v.ok) return { ok: false, why: 'version.txt ' + v.status };
    want = (await v.text()).trim();
    const have = await env.SITE.get('site:version');
    if (want === have) return { ok: true, unchanged: true, version: have };
  }
  const r = await fetch(raw(ref, 'site.json') + '?t=' + Date.now(), opts);
  if (!r.ok) return { ok: false, why: 'site.json ' + r.status };
  const bundle = await r.json();
  if (!bundle || !bundle.version || !bundle.files || !bundle.files['/index.html']) return { ok: false, why: 'bad bundle' };
  if (want && bundle.version !== want) return { ok: false, why: 'GitHub is still caching the old bundle; next run will catch it' };
  await env.SITE.put('site', JSON.stringify(bundle));
  await env.SITE.put('site:version', bundle.version);
  memo = { version: bundle.version, files: bundle.files, checked: Date.now() };
  return { ok: true, version: bundle.version, bundle };
}

function bytes(b64) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }

function serve(file, { status = 200, origin, versioned, method }) {
  const h = new Headers({
    'content-type': file.type,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  });
  let body = file.b64 ? bytes(file.body) : file.body;
  if (file.type.startsWith('text/html')) {
    body = body.replaceAll('__ORIGIN_ENC__', encodeURIComponent(origin)).replaceAll('__ORIGIN__', origin);
    h.set('content-security-policy', CSP);
    h.set('x-frame-options', 'DENY');
    h.set('cache-control', 'public, max-age=60');
  } else if (versioned || file.type === 'font/woff2') {
    h.set('cache-control', 'public, max-age=31536000, immutable');
  } else {
    h.set('cache-control', 'public, max-age=600');
  }
  return new Response(method === 'HEAD' ? null : body, { status, headers: h });
}

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

async function news(env, site) {
  const fromKv = await env.SITE.get('news', { cacheTtl: 60 });
  const body = fromKv || (site && site.files['/data/news.json'] ? site.files['/data/news.json'].body : '[]');
  return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300', 'x-content-type-options': 'nosniff' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method;
    if (method !== 'GET' && method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    let path = url.pathname;

    if (path === '/__sync') {
      if (!env.SYNC_KEY || url.searchParams.get('key') !== env.SYNC_KEY) return new Response('Not found', { status: 404 });
      const r = await sync(env, url.searchParams.get('ref') || 'main', url.searchParams.has('force'));
      return Response.json({ ok: r.ok, version: r.version, unchanged: !!r.unchanged, why: r.why || null }, { status: r.ok ? 200 : 502 });
    }

    // Link-preview images (1200x630) live in the repo's og/ folder, outside the bundle; the edge keeps them a day.
    const og = path.match(/^\/img\/og\/([a-z0-9-]+\.png)$/);
    if (og) {
      const r = await fetch(`https://raw.githubusercontent.com/${REPO}/main/og/${og[1]}`, { cf: { cacheTtl: 86400, cacheEverything: true } });
      if (!r.ok) return new Response('Not found', { status: 404 });
      return new Response(method === 'HEAD' ? null : r.body, { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' } });
    }

    const site = await loadSite(env, ctx);
    if (path === '/api/news') return news(env, site);
    if (!site) return new Response('The site is starting up. Try again in a minute.', { status: 503, headers: { 'retry-after': '60' } });
    const origin = url.origin;

    if (path === '/search') {
      const q = norm(url.searchParams.get('q') || '');
      let list = [];
      try { list = JSON.parse(site.files['/data/cities.json'].body); } catch (e) { /* no data */ }
      const alias = { nola: 'new-orleans', nyc: 'new-york', manhattan: 'new-york', brooklyn: 'new-york', la: 'los-angeles', dc: 'washington-dc', tampa: 'tampa-bay', 'st petersburg': 'tampa-bay', vegas: 'las-vegas', philly: 'philadelphia', sf: 'san-francisco', boulder: 'denver', maui: 'honolulu', lahaina: 'honolulu', hawaii: 'honolulu' };
      const hit = q && ((alias[q] && list.find((c) => c.slug === alias[q])) || list.find((c) => norm(c.name) === q || norm(c.short) === q) || list.find((c) => norm(c.name + ' ' + c.state).includes(q)));
      return Response.redirect(origin + (hit ? '/city/' + hit.slug : '/#cities'), 302);
    }

    // canonical URLs: no .html, no trailing slash
    if (path !== '/' && path.endsWith('/')) return Response.redirect(origin + path.replace(/\/+$/, '') + url.search, 301);
    if (path === '/index.html') return Response.redirect(origin + '/', 301);
    const html = path.match(/^\/(learn|news|give|about)\.html$/) || path.match(/^\/city\/([a-z-]+)\.html$/);
    if (html) return Response.redirect(origin + path.replace(/\.html$/, ''), 301);
    if (path === '/cities') return Response.redirect(origin + '/#cities', 301);

    let key = PAGES[path];
    if (!key) { const m = path.match(/^\/city\/([a-z-]+)$/); key = m ? `/city/${m[1]}.html` : path; }
    const file = site.files[key];
    if (!file || key === '/404.html') return serve(site.files['/404.html'], { status: 404, origin, method });
    return serve(file, { origin, versioned: url.searchParams.has('v'), method });
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(sync(env, 'main', false));
  },
};
