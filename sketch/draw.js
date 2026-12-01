// Shared drawing code. Loaded by the content script, the popup (for the live
// preview) and the service worker (for DEFAULTS only), so nothing at the top
// level may touch the DOM.
(() => {
  const DEFAULTS = {
    enabled: true,
    color: '#ff3b30',
    width: 4,          // px
    style: 'solid',    // solid | dashed | dotted | glow | highlighter | rainbow | laser
    shape: 'free',     // free | line | arrow | rect | ellipse
    duration: 5        // seconds a finished stroke stays; 0 = forever
  };

  const STYLES = ['solid', 'dashed', 'dotted', 'glow', 'highlighter', 'rainbow', 'laser'];
  const SHAPES = ['free', 'line', 'arrow', 'rect', 'ellipse'];

  const LASER_TRAIL_MS = 700;   // how long each laser point lives
  const MAX_FADE_MS = 800;      // strokes fade out over (at most) this long

  // ---- geometry -----------------------------------------------------------

  // End point of a two-point shape. With Shift held, lines snap to 45° and
  // rectangles/ellipses become squares/circles.
  function endPoint(s) {
    const a = s.points[0];
    const b = s.points[s.points.length - 1];
    if (!s.shift) return b;
    const dx = b.x - a.x, dy = b.y - a.y;
    if (s.shape === 'line' || s.shape === 'arrow') {
      const len = Math.hypot(dx, dy);
      const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len };
    }
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return { x: a.x + Math.sign(dx || 1) * size, y: a.y + Math.sign(dy || 1) * size };
  }

  function bounds(s) {
    let pts = s.points;
    if (s.shape !== 'free') pts = [pts[0], endPoint(s)];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  function traceBody(ctx, s) {
    const p = s.points;
    const a = p[0];
    ctx.beginPath();
    if (s.shape === 'free') {
      ctx.moveTo(a.x, a.y);
      if (p.length < 3) {
        for (let i = 1; i < p.length; i++) ctx.lineTo(p[i].x, p[i].y);
        if (p.length === 1) ctx.lineTo(a.x + 0.01, a.y);
      } else {
        // Smooth curve through the midpoints of consecutive points.
        for (let i = 1; i < p.length - 1; i++) {
          const mx = (p[i].x + p[i + 1].x) / 2;
          const my = (p[i].y + p[i + 1].y) / 2;
          ctx.quadraticCurveTo(p[i].x, p[i].y, mx, my);
        }
        const last = p[p.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      return;
    }
    const b = endPoint(s);
    switch (s.shape) {
      case 'line':
      case 'arrow':
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        break;
      case 'rect':
        ctx.rect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
        break;
      case 'ellipse':
        ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2,
          Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
        break;
    }
  }

  function traceArrowHead(ctx, s) {
    const a = s.points[0];
    const b = endPoint(s);
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.max(12, s.width * 3.5);
    ctx.beginPath();
    ctx.moveTo(b.x - Math.cos(ang - 0.45) * len, b.y - Math.sin(ang - 0.45) * len);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang + 0.45) * len, b.y - Math.sin(ang + 0.45) * len);
  }

  // ---- lifetime -----------------------------------------------------------

  const isLaserTrail = s => s.style === 'laser' && s.shape === 'free';

  // 0..1 opacity of a stroke at time `now` (performance.now() ms).
  function strokeAlpha(s, now) {
    if (isLaserTrail(s)) {
      const last = s.points[s.points.length - 1];
      return now - last.t < LASER_TRAIL_MS ? 1 : (s.end ? 0 : 1);
    }
    if (!s.end || s.duration <= 0) return 1;
    const life = s.duration * 1000;
    const age = now - s.end;
    if (age >= life) return 0;
    const fade = Math.min(MAX_FADE_MS, life * 0.4);
    return age < life - fade ? 1 : (life - age) / fade;
  }

  // True when the stroke changes over time and the canvas must keep animating.
  const isAnimated = s => !s.end || isLaserTrail(s) || s.duration > 0;

  // ---- rendering ----------------------------------------------------------

  function rainbowGradient(ctx, s) {
    const b = bounds(s);
    const g = ctx.createLinearGradient(b.minX, b.minY, b.maxX + 1, b.maxY + 1);
    for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, `hsl(${i * 60}, 95%, 55%)`);
    return g;
  }

  function strokeShape(ctx, s) {
    traceBody(ctx, s);
    ctx.stroke();
    if (s.shape === 'arrow') {
      ctx.save();
      ctx.setLineDash([]);
      traceArrowHead(ctx, s);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawLaser(ctx, s, now, dpr) {
    const p = s.points;
    ctx.shadowColor = s.color;
    ctx.shadowBlur = (s.width * 2 + 8) * dpr;
    for (let i = 1; i < p.length; i++) {
      const life = 1 - (now - p[i].t) / LASER_TRAIL_MS;
      if (life <= 0) continue;
      ctx.globalAlpha = life;
      ctx.lineWidth = Math.max(1, s.width * (0.35 + 0.65 * life));
      ctx.strokeStyle = s.color;
      ctx.beginPath();
      ctx.moveTo(p[i - 1].x, p[i - 1].y);
      ctx.lineTo(p[i].x, p[i].y);
      ctx.stroke();
    }
    // bright core at the pointer tip
    const tip = p[p.length - 1];
    if (now - tip.t < LASER_TRAIL_MS) {
      ctx.globalAlpha = 1 - (now - tip.t) / LASER_TRAIL_MS;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, Math.max(1.5, s.width * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Draws one stroke. The caller sets the transform (page -> canvas pixels).
  function drawStroke(ctx, s, now, dpr = 1) {
    const alpha = strokeAlpha(s, now);
    if (alpha <= 0) return;
    const w = s.width;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = w;
    ctx.strokeStyle = s.color;
    ctx.globalAlpha = alpha;

    switch (s.style) {
      case 'dashed':
        ctx.setLineDash([w * 2.5, w * 3]);
        strokeShape(ctx, s);
        break;
      case 'dotted':
        ctx.setLineDash([0.001, w * 2.2]);
        strokeShape(ctx, s);
        break;
      case 'glow':
        ctx.shadowColor = s.color;
        ctx.shadowBlur = (w * 2 + 8) * dpr;
        strokeShape(ctx, s);
        ctx.shadowBlur = w * dpr;
        ctx.lineWidth = Math.max(1, w * 0.4);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        strokeShape(ctx, s);
        break;
      case 'highlighter':
        ctx.globalAlpha = alpha * 0.35;
        ctx.lineWidth = w * 3;
        ctx.lineCap = 'square';
        strokeShape(ctx, s);
        break;
      case 'rainbow':
        ctx.strokeStyle = rainbowGradient(ctx, s);
        strokeShape(ctx, s);
        break;
      case 'laser':
        if (isLaserTrail(s)) {
          drawLaser(ctx, s, now, dpr);
        } else {
          ctx.shadowColor = s.color;
          ctx.shadowBlur = (w * 2 + 8) * dpr;
          strokeShape(ctx, s);
        }
        break;
      default:
        strokeShape(ctx, s);
    }
    ctx.restore();
  }

  globalThis.SketchDraw = {
    DEFAULTS, STYLES, SHAPES, LASER_TRAIL_MS,
    strokeAlpha, isAnimated, drawStroke
  };
})();
