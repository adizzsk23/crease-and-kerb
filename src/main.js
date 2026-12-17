// Boot, render loop, pointer input and hitbox sync.
import { Pet } from './pet.js';
import { Effects, drawZzz } from './effects.js';
import { getCharacter } from './characters/index.js';
import { ART, MARGIN, ANCHOR_X, ANCHOR_Y } from './characters/art.js';
import * as sound from './sound.js';

const DRAG_DISTANCE = 6;
const HOLD_MS = 350;
const CHARGE_MS = 1000;
const THROW_WINDOW_MS = 100;
const HITBOX_INTERVAL_MS = 33;
const CALM_FRAME_MS = 50;
const HIT_PAD = 4;

const canvas = document.getElementById('stage');
const ctx = canvas.getContext('2d');
const artCanvas = document.createElement('canvas');
artCanvas.width = artCanvas.height = ART;
const art = artCanvas.getContext('2d');

const tauri = window.__TAURI__;
const invoke = tauri ? tauri.core.invoke : async () => null;

let dpr = 1;
let pix = 2; // device px per art pixel
let visible = true;
let press = null; // the current pointer interaction
let dirty = true; // redraw even if nothing seems to have changed

const effects = new Effects();
const pet = new Pet(getCharacter('stokes'), {
  hooks: {
    contact: (six) => {
      const [cx, cy] = pet.character.contact[six ? 'six' : 'four'];
      effects.shot({
        x: pet.x + pet.facing * (cx - ANCHOR_X) * unit(),
        y: pet.y + (cy - ANCHOR_Y) * unit(),
        facing: pet.facing, six, petX: pet.x, petY: pet.y,
      });
    },
    dust: () => effects.dust(pet.x, pet.y, pet.facing),
    land: (speed) => { if (speed > 500) effects.thud(pet.x, pet.y); },
  },
});

/** CSS px per art pixel. */
const unit = () => pix / dpr;

function resize() {
  dpr = window.devicePixelRatio || 1;
  pix = Math.max(2, Math.round(2.4 * dpr));
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  effects.unit = unit();
  pet.height = 34 * unit();
  pet.rebuildSurfaces();
  dirty = true;
  wake();
}

// ---------------------------------------------------------------- input

function petBox() {
  const u = unit();
  return { x: pet.x - 9 * u, y: pet.y - 34 * u, w: 18 * u, h: 34 * u };
}

function overPet(x, y) {
  if (!visible || pet.state === 'gone') return false;
  const b = petBox();
  return x >= b.x - HIT_PAD && x <= b.x + b.w + HIT_PAD
    && y >= b.y - HIT_PAD && y <= b.y + b.h + HIT_PAD;
}

const chargeOf = (p) => Math.min(1, Math.max(0, (performance.now() - p.at - HOLD_MS) / CHARGE_MS));

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || press || !overPet(e.clientX, e.clientY) || pet.busy) return;
  sound.unlockAudio();
  canvas.setPointerCapture(e.pointerId);
  press = {
    kind: 'pending', id: e.pointerId, at: performance.now(),
    x: e.clientX, y: e.clientY, dx: pet.x - e.clientX, dy: pet.y - e.clientY, samples: [],
  };
  pet.steady();
  wake();
});

canvas.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.id) return;
  if (e.buttons === 0) { // the release was lost somewhere
    endPress();
    return;
  }
  if (press.kind === 'pending'
      && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_DISTANCE) {
    press.kind = 'drag';
    pet.grab();
  }
  if (press.kind === 'drag') {
    addSample(e);
    pet.dragTo(e.clientX + press.dx, e.clientY + press.dy);
  }
  wake();
});

function addSample(e) {
  const now = performance.now();
  press.samples.push({ t: now, x: e.clientX, y: e.clientY });
  press.samples = press.samples.filter((s) => now - s.t <= THROW_WINDOW_MS);
}

function throwVelocity(samples) {
  const now = performance.now();
  const recent = samples.filter((s) => now - s.t <= THROW_WINDOW_MS);
  if (recent.length < 2) return [0, 0];
  const a = recent[0], b = recent[recent.length - 1];
  const dt = Math.max(0.008, (b.t - a.t) / 1000);
  return [(b.x - a.x) / dt, (b.y - a.y) / dt];
}

/** `cancelled`: the system took the pointer away, so do not count it as a click. */
function endPress(cancelled = false) {
  const p = press;
  if (!p) return;
  press = null;
  if (p.kind === 'drag') {
    pet.throwWith(...(cancelled ? [0, 0] : throwVelocity(p.samples)));
  } else if (p.kind === 'charge') {
    if (pet.state !== 'charge') return; // his floor vanished mid-charge
    const charge = chargeOf(p);
    if (cancelled) pet.set('idle', 1);
    else pet.slog(charge >= 1 || Math.random() < 0.35 + 0.5 * charge);
  } else if (!cancelled) {
    pet.slog(Math.random() < 0.35);
  }
  wake();
}

canvas.addEventListener('pointerup', (e) => {
  if (press && e.pointerId === press.id) {
    if (press.kind === 'drag') addSample(e);
    endPress();
  }
});
canvas.addEventListener('pointercancel', () => endPress(true));
canvas.addEventListener('lostpointercapture', () => endPress(true));
window.addEventListener('contextmenu', (e) => e.preventDefault());

function updatePress(dt) {
  if (!press) return;
  if (press.kind === 'pending' && performance.now() - press.at > HOLD_MS && pet.startCharge()) {
    press.kind = 'charge';
  }
  if (press.kind === 'drag') {
    const [vx] = throwVelocity(press.samples);
    pet.swing += (vx - pet.swing) * Math.min(1, dt * 12);
  }
}

// ---------------------------------------------------------------- hitboxes

let sentKey = '';
let sentAt = 0;

function syncHitboxes(now) {
  if (!tauri || !pet.env) return;
  let rects = [];
  if (press) rects = [{ x: 0, y: 0, w: pet.env.screenW, h: pet.env.screenH }];
  else if (visible && pet.state !== 'gone') rects = [petBox()];
  const key = rects.map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)}`).join();
  if (key === sentKey || now - sentAt < HITBOX_INTERVAL_MS) return;
  sentKey = key;
  sentAt = now;
  invoke('set_hitboxes', { rects }).catch(() => { sentKey = ''; });
}

// ---------------------------------------------------------------- drawing

function drawPet() {
  const pose = pet.character.pose(pet.state, pet.t, pet);
  pet.character.draw(art, pose, pet.facing < 0);
  let x = Math.round(pet.x * dpr), y = Math.round(pet.y * dpr);
  if (pet.state === 'celebrate') { // two quick jumps
    y -= Math.round(Math.abs(Math.sin((pet.t / 0.4) * Math.PI)) * 6) * pix;
  } else if (pet.state === 'wobble') {
    x += (Math.floor(pet.t / 0.033) % 2 ? 1 : -1) * pix;
  }
  ctx.setTransform(pet.facing, 0, 0, 1, x, y);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(artCanvas, -(ANCHOR_X + MARGIN) * pix, -(ANCHOR_Y + MARGIN) * pix,
    ART * pix, ART * pix);
}

function drawChargeBar(charge) {
  const u = unit();
  const w = 20 * u, h = 3 * u, x = pet.x - w / 2, y = pet.y - 47 * u;
  ctx.fillStyle = '#1B2340';
  ctx.fillRect(x - u, y - u, w + 2 * u, h + 2 * u);
  ctx.fillStyle = charge >= 1 ? '#E5383B' : charge > 0.5 ? '#FFE14D' : '#2E9BE6';
  ctx.fillRect(x, y, w * charge, h);
}

/** Changes whenever the picture would. */
function frameKey() {
  if (!visible) return 'hidden';
  const pose = pet.character.pose(pet.state, pet.t, pet);
  return [Math.round(pet.x * dpr), Math.round(pet.y * dpr), pet.facing, pet.state,
    JSON.stringify(pose)].join('|');
}

let lastKey = '';

function render() {
  const animating = effects.alive || (visible && ['sleep', 'charge', 'celebrate', 'wobble'].includes(pet.state));
  const key = frameKey();
  if (!animating && !dirty && key === lastKey) return;
  lastKey = key;
  // One more draw after the last effect dies, to clear it.
  dirty = effects.alive;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (visible && pet.env && pet.state !== 'gone') {
    drawPet();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (pet.state === 'sleep') {
      drawZzz(ctx, pet.x, pet.y - 28 * unit(), pet.t, pet.facing);
    }
    if (press && press.kind === 'charge') drawChargeBar(chargeOf(press));
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  effects.draw(ctx);
}

// ---------------------------------------------------------------- loop

let lastTime = 0;
let frameId = 0;
let timerId = 0;

/** Run a frame as soon as possible, cutting short any slow or stopped wait. */
function wake() {
  clearTimeout(timerId);
  timerId = 0;
  if (!frameId) frameId = requestAnimationFrame(frame);
}

function frame(now) {
  frameId = 0;
  const calm = pet.calm && !press && !effects.alive;
  // Slow ticks may take bigger steps: nothing is moving, only timers run.
  const dt = Math.min((now - lastTime) / 1000, calm ? 0.25 : 0.05);
  lastTime = now;
  if (visible) {
    updatePress(dt);
    pet.update(dt);
  }
  effects.update(dt);
  render();
  syncHitboxes(now);

  if (!effects.alive && (!visible || pet.state === 'gone')) {
    // Nothing to do until an event calls wake(), except a throttled hitbox update.
    if (tauri && sentKey !== '') timerId = setTimeout(wake, HITBOX_INTERVAL_MS);
    return;
  }
  if (pet.calm && !press && !effects.alive) timerId = setTimeout(wake, CALM_FRAME_MS);
  else wake();
}

// ---------------------------------------------------------------- events

function onEnv(env) {
  if (!env) return;
  effects.env = env;
  const before = pet.env;
  pet.setEnv(env);
  // Focus changes to a window he can't see are common; only wake if it matters.
  if (!before || !pet.calm || pet.surface || before.fullscreen !== env.fullscreen) wake();
}

function onMode(mode) {
  if (visible && pet.state !== 'gone') effects.puff(pet.x, pet.y - 17 * unit());
  pet.setCharacter(getCharacter(mode));
  dirty = true;
  wake();
}

function onVisible(on) {
  if (on === visible) return;
  if (press) endPress(true);
  visible = on;
  if (pet.env && pet.state !== 'gone') effects.puff(pet.x, pet.y - 17 * unit());
  dirty = true;
  wake();
}

async function boot() {
  window.addEventListener('resize', resize);
  if (!tauri) {
    resize();
    const demo = await import('./demo.js');
    demo.start({ pet, effects, onEnv, onMode, onVisible, overPet, wake, canvas });
    return;
  }
  const { listen } = tauri.event;
  // Listen before asking for the current values, so no change can slip between.
  await Promise.all([
    listen('env', (e) => onEnv(e.payload)),
    listen('mode', (e) => onMode(e.payload)),
    listen('visible', (e) => onVisible(e.payload)),
    listen('sound', (e) => sound.setSoundEnabled(e.payload)),
  ]);
  const state = await invoke('get_state');
  sound.setSoundEnabled(state.sound);
  pet.setCharacter(getCharacter(state.mode));
  visible = state.visible;
  resize();
  onEnv(await invoke('get_env'));
}

boot();
