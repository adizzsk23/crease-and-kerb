import test from 'node:test';
import assert from 'node:assert/strict';
import { Pet } from '../src/pet.js';
import { characters } from '../src/characters/index.js';

const ENV = { screenW: 1536, screenH: 864, floorY: 816, fullscreen: false, win: null };
const WIN = { id: 7, x: 400, y: 400, w: 600, h: 300, maximized: false };
const withWin = (over = {}) => ({ ...ENV, win: { ...WIN, ...over } });

/** Small seeded generator, so failures repeat. */
function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

function make(env = ENV, { mode = 'stokes', hooks, seed = 1 } = {}) {
  const pet = new Pet(characters[mode], { height: 82, hooks, rng: seeded(seed) });
  pet.setEnv(env);
  run(pet, (p) => p.surface);
  return pet;
}

function run(pet, until, seconds = 10) {
  for (let t = 0; t < seconds; t += 1 / 60) {
    if (until(pet)) return true;
    pet.update(1 / 60);
  }
  return false;
}

function onWindow(opts) {
  const pet = make(withWin(), opts);
  pet.set('crouch', 0.18);
  assert.ok(run(pet, (p) => p.surface && p.surface.id === 'win:7'), 'hop reaches the window');
  return pet;
}

test('starts by landing on the taskbar, even above a window', () => {
  const pet = make(withWin());
  assert.equal(pet.surface.id, 'floor');
  assert.equal(pet.y, ENV.floorY);
});

test('hops to the middle of a window from anywhere on the floor', () => {
  for (const x of [20, 300, 700, 1500]) {
    const pet = make(withWin());
    pet.x = x;
    pet.set('crouch', 0.18);
    assert.ok(run(pet, (p) => p.surface && p.surface.id === 'win:7'), `from ${x}`);
    assert.ok(Math.abs(pet.x - 700) < 25, `landed at ${pet.x}`);
    assert.equal(pet.y, 400);
  }
});

test('hops onto a window close to the top of the screen', () => {
  const pet = make(withWin({ y: 150 }));
  pet.set('crouch', 0.18);
  assert.ok(run(pet, (p) => p.surface && p.surface.id === 'win:7'));
});

test('rides a window that is dragged', () => {
  const pet = onWindow();
  const { x } = pet;
  pet.setEnv(withWin({ x: 450, y: 350 }));
  assert.equal(pet.x, x + 50);
  assert.equal(pet.y, 350);
  assert.equal(pet.surface.id, 'win:7');
});

for (const [name, env] of [
  ['maximized', withWin({ x: 0, y: 0, w: 1536, h: 816, maximized: true })],
  ['closed', ENV],
  ['replaced by another window', withWin({ id: 8, x: 0, w: 300 })],
]) {
  test(`falls to the taskbar when the window is ${name}`, () => {
    const pet = onWindow();
    pet.setEnv(env);
    assert.equal(pet.state, 'wobble');
    assert.ok(run(pet, (p) => p.surface));
    assert.equal(pet.surface.id, 'floor');
  });
}

test('lands on the newly focused window if it is below him', () => {
  const pet = onWindow();
  pet.setEnv(withWin({ id: 8, y: 600 }));
  assert.ok(run(pet, (p) => p.surface));
  assert.equal(pet.surface.id, 'win:8');
});

test('leaves for fullscreen and drops back onto the taskbar', () => {
  const pet = onWindow();
  pet.setEnv({ ...withWin({ x: 0, y: 0, w: 1536, h: 864 }), fullscreen: true });
  assert.ok(run(pet, (p) => p.state === 'gone'));
  pet.setEnv(withWin());
  assert.equal(pet.y, 0);
  assert.ok(run(pet, (p) => p.surface));
  assert.equal(pet.surface.id, 'floor');
});

test('a throw bounces off the wall and ends on the floor', () => {
  const pet = make();
  pet.grab();
  pet.dragTo(1300, 500);
  pet.throwWith(9000, -100);
  assert.ok(Math.hypot(pet.vx, pet.vy) <= 3000.001);
  assert.ok(run(pet, (p) => p.vx < 0), 'bounced');
  assert.ok(run(pet, (p) => p.surface));
  assert.equal(pet.y, ENV.floorY);
});

test('released on the floor, he stays on it', () => {
  const pet = make();
  pet.grab();
  pet.dragTo(500, 2000);
  pet.throwWith(0, 2500);
  assert.ok(run(pet, (p) => p.surface));
  assert.equal(pet.y, ENV.floorY);
});

test('a slog makes contact once and ignores clicks until done', () => {
  const hits = [];
  const pet = make(ENV, { hooks: { contact: (six) => hits.push(six) } });
  pet.steady();
  assert.ok(pet.slog(true));
  assert.equal(pet.slog(true), false);
  assert.ok(run(pet, (p) => p.state === 'celebrate'));
  assert.ok(run(pet, (p) => p.state === 'idle'));
  assert.deepEqual(hits, [true]);
});

test('a charged slog skips the backlift', () => {
  let at = null;
  const pet = make(ENV, { hooks: { contact: () => { at = time; } } });
  let time = 0;
  pet.steady();
  pet.startCharge();
  pet.slog(true);
  for (; time < 1 && at === null; time += 1 / 60) pet.update(1 / 60);
  assert.ok(at < 0.15, `contact after ${at}`);
});

test('focus mode drops him off a window and keeps him off', () => {
  const pet = onWindow();
  pet.setCharacter(characters.hamilton);
  assert.ok(run(pet, (p) => p.surface));
  assert.equal(pet.surface.id, 'floor');
  for (let i = 0; i < 60 * 600; i++) {
    pet.update(1 / 60);
    assert.notEqual(pet.surface?.id, 'win:7');
  }
});

test('an hour of simulated life: every behaviour, always on screen', () => {
  const pet = make(withWin(), { seed: 42 });
  const seen = new Set();
  for (let i = 0; i < 60 * 3600; i++) {
    pet.update(1 / 60);
    seen.add(pet.state);
    if (pet.surface) seen.add(pet.surface.id);
    assert.ok(Number.isFinite(pet.x) && pet.x >= 12 && pet.x <= 1524, `x ${pet.x}`);
    assert.ok(pet.y <= ENV.floorY && pet.y > 0, `y ${pet.y}`);
  }
  for (const s of ['idle', 'walk', 'run', 'shadow', 'sit', 'sleep', 'crouch', 'fall', 'land',
    'floor', 'win:7']) {
    assert.ok(seen.has(s), `never saw ${s}`);
  }
});

test('shots go left, but to the right from the left fifth of the screen', () => {
  for (const [x, facing] of [[1500, -1], [700, -1], [320, -1], [290, 1], [20, 1]]) {
    const pet = make();
    pet.steady();
    pet.x = x;
    pet.slog(false);
    assert.equal(pet.facing, facing, `at ${x}`);
  }
});

test('the downswing goes down past the pads, not over his head', () => {
  let lowest = -Infinity;
  for (let t = 0.35; t <= 0.45; t += 0.005) {
    const { bat } = characters.stokes.pose('slog', t);
    lowest = Math.max(lowest, Math.sin((bat.angle * Math.PI) / 180));
  }
  assert.ok(lowest > 0.95);
});

test('both shots finish with the bat held up in front, the SIX higher', () => {
  const end = (six) => characters.stokes.pose('slog', 1.1, { six });
  for (const six of [true, false]) {
    assert.ok(Math.sin((end(six).bat.angle * Math.PI) / 180) < -0.9);
  }
  assert.ok(end(true).frontHand[1] < end(false).frontHand[1]);
});
