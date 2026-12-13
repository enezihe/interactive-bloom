// Drifting Petals
// Mounds of petals rest on the floor of a pastel room. When a visitor moves in front
// of the screen, nearby petals lift off and swirl; the longer the movement lasts,
// the more petals join in. When the visitor leaves, the petals drift back to their mounds.

import * as THREE from 'three';
import { MotionDetector } from '../shared/motion.js';
import { toast, toggleFullscreen, onExhibitionMode, onKeys } from '../shared/ui.js';

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ---------- tuning ---------- */
const N = 12000;          // number of petals
const LIFT_MIN = 0.3;     // share of petals that can lift when movement starts
const LIFT_MAX = 0.88;    // share reached while movement continues (the rest keep the mound visible)
const BUILD_TIME = 2.2;   // seconds of movement to reach full energy
const COOL_TIME = 3;      // seconds for the energy to fade once movement stops
const REACH_GROW = 1.1;   // how much the reach radius grows at full energy
const LIFT_POWER = 1.6;   // lift and swirl strength: how high petals fly
const SPREAD = 2;         // how far petals scatter sideways and in depth
const LIFT_RATE = 4;      // per-second chance that a petal inside the reach lifts off
const GRAVITY = 2.4;      // kept low so petals glide down
const DRAG = 1.3;         // air resistance
const HOME_PULL = 2.2;    // pull towards the petal's own spot while falling
const HOME_NEAR = 0.3;    // a petal only settles when it is this close to its spot
const POINTER_R = 1.0;    // pointer reach (scene units)
const CAMERA_R = 0.8;     // reach of one camera cell

/* ---------- scene ---------- */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
// soft shadows: the sun's shadow map is sampled with a blur
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const BG = 0xf3dff0;
scene.background = new THREE.Color(BG);
scene.fog = new THREE.Fog(BG, 9, 22);
const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);

// the room: a pastel box seen from the inside
const room = new THREE.Mesh(
  new THREE.BoxGeometry(12, 6.6, 18),
  new THREE.MeshStandardMaterial({ color: 0xf2d9ee, roughness: 0.95, side: THREE.BackSide })
);
room.position.set(0, 3.3, 1);
room.receiveShadow = true;
scene.add(room);

// light strips on the ceiling add a sense of depth
for (let i = 0; i < 5; i++) {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.06, 0.5), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  bar.position.set(0, 6.56, -6.2 + i * 2.3);
  scene.add(bar);
}

// A pastel look needs low contrast: strong ambient light lifts the faces turned away
// from the sun, and the sun only adds a little shape.
scene.add(new THREE.AmbientLight(0xfff2fb, 1.25));
scene.add(new THREE.HemisphereLight(0xffffff, 0xf3c9e9, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.25);
sun.position.set(3, 8, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 5;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -4, near: 0.5, far: 22 });
scene.add(sun);
const fill = new THREE.DirectionalLight(0xffd9f2, 0.45);
fill.position.set(-5, 2.5, 6);
scene.add(fill);

/* ---------- mound shapes ---------- */
const MOUNDS = [
  { x: -2.5, z: -0.1, h: 1.45, r: 1.15, colors: ['#b9a4f0', '#9d8be6', '#d5c8fa'] }, // lavender
  { x: -0.7, z: -0.8, h: 2.5,  r: 1.4,  colors: ['#ffb199', '#ff9478', '#ffd0bf'] }, // peach
  { x: 1.15, z: 0.15, h: 1.8,  r: 1.2,  colors: ['#9fe3c6', '#7fd4b4', '#c9f2e2'] }, // mint
  { x: 2.8,  z: -0.5, h: 1.15, r: 1.0,  colors: ['#9cc9f5', '#7fb4ee', '#c7e1fb'] }, // sky blue
];
const moundHeight = (m, x, z) => m.h * Math.exp(-((x - m.x) ** 2 + (z - m.z) ** 2) / (m.r * m.r) * 1.6);
function heightAt(x, z) {
  let h = 0;
  for (const m of MOUNDS) { const w = moundHeight(m, x, z); if (w > h) h = w; }
  return h;
}
// colour of the mound a point belongs to, with a few cream petals mixed in
function colorAt(x, z) {
  if (Math.random() < 0.08) return '#fff4e0';
  let total = 0;
  const weights = MOUNDS.map(m => { const w = moundHeight(m, x, z) ** 3 + 1e-6; total += w; return w; });
  let r = Math.random() * total;
  for (let i = 0; i < MOUNDS.length; i++) {
    r -= weights[i];
    if (r <= 0) return MOUNDS[i].colors[Math.floor(rand(0, 3))];
  }
  return MOUNDS[0].colors[0];
}

/* ---------- petals ---------- */
// One petal shape: a slightly cupped surface with tapered tips.
// Every petal shares this geometry; the GPU draws it N times (instancing).
const geo = new THREE.PlaneGeometry(1, 0.62, 4, 2);
{
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) * (1 - 1.9 * x * x);
    p.setY(i, y);
    p.setZ(i, x * x * 0.5 + y * y * 0.9);
  }
}
geo.rotateX(-Math.PI / 2);
geo.computeVertexNormals();
const mat = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide });
const mesh = new THREE.InstancedMesh(geo, mat, N);
mesh.frustumCulled = false;
mesh.castShadow = true;
mesh.receiveShadow = true;
scene.add(mesh);

// Per-petal state lives in flat typed arrays: fast to loop over every frame.
const px = new Float32Array(N), py = new Float32Array(N), pz = new Float32Array(N);       // position
const vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);       // velocity
const rx = new Float32Array(N), ry = new Float32Array(N), rz = new Float32Array(N);       // rotation
const wx = new Float32Array(N), wy = new Float32Array(N), wz = new Float32Array(N);       // spin
const homeX = new Float32Array(N), homeZ = new Float32Array(N);                           // resting spot
const restX = new Float32Array(N), restZ = new Float32Array(N);                           // resting tilt
const phase = new Float32Array(N), size = new Float32Array(N), settle = new Float32Array(N);
const awake = new Uint8Array(N);       // 1 while the petal is in the air
const weight = new Float32Array(N);    // 0–1: light petals lift first, heavy ones need more energy
const band = new Uint8Array(N);        // energy band the petal belongs to

// Energy: the scene is split into vertical bands. Movement in a band charges it up;
// without movement it drains. This gives the system a short memory.
const BANDS = 24, energy = new Float32Array(BANDS), hot = new Uint8Array(BANDS);
const bandOf = x => clamp(Math.floor((x + 6) / 12 * BANDS), 0, BANDS - 1);

const dummy = new THREE.Object3D(), color = new THREE.Color();
function writeMatrix(i) {
  dummy.position.set(px[i], py[i], pz[i]);
  dummy.rotation.set(rx[i], ry[i], rz[i]);
  dummy.scale.setScalar(size[i]);
  dummy.updateMatrix();
  mesh.setMatrixAt(i, dummy.matrix);
}
for (let i = 0; i < N;) {
  const x = rand(-4.6, 4.6), z = rand(-2.4, 1.9), h = heightAt(x, z);
  if (Math.random() > 0.05 + Math.min(1, h * 1.3)) continue;   // dense on the mounds, sparse on the floor
  px[i] = homeX[i] = x;
  pz[i] = homeZ[i] = z;
  py[i] = Math.max(0.015, h - rand(0, 0.14) * Math.min(1, h));
  rx[i] = restX[i] = rand(-0.55, 0.55);
  rz[i] = restZ[i] = rand(-0.55, 0.55);
  ry[i] = rand(0, 6.283);
  phase[i] = rand(0, 6.283);
  size[i] = rand(0.12, 0.19);
  weight[i] = Math.random();
  band[i] = bandOf(x);
  writeMatrix(i);
  mesh.setColorAt(i, color.set(colorAt(x, z)));
  i++;
}
mesh.instanceMatrix.needsUpdate = true;
mesh.instanceColor.needsUpdate = true;

/* ---------- visitor points ---------- */
// A point on screen is projected onto the vertical plane through the mounds (z = 0).
const ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const hit = new THREE.Vector3(), ndc = new THREE.Vector2();
function toWorld(nx, ny, r, out) {   // nx, ny: screen position 0–1
  ndc.set(nx * 2 - 1, 1 - ny * 2);
  ray.setFromCamera(ndc, camera);
  if (ray.ray.intersectPlane(plane, hit)) out.push({ x: hit.x, y: hit.y, r });
}

const pointer = { nx: 0, ny: 0, active: false };
const movePointer = e => { pointer.nx = e.clientX / W; pointer.ny = e.clientY / H; pointer.active = true; };
canvas.addEventListener('pointermove', movePointer);
canvas.addEventListener('pointerdown', movePointer);
canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') pointer.active = false; });
canvas.addEventListener('pointerleave', () => { pointer.active = false; });

/* ---------- camera ---------- */
const motion = new MotionDetector({ maxCells: 10 });
let frameCount = 0;

async function toggleCamera() {
  const btn = document.getElementById('btnCamera');
  if (motion.active) {
    motion.stop();
    btn.classList.remove('on');
    btn.textContent = 'Camera mode';
    return;
  }
  try {
    await motion.start();
    btn.classList.add('on');
    btn.textContent = 'Camera: on';
    toast('Camera on. Walk past or wave your hand to lift the petals.');
  } catch (e) {
    toast('Camera unavailable. Open the page over localhost and allow camera access. Use the mouse for now.');
  }
}

/* ---------- controls ---------- */
let exhibition = false;
document.getElementById('btnCamera').onclick = toggleCamera;
document.getElementById('btnFullscreen').onclick = toggleFullscreen;
onExhibitionMode(on => {
  exhibition = on;
  if (on) toast('Exhibition mode. F or Esc: exit · K: camera');
});
onKeys({ f: toggleFullscreen, k: toggleCamera });

let W = 0, H = 0;
function resize() {
  W = window.innerWidth;
  H = window.innerHeight;
  if (!W || !H) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  // on narrow screens the camera steps back so every mound stays in view
  camera.position.set(0, 1.9, 8 * Math.max(1, 1.5 / camera.aspect));
  camera.lookAt(0, 1.3, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
window.addEventListener('resize', resize);
resize();

/* ---------- main loop ---------- */
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  if (!W || !H) { resize(); return; }
  const dt = Math.min(0.05, clock.getDelta()), t = clock.elapsedTime;
  if (motion.active && frameCount++ % 2 === 0) motion.step();

  // where the visitors are this frame
  const P = [];
  if (pointer.active && !(exhibition && motion.active)) toWorld(pointer.nx, pointer.ny, POINTER_R, P);
  for (const c of motion.cells) toWorld(c.nx, c.ny, CAMERA_R, P);

  // charge or drain each energy band, then grow each point's reach with its band's energy
  hot.fill(0);
  for (const p of P) { const a = bandOf(p.x - p.r), b = bandOf(p.x + p.r); for (let c = a; c <= b; c++) hot[c] = 1; }
  for (let c = 0; c < BANDS; c++) energy[c] = clamp(energy[c] + (hot[c] ? dt / BUILD_TIME : -dt / COOL_TIME), 0, 1);
  for (const p of P) p.r *= 1 + energy[bandOf(p.x)] * REACH_GROW;

  let dirty = false;
  const dragK = Math.max(0, 1 - DRAG * dt), spinK = Math.max(0, 1 - 0.5 * dt);
  for (let i = 0; i < N; i++) {
    // the visitor point that pushes this petal the hardest
    let force = 0, side = 0;
    const e = energy[band[i]];
    for (const p of P) {
      const dx = px[i] - p.x, dy = py[i] - p.y, d2 = dx * dx + dy * dy;
      if (d2 < p.r * p.r) { const f = 1 - Math.sqrt(d2) / p.r; if (f > force) { force = f; side = dx / p.r; } }
    }

    if (force > 0) {
      if (!awake[i]) {
        // the threshold rises with energy: light petals lift first, the rest follow
        if (weight[i] < LIFT_MIN + (LIFT_MAX - LIFT_MIN) * e && Math.random() < force * LIFT_RATE * (1 + 2 * e) * dt) {
          awake[i] = 1;
          settle[i] = 0;
          vy[i] = rand(1.4, 3) * (0.5 + force) * LIFT_POWER;
          vx[i] = (side * 1.4 + rand(-0.8, 0.8)) * SPREAD;
          vz[i] = rand(-0.6, 0.9) * SPREAD;
          wx[i] = rand(-6, 6); wy[i] = rand(-4, 4); wz[i] = rand(-6, 6);
        }
      } else {   // while the visitor stays, a swirl keeps the petal in the air
        vy[i] += 4.4 * force * LIFT_POWER * dt;
        vx[i] += (side * 1.8 + Math.sin(t * 3 + phase[i]) * 1.6) * SPREAD * dt;
        vz[i] += Math.cos(t * 2.6 + phase[i]) * 1.2 * SPREAD * dt;
        wx[i] += rand(-8, 8) * dt;
        wz[i] += rand(-8, 8) * dt;
      }
    }

    if (awake[i]) {
      vy[i] -= GRAVITY * dt;
      vx[i] += Math.sin(t * 2.3 + phase[i]) * 0.9 * dt;          // gliding sway
      vz[i] += Math.cos(t * 1.9 + phase[i] * 1.3) * 0.7 * dt;
      if (force === 0) { vx[i] += (homeX[i] - px[i]) * HOME_PULL * dt; vz[i] += (homeZ[i] - pz[i]) * HOME_PULL * dt; }
      vx[i] *= dragK; vy[i] *= dragK; vz[i] *= dragK;
      px[i] = clamp(px[i] + vx[i] * dt, -5.6, 5.6);
      py[i] += vy[i] * dt;
      pz[i] = clamp(pz[i] + vz[i] * dt, -3.5, 3.2);
      if (py[i] > 6.2) { py[i] = 6.2; vy[i] = -Math.abs(vy[i]) * 0.3; }   // ceiling
      rx[i] += wx[i] * dt; ry[i] += wy[i] * dt; rz[i] += wz[i] * dt;
      wx[i] *= spinK; wy[i] *= spinK; wz[i] *= spinK;

      const ground = heightAt(px[i], pz[i]) + 0.02;
      if (py[i] <= ground) {
        py[i] = ground;
        const ex = homeX[i] - px[i], ez = homeZ[i] - pz[i], far = Math.hypot(ex, ez);
        if (force < 0.05 && vy[i] <= 0 && far < HOME_NEAR) {
          awake[i] = 0; settle[i] = 1; vx[i] = vy[i] = vz[i] = 0;          // back home
        } else if (force < 0.05 && vy[i] <= 0) {
          // landed on the wrong mound: hop once more towards its own spot
          vy[i] = rand(0.7, 1.3);
          vx[i] += ex / far * rand(0.6, 1.2);
          vz[i] += ez / far * rand(0.6, 1.2);
        } else if (vy[i] < 0) vy[i] = 0;
      }
      writeMatrix(i); dirty = true;
    } else if (force > 0) {   // petals that have not lifted yet rustle in place
      const a = 0.35 * force * (0.4 + e);
      rx[i] = restX[i] + Math.sin(t * 11 + phase[i]) * a;
      rz[i] = restZ[i] + Math.cos(t * 9 + phase[i] * 1.7) * a;
      settle[i] = 0.4;
      writeMatrix(i); dirty = true;
    } else if (settle[i] > 0) {   // after landing, ease back to the resting tilt
      settle[i] -= dt * 1.5;
      const k = Math.min(1, 7 * dt);
      rx[i] = Math.atan2(Math.sin(rx[i]), Math.cos(rx[i]));   // wrap angle to -π..π
      rz[i] = Math.atan2(Math.sin(rz[i]), Math.cos(rz[i]));
      rx[i] += (restX[i] - rx[i]) * k;
      rz[i] += (restZ[i] - rz[i]) * k;
      writeMatrix(i); dirty = true;
    }
  }
  if (dirty) mesh.instanceMatrix.needsUpdate = true;
  renderer.render(scene, camera);
}
frame();
