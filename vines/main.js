// Blooming Vines
// Soft vines grow from the top and bottom of a white screen. Buds near a visitor open
// into flowers, each playing a note from a pentatonic scale, then close again a few
// seconds after the visitor moves on. Floor markers make a whole vine bloom at once.

import { MotionDetector } from '../shared/motion.js';
import { toast, toggleFullscreen, onExhibitionMode, onKeys } from '../shared/ui.js';

const canvas = document.getElementById('scene'), ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = 1, SC = 1, PR = 120;   // SC: drawing scale, PR: pointer reach in px
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const now = () => performance.now() / 1000;
const easeOutBack = x => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const smooth = x => x * x * (3 - 2 * x);

/* ---------- tuning ---------- */
// How long a flower stays open (seconds). Near a visitor it is short but keeps renewing;
// a click or floor-marker wave stays longer.
const HOLD_NEAR = [1.6, 2.6], HOLD_BURST = [5, 8];
const CAMERA_REACH = 0.75;   // camera cell reach, as a multiple of the cell size

/* ---------- palette and sprites ---------- */
// [hue, saturation, lightness]: the same pastel family as Drifting Petals
// (lavender, peach, mint, sky blue, blush)
const HUES = [[255, 72, 79], [250, 64, 72], [14, 100, 80], [13, 100, 74], [154, 56, 76], [157, 51, 66], [210, 81, 79], [211, 78, 72], [330, 80, 84]];
const WEIGHTS = [2, 2, 2, 2, 2, 2, 2, 2, 1];
const BG = '#fbf8fb';
const INK = [150, 125, 190];   // soft lilac used for markers, rings and presence glows
function pickColor() {
  const total = WEIGHTS.reduce((a, b) => a + b, 0), r = Math.random() * total;
  let s = 0;
  for (let i = 0; i < WEIGHTS.length; i++) { s += WEIGHTS[i]; if (r < s) return i; }
  return 0;
}
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }

// Flowers and buds are drawn once into small offscreen canvases (sprites) and then stamped.
function flowerSprite([h, s, l]) {
  const S = 128, c = makeCanvas(S), g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  // a soft drop shadow instead of a neon glow keeps the flower calm on a light background
  g.shadowColor = 'rgba(110,80,130,0.16)';
  g.shadowBlur = 8;
  g.shadowOffsetY = 3;
  for (let i = 0; i < 5; i++) {
    g.save();
    g.rotate(i * Math.PI * 2 / 5 + rand(-0.08, 0.08));
    const grd = g.createRadialGradient(0, -10, 2, 0, -24, 32);
    grd.addColorStop(0, `hsla(${h},${s}%,${Math.min(96, l + 14)}%,0.95)`);
    grd.addColorStop(0.5, `hsla(${h},${s}%,${l}%,0.92)`);
    grd.addColorStop(1, `hsla(${h},${s}%,${l - 8}%,0.88)`);
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(-21, -9, -23, -40, -3, -44); g.quadraticCurveTo(0, -41, 3, -44);
    g.bezierCurveTo(23, -40, 21, -9, 0, 0); g.fill();
    g.restore();
  }
  g.shadowBlur = 2; g.shadowOffsetY = 0; g.shadowColor = 'rgba(200,150,90,.35)'; g.fillStyle = 'rgb(255,236,200)';
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; g.beginPath(); g.arc(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 1.7, 0, 7); g.fill(); }
  return c;
}
function budSprite([h, s, l]) {
  const S = 48, c = makeCanvas(S), g = c.getContext('2d');
  g.translate(S / 2, S / 2);
  g.shadowColor = 'rgba(110,80,130,0.14)';
  g.shadowBlur = 5;
  g.shadowOffsetY = 2;
  const grd = g.createRadialGradient(0, -3, 1, 0, 0, 10);
  grd.addColorStop(0, `hsl(${h},${s}%,${Math.min(96, l + 12)}%)`);
  grd.addColorStop(1, `hsl(${h},${s}%,${l - 6}%)`);
  g.fillStyle = grd; g.beginPath(); g.ellipse(0, 0, 5.6, 8.4, 0, 0, 7); g.fill();
  return c;
}
const FLOWERS = HUES.map(flowerSprite), BUDS = HUES.map(budSprite);

/* ---------- vines ---------- */
// Bud states: 0 bud → 1 opening → 2 open (holding) → 3 closing → 0 bud
let vines = [], buds = [], markers = [], stemLayer = null, dust = [];
function addBud(v, x, y, ang, order) {
  if (x < -20 || x > W + 20 || y < -20 || y > H - 70) return;
  const b = {
    x, y, ang, order, col: pickColor(),
    budSize: rand(0.75, 1.15) * SC, flowerSize: rand(24, 42) * SC, rot: rand(0, 6.28),
    state: 0, p: 0, pending: -1, hold: 0, holdRange: HOLD_BURST, twinkle: rand(0, 6.28),
  };
  v.buds.push(b); buds.push(b);
}
function makeTwig(v, x, y, ang, side, step, progress, k) {
  let ta = ang + side * rand(0.55, 1.05);
  const len = Math.max(2, Math.round(rand(3, 8) * (1 - progress * 0.45)));
  const pts = [[x, y]];
  let tx = x, ty = y, budSide = Math.random() < 0.5 ? 1 : -1;
  const st = step * 0.85;
  for (let j = 0; j < len; j++) {
    ta += (ang - ta) * 0.12 + rand(-0.06, 0.06);
    tx += Math.cos(ta) * st; ty += Math.sin(ta) * st; pts.push([tx, ty]);
    if (j >= 1 && j < len - 1 && Math.random() < 0.75) {   // short stalks with a bud, alternating sides
      budSide = -budSide;
      const ba = ta + budSide * rand(0.7, 1.2), pl = rand(4, 8) * SC;
      const bx = tx + Math.cos(ba) * pl, by = ty + Math.sin(ba) * pl;
      v.lines.push({ p: [[tx, ty], [bx, by]], w: 1 });
      addBud(v, bx, by, ba, k + j);
    }
  }
  v.lines.push({ p: pts, w: 1.5 });
  addBud(v, tx, ty, ta, k + len);
}
// Procedural vines: a sine-curved main stem with side twigs. Odd vines hang from the top.
function generateVines() {
  vines = []; buds = []; markers = [];
  const count = clamp(Math.round(W / 230), 3, 9), step = clamp(H / 105, 6, 11);
  for (let i = 0; i < count; i++) {
    const fromTop = i % 2 === 1;
    const x0 = (i + 0.5) / count * W + rand(-0.15, 0.15) * W / count;
    const v = { lines: [], buds: [], x0 };
    const n = Math.floor(rand(0.68, 0.92) * H / step), base = fromTop ? Math.PI / 2 : -Math.PI / 2, ph = rand(0, 100);
    let x = x0, y = fromTop ? -6 : H + 6, ang = base;
    const main = [[x, y]];
    let nextTwig = Math.floor(rand(3, 6)), side = Math.random() < 0.5 ? 1 : -1;
    for (let k = 0; k < n; k++) {
      ang = base + Math.sin(k * 0.075 + ph) * 0.42 + Math.sin(k * 0.21 + ph * 1.7) * 0.14;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step; main.push([x, y]);
      if (k >= nextTwig) { nextTwig = k + Math.floor(rand(3, 7)); side = -side; makeTwig(v, x, y, ang, side, step, k / n, k); }
      else if (Math.random() < 0.12) { const ba = ang + (Math.random() < 0.5 ? 1 : -1) * rand(0.8, 1.3); addBud(v, x + Math.cos(ba) * 6 * SC, y + Math.sin(ba) * 6 * SC, ba, k); }
    }
    addBud(v, x, y, ang, n);
    v.lines.unshift({ p: main, w: 2.6 });
    vines.push(v);
    markers.push({ x: x0, y: H - 40, v: vines.length - 1, ph: rand(0, 6), hit: -10 });
  }
  renderStems();
}
// Stems never change, so they are drawn once into an offscreen layer.
function renderStems() {
  stemLayer = makeCanvas(Math.round(W * DPR), Math.round(H * DPR));
  const g = stemLayer.getContext('2d');
  g.scale(DPR, DPR); g.lineCap = 'round'; g.lineJoin = 'round';
  const path = L => { g.beginPath(); g.moveTo(L.p[0][0], L.p[0][1]); for (let i = 1; i < L.p.length; i++) g.lineTo(L.p[i][0], L.p[i][1]); };
  for (const v of vines) for (const L of v.lines) {
    g.shadowColor = 'rgba(90,120,95,.18)'; g.shadowBlur = 4; g.shadowOffsetY = 1.5;
    g.strokeStyle = 'rgba(150,190,155,.95)'; g.lineWidth = L.w * SC; path(L); g.stroke();
  }
  g.shadowBlur = 0; g.shadowOffsetY = 0;
  for (const v of vines) for (const L of v.lines) { g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = Math.max(0.5, L.w * 0.3 * SC); path(L); g.stroke(); }
}

/* ---------- sound: synthesised piano ---------- */
// Notes come only from C major pentatonic (C4–C7), so any number of simultaneous
// flowers still sounds consonant.
let ac = null, master, wet, soundOn = true;
const SCALE = [];
{ const pent = [0, 2, 4, 7, 9]; for (let o = 0; o < 3; o++) for (const s of pent) SCALE.push(261.63 * Math.pow(2, (o * 12 + s) / 12)); SCALE.push(261.63 * 8); }
// a decaying noise burst used as the reverb's impulse response
function impulse(sec) {
  const r = ac.sampleRate, len = Math.floor(r * sec), b = ac.createBuffer(2, len, r);
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
  return b;
}
function initAudio() {
  if (ac) { ac.resume && ac.resume(); return; }
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
  master = ac.createGain(); master.gain.value = 0.85; master.connect(comp); comp.connect(ac.destination);
  const conv = ac.createConvolver(); conv.buffer = impulse(3.8);
  wet = ac.createGain(); wet.gain.value = 0.5; wet.connect(conv); conv.connect(master);
}
// A piano-like tone: a few sine harmonics with a fast attack and a long decay.
function piano(f, vel, pan) {
  if (!ac || !soundOn) return;
  const t = ac.currentTime + 0.01, out = ac.createGain();
  out.gain.value = vel;
  let node = out;
  if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; out.connect(p); node = p; }
  node.connect(master); node.connect(wet);
  const dur = 3 * Math.pow(440 / f, 0.35);
  for (const [k, a] of [[1, 1], [2, 0.42], [3, 0.2], [4, 0.1], [5.03, 0.05], [6.1, 0.025]]) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f * k * (1 + (Math.random() - 0.5) * 0.0015);
    const g = ac.createGain(), d = dur / (1 + (k - 1) * 0.6);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.005);
    g.gain.exponentialRampToValueAtTime(a * 0.35, t + 0.13); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.05);
  }
}
// At most 3 notes per 150 ms; higher flowers play higher notes, panned by position.
const noteTimes = [];
function noteFor(b, t, soft) {
  while (noteTimes.length && t - noteTimes[0] > 0.15) noteTimes.shift();
  if (noteTimes.length >= 3) return;
  noteTimes.push(t);
  const idx = clamp(Math.round((1 - b.y / H) * (SCALE.length - 1)) + Math.floor(rand(-1, 2)), 0, SCALE.length - 1);
  piano(SCALE[idx], (soft ? 0.07 : 0.13) + rand(0, 0.07), (b.x / W * 2 - 1) * 0.7);
}

/* ---------- particles ---------- */
let particles = [], rings = [];
function spawnParticles(x, y, n, col, petal) {
  const [h, s, l] = HUES[col];
  for (let i = 0; i < n; i++) particles.push({
    x: x + rand(-6, 6), y: y + rand(-6, 6), vx: rand(-18, 18), vy: petal ? rand(-5, 10) : rand(-25, 5), g: petal ? 14 : 6,
    life: rand(2, 4.5), max: 4.5, c: `hsl(${h + rand(-15, 15)},${s}%,${l + rand(-10, 8)}%)`, s: rand(1.5, 3.6) * SC,
    rot: rand(0, 6), vr: rand(-3, 3), ph: rand(0, 6), sway: petal ? rand(10, 26) : rand(4, 10), petal,
  });
}

/* ---------- interaction ---------- */
const pointer = { x: -1e4, y: -1e4, active: false };
let camPoints = [], lastInteract = -100, ghostAngle = rand(0, 10), started = false;
function bloomBud(b, t, delay, holdRange = HOLD_BURST) {
  if (b.state === 0 || b.state === 3) { if (b.pending < 0 || b.pending > t + delay) { b.pending = t + delay; b.holdRange = holdRange; } }
  else b.hold = Math.max(b.hold, t + rand(holdRange[0], holdRange[1]));
}
// staggered bloom: buds open with a delay proportional to their distance
function markerBurst(m, t) {
  m.hit = t;
  rings.push({ x: m.x, y: m.y, t0: t, life: 1.6, max: Math.max(W, H) * 0.6 });
  for (const b of vines[m.v].buds) bloomBud(b, t, Math.hypot(b.x - m.x, b.y - m.y) / 650 + rand(0, 0.08));
}
function radialBurst(x, y, t) {
  rings.push({ x, y, t0: t, life: 1.1, max: 260 * SC });
  for (const b of buds) { const d = Math.hypot(b.x - x, b.y - y); if (d < 260 * SC) bloomBud(b, t, d / 600 + rand(0, 0.06)); }
}
canvas.addEventListener('pointermove', e => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true; lastInteract = now(); });
canvas.addEventListener('pointerdown', e => {
  initAudio();
  const t = now();
  lastInteract = t; pointer.x = e.clientX; pointer.y = e.clientY; pointer.active = true;
  for (const m of markers) { if (Math.abs(e.clientX - m.x) < 48 && Math.abs(e.clientY - m.y) < 30) { markerBurst(m, t); return; } }
  radialBurst(e.clientX, e.clientY, t);
});
canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') pointer.active = false; });
canvas.addEventListener('pointerleave', () => { pointer.active = false; });

/* ---------- camera ---------- */
const motion = new MotionDetector({ maxCells: 12 });
let frameCount = 0;
async function toggleCamera() {
  const btn = document.getElementById('btnCamera');
  if (motion.active) { motion.stop(); camPoints = []; btn.classList.remove('on'); btn.textContent = 'Camera mode'; return; }
  try {
    await motion.start();
    btn.classList.add('on'); btn.textContent = 'Camera: on';
    toast('Camera on. Move in front of it and the vines bloom towards you.');
  } catch (e) {
    toast('Camera unavailable. Serve the page from localhost and allow camera access. Use the mouse or touch for now.');
  }
}
function cameraStep() {
  const cellPx = Math.max(W / motion.gridX, H / motion.gridY) * CAMERA_REACH;
  camPoints = motion.step().map(c => ({ x: c.nx * W, y: c.ny * H, r: cellPx }));
  if (camPoints.length) lastInteract = now();
}

/* ---------- controls ---------- */
let exhibition = false;
function toggleSound() {
  initAudio();
  soundOn = !soundOn;
  const btn = document.getElementById('btnSound');
  btn.classList.toggle('on', soundOn);
  btn.textContent = soundOn ? 'Sound: on' : 'Sound: off';
  if (master) master.gain.setTargetAtTime(soundOn ? 0.85 : 0, ac.currentTime, 0.1);
}
function newVines() { generateVines(); particles = []; }
document.getElementById('btnSound').onclick = toggleSound;
document.getElementById('btnCamera').onclick = () => { initAudio(); toggleCamera(); };
document.getElementById('btnNew').onclick = newVines;
document.getElementById('btnFullscreen').onclick = toggleFullscreen;
onExhibitionMode(on => {
  exhibition = on;
  if (on) toast('Exhibition mode. F or Esc: exit · K: camera · N: new vines · S: sound');
});
onKeys({ f: toggleFullscreen, k: () => { initAudio(); toggleCamera(); }, n: newVines, s: toggleSound });
document.getElementById('intro').addEventListener('click', () => {
  initAudio();
  document.getElementById('intro').style.display = 'none';
  started = true;
  const t = now();
  lastInteract = t;
  const m = markers[Math.floor(markers.length / 2)];
  if (m) markerBurst(m, t);
});

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
  SC = clamp(Math.min(W, H) / 800, 0.6, 1.4);
  PR = clamp(Math.min(W, H) * 0.15, 80, 160);
  dust = [];
  for (let i = 0; i < Math.round(W * H / 16000); i++) dust.push({ x: rand(0, W), y: rand(0, H), v: rand(3, 12), s: rand(0.8, 2), c: pickColor(), ph: rand(0, 6) });
  generateVines();
}
let resizeTimer = null;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });
resize();

/* ---------- main loop ---------- */
let last = now();
function frame() {
  const t = now(), dt = Math.min(0.05, t - last);
  last = t;
  if (motion.active && frameCount++ % 2 === 0) cameraStep();

  // presence points: pointer, camera, and an idle "ghost" visitor when nobody is around
  const P = [];
  const pointerOn = pointer.active && !(exhibition && motion.active);
  if (pointerOn) P.push({ x: pointer.x, y: pointer.y, r: PR });
  for (const c of camPoints) P.push(c);
  const idle = started && t - lastInteract > 12 && !motion.active;
  let ghost = null;
  if (idle) {
    ghostAngle += dt * 0.1;
    ghost = { x: W * (0.5 + 0.42 * Math.sin(ghostAngle * 1.3)), y: H * (0.48 + 0.33 * Math.sin(ghostAngle * 2.1 + 1)), r: PR * 0.75, soft: true };
    P.push(ghost);
  }
  for (const b of buds) {
    for (const p of P) {
      const dx = b.x - p.x, dy = b.y - p.y, d2 = dx * dx + dy * dy;
      if (d2 < p.r * p.r) { bloomBud(b, t, Math.sqrt(d2) / p.r * 0.45 + rand(0, 0.12), HOLD_NEAR); b.soft = !!p.soft; break; }
    }
  }

  // bud state machine
  for (const b of buds) {
    if (b.pending > 0 && t >= b.pending) {
      b.pending = -1;
      if (b.state === 0 || b.state === 3) {
        b.state = 1;
        b.hold = t + rand(b.holdRange[0], b.holdRange[1]);
        if (started) noteFor(b, t, b.soft);
        b.soft = false;
        spawnParticles(b.x, b.y, 2, b.col, false);
      }
    }
    if (b.state === 1) { b.p += dt * 1.7; if (b.p >= 1) { b.p = 1; b.state = 2; } }
    else if (b.state === 2) { if (t > b.hold) { b.state = 3; spawnParticles(b.x, b.y, 5, b.col, true); } }
    else if (b.state === 3) { b.p -= dt * 0.9; if (b.p <= 0) { b.p = 0; b.state = 0; } }
  }

  // draw
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1; ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);

  // Additive blending ('lighter') makes glow on black but washes out to white on a light
  // background, so everything is drawn with normal blending.
  for (const d of dust) {
    d.y -= d.v * dt;
    if (d.y < -5) { d.y = H + 5; d.x = rand(0, W); }
    const [h, s, l] = HUES[d.c];
    ctx.globalAlpha = 0.18 + 0.12 * Math.sin(t * 1.5 + d.ph);
    ctx.fillStyle = `hsl(${h},${s}%,${l}%)`;
    ctx.fillRect(d.x, d.y, d.s, d.s);
  }
  ctx.globalAlpha = 1;
  // the layer can be 0×0 if the page loaded before the window had a size
  if (stemLayer && stemLayer.width && stemLayer.height) ctx.drawImage(stemLayer, 0, 0, W, H);

  // floor markers
  for (const m of markers) {
    const k = t - m.hit, pulse = 0.5 + 0.5 * Math.sin(t * 2 + m.ph), flash = k < 1.2 ? 1 - k / 1.2 : 0;
    ctx.save(); ctx.translate(m.x, m.y); ctx.scale(1, 0.32);
    const [ir, ig, ib] = INK;
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${0.3 + 0.25 * pulse + 0.35 * flash})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 28 * SC + pulse * 4, 0, 7); ctx.stroke();
    ctx.strokeStyle = `rgba(${ir},${ig},${ib},${0.12 + 0.12 * pulse})`; ctx.beginPath(); ctx.arc(0, 0, 16 * SC, 0, 7); ctx.stroke();
    if (flash > 0) { ctx.strokeStyle = `rgba(${ir},${ig},${ib},${flash * 0.5})`; ctx.beginPath(); ctx.arc(0, 0, 28 * SC + (1 - flash) * 90, 0, 7); ctx.stroke(); }
    ctx.restore();
  }

  // buds and flowers
  for (const b of buds) {
    const e = b.state === 1 ? easeOutBack(b.p) : smooth(clamp(b.p, 0, 1));
    const budAlpha = 1 - clamp(b.p * 1.6, 0, 1);
    if (budAlpha > 0.01) {
      const s = 48 * 0.9 * b.budSize;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.ang + Math.PI / 2);
      ctx.globalAlpha = budAlpha * (0.72 + 0.28 * Math.sin(t * 2.2 + b.twinkle));
      ctx.drawImage(BUDS[b.col], -s / 2, -s / 2, s, s);
      ctx.restore();
    }
    if (e > 0.02) {
      const s = b.flowerSize * e * 128 / 88;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.rot + (1 - e) * 1.2 + Math.sin(t * 0.8 + b.twinkle) * 0.05);
      ctx.globalAlpha = b.state === 3 ? clamp(b.p * 1.2, 0, 1) : 1;
      ctx.drawImage(FLOWERS[b.col], -s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;

  // particles
  let j = 0;
  for (const p of particles) {
    p.life -= dt;
    if (p.life <= 0 || p.y > H + 10) continue;
    p.vy += p.g * dt * 0.3; p.x += p.vx * dt + Math.sin(t * 2 + p.ph) * p.sway * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
    ctx.globalAlpha = clamp(p.life / p.max * 1.4, 0, 1); ctx.fillStyle = p.c;
    if (p.petal) { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath(); ctx.ellipse(0, 0, p.s * 1.6, p.s * 0.9, 0, 0, 7); ctx.fill(); ctx.restore(); }
    else ctx.fillRect(p.x, p.y, p.s, p.s);
    particles[j++] = p;
  }
  particles.length = j;

  // rings and presence glows
  j = 0;
  for (const r of rings) {
    const k = (t - r.t0) / r.life;
    if (k >= 1) continue;
    ctx.globalAlpha = (1 - k) * 0.3; ctx.strokeStyle = `rgb(${INK.join(',')})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.max * smooth(k), 0, 7); ctx.stroke();
    rings[j++] = r;
  }
  rings.length = j;
  const glow = (x, y, r, a) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${INK.join(',')},${a})`); g.addColorStop(1, `rgba(${INK.join(',')},0)`);
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  };
  if (pointerOn) glow(pointer.x, pointer.y, PR, 0.08);
  for (const c of camPoints) glow(c.x, c.y, c.r * 0.6, 0.06);
  if (ghost) glow(ghost.x, ghost.y, ghost.r, 0.04);
  ctx.globalAlpha = 1;

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
