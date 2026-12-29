/* =========================================================
   烬天门 · Ember Gate — pixel art renderer
   Canvas 480 × 270. Everything is drawn procedurally:
   dithered dawn sky, layered cloud sea, patinated bronze
   Southern Heavenly Gate, and two hand-built pixel actors.
   ========================================================= */
(function () {
  'use strict';

  const W = 480, H = 270, FLOOR_Y = 232, WORLD_W = 720;
  const TAU = Math.PI * 2;
  const BAYER4 = [
    [0, 8, 2, 10],
    [12, 4, 14, 6],
    [3, 11, 1, 9],
    [15, 7, 13, 5]
  ];

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function rad(d) { return d * Math.PI / 180; }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
  function easeInOutQuad(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function easeInCubic(t) { return t * t * t; }

  function mk(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function rng(seed) {
    let s = seed >>> 0;
    return function () {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }
  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function lum(c) { return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]; }
  function px(g, x, y, w, h, col) {
    g.fillStyle = col;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function poly(g, pts, fill, stroke, lw) {
    g.beginPath();
    for (let i = 0; i < pts.length; i++) {
      if (i === 0) g.moveTo(pts[i][0], pts[i][1]);
      else g.lineTo(pts[i][0], pts[i][1]);
    }
    g.closePath();
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw || 1; g.stroke(); }
  }
  function ell(g, x, y, rx, ry, col) {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, TAU);
    g.fill();
  }
  function limb(g, x1, y1, x2, y2, w, col) {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }
  function glow(ctx, x, y, r, color, alpha) {
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha *= alpha == null ? 1 : alpha;
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /* Quantize a rendered canvas to an ordered palette with 4×4 Bayer dithering. */
  function quantizeCanvas(c, paletteHex) {
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    const pal = paletteHex.map(hexToRgb).sort((a, b) => lum(a) - lum(b));
    const n = pal.length;
    const minL = lum(pal[0]), maxL = lum(pal[n - 1]);
    const range = Math.max(1, maxL - minL);
    for (let y = 0; y < c.height; y++) {
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const a = d[i + 3];
        if (a < 96) { d[i + 3] = 0; continue; }
        const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        let t = clamp((l - minL) / range, 0, 1) * (n - 1);
        let idx = Math.floor(t);
        const frac = t - idx;
        const threshold = (BAYER4[y & 3][x & 3] + 0.5) / 16;
        if (frac > threshold) idx++;
        idx = clamp(idx, 0, n - 1);
        d[i] = pal[idx][0]; d[i + 1] = pal[idx][1]; d[i + 2] = pal[idx][2];
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  }

  /* =========================================================
     BACKGROUND BUILDERS
     ========================================================= */
  const SKY_STOPS = [
    [0.00, [5, 12, 24]],
    [0.18, [8, 25, 41]],
    [0.36, [15, 48, 65]],
    [0.50, [28, 77, 90]],
    [0.60, [61, 114, 120]],
    [0.68, [126, 152, 144]],
    [0.75, [200, 181, 149]],
    [0.81, [231, 168, 126]],
    [0.88, [90, 127, 133]],
    [1.00, [34, 72, 91]]
  ];

  function buildSky() {
    const c = mk(W, H);
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const d = img.data;
    const levels = 18;
    for (let y = 0; y < H; y++) {
      const t = y / (H - 1);
      let si = 0;
      while (si < SKY_STOPS.length - 2 && t > SKY_STOPS[si + 1][0]) si++;
      const s0 = SKY_STOPS[si], s1 = SKY_STOPS[si + 1];
      const local = clamp((t - s0[0]) / (s1[0] - s0[0]), 0, 1);
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const b = (BAYER4[y & 3][x & 3] + 0.5) / 16 - 0.5;
        const q = clamp(Math.round((local * (levels - 1)) + b), 0, levels - 1) / (levels - 1);
        d[i] = Math.round(lerp(s0[1][0], s1[1][0], q));
        d[i + 1] = Math.round(lerp(s0[1][1], s1[1][1], q));
        d[i + 2] = Math.round(lerp(s0[1][2], s1[1][2], q));
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);

    // Soft band of galactic light.
    g.save();
    g.globalCompositeOperation = 'lighter';
    const band = g.createLinearGradient(260, 0, 120, 150);
    band.addColorStop(0, 'rgba(80,140,150,0)');
    band.addColorStop(0.45, 'rgba(102,166,166,0.10)');
    band.addColorStop(0.55, 'rgba(142,190,176,0.07)');
    band.addColorStop(1, 'rgba(80,140,150,0)');
    g.fillStyle = band;
    g.beginPath();
    g.moveTo(210, 0); g.lineTo(360, 0); g.lineTo(200, 145); g.lineTo(30, 145);
    g.closePath(); g.fill();
    g.restore();

    // Stars (fixed seed so they do not flicker).
    const rand = rng(9173);
    for (let i = 0; i < 120; i++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * 138);
      const fade = 1 - y / 150;
      const a = (0.22 + rand() * 0.68) * fade;
      g.fillStyle = rand() > 0.8 ? 'rgba(255,232,188,' + a + ')' : 'rgba(206,233,236,' + a + ')';
      g.fillRect(x, y, rand() > 0.9 ? 2 : 1, 1);
    }
    // a few cross-shaped bright stars
    [[58, 30], [184, 22], [318, 34], [368, 18], [446, 70]].forEach(([x, y]) => {
      g.fillStyle = 'rgba(236,244,234,.78)';
      g.fillRect(x - 2, y, 5, 1);
      g.fillRect(x, y - 2, 1, 5);
      g.fillStyle = 'rgba(255,226,178,.9)';
      g.fillRect(x, y, 1, 1);
    });
    return c;
  }

  function buildMoon() {
    const c = mk(110, 110);
    const g = c.getContext('2d');
    const cx = 55, cy = 55;
    // halo
    const halo = g.createRadialGradient(cx, cy, 14, cx, cy, 52);
    halo.addColorStop(0, 'rgba(246,224,183,.34)');
    halo.addColorStop(0.35, 'rgba(214,214,184,.13)');
    halo.addColorStop(1, 'rgba(180,210,200,0)');
    g.fillStyle = halo;
    g.beginPath(); g.arc(cx, cy, 54, 0, TAU); g.fill();
    // crescent
    g.fillStyle = '#f6e5bd';
    g.beginPath(); g.arc(cx, cy, 16, 0, TAU); g.fill();
    g.fillStyle = '#d6c49e';
    g.beginPath(); g.arc(cx - 5, cy - 3, 2.2, 0, TAU); g.fill();
    g.beginPath(); g.arc(cx + 2, cy + 7, 1.4, 0, TAU); g.fill();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath(); g.arc(cx - 8, cy - 4, 14.5, 0, TAU); g.fill();
    return c;
  }

  function buildMountains() {
    const c = mk(W, 72);
    const g = c.getContext('2d');
    const c1 = '#184350', c2 = '#205460', c3 = '#2c6b70';
    function peak(cx, base, w, h, flip) {
      const pts = [
        [cx - w / 2, base], [cx - w * 0.34, base - h * 0.38], [cx - w * 0.24, base - h * 0.48],
        [cx - w * 0.16, base - h * 0.74], [cx - w * 0.08, base - h * 0.86], [cx - w * 0.02, base - h],
        [cx + w * 0.05, base - h * 0.89], [cx + w * 0.09, base - h * 0.71], [cx + w * 0.17, base - h * 0.62],
        [cx + w * 0.22, base - h * 0.4], [cx + w * 0.36, base - h * 0.3], [cx + w / 2, base]
      ];
      poly(g, pts, flip ? c1 : c2);
      poly(g, [[cx - w * 0.02, base - h], [cx + w * 0.05, base - h * 0.89], [cx + w * 0.09, base - h * 0.71], [cx + w * 0.02, base - h * 0.6], [cx - w * 0.04, base - h * 0.66], [cx - w * 0.06, base - h * 0.82]], c3);
      // pine silhouettes
      for (let i = 0; i < 3; i++) {
        const tx = cx - w * 0.18 + i * w * 0.14;
        const ty = base - h * 0.55 - i * 2;
        px(g, tx, ty, 1, 4, c1);
        px(g, tx - 1, ty + 1, 3, 1, c1);
        px(g, tx - 2, ty + 2, 5, 1, c1);
      }
    }
    peak(58, 68, 94, 52, false);
    peak(18, 70, 60, 34, true);
    peak(430, 68, 100, 56, true);
    peak(468, 70, 58, 38, false);
    peak(348, 71, 42, 22, true);
    // tiny distant pavilion on the right island
    px(g, 423, 21, 1, 8, '#173e4a'); px(g, 426, 22, 1, 7, '#173e4a');
    poly(g, [[419, 21], [426, 16], [433, 21]], '#2f6b70');
    px(g, 425, 19, 2, 2, '#ffcf8a');
    // mist fade over the feet
    const grd = g.createLinearGradient(0, 44, 0, 72);
    grd.addColorStop(0, 'rgba(178,186,160,0)');
    grd.addColorStop(1, 'rgba(178,186,160,0.55)');
    g.fillStyle = grd;
    g.fillRect(0, 44, W, 28);
    return c;
  }

  function drawPuff(g, x, y, r, pal) {
    ell(g, x, y + r * 0.24, r * 1.24, r * 0.82, pal[0]);
    ell(g, x, y, r * 1.03, r * 0.74, pal[1]);
    ell(g, x - r * 0.16, y - r * 0.18, r * 0.77, r * 0.52, pal[2]);
    ell(g, x - r * 0.3, y - r * 0.38, r * 0.45, r * 0.27, pal[3]);
    // secondary crown
    ell(g, x + r * 0.52, y + r * 0.08, r * 0.5, r * 0.42, pal[0]);
    ell(g, x + r * 0.5, y - r * 0.02, r * 0.4, r * 0.3, pal[1]);
    ell(g, x + r * 0.46, y - r * 0.1, r * 0.26, r * 0.18, pal[2]);
    // pixel streaks of light along the top
    g.fillStyle = pal[3];
    g.fillRect(Math.round(x - r * 0.6), Math.round(y - r * 0.33), Math.max(2, Math.round(r * 0.3)), 1);
    g.fillStyle = pal[2];
    g.fillRect(Math.round(x + r * 0.1), Math.round(y - r * 0.62), Math.max(2, Math.round(r * 0.22)), 1);
  }

  function buildCloudTile(w, h, baseY, palette, seed, blobs, rmin, rmax) {
    const c = mk(w, h);
    const g = c.getContext('2d');
    const rand = rng(seed);
    const specs = [];
    for (let i = 0; i < blobs; i++) {
      const big = rand() > 0.62 ? 1.22 : 1;
      specs.push({
        x: rand() * w,
        r: (rmin + rand() * (rmax - rmin)) * big,
        lift: rand()
      });
    }
    specs.sort((a, b) => a.r - b.r);
    // Base shadow so the bank has a solid body.
    g.fillStyle = palette[0];
    g.fillRect(0, baseY + 4, w, h - baseY - 4);
    for (let copy = -1; copy <= 1; copy++) {
      for (let i = 0; i < specs.length; i++) {
        const s = specs[i];
        const y = baseY - s.r * 0.10 - s.lift * h * 0.17;
        drawPuff(g, s.x + copy * w, y, s.r, palette);
      }
    }
    // Unify the lower bank and add drifting streaks.
    for (let band = 0; band < 3; band++) {
      g.fillStyle = palette[band === 0 ? 0 : band === 1 ? 0 : 0];
      g.fillRect(0, baseY + 8 + band * 6, w, h);
    }
    g.fillStyle = palette[1];
    for (let i = 0; i < 26; i++) {
      const x = rand() * w, y = baseY + 12 + rand() * (h - baseY - 16);
      g.globalAlpha = 0.5 + rand() * 0.35;
      g.fillRect(Math.round(x), Math.round(y), 8 + Math.round(rand() * 28), 2);
    }
    g.globalAlpha = 1;
    g.fillStyle = palette[2];
    for (let i = 0; i < 12; i++) {
      const x = rand() * w, y = baseY + 10 + rand() * (h - baseY - 20);
      g.fillRect(Math.round(x), Math.round(y), 4 + Math.round(rand() * 12), 1);
    }
    quantizeCanvas(c, palette);
    return c;
  }

  /* ---------------------------------------------------------- Southern Heavenly Gate */
  function drawCloudSpiral(g, x, y, r, col, lw) {
    g.save();
    g.strokeStyle = col;
    g.lineWidth = lw || 1.2;
    g.lineCap = 'round';
    g.beginPath();
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const a = t * Math.PI * 2.25 - 0.2;
      const rr = r * (1 - t * 0.82);
      const px0 = x + Math.cos(a) * rr;
      const py0 = y + Math.sin(a) * rr * 0.82;
      if (i === 0) g.moveTo(px0, py0); else g.lineTo(px0, py0);
    }
    g.stroke();
    g.restore();
  }

  function drawRoof(g, cx, ridgeY, eaveY, ridgeHalf, eaveHalf, opt) {
    const o = opt || {};
    const gold = '#c9a45d', goldHi = '#f1d48f', goldSh = '#7a5a31';
    const roofDark = '#0e2e39', roofBase = '#184752', roofLit = '#2a6c70', roofEdge = '#6ac0b2';
    const h = eaveY - ridgeY;
    // underside shadow
    poly(g, [
      [cx - eaveHalf + 4, eaveY + 3], [cx + eaveHalf - 4, eaveY + 3],
      [cx + ridgeHalf, ridgeY + 4], [cx - ridgeHalf, ridgeY + 4]
    ], '#071b23');
    // main curved roof silhouette with upturned eaves
    const shape = [
      [cx - ridgeHalf, ridgeY],
      [cx - ridgeHalf - 5, ridgeY + 4],
      [cx - eaveHalf * 0.66, ridgeY + h * 0.58],
      [cx - eaveHalf * 0.9, eaveY - 5],
      [cx - eaveHalf, eaveY - 10],
      [cx - eaveHalf + 5, eaveY + 1],
      [cx - eaveHalf * 0.55, eaveY + 2],
      [cx, eaveY + 2.5],
      [cx + eaveHalf * 0.55, eaveY + 2],
      [cx + eaveHalf - 5, eaveY + 1],
      [cx + eaveHalf, eaveY - 10],
      [cx + eaveHalf * 0.9, eaveY - 5],
      [cx + eaveHalf * 0.66, ridgeY + h * 0.58],
      [cx + ridgeHalf + 5, ridgeY + 4],
      [cx + ridgeHalf, ridgeY]
    ];
    poly(g, shape, roofBase);
    // lit upper field, left side
    poly(g, [
      [cx - ridgeHalf, ridgeY], [cx + ridgeHalf, ridgeY],
      [cx + eaveHalf * 0.7, ridgeY + h * 0.55], [cx + eaveHalf * 0.45, eaveY - 1],
      [cx - eaveHalf * 0.45, eaveY - 1], [cx - eaveHalf * 0.7, ridgeY + h * 0.55]
    ], roofLit);
    // tile ribs
    const ribs = o.ribs || 15;
    g.save();
    g.beginPath();
    shape.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    g.closePath();
    g.clip();
    for (let i = 0; i <= ribs; i++) {
      const t = i / ribs;
      const xt = cx - ridgeHalf + t * ridgeHalf * 2;
      const xb = cx - eaveHalf + t * eaveHalf * 2;
      const xm = cx + (xb - cx) * 0.68;
      g.strokeStyle = 'rgba(9,36,45,.62)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(xt, ridgeY);
      g.quadraticCurveTo(xm, ridgeY + h * 0.52, xb, eaveY + 2);
      g.stroke();
      g.strokeStyle = i % 2 === 0 ? 'rgba(101,190,177,.5)' : 'rgba(217,188,124,.3)';
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(xt + 1.5, ridgeY + 1);
      g.quadraticCurveTo(xm + 1.5, ridgeY + h * 0.52, xb + 1.5, eaveY + 1);
      g.stroke();
    }
    // horizontal tile courses
    for (let k = 1; k <= 3; k++) {
      const yy = ridgeY + h * (k / 4);
      g.strokeStyle = 'rgba(7,29,37,.36)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(cx - ridgeHalf - 40, yy + 2);
      g.quadraticCurveTo(cx, yy + 6, cx + ridgeHalf + 40, yy + 2);
      g.stroke();
      g.strokeStyle = 'rgba(125,207,193,.2)';
      g.beginPath();
      g.moveTo(cx - ridgeHalf - 40, yy + 3.4);
      g.quadraticCurveTo(cx, yy + 7.4, cx + ridgeHalf + 40, yy + 3.4);
      g.stroke();
    }
    g.restore();
    // eave lip
    g.strokeStyle = roofDark;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx - eaveHalf, eaveY - 10);
    g.quadraticCurveTo(cx - eaveHalf + 10, eaveY + 3, cx, eaveY + 3);
    g.quadraticCurveTo(cx + eaveHalf - 10, eaveY + 3, cx + eaveHalf, eaveY - 10);
    g.stroke();
    g.strokeStyle = roofEdge;
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(cx - eaveHalf, eaveY - 10);
    g.quadraticCurveTo(cx - eaveHalf + 10, eaveY + 2, cx, eaveY + 2);
    g.quadraticCurveTo(cx + eaveHalf - 10, eaveY + 2, cx + eaveHalf, eaveY - 10);
    g.stroke();
    // rafter dots below eave
    for (let x = cx - eaveHalf + 14; x <= cx + eaveHalf - 14; x += 9) {
      px(g, x, eaveY + 2, 3, 2, '#b7965a');
      px(g, x + 1, eaveY + 2, 1, 1, goldHi);
    }
    // ridge beam
    px(g, cx - ridgeHalf - 5, ridgeY - 3, ridgeHalf * 2 + 10, 4, '#3a2d1c');
    px(g, cx - ridgeHalf - 4, ridgeY - 3, ridgeHalf * 2 + 8, 2, gold);
    px(g, cx - ridgeHalf - 3, ridgeY - 3, ridgeHalf * 2 + 6, 1, goldHi);
    // ridge-end ornaments (chiwen)
    drawChiwen(g, cx - ridgeHalf - 3, ridgeY - 2, -1);
    drawChiwen(g, cx + ridgeHalf + 3, ridgeY - 2, 1);
    // center jewel on top ridge
    if (o.jewel) {
      px(g, cx - 2, ridgeY - 9, 4, 7, '#b48f52');
      ell(g, cx, ridgeY - 10, 4.5, 4, '#f0cf86');
      ell(g, cx, ridgeY - 10, 2.2, 2, '#8ef1e0');
      px(g, cx - 1, ridgeY - 11, 1, 1, '#ffffff');
      px(g, cx - 7, ridgeY - 5, 14, 3, '#b48f52');
    }
  }

  function drawChiwen(g, x, y, side) {
    g.save();
    g.translate(x, y);
    g.scale(side, 1);
    poly(g, [[0, 0], [-5, -3], [-8, -9], [-7, -15], [-2, -17], [2, -13], [0, -10], [3, -6], [5, 0]], '#b38d50');
    poly(g, [[0, 0], [-4, -4], [-6, -9], [-5, -13], [-2, -14], [0, -12], [-2, -9], [2, -5], [3, 0]], '#ecd08d');
    px(g, -3, -12, 2, 2, '#2f7d77');
    poly(g, [[-8, -12], [-13, -16], [-11, -10], [-6, -7]], '#7d6238');
    g.restore();
  }

  function buildGate() {
    const c = mk(300, 208);
    const g = c.getContext('2d');
    const cx = 150, baseY = 200;
    const rand = rng(4491);
    const C = {
      ink: '#071a22', deep: '#0b2a34', dark: '#123944', jade: '#1e5a5f', mid: '#2e7b78',
      lit: '#58b3a4', hi: '#a5e2cf', patina: '#52b9ae', gold: '#c7a25b', goldHi: '#f0d28d',
      goldSh: '#77582e', wood: '#5c3d27', red: '#a83e2e', redDark: '#6e231f'
    };
    const y0 = baseY - 200; // local base at 200

    // ---------- sacred halo behind the gate
    g.save();
    g.translate(cx, 106);
    const hg = g.createRadialGradient(0, 0, 20, 0, 0, 72);
    hg.addColorStop(0, 'rgba(129,228,211,.20)');
    hg.addColorStop(0.55, 'rgba(80,173,166,.08)');
    hg.addColorStop(1, 'rgba(60,140,145,0)');
    g.fillStyle = hg;
    g.beginPath(); g.arc(0, 0, 72, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(238,207,147,.38)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(0, 0, 58, 0, TAU); g.stroke();
    g.strokeStyle = 'rgba(122,212,200,.34)';
    g.setLineDash([2, 5]);
    g.beginPath(); g.arc(0, 0, 63, 0, TAU); g.stroke();
    g.setLineDash([]);
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * TAU;
      px(g, Math.cos(a) * 58, Math.sin(a) * 58, 2, 2, i % 3 === 0 ? C.goldHi : C.patina);
    }
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * TAU + 0.3;
      drawCloudSpiral(g, Math.cos(a) * 36, Math.sin(a) * 36, 5, 'rgba(199,162,91,.4)', 1);
    }
    g.restore();

    // ---------- stepped stone platform
    px(g, 44, 190, 212, 10, '#0e2d37');
    px(g, 50, 186, 200, 6, '#184650');
    px(g, 50, 186, 200, 1, '#6fc1b0');
    px(g, 50, 191, 200, 1, '#0a1f28');
    px(g, 60, 182, 180, 5, '#1d5158');
    px(g, 60, 182, 180, 1, '#87cdbc');
    px(g, 60, 186, 180, 1, '#0a1e26');
    px(g, 70, 179, 160, 4, '#245e61');
    px(g, 70, 179, 160, 1, '#a0dbc9');
    for (let x = 58; x < 240; x += 14) {
      px(g, x, 187, 1, 4, 'rgba(7,26,34,.6)');
      px(g, x + 5, 182, 1, 4, 'rgba(7,26,34,.5)');
      px(g, x + 7, 193, 10, 1, 'rgba(96,177,165,.35)');
    }
    for (let i = 0; i < 18; i++) {
      px(g, 64 + rand() * 172, 184 + rand() * 6, 1 + rand() * 2, 1, 'rgba(86,185,174,.55)');
    }

    // ---------- main pillars
    function pillar(x, w, top, bottom) {
      px(g, x - 2, top, w + 4, bottom - top, C.ink);
      px(g, x, top, w, bottom - top, C.jade);
      px(g, x, top, 5, bottom - top, C.mid);
      px(g, x + 5, top, 2, bottom - top, C.lit);
      px(g, x + w - 6, top, 6, bottom - top, C.dark);
      px(g, x + w - 2, top, 2, bottom - top, C.ink);
      // gold bands
      for (let yy = top + 12; yy < bottom - 8; yy += 32) {
        px(g, x, yy, w, 4, C.goldSh);
        px(g, x, yy, w, 2, C.gold);
        px(g, x + 2, yy, w * 0.35, 1, C.goldHi);
        px(g, x, yy + 4, w, 1, C.ink);
        for (let bx = x + 4; bx < x + w - 4; bx += 6) px(g, bx, yy + 1, 2, 2, C.jade);
      }
      // serpentine bronze dragon-cloud relief
      g.save();
      g.strokeStyle = 'rgba(9,32,38,.72)';
      g.lineWidth = 4.2;
      g.lineCap = 'round';
      g.beginPath();
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const yy = top + 20 + t * (bottom - top - 44);
        const xx = x + w / 2 + Math.sin(t * Math.PI * 4.2 + 0.6) * (w * 0.26);
        if (i === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
      }
      g.stroke();
      g.strokeStyle = 'rgba(118,197,179,.7)';
      g.lineWidth = 1.7;
      g.beginPath();
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const yy = top + 20 + t * (bottom - top - 44);
        const xx = x + w / 2 + Math.sin(t * Math.PI * 4.2 + 0.6) * (w * 0.26);
        if (i === 0) g.moveTo(xx, yy); else g.lineTo(xx, yy);
      }
      g.stroke();
      // scales / gold flecks along the dragon
      for (let i = 2; i < 11; i++) {
        const t = i / 12;
        const yy = top + 20 + t * (bottom - top - 44);
        const xx = x + w / 2 + Math.sin(t * Math.PI * 4.2 + 0.6) * (w * 0.26);
        px(g, xx - 2, yy - 1, 3, 2, i % 2 ? C.gold : C.goldHi);
      }
      g.restore();
      // patina flecks
      for (let i = 0; i < 12; i++) {
        px(g, x + 2 + rand() * (w - 6), top + 8 + rand() * (bottom - top - 16), 1 + rand() * 2, 1, rand() > 0.4 ? 'rgba(104,210,192,.6)' : 'rgba(10,48,55,.65)');
      }
    }
    pillar(73, 22, 80, 179);
    pillar(205, 22, 80, 179);
    // pillar plinths
    function plinth(x) {
      px(g, x - 4, 173, 30, 7, C.ink);
      px(g, x - 3, 173, 28, 5, C.goldSh);
      px(g, x - 3, 173, 28, 2, C.gold);
      px(g, x - 1, 175, 24, 3, C.mid);
      px(g, x + 3, 175, 18, 1, C.lit);
    }
    plinth(73); plinth(205);
    // hanging banners on pillars
    function banner(x) {
      px(g, x - 1, 102, 12, 36, C.ink);
      px(g, x, 103, 10, 32, '#17555e');
      px(g, x, 103, 10, 2, C.gold);
      px(g, x, 134, 10, 3, C.gold);
      poly(g, [[x, 137], [x + 5, 144], [x + 10, 137]], '#17555e');
      px(g, x + 3, 138, 4, 3, C.gold);
      drawCloudSpiral(g, x + 5, 118, 3.3, C.goldHi, 1);
      px(g, x + 2, 126, 6, 1, C.lit);
    }
    banner(78); banner(212);

    // ---------- glowing doors
    px(g, 94, 98, 112, 82, C.ink);
    px(g, 96, 100, 108, 80, '#0a2029');
    const doorGrad = g.createLinearGradient(0, 100, 0, 180);
    doorGrad.addColorStop(0, '#0b2732');
    doorGrad.addColorStop(0.7, '#123a42');
    doorGrad.addColorStop(1, '#1a5254');
    g.fillStyle = doorGrad;
    g.fillRect(96, 100, 108, 80);
    // door panels
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 100 : 150;
      px(g, x0, 104, 50, 76, 'rgba(4,17,23,.45)');
      px(g, x0 + 2, 106, 46, 2, 'rgba(111,192,178,.35)');
      // studs, five rows
      for (let r = 0; r < 6; r++) {
        for (let k = 0; k < 4; k++) {
          const sx = side < 0 ? 108 + k * 10 : 154 + k * 10;
          const sy = 113 + r * 10;
          px(g, sx, sy, 3, 3, C.goldSh);
          px(g, sx, sy, 2, 2, C.gold);
          px(g, sx, sy, 1, 1, C.goldHi);
        }
      }
      // inset cloud carving
      g.strokeStyle = 'rgba(101,189,175,.55)';
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(side < 0 ? 124 : 176, 143, 12, 0, TAU);
      g.stroke();
      g.strokeStyle = 'rgba(206,172,106,.55)';
      g.beginPath();
      g.arc(side < 0 ? 124 : 176, 143, 15, 0, TAU);
      g.stroke();
    }
    // center seam and medallion
    px(g, 149, 100, 2, 80, '#06151c');
    px(g, 150, 100, 1, 80, 'rgba(117,233,214,.8)');
    ell(g, 150, 145, 12.5, 12.5, C.goldSh);
    ell(g, 150, 145, 11, 11, '#b99353');
    ell(g, 150, 145, 8, 8, '#15535a');
    ell(g, 150, 145, 4.5, 4.5, '#7be1d2');
    px(g, 147, 142, 2, 2, '#e8fff8');
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * TAU;
      px(g, 150 + Math.cos(a) * 9.5 - 1, 145 + Math.sin(a) * 9.5 - 1, 2, 2, k % 2 ? C.gold : C.patina);
    }
    // door knockers
    ell(g, 138, 162, 4.5, 4.5, C.goldSh);
    ell(g, 138, 161.5, 3.5, 3.5, C.gold);
    px(g, 137, 161, 2, 2, C.goldHi);
    ell(g, 162, 162, 4.5, 4.5, C.goldSh);
    ell(g, 162, 161.5, 3.5, 3.5, C.gold);
    px(g, 161, 161, 2, 2, C.goldHi);
    // door threshold
    px(g, 94, 178, 112, 4, C.goldSh);
    px(g, 94, 178, 112, 1, C.goldHi);

    // ---------- lintel / plaque beam
    px(g, 56, 80, 188, 20, C.ink);
    px(g, 58, 81, 184, 17, C.jade);
    px(g, 58, 81, 184, 3, C.mid);
    px(g, 58, 81, 184, 1, C.lit);
    px(g, 58, 96, 184, 2, C.goldSh);
    px(g, 58, 96, 184, 1, C.gold);
    // meander trim along beam
    for (let x = 62; x < 114; x += 9) {
      px(g, x, 88, 6, 1, C.gold);
      px(g, x, 88, 1, 4, C.gold);
      px(g, x + 5, 90, 1, 3, C.gold);
      px(g, x, 92, 3, 1, C.goldSh);
    }
    for (let x = 186; x < 238; x += 9) {
      px(g, x, 88, 6, 1, C.gold);
      px(g, x, 88, 1, 4, C.gold);
      px(g, x + 5, 90, 1, 3, C.gold);
      px(g, x, 92, 3, 1, C.goldSh);
    }
    // brackets (dougong) supporting the lower roof
    for (const bx of [64, 86, 108, 130, 150, 170, 192, 214, 236]) {
      px(g, bx - 3, 77, 16, 4, C.goldSh);
      px(g, bx - 1, 75, 12, 3, C.gold);
      px(g, bx + 1, 73, 8, 2, C.goldHi);
      px(g, bx + 3, 76, 4, 3, C.jade);
    }
    // plaque
    px(g, 121, 81, 58, 19, C.goldSh);
    px(g, 122, 82, 56, 17, '#0a222b');
    px(g, 124, 83, 52, 15, '#0e2c35');
    px(g, 124, 83, 52, 1, 'rgba(135,208,193,.55)');
    for (const [qx, qy] of [[124, 83], [175, 83], [124, 97], [175, 97]]) px(g, qx, qy, 2, 2, C.goldHi);
    g.save();
    g.font = 'bold 10px "KaiTi","STKaiti","SimSun","Microsoft YaHei",serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#5f4522';
    g.fillText('南', 136.5, 91.8);
    g.fillText('天', 150, 91.8);
    g.fillText('门', 163.5, 91.8);
    g.fillStyle = '#f4d794';
    g.fillText('南', 136, 91);
    g.fillText('天', 149.5, 91);
    g.fillText('门', 163, 91);
    g.restore();

    // ---------- lower roof
    drawRoof(g, cx, 60, 82, 42, 110, { ribs: 16, jewel: false });

    // ---------- upper storey wall and columns
    px(g, 98, 42, 104, 26, C.dark);
    px(g, 101, 45, 98, 20, '#16434c');
    // upper columns
    for (const x of [97, 197]) {
      px(g, x, 42, 9, 26, C.jade);
      px(g, x, 42, 3, 26, C.mid);
      px(g, x + 2, 42, 1, 26, C.lit);
      px(g, x + 7, 42, 2, 26, C.ink);
      px(g, x - 1, 58, 11, 3, C.gold);
      px(g, x, 58, 9, 1, C.goldHi);
    }
    // latticed windows
    for (const wx of [109, 160]) {
      px(g, wx - 2, 48, 34, 17, C.goldSh);
      px(g, wx - 1, 49, 32, 15, C.gold);
      px(g, wx + 1, 50, 28, 13, C.ink);
      const wg = g.createLinearGradient(0, 50, 0, 63);
      wg.addColorStop(0, '#123e48');
      wg.addColorStop(1, '#28706e');
      g.fillStyle = wg;
      g.fillRect(wx + 2, 51, 26, 11);
      for (let k = 0; k < 4; k++) px(g, wx + 6 + k * 6, 51, 1, 11, 'rgba(12,39,47,.85)');
      for (let k = 0; k < 2; k++) px(g, wx + 2, 55 + k * 4, 26, 1, 'rgba(12,39,47,.85)');
      px(g, wx + 14, 50, 2, 13, C.goldSh);
      px(g, wx + 2, 50, 26, 1, 'rgba(224,238,205,.5)');
    }
    // center medallion between windows
    px(g, 146, 46, 8, 21, '#0c2932');
    ell(g, 150, 56, 6.5, 6.5, C.goldSh);
    ell(g, 150, 56, 5, 5, C.jade);
    ell(g, 150, 56, 2.4, 2.4, C.patina);
    drawCloudSpiral(g, 150, 56, 3.2, C.goldHi, 0.9);

    // ---------- upper roof
    drawRoof(g, cx, 27, 47, 27, 100, { ribs: 18, jewel: true });

    // finish: subtle weathering & dark lower vignette
    for (let i = 0; i < 36; i++) {
      const x = 40 + rand() * 220, y = 22 + rand() * 168;
      px(g, x, y, 1 + rand() * 2, 1, 'rgba(143,224,208,.28)');
    }
    const bottomFade = g.createLinearGradient(0, 168, 0, 208);
    bottomFade.addColorStop(0, 'rgba(5,20,28,0)');
    bottomFade.addColorStop(1, 'rgba(5,20,28,.55)');
    g.fillStyle = bottomFade;
    g.fillRect(0, 168, 300, 40);
    return c;
  }

  /* ---------------------------------------------------------- bridge floor */
  function buildFloor() {
    const c = mk(WORLD_W, 38);
    const g = c.getContext('2d');
    const rand = rng(8123);
    g.fillStyle = '#12343d';
    g.fillRect(0, 0, WORLD_W, 38);
    // upper jade-bronze slab
    g.fillStyle = '#1b464d';
    g.fillRect(0, 0, WORLD_W, 4);
    px(g, 0, 0, WORLD_W, 1, 'rgba(174,226,209,.55)');
    px(g, 0, 1, WORLD_W, 1, 'rgba(82,152,147,.7)');
    px(g, 0, 3, WORLD_W, 1, 'rgba(5,24,31,.75)');
    // slab bricks, two rows
    for (let row = 0; row < 2; row++) {
      const y = 4 + row * 9;
      const off = row === 0 ? 0 : 16;
      for (let x = -off; x < WORLD_W; x += 32) {
        const cols = ['#173e46', '#1b474d', '#1e4c51', '#153a43'];
        const col = cols[Math.floor(rand() * cols.length)];
        px(g, x, y, 31, 8, col);
        px(g, x, y, 31, 1, 'rgba(111,192,178,.28)');
        px(g, x, y + 8, 32, 1, '#0a222b');
        px(g, x + 31, y, 1, 8, '#0a222b');
        if (rand() > 0.55) px(g, x + 4 + rand() * 20, y + 2 + rand() * 4, 3 + rand() * 5, 1, 'rgba(79,165,154,.36)');
        if (rand() > 0.78) px(g, x + 6 + rand() * 18, y + 4, 1, 3, 'rgba(5,22,29,.55)');
      }
    }
    // gold seam under top edge with gaps
    for (let x = 0; x < WORLD_W; x += 48) {
      px(g, x, 3, 30, 1, '#c3a15f');
      px(g, x + 2, 3, 12, 1, '#f0d18b');
    }
    // carved cloud medallions every 96 px
    for (let mx = 48; mx < WORLD_W; mx += 96) {
      drawCloudSpiral(g, mx - 9, 13, 4.3, 'rgba(205,174,108,.7)', 1.1);
      drawCloudSpiral(g, mx + 9, 13, 4.3, 'rgba(205,174,108,.7)', 1.1);
      px(g, mx - 2, 10, 4, 4, '#c9a55f');
      px(g, mx - 1, 11, 2, 2, '#7de3d2');
      px(g, mx - 5, 13, 10, 1, 'rgba(201,165,95,.6)');
    }
    // mid trim
    px(g, 0, 22, WORLD_W, 3, '#081c24');
    px(g, 0, 22, WORLD_W, 1, '#a78a55');
    for (let x = 0; x < WORLD_W; x += 12) {
      px(g, x + 2, 22, 4, 1, '#f0d38e');
      px(g, x + 8, 23, 2, 1, '#5e4a2c');
    }
    // lower cliff face
    px(g, 0, 25, WORLD_W, 13, '#0a212a');
    for (let row = 0; row < 2; row++) {
      const y = 25 + row * 7;
      const off = row === 0 ? 0 : 12;
      for (let x = -off; x < WORLD_W; x += 24) {
        const col = ['#0c252e', '#0f2a33', '#0d2731'][Math.floor(rand() * 3)];
        px(g, x, y, 23, 6, col);
        px(g, x, y, 23, 1, 'rgba(58,115,118,.45)');
        px(g, x + 23, y, 1, 7, '#05161d');
        if (rand() > 0.72) px(g, x + 3 + rand() * 14, y + 2, 4, 1, 'rgba(97,180,166,.35)');
      }
    }
    for (let x = 24; x < WORLD_W; x += 64) {
      px(g, x, 30, 2, 2, '#58b6a7');
      px(g, x - 1, 31, 4, 1, 'rgba(10,33,42,.8)');
    }
    return c;
  }

  const PAL = {
    far: ['#4c6e8a', '#7194a4', '#9ebdbc', '#d9d8c2'],
    mid: ['#2a546f', '#4b7a90', '#80aab0', '#bdd2c8'],
    near: ['#173b57', '#2a5974', '#55879b', '#96b9bc'],
    front: ['#102f47', '#1e4864', '#376a82', '#6e99a8']
  };

  /* =========================================================
     ART OBJECT
     ========================================================= */
  const Art = {
    W, H, FLOOR_Y, WORLD_W,
    ready: false,
    sky: null, moon: null, mountains: null, gate: null, floor: null,
    cloudFar: null, cloudMid: null, cloudNear: null, cloudFront: null,

    init() {
      if (this.ready) return;
      this.sky = buildSky();
      this.moon = buildMoon();
      this.mountains = buildMountains();
      this.cloudFar = buildCloudTile(960, 90, 56, PAL.far, 11, 44, 13, 28);
      this.cloudMid = buildCloudTile(960, 98, 62, PAL.mid, 27, 42, 15, 33);
      this.cloudNear = buildCloudTile(960, 92, 58, PAL.near, 53, 36, 16, 34);
      this.cloudFront = buildCloudTile(960, 40, 20, PAL.front, 71, 34, 7, 15);
      this.gate = buildGate();
      this.floor = buildFloor();
      this.ready = true;
    },

    _drawLayer(ctx, tile, time, cam, speed, parallax, y, extra, alpha) {
      const w = tile.width;
      const shift = ((time * speed + cam * parallax) % w + w) % w;
      ctx.save();
      if (alpha != null) ctx.globalAlpha = alpha;
      for (let x = -shift - w; x < W + w; x += w) {
        ctx.drawImage(tile, Math.round(x), Math.round(y));
      }
      if (extra) {
        // second offset copy with a tiny vertical bob for a rolling cloud sea
        const shift2 = ((time * speed * 0.62 + cam * parallax * 0.6 + w * 0.43) % w + w) % w;
        const dy = Math.round(Math.sin(time * 0.55 + y) * 1.2);
        ctx.globalAlpha = (alpha == null ? 1 : alpha) * 0.55;
        for (let x = -shift2 - w; x < W + w; x += w) ctx.drawImage(tile, Math.round(x), Math.round(y) + dy + 4);
      }
      ctx.restore();
    },

    drawBackground(ctx, s) {
      const time = s.time, cam = s.cameraX || 0;
      const phase = clamp(s.phaseBlend || 0, 0, 1);
      ctx.drawImage(this.sky, 0, 0);

      // crescent moon (fixed with slight parallax)
      ctx.drawImage(this.moon, Math.round(406 - cam * 0.02 - 55), 6);

      // twinkling stars
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) {
        const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(time * (1.3 + i * 0.17) + i * 2.1));
        const sx = (i * 57 + 31) % 470, sy = 14 + ((i * 37) % 96);
        ctx.fillStyle = 'rgba(255,231,187,' + a + ')';
        ctx.fillRect(sx, sy, 1, 1);
      }
      ctx.restore();

      // far mountain islands
      const mx = -Math.round((cam * 0.06 + 8) % W);
      ctx.save();
      ctx.globalAlpha = 0.82;
      ctx.drawImage(this.mountains, mx, 102);
      ctx.drawImage(this.mountains, mx + W, 102);
      ctx.restore();

      // farthest cloud bank
      this._drawLayer(ctx, this.cloudFar, time, cam, 2.2, 0.07, 120, false, 1);
      // warm haze at horizon
      const haze = ctx.createLinearGradient(0, 126, 0, 166);
      haze.addColorStop(0, 'rgba(246,204,157,0)');
      haze.addColorStop(0.45, 'rgba(246,204,157,.18)');
      haze.addColorStop(1, 'rgba(246,204,157,0)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 126, W, 42);

      // ---------------- Southern Heavenly Gate
      const gx = Math.round(304 - cam * 0.24);
      const gy = 14;
      ctx.drawImage(this.gate, gx - 150, gy);

      // sacred halo pulse behind roof
      const pulse = 0.72 + 0.28 * Math.sin(time * 1.5);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const haloCol = phase > 0.2
        ? 'rgba(255,118,64,' + (0.15 * pulse) + ')'
        : 'rgba(103,222,205,' + (0.13 * pulse) + ')';
      const hg = ctx.createRadialGradient(gx, 114, 8, gx, 114, 78);
      hg.addColorStop(0, haloCol);
      hg.addColorStop(0.55, phase > 0.2 ? 'rgba(255,110,55,.04)' : 'rgba(95,206,197,.05)');
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(gx, 114, 80, 0, TAU); ctx.fill();

      // door-seam glow, brighter in phase two
      const seamCol = phase > 0.2 ? '255,126,72' : '128,240,222';
      const dg = ctx.createLinearGradient(0, 114, 0, 204);
      dg.addColorStop(0, 'rgba(' + seamCol + ',.04)');
      dg.addColorStop(0.55, 'rgba(' + seamCol + ',' + (0.20 + phase * 0.08) + ')');
      dg.addColorStop(1, 'rgba(' + seamCol + ',.05)');
      ctx.fillStyle = dg;
      ctx.fillRect(gx - 22, 114, 44, 92);
      ctx.fillStyle = 'rgba(' + seamCol + ',' + (0.3 + 0.25 * pulse) + ')';
      ctx.fillRect(gx, gy + 100, 1, 80);
      ctx.restore();

      // swaying lanterns at both eave tips
      this._drawLantern(ctx, gx - 97, gy + 82, time, 0, phase);
      this._drawLantern(ctx, gx + 97, gy + 82, time + 1.7, 1, phase);

      // mid & near cloud sea (partly obscuring the gate's feet)
      this._drawLayer(ctx, this.cloudMid, time, cam, 4.6, 0.13, 150, true, 1);
      this._drawLayer(ctx, this.cloudNear, time, cam, 8.0, 0.22, 177, false, 1);

      // phase-two blood-dawn wash over the distant scene
      if (phase > 0.001) {
        ctx.save();
        const p2 = ctx.createLinearGradient(0, 60, 0, 238);
        p2.addColorStop(0, 'rgba(118,22,30,' + (0.21 * phase) + ')');
        p2.addColorStop(0.55, 'rgba(160,48,28,' + (0.16 * phase) + ')');
        p2.addColorStop(1, 'rgba(80,20,12,' + (0.05 * phase) + ')');
        ctx.fillStyle = p2;
        ctx.fillRect(0, 0, W, 250);
        ctx.restore();
      }
      // thin drifting light rays from top right
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const ray = ctx.createLinearGradient(380, 0, 210, 200);
      ray.addColorStop(0, phase > 0.2 ? 'rgba(255,150,96,.06)' : 'rgba(206,231,205,.07)');
      ray.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ray;
      ctx.beginPath();
      ctx.moveTo(360, 0); ctx.lineTo(432, 0); ctx.lineTo(290, 190); ctx.lineTo(198, 190);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    },

    _drawLantern(ctx, anchorX, anchorY, time, phase, rage) {
      const swing = Math.sin(time * 1.45 + phase * 2.2) * 0.13 + 0.05;
      const len = 13;
      const lx = anchorX + Math.sin(swing) * len;
      const ly = anchorY + Math.cos(swing) * len + 4;
      ctx.save();
      limb(ctx, anchorX, anchorY, lx, ly - 4, 0.8, '#2b1e14');
      // glow
      const col = rage > 0.2 ? 'rgba(255,132,70,' : 'rgba(255,178,92,';
      const grd = ctx.createRadialGradient(lx, ly, 0, lx, ly, 20);
      grd.addColorStop(0, col + '.38)');
      grd.addColorStop(1, col + '0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(lx, ly, 20, 0, TAU); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      // caps
      px(ctx, lx - 3, ly - 7, 6, 2, '#d4b06c');
      px(ctx, lx - 2, ly - 7, 4, 1, '#f8dda0');
      px(ctx, lx - 3, ly + 5, 6, 2, '#ad8a4d');
      // body
      ell(ctx, lx, ly, 4.3, 5.4, '#a83c29');
      ell(ctx, lx, ly, 3.2, 4.4, '#f08a45');
      ell(ctx, lx - 0.7, ly - 0.8, 1.7, 2.6, '#ffd182');
      ell(ctx, lx, ly + 0.3, 0.8, 1.6, '#fff1c2');
      // ribs
      px(ctx, lx - 4, ly - 1, 8, 1, 'rgba(95,29,20,.45)');
      px(ctx, lx - 3, ly + 2, 6, 1, 'rgba(95,29,20,.35)');
      // tassel
      px(ctx, lx - 1, ly + 7, 2, 4, '#c1452d');
      px(ctx, lx - 1, ly + 10, 1, 3, '#e6b863');
      ctx.restore();
    },

    drawFloor(ctx, cameraX) {
      ctx.save();
      ctx.translate(-Math.round(cameraX), 0);
      ctx.drawImage(this.floor, 0, FLOOR_Y);
      ctx.restore();
    },

    drawForeground(ctx, s) {
      // rolling cloud band at the bottom edge
      this._drawLayer(ctx, this.cloudFront, s.time, s.cameraX || 0, 13, 0.42, 242, true, 0.88);
    },

    /* =========================================================
       PLAYER
       ========================================================= */
    drawShadow(ctx, x, groundY, halfWidth, height, alpha) {
      ctx.save();
      ctx.globalAlpha *= alpha == null ? 1 : alpha;
      ctx.fillStyle = 'rgba(1,7,10,0.48)';
      ctx.beginPath();
      ctx.ellipse(Math.round(x), Math.round(groundY) + 1, halfWidth, height, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    },

    _ribbon(ctx, pts, width, color) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last[0], last[1]);
      ctx.stroke();
      ctx.restore();
    },

    _heroScarf(ctx, x, y, time, flow) {
      // flow: 0 idle .. 1 full run .. 1.5 slide
      const amp = 1.5 + flow * 1.3;
      const len = 19 + flow * 9;
      const speed = 5.2 + flow * 4.5;
      for (let k = 0; k < 2; k++) {
        const pts = [];
        for (let i = 0; i <= 5; i++) {
          const t = i / 5;
          const px0 = x - t * len - k * 2;
          const wave = Math.sin(time * speed - t * 4.6 + k * 1.9) * amp * (0.25 + t * 0.75);
          const py0 = y + k * 1.6 + wave - t * (2.2 + flow * 3.4) + t * t * 2.6;
          pts.push([px0, py0]);
        }
        this._ribbon(ctx, pts, 3.1 - k * 0.6, k === 0 ? '#b53a2b' : '#e05036');
        this._ribbon(ctx, pts.slice(1), 1.1, k === 0 ? '#ee6b4a' : '#ff9970');
      }
    },

    _katana(ctx, hx, hy, angle, gl, flame) {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(angle);
      const len = 32;
      if (flame > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        const a = 0.2 * flame;
        ctx.strokeStyle = 'rgba(255,96,40,' + a + ')';
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(2, 0.5); ctx.quadraticCurveTo(len * 0.55, -3, len - 0.5, -5.6); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,160,70,' + (0.34 * flame) + ')';
        ctx.lineWidth = 3.2;
        ctx.beginPath(); ctx.moveTo(2, 0); ctx.quadraticCurveTo(len * 0.55, -2.6, len - 0.5, -5.3); ctx.stroke();
        ctx.restore();
      }
      // handle wrapping
      px(ctx, -8, -1.5, 8, 3, '#241816');
      for (let i = -7; i < 0; i += 2.6) px(ctx, i, -1.5, 1, 3, '#d0a45c');
      // guard
      px(ctx, -0.8, -3.4, 2, 6.8, '#c7994f');
      px(ctx, -0.8, -3.4, 1, 6.8, '#f5d78f');
      // blade silhouette, slight upward curve
      poly(ctx, [[1, -1.5], [len * 0.58, -2.7], [len, -5.6], [len - 2.2, -2.2], [len * 0.6, 0.9], [1, 1.3]], '#c93a27');
      poly(ctx, [[1.5, -1.4], [len * 0.58, -2.4], [len - 1.2, -5.1], [len - 3, -2.7], [len * 0.6, 0.2], [1.5, 0.6]], '#f07d3c');
      ctx.strokeStyle = '#ffeeb4';
      ctx.lineWidth = 0.9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(2, -0.9);
      ctx.quadraticCurveTo(len * 0.56, -2.3, len - 1.8, -4.7);
      ctx.stroke();
      if (gl > 0.4) {
        px(ctx, len - 3.5, -4.4, 2, 1.5, '#fff7d6');
        ctx.globalCompositeOperation = 'lighter';
        ell(ctx, len - 2.2, -4.6, 2.2 * gl, 1.7 * gl, 'rgba(255,155,72,.35)');
      }
      ctx.restore();
    },

    _heroLeg(ctx, hipX, hipY, footX, footY, front, bend) {
      const kneeX = hipX * 0.42 + footX * 0.58 + (bend || 0);
      const kneeY = hipY * 0.5 + footY * 0.5;
      limb(ctx, hipX, hipY, kneeX, kneeY, 5, front ? '#2b3243' : '#1b2030');
      limb(ctx, kneeX, kneeY, footX, footY - 2.6, 4, front ? '#242b3b' : '#171c2b');
      // boot
      px(ctx, footX - 2.2, footY - 3.6, 6.4, 3.6, front ? '#0e131c' : '#090d14');
      px(ctx, footX + 1.8, footY - 1.8, 2.8, 1.8, '#d0a35c');
      px(ctx, footX - 2, footY - 3.6, 4.5, 1, front ? '#3e4659' : '#2a3140');
    },

    _heroBody(ctx, opts) {
      // opts: bob, lean, stride, runPhase, air ({vy, jump}), flow, attacking, arm/back-hand pose, etc.
      const o = opts;
      const bob = o.bob || 0, lean = o.lean || 0;
      const hipY = -17 + bob;
      const sy = -30 + bob;
      const flow = o.flow == null ? 0.25 : o.flow;

      // scarf behind everything
      this._heroScarf(ctx, -1 + lean * 0.5, sy - 1, o.time, flow);

      // haori tails
      const flap = Math.sin(o.time * 6.4 + 0.8) * (1 + flow);
      poly(ctx, [
        [-4, hipY - 1], [-10 - flow * 7, hipY + 7 + flap * 0.7], [-4 - flow * 4, hipY + 9 - flap * 0.4], [-1, hipY + 2]
      ], '#8a2725');
      poly(ctx, [
        [0, hipY], [-5 - flow * 5, hipY + 9 - flap * 0.6], [1, hipY + 8 + flap * 0.4], [4, hipY + 2]
      ], '#b63a2c');
      px(ctx, -7 - flow * 4, hipY + 5 + flap * 0.3, 2, 1, '#f07551');

      // back arm (rarely visible)
      if (o.backArm) {
        limb(ctx, -2 + lean * 0.6, sy + 2, o.backArm[0], o.backArm[1], 3.2, '#161b28');
        ell(ctx, o.backArm[0], o.backArm[1], 1.6, 1.6, '#d8ab82');
      }

      // legs
      const stride = o.stride || 0;
      const runPhase = o.runPhase || 0;
      let fa, fb;
      if (o.air) {
        const jumpUp = o.air.vy < 40;
        fa = jumpUp ? { x: -5.5, y: -8.5 } : { x: -5, y: -4.5 };
        fb = jumpUp ? { x: 6.5 + (o.air.double ? 1.5 : 0), y: -6.5 } : { x: 5.5, y: -1.8 };
        if (o.air.double) { fa = { x: -6, y: -5 }; fb = { x: 5.5, y: -8.5 }; }
      } else if (o.stance) {
        fa = { x: -7, y: 0 };
        fb = { x: 8, y: 0 };
      } else {
        fa = { x: -1.5 + stride * 9, y: -Math.max(0, stride) * 3.6 };
        fb = { x: 1.5 - stride * 9, y: -Math.max(0, -stride) * 3.6 };
      }
      // back leg
      this._heroLeg(ctx, -1.8, hipY, fa.x, fa.y, false, fa.x < -1 ? -1.6 : 1.2);
      // front leg
      this._heroLeg(ctx, 1.8, hipY, fb.x, fb.y, true, fb.x > 1 ? 1.8 : -1.2);

      // torso
      const tx = lean;
      poly(ctx, [
        [-4.6, hipY + 0.5], [4.4, hipY + 0.5], [5.8 + tx, sy + 0.8], [-3.8 + tx, sy - 0.8]
      ], '#1c2130');
      poly(ctx, [
        [2, hipY], [4.4, hipY - 0.2], [5.4 + tx, sy + 1.2], [2.2 + tx, sy + 0.6]
      ], '#2c3347');
      // lapel / crimson slash
      ctx.save();
      ctx.strokeStyle = '#c33e2e';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.8 + tx, sy + 0.6);
      ctx.lineTo(3.3, hipY - 1);
      ctx.stroke();
      ctx.strokeStyle = '#f27a54';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-1.8 + tx, sy + 0.1);
      ctx.lineTo(2.9, hipY - 2);
      ctx.stroke();
      ctx.restore();
      // pale haori collar
      ctx.save();
      ctx.strokeStyle = '#d8dfd5';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-3.6 + tx, sy - 0.2);
      ctx.lineTo(0.8 + tx, sy + 4.5);
      ctx.lineTo(2.8, hipY - 1);
      ctx.stroke();
      ctx.restore();
      // waist sash
      px(ctx, -4.8, hipY - 1.6, 9.6, 2.6, '#a8332a');
      px(ctx, -4.5, hipY - 1.6, 8.8, 0.9, '#e45b3c');
      px(ctx, 2.6, hipY - 1.2, 2.2, 2, '#ecc17a');
      // sash tail
      poly(ctx, [[-3.4, hipY + 0.5], [-5.5 - flow * 2.5, hipY + 6 + flap * 0.5], [-3.8 - flow * 2.5, hipY + 5.5 - flap * 0.3], [-2.2, hipY + 1]], '#b0392a');
      // shoulder guard
      poly(ctx, [[-4.8 + tx, sy - 0.8], [-0.2 + tx, sy - 1.8], [1.2 + tx, sy + 2], [-3.2 + tx, sy + 3.4]], '#30384c');
      px(ctx, -3.4 + tx, sy - 0.4, 2.6, 1, '#c59b5d');

      // head
      const hx = 2.1 + tx * 0.55, hy = -34.5 + bob + (o.headY || 0);
      // neck
      px(ctx, -0.5 + tx, sy - 3, 4, 4, '#c28e68');
      // ponytail
      const hairPts = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        hairPts.push([
          hx - 3.2 - t * (7.5 + flow * 7),
          hy - 2.2 - t * (2.2 + flow * 3.4) + Math.sin(o.time * (6 + flow * 5) - t * 3.2) * (0.5 + t * 1.4)
        ]);
      }
      this._ribbon(ctx, hairPts, 2.2, '#cbd7d4');
      this._ribbon(ctx, hairPts, 1, '#f4f6ed');
      // hair mass
      ell(ctx, hx - 1.2, hy - 0.8, 4.8, 4.6, '#c8d4d1');
      ell(ctx, hx - 1.8, hy - 1.8, 3.8, 3.3, '#eef1e7');
      // spikes
      poly(ctx, [[hx - 4, hy - 3.6], [hx - 5.8, hy - 6.4], [hx - 1.6, hy - 4.7]], '#e7ede5');
      poly(ctx, [[hx - 1.4, hy - 4.4], [hx - 0.6, hy - 7.6], [hx + 1.8, hy - 4.9]], '#f3f4e9');
      poly(ctx, [[hx + 1.2, hy - 4.3], [hx + 3.1, hy - 6.7], [hx + 3.8, hy - 3.8]], '#d9e2db');
      // face
      ell(ctx, hx + 1.8, hy + 1.2, 3.5, 3.6, '#efc297');
      px(ctx, hx + 0.8, hy + 3.2, 4.2, 1.7, '#d49c72');
      // eye & brow
      px(ctx, hx + 2.7, hy + 0.3, 1.5, 1.9, '#161a23');
      px(ctx, hx + 3.8, hy + 0.2, 0.9, 0.9, '#fff6d7');
      px(ctx, hx + 2.2, hy - 0.9, 2.6, 0.8, '#68737a');
      // headband
      px(ctx, hx - 2.6, hy - 1.6, 7.6, 1.5, '#bb3a2c');
      px(ctx, hx + 2.3, hy - 1.6, 2.4, 1.5, '#f07652');
      // headband tails
      const hb = [];
      for (let i = 0; i < 4; i++) {
        const t = i / 3;
        hb.push([hx - 3 - t * (6 + flow * 3), hy - 1 + Math.sin(o.time * 7 - t * 3.5) * 1.3 * t - t * flow * 1.8]);
      }
      this._ribbon(ctx, hb, 1.3, '#d64a33');

      // front arm + katana
      const arm = o.arm || { sx: 2.4, sy: -27, hx: 6, hy: -20, angle: 0.95, elbow: [4, -23] };
      limb(ctx, arm.sx + tx, arm.sy + bob, arm.elbow[0] + tx * 0.7, arm.elbow[1] + bob, 3.5, '#23293a');
      limb(ctx, arm.elbow[0] + tx * 0.7, arm.elbow[1] + bob, arm.hx, arm.hy + bob, 3, '#30384c');
      px(ctx, arm.hx - 1.8, arm.hy + bob - 1.8, 3.8, 2.4, '#b38356');
      if (arm.gold) px(ctx, arm.elbow[0] + tx * 0.7 - 1.5, arm.elbow[1] + bob - 1.5, 3, 2, '#d0a55f');
      this._katana(ctx, arm.hx, arm.hy + bob, arm.angle, arm.glow == null ? 0.7 : arm.glow, o.flame == null ? 1 : o.flame);
    },

    _heroAttackPose(ctx, p, time) {
      const a = p.attack;
      const bob = 0;
      const t = a.t, W0 = a.windup, A = a.active, R = a.recover;
      let angle, handX, handY, elbowX, elbowY, glow = 1, lean = 1.5, stance = true;
      let phase; // 0 windup, 1 active, 2 recovery
      let prog;
      if (t < W0) { phase = 0; prog = W0 > 0 ? t / W0 : 1; }
      else if (t < W0 + A) { phase = 1; prog = A > 0 ? (t - W0) / A : 1; }
      else { phase = 2; prog = R > 0 ? clamp((t - W0 - A) / R, 0, 1) : 1; }

      const restAngle = 0.95;
      if (a.kind === 'air') {
        stance = false;
        handX = 7; handY = -24; elbowX = 5; elbowY = -26; lean = 1;
        if (phase === 0) { angle = lerp(restAngle, -2.35, easeOutCubic(prog)); }
        else if (phase === 1) { angle = lerp(-2.35, 0.8, easeOutCubic(prog)); handX = 7.5; handY = -23; }
        else { angle = lerp(0.8, restAngle, easeInOutQuad(prog)); }
      } else if (a.kind === 'special') {
        stance = true; lean = 4; glow = 1.6;
        if (phase === 0) { angle = lerp(2.9, 3.0, prog); handX = -2; handY = -13; elbowX = -1; elbowY = -19; }
        else if (phase === 1) { angle = 0.02 + 0.05 * (1 - prog); handX = 12; handY = -20; elbowX = 8; elbowY = -24; }
        else { angle = lerp(0.07, restAngle, easeInOutQuad(prog)); handX = 8; handY = -20; elbowX = 6; elbowY = -24; }
      } else {
        const step = a.step || 0;
        if (step === 0) {
          handX = 7; handY = -23; elbowX = 4; elbowY = -25;
          if (phase === 0) angle = lerp(restAngle, -2.3, easeOutCubic(prog));
          else if (phase === 1) { angle = lerp(-2.3, 0.86, easeOutCubic(prog)); handX = 9; }
          else angle = lerp(0.86, restAngle, easeInOutQuad(prog));
        } else if (step === 1) {
          handX = 7; handY = -21; elbowX = 4; elbowY = -24;
          if (phase === 0) angle = lerp(restAngle, 1.05, easeOutCubic(prog));
          else if (phase === 1) { angle = lerp(1.05, -2.25, easeOutCubic(prog)); handX = 9; handY = -25; }
          else angle = lerp(-2.25, restAngle + TAU, easeInOutQuad(prog));
        } else {
          handX = 6; handY = -26; elbowX = 3; elbowY = -27; lean = 2.5 + (phase === 1 ? 1.5 : 0);
          if (phase === 0) angle = lerp(restAngle, -3.05, easeInOutQuad(prog));
          else if (phase === 1) { angle = lerp(-3.05, 0.72, easeInCubic(prog) * 0.4 + easeOutCubic(prog) * 0.6); handX = 10; handY = -20; }
          else angle = lerp(0.72, restAngle, easeInOutQuad(prog));
        }
      }
      const flow = p.onGround ? (a.kind === 'special' ? 1.2 : 0.55) : 0.85;
      const air = p.onGround ? null : { vy: p.vy, double: false };
      this._heroBody(ctx, {
        time, bob: air ? 0 : Math.sin(time * 2.4) * 0.3, lean, stance,
        flow, air,
        arm: { sx: 2.4, sy: -27, hx: handX, hy: handY, angle, elbow: [elbowX, elbowY], glow, gold: a.kind === 'special' || a.step === 2 },
        flame: a.kind === 'special' ? 1.8 : 1.2,
        backArm: [handX - 4, handY + 1]
      });
    },

    _heroSlide(ctx, p, time) {
      // Low, forward-leaning slide with the coat and scarf streaming behind.
      this._heroScarf(ctx, 2, -18, time, 1.55);
      // long haori tails
      const w1 = Math.sin(time * 12) * 1.1;
      poly(ctx, [[-6, -10], [-25, -8 + w1], [-23, -4.5 - w1], [-4, -5]], '#8c2725');
      poly(ctx, [[-6, -11], [-20, -13 - w1], [-22, -9 + w1], [-5, -8]], '#c33f2e');
      px(ctx, -19, -9 + w1, 6, 1, '#f07852');
      // trailing leg
      limb(ctx, -7, -9, -12, -7, 5, '#1a2030');
      limb(ctx, -12, -7, -17, -3.8, 4, '#242b3b');
      px(ctx, -20, -5.5, 6, 3.6, '#0d121b');
      px(ctx, -16.5, -3.8, 2.6, 1.8, '#c9a05b');
      // leading leg, bent forward
      limb(ctx, 0, -8, 6, -8, 5, '#2c3345');
      limb(ctx, 6, -8, 10, -3.6, 4.2, '#252c3c');
      px(ctx, 8, -5.4, 7, 3.6, '#101620');
      px(ctx, 12.4, -3.8, 2.8, 1.8, '#cf9f58');
      // torso, almost horizontal
      poly(ctx, [[-7, -11], [0, -11.5], [7, -19], [1, -20.5], [-5, -15]], '#1b2130');
      poly(ctx, [[-3, -12], [0, -12], [6, -18.5], [3, -19]], '#2f374b');
      // crimson sash across the back
      ctx.save(); ctx.strokeStyle = '#c53f2e'; ctx.lineWidth = 2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-4, -12.2); ctx.quadraticCurveTo(0, -15, 3, -19); ctx.stroke();
      ctx.strokeStyle = '#ff8460'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(-3, -13); ctx.quadraticCurveTo(0, -15.5, 2.5, -18.5); ctx.stroke();
      ctx.restore();
      px(ctx, -6, -13.6, 8, 2.2, '#a8332a');
      px(ctx, -5.2, -13.6, 6.8, 0.8, '#ed6444');
      // arm braced low ahead
      limb(ctx, 2, -17, 7, -14, 3.3, '#262d3f');
      limb(ctx, 7, -14, 11, -10.2, 2.8, '#30384c');
      ell(ctx, 11.4, -10, 1.6, 1.6, '#e0b286');
      // head, looking forward
      const hx = 8.2, hy = -22.2 + Math.sin(time * 9) * 0.35;
      ell(ctx, hx - 1, hy - 0.6, 4.6, 4.4, '#c9d5d1');
      ell(ctx, hx - 1.4, hy - 1.4, 3.5, 3.1, '#eef1e7');
      const hairPts = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        hairPts.push([hx - 3.4 - t * 13, hy - 1.5 + Math.sin(time * 13 - t * 4.2) * (0.7 + t * 1.5) - t * 1.2]);
      }
      this._ribbon(ctx, hairPts, 2.2, '#cbd7d4');
      this._ribbon(ctx, hairPts, 1, '#f5f7ee');
      poly(ctx, [[hx - 1, hy - 4.2], [hx + 0.2, hy - 7.2], [hx + 2, hy - 4.2]], '#edf1e9');
      ell(ctx, hx + 2.3, hy + 1.2, 3.5, 3.5, '#efc297');
      px(ctx, hx + 3, hy + 0.2, 1.4, 1.8, '#161a23');
      px(ctx, hx + 4, hy + 0.1, 0.9, 0.9, '#fff5d4');
      px(ctx, hx - 2.4, hy - 1.8, 7.6, 1.5, '#bb3a2c');
      // blade trailing behind, still aflame
      const handX = -2.5, handY = -11.5;
      limb(ctx, 0, -15, handX + 2, handY - 1, 3.3, '#262d3f');
      limb(ctx, handX + 2, handY - 1, handX, handY, 2.8, '#30384c');
      px(ctx, handX - 1.8, handY - 1.8, 3.8, 3.4, '#a87c55');
      // katana pointing backward and up a little, flames streaming off it
      this._katana(ctx, handX, handY, Math.PI + 0.1 + Math.sin(time * 14) * 0.025, 1.25, 1.7);
      // heat shimmer behind the blade
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 3; i++) {
        const off = 6 + i * 7;
        const a = 0.14 - i * 0.035;
        ell(ctx, handX - off - 6, handY - 2 - i + Math.sin(time * 16 + i) * 0.8, 13 - i * 2, 1.7, 'rgba(255,120,48,' + a + ')');
      }
      ctx.restore();
    },

    _heroHurt(ctx, p, time) {
      const air = p.onGround ? null : { vy: p.vy, double: false };
      this._heroBody(ctx, {
        time, bob: 0.5, lean: -4.5, stance: true, flow: 0.8, air,
        arm: { sx: 2.4, sy: -27, hx: 2, hy: -17, angle: 2.55, elbow: [0, -22], glow: 0.3, gold: false },
        flame: 0.3, headY: 1,
        backArm: [6, -20]
      });
    },

    drawHero(ctx, p, time, opts) {
      const o = opts || {};
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      ctx.translate(Math.round(p.x), Math.round(p.y));
      ctx.scale(p.facing || 1, 1);

      if (p.state === 'slide') {
        this._heroSlide(ctx, p, time);
      } else if (p.state === 'dead') {
        const k = clamp((p.deathT || 0) / 0.9, 0, 1);
        ctx.translate(0, -k * 2);
        ctx.rotate(-easeInOutQuad(k) * 1.25);
        this._heroHurt(ctx, p, time);
      } else if (p.state === 'attack' && p.attack) {
        this._heroAttackPose(ctx, p, time);
      } else if (p.state === 'hurt') {
        this._heroHurt(ctx, p, time);
      } else {
        const st = p.state;
        const air = p.onGround ? null : { vy: p.vy, double: p.airJumpsUsed > 0 && p.justDoubleJumped > 0 };
        const flow = st === 'run' ? clamp(0.55 + Math.abs(p.vx) / 330, 0.55, 1.25) : (air ? (p.vy < 0 ? 0.72 : 0.5) : 0.25);
        let bob = 0, lean = 0, stride = 0, runPhase = 0;
        if (st === 'run') {
          runPhase = p.runT * 15.5;
          stride = Math.sin(runPhase);
          bob = Math.abs(Math.cos(runPhase)) * 1.25 - 0.55;
          lean = 1.7;
        } else if (st === 'idle') {
          bob = Math.sin(time * 2.5) * 0.7;
        } else if (air) {
          bob = 0;
          lean = p.vy < 0 ? 0.8 : -0.4;
        }
        let arm;
        if (air) {
          arm = { sx: 2.4, sy: -27, hx: p.vy < 0 ? 7.5 : 8.5, hy: p.vy < 0 ? -25 : -23, angle: p.vy < 0 ? 0.25 : 0.72, elbow: [4.5, -25], glow: 0.85, gold: false };
        } else if (st === 'run') {
          arm = { sx: 2.4, sy: -27, hx: -1.5, hy: -22 + Math.sin(runPhase) * 0.7, angle: 2.66, elbow: [1.5, -25], glow: 0.7, gold: false };
        } else {
          arm = { sx: 2.4, sy: -27, hx: 6.2, hy: -19.8 + Math.sin(time * 2.5) * 0.4, angle: 0.94 + Math.sin(time * 2.5) * 0.025, elbow: [4.3, -23], glow: 0.7, gold: false };
        }
        this._heroBody(ctx, {
          time, bob, lean, stride, runPhase, air, flow, arm, stance: false,
          backArm: [-2.5, -20.5 + bob],
          flame: air && p.airJumpsUsed > 0 ? 1.15 : 0.85
        });
        if (air && p.vy > 20) {
          // tiny trailing wisps from an air jump
          if (p.airJumpsUsed > 0) {
            ctx.save(); ctx.globalCompositeOperation = 'lighter';
            ell(ctx, -3, -6, 6, 1.3, 'rgba(255,131,62,.18)');
            ctx.restore();
          }
        }
      }
      ctx.restore();
    },

    /* =========================================================
       BOSS — 巨灵神
       ========================================================= */
    _bossCape(ctx, bodyY, time, rage) {
      const sway = Math.sin(time * 1.9) * 3.2;
      const sy = -63 + bodyY;
      poly(ctx, [
        [-20, sy - 4], [-34 + sway * 0.4, sy + 9], [-41 + sway, sy + 24], [-34 + sway * 0.8, sy + 34],
        [-26, sy + 25], [-18, sy + 17], [-10, sy + 10]
      ], '#0b2632');
      poly(ctx, [
        [-22, sy - 2], [-31 + sway * 0.3, sy + 10], [-36 + sway * 0.7, sy + 24], [-31 + sway * 0.6, sy + 29],
        [-25, sy + 22], [-18, sy + 14], [-12, sy + 8]
      ], '#123844');
      ctx.save();
      ctx.strokeStyle = rage ? 'rgba(212,102,58,.55)' : 'rgba(187,161,103,.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(-21, sy - 1);
      ctx.quadraticCurveTo(-30 + sway * 0.4, sy + 12, -34 + sway * 0.8, sy + 26);
      ctx.stroke();
      ctx.restore();
      px(ctx, -30 + sway * 0.5, sy + 15, 2, 2, '#c7a45d');
      px(ctx, -27 + sway * 0.6, sy + 21, 2, 2, '#6dbbb0');
    },

    _hammer(ctx, hx, hy, ang, spin, glowCol, glowCol2, rage, back) {
      ctx.save();
      ctx.translate(hx, hy);
      ctx.rotate(ang);
      const handleLen = 25;
      // handle
      ctx.strokeStyle = '#1a1311';
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(handleLen + 2, 0); ctx.stroke();
      ctx.strokeStyle = back ? '#4f3827' : '#6b4a30';
      ctx.lineWidth = 3.4;
      ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(handleLen, 0); ctx.stroke();
      ctx.strokeStyle = back ? '#8d6b40' : '#b38a52';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(-1, -1); ctx.lineTo(handleLen, -1); ctx.stroke();
      // gold wraps
      for (let i = 1; i <= 4; i++) {
        px(ctx, i * 5.5, -2.2, 1.6, 4.4, '#d3ac63');
      }
      // head
      ctx.translate(handleLen + 10, 0);
      ctx.rotate(spin || 0);
      const W2 = 10.5, H2 = 17;
      // dark silhouette backing
      poly(ctx, [[-W2 - 1.5, -H2 + 3], [-W2 + 3, -H2 - 1.5], [W2 - 2, -H2 - 1.5], [W2 + 1.5, -H2 + 3], [W2 + 1.5, H2 - 3], [W2 - 3, H2 + 1.5], [-W2 + 2, H2 + 1.5], [-W2 - 1.5, H2 - 3]], '#06171e');
      // body
      poly(ctx, [[-W2, -H2 + 3], [-W2 + 3, -H2], [W2 - 2, -H2], [W2, -H2 + 3], [W2, H2 - 3], [W2 - 3, H2], [-W2 + 2, H2], [-W2, H2 - 3]], back ? '#194650' : '#215963');
      // lit face
      poly(ctx, [[-W2 + 2, -H2 + 4], [-W2 + 4, -H2 + 2], [-W2 + 8, -H2 + 2], [-W2 + 8, H2 - 2], [-W2 + 4, H2 - 2], [-W2 + 2, H2 - 4]], back ? '#22606a' : '#3c8e8b');
      poly(ctx, [[-W2 + 2, H2 - 7], [W2 - 2, H2 - 7], [W2 - 2, H2 - 4], [-W2 + 2, H2 - 4]], back ? '#13343e' : '#173f49');
      // gold bands across the faces
      px(ctx, -W2 + 1, -H2 + 2, W2 * 2 - 2, 4, '#8b6a39');
      px(ctx, -W2 + 1, -H2 + 2, W2 * 2 - 2, 1.5, '#d5ae66');
      px(ctx, -W2 + 1, H2 - 6, W2 * 2 - 2, 4, '#8b6a39');
      px(ctx, -W2 + 1, H2 - 6, W2 * 2 - 2, 1.5, '#d5ae66');
      // side trim
      px(ctx, -W2 + 1, -H2 + 6, 1.5, H2 * 2 - 12, '#c39d5a');
      px(ctx, W2 - 2.5, -H2 + 6, 1.5, H2 * 2 - 12, '#c39d5a');
      // rune core
      const cx0 = 0, cy0 = 0;
      ell(ctx, cx0, cy0, 7.5, 7.5, '#0b232c');
      ell(ctx, cx0, cy0, 6, 6, back ? '#6b5030' : '#9a7a44');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, cx0, cy0, 7 + 2 * Math.sin(Date.now() / 240), 7, rage ? 'rgba(255,118,60,.26)' : 'rgba(104,228,214,.24)');
      ctx.restore();
      poly(ctx, [[cx0, cy0 - 5.2], [cx0 + 4.2, cy0], [cx0, cy0 + 5.2], [cx0 - 4.2, cy0]], glowCol);
      poly(ctx, [[cx0, cy0 - 2.5], [cx0 + 2, cy0], [cx0, cy0 + 2.5], [cx0 - 2, cy0]], glowCol2);
      // echo runes above and below
      for (const sy of [-11, 11]) {
        poly(ctx, [[0, sy - 2], [1.8, sy], [0, sy + 2], [-1.8, sy]], 'rgba(125,230,214,.75)');
      }
      // spikes at top & bottom
      for (const sx of [-6, 0, 6]) {
        poly(ctx, [[sx - 2, -H2 - 1], [sx, -H2 - 4.5], [sx + 2, -H2 - 1]], '#b28c51');
        poly(ctx, [[sx - 2, H2 + 1], [sx, H2 + 4.5], [sx + 2, H2 + 1]], '#8a6a3c');
      }
      ctx.restore();
    },

    _bossArm(ctx, sx, sy, angleDeg, spinDeg, back, glowCol, glowCol2, rage, time) {
      const ang = rad(angleDeg);
      const dx = -Math.sin(ang), dy = Math.cos(ang);
      const handX = sx + dx * 23, handY = sy + dy * 23;
      // upper arm
      limb(ctx, sx, sy, handX, handY, back ? 11 : 12.5, '#0a222c');
      limb(ctx, sx, sy, handX, handY, back ? 9 : 10.5, back ? '#18444d' : '#235c60');
      // lit side of the arm
      limb(ctx, sx + 1.2, sy + 1, handX + 1.2, handY, 2.6, back ? '#2b6e70' : '#4d9a93');
      // gold bracer bands
      for (const t of [0.52, 0.72]) {
        const bx = lerp(sx, handX, t), by = lerp(sy, handY, t);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(ang);
        px(ctx, -2, -6.6, 4.2, 13.2, '#8b6c3a');
        px(ctx, -2, -6.6, 1.5, 13.2, '#d9b36b');
        px(ctx, 0.6, -5.6, 1, 2.2, glowCol);
        px(ctx, 0.6, 3.6, 1, 2.2, glowCol);
        ctx.restore();
      }
      // gauntlet
      ell(ctx, handX, handY, 6.8, 6.8, '#071a22');
      ell(ctx, handX, handY, 5.3, 5.3, back ? '#2c6b6b' : '#3e8d86');
      ell(ctx, handX - 1.2, handY - 1.2, 2.2, 2.2, '#a9d4c0');
      ctx.save();
      ctx.translate(handX, handY);
      ctx.rotate(ang);
      px(ctx, -1.5, -2.6, 3.8, 5.2, '#c8a25a');
      ctx.restore();
      // hammer
      this._hammer(ctx, handX, handY, ang, rad(spinDeg || 0), glowCol, glowCol2, rage, back);
      // pauldron over the shoulder joint
      this._bossPauldron(ctx, sx, sy - 1.5, back, glowCol, time);
    },

    _bossPauldron(ctx, sx, sy, back, glowCol, time) {
      const outer = sx >= 0 ? 1 : -1;
      ctx.save();
      ctx.translate(sx, sy);
      // outer dark rim
      ell(ctx, 0, 0, 13.5, 11.5, '#06171e');
      ell(ctx, 0, -0.5, 12, 10, back ? '#18424b' : '#22585e');
      ell(ctx, -2, -2.5, 9, 6.4, back ? '#2d6c6c' : '#428f87');
      ell(ctx, -3.5, -4, 5.6, 3.2, back ? '#4e9087' : '#72b8a8');
      // gold layered rim
      ctx.save();
      ctx.strokeStyle = '#8c6a3a';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(0, 0, 10.2, 0.2, Math.PI - 0.2); ctx.stroke();
      ctx.strokeStyle = '#d8b16a';
      ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(0, 0, 9.5, 0.25, Math.PI - 0.25); ctx.stroke();
      ctx.restore();
      // cloud scroll on the pauldron
      drawCloudSpiral(ctx, 1, 0.5, 4.2, 'rgba(209,177,111,.8)', 1.1);
      px(ctx, -9, -6, 2.2, 2.2, '#e6c27e');
      // spikes on the outer edge
      poly(ctx, [[outer * 8, -6], [outer * 16, -10.5], [outer * 11, -2.5]], '#b38e53');
      poly(ctx, [[outer * 10, -1], [outer * 18, -1], [outer * 11, 4]], '#8a6c3c');
      ctx.restore();
    },

    _bossLeg(ctx, hipX, hipY, side, stride, crouch, jump, back, glowCol) {
      const sign = side >= 0 ? 1 : -1;
      const lift = jump * 12 + Math.max(0, stride * sign) * 3.2;
      const footX = hipX + sign * 3 + stride * 9 * sign;
      const footY = -lift;
      const kneeX = (hipX + footX) / 2 + sign * (3.5 + crouch * 12 + jump * 5);
      const kneeY = (hipY + footY) / 2 - crouch * 1.5 + jump * 2;
      // thigh
      limb(ctx, hipX, hipY, kneeX, kneeY, 11.5, '#06171e');
      limb(ctx, hipX, hipY, kneeX, kneeY, 9.6, back ? '#11343d' : '#19434a');
      limb(ctx, hipX + 1.5, hipY - 1, kneeX + 1.5, kneeY - 1, 2.4, back ? '#22545a' : '#2f6c6c');
      // knee guard
      ell(ctx, kneeX, kneeY, 6, 5.6, '#071a21');
      ell(ctx, kneeX, kneeY, 4.6, 4.3, '#7c6037');
      ell(ctx, kneeX - 0.7, kneeY - 0.8, 2.5, 2.2, '#d8b069');
      px(ctx, kneeX - 1, kneeY - 1.5, 1.5, 1.5, glowCol);
      // greave
      limb(ctx, kneeX, kneeY, footX, footY - 3, 10, '#06171e');
      limb(ctx, kneeX, kneeY, footX, footY - 3, 8.4, back ? '#17404a' : '#22575b');
      limb(ctx, kneeX - 1.6, kneeY + 1, footX - 1.6, footY - 4, 2.2, back ? '#2c696a' : '#4a938a');
      // gold shin plate ridge
      limb(ctx, kneeX, kneeY + 2, footX, footY - 5, 1.4, '#b9955a');
      // boot
      px(ctx, footX - 6.5, footY - 5, 14, 5, '#05151c');
      px(ctx, footX - 5, footY - 5, 10, 2, '#1f4d53');
      px(ctx, footX + sign * 4 - 1, footY - 4, 4, 4, '#b18c51');
      px(ctx, footX - 5, footY - 0.6, 11, 1, '#c19d5c');
    },

    _tasset(ctx, x, top, w, h, back) {
      ctx.save();
      poly(ctx, [[x - w / 2, top], [x + w / 2, top], [x + w / 2 - 1.5, top + h], [x, top + h + 3.2], [x - w / 2 + 1.5, top + h]], '#071a22');
      poly(ctx, [[x - w / 2 + 1.5, top], [x + w / 2 - 1.5, top], [x + w / 2 - 3, top + h - 1.5], [x, top + h + 1.2], [x - w / 2 + 3, top + h - 1.5]], back ? '#143e47' : '#1d565b');
      px(ctx, x - w / 2 + 3, top + 2, 2, h - 5, back ? '#2a6265' : '#3f8983');
      drawCloudSpiral(ctx, x, top + h * 0.48, Math.min(3.6, w * 0.28), 'rgba(208,174,106,.85)', 1);
      px(ctx, x - 1.5, top + h - 2, 3, 2, '#d1aa63');
      ctx.restore();
    },

    _bossTorso(ctx, bodyY, time, rage, glowCol, glowCol2, crouch) {
      const sy = -63 + bodyY;
      const hipY = -29 + bodyY;
      // torso outline
      poly(ctx, [
        [-19, sy - 1], [19, sy - 1], [17, sy + 14], [12, hipY + 2], [-12, hipY + 2], [-17, sy + 14]
      ], '#06171e');
      // cuirass
      poly(ctx, [
        [-16.5, sy + 1], [16.5, sy + 1], [15, sy + 14], [10.5, hipY], [-10.5, hipY], [-15, sy + 14]
      ], '#184149');
      // chest lit plates
      poly(ctx, [
        [-15.5, sy + 1.5], [-1, sy + 1.5], [-3, hipY - 1], [-9.5, hipY - 1], [-14, sy + 14]
      ], '#245b5e');
      poly(ctx, [
        [-14, sy + 2], [-8, sy + 2], [-9, sy + 11], [-13, sy + 11]
      ], '#317370');
      poly(ctx, [
        [4, sy + 2], [15, sy + 2], [13.5, sy + 12], [5, sy + 12]
      ], '#1e4f56');
      // gold edge lines
      ctx.save();
      ctx.strokeStyle = '#8e6d3c';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-16, sy + 14); ctx.lineTo(-19, sy - 1.5); ctx.lineTo(0, sy - 1.5); ctx.lineTo(19, sy - 1.5); ctx.lineTo(16, sy + 14); ctx.stroke();
      ctx.strokeStyle = '#d5b06a';
      ctx.lineWidth = 0.9;
      ctx.beginPath(); ctx.moveTo(-19, sy - 1.5); ctx.lineTo(0, sy - 1.5); ctx.lineTo(19, sy - 1.5); ctx.stroke();
      ctx.restore();
      // layered lamellar belly
      for (let i = 0; i < 3; i++) {
        const yy = hipY - 9 + i * 3.6;
        const ww = 11 + i * 0.9;
        px(ctx, -ww, yy, ww * 2, 2.2, '#0b2831');
        px(ctx, -ww + 1, yy, ww * 2 - 2, 1, '#2e6c6c');
        px(ctx, -ww + 2, yy + 0.4, 3, 1, '#b18e54');
        px(ctx, ww - 5, yy + 0.4, 3, 1, '#b18e54');
        px(ctx, 0, yy, 1, 2, '#071c24');
      }
      // collar / gorget
      poly(ctx, [[-13, sy - 1], [-7, sy - 5], [7, sy - 5], [13, sy - 1], [7, sy + 3], [-7, sy + 3]], '#0c2b34');
      poly(ctx, [[-11, sy - 0.5], [-6, sy - 3.8], [6, sy - 3.8], [11, sy - 0.5], [6, sy + 1.8], [-6, sy + 1.8]], '#6f5631');
      px(ctx, -6, sy - 3.8, 12, 1.2, '#d5b16b');
      px(ctx, -3.2, sy - 1.4, 6.4, 3, '#a17a41');
      // red tassel under collar
      px(ctx, -1.4, sy + 2.2, 2.8, 2.4, '#a83a2c');
      // chest sun emblem
      const ey = sy + 15.5;
      ell(ctx, 0, ey, 10, 10, '#061a21');
      ell(ctx, 0, ey, 8.8, 8.8, '#7f6136');
      ell(ctx, 0, ey, 7.3, 7.3, '#b28b4b');
      ell(ctx, 0, ey, 6, 6, '#0c2f38');
      // sun rays
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU + 0.2;
        px(ctx, Math.cos(a) * 4.8 - 0.9, ey + Math.sin(a) * 4.8 - 0.9, 1.8, 1.8, i % 2 ? '#e7c47c' : '#78cbbb');
      }
      ell(ctx, 0, ey, 3.2, 3.2, glowCol);
      px(ctx, -1, ey - 1, 1.6, 1.6, '#fff5dc');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, 0, ey, 8.5, 8.5, rage ? 'rgba(255,118,60,.16)' : 'rgba(91,215,200,.15)');
      ctx.restore();
      // belt
      px(ctx, -14, hipY - 2.5, 28, 5.2, '#06171e');
      px(ctx, -13.5, hipY - 2, 27, 3.8, '#574024');
      px(ctx, -13, hipY - 2, 26, 1, '#b99455');
      for (const bx of [-10, -5, 5, 10]) px(ctx, bx, hipY - 1, 2, 2.4, '#d5b16b');
      ell(ctx, 0, hipY, 4.2, 4.2, '#c19b57');
      ell(ctx, 0, hipY, 2.5, 2.5, glowCol);
      // tassets, side then front
      this._tasset(ctx, 12.5, hipY + 1.5, 10, 12, true);
      this._tasset(ctx, -12.5, hipY + 1.5, 10, 12, false);
      this._tasset(ctx, 0, hipY + 2.5, 15, 14.5, false);
      // red sash cord & knot at the right hip
      limb(ctx, 10, hipY - 1, 14.5, hipY + 10 + Math.sin(time * 2.1) * 1.2, 2, '#a5372a');
      limb(ctx, 12, hipY - 1, 17, hipY + 7 + Math.sin(time * 2.1 + 0.8) * 1.2, 1.4, '#d15438');
      ell(ctx, 11, hipY, 2.6, 2.6, '#d5ad65');
    },

    _bossHead(ctx, bodyY, time, rage, glowCol, glowCol2, tilt) {
      const sy = -63 + bodyY;
      const hy = sy - 15;
      ctx.save();
      ctx.translate(0, sy - 3);
      if (tilt) ctx.rotate(tilt);
      ctx.translate(0, -(sy - 3));
      // neck
      px(ctx, -6, sy - 5, 12, 6, '#071a22');
      px(ctx, -4.5, sy - 5, 4, 5, '#1e4c53');
      // red plume / mane behind helmet
      const pts = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5;
        pts.push([
          -2 - t * 17,
          hy - 10 - Math.sin(t * Math.PI) * 5 + Math.sin(time * 2.4 - t * 4 + 0.6) * (1 + t * 2.2) - t * 3
        ]);
      }
      this._ribbon(ctx, pts, 3.8, '#7d241f');
      this._ribbon(ctx, pts, 2.3, '#b33b2c');
      this._ribbon(ctx, pts.slice(1, 5), 0.9, '#e66544');
      // horns (drawn before helmet)
      for (const s of [-1, 1]) {
        const b0 = [s * 11, hy - 3], b1 = [s * 21, hy - 10], b2 = [s * 22, hy - 21], b3 = [s * 17, hy - 29];
        for (const [p0, p1, wdt, col] of [[b0, b1, 6.4, '#06171e'], [b1, b2, 5.2, '#06171e'], [b2, b3, 3.4, '#06171e']]) limb(ctx, p0[0], p0[1], p1[0], p1[1], wdt, col);
        limb(ctx, b0[0], b0[1], b1[0], b1[1], 4.2, '#a5824b');
        limb(ctx, b1[0], b1[1], b2[0], b2[1], 3.2, '#c39d5c');
        limb(ctx, b2[0], b2[1], b3[0], b3[1], 1.8, '#ecd08c');
        limb(ctx, lerp(b0[0], b1[0], 0.3), lerp(b0[1], b1[1], 0.3) - 1, lerp(b0[0], b1[0], 0.85), lerp(b0[1], b1[1], 0.85) - 1, 1.1, '#f5daa0');
        // gold horn ring
        ell(ctx, s * 14.5, hy - 7, 2.4, 3.2, '#e2bc74');
        ell(ctx, s * 14.5, hy - 7, 1.1, 1.7, '#2a6e6c');
      }
      // helmet dome
      ell(ctx, 0, hy - 2, 14.8, 13.5, '#06171e');
      ell(ctx, 0, hy - 2.5, 13.5, 12.2, '#1a4750');
      ell(ctx, -2, hy - 5, 10.5, 7.8, '#2c696a');
      ell(ctx, -4, hy - 7.5, 6.2, 3.8, '#4f978c');
      // helmet gold brow
      ctx.save();
      ctx.strokeStyle = '#8a6839';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.moveTo(-13.5, hy - 3.5); ctx.quadraticCurveTo(0, hy - 10.5, 13.5, hy - 3.5); ctx.stroke();
      ctx.strokeStyle = '#e2bd76';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(-13, hy - 4); ctx.quadraticCurveTo(0, hy - 11, 13, hy - 4); ctx.stroke();
      ctx.restore();
      // central crest
      px(ctx, -2.5, hy - 22, 5, 11, '#06171e');
      poly(ctx, [[0, hy - 27], [4.5, hy - 17], [3, hy - 8], [-3, hy - 8], [-4.5, hy - 17]], '#8c6a3a');
      poly(ctx, [[0, hy - 25.5], [2.8, hy - 17], [1.8, hy - 10], [-1.8, hy - 10], [-2.8, hy - 17]], '#d6b16a');
      poly(ctx, [[0, hy - 21], [1.8, hy - 15], [0, hy - 10], [-1.8, hy - 15]], glowCol);
      px(ctx, -0.8, hy - 17, 1.3, 2, '#fff6d8');
      // face mask
      poly(ctx, [[-12, hy + 1], [-9.5, hy + 10], [0, hy + 14], [9.5, hy + 10], [12, hy + 1], [0, hy - 1]], '#06171e');
      poly(ctx, [[-10.4, hy + 1.6], [-8, hy + 8.8], [0, hy + 12.2], [8, hy + 8.8], [10.4, hy + 1.6], [0, hy + 0.2]], '#1e5057');
      poly(ctx, [[-8, hy + 2], [-5, hy + 2], [-4, hy + 8], [-6.5, hy + 7]], '#33736f');
      poly(ctx, [[5, hy + 2], [8, hy + 2], [6.5, hy + 7], [4, hy + 8]], '#2b6666');
      // gold cheek fins
      poly(ctx, [[-11, hy + 2], [-15, hy + 9], [-9.5, hy + 7]], '#c9a45d');
      poly(ctx, [[11, hy + 2], [15, hy + 9], [9.5, hy + 7]], '#c9a45d');
      // brow V-plate
      poly(ctx, [[-11.5, hy - 0.5], [-3, hy + 0.8], [0, hy + 3.2], [3, hy + 0.8], [11.5, hy - 0.5], [8.5, hy + 2.4], [0, hy + 5], [-8.5, hy + 2.4]], '#8e6c3a');
      poly(ctx, [[-10, hy + 0.2], [-3, hy + 1.5], [0, hy + 3.4], [3, hy + 1.5], [10, hy + 0.2], [7, hy + 1.6], [0, hy + 3.9], [-7, hy + 1.6]], '#e3be77');
      // glowing eyes
      poly(ctx, [[-9, hy + 3], [-3.2, hy + 4.2], [-4, hy + 6.2], [-8.3, hy + 5.2]], glowCol);
      poly(ctx, [[9, hy + 3], [3.2, hy + 4.2], [4, hy + 6.2], [8.3, hy + 5.2]], glowCol);
      px(ctx, -7, hy + 4, 1.8, 1.2, '#fff7de');
      px(ctx, 5.4, hy + 4, 1.8, 1.2, '#fff7de');
      // mouth grille
      px(ctx, -5.5, hy + 9, 11, 3, '#06171e');
      for (let i = 0; i < 4; i++) px(ctx, -4.5 + i * 2.7, hy + 9.2, 1.2, 2.6, i % 2 ? '#c9a45d' : '#9a7a48');
      px(ctx, -4, hy + 12.2, 8, 1.2, '#a5804a');
      // tusks
      poly(ctx, [[-7, hy + 9.5], [-8, hy + 14.5], [-5.5, hy + 10.8]], '#ecd7aa');
      poly(ctx, [[7, hy + 9.5], [8, hy + 14.5], [5.5, hy + 10.8]], '#ecd7aa');
      // eye glow
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ell(ctx, -6, hy + 4.5, 5, 2.8, rage ? 'rgba(255,114,56,.34)' : 'rgba(103,231,216,.28)');
      ell(ctx, 6, hy + 4.5, 5, 2.8, rage ? 'rgba(255,114,56,.34)' : 'rgba(103,231,216,.28)');
      ctx.restore();
      // rage embers around horns
      if (rage) {
        ctx.save(); ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) {
          const a = time * 5 + i * 2.1;
          px(ctx, -18 + i * 18, hy - 31 + Math.sin(a) * 2.5, 1.5, 1.5, 'rgba(255,154,94,.8)');
        }
        ctx.restore();
      }
      ctx.restore();
    },

    drawBoss(ctx, b, time, opts) {
      const o = opts || {};
      const p = b.pose || {};
      const crouch = p.crouch || 0, jump = p.jump || 0;
      const bodyY = (p.bob || 0) + crouch * 10 - jump * 1.5;
      const shoulderY = -63 + bodyY;
      const hipY = -29 + bodyY;
      const rage = b.phase === 2;
      const glowCol = rage ? '#ff955c' : '#8df4e6';
      const glowCol2 = rage ? '#ffe0a3' : '#d7fff8';
      ctx.save();
      if (o.alpha != null) ctx.globalAlpha *= o.alpha;
      ctx.translate(Math.round(b.x), Math.round(b.y));
      ctx.scale(b.facing || -1, 1);
      if (o.flash) {
        ctx.filter = 'brightness(2.1) saturate(1.15)';
      }
      // cape
      this._bossCape(ctx, bodyY, time, rage);
      // far arm & hammer
      this._bossArm(ctx, -22, shoulderY, p.armL == null ? -6 : p.armL, p.spinL || 0, true, glowCol, glowCol2, rage, time);
      // legs
      const stride = p.stride || 0;
      this._bossLeg(ctx, -10.5, hipY, -1, -stride, crouch, jump, true, glowCol);
      this._bossLeg(ctx, 10.5, hipY, 1, stride, crouch, jump + (p.stepLift || 0), false, glowCol);
      // torso + armour skirt
      this._bossTorso(ctx, bodyY, time, rage, glowCol, glowCol2, crouch);
      // head
      this._bossHead(ctx, bodyY, time, rage, glowCol, glowCol2, p.headTilt || 0);
      // near arm & hammer
      this._bossArm(ctx, 22, shoulderY, p.armR == null ? 6 : p.armR, p.spinR || 0, false, glowCol, glowCol2, rage, time);
      ctx.restore();
    },

    /* =========================================================
       SLASH ARCS
       ========================================================= */
    palettes: {
      fire: { outer: 'rgba(214,64,32,0.72)', mid: 'rgba(255,135,56,0.95)', core: 'rgba(255,244,202,1)', glow: 'rgba(255,96,42,0.30)' },
      gold: { outer: 'rgba(73,196,181,0.6)', mid: 'rgba(228,197,126,0.92)', core: 'rgba(255,249,222,1)', glow: 'rgba(96,213,195,0.26)' },
      rage: { outer: 'rgba(204,58,34,0.68)', mid: 'rgba(255,144,78,0.94)', core: 'rgba(255,246,214,1)', glow: 'rgba(255,108,52,0.3)' },
      teal: { outer: 'rgba(37,135,140,0.6)', mid: 'rgba(122,224,210,0.9)', core: 'rgba(240,255,247,1)', glow: 'rgba(82,194,183,0.28)' }
    },

    drawArc(ctx, fx) {
      const pal = this.palettes[fx.palette] || this.palettes.fire;
      const a = clamp(fx.alpha == null ? 1 : fx.alpha, 0, 1);
      if (a <= 0.002) return;
      const ccw = !!fx.ccw;
      const width = fx.width || 9;
      const r = fx.radius;
      ctx.save();
      ctx.translate(fx.x, fx.y);
      ctx.scale(fx.facing || 1, 1);
      ctx.globalAlpha *= a;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      // wide atmospheric bleed
      ctx.strokeStyle = pal.glow;
      ctx.lineWidth = width * 2.1;
      ctx.beginPath(); ctx.arc(0, 0, r + 1, fx.start, fx.end, ccw); ctx.stroke();
      // blade body
      ctx.strokeStyle = pal.outer;
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(0, 0, r, fx.start, fx.end, ccw); ctx.stroke();
      ctx.strokeStyle = pal.mid;
      ctx.lineWidth = width * 0.62;
      ctx.beginPath(); ctx.arc(0, 0, r + 0.6, fx.start, fx.end, ccw); ctx.stroke();
      ctx.strokeStyle = pal.core;
      ctx.lineWidth = Math.max(1.2, width * 0.24);
      ctx.beginPath(); ctx.arc(0, 0, r + 1.2, fx.start, fx.end, ccw); ctx.stroke();
      // thin speed echoes inside the arc
      if (fx.echo) {
        ctx.strokeStyle = pal.mid;
        ctx.globalAlpha *= 0.55;
        ctx.lineWidth = Math.max(1, width * 0.22);
        ctx.beginPath(); ctx.arc(0, 0, r - width * 0.42, fx.start, fx.end, ccw); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, 0, r - width * 0.85, fx.start, fx.end, ccw); ctx.stroke();
      }
      ctx.restore();
    },

    drawHeroSlashes(ctx, p) {
      if (!p.attack || p.state !== 'attack') return;
      const a = p.attack;
      const tt = a.t - a.windup;
      const visible = a.active + 0.085;
      if (tt < 0 || tt > visible) return;
      const prog = clamp(tt / (a.active + 0.07), 0, 1);
      const head = easeOutCubic(prog);
      let start, end, radius, width, yOff, ccw = false, palette = 'fire', echo = false;
      if (a.kind === 'air') {
        start = -2.7; end = 0.62; radius = 46; width = 10; yOff = 25;
      } else if (a.kind === 'special') {
        start = -2.0; end = 1.02; radius = 62; width = 16; yOff = 23; echo = true;
      } else if (a.step === 0) {
        start = -2.25; end = 0.84; radius = 41; width = 8.5; yOff = 23;
      } else if (a.step === 1) {
        start = 1.0; end = -2.22; radius = 42; width = 8.5; yOff = 23; ccw = true;
      } else {
        start = -3.02; end = 0.86; radius = 53; width = 12; yOff = 23; echo = true;
      }
      // sweep head forward; after the apex the tail catches up and fades
      const tailT = clamp((tt - (a.active + 0.02)) / 0.075, 0, 1);
      const curStart = lerp(start, end, tailT * 0.62);
      const curEnd = lerp(start, end, head);
      let alpha = tt <= a.active + 0.01 ? 1 : clamp(1 - (tt - a.active - 0.01) / 0.08, 0, 1);
      if (a.kind === 'special') alpha = Math.min(alpha, 1);
      const fx = {
        x: p.x, y: p.y - yOff, facing: p.facing,
        start: curStart, end: curEnd, ccw, radius, width, palette, alpha, echo
      };
      this.drawArc(ctx, fx);
      // secondary reverse flick for the finisher and special
      if ((a.step === 2 && a.kind !== 'air' && a.kind !== 'special') || a.kind === 'special') {
        const fx2 = {
          x: p.x, y: p.y - yOff + 2, facing: p.facing,
          start: lerp(start, end, 0.12 + tailT * 0.5), end: curEnd, ccw, radius: radius - 8, width: width * 0.45,
          palette: a.kind === 'special' ? 'gold' : 'gold', alpha: alpha * 0.55, echo: false
        };
        this.drawArc(ctx, fx2);
      }
      // thin hot streak across the center of a special
      if (a.kind === 'special' && prog > 0.15) {
        ctx.save();
        ctx.translate(p.x, p.y - 21);
        ctx.scale(p.facing, 1);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha *= alpha * 0.9;
        const lg = ctx.createLinearGradient(-45, 0, 88, 0);
        lg.addColorStop(0, 'rgba(255,144,72,0)');
        lg.addColorStop(0.38, 'rgba(255,155,76,.5)');
        lg.addColorStop(0.72, 'rgba(255,246,206,.95)');
        lg.addColorStop(1, 'rgba(255,120,55,0)');
        ctx.fillStyle = lg;
        ctx.beginPath();
        ctx.moveTo(-46, 0); ctx.quadraticCurveTo(18, -5.2, 88, -1.2);
        ctx.quadraticCurveTo(20, 3.4, -46, 0);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  window.EmberArt = Art;
  Art.init();
})();
