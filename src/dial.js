/* Global Warming Clock: the live city dials.
   Each city page carries one instrument: a chart-recorder disc that turns under a fixed pen at
   twelve o'clock, so "now" is always at the top and the past runs back to the left. The disc is
   drawn from the city's own public feed (/api/live/<city>, worker/live.js):
     tide     24 hours of a NOAA tide gauge, the next 8 hours predicted, and the same tide on 1950's sea
     heat     the last day at the city's NWS station against today's normal range
     fire     the last day of humidity, with wind gusts as ticks and the red-flag zone shaded
     river    36 days of a river gauge: 30 measured, up to 5 forecast, against flood stage
     drought  one ring per year of the U.S. Drought Monitor since 2000
     land     a 100-minute dial: coastal Louisiana loses about one football field per turn
   Motion: GSAP timelines (the disc settles, the pen writes the trace, the numbers count up).
   Under prefers-reduced-motion the dial is drawn in its final state and updates once a minute. */
import { gsap } from 'gsap';
import { DrawSVGPlugin } from 'gsap/DrawSVGPlugin';
import { lineRadial, areaRadial, arc, curveCatmullRom, curveLinear } from 'd3-shape';

gsap.registerPlugin(DrawSVGPlugin);

const NS = 'http://www.w3.org/2000/svg';
const C = 200, R_RIM = 192, R_TICK = 184, R_TICK_MAJ = 177, R_BEZEL = 175, R_LABEL = 165, R_MAX = 150, R_MIN = 72, R_HUB = 60;
const TAU = Math.PI * 2, DAY = 864e5, YEAR = 365.2425 * DAY;
const NF = new Intl.NumberFormat('en-US');
const reduceMq = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- small helpers ----------
function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const polar = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [C + r * Math.cos(a), C + r * Math.sin(a)]; };
const fmtN = (v, d) => (v == null ? '…' : v.toFixed(d).replace('-', '−'));
const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function zoned(tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  const parts = (ms) => { const o = {}; for (const p of f.formatToParts(new Date(ms))) o[p.type] = +p.value || 0; return o; };
  const offset = (ms) => { const p = parts(ms); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
  const clock = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const hm = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const wd = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' });
  const md = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short' });
  const low = (s) => s.replace(/ |\s/g, ' ').replace('AM', 'am').replace('PM', 'pm');
  return {
    parts, offset,
    clock: (ms) => low(clock.format(new Date(ms))),
    hm: (ms) => low(hm.format(new Date(ms))),
    weekday: (ms) => wd.format(new Date(ms)),
    md: (ms) => md.format(new Date(ms)),
    // where t sits on a disc of the given span, in degrees clockwise from the top
    angle: (ms, span) => { const local = ms + offset(ms); return ((local % span) + span) % span / span * 360; },
  };
}

// ---------- the dial ----------
class Dial {
  constructor(fig) {
    this.fig = fig;
    this.slug = fig.dataset.dial;
    this.type = fig.dataset.type;
    this.cfg = JSON.parse(fig.querySelector('script[type="application/json"]').textContent);
    this.tz = zoned(this.cfg.tz);
    this.svg = fig.querySelector('svg.dial__svg');
    this.reads = {};
    fig.querySelectorAll('[data-read]').forEach((n) => { this.reads[n.dataset.read] = n; });
    this.status = fig.querySelector('[data-dial-status]');
    this.span = { tide: DAY, heat: DAY, fire: DAY, river: 36 * DAY, drought: YEAR, land: 100 * 6e4 }[this.type];
    this.data = null;
    this.played = false;
    this.paused = document.documentElement.hasAttribute('data-clocks-paused');
    this.build();
  }

  // the parts that do not depend on the feed: rim, ticks, labels, hub, pen
  build() {
    const s = this.svg;
    s.textContent = '';
    this.gFace = el('g', { class: 'dial__face' }, s);
    el('circle', { cx: C, cy: C, r: R_RIM, class: 'dial__rim' }, this.gFace);
    el('circle', { cx: C, cy: C, r: R_BEZEL, class: 'dial__bezel' }, this.gFace);
    this.gRings = el('g', { class: 'dial__rings' }, this.gFace);
    this.gDisc = el('g', { class: 'dial__disc' }, s);
    this.gSpin = el('g', {}, this.gDisc);
    this.gTicks = el('g', {}, this.gSpin);
    this.gTrace = el('g', {}, this.gSpin);
    this.gProgress = el('g', {}, this.gFace);
    this.drawTicks();
    this.gPen = el('g', { class: 'dial__pen' }, s);
    this.penLine = el('line', { x1: C, y1: C - R_RIM - 4, x2: C, y2: C - R_MIN, class: 'dial__penarm' }, this.gPen);
    this.penPulse = el('circle', { cx: C, cy: C - R_MIN, r: 5.5, class: 'dial__penpulse' }, this.gPen);
    this.penDot = el('circle', { cx: C, cy: C - R_MIN, r: 5.5, class: 'dial__pendot' }, this.gPen);
    el('circle', { cx: C, cy: C, r: R_HUB, class: 'dial__hub' }, s);
    el('circle', { cx: C, cy: C, r: R_HUB - 4, class: 'dial__hubring' }, s);
    this.tValue = el('text', { x: C, y: C + 8, class: 'dial__value', 'text-anchor': 'middle' }, s);
    this.tUnit = el('text', { x: C, y: C + 29, class: 'dial__unit', 'text-anchor': 'middle' }, s);
    this.tTime = el('text', { x: C, y: C - 27, class: 'dial__time', 'text-anchor': 'middle' }, s);
    this.tValue.textContent = '…';
    this.gCursor = el('g', { class: 'dial__cursor', visibility: 'hidden' }, s);
    this.curLine = el('line', { x1: C, y1: C, x2: C, y2: C - R_RIM, class: 'dial__curline' }, this.gCursor);
    this.curDot = el('circle', { cx: C, cy: C, r: 4.5, class: 'dial__curdot' }, this.gCursor);
    this.rotate(Date.now());
    if (!this.wired) this.wire();
  }

  // ---------- reading the past: point at the disc (or use the arrow keys) to read any moment ----------
  wire() {
    this.wired = true;
    const s = this.svg;
    s.setAttribute('tabindex', '0');
    const fromEvent = (e) => { const b = s.getBoundingClientRect(); const k = 400 / b.width; return [(e.clientX - b.left) * k - C, (e.clientY - b.top) * k - C]; };
    s.addEventListener('pointermove', (e) => { const [x, y] = fromEvent(e); const rho = Math.hypot(x, y); if (rho < R_HUB || rho > R_RIM) { this.unscrub(); return; } this.scrubAt((Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, rho); });
    s.addEventListener('pointerleave', () => this.unscrub());
    s.addEventListener('blur', () => this.unscrub());
    s.addEventListener('keydown', (e) => {
      if (!this.scrub || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'Escape') { this.unscrub(); return; }
      const list = this.scrub.spiral ? this.scrub.spiral : this.scrub.pts.filter((p) => p[1] != null);
      let i = this.cursorIndex != null ? this.cursorIndex : list.length - 1;
      i = clamp(i + (e.key === 'ArrowLeft' ? -1 : 1) * (this.scrub.spiral ? 1 : 4), 0, list.length - 1);
      this.showPoint(list, i);
    });
  }
  scrubAt(deg, rho) {
    if (!this.scrub || !this.data) return;
    const now = Date.now();
    if (this.scrub.spiral) {
      // the week nearest the pointer on the spiral
      const [px, py] = polar(deg + this.discAngle(now), rho);
      let best = 0, bd = Infinity;
      this.scrub.spiral.forEach((p, i) => { const dd = (p[2][0] - px) ** 2 + (p[2][1] - py) ** 2; if (dd < bd) { bd = dd; best = i; } });
      this.showPoint(this.scrub.spiral, best);
      return;
    }
    const list = this.scrub.pts.filter((p) => p[1] != null);
    if (!list.length) return;
    const t1 = now + deg / 360 * this.span, t0 = t1 - this.span;
    const lo = list[0][0], hi = list[list.length - 1][0];
    const t = t1 <= hi + this.span / 48 ? t1 : t0;
    if (t < lo - this.span / 48) return;
    let best = 0, bd = Infinity;
    list.forEach((p, i) => { const dd = Math.abs(p[0] - t); if (dd < bd) { bd = dd; best = i; } });
    this.showPoint(list, best);
  }
  showPoint(list, i) {
    const p = list[i], sc = this.scrub, z = this.tz;
    this.cursorIndex = i; this.scrubbing = true;
    const deg = this.at(p[0]) - this.discAngle(Date.now());
    const r = this.scrub.spiral ? Math.hypot(p[2][0] - C, p[2][1] - C) : this.r(p[1]);
    const [x, y] = polar(deg, r), [x2, y2] = polar(deg, R_RIM);
    this.curLine.setAttribute('x2', x2); this.curLine.setAttribute('y2', y2);
    this.curDot.setAttribute('cx', x); this.curDot.setAttribute('cy', y);
    this.gCursor.setAttribute('visibility', 'visible');
    this.tValue.textContent = sc.fmt(p[1]);
    this.tTime.textContent = sc.when === 'hm' ? `${z.weekday(p[0]).slice(0, 3)} ${z.hm(p[0])}` : sc.when === 'md' ? `${z.weekday(p[0]).slice(0, 3)} ${z.md(p[0])}` : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(p[0]));
    this.tUnit.textContent = p[2] && typeof p[2] === 'string' && p[2] !== 'measured' ? p[2] : sc.unit;
    this.fig.classList.add('is-scrubbing');
  }
  unscrub() {
    if (!this.scrubbing) return;
    this.scrubbing = false; this.cursorIndex = null;
    this.gCursor.setAttribute('visibility', 'hidden');
    this.fig.classList.remove('is-scrubbing');
    this.showValue(this.value);
    this.tUnit.textContent = this.unitText || '';
    this.tTime.textContent = this.tz.clock(Date.now());
  }

  drawTicks() {
    const g = this.gTicks, t = this.type;
    const add = (deg, major, label) => {
      const [x1, y1] = polar(deg, R_RIM), [x2, y2] = polar(deg, major ? R_TICK_MAJ : R_TICK);
      el('line', { x1, y1, x2, y2, class: major ? 'dial__tick dial__tick--maj' : 'dial__tick' }, g);
      if (label) {
        const [x, y] = polar(deg, R_LABEL);
        const tx = el('text', { x, y: y + 4.5, class: 'dial__tlabel', 'text-anchor': 'middle', 'data-deg': deg }, g);
        tx.textContent = label;
      }
    };
    if (t === 'tide' || t === 'heat' || t === 'fire') {
      const names = { 0: '12 am', 6: '6 am', 12: 'noon', 18: '6 pm' };
      for (let h = 0; h < 24; h++) add(h * 15, h % 6 === 0, names[h]);
    } else if (t === 'river') {
      // one tick a day; the dates are placed once the feed says what "now" is
      for (let d = 0; d < 36; d++) add(d * 10, false, null);
    } else if (t === 'drought') {
      const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const doy = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
      doy.forEach((d, i) => add(d / 365.2425 * 360, i % 3 === 0, i % 3 === 0 ? m[i] : null));
    } else if (t === 'land') {
      // a hundred yards, one a minute: goal line at the top, the yard numbers of a real field
      for (let m = 0; m < 100; m += 5) add(m * 3.6, m % 10 === 0, m % 10 === 0 ? (m === 0 ? 'goal' : String(m <= 50 ? m : 100 - m)) : null);
    }
  }

  // turn the disc so "now" sits under the pen; labels stay upright
  rotate(now) {
    if (this.type === 'river' && this.riverT0 == null) return;
    if (this.type === 'land') { gsap.set(this.gPen, { rotation: this.discAngle(now), svgOrigin: `${C} ${C}` }); return; }
    const deg = this.discAngle(now);
    gsap.set(this.gDisc, { rotation: -deg, svgOrigin: `${C} ${C}` });
    this.gSpin.querySelectorAll('text').forEach((tx) => tx.setAttribute('transform', `rotate(${deg} ${tx.getAttribute('x')} ${+tx.getAttribute('y') - (tx.dataset.up ? 3 : 4)})`));
  }
  discAngle(ms) {
    if (this.type === 'river') return ((ms - this.riverT0) / this.span) * 360;
    if (this.type === 'drought') { const p = this.tz.parts(ms); const start = Date.UTC(p.year, 0, 1); return ((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - start) / YEAR) * 360; }
    if (this.type === 'land') { const t = this.tz.parts(ms), jan1 = Date.UTC(t.year, 0, 1) - this.tz.offset(Date.UTC(t.year, 0, 1)); return ((ms - jan1) % this.span) / this.span * 360; }
    return this.tz.angle(ms, this.span);
  }
  // where a moment lands on the disc (before the disc turns)
  at(ms) { return this.discAngle(ms); }

  // value scale: v -> radius
  scale(vmin, vmax) { this.vmin = vmin; this.vmax = vmax; this.r = (v) => R_MIN + clamp((v - vmin) / (vmax - vmin), -0.04, 1.04) * (R_MAX - R_MIN); }

  ring(v, cls, label, labelDeg = 180) {
    const r = this.r(v);
    el('circle', { cx: C, cy: C, r, class: 'dial__ring ' + (cls || '') }, this.gRings);
    if (label) {
      const [x, y] = polar(labelDeg, r);
      const side = labelDeg === 180 ? 'middle' : labelDeg < 180 ? 'start' : 'end';
      const t = el('text', { x: x + (side === 'start' ? 4 : side === 'end' ? -4 : 0), y: y + 3.5, class: 'dial__rlabel ' + (cls ? cls + '-label' : ''), 'text-anchor': side }, this.gRings);
      t.textContent = label;
    }
  }
  band(v0, v1, cls) {
    const a = arc().innerRadius(this.r(Math.min(v0, v1))).outerRadius(this.r(Math.max(v0, v1))).startAngle(0).endAngle(TAU);
    el('path', { d: a(), transform: `translate(${C} ${C})`, class: 'dial__band ' + cls }, this.gRings);
  }
  // a series of [ms, value] as one radial path on the disc
  trace(points, cls, opts = {}) {
    const pts = points.filter((p) => p[1] != null);
    if (pts.length < 2) return null;
    // break the line where the feed has a gap
    const maxGap = opts.maxGap || Infinity;
    const runs = []; let run = [pts[0]];
    for (let i = 1; i < pts.length; i++) { if (pts[i][0] - pts[i - 1][0] > maxGap) { runs.push(run); run = []; } run.push(pts[i]); }
    runs.push(run);
    const g = el('g', { class: 'dial__trace ' + cls, transform: `translate(${C} ${C})` }, this.gTrace);
    // unwrap angles so a run that crosses the top of the disc stays one smooth line
    for (const r of runs) {
      if (r.length < 2) continue;
      let prev = null, turn = 0;
      const unwrapped = r.map((p) => { let a = this.at(p[0]) + turn; if (prev != null && a - prev < -180) { turn += 360; a += 360; } prev = a; return [p[0], p[1], a]; });
      const path = lineRadial().angle((p) => p[2] * Math.PI / 180).radius((p) => this.r(p[1])).curve(opts.linear ? curveLinear : curveCatmullRom.alpha(0.5));
      el('path', { d: path(unwrapped) }, g);
    }
    return g;
  }
  area(points, cls) {
    const pts = points.filter((p) => p[1] != null);
    if (pts.length < 2) return null;
    let prev = null, turn = 0;
    const u = pts.map((p) => { let a = this.at(p[0]) + turn; if (prev != null && a - prev < -180) { turn += 360; a += 360; } prev = a; return [a, p[1]]; });
    const ar = areaRadial().angle((p) => p[0] * Math.PI / 180).innerRadius(R_MIN).outerRadius((p) => this.r(p[1])).curve(curveCatmullRom.alpha(0.5));
    return el('path', { d: ar(u), class: 'dial__area ' + cls, transform: `translate(${C} ${C})` }, this.gTrace);
  }

  // a band between each reading and the same reading lowered by `by`: the water added since 1950
  ribbon(points, by, cls) {
    const pts = points.filter((p) => p[1] != null);
    if (pts.length < 2) return null;
    let prev = null, turn = 0;
    const u = pts.map((p) => { let a = this.at(p[0]) + turn; if (prev != null && a - prev < -180) { turn += 360; a += 360; } prev = a; return [a, p[1]]; });
    const ar = areaRadial().angle((p) => p[0] * Math.PI / 180).innerRadius((p) => this.r(p[1] - by)).outerRadius((p) => this.r(p[1])).curve(curveCatmullRom.alpha(0.5));
    return el('path', { d: ar(u), class: cls, transform: `translate(${C} ${C})` }, this.gTrace);
  }

  setPen(v) {
    const r = v == null ? R_MIN : this.r(v);
    this.penR = r;
    this.penDot.setAttribute('cy', C - r);
    this.penPulse.setAttribute('cy', C - r);
    this.penLine.setAttribute('y2', C - r);
  }
  read(key, text) { const n = this.reads[key]; if (n && text != null) n.textContent = text; }

  // ---------- one renderer per instrument ----------
  render(d, now) {
    this.gRings.textContent = ''; this.gTrace.textContent = '';
    const series = (t0, dt, v) => v.map((x, i) => [(t0 + i * dt) * 1000, x]);
    const z = this.tz, c = this.cfg;
    this.counter = null; this.scrub = null;
    if (d.type === 'tide') {
      const obs = series(d.t0, d.dt, d.obs).filter((p) => p[0] >= now - 16 * 36e5);
      const pred = series(d.predT0, 900, d.pred);
      const fut = pred.filter((p) => p[0] >= (d.now ? d.now[0] * 1000 : now) && p[0] <= now + 8 * 36e5);
      const rise = c.trend / 10 * ((now - Date.UTC(1950, 6, 1)) / YEAR) / 12; // feet of rise since mid-1950
      const vals = [...obs, ...fut].map((p) => p[1]).filter((v) => v != null);
      if (!vals.length) throw new Error('no readings');
      const lo = Math.min(...vals) - rise, hi = Math.max(...vals);
      const vmin = Math.floor(Math.min(lo, 0) - 0.5), vmax = Math.ceil(Math.max(hi + 0.5, c.flood + 0.8));
      this.scale(vmin, vmax);
      const step = vmax - vmin > 6 ? 2 : 1;
      for (let v = Math.ceil(vmin / step) * step; v <= vmax; v += step) if (Math.abs(v - c.flood) > 0.6) this.ring(v, '', v === 0 ? '0 ft' : String(v));
      this.ring(c.flood, 'dial__ring--alert', `floods at ${fmtN(c.flood, 1)} ft`, 140);
      this.area(obs, 'dial__area--water');
      this.ghost = this.ribbon([...obs, ...fut], rise, 'dial__ribbon');
      this.future = this.trace(fut, 'dial__trace--future', { maxGap: 36e5 });
      this.main = this.trace(obs, 'dial__trace--main', { maxGap: 36e5 });
      this.scrub = { pts: [...obs.map((p) => [p[0], p[1], 'measured']), ...fut.slice(1).map((p) => [p[0], p[1], 'predicted'])], fmt: (v) => fmtN(v, 1), unit: 'ft of tide', when: 'hm' };
      const v = d.now ? d.now[1] : null;
      this.value = v; this.valueDigits = 1; this.tUnit.textContent = 'feet of tide';
      this.setPen(v);
      const next = (d.next || []).find((x) => x[2] === 'H');
      if (next) this.read('next', `${fmtN(next[1], 1)} ft at ${z.hm(next[0] * 1000)}`);
      if (d.now) this.read('measured', `measured ${z.hm(d.now[0] * 1000)}`);
      this.read('rise', `${Math.round(rise * 12)} in higher`);
      if (d.days) this.strip(d.days);
    } else if (d.type === 'heat') {
      const obs = series(d.t0, d.dt, d.obs).filter((p) => p[0] >= now - 23.5 * 36e5);
      const vals = obs.map((p) => p[1]).filter((v) => v != null);
      if (!vals.length) throw new Error('no readings');
      const nm = d.normal || [];
      const lo = Math.min(...vals, nm[1] != null ? nm[1] : Infinity), hi = Math.max(...vals, nm[0] != null ? nm[0] : -Infinity);
      const vmin = Math.floor((lo - 6) / 10) * 10, vmax = Math.ceil((hi + 6) / 10) * 10;
      this.scale(vmin, vmax);
      if (nm[0] != null && nm[1] != null) this.band(nm[1], nm[0], 'dial__band--normal');
      for (let v = vmin; v <= vmax; v += 10) this.ring(v, '', (v - vmin) % 20 === 0 ? v + '°' : null);
      this.main = this.trace(obs, 'dial__trace--main', { maxGap: 3 * 36e5 });
      this.scrub = { pts: obs.map((p) => [p[0], p[1], 'measured']), fmt: (v) => Math.round(v) + '°', unit: 'degrees F', when: 'hm' };
      this.value = d.now ? d.now[1] : null; this.valueDigits = 0; this.unitSuffix = '°'; this.tUnit.textContent = 'degrees F';
      this.setPen(this.value);
      if (d.hi24) this.read('day', `${d.hi24[1]}° high, ${d.lo24[1]}° low`);
      if (nm[0] != null) this.read('normal', `${nm[0]}° high, ${nm[1]}° low`);
      if (d.record && d.record.hi) this.read('record', `${d.record.hi[0]}° in ${d.record.hi[1]}`);
      if (d.hot && d.hot.ytd != null) this.read('hot', `${d.hot.ytd}${d.hot.normal != null ? `, against ${Math.round(d.hot.normal)} in a normal year` : ''}`);
      if (d.rank) this.read('rank', d.rank.r === 1 ? `the warmest of ${d.rank.n} years` : `${ordinal(d.rank.r)} warmest of ${d.rank.n} years`);
    } else if (d.type === 'fire') {
      const obs = series(d.t0, d.dt, d.obs).filter((p) => p[0] >= now - 23.5 * 36e5);
      this.scale(0, 100);
      this.band(0, 15, 'dial__band--alert');
      for (let v = 25; v <= 100; v += 25) this.ring(v, '', v + '%');
      this.ring(15, 'dial__ring--alert', 'red-flag dry, 15%', 140);
      // gusts: a tick outside the trace for each quarter hour, longer for stronger wind
      const g = el('g', { class: 'dial__gusts' }, this.gTrace);
      series(d.t0, d.dt, d.gust || []).filter((p) => p[0] >= now - 23.5 * 36e5 && p[1]).forEach((p) => {
        const deg = this.at(p[0]); const len = 2 + clamp(p[1] / 50, 0, 1) * 9;
        const [x1, y1] = polar(deg, R_MAX + 2), [x2, y2] = polar(deg, R_MAX + 2 + len);
        el('line', { x1, y1, x2, y2, class: p[1] >= 25 ? 'dial__gust dial__gust--strong' : 'dial__gust' }, g);
      });
      this.area(obs, 'dial__area--air');
      this.main = this.trace(obs, 'dial__trace--main', { maxGap: 3 * 36e5 });
      this.scrub = { pts: obs.map((p) => [p[0], p[1], 'measured']), fmt: (v) => Math.round(v) + '%', unit: 'humidity', when: 'hm' };
      this.value = d.now ? d.now[1] : null; this.valueDigits = 0; this.unitSuffix = '%'; this.tUnit.textContent = 'humidity';
      this.setPen(this.value);
      if (d.wind) this.read('wind', d.wind[1] ? `${d.wind[0]} mph, gusts ${d.wind[1]}` : `${d.wind[0]} mph`);
      this.read('alerts', d.alerts && d.alerts.length ? d.alerts.map((a) => a[1] ? `${a[0]} until ${z.weekday(Date.parse(a[1])).slice(0, 3)} ${z.hm(Date.parse(a[1]))}` : a[0]).join('; ') : 'none in effect');
      if (d.wy) this.read('wy', `${fmtN(d.wy.total, 2)} in, against ${fmtN(d.wy.normal, 2)} in a normal year`);
      if (d.rain24 >= 0.1 && d.rainAt) {
        // it is raining, or has in the last day: the dry run restarts from the last wet hour
        this.dryFrom = d.rainAt * 1000;
        this.read('soakdate', `${fmtN(d.rain24, 2)} in in the last 24 hours`);
      } else if (d.soak) {
        // the run starts when the last day with a tenth of an inch ended, local time
        const [y, m, dd] = d.soak.date.split('-').map(Number);
        const endUtc = Date.UTC(y, m - 1, dd + 1); this.dryFrom = endUtc - z.offset(endUtc);
        this.read('soakdate', `${fmtN(d.soak.amt, 2)} in on ${z.md(Date.UTC(y, m - 1, dd, 12))}`);
      }
    } else if (d.type === 'river') {
      this.riverT0 = Math.floor((now - 30 * DAY) / DAY) * DAY; // a stable origin, so the disc turns smoothly
      const obs = series(d.t0, d.dt, d.obs);
      const fc = (d.fc || []).map((p) => [p[0] * 1000, p[1]]).filter((p) => p[0] <= now + 5 * DAY);
      const vals = [...obs, ...fc].map((p) => p[1]).filter((v) => v != null);
      if (!obs.some((p) => p[1] != null)) throw new Error('no readings');
      const fl = c.flood || [];
      const flood = fl[1] != null ? fl[1] : fl[0];
      const lowRec = c.low && c.low[0] ? c.low[0][1] : null;
      let lo = Math.min(...vals), hi = Math.max(...vals);
      if (c.unit === 'cfs') { lo = 0; hi = Math.max(hi * 1.3, 100); }
      else { hi = Math.max(hi, flood != null ? flood : hi); if (lowRec != null) lo = Math.min(lo, lowRec); }
      const pad = (hi - lo) * 0.08 || 1;
      const stepRaw = (hi - lo + 2 * pad) / 5, mag = Math.pow(10, Math.floor(Math.log10(stepRaw))), step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= stepRaw);
      const vmin = Math.floor((lo - pad * 0.5) / step) * step, vmax = Math.ceil((hi + pad * 0.5) / step) * step;
      this.scale(vmin, vmax);
      const unit = c.unit === 'cfs' ? ' cfs' : ' ft';
      for (let v = vmin; v <= vmax + 1e-9; v += step) if (flood == null || Math.abs(v - flood) > step * 0.3) this.ring(v, '', NF.format(v) + (v === vmin ? unit : ''));
      if (flood != null && c.unit !== 'cfs') this.ring(flood, 'dial__ring--alert', `flood stage ${flood} ft`, 140);
      if (lowRec != null) this.ring(lowRec, 'dial__ring--record', `record low`, 220);
      this.area(obs, 'dial__area--water');
      this.future = this.trace(fc.length ? [obs.filter((p) => p[1] != null).slice(-1)[0], ...fc] : [], 'dial__trace--future');
      this.main = this.trace(obs, 'dial__trace--main', { maxGap: 2 * DAY });
      this.scrub = { pts: [...obs.map((p) => [p[0], p[1], 'measured']), ...fc.map((p) => [p[0], p[1], 'forecast'])], fmt: (v) => (c.unit === 'cfs' ? NF.format(Math.round(v)) : fmtN(v, 1)), unit: c.unit === 'cfs' ? 'cubic feet a second' : 'feet on the gauge', when: 'md' };
      // dates on the day ticks: one label a week, counting back from today
      this.gTicks.querySelectorAll('text').forEach((n) => n.remove());
      const today = Math.floor(now / DAY) * DAY;
      for (let k = -28; k <= -7; k += 7) {
        const t = today + k * DAY + 12 * 36e5; const [x, y] = polar(this.at(t), R_LABEL);
        const tx = el('text', { x, y: y + 4, class: 'dial__tlabel', 'text-anchor': 'middle' }, this.gTicks); tx.textContent = z.md(t);
      }
      this.value = d.now ? d.now[1] : null; this.valueDigits = c.unit === 'cfs' ? 0 : 1; this.unitSuffix = ''; this.tUnit.textContent = c.unit === 'cfs' ? 'cubic feet a second' : 'feet on the gauge';
      this.setPen(this.value);
      if (d.fc && d.fc.length) { const last = d.fc[Math.min(d.fc.length - 1, 12)]; this.read('fc', `${fmtN(last[1], c.unit === 'cfs' ? 0 : 1)}${unit} by ${z.weekday(last[0] * 1000)}`); } else this.read('fc', 'none issued for this gauge');
      const pk = obs.filter((p) => p[1] != null).reduce((a, b) => (!a || b[1] > a[1] ? b : a), null);
      if (pk) this.read('peak', `${fmtN(pk[1], c.unit === 'cfs' ? 0 : 1)}${unit} on ${z.md(pk[0])}`);
    } else if (d.type === 'drought') {
      this.scale(0, 100);
      const w0 = Date.parse(d.w0 + 'T12:00:00Z'), y0 = new Date(w0).getUTCFullYear();
      const cur = new Date(now).getUTCFullYear(), turns = cur - y0 + 1;
      const rad = (t) => { const y = new Date(t).getUTCFullYear(); const f = (t - Date.UTC(y, 0, 1)) / YEAR; return R_MIN + 4 + ((y - y0 + f) / turns) * (R_MAX - R_MIN - 4); };
      const g = el('g', { class: 'dial__rings-yr' }, this.gTrace);
      d.d1.forEach((v, i) => {
        const t = w0 + i * 7 * DAY, t1 = t + 7 * DAY;
        const pts = [0, 0.5, 1].map((k) => { const tt = t + k * 7 * DAY; return polar(this.at(tt), rad(tt)); });
        el('polyline', { points: pts.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' '), class: v > 0 ? 'dial__wk dial__wk--dry' : 'dial__wk', 'stroke-opacity': v > 0 ? (0.18 + 0.82 * v / 100).toFixed(2) : null }, g);
        if (t1 > now) return;
      });
      // the year labels on the spiral: the first, the two worst droughts, and now
      [[y0, 'dial__ylabel'], [2012, 'dial__ylabel'], [2024, 'dial__ylabel']].forEach(([y, cls]) => {
        const t = Date.UTC(y, 6, 1), [x, yy] = polar(this.at(t) + 180, rad(t) + 0.5);
        const tx = el('text', { x, y: yy + 3, class: cls, 'text-anchor': 'middle' }, g);
        tx.textContent = y; tx.setAttribute('data-up', '1');
      });
      this.main = null;
      this.scrub = { spiral: d.d1.map((v, i) => { const t = w0 + i * 7 * DAY; return [t, v, polar(this.at(t), rad(t))]; }), fmt: (v) => Math.round(v) + '%', unit: 'in drought', when: 'week' };
      this.value = d.now.d1; this.valueDigits = 0; this.unitSuffix = '%'; this.tUnit.textContent = 'in drought';
      this.setPen(null);
      this.penR = rad(now);
      this.penDot.setAttribute('cy', C - this.penR); this.penPulse.setAttribute('cy', C - this.penR); this.penLine.setAttribute('y2', C - this.penR);
      this.read('d0', `${Math.round(d.now.d0)}% of the state`);
      this.read('week', z.md(Date.parse(d.now.date + 'T12:00:00Z')));
      const all = d.d1.map((v, i) => [w0 + i * 7 * DAY, v]);
      const pk = all.reduce((a, b) => (b[1] > a[1] ? b : a));
      this.read('peak', `${Math.round(pk[1])}% in ${new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(pk[0]))}`);
      const p24 = all.filter((p) => new Date(p[0]).getUTCFullYear() === 2024).reduce((a, b) => (b[1] > a[1] ? b : a), [0, -1]);
      if (p24[1] >= 0) this.read('p24', `${Math.round(p24[1])}% in ${new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(new Date(p24[0]))}`);
    } else if (d.type === 'land') {
      this.scale(0, 1);
      // the turf, with a yard line every five minutes
      this.band(0, 1, 'dial__band--turf');
      for (let m = 0; m < 100; m += 5) { const [x1, y1] = polar(m * 3.6, R_MIN), [x2, y2] = polar(m * 3.6, R_MAX); el('line', { x1, y1, x2, y2, class: m % 10 ? 'dial__yard' : 'dial__yard dial__yard--10' }, this.gRings); }
      this.ring(0, 'dial__ring--edge', null); this.ring(1, 'dial__ring--edge', null);
      this.setPen(1);
      if (d.now) this.read('gauge', `${fmtN(d.now[1], 1)} ft at ${z.hm(d.now[0] * 1000)}`);
      this.value = null; this.counter = 'land';
    }
    this.lastRender = now;
    this.unitText = this.tUnit.textContent;
  }

  // flood days a year since 1950, as a strip of bars under the dial
  strip(days) {
    const box = this.fig.querySelector('.dial__strip svg');
    if (!box) return;
    box.textContent = '';
    const v = days.v, n = v.length, W = 400, H = 64, bw = W / n;
    const max = Math.max(4, ...v.filter((x) => x != null));
    this.bars = [];
    v.forEach((x, i) => {
      if (x == null) return;
      const h = Math.max(1, (x / max) * (H - 4));
      this.bars.push(el('rect', { x: i * bw + 0.6, y: H - h, width: Math.max(1, bw - 1.2), height: h, class: i >= n - 5 ? 'dial__bar dial__bar--recent' : 'dial__bar' }, box));
    });
    el('line', { x1: 0, y1: H + 0.5, x2: W, y2: H + 0.5, class: 'dial__base' }, box);
    const avg = (a) => { const k = a.filter((x) => x != null); return k.length ? k.reduce((s, x) => s + x, 0) / k.length : null; };
    const first = avg(v.slice(0, 10)), last = avg(v.slice(-5));
    const y1 = days.y0 + n - 1;
    this.read('days0', first == null ? '' : `${fmtN(first, first < 10 ? 1 : 0)} a year in the 1950s`);
    this.read('days1', last == null ? '' : `${fmtN(last, last < 10 ? 1 : 0)} a year from ${y1 - 4} to ${y1}`);
  }

  // ---------- motion ----------
  intro() {
    if (this.played) return;
    this.played = true;
    const reduce = reduceMq.matches;
    const target = this.value;
    const show = (v) => this.showValue(v);
    if (reduce) { show(target); return; }
    const tl = gsap.timeline({ defaults: { ease: 'power2.out' } });
    tl.from(this.gSpin, { rotation: this.type === 'land' ? 90 : 48, svgOrigin: `${C} ${C}`, duration: 1.6, ease: 'power3.out' }, 0);
    const paths = this.main ? this.main.querySelectorAll('path') : [];
    if (paths.length) tl.fromTo(paths, { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 1.7, ease: 'power2.inOut' }, 0.15);
    const extra = [this.ghost, this.future, ...this.gTrace.querySelectorAll('.dial__area, .dial__gusts, .dial__trace--year, .dial__trace--year-hl')].filter(Boolean);
    if (extra.length) tl.from(extra, { autoAlpha: 0, duration: 0.7, stagger: 0.04 }, 0.9);
    tl.from(this.gRings.children, { autoAlpha: 0, duration: 0.6, stagger: 0.02 }, 0.1);
    tl.from(this.penDot, { scale: 0, transformOrigin: '50% 50%', duration: 0.5, ease: 'back.out(2.2)' }, 1.5);
    if (target != null) {
      const o = { v: this.vmin != null ? this.vmin : 0 };
      tl.to(o, { v: target, duration: 1.4, ease: 'power3.out', onUpdate: () => show(o.v) }, 0.2);
    }
    tl.add(() => { this.pulse = gsap.fromTo(this.penPulse, { scale: 1, autoAlpha: 0.55, transformOrigin: '50% 50%' }, { scale: 2.6, autoAlpha: 0, duration: 1.8, ease: 'power1.out', repeat: -1, repeatDelay: 0.6 }); }, 2.0);
    if (this.bars && this.bars.length) tl.from(this.bars, { scaleY: 0, transformOrigin: '50% 100%', duration: 0.5, stagger: 0.006 }, 0.6);
  }
  showValue(v) {
    if (v == null) { this.tValue.textContent = '…'; return; }
    this.tValue.textContent = fmtN(v, this.valueDigits) + (this.unitSuffix || '');
  }

  // every second: the clock in the hub, the disc under the pen, the counters
  tick(now) {
    if (!this.scrubbing) this.tTime.textContent = this.tz.clock(now);
    this.rotate(now);
    if (this.dryFrom) {
      let s = Math.max(0, Math.floor((now - this.dryFrom) / 1000));
      const dd = Math.floor(s / 86400); s -= dd * 86400; const h = Math.floor(s / 3600); s -= h * 3600; const m = Math.floor(s / 60); s -= m * 60;
      const p = (n) => String(n).padStart(2, '0');
      this.read('soak', `${dd} ${dd === 1 ? 'day' : 'days'} ${p(h)}:${p(m)}:${p(s)}`);
    }
    if (this.type === 'land') {
      const per = (this.cfg.per || 100) * 6e4, t = this.tz.parts(now);
      const jan1 = Date.UTC(t.year, 0, 1) - this.tz.offset(Date.UTC(t.year, 0, 1));
      const since = now - jan1, left = per - (since % per);
      const mm = Math.floor(left / 6e4), ss = Math.floor((left % 6e4) / 1000);
      if (!this.scrubbing) this.tValue.textContent = `${mm}:${String(ss).padStart(2, '0')}`;
      this.tUnit.textContent = 'to the next field';
      // the share of this turn already gone under, as water filling the disc from the pen backwards
      const p = (since % per) / per;
      const a = arc().innerRadius(R_MIN).outerRadius(R_MAX).startAngle(0).endAngle(p * TAU);
      if (!this.wedge) this.wedge = el('path', { class: 'dial__area dial__area--water', transform: `translate(${C} ${C})` }, this.gProgress);
      this.wedge.setAttribute('d', a());
      this.read('count', `${NF.format(Math.floor(since / per))} football fields`);
    }
    if (this.countdown) {
      const left = Math.max(0, this.countdown.at - now), days = Math.ceil(left / DAY);
      this.read('countdown', left ? `${days} ${days === 1 ? 'day' : 'days'} from now` : this.countdown.after);
    }
  }

  async load() {
    try {
      const r = await fetch('/api/live/' + this.slug, { headers: { accept: 'application/json' } });
      const d = await r.json();
      if (!r.ok || d.error) throw new Error(d.error || r.status);
      this.data = d;
      const now = Date.now();
      this.render(d, now);
      this.fig.classList.add('is-live'); this.fig.classList.remove('is-off');
      const off = this.fig.querySelector('[data-dial-off]'); if (off) off.hidden = true;
      if (this.status) this.status.textContent = 'Live';
      if (!this.played) this.intro(); else this.showValue(this.value);
    } catch (e) {
      this.fig.classList.add('is-off');
      if (this.status) this.status.textContent = 'Feed paused';
      const note = this.fig.querySelector('[data-dial-off]');
      if (note) note.hidden = false;
      if (this.type === 'land') { this.render({ type: 'land' }, Date.now()); this.intro(); }
    }
  }
}

// ---------- start every dial on the page ----------
const dials = [...document.querySelectorAll('figure[data-dial]')].map((f) => new Dial(f));
if (dials.length) {
  const ld = dials.find((x) => x.fig.querySelector('[data-countdown]'));
  if (ld) { const n = ld.fig.querySelector('[data-countdown]'); ld.countdown = { at: Date.parse(n.dataset.countdown), after: n.dataset.after || '' }; }
  dials.forEach((x) => x.load());
  let timer = null;
  const every = () => (reduceMq.matches ? 6e4 : 1e3);
  const run = () => { const now = Date.now(); dials.forEach((x) => x.tick(now)); };
  const start = () => { stop(); if (document.hidden || document.documentElement.hasAttribute('data-clocks-paused')) return; run(); timer = setInterval(run, every()); };
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  start();
  document.addEventListener('visibilitychange', start);
  document.addEventListener('gwc:pause', (e) => { dials.forEach((x) => { x.paused = e.detail; }); start(); });
  reduceMq.addEventListener('change', start);
  // fresh readings every five minutes while the page is open
  setInterval(() => { if (!document.hidden) dials.forEach((x) => x.load()); }, 5 * 6e4);
}
