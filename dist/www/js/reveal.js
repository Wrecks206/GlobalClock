/* Disclosures that work without script: the text shows by default; with script it folds
   behind a button (an answer on a flashcard, a news summary). */
(() => {
  let n = 0;
  function bind(root) {
    (root || document).querySelectorAll('[data-reveal]').forEach((box) => {
      if (box.dataset.bound) return; box.dataset.bound = '1';
      const body = box.querySelector('[data-reveal-body]'); if (!body) return;
      if (!body.id) body.id = 'reveal-' + (++n);
      const open = box.dataset.open || 'Show the answer', close = box.dataset.close || 'Hide the answer';
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'textbtn'; btn.textContent = open;
      btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', body.id);
      body.hidden = true;
      btn.addEventListener('click', () => { const show = body.hidden; body.hidden = !show; btn.textContent = show ? close : open; btn.setAttribute('aria-expanded', String(show)); });
      (box.querySelector('[data-reveal-button]') || box).append(btn);
    });
  }
  window.GWC = Object.assign(window.GWC || {}, { reveal: bind });
  bind(document);
})();
