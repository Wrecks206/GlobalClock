/* Disclosures that work without script: the text shows by default; with script it folds
   behind a control (an answer on a flashcard, a news summary, a page's sources).
   The control is either a text button (placed in [data-reveal-button]) or, when the box
   has a [data-reveal-head], the headline itself. A link to anything inside a folded box
   (a footnote number, a shared /news#story address) opens the box first. */
(() => {
  let n = 0;
  function bind(root) {
    (root || document).querySelectorAll('[data-reveal]').forEach((box) => {
      if (box.dataset.bound) return; box.dataset.bound = '1';
      const body = box.querySelector('[data-reveal-body]'); if (!body) return;
      if (!body.id) body.id = 'reveal-' + (++n);
      const head = box.querySelector('[data-reveal-head]');
      const open = box.dataset.open || 'Show the answer', close = box.dataset.close || 'Hide the answer';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', body.id);
      if (head) { btn.className = 'headbtn'; btn.append(...head.childNodes); head.append(btn); }
      else { btn.className = 'textbtn'; btn.textContent = open; }
      body.hidden = true;
      btn.addEventListener('click', () => {
        const show = body.hidden; body.hidden = !show;
        if (!head) btn.textContent = show ? close : open;
        btn.setAttribute('aria-expanded', String(show));
      });
      if (!head) (box.querySelector('[data-reveal-button]') || box).append(btn);
    });
    fromHash();
  }
  // Open the folded box that holds (or is) the element with this id. True if it opened one.
  function openFor(id) {
    const el = id && document.getElementById(id); if (!el) return false;
    let body = el.closest('[data-reveal-body]');
    if (!body) { const box = el.matches('[data-reveal]') ? el : el.querySelector('[data-reveal]'); body = box && box.querySelector('[data-reveal-body]'); }
    if (!body || !body.hidden) return false;
    const btn = document.querySelector(`[aria-controls="${body.id}"]`);
    if (btn) btn.click(); else body.hidden = false;
    return true;
  }
  function fromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (id && openFor(id)) document.getElementById(id).scrollIntoView();
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (a) openFor(decodeURIComponent(a.getAttribute('href').slice(1)));
  });
  window.addEventListener('hashchange', fromHash);
  window.GWC = Object.assign(window.GWC || {}, { reveal: bind });
  bind(document);
})();
