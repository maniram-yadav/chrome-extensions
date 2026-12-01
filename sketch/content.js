// Draws on a transparent full-viewport canvas over the page while the right
// mouse button is held. The canvas ignores pointer events, so the page stays
// fully usable. Strokes are stored in page coordinates so they scroll with it.
(() => {
  const D = globalThis.SketchDraw;
  if (!D) return;

  // After the extension is reloaded/updated, an old copy of this script may
  // still be alive in the tab. Tell it to remove itself before we start.
  const TEARDOWN_EVENT = 'sketch-ext-teardown';
  document.dispatchEvent(new CustomEvent(TEARDOWN_EVENT));

  const MOVE_THRESHOLD = 3; // px before a right-press counts as drawing

  let settings = { ...D.DEFAULTS };
  let canvas = null;
  let ctx = null;
  let dpr = 1;
  let rafId = 0;
  const strokes = [];
  let current = null;
  let suppressNextMenu = false;

  // ---- settings -----------------------------------------------------------

  function safe(fn) {
    try { return fn(); } catch { /* extension context invalidated */ }
  }

  safe(() => chrome.storage.sync.get(D.DEFAULTS, s => { settings = s; }));

  const onStorage = (changes, area) => {
    if (area !== 'sync') return;
    for (const [k, { newValue }] of Object.entries(changes)) {
      if (k in settings) settings[k] = newValue;
    }
    if ('enabled' in changes && !settings.enabled) clearAll();
  };
  safe(() => chrome.storage.onChanged.addListener(onStorage));

  const onMessage = (msg) => {
    if (msg && msg.type === 'sketch:clear') clearAll();
  };
  safe(() => chrome.runtime.onMessage.addListener(onMessage));

  // ---- canvas -------------------------------------------------------------

  function ensureCanvas() {
    if (canvas && canvas.isConnected) return;
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const css = {
      position: 'fixed', top: '0', left: '0', width: '100vw', height: '100vh',
      margin: '0', padding: '0', border: '0', background: 'transparent',
      'pointer-events': 'none', 'z-index': '2147483647', display: 'block'
    };
    for (const [k, v] of Object.entries(css)) canvas.style.setProperty(k, v, 'important');
    (document.body || document.documentElement).appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
  }

  function removeCanvas() {
    if (canvas) canvas.remove();
    canvas = ctx = null;
  }

  function resize() {
    if (!canvas) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    requestRender();
  }

  function requestRender() {
    if (!rafId && canvas) rafId = requestAnimationFrame(render);
  }

  function render() {
    rafId = 0;
    if (!ctx) return;
    const now = performance.now();

    for (let i = strokes.length - 1; i >= 0; i--) {
      if (D.strokeAlpha(strokes[i], now) <= 0) strokes.splice(i, 1);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, -window.scrollX * dpr, -window.scrollY * dpr);
    for (const s of strokes) D.drawStroke(ctx, s, now, dpr);
    if (current && current.moved) D.drawStroke(ctx, current, now, dpr);

    if (!strokes.length && !current) {
      removeCanvas(); // nothing left: get out of the page entirely
      return;
    }
    if (current || strokes.some(D.isAnimated)) requestRender();
  }

  function clearAll() {
    strokes.length = 0;
    current = null;
    if (canvas) requestRender();
  }

  // ---- input --------------------------------------------------------------

  function point(e) {
    return { x: e.pageX, y: e.pageY, t: performance.now() };
  }

  function onMouseDown(e) {
    if (!settings.enabled || e.button !== 2) return;
    if (current) finish();
    suppressNextMenu = false;
    current = {
      shape: settings.shape,
      style: settings.style,
      color: settings.color,
      width: Number(settings.width) || D.DEFAULTS.width,
      duration: Number(settings.duration) || 0,
      shift: e.shiftKey,
      points: [point(e)],
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      end: 0
    };
  }

  function onMouseMove(e) {
    if (!current) return;
    if (!(e.buttons & 2)) { finish(); return; } // released outside the window
    if (!current.moved) {
      if (Math.hypot(e.clientX - current.startX, e.clientY - current.startY) < MOVE_THRESHOLD) return;
      current.moved = true;
      ensureCanvas();
    }
    current.shift = e.shiftKey;
    const p = point(e);
    if (current.shape === 'free') {
      const last = current.points[current.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) >= 1) current.points.push(p);
      else last.t = p.t; // keep the laser tip alive while hovering
    } else {
      current.points[1] = p;
    }
    requestRender();
  }

  function onMouseUp(e) {
    if (!current || e.button !== 2) return;
    suppressNextMenu = current.moved;
    finish();
  }

  function finish() {
    const s = current;
    current = null;
    if (!s || !s.moved) return;
    s.end = performance.now();
    strokes.push(s);
    requestRender();
  }

  // Windows fires `contextmenu` after mouseup: suppress it only if we drew.
  // macOS/Linux fire it on mousedown: suppress while the button is held.
  function onContextMenu(e) {
    if (!settings.enabled) return;
    if (current || suppressNextMenu) {
      e.preventDefault();
      e.stopPropagation();
    }
    suppressNextMenu = false;
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && (strokes.length || current)) clearAll();
  }

  function onBlur() {
    if (current) finish();
  }

  const listeners = [
    [window, 'mousedown', onMouseDown, true],
    [window, 'mousemove', onMouseMove, true],
    [window, 'mouseup', onMouseUp, true],
    [window, 'contextmenu', onContextMenu, true],
    [window, 'keydown', onKeyDown, true],
    [window, 'blur', onBlur, false],
    [window, 'resize', resize, false],
    [window, 'scroll', requestRender, { capture: true, passive: true }]
  ];
  for (const [t, type, fn, opt] of listeners) t.addEventListener(type, fn, opt);

  function teardown() {
    for (const [t, type, fn, opt] of listeners) t.removeEventListener(type, fn, opt);
    document.removeEventListener(TEARDOWN_EVENT, teardown);
    try { chrome.storage.onChanged.removeListener(onStorage); } catch {}
    try { chrome.runtime.onMessage.removeListener(onMessage); } catch {}
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    strokes.length = 0;
    current = null;
    removeCanvas();
  }
  document.addEventListener(TEARDOWN_EVENT, teardown);
})();
