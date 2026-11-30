/* Refreshes the news list from /api/news (written weekly by the scheduled summary task).
   The page already holds the list it was built with; this only swaps in a newer one. */
(() => {
  const list = document.querySelector('[data-news]');
  if (!list) return;
  const limit = Number(list.dataset.limit || 0);
  const built = list.dataset.latest || '';
  const fmt = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const idOf = (n) => 'n-' + n.date + '-' + slug(n.title).slice(0, 40);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function sources(n) {
    const s = el('p', 'rows__src'); s.append('Source: ');
    (n.sources || []).forEach((src, i) => { if (i) s.append(', '); if (limit) { s.append(src.name); return; } const l = el('a', '', src.name); l.href = src.url; l.rel = 'noopener'; s.append(l); });
    return s;
  }
  fetch('/api/news', { headers: { accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((items) => {
      if (!Array.isArray(items) || !items.length) return;
      items = items.filter((n) => n && n.date && n.title).sort((a, b) => (a.date < b.date ? 1 : -1));
      if (!items.length || (items[0].date <= built && items.length <= list.children.length)) return;
      const rows = (limit ? items.slice(0, limit) : items).map((n) => {
        const li = el('li'); if (!limit) li.id = idOf(n);
        const key = el('div', 'rows__key'); const t = el('time', '', fmt(n.date)); t.dateTime = n.date; key.append(t);
        const body = el('div', 'rows__body');
        if (limit) {
          const h = el('h3', 'rows__title'); const a = el('a', '', n.title); a.href = '/news#' + idOf(n); h.append(a);
          body.append(h, sources(n));
        } else {
          body.dataset.reveal = ''; body.dataset.open = 'Read the summary'; body.dataset.close = 'Hide the summary';
          const h = el('h2', 'rows__title', n.title);
          const wrap = el('div'); wrap.dataset.revealBody = ''; wrap.append(el('p', 'rows__text', n.summary || ''));
          const more = el('p', 'rows__more'); more.dataset.revealButton = '';
          body.append(h, wrap, sources(n), more);
        }
        li.append(key, body); return li;
      });
      list.replaceChildren(...rows);
      if (!limit && window.GWC && window.GWC.reveal) window.GWC.reveal(list);
    })
    .catch(() => { /* keep the built list */ });
})();
