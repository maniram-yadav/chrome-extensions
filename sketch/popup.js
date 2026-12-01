const D = globalThis.SketchDraw;
const $ = id => document.getElementById(id);

const SWATCHES = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#00c7be', '#007aff', '#af52de', '#ff2d55', '#000000', '#ffffff'];

let settings = { ...D.DEFAULTS };

// ---- saving (debounced: storage.sync has a write quota) --------------------

let pending = {};
let saveTimer = 0;
function save(patch, immediate = false) {
  Object.assign(settings, patch);
  Object.assign(pending, patch);
  render();
  clearTimeout(saveTimer);
  const flush = () => { chrome.storage.sync.set(pending); pending = {}; };
  if (immediate) flush(); else saveTimer = setTimeout(flush, 200);
}
window.addEventListener('pagehide', () => {
  if (Object.keys(pending).length) chrome.storage.sync.set(pending);
});

// ---- UI -> settings --------------------------------------------------------

function bindButtons(containerId, key, parse = v => v) {
  $(containerId).addEventListener('click', e => {
    const btn = e.target.closest('button[data-value]');
    if (btn) save({ [key]: parse(btn.dataset.value) }, true);
  });
}

bindButtons('shape', 'shape');
bindButtons('style', 'style');
bindButtons('durationPresets', 'duration', Number);
bindButtons('swatches', 'color');

for (const c of SWATCHES) {
  const b = document.createElement('button');
  b.dataset.value = c;
  b.title = c;
  b.style.background = c;
  $('swatches').appendChild(b);
}

$('enabled').addEventListener('change', e => save({ enabled: e.target.checked }, true));
$('color').addEventListener('input', e => save({ color: e.target.value }));
$('width').addEventListener('input', e => save({ width: Number(e.target.value) }));
$('duration').addEventListener('change', e => {
  const v = Math.max(0, Math.min(3600, Number(e.target.value) || 0));
  save({ duration: v }, true);
});

$('clear').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'sketch:clear' }).catch(() => {});
});

// ---- settings -> UI --------------------------------------------------------

function markActive(containerId, value) {
  for (const b of $(containerId).querySelectorAll('button[data-value]')) {
    b.classList.toggle('active', b.dataset.value === String(value));
  }
}

function render() {
  const s = settings;
  $('enabled').checked = s.enabled;
  $('stateText').textContent = s.enabled ? 'Hold the right mouse button and drag' : 'Drawing is off';
  $('stateText').classList.toggle('off', !s.enabled);
  $('controls').classList.toggle('disabled', !s.enabled);

  markActive('shape', s.shape);
  markActive('style', s.style);
  markActive('swatches', s.color.toLowerCase());
  markActive('durationPresets', s.duration);

  if ($('color').value.toLowerCase() !== s.color.toLowerCase()) $('color').value = s.color;
  $('width').value = s.width;
  $('widthValue').textContent = `${s.width}px`;
  if (document.activeElement !== $('duration')) $('duration').value = s.duration;
  $('durationValue').textContent = Number(s.duration) > 0 ? `${s.duration}s, then fades` : 'until cleared';

  drawPreview();
}

// ---- live preview ----------------------------------------------------------

function drawPreview() {
  const c = $('preview');
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 352, h = c.clientHeight || 70;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const now = performance.now();
  const pad = 24;
  let points;
  if (settings.shape === 'free') {
    const n = 60;
    points = Array.from({ length: n }, (_, i) => {
      const f = i / (n - 1);
      return {
        x: pad + f * (w - pad * 2),
        y: h / 2 + Math.sin(f * Math.PI * 3) * (h / 2 - pad / 1.5),
        // older points first, so the laser preview shows its fading tail
        t: now - (1 - f) * D.LASER_TRAIL_MS * 0.95
      };
    });
  } else {
    const ww = settings.shape === 'rect' || settings.shape === 'ellipse' ? 130 : w - pad * 2;
    const x0 = (w - ww) / 2;
    points = [{ x: x0, y: h - 16, t: now }, { x: x0 + ww, y: 16, t: now }];
  }

  D.drawStroke(ctx, {
    shape: settings.shape,
    style: settings.style,
    color: settings.color,
    width: Math.min(Number(settings.width), 20),
    duration: 0,
    points,
    end: now
  }, now, dpr);
}

// ---- init ------------------------------------------------------------------

chrome.storage.sync.get(D.DEFAULTS, s => { settings = s; render(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'sync') return;
  for (const [k, { newValue }] of Object.entries(changes)) {
    if (!(k in pending)) settings[k] = newValue; // don't clobber an unsaved edit
  }
  render();
});
