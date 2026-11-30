/* The 3D map: US states extruded from the Albers projection us-atlas ships, the city
   pins kept as real links laid over the canvas. Draws only when something changes.
   Without WebGL (or without script) the flat map and its links stay in place. */
(() => {
  const frame = document.querySelector('[data-map]');
  if (!frame) return;
  const panel = document.querySelector('[data-panel]');
  const pinEls = [...frame.querySelectorAll('.pin')];
  const byId = Object.fromEntries(pinEls.map((a) => [a.dataset.id, a]));
  let cities = null;

  // ---- the panel beside the map ----
  function fill(id) {
    if (!panel || !cities || !cities[id]) return;
    const c = cities[id];
    pinEls.forEach((a) => a.classList.toggle('is-active', a.dataset.id === id));
    panel.querySelector('[data-p="city"]').textContent = c.name + ', ' + c.state;
    panel.querySelector('[data-p="risk"]').textContent = c.riskLabel;
    panel.querySelector('[data-p="label"]').textContent = c.clock.label;
    panel.querySelector('[data-p="means"]').textContent = c.clock.means;
    const go = panel.querySelector('[data-p="go"]'); go.href = '/city/' + c.slug; go.textContent = 'Open the ' + c.short + ' clock';
    const el = panel.querySelector('[data-clock]');
    const keep = ['clock', 'labelFor', 'next'];
    Object.keys(el.dataset).forEach((key) => { if (!keep.includes(key)) delete el.dataset[key]; });
    const k = c.clock;
    el.dataset.mode = k.mode;
    if (k.at) el.dataset.at = k.at;
    if (k.after) el.dataset.after = k.after;
    if (k.mode === 'rate') { el.dataset.per = k.per; el.dataset.tz = '-6'; el.dataset.unit = k.unit; }
    const nextLine = panel.querySelector('[data-p="nextline"]');
    if (nextLine) nextLine.hidden = k.mode !== 'rate';
    el._p = null; el._wired = false;
    if (window.GWC) window.GWC.update(el, Date.now());
  }
  fetch('/data/cities.json').then((r) => r.json()).then((list) => {
    cities = Object.fromEntries(list.map((c) => [c.slug, c]));
  }).catch(() => {});
  pinEls.forEach((a) => {
    a.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') fill(a.dataset.id); });
    a.addEventListener('focus', () => fill(a.dataset.id));
  });

  // ---- WebGL ----
  const T = window.THREE;
  function hasGL() { try { const c = document.createElement('canvas'); return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl'))); } catch (e) { return false; } }
  if (!T || !T.OrbitControls || !hasGL()) return;

  fetch('/data/geo.json').then((r) => r.json()).then(build).catch(() => {});

  function build(G) {
    // token colours, converted to sRGB through a 2D canvas so oklch() works
    const probe = document.createElement('i'); probe.style.display = 'none'; document.body.append(probe);
    const cx = document.createElement('canvas').getContext('2d');
    const col = (v) => { probe.style.color = 'var(' + v + ')'; cx.fillStyle = 'rgb(128,128,128)'; cx.fillStyle = getComputedStyle(probe).color; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return new T.Color(d[0] / 255, d[1] / 255, d[2] / 255); };

    let renderer;
    try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const cv = renderer.domElement; cv.className = 'map__canvas'; cv.setAttribute('aria-hidden', 'true');
    frame.prepend(cv);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(30, 1, 0.1, 100);
    const coarse = matchMedia('(pointer: coarse)').matches;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const controls = new T.OrbitControls(camera, cv);
    Object.assign(controls, { enableDamping: !still, dampingFactor: 0.09, enablePan: false, enableZoom: false, rotateSpeed: 0.55,
      minPolarAngle: 0.15, maxPolarAngle: 1.05, minAzimuthAngle: -0.6, maxAzimuthAngle: 0.6 });
    controls.enabled = !coarse;
    controls.target.set(-0.2, 0, 0.25);

    scene.add(new T.AmbientLight(0xffffff, 0.72));
    const sun = new T.DirectionalLight(0xffffff, 0.42); sun.position.set(-4, 10, 7); scene.add(sun);

    const S = 10 / 975, D = 0.09, H = 0.55;
    const topMat = new T.MeshBasicMaterial({ color: col('--color-sheet') });
    const sideMat = new T.MeshLambertMaterial({ color: col('--color-paper-3') });
    const edgeMat = new T.LineBasicMaterial({ color: col('--color-muted') });
    const stalkMat = new T.LineBasicMaterial({ color: col('--color-ink') });
    const land = new T.Group(); land.rotation.x = -Math.PI / 2; scene.add(land);
    const P = (x, y) => new T.Vector2((x - 487.5) * S, -(y - 305) * S);
    const seg = [];
    for (const st of G.states) {
      const shapes = [];
      for (const poly of st.p) {
        const rings = poly.map((r) => { const a = []; for (let i = 0; i < r.length; i += 2) a.push(P(r[i], r[i + 1])); return a; });
        const sh = new T.Shape(rings[0]);
        for (let k = 1; k < rings.length; k++) sh.holes.push(new T.Path(rings[k]));
        shapes.push(sh);
        for (const a of rings) for (let i = 0; i < a.length; i++) { const p = a[i], q = a[(i + 1) % a.length]; seg.push(p.x, p.y, D + 0.001, q.x, q.y, D + 0.001); }
      }
      land.add(new T.Mesh(new T.ExtrudeGeometry(shapes, { depth: D, bevelEnabled: false }), [topMat, sideMat]));
    }
    const eg = new T.BufferGeometry(); eg.setAttribute('position', new T.Float32BufferAttribute(seg, 3));
    land.add(new T.LineSegments(eg, edgeMat));

    const tops = {}; const st = [];
    for (const c of G.cities) {
      const x = (c.x - 487.5) * S, z = (c.y - 305) * S;
      st.push(x, D, z, x, D + H, z);
      tops[c.id] = new T.Vector3(x, D + H, z);
    }
    const sg = new T.BufferGeometry(); sg.setAttribute('position', new T.Float32BufferAttribute(st, 3));
    scene.add(new T.LineSegments(sg, stalkMat));

    const dir = new T.Vector3(0, 0.78, 0.63).normalize();
    let w = 0, h = 0;
    function fit() {
      w = frame.clientWidth; h = frame.clientHeight; if (!w || !h) return;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
      const dist = Math.max(11.6, 18.2 / camera.aspect);
      camera.position.copy(controls.target).addScaledVector(dir, dist);
      controls.update(); draw();
    }
    const v = new T.Vector3();
    function place() {
      for (const id in tops) {
        const a = byId[id]; if (!a) continue;
        v.copy(tops[id]).project(camera);
        a.style.setProperty('--px', ((v.x + 1) / 2 * w).toFixed(1) + 'px');
        a.style.setProperty('--py', ((1 - v.y) / 2 * h).toFixed(1) + 'px');
      }
    }
    function draw() { renderer.render(scene, camera); place(); }
    let raf = 0, until = 0;
    function loop(now) { controls.update(); draw(); raf = now < until ? requestAnimationFrame(loop) : 0; }
    function kick(ms) { until = performance.now() + ms; if (!raf) raf = requestAnimationFrame(loop); }
    controls.addEventListener('start', () => kick(60000));
    controls.addEventListener('end', () => kick(still ? 0 : 900));
    controls.addEventListener('change', () => { if (!raf) draw(); });
    new ResizeObserver(fit).observe(frame);
    frame.classList.add('is-3d');
    fit();
    const hint = document.querySelector('[data-map-hint]'); if (hint && !coarse) hint.hidden = false;
  }
})();
