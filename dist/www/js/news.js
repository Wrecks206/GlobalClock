/* Refreshes the news from /api/news (written weekly by the scheduled summary task).
   The page already holds the stories it was built with; this only swaps in a newer list.
   Home: the latest three, as headlines. News page: every story, grouped by month. */
(() => {
  const short = document.querySelector('[data-news]');
  const archive = document.querySelector('[data-news-archive]');
  if (!short && !archive) return;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const fmt = (iso) => { const [y, m, d] = iso.split('-').map(Number); return d + ' ' + MONTHS[m - 1] + ' ' + y; };
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const idOf = (n) => 'n-' + n.date + '-' + slug(n.title).slice(0, 40);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const safe = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
  function sources(n, linked) {
    const s = el('p', 'rows__src'); s.append('Source: ');
    (n.sources || []).forEach((src, i) => {
      if (i) s.append(', ');
      const url = safe(src.url);
      if (!linked || !url) { s.append(src.name || ''); return; }
      const l = el('a', '', src.name || url); l.href = url; l.rel = 'noopener'; s.append(l);
    });
    return s;
  }
  function key(n) { const k = el('div', 'rows__key'); const t = el('time', '', fmt(n.date)); t.dateTime = n.date; k.append(t); return k; }
  function homeRow(n) {
    const li = el('li'); const body = el('div', 'rows__body');
    const h = el('h3', 'rows__title'); const a = el('a', '', n.title); a.href = '/news#' + idOf(n); h.append(a);
    body.append(h, sources(n, false)); li.append(key(n), body); return li;
  }
  function storyRow(n) {
    const li = el('li'); li.id = idOf(n);
    li.dataset.reveal = ''; li.dataset.open = 'Read summary'; li.dataset.close = 'Hide summary';
    const body = el('div', 'rows__body');
    const h = el('h3', 'rows__title'); const first = safe(n.sources && n.sources[0] && n.sources[0].url);
    if (first) { const a = el('a', '', n.title); a.href = first; a.rel = 'noopener'; h.append(a); } else h.textContent = n.title;
    const wrap = el('div'); wrap.dataset.revealBody = ''; wrap.append(el('p', 'rows__text', n.summary || ''));
    const more = el('p', 'rows__more'); more.dataset.revealButton = '';
    body.append(h, wrap, sources(n, true), more); li.append(key(n), body); return li;
  }
  function monthSection(k, items) {
    const sec = el('section', 'section--s'); sec.setAttribute('aria-labelledby', 'm-' + k);
    const c = el('div', 'container'); const hs = el('div', 'headsplit');
    const h = el('h2', '', MONTHS[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4) + '.'); h.id = 'm-' + k; hs.append(h);
    const ol = el('ol', 'rows news'); items.forEach((n) => ol.append(storyRow(n)));
    c.append(hs, ol); sec.append(c); return sec;
  }
  fetch('/api/news', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((items) => {
      if (!Array.isArray(items)) return;
      items = items.filter((n) => n && /^\d{4}-\d{2}-\d{2}$/.test(n.date || '') && n.title).sort((a, b) => (a.date < b.date ? 1 : -1));
      if (!items.length) return;
      const built = (short || archive).dataset.latest || '';
      if (items[0].date <= built) return; // nothing newer than the page already shows
      if (short) short.replaceChildren(...items.slice(0, Number(short.dataset.limit || 3)).map(homeRow));
      if (archive) {
        const months = [];
        items.forEach((n) => { const k = n.date.slice(0, 7); let m = months.find((x) => x.k === k); if (!m) months.push(m = { k, items: [] }); m.items.push(n); });
        archive.replaceChildren(...months.map((m) => monthSection(m.k, m.items)));
        if (window.GWC && window.GWC.reveal) window.GWC.reveal(archive);
      }
    })
    .catch(() => { /* keep the built list */ });
})();
