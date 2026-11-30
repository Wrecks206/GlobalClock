/* Flashcards for the Learn page. The page holds every card as a plain list;
   with script, the deck shows one card at a time with its answer and source. */
(() => {
  const root = document.querySelector('[data-deck]');
  const dataEl = document.getElementById('decks-data');
  if (!root || !dataEl) return;
  const decks = JSON.parse(dataEl.textContent);
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const q = root.querySelector('[data-c="q"]'), a = root.querySelector('[data-c="a"]'), src = root.querySelector('[data-c="src"]');
  const back = root.querySelector('[data-c="back"]'), count = root.querySelector('[data-c="count"]'), tally = root.querySelector('[data-c="tally"]');
  const flip = root.querySelector('[data-act="flip"]'), know = root.querySelector('[data-act="know"]'), next = root.querySelector('[data-act="next"]');
  const quiz = root.querySelector('[data-c="quizlet"]');
  let d = 0, i = 0; const known = decks.map(() => new Set());

  function show() {
    const deck = decks[d], card = deck.cards[i];
    count.textContent = 'Card ' + (i + 1) + ' of ' + deck.cards.length;
    q.textContent = card.q; a.textContent = card.a;
    src.textContent = 'Source: '; const l = document.createElement('a'); l.href = card.src.u; l.textContent = card.src.t; l.rel = 'noopener'; src.append(l);
    back.hidden = true; flip.textContent = 'Show the answer'; flip.setAttribute('aria-expanded', 'false');
    know.disabled = true;
    tally.textContent = known[d].size + ' of ' + deck.cards.length + ' known';
    if (quiz) {
      const id = (deck.quizlet || '').trim();
      quiz.hidden = !id;
      if (id) { const link = quiz.querySelector('a'); link.href = 'https://quizlet.com/' + encodeURIComponent(id) + '/flashcards'; }
    }
  }
  function select(n, focus) {
    d = n; i = 0;
    tabs.forEach((t, j) => { t.setAttribute('aria-selected', String(j === n)); t.tabIndex = j === n ? 0 : -1; });
    if (focus) tabs[n].focus();
    show();
  }
  tabs.forEach((t, j) => {
    t.addEventListener('click', () => select(j));
    t.addEventListener('keydown', (e) => {
      const k = e.key; let n = null;
      if (k === 'ArrowDown' || k === 'ArrowRight') n = (j + 1) % tabs.length;
      if (k === 'ArrowUp' || k === 'ArrowLeft') n = (j - 1 + tabs.length) % tabs.length;
      if (k === 'Home') n = 0; if (k === 'End') n = tabs.length - 1;
      if (n !== null) { e.preventDefault(); select(n, true); }
    });
  });
  flip.addEventListener('click', () => {
    const open = back.hidden; back.hidden = !open;
    flip.textContent = open ? 'Hide the answer' : 'Show the answer'; flip.setAttribute('aria-expanded', String(open));
    know.disabled = !open;
  });
  know.addEventListener('click', () => { known[d].add(i); tally.textContent = known[d].size + ' of ' + decks[d].cards.length + ' known'; go(1); });
  next.addEventListener('click', () => go(1));
  function go(step) { i = (i + step + decks[d].cards.length) % decks[d].cards.length; show(); q.focus(); }
  root.hidden = false;
  document.querySelectorAll('[data-deck-static]').forEach((el) => { el.hidden = true; });
  select(0);
})();
