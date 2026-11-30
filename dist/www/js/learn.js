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
  select(0);

  // Copy a deck in Quizlet's import format: question, a tab, the answer and its source.
  const line = (c) => c.q + '\t' + c.a + ' (Source: ' + c.src.t + ')';
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    const deck = decks.find((x) => x.id === btn.dataset.copy);
    if (!deck || !navigator.clipboard) return;
    btn.hidden = false;
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(deck.cards.map(line).join('\n')).then(() => {
        btn.textContent = 'Copied ' + deck.cards.length + ' cards';
        setTimeout(() => { btn.textContent = 'Copy for Quizlet'; }, 2500);
      }, () => { btn.textContent = 'Use Download instead'; });
    });
  });

  // Test: ten cards from all decks; the wrong choices are other answers from the same deck.
  const box = document.querySelector('[data-quiz]');
  if (!box) return;
  const z = (k) => box.querySelector('[data-z="' + k + '"]');
  const zq = z('q'), zopts = z('opts'), znote = z('note'), zcount = z('count'), zscore = z('score'), zcheck = z('check'), znext = z('next'), zagain = z('again');
  const all = decks.flatMap((dk, di) => dk.cards.map((c) => ({ c, di })));
  const shuffle = (arr) => { const a = arr.slice(); for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
  let qs = [], at = 0, right = 0;
  function start() {
    // wrong choices: other answers from the same deck, those of the same kind first (a number for a number)
    const kind = (a) => (/^[$\d]/.test(a) ? 'n' : 'w');
    qs = shuffle(all).slice(0, 10).map(({ c, di }) => {
      const pool = shuffle(decks[di].cards.filter((o) => o.a !== c.a).map((o) => o.a));
      const near = pool.filter((a) => kind(a) === kind(c.a)), far = pool.filter((a) => kind(a) !== kind(c.a));
      return { c, opts: shuffle([c.a, ...near.concat(far).slice(0, 3)]) };
    });
    at = 0; right = 0; render();
  }
  function render() {
    const { c, opts } = qs[at];
    zcount.textContent = 'Question ' + (at + 1) + ' of ' + qs.length;
    zscore.textContent = right + ' right';
    zq.textContent = c.q;
    zopts.replaceChildren(...opts.map((o, k) => {
      const l = document.createElement('label'); l.className = 'quiz__opt';
      const r = document.createElement('input'); r.type = 'radio'; r.name = 'quiz-opt'; r.value = String(k);
      const t = document.createElement('span'); t.textContent = o;
      l.append(r, t); return l;
    }));
    znote.hidden = true; znote.replaceChildren();
    zcheck.hidden = false; zcheck.disabled = true; znext.hidden = true;
  }
  zopts.addEventListener('change', () => { zcheck.disabled = false; });
  zcheck.addEventListener('click', () => {
    const sel = zopts.querySelector('input:checked'); if (!sel) return;
    const { c, opts } = qs[at]; const pick = Number(sel.value); const ok = opts[pick] === c.a;
    if (ok) right++;
    zopts.querySelectorAll('.quiz__opt').forEach((l, k) => {
      l.classList.toggle('is-right', opts[k] === c.a);
      l.classList.toggle('is-wrong', k === pick && !ok);
      l.querySelector('input').disabled = true;
    });
    const src = document.createElement('a'); src.href = c.src.u; src.rel = 'noopener'; src.textContent = c.src.t;
    znote.replaceChildren(ok ? 'Right. ' : 'Not quite. The answer: ' + c.a + ' ', 'Source: ', src);
    znote.hidden = false;
    zscore.textContent = right + ' right';
    zcheck.hidden = true; znext.hidden = false;
    znext.textContent = at + 1 < qs.length ? 'Next question' : 'See your score';
    znext.focus();
  });
  znext.addEventListener('click', () => {
    if (at + 1 < qs.length) { at++; render(); zq.focus(); return; }
    zcount.textContent = 'Test done';
    zq.textContent = 'You got ' + right + ' of ' + qs.length + '.';
    zopts.replaceChildren();
    znote.replaceChildren(right === qs.length ? 'Every one. Start a new test for ten more.' : 'The cards above hold every answer, with its source.');
    znote.hidden = false; znext.hidden = true; zcheck.hidden = true;
    zq.focus();
  });
  zagain.addEventListener('click', () => { start(); zq.focus(); });
  box.hidden = false;
  start();
})();
