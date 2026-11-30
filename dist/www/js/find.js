/* The bar's city search: a combobox over every city. Without script the form
   posts to /search, which redirects to the best match. "/" focuses it. */
(() => {
  const input = document.getElementById('find');
  const list = document.getElementById('find-list');
  if (!input || !list) return;
  let cities = [], shown = [], active = -1, loading = null;
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  // the index (every city and the other names people use for it) loads the first time the box is used
  function load() {
    if (!loading) loading = fetch('/data/cities-index.json').then((r) => r.json()).then((d) => {
      cities = d; cities.forEach((c) => { c._k = norm(c.name + ' ' + c.short + ' ' + c.state + ' ' + (c.alt || '')); });
    }).catch(() => { loading = null; });
    return loading;
  }

  function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
  function render() {
    const q = norm(input.value);
    if (!q) { close(); return; }
    shown = cities.filter((c) => c._k.split(' ').some((w) => w.startsWith(q)) || c._k.includes(q)).slice(0, 8);
    list.textContent = '';
    if (!shown.length) {
      const li = document.createElement('li'); li.className = 'find__empty'; li.setAttribute('role', 'option'); li.setAttribute('aria-disabled', 'true');
      li.textContent = 'No clock for that city yet'; list.append(li);
    }
    shown.forEach((c, i) => {
      const li = document.createElement('li');
      li.id = 'find-opt-' + i; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
      const a = document.createElement('span'); a.textContent = c.name;
      const b = document.createElement('span'); b.textContent = c.risk;
      li.append(a, b);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); go(c); });
      list.append(li);
    });
    list.hidden = false; input.setAttribute('aria-expanded', 'true'); setActive(shown.length ? 0 : -1);
  }
  function setActive(i) {
    active = i;
    [...list.children].forEach((li, j) => li.setAttribute('aria-selected', String(j === i)));
    if (i >= 0) { input.setAttribute('aria-activedescendant', 'find-opt-' + i); list.children[i].scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  function go(c) { window.location.href = '/city/' + c.slug; }
  input.addEventListener('focus', load);
  input.addEventListener('input', () => { if (cities.length) render(); else load().then(render); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && shown.length) { e.preventDefault(); if (list.hidden) render(); else setActive((active + 1) % shown.length); }
    else if (e.key === 'ArrowUp' && shown.length) { e.preventDefault(); setActive((active - 1 + shown.length) % shown.length); }
    else if (e.key === 'Enter') { if (shown[active]) { e.preventDefault(); go(shown[active]); } }
    else if (e.key === 'Escape') { close(); }
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  document.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target; if (t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    e.preventDefault(); input.focus();
  });
  document.querySelectorAll('[data-focus-find]').forEach((b) => b.addEventListener('click', (e) => {
    if (!document.getElementById('map')) { e.preventDefault(); input.focus(); }
  }));
})();
