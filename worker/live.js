// Live readings for the city clocks: /api/live/<slug>.
// Each city's instrument (site/data/instruments.json, shipped in the site bundle) names a public
// feed: NOAA tide gauges (CO-OPS), NWS weather stations, alerts and river gauges (NWPS),
// RCC-ACIS climate records and the U.S. Drought Monitor. Answers are cached in the isolate and
// at the edge, so each agency sees about one request per city every few minutes, not one per reader.

const UA = { 'user-agent': 'GlobalWarmingClock/1.0 (city climate clocks; https://globalclock.ctdudley2008.workers.dev)', accept: 'application/json' };
const TTL = { tide: 360, heat: 600, fire: 600, river: 900, land: 600, drought: 21600 };
const memo = new Map(); // slug -> { at, ttl, body, status }

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const sec = (ms) => Math.floor(ms / 1000);
const num = (s) => { const v = typeof s === 'number' ? s : parseFloat(s); return Number.isFinite(v) ? v : null; };
const pad = (n) => String(n).padStart(2, '0');
const coops = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
const coopsT = (t) => Date.parse(t.replace(' ', 'T') + 'Z');
const localDate = (ms, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
const cToF = (c) => (c == null ? null : c * 9 / 5 + 32);
const kmhToMph = (k) => (k == null ? null : k / 1.609344);

async function getJSON(url, ttl, headers) {
  const r = await fetch(url, { headers: { ...UA, ...(headers || {}) }, cf: { cacheTtl: ttl, cacheEverything: true } });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
}
const acis = (params, ttl) => getJSON('https://data.rcc-acis.org/StnData?params=' + encodeURIComponent(JSON.stringify(params)), ttl);

// Average (or take the highest of) the readings in each fixed-width bin, from t0 for n bins.
function bin(points, t0, dt, n, round, mode) {
  const sum = new Array(n).fill(0), cnt = new Array(n).fill(0), hi = new Array(n).fill(-Infinity);
  for (const [t, v] of points) {
    if (v == null || !Number.isFinite(v)) continue;
    const i = Math.floor((t - t0) / dt);
    if (i < 0 || i >= n) continue;
    sum[i] += v; cnt[i]++; if (v > hi[i]) hi[i] = v;
  }
  return sum.map((s, i) => (cnt[i] ? round(mode === 'max' ? hi[i] : s / cnt[i]) : null));
}
const lastOf = (points) => { for (let i = points.length - 1; i >= 0; i--) if (points[i][1] != null && Number.isFinite(points[i][1])) return points[i]; return null; };

// ---------- tide gauges (NOAA CO-OPS) ----------
async function tide(c, now) {
  const dt = 900e3, t0 = Math.floor((now - 864e5) / dt) * dt, end = now + 12 * 36e5;
  const base = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?application=globalwarmingclock&datum=MLLW&time_zone=gmt&units=english&format=json&station=${c.station}`;
  const [obs, pred, hilo, htf] = await Promise.all([
    getJSON(`${base}&product=water_level&begin_date=${encodeURIComponent(coops(t0))}&end_date=${encodeURIComponent(coops(now))}`, 300),
    getJSON(`${base}&product=predictions&interval=15&begin_date=${encodeURIComponent(coops(t0))}&end_date=${encodeURIComponent(coops(end))}`, 3600),
    getJSON(`${base}&product=predictions&interval=hilo&begin_date=${encodeURIComponent(coops(now - 36e5))}&end_date=${encodeURIComponent(coops(now + 30 * 36e5))}`, 3600),
    c.days === false ? null : getJSON(`https://api.tidesandcurrents.noaa.gov/dpapi/prod/webapi/htf/htf_met_year_annual.json?station=${c.daysStation || c.station}`, 7 * 86400).catch(() => null),
  ]);
  const pts = (obs.data || []).map((d) => [coopsT(d.t), num(d.v)]);
  const n = Math.round((now - t0) / dt) + 1;
  const pp = (pred.predictions || []).map((d) => [coopsT(d.t), num(d.v)]);
  const out = {
    type: 'tide', unit: 'ft', t0: sec(t0), dt: 900,
    obs: bin(pts, t0 - dt / 2, dt, n, r2),
    pred: pp.map((p) => r2(p[1])),
    predT0: pp.length ? sec(pp[0][0]) : sec(t0),
    next: (hilo.predictions || []).map((d) => [sec(coopsT(d.t)), r2(num(d.v)), d.type]).filter((d) => d[0] * 1000 > now).slice(0, 4),
  };
  const last = lastOf(pts);
  if (last) out.now = [sec(last[0]), r2(last[1])];
  if (htf && htf.MetYearAnnualFloodCount) {
    const by = {}; for (const x of htf.MetYearAnnualFloodCount) by[x.metYear] = x;
    // a met year runs May to April; leave out the one still under way
    const d = new Date(now), done = d.getUTCMonth() >= 4 ? d.getUTCFullYear() - 1 : d.getUTCFullYear() - 2;
    const years = Object.keys(by).map(Number), y1 = Math.min(Math.max(...years), done);
    const v = []; for (let y = 1950; y <= y1; y++) { const x = by[y]; v.push(!x || x.percent_completeness < 70 ? null : x.minCount + x.modCount + x.majCount); }
    out.days = { y0: 1950, v };
  }
  return out;
}

// ---------- weather stations (NWS) ----------
async function stationDay(id, now) {
  const start = new Date(now - 864e5 - 9e5).toISOString().slice(0, 19) + 'Z';
  const r = await getJSON(`https://api.weather.gov/stations/${id}/observations?start=${start}`, 300, { accept: 'application/geo+json' });
  return (r.features || []).map((f) => f.properties).map((p) => ({
    t: Date.parse(p.timestamp),
    temp: cToF(p.temperature && p.temperature.value),
    rh: p.relativeHumidity ? p.relativeHumidity.value : null,
    wind: kmhToMph(p.windSpeed && p.windSpeed.value),
    gust: kmhToMph(p.windGust && p.windGust.value),
    pcp: p.precipitationLastHour && p.precipitationLastHour.value != null ? p.precipitationLastHour.value / 25.4 : null,
  })).filter((o) => Number.isFinite(o.t)).sort((a, b) => a.t - b.t);
}

async function heat(c, now) {
  const dt = 900e3, t0 = Math.floor((now - 864e5) / dt) * dt, n = Math.round((now - t0) / dt) + 1;
  const today = localDate(now, c.tz), md = today.slice(5) === '02-29' ? '02-28' : today.slice(5);
  const [obs, norm, yrs] = await Promise.all([
    stationDay(c.nws, now),
    acis({ sid: c.acis, sdate: today, edate: today, elems: [{ name: 'maxt', normal: '1' }, { name: 'mint', normal: '1' }] }, 21600).catch(() => null),
    acis({ sid: c.acis, sdate: `1850-${md}`, edate: today, elems: [
      { name: 'maxt', interval: [1, 0, 0], duration: 'ytd', reduce: { reduce: `cnt_ge_${c.hot}` }, maxmissing: 15 },
      { name: 'avgt', interval: [1, 0, 0], duration: 'ytd', reduce: 'mean', maxmissing: 15 },
      { name: 'maxt', interval: [1, 0, 0], duration: 1, smry: { reduce: 'max', add: 'date' } },
      { name: 'mint', interval: [1, 0, 0], duration: 1, smry: { reduce: 'min', add: 'date' } },
    ] }, 21600).catch(() => null),
  ]);
  const pts = obs.map((o) => [o.t, o.temp]);
  const out = { type: 'heat', unit: '°F', t0: sec(t0), dt: 900, obs: bin(pts, t0 - dt / 2, dt, n, r1) };
  const last = lastOf(pts); if (last) out.now = [sec(last[0]), Math.round(last[1])];
  const day = pts.filter((p) => p[1] != null);
  if (day.length) {
    const hi = day.reduce((a, b) => (b[1] > a[1] ? b : a)), lo = day.reduce((a, b) => (b[1] < a[1] ? b : a));
    out.hi24 = [sec(hi[0]), Math.round(hi[1])]; out.lo24 = [sec(lo[0]), Math.round(lo[1])];
  }
  if (norm && norm.data && norm.data[0]) out.normal = [num(norm.data[0][1]), num(norm.data[0][2])];
  if (yrs && yrs.data) {
    const rows = yrs.data.map((d) => ({ y: +d[0].slice(0, 4), hot: num(d[1]), mean: num(d[2]) }));
    const cur = rows.find((r) => r.y === +today.slice(0, 4));
    const base = rows.filter((r) => r.y >= 1991 && r.y <= 2020 && r.hot != null);
    out.hot = { thr: c.hot, ytd: cur ? cur.hot : null, normal: base.length >= 20 ? r1(base.reduce((s, r) => s + r.hot, 0) / base.length) : null };
    const means = rows.filter((r) => r.mean != null);
    if (cur && cur.mean != null && means.length > 30) out.rank = { r: means.filter((r) => r.mean > cur.mean).length + 1, n: means.length, since: means[0].y };
    const s = yrs.smry || [];
    const rec = (e) => (e && e[0] && e[0] !== 'M' ? [num(e[0]), String(e[1]).slice(0, 4)] : null);
    out.record = { hi: rec(s[2]), lo: rec(s[3]) };
  }
  return out;
}

async function fire(c, now) {
  const dt = 900e3, t0 = Math.floor((now - 864e5) / dt) * dt, n = Math.round((now - t0) / dt) + 1;
  const today = localDate(now, c.tz), y = +today.slice(0, 4);
  const wy = today.slice(5) >= '10-01' ? `${y}-10-01` : `${y - 1}-10-01`;
  const from = localDate(now - 400 * 864e5, c.tz);
  let obs = await stationDay(c.nws, now).catch(() => []);
  if (obs.filter((o) => o.rh != null).length < 12 && c.nwsAlt) obs = await stationDay(c.nwsAlt, now).catch(() => obs);
  const [alerts, rain] = await Promise.all([
    getJSON(`https://api.weather.gov/alerts/active?point=${c.point[0]},${c.point[1]}`, 300, { accept: 'application/geo+json' }).catch(() => null),
    acis({ sid: c.acis, sdate: from, edate: today, elems: [{ name: 'pcpn' }, { name: 'pcpn', normal: '1' }] }, 10800).catch(() => null),
  ]);
  const out = { type: 'fire', unit: '%', t0: sec(t0), dt: 900,
    obs: bin(obs.map((o) => [o.t, o.rh]), t0 - dt / 2, dt, n, Math.round),
    gust: bin(obs.map((o) => [o.t, o.gust != null ? o.gust : o.wind]), t0 - dt / 2, dt, n, Math.round, 'max') };
  const lr = lastOf(obs.map((o) => [o.t, o.rh]));
  const lw = [...obs].reverse().find((o) => o.wind != null);
  if (lr) out.now = [sec(lr[0]), Math.round(lr[1])];
  if (lw) out.wind = [Math.round(lw.wind), lw.gust != null ? Math.round(lw.gust) : null];
  if (alerts && alerts.features) {
    const keep = /red flag|fire|wind|heat|flood|freeze|frost|winter|smoke|air quality|dust/i;
    const seen = new Set();
    out.alerts = alerts.features.map((f) => f.properties).filter((p) => keep.test(p.event) && !seen.has(p.event) && seen.add(p.event))
      .slice(0, 3).map((p) => [p.event, p.ends || p.expires || null]);
  }
  // rain the station has measured in the last 24 hours (the largest last-hour report in each clock hour)
  const hourly = {};
  for (const o of obs) if (o.pcp != null && o.t > now - 864e5) { const h = Math.floor(o.t / 36e5); hourly[h] = Math.max(hourly[h] || 0, o.pcp); }
  const wet = Object.entries(hourly).filter(([, v]) => v > 0);
  if (wet.length) { out.rain24 = r2(wet.reduce((a, [, v]) => a + v, 0)); out.rainAt = Math.max(...wet.map(([h]) => +h)) * 3600 + 3600; }
  if (rain && rain.data) {
    const rows = rain.data.map((d) => [d[0], d[1] === 'T' ? 0 : num(d[1]), num(d[2])]);
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i][1] != null && rows[i][1] >= 0.1) { out.soak = { date: rows[i][0], amt: rows[i][1] }; break; }
    const inWy = rows.filter((r) => r[0] >= wy);
    out.wy = { since: wy, total: r2(inWy.reduce((s, r) => s + (r[1] || 0), 0)), normal: r2(inWy.reduce((s, r) => s + (r[2] || 0), 0)) };
  }
  return out;
}

// ---------- river gauges (NWS National Water Prediction Service) ----------
async function river(c, now) {
  const dt = 6 * 36e5, t0 = Math.floor((now - 30 * 864e5) / dt) * dt, n = Math.round((now - t0) / dt) + 1;
  const [obs, fc] = await Promise.all([
    getJSON(`https://api.water.noaa.gov/nwps/v1/gauges/${c.lid}/stageflow/observed`, 900),
    c.fc ? getJSON(`https://api.water.noaa.gov/nwps/v1/gauges/${c.lid}/stageflow/forecast`, 1800).catch(() => null) : null,
  ]);
  const flow = c.use === 'flow';
  const val = (d) => { const v = flow ? d.secondary : d.primary; return v == null || v <= -999 ? null : flow ? v * 1000 : v; };
  const round = flow ? Math.round : r2;
  const pts = (obs.data || []).map((d) => [Date.parse(d.validTime), val(d)]);
  const out = { type: 'river', unit: flow ? 'cfs' : 'ft', t0: sec(t0), dt: 21600, obs: bin(pts, t0 - dt / 2, dt, n, round) };
  const last = lastOf(pts); if (last) out.now = [sec(last[0]), round(last[1])];
  if (fc && fc.data && fc.data.length) {
    const f = fc.data.map((d) => [Date.parse(d.validTime), val(d)]).filter((p) => p[0] > now && p[1] != null);
    if (f.length) out.fc = f.slice(0, 24).map((p) => [sec(p[0]), round(p[1])]);
  }
  return out;
}

// ---------- drought (U.S. Drought Monitor, weekly) ----------
async function drought(c, now) {
  const end = new Date(now), us = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
  const rows = await getJSON(`https://usdmdataservices.unl.edu/api/StateStatistics/GetDroughtSeverityStatisticsByAreaPercent?aoi=${c.fips}&startdate=1/1/2000&enddate=${us(end)}&statisticsType=1`, 21600);
  rows.sort((a, b) => a.mapDate.localeCompare(b.mapDate));
  const last = rows[rows.length - 1];
  return { type: 'drought', unit: '%', w0: rows[0].mapDate.slice(0, 10), d1: rows.map((x) => Math.round(num(x.d1))),
    now: { date: last.mapDate.slice(0, 10), d0: r1(num(last.d0)), d1: r1(num(last.d1)), d2: r1(num(last.d2)), d3: r1(num(last.d3)), d4: r1(num(last.d4)) } };
}

// ---------- coastal Louisiana: the Grand Isle gauge beside the land-loss clock ----------
async function land(c, now) {
  const base = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?application=globalwarmingclock&datum=MLLW&time_zone=gmt&units=english&format=json&station=${c.station}`;
  const [obs, hilo] = await Promise.all([
    getJSON(`${base}&product=water_level&date=latest`, 300),
    getJSON(`${base}&product=predictions&interval=hilo&begin_date=${encodeURIComponent(coops(now))}&end_date=${encodeURIComponent(coops(now + 30 * 36e5))}`, 3600).catch(() => null),
  ]);
  const d = obs.data && obs.data[0];
  const out = { type: 'land', unit: 'ft' };
  if (d) out.now = [sec(coopsT(d.t)), r2(num(d.v))];
  if (hilo && hilo.predictions) out.next = hilo.predictions.map((p) => [sec(coopsT(p.t)), r2(num(p.v)), p.type]).slice(0, 2);
  return out;
}

const FEEDS = { tide, heat, fire, river, drought, land };

function json(body, status, maxAge) {
  return new Response(body, { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${maxAge}`, 'x-content-type-options': 'nosniff' } });
}

export async function liveApi(slug, site, ctx) {
  let all;
  try { all = JSON.parse(site.files['/data/instruments.json'].body); } catch (e) { return json('{"error":"no instruments"}', 503, 60); }
  const c = all[slug];
  if (!c || !FEEDS[c.feed || c.type]) return json('{"error":"no live clock for this city"}', 404, 3600);
  const ttl = TTL[c.feed || c.type] || 600;
  const now = Date.now();
  const hit = memo.get(slug);
  if (hit && now - hit.at < hit.ttl * 1000) return json(hit.body, hit.status, Math.min(120, hit.ttl));
  const edge = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://live.globalwarmingclock.invalid/${slug}?v=3`);
  if (edge) {
    const r = await edge.match(key).catch(() => null);
    if (r) { const body = await r.text(); memo.set(slug, { at: now, ttl: 60, body, status: 200 }); return json(body, 200, 60); }
  }
  let body, status = 200, keep = ttl;
  try {
    const out = await FEEDS[c.feed || c.type](c, now);
    out.slug = slug; out.asof = sec(now);
    body = JSON.stringify(out);
  } catch (e) {
    body = JSON.stringify({ slug, type: c.type, error: 'The live feed did not answer. Try again in a few minutes.', why: String(e && e.message || e).slice(0, 120) });
    status = 503; keep = 60;
  }
  memo.set(slug, { at: now, ttl: keep, body, status });
  if (edge && status === 200) ctx.waitUntil(edge.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${keep}` } })).catch(() => {}));
  return json(body, status, Math.min(120, keep));
}
