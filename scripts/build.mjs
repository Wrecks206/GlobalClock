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
const BUILD_DATE = process.env.BUILD_DATE || new Date().toISOString().slice(0, 10);

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDate = (iso) => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const NF = new Intl.NumberFormat('en-US');
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const newsId = (n) => 'n-' + n.date + '-' + slugify(n.title).slice(0, 40);
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex').slice(0, 10);
const srcList = (s) => (Array.isArray(s) ? s : [s]);
const sup = (s) => srcList(s).map((n) => `<a class="sup" href="#src-${n + 1}" aria-label="Source ${n + 1}">${n + 1}</a>`).join('');
const bySlug = Object.fromEntries(cities.map((c) => [c.slug, c]));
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
for (const f of ['css/site.css', 'js/clock.js', 'js/find.js', 'js/map.js', 'js/news.js', 'js/learn.js', 'js/reveal.js']) V[f] = hash(fs.readFileSync(path.join(OUT, f)));
const asset = (f) => `/${f}?v=${V[f]}`;

// ---------- chrome ----------
const citiesIndex = JSON.stringify(cities.map((c) => ({ slug: c.slug, name: c.name, short: c.short, state: c.state, risk: c.riskLabel, alt: c.slug === 'washington-dc' ? 'dc district columbia' : c.slug === 'new-york' ? 'nyc manhattan brooklyn queens bronx staten' : c.slug === 'new-orleans' ? 'nola' : c.slug === 'tampa-bay' ? 'tampa st petersburg clearwater' : c.slug === 'los-angeles' ? 'la' : c.slug === 'honolulu' ? 'hawaii oahu maui lahaina' : c.slug === 'denver' ? 'boulder colorado' : '' }))).replace(/</g, '\\u003c');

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
<nav class="bar__nav" aria-label="Sections">${link('/#cities', 'Cities', 'cities')}${link('/learn', 'Learn', 'learn')}${link('/news', 'News', 'news')}${link('/give', 'Give', 'give')}${link('/about', 'About', 'about')}</nav>
</div>
</header>`;
}

function foot() {
  return `<footer class="foot">
<div class="container foot__grid">
<div class="foot__letter">
<p>I built these clocks so the numbers behind climate change have a place and a date. Every figure links to where it came from. If one is wrong, <a href="${config.linkedin}" rel="noopener">tell me on LinkedIn</a>.</p>
<p class="foot__sig">${esc(config.author)}</p>
<p class="foot__date">New York, <time datetime="${BUILD_DATE}">${fmtDate(BUILD_DATE)}</time></p>
</div>
<ul class="foot__links">
<li><a href="/#map">Map</a></li><li><a href="/#cities">Every clock</a></li><li><a href="/learn">Learn</a></li><li><a href="/news">News</a></li><li><a href="/give">Give</a></li><li><a href="/about">About</a></li>
</ul>
<p class="foot__legal">News summaries are drafted by Claude, an AI model. Figures checked on ${fmtDate(BUILD_DATE)}.</p>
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
<script type="application/json" id="cities-index">${citiesIndex}</script>
<script src="${asset('js/clock.js')}" defer></script>
<script src="${asset('js/find.js')}" defer></script>
${scripts.join('\n')}
</body>
</html>
`;
}

// ---------- clock read-outs ----------
// Without script each read-out holds its date in words; clock.js replaces it with live figures.
function clockAttrs(c, extra = '') {
  const k = c.clock;
  if (k.mode === 'rate') return `data-clock data-mode="rate" data-per="${k.per}" data-tz="-6" data-unit="${esc(k.unit)}"${extra}`;
  return `data-clock data-mode="${k.mode}" data-at="${k.at}"${k.after ? ` data-after="${esc(k.after)}"` : ''}${extra}`;
}
function clockFallback(c) {
  const k = c.clock;
  if (k.mode === 'rate') return `<span class="u">one every ${k.per} minutes</span>`;
  return `<span class="u">${k.mode === 'since' ? 'since' : 'until'} ${k.at.slice(0, 4)}</span>`;
}
const pauseBtn = '<button class="textbtn" type="button" data-clock-toggle aria-pressed="false" hidden>Pause the clocks</button>';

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

  // index: countdowns soonest first, then the counters
  const downs = cities.filter((c) => c.clock.mode === 'countdown').sort((a, z) => Date.parse(a.clock.at) - Date.parse(z.clock.at));
  const ups = cities.filter((c) => c.clock.mode === 'since').sort((a, z) => Date.parse(z.clock.at) - Date.parse(a.clock.at));
  const rates = cities.filter((c) => c.clock.mode === 'rate');
  const row = (c, i) => `<tr${i === 0 ? ' class="is-lead"' : ''}><th scope="row"><a href="/city/${c.slug}">${esc(c.short)}</a></th><td class="num"><span ${clockAttrs(c, ' data-compact')}>${clockFallback(c)}</span></td></tr>`;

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
<p class="lead">Live, sourced clocks for the carbon budget and 21 American cities.</p>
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
<div class="headsplit"><h2 id="map-h">Pick a city on the map.</h2><p class="lead">Every pin opens that city’s own clock: rising seas, heat, fire, water.</p></div>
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
<p class="readout readout--l panel__clock" role="timer" ${clockAttrs(ny, ' data-label-for="panel-label" data-next="panel-next"')}>${clockFallback(ny)}</p>
<p class="panel__label" id="panel-label" data-p="label">${esc(ny.clock.label)}</p>
<p class="panel__next" data-p="nextline" hidden>Next one in <span class="num" id="panel-next">00:00</span></p>
<p class="panel__means" data-p="means">${esc(ny.clock.means)}</p>
<p class="panel__go"><a data-p="go" href="/city/${ny.slug}">Open the ${esc(ny.short)} clock</a></p>
</aside>
</div>
<p class="caption map__hint" data-map-hint hidden>Drag the map to tilt and turn it.</p>
</div>
</section>

<section class="section--s" aria-labelledby="pair-h">
<div class="container">
<div class="headsplit"><h2 id="pair-h">New York and New Orleans.</h2><p class="lead">The two cities this project started with: one rising, one sinking.</p></div>
<div class="pair">
<article class="sheet">
<div class="sheet__head"><h3 class="sheet__title">${esc(ny.name)}</h3><span class="sheet__date">${esc(ny.riskLabel)}</span></div>
<p class="readout readout--xl panel__clock" role="timer" ${clockAttrs(ny)}>${clockFallback(ny)}</p>
<p class="panel__label">${esc(ny.clock.label)}</p>
<p class="pair__fact">14 to 19 inches above the 1995 to 2014 average: the middle of the city panel’s range.</p>
<p class="pair__go"><a href="/city/${ny.slug}">Open the New York clock</a></p>
</article>
<article class="sheet">
<div class="sheet__head"><h3 class="sheet__title">${esc(no.name)}</h3><span class="sheet__date">${esc(no.riskLabel)}</span></div>
<p class="readout readout--xl readout--accent panel__clock" role="timer" ${clockAttrs(no, ' data-next="pair-next"')}>${clockFallback(no)}</p>
<p class="panel__label">${esc(no.clock.label)}; the next one goes in <span class="num" id="pair-next">100:00</span></p>
<p class="pair__fact">The coast lost about 2,006 square miles from 1932 to 2016, a quarter of its land.</p>
<p class="pair__go"><a href="/city/${no.slug}">Open the New Orleans clock</a></p>
</article>
</div>
</div>
</section>

<section class="section" id="cities" aria-labelledby="ix-h">
<div class="container">
<div class="headsplit"><h2 id="ix-h">All 21 clocks.</h2><p class="lead">The soonest deadline is in Las Vegas. Each clock runs live on its page.</p></div>
<div class="ixgrid sheet">
<table class="clocks"><caption>Counting down</caption><thead><tr><th scope="col">City</th><th scope="col" class="num">Time left</th></tr></thead><tbody>
${downs.map(row).join('\n')}
</tbody></table>
<table class="clocks"><caption>Counting up</caption><thead><tr><th scope="col">City</th><th scope="col" class="num">So far</th></tr></thead><tbody>
${[...rates, ...ups].map((c) => row(c, 1)).join('\n')}
</tbody></table>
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
<div class="headsplit"><h2 id="news-h">This week’s climate news.</h2><p class="lead">Short summaries, each linked to its reporting. <a href="/news">Read all of them</a></p></div>
<ol class="rows" data-news data-limit="3" data-latest="${news[0].date}">
${latest}
</ol>
</div>
</section>

<section class="section--s" aria-labelledby="learn-h">
<div class="container">
<div class="headsplit"><h2 id="learn-h">Test what you know.</h2><p class="lead">Fifty flashcards, every answer sourced. <a href="/learn">Open all five decks</a></p></div>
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
    route: '/', title: 'Global Warming Clock: live climate clocks for 21 US cities',
    desc: 'Live, cited countdowns for the 1.5°C carbon budget and 21 American cities, from New York’s rising harbor to Phoenix’s heat.',
    body, current: '', og: 'home',
    scripts: [
      '<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js" integrity="__SRI_THREE__" crossorigin="anonymous" defer></script>',
      '<script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js" integrity="__SRI_ORBIT__" crossorigin="anonymous" defer></script>',
      `<script src="${asset('js/map.js')}" defer></script>`,
      `<script src="${asset('js/reveal.js')}" defer></script>`,
      `<script src="${asset('js/news.js')}" defer></script>`,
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
  const top = max <= 1 ? 1 : max <= 5 ? Math.ceil(max) : max <= 20 ? Math.ceil(max / 5) * 5 : max <= 150 ? Math.ceil(max / 10) * 10 : Math.ceil(max / 1000) * 1000;
  const pct = (v) => ((v - base) / (top - base) * 100).toFixed(2) + '%';
  const unit = ch.unit === '°F' ? '°F' : ch.unit ? ' ' + ch.unit : '';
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
<div class="headsplit"><h2 id="chart-h">${esc(CHART_HEADS[c.slug] || 'The numbers, drawn.')}</h2><p class="lead">${esc(ch.title)}${base ? `, scale from ${base}${unit}` : ''}.</p></div>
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
  return pick.map((x, i) => `<tr><th scope="row"><a href="/city/${x.slug}">${esc(x.name)}</a></th><td>${esc(x.riskLabel)}</td><td class="num"><span ${clockAttrs(x, ' data-compact')}>${clockFallback(x)}</span></td></tr>`).join('\n');
}
function cityPage(c) {
  const k = c.clock;
  const share = `https://www.linkedin.com/sharing/share-offsite/?url=__ORIGIN_ENC__%2Fcity%2F${c.slug}`;
  const facts = c.facts.map((f) => `<div><p class="rows__key">${esc(f.k)}</p><div class="rows__body"><p>${esc(f.t)}${sup(f.src)}</p></div></div>`).join('\n');
  const srcs = c.sources.map((s, i) => `<li id="src-${i + 1}"><a href="${esc(s.u)}" rel="noopener">${esc(s.t)}</a></li>`).join('\n');
  const body = `<section class="hero" aria-labelledby="h1">
<div class="container hero__grid">
<div class="hero__text">
<h1 id="h1">${esc(c.h1)}</h1>
<p class="lead">${esc(c.lede)}</p>
<div class="actions"><a class="btn btn--primary" href="${share}" rel="noopener">Share on LinkedIn</a><a class="btn" href="#sources">Sources</a></div>
</div>
<figure class="sheet" aria-labelledby="city-clock">
<div class="sheet__head"><h2 class="sheet__title" id="city-clock">${esc(c.name)}, ${c.state}</h2><span class="sheet__date">${esc(c.riskLabel)}</span></div>
<p class="readout readout--xl readout--accent panel__clock" role="timer" ${clockAttrs(c, ` data-label-for="clock-label"${k.mode === 'rate' ? ' data-next="clock-next"' : ''}`)}>${clockFallback(c)}</p>
<p class="panel__label" id="clock-label">${esc(k.label)}</p>
${k.mode === 'rate' ? '<p class="panel__next">Next one in <span class="num" id="clock-next">100:00</span></p>' : ''}
<p class="panel__means">${esc(k.means)}${sup(k.src)}</p>
<figcaption class="sheet__foot"><span>Live, from <a href="#src-${srcList(k.src)[0] + 1}">source ${srcList(k.src)[0] + 1}</a></span>${pauseBtn}</figcaption>
</figure>
</div>
</section>

<section class="section" aria-labelledby="facts-h">
<div class="container">
<div class="headsplit"><h2 id="facts-h">What the record shows.</h2></div>
<div class="rows facts">
${facts}
</div>
</div>
</section>
${bars(c)}
<section class="section" aria-labelledby="more-h">
<div class="container">
<div class="headsplit"><h2 id="more-h">Clocks like this one.</h2><p class="lead"><a href="/#cities">See all 21 clocks</a></p></div>
<table class="clocks clocks--wide"><thead><tr><th scope="col">City</th><th scope="col">What it counts</th><th scope="col" class="num">Clock</th></tr></thead><tbody>
${related(c)}
</tbody></table>
</div>
</section>

<section class="section" id="sources" aria-labelledby="src-h">
<div class="container">
<div class="headsplit"><h2 id="src-h">Sources.</h2><p class="lead">Every figure on this page, numbered as above.</p></div>
<ol class="sources">
${srcs}
</ol>
</div>
</section>`;
  return page({ route: '/city/' + c.slug, title: `${c.name}: ${c.h1.replace(/\.$/, '')} | Global Warming Clock`, desc: `${c.lede} A live, cited climate clock for ${c.name}.`, body, current: 'cities', og: c.slug });
}

// ---------- learn ----------
function learn() {
  const deckData = JSON.stringify(decks.map((d) => ({ ...d, quizlet: config.quizlet[d.id] || '' }))).replace(/</g, '\\u003c');
  const tabs = decks.map((d, i) => `<button class="deck__tab" type="button" role="tab" id="tab-${d.id}" aria-selected="${i === 0}" aria-controls="deck-card"${i ? ' tabindex="-1"' : ''}>${esc(d.title)}<span class="num">${d.cards.length}</span></button>`).join('\n');
  const lists = decks.map((d) => `<h2 class="qlist__h">${esc(d.title)}</h2><ul class="qlist">${d.cards.map((c) => `<li><details><summary>${esc(c.q)}</summary><p>${esc(c.a)}</p><p class="card__src">Source: <a href="${esc(c.src.u)}" rel="noopener">${esc(c.src.t)}</a></p></details></li>`).join('')}</ul>`).join('\n');
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">Fifty cards, each with its source.</h1>
<p class="lead">Pick a deck, answer in your head, then check.</p>
</div>
</section>
<section aria-label="Flashcards">
<div class="container">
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
<p class="caption quizlet" data-c="quizlet" hidden><a href="https://quizlet.com/" rel="noopener">Study this deck on Quizlet</a></p>
</div>
</div>
<noscript><div class="qlists">${lists}</div></noscript>
</div>
</section>`;
  return page({
    route: '/learn', title: 'Learn: climate flashcards with sources | Global Warming Clock',
    desc: 'Fifty flashcards on the carbon budget, sea-level rise, heat, floods and fire in US cities, each answer linked to its source.',
    body, current: 'learn', og: 'learn',
    scripts: [`<script type="application/json" id="decks-data">${deckData}</script>`, `<script src="${asset('js/learn.js')}" defer></script>`],
  });
}

// ---------- news ----------
function newsPage() {
  const items = news.map((n) => `<li id="${newsId(n)}"><div class="rows__key"><time datetime="${n.date}">${fmtDate(n.date)}</time></div><div class="rows__body" data-reveal data-open="Read the summary" data-close="Hide the summary"><h2 class="rows__title">${esc(n.title)}</h2><div data-reveal-body><p class="rows__text">${esc(n.summary)}</p></div><p class="rows__src">Source: ${n.sources.map((s) => `<a href="${esc(s.url)}" rel="noopener">${esc(s.name)}</a>`).join(', ')}</p><p class="rows__more" data-reveal-button></p></div></li>`).join('\n');
  const body = `<section class="hero hero--short" aria-labelledby="h1">
<div class="container headsplit headsplit--hero">
<h1 id="h1">Climate news, summed up weekly.</h1>
<p class="lead">Open a headline for a short summary and its sources.</p>
</div>
</section>
<section aria-label="Stories">
<div class="container">
<ol class="rows news" data-news data-latest="${news[0].date}">
${items}
</ol>
<p class="caption news__note">Summaries are drafted every Monday by Claude, an AI model, from the reporting they link to. Read the originals for the full story.</p>
</div>
</section>`;
  return page({ route: '/news', title: 'Climate news, summed up weekly | Global Warming Clock', desc: 'Short, sourced summaries of the week’s climate news, from COP31 to US heat records.', body, current: 'news', og: 'news', scripts: [`<script src="${asset('js/reveal.js')}" defer></script>`, `<script src="${asset('js/news.js')}" defer></script>`] });
}

// ---------- give ----------
function give() {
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
<tr><th scope="row">GoFundMe fee on each gift</th><td><span class="readout readout--l"><span class="n">2.2% + $0.30</span></span></td></tr>
<tr><th scope="row">Money that passes through this site</th><td><span class="readout readout--l"><span class="n">$0</span></span></td></tr>
</table>
<figcaption class="sheet__foot"><span>Sources: <a href="#src-1">Giving Green</a>, <a href="#src-3">GoFundMe</a></span></figcaption>
</figure>
</div>
</section>

<section class="section" id="why" aria-labelledby="why-h">
<div class="container">
<div class="headsplit"><h2 id="why-h">Why Clean Air Task Force.</h2></div>
<div class="rows facts">
<div><p class="rows__key">Rated</p><div class="rows__body"><p>Giving Green, which researches climate charities in public, has listed it as a top climate nonprofit seven years running.${sup(1)}</p></div></div>
<div><p class="rows__key">What it does</p><div class="rows__body"><p>It finds what blocks low-carbon technology and pushes for the policy that clears it, in the US first and now worldwide.${sup(0)}</p></div></div>
<div><p class="rows__key">Why it fits</p><div class="rows__body"><p>The clocks on this site run on emissions. Cutting them is what slows every one.</p></div></div>
</div>
</div>
</section>

<section class="section--s" aria-labelledby="how-h">
<div class="container">
<div class="headsplit"><h2 id="how-h">How the money moves.</h2><p class="lead">A GoFundMe nonprofit fundraiser never pays the organizer.${sup([2, 3])}</p></div>
<table class="table">
<thead><tr><th scope="col">Step</th><th scope="col">What happens</th></tr></thead>
<tbody>
<tr><th scope="row">You give</th><td data-label="What happens">On GoFundMe, which takes 2.2% + $0.30 to process each gift. Tips to GoFundMe are optional.</td></tr>
<tr><th scope="row">PayPal Giving Fund</th><td data-label="What happens">A registered US charity that receives the gift and grants it on.</td></tr>
<tr><th scope="row">The charity</th><td data-label="What happens">Clean Air Task Force gets the money each month. Your gift is tax-deductible.</td></tr>
</tbody>
</table>
</div>
</section>

<section class="section" aria-labelledby="weigh-h">
<div class="container">
<div class="headsplit"><h2 id="weigh-h">What else we weighed.</h2></div>
<table class="table">
<thead><tr><th scope="col">Option</th><th scope="col">Independent rating</th><th scope="col">Works with GoFundMe</th></tr></thead>
<tbody>
<tr class="is-lead"><th scope="row">Clean Air Task Force</th><td data-label="Independent rating">Giving Green top pick, 2020 to 2026</td><td data-label="Works with GoFundMe">Yes</td></tr>
<tr><th scope="row">Giving Green Fund</th><td data-label="Independent rating">Spreads gifts across all five top picks</td><td data-label="Works with GoFundMe">Give on its own site</td></tr>
<tr><th scope="row">A city’s own projects</th><td data-label="Independent rating">None we could find</td><td data-label="Works with GoFundMe">Varies</td></tr>
</tbody>
</table>
</div>
</section>

<section class="section" id="sources" aria-labelledby="src-h">
<div class="container">
<div class="headsplit"><h2 id="src-h">Sources.</h2></div>
<ol class="sources">
<li id="src-1"><a href="https://www.catf.us/2026/10/clean-air-task-force-recognized-among-worlds-most-effective-climate-organizations-seventh-consecutive-year/" rel="noopener">Clean Air Task Force: seventh year on Giving Green’s list (October 2026)</a></li>
<li id="src-2"><a href="https://www.givinggreen.earth/recommendations" rel="noopener">Giving Green: top climate nonprofits</a></li>
<li id="src-3"><a href="https://support.gofundme.com/hc/en-us/articles/203603984" rel="noopener">GoFundMe: choosing a fundraiser type</a></li>
<li id="src-4"><a href="https://intercom.help/charity-navigator/en/articles/12063223-gofundme-public-fundraisers-via-charity-navigator" rel="noopener">Charity Navigator: GoFundMe fees and tax deductions</a></li>
</ol>
</div>
</section>`;
  return page({ route: '/give', title: 'Where donations go | Global Warming Clock', desc: 'Donations go through GoFundMe straight to Clean Air Task Force, a top climate nonprofit by Giving Green’s ratings seven years running.', body, current: 'give', og: 'give' });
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

<section aria-labelledby="how-h" id="how">
<div class="container">
<div class="headsplit"><h2 id="how-h">The America clock.</h2></div>
<table class="table">
<thead><tr><th scope="col">Figure</th><th scope="col">How it is counted</th><th scope="col">Source</th></tr></thead>
<tbody>
<tr><th scope="row">Budget left for 1.5°C</th><td data-label="How it is counted">${b.gt} billion tonnes on 1 January 2027, minus ${b.rateGt} billion a year, about 1,372 tonnes a second</td><td data-label="Source"><a href="${ns[0].u}" rel="noopener">Global Carbon Budget 2026</a></td></tr>
<tr><th scope="row">Time left</th><td data-label="How it is counted">What is left, divided by the same rate</td><td data-label="Source"><a href="${ns[1].u}" rel="noopener">University of Exeter</a></td></tr>
<tr><th scope="row">US emissions this year</th><td data-label="How it is counted">${NF.format(national.us.mt)} million tonnes in 2025, spread evenly over this year</td><td data-label="Source"><a href="${ns[3].u}" rel="noopener">EIA</a></td></tr>
</tbody>
</table>
<p class="caption about__note">A second estimate (<a href="${ns[2].u}" rel="noopener">Forster et al. 2026</a>) leaves less: 130 billion tonnes from January 2026, gone early in 2029. The clock uses the newer figure.</p>
</div>
</section>

<section class="section" aria-labelledby="kinds-h">
<div class="container">
<div class="headsplit"><h2 id="kinds-h">Three kinds of city clock.</h2></div>
<div class="rows facts">
<div><p class="rows__key">Countdown</p><div class="rows__body"><p>Time until a date a city or its scientists have put a number on, like Boston’s 21 inches in the 2050s.</p></div></div>
<div><p class="rows__key">Counter</p><div class="rows__body"><p>A measured rate run forward from 1 January, like Louisiana’s football field of coast every 100 minutes.</p></div></div>
<div><p class="rows__key">Since</p><div class="rows__body"><p>Time since a record the city lived through, like Seattle’s 108°F.</p></div></div>
</div>
</div>
</section>

<section class="section--s" aria-labelledby="ai-h">
<div class="container">
<div class="headsplit"><h2 id="ai-h">Where AI is used.</h2></div>
<div class="rows facts">
<div><p class="rows__key">News</p><div class="rows__body"><p>Claude, an AI model, drafts the weekly summaries from the reporting each one links to.</p></div></div>
<div><p class="rows__key">Research</p><div class="rows__body"><p>Claude helped find and check the sources. Every figure links to one, so you can check it too.</p></div></div>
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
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
