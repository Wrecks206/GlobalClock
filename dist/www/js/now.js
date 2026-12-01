/* Global Warming Clock: one-line live readings for lists and the map panel.
   Any element with data-now="<city>" gets that city's current reading from /api/live/<city>
   once it scrolls into view (four requests at a time). The map panel uses GWCNow.get(). */
(() => {
  const NF = new Intl.NumberFormat('en-US');
  const cache = new Map();
  const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const f1 = (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  function get(slug) {
    if (!cache.has(slug)) cache.set(slug, fetch('/api/live/' + slug).then((r) => r.json()).catch(() => ({ error: 'offline' })));
    return cache.get(slug);
  }
  // the reading, as short as it can be said
  function value(d) {
    if (!d || d.error) return null;
    if (d.type === 'land') { const per = 100 * 6e4, now = Date.now(), y = new Date(now).getUTCFullYear(), jan1 = Date.UTC(y, 0, 1) + 6 * 36e5; return NF.format(Math.floor((now - jan1) / per)) + ' fields'; }
    if (d.type === 'drought') return Math.round(d.now.d1) + '% in drought';
    if (!d.now) return null;
    if (d.type === 'tide') return f1(d.now[1]) + ' ft';
    if (d.type === 'heat') return d.now[1] + '°F';
    if (d.type === 'fire') return d.now[1] + '% humidity';
    if (d.type === 'river') return d.unit === 'cfs' ? NF.format(d.now[1]) + ' cfs' : f1(d.now[1]) + ' ft';
    return null;
  }
  // one line of context: what the number is up against
  function detail(d, c) {
    if (!d || d.error) return '';
    if (d.type === 'tide' && c) { const n = (d.next || []).find((x) => x[2] === 'H'); return `Floods at ${f1(c.flood)} ft.${n ? ` Next high tide ${f1(n[1])} ft.` : ''}`; }
    if (d.type === 'heat') return d.rank ? (d.rank.r === 1 ? `${new Date().getFullYear()} is the warmest year here so far, of ${d.rank.n}.` : `${new Date().getFullYear()} so far: the ${ordinal(d.rank.r)} warmest of ${d.rank.n} years.`) : '';
    if (d.type === 'fire') { if (d.rain24 >= 0.1) return `${d.rain24.toFixed(2)} in of rain in the last day.`; if (d.soak) { const days = Math.floor((Date.now() - Date.parse(d.soak.date + 'T23:59:59')) / 864e5); return `${days} ${days === 1 ? 'day' : 'days'} since a soaking rain.`; } return ''; }
    if (d.type === 'river' && c) { const fl = c.flood && (c.flood[1] != null ? c.flood[1] : c.flood[0]); return d.unit === 'cfs' ? 'Flow at the gauge now.' : fl != null ? `Flood stage is ${fl} ft.` : ''; }
    if (d.type === 'drought') return `${Math.round(d.now.d0)}% abnormally dry or worse.`;
    if (d.type === 'land') return 'Since 1 January, at one every 100 minutes.';
    return '';
  }
  window.GWCNow = { get, value, detail };

  const cells = [...document.querySelectorAll('[data-now]')];
  if (!cells.length) return;
  const queue = []; let running = 0;
  const pump = () => {
    while (running < 4 && queue.length) {
      const cell = queue.shift(); running++;
      get(cell.dataset.now).then((d) => { const v = value(d); cell.textContent = v || '–'; cell.classList.toggle('is-off', !v); }).finally(() => { running--; pump(); });
    }
  };
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); pump(); } }), { rootMargin: '200px' }) : null;
  cells.forEach((c) => (io ? io.observe(c) : (queue.push(c), pump())));
})();
