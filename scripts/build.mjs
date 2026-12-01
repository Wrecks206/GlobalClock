// Builds the site: renders every page from site/data into dist/www, bundles the
// stylesheet, then packs dist/www into dist/site.json, the one file the Worker serves from.
// Usage: node scripts/build.mjs   (BUILD_DATE=YYYY-MM-DD to pin the date)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(ROOT, 'dist', 'www');
const data = (f) => JSON.parse(fs.readFileSync(path.join(SITE, 'data', f), 'utf8'));
const cities = data('cities.json');
const national = data('national.json');
const news = data('news.json').sort((a, b) => (a.date < b.date ? 1 : -1));
const decks = data('decks.json');
const config = data('config.json');
const geo = data('geo.json');
const explainers = data('explainers.json');
const instruments = data('instruments.json');
// The date as it is in New York, where the footer is signed.
const BUILD_DATE = process.env.BUILD_DATE || new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const NF = new Intl.NumberFormat('en-US');
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const newsId = (n) => 'n-' + n.date + '-' + slugify(n.title).slice(0, 40);
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
const srcList = (s) => (Array.isArray(s) ? s : [s]);
const sup = (s) => srcList(s).map((n) => `<a class="sup" href="#src-${n + 1}" aria-label="Source ${n + 1}">${n + 1}</a>`).join('<span class="sup sup--sep" aria-hidden="true">,</span>');
const bySlug = Object.fromEntries(cities.map((c) => [c.slug, c]));
const GROUPS = [['water', 'Rising seas and surge'], ['rain', 'Floods from rain and rivers'], ['heat', 'Heat'], ['fire', 'Fire and drought']];
const group = (r) => ({ sea: 'water', surge: 'water', land: 'water', rain: 'rain', heat: 'heat', fire: 'fire', water: 'fire' }[r] || r);

// ---------- assets: copy site/ (minus data sources we transform) into dist/www ----------
fs.rmSync(path.join(ROOT, 'dist'), { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
function copyDir(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) { fs.mkdirSync(b, { recursive: true }); copyDir(a, b); } else fs.copyFileSync(a, b);
  }
}
for (const d of ['js', 'data', 'fonts', 'img']) { if (fs.existsSync(path.join(SITE, d))) { fs.mkdirSync(path.join(OUT, d), { recursive: true }); copyDir(path.join(SITE, d), path.join(OUT, d)); } }
fs.copyFileSync(path.join(SITE, 'favicon.svg'), path.join(OUT, 'favicon.svg'));
fs.copyFileSync(path.join(SITE, 'robots.txt'), path.join(OUT, 'robots.txt'));

// one stylesheet: the stamp block first, then tokens, base and the page rules
{
  const src = fs.readFileSync(path.join(SITE, 'css', 'site.css'), 'utf8');
  const tokens = fs.readFileSync(path.join(SITE, 'css', 'tokens.css'), 'utf8');
  const base = fs.readFileSync(path.join(SITE, 'css', 'base.css'), 'utf8');
  const lines = src.split('\n');
  const head = [], rest = [];
  let inHead = true;
  for (const l of lines) {
    if (inHead && /^@import/.test(l)) continue;
    if (inHead && !/^(\/\*| \*|$)/.test(l)) inHead = false;
    (inHead ? head : rest).push(l);
  }
  fs.mkdirSync(path.join(OUT, 'css'), { recursive: true });
  fs.writeFileSync(path.join(OUT, 'css', 'site.css'), head.join('\n') + '\n' + tokens + '\n' + base + '\n' + rest.join('\n'));
}
const V = {};
for (const f of ['css/site.css', 'js/clock.js', 'js/find.js', 'js/map.js', 'js/news.js', 'js/learn.js', 'js/reveal.js', 'js/dial.js', 'js/now.js']) V[f] = hash(fs.readFileSync(path.join(OUT, f)));
const asset = (f) => `/${f}?v=${V[f]}`;

// ---------- chrome ----------
// Other names people search by. The bar's search (find.js) and the worker's /search both read
// /data/cities-index.json, so a new alias needs only a rebuild.
const ALIAS = {
  'new-york': 'nyc manhattan brooklyn queens bronx staten island', 'new-orleans': 'nola', 'washington-dc': 'dc district columbia',
  'tampa-bay': 'tampa st petersburg clearwater', 'los-angeles': 'la long beach', honolulu: 'hawaii oahu maui lahaina', denver: 'boulder colorado',
  dallas: 'fort worth arlington dfw', phoenix: 'mesa scottsdale tempe', 'san-francisco': 'sf oakland bay area', norfolk: 'virginia beach hampton roads',
  fresno: 'bakersfield central valley', raleigh: 'durham triangle', minneapolis: 'st paul twin cities msp', 'kansas-city': 'kc kcmo',
  'oklahoma-city': 'okc', albuquerque: 'abq', jacksonville: 'jax', milwaukee: 'mke', portland: 'pdx oregon', 'san-antonio': 'satx', austin: 'atx',
  'las-vegas': 'vegas', philadelphia: 'philly', seattle: 'tacoma', anchorage: 'alaska', houston: 'harris county', detroit: 'dearborn', 'san-jose': 'silicon valley',
};
const citiesIndex = JSON.stringify(cities.map((c) => ({ slug: c.slug, name: c.name, short: c.short, state: c.state, risk: c.riskLabel, alt: ALIAS[c.slug] || '' })));

function bar(current) {
  const link = (href, label, key) => `<a href="${href}"${current === key ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<header class="bar">
<div class="container bar__in">
<a class="wordmark" href="/" aria-label="Global Warming Clock, home">Global Warming Clock</a>
<form class="find" role="search" action="/search" method="get">
<label class="visually-hidden" for="find">Find a city</label>
<input id="find" name="q" type="search" placeholder="Find a city" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="find-list" aria-autocomplete="list">
<kbd class="find__key" aria-hidden="true">/</kbd>
<ul class="find__list" id="find-list" role="listbox" aria-label="Matching cities" hidden></ul>
</form>
<nav class="bar__nav" aria-label="Sections">${link('/cities', 'Cities', 'cities')}${link('/learn', 'Learn', 'learn')}${link('/news', 'News', 'news')}${link('/give', 'Give', 'give')}${link('/about', 'About', 'about')}</nav>
</div>
</header>`;
}

function foot() {
  return `<footer class="foot">
<div class="container foot__grid">
<div class="foot__letter">
<p>I built these clocks to give climate numbers a place and a date. If one is wrong, <a href="${config.linkedin}" rel="noopener">tell me on LinkedIn</a>.</p>
<p class="foot__sig">${esc(config.author)}</p>
<p class="foot__date">New York, <time datetime="${BUILD_DATE}">${fmtDate(BUILD_DATE)}</time></p>
</div>
<ul class="foot__links">
<li><a href="/#map">Map</a></li><li><a href="/cities">Every clock</a></li><li><a href="/learn">Learn</a></li><li><a href="/news">News</a></li><li><a href="/give">Give</a></li><li><a href="/about">About</a></li>
</ul>
<p class="foot__legal">News summaries drafted by AI. Figures checked ${fmtDate(BUILD_DATE)}.</p>
</div>
</footer>`;
}

function page({ route, title, desc, body, current = '', og = 'home', scripts = [], extraHead = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="__ORIGIN__${route}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Global Warming Clock">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="__ORIGIN__${route}">
<meta property="og:image" content="__ORIGIN__/img/og/${og}.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/hanken-grotesk-latin-600-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibm-plex-mono-latin-500-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset('css/site.css')}">
${extraHead}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
${bar(current)}
<main id="main">
${body}
</main>
${foot()}
<script src="${asset('js/clock.js')}" defer></script>
<script src="${asset('js/find.js')}" defer></script>
${scripts.join('\n')}
</body>
</html>
`;
}

const pauseBtn = '<button class="textbtn" type="button" data-clock-toggle aria-pressed="false" hidden>Pause the clocks</button>';

// ---------- the live dials ----------
// Each city's clock is an instrument (site/data/instruments.json) drawn by js/dial.js from
// /api/live/<city>. The page carries the figures that do not change (flood lines, records, the
// sea-level trend) so the sheet reads in full before the feed answers, and without script.
const YEAR_NOW = Number(BUILD_DATE.slice(0, 4)) + (Number(BUILD_DATE.slice(5, 7)) - 0.5) / 12;
const ft1 = (v) => (v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(1);
const yr = (d) => d.slice(0, 4);
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const AGENCY = { tide: 'NOAA tide gauge', heat: 'NWS station', fire: 'NWS station', river: 'NWS river gauge', drought: 'U.S. Drought Monitor', land: 'NOAA tide gauge' };
function dialRows(c, d) {
  const row = (k, dd, read, extra = '') => `<div><dt>${esc(k)}</dt><dd${read ? ` data-read="${read}"` : ''}${extra}>${dd}</dd></div>`;
  const live = '<span class="dial__wait">reading the feed</span>';
  const rows = [];
  if (d.type === 'tide') {
    const rise = Math.round(d.trend * (YEAR_NOW - 1950.5) / 10);
    rows.push(row('Next high tide', live, 'next'));
    rows.push(row('Flooding starts at', `${ft1(d.flood)} ft`));
    rows.push(row('Highest on record', `${ft1(d.record[0])} ft, ${esc(d.record[2])}, ${yr(d.record[1])}`));
    rows.push(row(d.trendNote ? `Sea level at ${d.trendNote} since 1950` : 'Sea level since 1950', `${rise} in higher`, 'rise'));
  } else if (d.type === 'heat') {
    rows.push(row('Last 24 hours', live, 'day'));
    rows.push(row('Normal for the date', live, 'normal'));
    rows.push(row('Record for the date', live, 'record'));
    rows.push(row(`Days at ${d.hot}° or more this year`, live, 'hot'));
    rows.push(row('This year so far', live, 'rank'));
  } else if (d.type === 'fire') {
    rows.push(row('Since a soaking rain', `${live}<span class="dial__sub" data-read="soakdate"></span>`, 'soak'));
    rows.push(row('Wind now', live, 'wind'));
    rows.push(row('Alerts', live, 'alerts'));
    rows.push(row('Rain since 1 October', live, 'wy'));
  } else if (d.type === 'river') {
    const flood = d.flood[1] != null ? d.flood[1] : d.flood[0];
    if (d.unit === 'cfs') rows.push(row('Flow now', live, 'now'));
    else rows.push(row('Flood stage', `${flood} ft`));
    const top = d.crests[0];
    if (top) rows.push(row('Highest on record', `${top[1]} ft, ${top[2] ? esc(top[2]) + ', ' : ''}${yr(top[0])}`));
    if (d.low) rows.push(row('Lowest on record', `${ft1(d.low[0][1])} ft, ${yr(d.low[0][0])}`));
    rows.push(d.fc ? row('Forecast', live, 'fc') : row('Highest in 30 days', live, 'peak'));
    if (d.crests.length >= 5) rows.push(row('The five highest crests', d.crests.map((x) => yr(x[0])).join(', ')));
  } else if (d.type === 'drought') {
    rows.push(row('Abnormally dry or worse', live, 'd0'));
    rows.push(row('Worst week since 2000', `${d.peak[1]}%, July 2012`, 'peak'));
    rows.push(row('2024 at its worst', live, 'p24'));
    rows.push(row('Map of the week of', live, 'week'));
  } else if (d.type === 'land') {
    const rise = Math.round(d.trend * (YEAR_NOW - 1950.5) / 10);
    rows.push(row('Lost since 1 January', live, 'count'));
    rows.push(row(`Tide at ${d.name}`, live, 'gauge'));
    rows.push(row('Sea level there since 1950', `${rise} in higher`));
  }
  const k = c.clock;
  if (k.mode === 'countdown' && Date.parse(k.at) - Date.parse(BUILD_DATE) < 400 * 864e5 && Date.parse(k.at) > Date.parse(BUILD_DATE) - 60 * 864e5) {
    rows.push(row(cap(k.label.replace(/^until /, '')), `${fmtDate(k.at)}`, 'countdown', ` data-countdown="${k.at}" data-after="in force since ${fmtDate(k.at)}"`));
  }
  return rows.join('\n');
}
const dialTitle = (d) => d.title;
const READS = { tide: 'Tide gauge', heat: 'Weather station', fire: 'Fire weather', river: 'River gauge', drought: 'Drought map', land: 'Land loss' };
function dialDesc(c, d) {
  return { tide: `A 24-hour dial of the water level at ${d.name}, with the next eight hours predicted and the same tide on 1950’s sea level dashed beneath it.`,
    heat: `A 24-hour dial of the temperature at ${d.name}, against the normal range for the date.`,
    fire: `A 24-hour dial of the humidity in ${d.name}, with wind gusts as ticks and the red-flag dry zone shaded.`,
    river: `A 36-day dial of ${d.name}: 30 days measured, then the forecast, against flood stage.`,
    drought: `One ring a year since 2000 of the share of ${d.state} in drought.`,
    land: 'A dial that turns once every 100 minutes, the time coastal Louisiana takes to lose about one football field of land.' }[d.type];
}
function dialFeed(d) {
  const id = { tide: d.station, heat: d.nws, fire: d.nws, river: d.lid, drought: '', land: d.station }[d.type];
  if (d.type === 'drought') return `<a href="${esc(d.src)}" rel="noopener">U.S. Drought Monitor</a>, every Thursday`;
  if (d.type === 'land') return `Tide: <a href="${esc(d.src)}" rel="noopener">NOAA gauge ${d.station}</a>`;
  if (d.type === 'heat' || d.type === 'fire') return `<a href="${esc(d.src)}" rel="noopener">NWS ${id}</a> and NOAA’s climate record`;
  return `Live from <a href="${esc(d.src)}" rel="noopener">${AGENCY[d.type]} ${id}</a>`;
}
function dialSheet(c, opts = {}) {
  const d = instruments[c.slug];
  const id = opts.mini ? '-' + c.slug : '';
  const cfg = { tz: d.tz, flood: d.flood, trend: d.trend, unit: d.unit, low: d.low, per: d.per, state: d.state, name: d.name };
  const strip = d.type === 'tide' ? `<div class="dial__strip">
<p class="dial__striphead">High-tide flood days a year${d.daysStation ? ' at Mayport' : ''}, NOAA’s count since 1950</p>
<svg viewBox="0 0 400 66" preserveAspectRatio="none" aria-hidden="true" focusable="false"></svg>
<p class="dial__stripfoot"><span data-read="days0"></span><span data-read="days1"></span></p>
</div>` : '';
  const h = opts.mini ? 'h3' : 'h2';
  const rows = opts.mini ? '' : dialRows(c, d);
  return `<figure class="sheet dial dial--${d.type}${opts.mini ? ' dial--mini' : ''}" data-dial="${c.slug}" data-type="${d.type}" aria-labelledby="dial-h${id}">
<script type="application/json">${JSON.stringify(cfg).replace(/</g, '\\u003c')}</script>
<div class="sheet__head"><${h} class="sheet__title" id="dial-h${id}">${opts.mini ? `<a href="/city/${c.slug}">${esc(c.name)}</a>` : esc(dialTitle(d))}</${h}><span class="sheet__date" data-dial-status>Live</span></div>
<div class="dial__body">
<svg class="dial__svg" viewBox="0 0 400 400" role="img" aria-labelledby="dial-desc${id}"><desc id="dial-desc${id}">${esc(dialDesc(c, d))}</desc><circle cx="200" cy="200" r="192" class="dial__rim"/><circle cx="200" cy="200" r="60" class="dial__hub"/></svg>
${opts.mini ? '' : `<dl class="dial__read">
${rows}
</dl>`}
</div>
${opts.mini ? '' : strip}
<p class="dial__off" data-dial-off hidden>The live feed did not answer. The record figures still stand; the dial will try again in five minutes.</p>
${opts.mini ? '' : `<figcaption class="sheet__foot"><span>${dialFeed(d)}</span>${pauseBtn}</figcaption>`}
</figure>`;
}

// ---------- home ----------
function home() {
  const b = national.budget;
  const ns = national.sources;
  const t0 = Date.parse(b.t0), YEAR = 365.25 * 864e5;
  const endMs = t0 + (b.gt / b.rateGt) * YEAR;
  const end = new Date(endMs);
  const endLabel = `${MONTHS[end.getUTCMonth()]} ${end.getUTCFullYear()}`;

  const pins = [...cities].sort((a, z) => a.short.localeCompare(z.short)).map((c) => {
    const p = geo.cities.find((g) => g.id === c.slug);
    return `<li><a class="pin" href="/city/${c.slug}" data-id="${c.slug}" style="--x:${(p.x / geo.w * 100).toFixed(2)}%;--y:${(p.y / geo.h * 100).toFixed(2)}%"><span class="pin__dot" aria-hidden="true"></span><span class="pin__name">${esc(c.short)}</span></a></li>`;
  }).join('\n');
  const ny = bySlug['new-york'], no = bySlug['new-orleans'];

  // index: four threat groups, a few cities each; /cities lists every clock live
  const index = GROUPS.map(([g, title]) => {
    const list = cities.filter((c) => group(c.risk) === g).sort((a, z) => a.short.localeCompare(z.short));
    return `<article class="sheet ixcard"><p class="ixcard__n">${list.length}</p><h3 class="ixcard__h"><a href="/cities#${g}">${title}</a></h3></article>`;
  }).join('\n');

  // the budget chart, drawn at build time from the two published estimates (a wide and a narrow cut)
  const now = Date.parse(BUILD_DATE + 'T12:00:00Z');
  const gcbNow = b.gt - b.rateGt * (now - t0) / YEAR;
  const a = national.alt, at0 = Date.parse(a.t0), altEnd = at0 + (a.gt / a.rateGt) * YEAR;
  const altNow = a.gt - a.rateGt * (now - at0) / YEAR;
  const altEndD = new Date(altEnd);
  const altLabel = `${MONTHS[altEndD.getUTCMonth()]} ${altEndD.getUTCFullYear()}`;
  function budgetSvg(W, H, narrow) {
    const L = narrow ? 44 : 64, R = narrow ? 12 : 24, T = 24, B = 56;
    const x0 = Date.UTC(2026, 10, 1), x1 = Date.UTC(2031, 0, 1);
    const X = (ms) => L + (ms - x0) / (x1 - x0) * (W - L - R);
    const Y = (gt) => T + (1 - gt / 200) * (H - T - B);
    const f = (n) => n.toFixed(1);
    const grid = [0, 50, 100, 150, 200].map((g) => `<line x1="${L}" x2="${W - R}" y1="${f(Y(g))}" y2="${f(Y(g))}"/><text x="${L - 10}" y="${f(Y(g) + 4)}" text-anchor="end">${g}</text>`).join('');
    const yrs = (narrow ? [2027, 2029, 2031] : [2027, 2028, 2029, 2030, 2031]).map((y) => `<text x="${f(X(Date.UTC(y, 0, 1)))}" y="${H - B + 28}" text-anchor="middle">${y}</text>`).join('');
    const sm = narrow ? ' short' : '';
    return `<svg class="chart__svg${narrow ? ' chart__svg--narrow' : ' chart__svg--wide'}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart. At 2026 emission rates the remaining 1.5°C carbon budget falls from about ${Math.round(gcbNow)} billion tonnes today to zero in ${endLabel} (Global Carbon Budget 2026). A lower estimate, from Forster and colleagues, reaches zero in ${altLabel}.">
<g class="grid axis">${grid}${yrs}</g>
<line class="zero" x1="${L}" x2="${W - R}" y1="${f(Y(0))}" y2="${f(Y(0))}"/>
<path class="ghost" d="M${f(X(now))} ${f(Y(altNow))} L${f(X(altEnd))} ${f(Y(0))}"/>
<path class="series" d="M${f(X(now))} ${f(Y(gcbNow))} L${f(X(endMs))} ${f(Y(0))}"/>
<g class="mark${sm}">
<circle class="dot" cx="${f(X(now))}" cy="${f(Y(gcbNow))}" r="5"/>
<text class="strong" x="${f(X(now) + 12)}" y="${f(Y(gcbNow) - 12)}">Today: ${Math.round(gcbNow)}${narrow ? '' : ' billion tonnes'}</text>
<circle class="dot" cx="${f(X(endMs))}" cy="${f(Y(0))}" r="5"/>
<text class="strong" x="${f(X(endMs))}" y="${f(Y(0) - 14)}" text-anchor="${narrow ? 'end' : 'middle'}">Zero: ${narrow ? endLabel.slice(0, 3) + ' ' + end.getUTCFullYear() : endLabel}</text>
<circle class="dot dot--ink" cx="${f(X(now))}" cy="${f(Y(altNow))}" r="4"/>
<circle class="dot dot--ink" cx="${f(X(altEnd))}" cy="${f(Y(0))}" r="4"/>
<text x="${f(X(now) + 12)}" y="${f(Y(altNow) + 24)}">${narrow ? 'Lower estimate: ' + Math.round(altNow) : 'Lower estimate: ' + Math.round(altNow) + ' billion tonnes, zero in ' + altLabel}</text>
</g>
</svg>`;
  }
  const chart = budgetSvg(1200, 420, false) + '\n' + budgetSvg(400, 340, true);

  const pickCards = [['carbon-budget', 0], ['sea-level', 2], ['heat', 0]].map(([id, n]) => {
    const d = decks.find((x) => x.id === id), c = d.cards[n];
    return `<article class="sheet hcard" data-reveal>
<h3 class="hcard__q">${esc(c.q)}</h3>
<div class="hcard__a" data-reveal-body><p>${esc(c.a)}</p><p class="card__src">Source: <a href="${esc(c.src.u)}" rel="noopener">${esc(c.src.t)}</a></p></div>
<p class="hcard__go" data-reveal-button></p>
</article>`;
  }).join('\n');

  const latest = news.slice(0, 3).map((n) => `<li><div class="rows__key"><time datetime="${n.date}">${fmtDate(n.date)}</time></div><div class="rows__body"><h3 class="rows__title"><a href="/news#${newsId(n)}">${esc(n.title)}</a></h3><p class="rows__src">Source: ${n.sources.map((s) => esc(s.name)).join(', ')}</p></div></li>`).join('\n');

  const body = `<section class="hero" aria-labelledby="h1">
<div class="container hero__grid">
<div class="hero__text">
<h1 id="h1">The clock is running in every city.</h1>
<p class="lead">Live, sourced clocks for the carbon budget and ${cities.length} American cities.</p>
<div class="actions"><a class="btn btn--primary" href="#map" data-focus-find>Find your city</a><a class="btn" href="/about#how">How the clocks work</a></div>
</div>
<figure class="sheet" aria-labelledby="clock-title">
<div class="sheet__head"><h2 class="sheet__title" id="clock-title">The America clock</h2><time class="sheet__date" data-today datetime="${BUILD_DATE}">${fmtDate(BUILD_DATE)}</time></div>
<table class="ledger">
<tr class="lead-row stack"><th scope="row">The world’s 1.5°C carbon budget runs out in</th><td><p class="readout readout--xl readout--accent" role="timer" data-clock data-mode="budget-time" data-t0="${b.t0}" data-gt="${b.gt}" data-rate="${b.rateGt}"><span class="u">${endLabel}, at 2026’s pace</span></p></td></tr>
<tr><th scope="row">Tonnes of CO₂ left in it</th><td><p class="readout readout--m" data-clock data-mode="budget-tonnes" data-t0="${b.t0}" data-gt="${b.gt}" data-rate="${b.rateGt}"><span class="u">150 billion on 1 January 2027</span></p></td></tr>
<tr><th scope="row">US emissions so far this year, at 2025’s pace</th><td><p class="readout readout--m" data-clock data-mode="us-ytd" data-mt="${national.us.mt}"><span class="u">${NF.format(national.us.mt)} million tonnes in 2025</span></p></td></tr>
</table>
<figcaption class="sheet__foot"><span><a href="${ns[0].u}" rel="noopener">Global Carbon Budget 2026</a> and <a href="${ns[3].u}" rel="noopener">EIA</a></span>${pauseBtn}</figcaption>
</figure>
</div>
</section>

<section class="section--s" id="map" aria-labelledby="map-h">
<div class="container">
<div class="headsplit"><h2 id="map-h">Pick a city on the map.</h2><p class="lead">Every pin opens that city’s own clock.</p></div>
<div class="map__grid">
<div class="map__frame" data-map>
<div class="mapflat" aria-hidden="true"><span class="mapflat__fill"></span><span class="mapflat__lines"></span></div>
<ul class="pins" aria-label="Cities on the map">
${pins}
</ul>
</div>
<aside class="sheet map__panel" data-panel aria-label="The selected city’s clock">
<p class="panel__city" data-p="city">${esc(ny.name)}, ${ny.state}</p>
<p class="panel__risk" data-p="risk">${esc(ny.riskLabel)}</p>
<p class="panel__label" data-p="label">${esc(instruments[ny.slug].title)}</p>
<p class="readout readout--l panel__clock" data-p="reading" data-now="${ny.slug}">\u2026</p>
<p class="panel__means" data-p="means">Floods at ${ft1(instruments[ny.slug].flood)} ft. ${Math.round(instruments[ny.slug].trend * (YEAR_NOW - 1950.5) / 10)} in higher since 1950.</p>
<p class="panel__go"><a data-p="go" href="/city/${ny.slug}">Open the ${esc(ny.short)} clock</a></p>
</aside>
</div>
<p class="caption map__hint" data-map-hint hidden>Drag the map to tilt and turn it.</p>
</div>
</section>

<section class="section--s" aria-labelledby="pair-h">
<div class="container">
<div class="headsplit"><h2 id="pair-h">New York and New Orleans.</h2><p class="lead">Where this project started: rising water, sinking land.</p></div>
<div class="pair">
${dialSheet(ny, { mini: true })}
${dialSheet(no, { mini: true })}
</div>
</div>
</section>

<section class="section" id="cities" aria-labelledby="ix-h">
<div class="container">
<div class="headsplit"><h2 id="ix-h">All ${cities.length} clocks.</h2><p class="lead">Every one runs live. <a href="/cities">See them all ticking</a></p></div>
<div class="cards4">
${index}
</div>
</div>
</section>

<section class="section--l" aria-labelledby="chart-h">
<div class="container">
<div class="headsplit"><h2 id="chart-h">At this pace, zero by ${end.getUTCFullYear()}.</h2><p class="lead">The 1.5°C budget, if the world keeps emitting ${b.rateGt} billion tonnes a year.</p></div>
<figure class="chart">
${chart}
<figcaption class="caption">Billion tonnes of CO₂ left for an even chance of 1.5°C, as of ${fmtDate(BUILD_DATE)}. Solid line: <a href="${ns[0].u}" rel="noopener">Global Carbon Budget 2026</a>. Dashed: <a href="${ns[2].u}" rel="noopener">Forster et al. 2026</a>.</figcaption>
</figure>
</div>
</section>

<section class="section" aria-labelledby="news-h">
<div class="container">
<div class="headsplit"><h2 id="news-h">This week’s climate news.</h2><p class="lead">Summed up and sourced. <a href="/news">All the news</a></p></div>
<ol class="rows" data-news data-limit="3" data-latest="${news[0].date}">
${latest}
</ol>
</div>
</section>

<section class="section--s" aria-labelledby="learn-h">
<div class="container">
<div class="headsplit"><h2 id="learn-h">Test what you know.</h2><p class="lead">Fifty sourced flashcards. <a href="/learn">Open the decks</a></p></div>
<div class="cards3">
${pickCards}
</div>
</div>
</section>

<section class="band--ink" aria-labelledby="give-h">
<div class="container giveband">
<div>
<h2 id="give-h">Where your donation goes.</h2>
<p class="lead">Through GoFundMe, straight to ${esc(config.give.charity)}.</p>
<div class="actions"><a class="btn" href="${esc(config.give.url)}" rel="noopener">Donate on GoFundMe</a><a class="btn" href="/give">Why this charity</a></div>
</div>
<div>
<dl>
<div><dt>Years in a row on Giving Green’s top list</dt><dd>7</dd></div>
</dl>
</div>
</div>
</section>`;
  return page({
    route: '/', title: `Global Warming Clock: live climate clocks for ${cities.length} US cities`,
    desc: `Live, cited clocks for the 1.5°C carbon budget and ${cities.length} American cities, each read from its own tide gauge, weather station or river gauge.`,
    body, current: '', og: 'home',
    scripts: [
      '<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js" integrity="__SRI_THREE__" crossorigin="anonymous" defer></script>',
      '<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js" integrity="__SRI_ORBIT__" crossorigin="anonymous" defer></script>',
      `<script src="${asset('js/now.js')}" defer></script>`,
      `<script src="${asset('js/map.js')}" defer></script>`,
      `<script src="${asset('js/reveal.js')}" defer></script>`,
      `<script src="${asset('js/news.js')}" defer></script>`,
      `<script src="${asset('js/dial.js')}" defer></script>`,
    ],
  });
}

// ---------- city pages ----------
const CHART_HEADS = {
  'new-york': 'How high, and when.', 'new-orleans': 'Slower, but still losing.', miami: 'How high, and when.', houston: 'The new 100-year storm.',
  phoenix: 'Days at 110°F.', 'los-angeles': 'Two fires, side by side.', boston: 'Boston’s planning numbers.', 'las-vegas': 'A record, then a bigger one.',
  'san-francisco': 'How high, and when.', charleston: 'Sunny-day floods, counted.', norfolk: 'Floods a year by 2075.', 'tampa-bay': 'The old record, and Helene’s.',
  dallas: 'Days at 100°F.', philadelphia: 'The river’s highest crests.', anchorage: 'The old high, and the new.',
};
function bars(c) {
  const ch = c.chart; if (!ch) return '';
  const vals = ch.rows.flatMap((r) => (r.v !== undefined ? [r.v] : [r.lo, r.hi]));
  const base = ch.base || 0;
  const max = Math.max(...vals);
  const step = Math.pow(10, Math.floor(Math.log10(max))) / 2;
  const top = ch.top || (max <= 1 ? 1 : max <= 5 ? Math.ceil(max) : max <= 20 ? Math.ceil(max / 5) * 5 : max <= 150 ? Math.ceil(max / 10) * 10 : Math.ceil(max / step - 1e-9) * step);
  const pct = (v) => ((v - base) / (top - base) * 100).toFixed(2) + '%';
  const unit = ch.unit === '°F' || ch.unit === '%' ? ch.unit : ch.unit ? ' ' + ch.unit : '';
  const fmtV = (v) => (Number.isInteger(v) && v >= 1000 ? NF.format(v) : String(v));
  const lead = ch.rows.length - 1;
  const rows = ch.rows.map((r, i) => {
    const isRange = r.v === undefined;
    const from = isRange ? pct(r.lo) : '0%';
    const w = isRange ? ((r.hi - r.lo) / (top - base) * 100).toFixed(2) + '%' : pct(r.v);
    const val = isRange ? `${fmtV(r.lo)} to ${fmtV(r.hi)}${unit}` : `${fmtV(r.v)}${unit}`;
    return `<div class="bars__row${i === lead ? ' is-lead' : ''}${r.proj ? ' is-proj' : ''}"><span class="bars__label">${esc(r.label)}${r.proj ? ' (projected)' : ''}</span><span class="bars__track" aria-hidden="true"><span class="bars__fill" style="--from:${from};--w:${w}"></span></span><span class="bars__value">${val}</span></div>`;
  }).join('\n');
  return `<section class="section--l" aria-labelledby="chart-h">
<div class="container">
<div class="headsplit"><h2 id="chart-h">${esc(c.chartHead || CHART_HEADS[c.slug] || 'The numbers, drawn.')}</h2><p class="lead">${esc(ch.title)}${base ? `, scale from ${base}${unit}` : ''}.</p></div>
<figure class="bars" aria-label="${esc(ch.title)}">
<div class="bars__rows">
${rows}
</div>
<figcaption class="caption">${ch.note ? esc(ch.note) + ' ' : ''}Source: ${srcList(ch.src).map((n) => `<a href="#src-${n + 1}">${esc(c.sources[n].t.split(':')[0])}</a>`).join(', ')}.</figcaption>
</figure>
</div>
</section>`;
}
function related(c) {
  const g = group(c.risk);
  const same = cities.filter((x) => x.slug !== c.slug && group(x.risk) === g);
  const rest = cities.filter((x) => x.slug !== c.slug && group(x.risk) !== g);
  const pick = [...same, ...rest].slice(0, 3);
  return pick.map((x, i) => `<tr><th scope="row"><a href="/city/${x.slug}">${esc(x.name)}</a></th><td>${READS[instruments[x.slug].type]}</td><td class="num"><span data-now="${x.slug}">\u2026</span></td></tr>`).join('\n');
}
function cityPage(c) {
  const k = c.clock;
  const share = `https://www.linkedin.com/sharing/share-offsite/?url=__ORIGIN_ENC__%2Fcity%2F${c.slug}`;
  const fact = (f) => `<div><div class="rows__key">${f.n ? `<p class="fact__n">${esc(f.n)}</p>` : ''}<p class="fact__k">${esc(f.k)}</p></div><div class="rows__body"><p>${esc(f.t)}${sup(f.src)}</p></div></div>`;
  // facts can be split into headed groups (New York: Sandy and Ida, then what comes next)
  let from = 0;
  const groups = (c.groups || [{ head: 'What the record shows.', count: c.facts.length }]).map((g) => ({ head: g.head, facts: c.facts.slice(from, from += g.count) }));
  const factSections = groups.map((g, gi) => `<section class="${gi ? 'section' : 'section--s'}" aria-labelledby="facts-h${gi || ''}">
<div class="container">
<div class="headsplit"><h2 id="facts-h${gi || ''}">${esc(g.head)}</h2></div>
<div class="rows facts">
${g.facts.map(fact).join('\n')}
</div>
</div>
</section>`).join('\n');
  const srcs = c.sources.map((s, i) => `<li id="src-${i + 1}"><a href="${esc(s.u)}" rel="noopener">${esc(s.t)}</a></li>`).join('\n');
  const body = `<section class="hero" aria-labelledby="h1">
<div class="container hero__grid">
<div class="hero__text">
<h1 id="h1">${esc(c.h1)}</h1>
<p class="lead">${esc(c.lede)}</p>
<div class="actions"><a class="btn btn--primary" href="${share}" rel="noopener">Share on LinkedIn</a><a class="btn" href="#sources">Sources</a></div>
</div>
${dialSheet(c)}
</div>
</section>

${factSections}
${bars(c)}
<section class="section" aria-labelledby="more-h">
<div class="container">
<div class="headsplit"><h2 id="more-h">Clocks like this one.</h2><p class="lead"><a href="/cities">See all ${cities.length} clocks</a></p></div>
<table class="clocks clocks--wide"><thead><tr><th scope="col">City</th><th scope="col">Reads</th><th scope="col" class="num">Now</th></tr></thead><tbody>
${related(c)}
</tbody></table>
</div>
</section>

<section class="section" id="sources" aria-labelledby="src-h" data-reveal data-open="Show all ${c.sources.length} sources" data-close="Hide the sources">
<div class="container">
<div class="headsplit"><h2 id="src-h">Sources.</h2><p class="lead">Each number on this page links to one. <span data-reveal-button></span></p></div>
<ol class="sources" data-reveal-body>
${srcs}
</ol>
</div>
</section>`;
  return page({ route: '/city/' + c.slug, title: `${c.name}: ${c.h1.replace(/\.$/, '')} | Global Warming Clock`, desc: `${c.lede} A live, cited climate clock for ${c.name}.`, body, current: 'cities', og: c.slug, scripts: [`<script src="${asset('js/reveal.js')}" defer></script>`, `<script src="${asset('js/now.js')}" defer></script>`, `<script src="${asset('js/dial.js')}" defer></script>`] });
}

// ---------- explainers ----------
const explainerCards = () => `<div class="cards2">
${explainers.map((e) => `<article class="sheet ixcard ixcard--x"><h3 class="ixcard__h"><a href="/explainers/${e.slug}">${esc(e.short)}</a></h3><p class="ixcard__n">${esc(e.card.n)}</p><p class="caption">${esc(e.card.t)}</p></article>`).join('\n')}
</div>`;
function explainerPage(e) {
  const steps = `<section class="steps" aria-label="${esc(e.short)}, in ${e.steps.length} numbers">
<ol class="container steps__list">
${e.steps.map((st, i) => `<li class="step" id="s-${i + 1}"><p class="step__n">${esc(st.n)}</p><div class="step__body"><h2>${esc(st.head)}.</h2><p class="step__t">${esc(st.t)}${sup(st.src)}</p></div></li>`).join('\n')}
</ol>
</section>`;
  const c = e.city && bySlug[e.city];
  const srcs = e.sources.map((s, i) => `<li id="src-${i + 1}"><a href="${esc(s.u)}" rel="noopener">${esc(s.t)}</a></li>`).join('\n');
  const others = explainers.filter((x) => x.slug !== e.slug);
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">${esc(e.title)}</h1>
<p class="lead">${esc(e.lede)}</p>
</div>
</section>
${steps}
${e.chart ? bars({ chart: e.chart, chartHead: e.chartHead, sources: e.sources, slug: e.slug }) : ''}
<section class="section" aria-labelledby="next-h">
<div class="container">
<div class="headsplit"><h2 id="next-h">Keep reading.</h2>${c ? `<p class="lead"><a href="/city/${c.slug}">Open the ${esc(c.short)} clock</a></p>` : ''}</div>
<ul class="rows nextlist">
${others.map((x) => `<li><div class="rows__key"><p class="fact__n">${esc(x.card.n)}</p></div><div class="rows__body"><h3 class="rows__title"><a href="/explainers/${x.slug}">${esc(x.short)}</a></h3></div></li>`).join('\n')}
</ul>
</div>
</section>
<section class="section" id="sources" aria-labelledby="src-h" data-reveal data-open="Show all ${e.sources.length} sources" data-close="Hide the sources">
<div class="container">
<div class="headsplit"><h2 id="src-h">Sources.</h2><p class="lead">Written with AI help. Each number links to its source. <span data-reveal-button></span></p></div>
<ol class="sources" data-reveal-body>
${srcs}
</ol>
</div>
</section>`;
  return page({ route: '/explainers/' + e.slug, title: `${e.short} | Global Warming Clock`, desc: e.lede, body, current: 'news', og: 'x-' + e.slug, scripts: [`<script src="${asset('js/reveal.js')}" defer></script>`] });
}

// ---------- every clock ----------
function citiesPage() {
  const sections = GROUPS.map(([g, title], gi) => {
    const list = cities.filter((c) => group(c.risk) === g).sort((a, z) => a.short.localeCompare(z.short));
    const rows = list.map((c) => `<tr><th scope="row"><a href="/city/${c.slug}">${esc(c.name)}</a><span class="clocks__st">${c.state}</span></th><td>${READS[instruments[c.slug].type]}</td><td class="num"><span data-now="${c.slug}">\u2026</span></td></tr>`).join('\n');
    return `<section class="${gi ? 'section' : 'section--s'}" id="${g}" aria-labelledby="g-${g}">
<div class="container">
<div class="headsplit"><h2 id="g-${g}">${title}.</h2><p class="lead">${list.length} cities.</p></div>
<table class="clocks clocks--wide clocks--all"><thead><tr><th scope="col">City</th><th scope="col">Reads</th><th scope="col" class="ta-r">Now</th></tr></thead><tbody>
${rows}
</tbody></table>
</div>
</section>`;
  }).join('\n');
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">Every clock, live.</h1>
<div class="headsplit__aside"><p class="lead">${cities.length} cities, each read from its own tide gauge, weather station or river gauge.</p></div>
</div>
</section>
${sections}`;
  return page({ route: '/cities', title: `Every clock: ${cities.length} US cities, live | Global Warming Clock`, desc: `Live climate clocks for ${cities.length} American cities, grouped by rising seas, floods, heat, fire and drought.`, body, current: 'cities', og: 'cities', scripts: [`<script src="${asset('js/now.js')}" defer></script>`] });
}

// ---------- learn ----------
// Quizlet's import box takes one card per line: question, a tab, then the answer.
const tsv = (d) => d.cards.map((c) => `${c.q}\t${c.a} (Source: ${c.src.t})`).join('\n') + '\n';
function learn() {
  const deckData = JSON.stringify(decks.map((d) => ({ ...d, quizlet: config.quizlet[d.id] || '' }))).replace(/</g, '\\u003c');
  const tabs = decks.map((d, i) => `<button class="deck__tab" type="button" role="tab" id="tab-${d.id}" aria-selected="${i === 0}" aria-controls="deck-card"${i ? ' tabindex="-1"' : ''}>${esc(d.title)}<span class="num">${d.cards.length}</span></button>`).join('\n');
  const lists = decks.map((d) => `<h3 class="qlist__h">${esc(d.title)}</h3><ul class="qlist">${d.cards.map((c) => `<li><p class="qlist__q">${esc(c.q)}</p><p>${esc(c.a)}</p><p class="card__src">Source: <a href="${esc(c.src.u)}" rel="noopener">${esc(c.src.t)}</a></p></li>`).join('')}</ul>`).join('\n');
  const qrows = decks.map((d) => {
    const id = (config.quizlet[d.id] || '').trim();
    return `<tr><th scope="row">${esc(d.title)}</th><td class="num" data-label="Cards">${d.cards.length}</td><td data-label="Get it"><button class="textbtn" type="button" data-copy="${d.id}" hidden>Copy for Quizlet</button> <a href="/quizlet/${d.id}.tsv" download>Download</a></td><td data-label="On Quizlet">${id ? `<a href="https://quizlet.com/${encodeURIComponent(id)}/flashcards" rel="noopener">Open the set</a>` : '<span class="muted">Coming soon</span>'}</td></tr>`;
  }).join('\n');
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">Fifty cards, each with its source.</h1>
<p class="lead">Flip through a deck, test yourself, or take it to Quizlet.</p>
</div>
</section>

<section class="section--s" aria-labelledby="cards-h">
<div class="container">
<div class="headsplit"><h2 id="cards-h">Flip through a deck.</h2><p class="lead">Answer in your head, then check.</p></div>
<div class="deck" data-deck hidden>
<div class="deck__tabs" role="tablist" aria-label="Decks" aria-orientation="vertical">
${tabs}
</div>
<div class="deck__panel" id="deck-card" role="tabpanel">
<div class="sheet card">
<p class="card__count" data-c="count">Card 1 of 10</p>
<p class="card__q" data-c="q" tabindex="-1"></p>
<div class="card__back" data-c="back" hidden><p class="card__a" data-c="a"></p><p class="card__src" data-c="src"></p></div>
<div class="card__controls">
<button class="btn btn--primary" type="button" data-act="flip" aria-expanded="false">Show the answer</button>
<button class="btn" type="button" data-act="know" disabled>I knew it</button>
<button class="btn" type="button" data-act="next">Next card</button>
<span class="card__tally" data-c="tally" aria-live="polite"></span>
</div>
</div>
</div>
</div>
<noscript><div class="qlists">${lists}</div></noscript>
</div>
</section>

<section class="section" aria-labelledby="test-h">
<div class="container">
<div class="headsplit"><h2 id="test-h">Test yourself.</h2><p class="lead">Ten questions from all five decks, four choices each.</p></div>
<div class="sheet quiz" data-quiz hidden>
<div class="quiz__top"><p class="card__count" data-z="count">Question 1 of 10</p><p class="card__tally" data-z="score" aria-live="polite">0 right</p></div>
<p class="card__q" id="quiz-q" data-z="q" tabindex="-1"></p>
<div class="quiz__opts" role="radiogroup" aria-labelledby="quiz-q" data-z="opts"></div>
<p class="quiz__note" data-z="note" aria-live="polite" hidden></p>
<div class="card__controls">
<button class="btn btn--primary" type="button" data-z="check" disabled>Check</button>
<button class="btn btn--primary" type="button" data-z="next" hidden>Next question</button>
<button class="btn" type="button" data-z="again">New test</button>
</div>
</div>
<noscript><p class="lead">The test needs JavaScript. Every card is listed above, with its answer.</p></noscript>
</div>
</section>

<section class="section" aria-labelledby="deep-h">
<div class="container">
<div class="headsplit"><h2 id="deep-h">Go deeper.</h2><p class="lead">Four explainers behind the cards.</p></div>
${explainerCards()}
</div>
</section>

<section class="section" aria-labelledby="ql-h">
<div class="container">
<div class="headsplit"><h2 id="ql-h">Take it to Quizlet.</h2><p class="lead">Paste a copied deck into Quizlet’s import box.</p></div>
<table class="table qtable">
<thead><tr><th scope="col">Deck</th><th scope="col" class="ta-r">Cards</th><th scope="col">Get it</th><th scope="col">On Quizlet</th></tr></thead>
<tbody>
${qrows}
</tbody>
</table>
</div>
</section>`;
  return page({
    route: '/learn', title: 'Learn: climate flashcards with sources | Global Warming Clock',
    desc: 'Fifty flashcards and a quick test on the carbon budget, sea-level rise, heat, floods and fire in US cities, each answer linked to its source.',
    body, current: 'learn', og: 'learn',
    scripts: [`<script type="application/json" id="decks-data">${deckData}</script>`, `<script src="${asset('js/learn.js')}" defer></script>`],
  });
}

// ---------- news ----------
function newsPage() {
  // grouped by month, newest first; news.js rebuilds the same markup from /api/news when the weekly task adds stories
  const months = [];
  for (const n of news) { const key = n.date.slice(0, 7); let m = months.find((x) => x.key === key); if (!m) months.push(m = { key, items: [] }); m.items.push(n); }
  const label = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
  const item = (n) => `<li id="${newsId(n)}" data-reveal data-open="Read summary" data-close="Hide summary"><div class="rows__key"><time datetime="${n.date}">${fmtDate(n.date)}</time></div><div class="rows__body"><h3 class="rows__title"><a href="${esc(n.sources[0].url)}" rel="noopener">${esc(n.title)}</a></h3><div data-reveal-body><p class="rows__text">${esc(n.summary)}</p></div><p class="rows__src">Source: ${n.sources.map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a>`).join(', ')}</p><p class="rows__more" data-reveal-button></p></div></li>`;
  const sections = months.map((m) => `<section class="section--s" aria-labelledby="m-${m.key}">
<div class="container">
<div class="headsplit"><h2 id="m-${m.key}">${label(m.key)}.</h2></div>
<ol class="rows news">
${m.items.map(item).join('\n')}
</ol>
</div>
</section>`).join('\n');
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">Climate news, summed up weekly.</h1>
<p class="lead">Headlines open the reporting. Summaries fold open below.</p>
</div>
</section>
<section class="section--s" aria-labelledby="ex-h">
<div class="container">
<div class="headsplit"><h2 id="ex-h">Explainers.</h2><p class="lead">The longer reads, each in a few big numbers.</p></div>
${explainerCards()}
</div>
</section>
<div data-news-archive data-latest="${news[0].date}">
${sections}
</div>
<section class="section" aria-labelledby="made-h">
<div class="container">
<div class="headsplit"><h2 id="made-h">How these are made.</h2></div>
<div class="rows facts">
<div><div class="rows__key"><p class="fact__n">Mondays</p><p class="fact__k">When</p></div><div class="rows__body"><p>Claude, an AI model, reads the week’s climate reporting and picks three to five stories.</p></div></div>
<div><div class="rows__key"><p class="fact__n">55 words</p><p class="fact__k">How long</p></div><div class="rows__body"><p>The most any summary runs. Each one links to the reporting it draws on.</p></div></div>
<div><div class="rows__key"><p class="fact__k">Corrections</p></div><div class="rows__body"><p>Spot a mistake? <a href="${config.linkedin}" rel="noopener">Tell me on LinkedIn</a> and it gets fixed.</p></div></div>
</div>
</div>
</section>`;
  return page({ route: '/news', title: 'Climate news, summed up weekly | Global Warming Clock', desc: 'Short, sourced summaries of the week’s climate news, from COP31 to US heat records.', body, current: 'news', og: 'news', scripts: [`<script src="${asset('js/reveal.js')}" defer></script>`, `<script src="${asset('js/news.js')}" defer></script>`] });
}

// ---------- give ----------
const GIVE_SOURCES = [
  ['Clean Air Task Force: seventh year on Giving Green’s list (October 2026)', 'https://www.catf.us/2026/10/clean-air-task-force-recognized-among-worlds-most-effective-climate-organizations-seventh-consecutive-year/'],
  ['Giving Green: top climate nonprofits', 'https://www.givinggreen.earth/recommendations'],
  ['Giving Green: how it picks, and what it does not rate (FAQ)', 'https://www.givinggreen.earth/faq'],
  ['Founders Pledge: climate giving recommendations', 'https://www.founderspledge.com/news/climategiving2025'],
  ['Charity Navigator: Clean Air Task Force, 4 of 4 stars', 'https://www.charitynavigator.org/ein/043512550'],
  ['GoFundMe: start a charity fundraiser (2.2% + $0.30 fee)', 'https://www.gofundme.com/start/charity-fundraising'],
  ['GoFundMe: fees, and tips are optional', 'https://support.gofundme.com/hc/en-us/articles/203604424'],
  ['GoFundMe: personal and nonprofit fundraisers compared', 'https://support.gofundme.com/hc/en-us/articles/203603984'],
  ['GoFundMe: tax information for donors', 'https://support.gofundme.com/hc/en-us/articles/360039267752'],
  ['Giving Green: the Giving Green Fund', 'https://givinggreen.earth/giving-green-fund'],
  ['Charity Navigator: Waterfront Alliance, 4 of 4 stars', 'https://www.charitynavigator.org/ein/134355067'],
  ['Charity Navigator: Coalition to Restore Coastal Louisiana, 3 of 4 stars', 'https://www.charitynavigator.org/ein/721115589'],
  ['Waterfront Alliance: resilient waterfronts for New York and New Jersey', 'https://waterfrontalliance.org/'],
  ['Candid (GuideStar): Coalition to Restore Coastal Louisiana', 'https://www.guidestar.org/profile/72-1115589'],
];
function give() {
  const fee = (gift) => Math.round((gift * 0.022 + 0.3) * 100) / 100;
  const net = (50 - fee(50)).toFixed(2);
  const body = `<section class="hero" aria-labelledby="h1">
<div class="container hero__grid">
<div class="hero__text">
<h1 id="h1">Where your donation goes.</h1>
<p class="lead">To ${esc(config.give.charity)}, through GoFundMe, straight to the charity.</p>
<div class="actions"><a class="btn btn--primary" href="${esc(config.give.url)}" rel="noopener">Donate on GoFundMe</a><a class="btn" href="#why">Why this charity</a></div>
</div>
<figure class="sheet" aria-labelledby="give-sheet">
<div class="sheet__head"><h2 class="sheet__title" id="give-sheet">The pick, in figures</h2><span class="sheet__date">${fmtDate(BUILD_DATE)}</span></div>
<table class="ledger">
<tr><th scope="row">Years on Giving Green’s top list</th><td><span class="readout readout--l"><span class="n">7</span></span></td></tr>
<tr><th scope="row">Of a $50 gift, reaches the charity</th><td><span class="readout readout--l"><span class="n">$${net}</span></span></td></tr>
<tr><th scope="row">Money that passes through this site</th><td><span class="readout readout--l"><span class="n">$0</span></span></td></tr>
</table>
<figcaption class="sheet__foot"><span>Sources: <a href="#src-1">Clean Air Task Force</a>, <a href="#src-6">GoFundMe</a></span></figcaption>
</figure>
</div>
</section>

<section class="section--s" id="why" aria-labelledby="why-h">
<div class="container">
<div class="headsplit"><h2 id="why-h">Why Clean Air Task Force.</h2></div>
<div class="rows facts">
<div><div class="rows__key"><p class="fact__n">7 years</p><p class="fact__k">Rated</p></div><div class="rows__body"><p>Named a top climate nonprofit by Giving Green every year since 2020.${sup([0, 1])}</p></div></div>
<div><div class="rows__key"><p class="fact__n">$1</p><p class="fact__k">A tonne</p></div><div class="rows__body"><p>Giving Green’s bar for a top pick: about $1 per tonne of CO₂ cut.${sup(2)}</p></div></div>
<div><div class="rows__key"><p class="fact__k">Why it fits</p></div><div class="rows__body"><p>These clocks run on emissions. Cutting them slows every one.</p></div></div>
</div>
</div>
</section>

<section class="section--s" aria-labelledby="how-h">
<div class="container">
<div class="headsplit"><h2 id="how-h">How the money moves.</h2><p class="lead">A charity fundraiser: tax-deductible, and I never hold the money.${sup([7, 8])}</p></div>
<ol class="flow">
<li><p class="flow__n num" aria-hidden="true">1</p><h3 class="flow__t">You give on GoFundMe</h3><p>2.2% + $0.30 a gift, tips optional.${sup([5, 6])}</p></li>
<li><p class="flow__n num" aria-hidden="true">2</p><h3 class="flow__t">PayPal Giving Fund</h3><p>Sends your tax receipt.${sup(8)}</p></li>
<li><p class="flow__n num" aria-hidden="true">3</p><h3 class="flow__t">Clean Air Task Force</h3><p>Paid monthly.${sup(7)}</p></li>
</ol>
</div>
</section>

<section class="section--l" aria-labelledby="weigh-h">
<div class="container">
<div class="headsplit"><h2 id="weigh-h">What else we weighed.</h2><p class="lead">No climate evaluator rates local work yet.${sup(2)}</p></div>
<table class="table table--roomy">
<thead><tr><th scope="col">Option</th><th scope="col">Works on</th><th scope="col">Rated by</th></tr></thead>
<tbody>
<tr class="is-lead"><th scope="row">Clean Air Task Force</th><td data-label="Works on">Cutting emissions worldwide</td><td data-label="Rated by">Giving Green, Founders Pledge${sup([1, 3, 4])}</td></tr>
<tr><th scope="row">Giving Green Fund</th><td data-label="Works on">Splits gifts among top picks${sup(9)}</td><td data-label="Rated by">Giving Green</td></tr>
<tr><th scope="row">Waterfront Alliance</th><td data-label="Works on">New York and New Jersey floods${sup(12)}</td><td data-label="Rated by">Charity Navigator${sup(10)}</td></tr>
<tr><th scope="row">Coalition to Restore Coastal Louisiana</th><td data-label="Works on">Louisiana’s coast${sup(13)}</td><td data-label="Rated by">Charity Navigator${sup(11)}</td></tr>
</tbody>
</table>
<p class="caption weigh__note">Cutting emissions slows every clock here, so the pick stays.</p>
</div>
</section>

<section class="section" id="sources" aria-labelledby="src-h" data-reveal data-open="Show all ${GIVE_SOURCES.length} sources" data-close="Hide the sources">
<div class="container">
<div class="headsplit"><h2 id="src-h">Sources.</h2><p class="lead">Each number on this page links to one. <span data-reveal-button></span></p></div>
<ol class="sources" data-reveal-body>
${GIVE_SOURCES.map(([t, u], n) => `<li id="src-${n + 1}"><a href="${esc(u)}" rel="noopener">${esc(t)}</a></li>`).join('\n')}
</ol>
</div>
</section>`;
  return page({ route: '/give', title: 'Where donations go | Global Warming Clock', desc: 'Donations go through GoFundMe straight to Clean Air Task Force, a top climate nonprofit by Giving Green’s ratings seven years running.', body, current: 'give', og: 'give', scripts: [`<script src="${asset('js/reveal.js')}" defer></script>`] });
}

// ---------- about ----------
function about() {
  const b = national.budget, ns = national.sources;
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">How the clocks are counted.</h1>
<div class="headsplit__aside"><p class="lead">Every number names its source. Here is the arithmetic behind them.</p><div class="actions"><a class="btn btn--primary" href="/#map">Find your city</a></div></div>
</div>
</section>

<section class="section--s" aria-labelledby="how-h" id="how">
<div class="container">
<div class="headsplit"><h2 id="how-h">The America clock.</h2></div>
<table class="table">
<thead><tr><th scope="col">Figure</th><th scope="col">How it is counted</th><th scope="col">Source</th></tr></thead>
<tbody>
<tr><th scope="row">Budget left for 1.5°C</th><td data-label="How it is counted">${b.gt} billion tonnes on 1 January 2027, minus ${b.rateGt} billion a year, about 1,372 tonnes a second</td><td data-label="Source"><a href="${ns[0].u}" rel="noopener">Global Carbon Budget 2026</a></td></tr>
<tr><th scope="row">Time left</th><td data-label="How it is counted">What is left, divided by that rate</td><td data-label="Source"><a href="${ns[1].u}" rel="noopener">University of Exeter</a></td></tr>
<tr><th scope="row">US emissions this year</th><td data-label="How it is counted">${NF.format(national.us.mt)} million tonnes in 2025, spread evenly over this year</td><td data-label="Source"><a href="${ns[3].u}" rel="noopener">EIA</a></td></tr>
</tbody>
</table>
<p class="caption about__note">A lower estimate, <a href="${ns[2].u}" rel="noopener">Forster et al. 2026</a>: 130 billion tonnes from January 2026, gone early in 2029.</p>
</div>
</section>

<section class="section" aria-labelledby="kinds-h">
<div class="container">
<div class="headsplit"><h2 id="kinds-h">How a city dial reads.</h2></div>
<div class="rows facts">
<div><div class="rows__key"><p class="fact__n">24 h</p><p class="fact__k">Tide and weather</p></div><div class="rows__body"><p>The last day at a NOAA or NWS gauge, now at the top.</p></div></div>
<div><div class="rows__key"><p class="fact__n">36 d</p><p class="fact__k">Rivers</p></div><div class="rows__body"><p>Thirty days at an NWS river gauge, then its forecast.</p></div></div>
<div><div class="rows__key"><p class="fact__n">1 yr</p><p class="fact__k">Drought and land</p></div><div class="rows__body"><p>Ohio’s drought in yearly rings; Louisiana’s lost field.</p></div></div>
</div>
</div>
</section>

<section class="section--s" aria-labelledby="ai-h">
<div class="container">
<div class="headsplit"><h2 id="ai-h">Where AI is used.</h2></div>
<div class="rows facts">
<div><div class="rows__key"><p class="fact__k">News</p></div><div class="rows__body"><p>Claude, an AI model, drafts the weekly summaries from the reporting each links to.</p></div></div>
<div><div class="rows__key"><p class="fact__k">Research</p></div><div class="rows__body"><p>Claude helped find and check sources. Every figure links to one, so you can check too.</p></div></div>
</div>
</div>
</section>

<section class="section" aria-labelledby="who-h">
<div class="container">
<div class="headsplit"><h2 id="who-h">Who made it.</h2></div>
<div class="maker">
<p class="maker__name">${esc(config.author)}</p>
<p class="maker__line">${esc(config.bio)}</p>
<div class="actions"><a class="btn" href="${config.linkedin}" rel="noopener">Message me on LinkedIn</a><a class="btn" href="/give">Where donations go</a></div>
</div>
</div>
</section>`;
  return page({ route: '/about', title: 'How the clocks are counted | Global Warming Clock', desc: 'The sources and arithmetic behind every clock on Global Warming Clock, and where AI is used.', body, current: 'about', og: 'about' });
}

function notFound() {
  const body = `<section class="hero lost" aria-labelledby="h1">
<div class="container hero__grid">
<div class="hero__text">
<h1 id="h1">No clock at this address.</h1>
<p class="lead">Search for a city above, or pick one on the map.</p>
<div class="actions"><a class="btn btn--primary" href="/#map">Open the map</a></div>
</div>
</div>
</section>`;
  return page({ route: '/404', title: 'Not found | Global Warming Clock', desc: 'This page does not exist.', body });
}

// ---------- write ----------
const write = (rel, html) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, html); };
write('index.html', home());
for (const c of cities) write(`city/${c.slug}.html`, cityPage(c));
write('cities.html', citiesPage());
for (const e of explainers) write(`explainers/${e.slug}.html`, explainerPage(e));
write('learn.html', learn());
write('news.html', newsPage());
write('give.html', give());
write('about.html', about());
write('404.html', notFound());

// subresource integrity for the two library files, from the same npm release
const NM = process.env.NODE_MODULES || '/home/claude/build/deps/node_modules';
const sri = (f) => 'sha384-' + crypto.createHash('sha384').update(fs.readFileSync(path.join(NM, f))).digest('base64');
const home_ = path.join(OUT, 'index.html');
fs.writeFileSync(home_, fs.readFileSync(home_, 'utf8').replace('__SRI_THREE__', sri('three/build/three.min.js')).replace('__SRI_ORBIT__', sri('three/examples/js/controls/OrbitControls.js')));

// ---------- bundle ----------
write('data/cities-index.json', citiesIndex);
for (const d of decks) { write(`quizlet/${d.id}.tsv`, tsv(d)); fs.writeFileSync(path.join(ROOT, 'quizlet', `${d.id}.tsv`), tsv(d)); }
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.tsv': 'text/tab-separated-values; charset=utf-8' };
const files = {};
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { walk(f); continue; }
    const rel = '/' + path.relative(OUT, f).split(path.sep).join('/');
    const ext = path.extname(f), buf = fs.readFileSync(f);
    const text = /^(text|application\/json|image\/svg)/.test(TYPES[ext] || '');
    files[rel] = { type: TYPES[ext] || 'application/octet-stream', body: text ? buf.toString('utf8') : buf.toString('base64'), b64: !text };
  }
})(OUT);
const version = hash(JSON.stringify(files));
const bundle = { version, built: BUILD_DATE, files };
fs.writeFileSync(path.join(ROOT, 'dist', 'site.json'), JSON.stringify(bundle));
fs.writeFileSync(path.join(ROOT, 'dist', 'version.txt'), version + '\n');
console.log('built', Object.keys(files).length, 'files, version', version, 'bundle', fs.statSync(path.join(ROOT, 'dist', 'site.json')).size, 'bytes');
