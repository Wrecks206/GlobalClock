/* Global Warming Clock: one ticker drives every clock on the page.
   Modes: countdown, since, rate, budget-time, budget-tonnes, us-ytd. Pausable (WCAG 2.2.2);
   under reduced motion it updates once a minute and the seconds are hidden by CSS. */
(() => {
  const NF = new Intl.NumberFormat('en-US');
  const YEAR = 365.25 * 864e5;
  const pad = (n) => String(n).padStart(2, '0');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function shiftYears(ms, y) { const d = new Date(ms); d.setUTCFullYear(d.getUTCFullYear() + y); return d.getTime(); }
  function parts(from, to) {
    let years = new Date(to).getUTCFullYear() - new Date(from).getUTCFullYear();
    if (shiftYears(from, years) > to) years--;
    if (years < 0) years = 0;
    let rest = Math.max(0, to - shiftYears(from, years));
    const days = Math.floor(rest / 864e5); rest -= days * 864e5;
    const h = Math.floor(rest / 36e5); rest -= h * 36e5;
    const m = Math.floor(rest / 6e4); rest -= m * 6e4;
    return { years, days, h, m, s: Math.floor(rest / 1e3) };
  }
  function yearStart(tz) { // midnight on 1 January, local to a fixed UTC offset in hours
    const now = Date.now(); const local = new Date(now + tz * 36e5);
    return Date.UTC(local.getUTCFullYear(), 0, 1) - tz * 36e5;
  }

  function span(cls, part, txt) { const s = document.createElement('span'); s.className = cls; s.dataset.part = part; s.textContent = txt; return s; }
  function buildSpan(el) {
    el.textContent = '';
    const p = {};
    const add = (cls, part, txt) => { p[part] = span(cls, part, txt); el.append(p[part]); };
    const mode = el.dataset.mode;
    if (mode === 'budget-tonnes' || mode === 'us-ytd') { add('n', 'v', ''); add('u', 'vl', 'tonnes'); }
    else if (mode === 'rate') { add('n', 'v', ''); add('u', 'vl', el.dataset.unit || ''); }
    else if (el.dataset.compact !== undefined) { add('n', 'c', ''); add('u', 'cl', ''); }
    else {
      add('n', 'y', ''); add('u', 'yl', ''); add('n', 'd', ''); add('u', 'dl', '');
      const t = document.createElement('span'); t.className = 'n t';
      p.hm = span('', 'hm', ''); p.s = span('', 's', ''); t.append(p.hm, p.s); el.append(t);
    }
    el._p = p; el.dataset.ready = '1';
  }
  function setTimeParts(el, from, to) {
    const t = parts(from, to), p = el._p;
    if (p.c) { // compact: the largest unit only
      if (t.years > 0) { p.c.textContent = NF.format(t.years); p.cl.textContent = t.years === 1 ? 'year' : 'years'; p.c.dataset.more = t.days; }
      else { p.c.textContent = NF.format(t.days); p.cl.textContent = t.days === 1 ? 'day' : 'days'; }
      return;
    }
    p.y.textContent = t.years; p.yl.textContent = t.years === 1 ? 'year' : 'years';
    p.d.textContent = t.days; p.dl.textContent = t.days === 1 ? 'day' : 'days';
    p.hm.textContent = pad(t.h) + ':' + pad(t.m); p.s.textContent = ':' + pad(t.s);
    p.y.hidden = p.yl.hidden = t.years === 0;
  }
  function wire(el) {
    if (el._wired) return; el._wired = true;
    el._label = el.dataset.labelFor ? document.getElementById(el.dataset.labelFor) : null;
    el._next = el.dataset.next ? document.getElementById(el.dataset.next) : null;
  }
  function update(el, now) {
    wire(el);
    if (!el._p) buildSpan(el);
    const d = el.dataset, p = el._p;
    switch (d.mode) {
      case 'countdown': {
        const at = Date.parse(d.at);
        if (now < at) setTimeParts(el, now, at);
        else { setTimeParts(el, at, now); if (d.after && el._label) el._label.textContent = d.after; }
        break;
      }
      case 'since': setTimeParts(el, Date.parse(d.at), now); break;
      case 'budget-time': {
        const t0 = Date.parse(d.t0), end = t0 + (Number(d.gt) / Number(d.rate)) * YEAR;
        setTimeParts(el, Math.min(now, end), end); break;
      }
      case 'budget-tonnes': {
        const t0 = Date.parse(d.t0), left = Number(d.gt) * 1e9 - Number(d.rate) * 1e9 * (now - t0) / YEAR;
        p.v.textContent = NF.format(Math.max(0, Math.floor(left))); break;
      }
      case 'us-ytd': {
        const y = new Date(now).getUTCFullYear(), a = Date.UTC(y, 0, 1), b = Date.UTC(y + 1, 0, 1);
        p.v.textContent = NF.format(Math.floor(Number(d.mt) * 1e6 * (now - a) / (b - a))); break;
      }
      case 'rate': {
        const per = Number(d.per) * 6e4, since = now - yearStart(Number(d.tz || 0));
        const count = Math.floor(since / per);
        p.v.textContent = NF.format(count);
        if (el._next) { const left = per - (since % per); el._next.textContent = pad(Math.floor(left / 6e4)) + ':' + pad(Math.floor((left % 6e4) / 1e3)); }
        break;
      }
    }
  }

  const clocks = () => document.querySelectorAll('[data-clock]');
  // the live dials (dial.js) follow the same pause
  const announce = () => { document.documentElement.toggleAttribute('data-clocks-paused', paused); document.dispatchEvent(new CustomEvent('gwc:pause', { detail: paused })); };
  let timer = null, paused = false;
  try { paused = localStorage.getItem('gwc-paused') === '1'; } catch (e) { /* storage blocked */ }
  function tick() { const now = Date.now(); clocks().forEach((el) => update(el, now)); }
  function start() { stop(); if (paused || document.hidden) return; const every = reduce ? 6e4 : 1e3; timer = setTimeout(function run() { tick(); timer = setTimeout(run, every - (Date.now() % every) + 5); }, every - (Date.now() % every) + 5); }
  function stop() { if (timer) clearTimeout(timer); timer = null; }
  function syncButtons() { document.querySelectorAll('[data-clock-toggle]').forEach((b) => { b.hidden = false; b.textContent = paused ? 'Resume the clocks' : 'Pause the clocks'; b.setAttribute('aria-pressed', String(paused)); }); }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-clock-toggle]'); if (!b) return;
    paused = !paused; try { localStorage.setItem('gwc-paused', paused ? '1' : '0'); } catch (err) { /* ignore */ }
    syncButtons(); announce(); if (paused) stop(); else { tick(); start(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else { tick(); start(); } });

  const today = new Date();
  document.querySelectorAll('[data-today]').forEach((t) => {
    t.textContent = today.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    t.setAttribute('datetime', today.toISOString().slice(0, 10));
  });
  window.GWC = Object.assign(window.GWC || {}, { tick, update });
  tick(); syncButtons(); if (paused) document.documentElement.setAttribute('data-clocks-paused', ''); start();
})();
