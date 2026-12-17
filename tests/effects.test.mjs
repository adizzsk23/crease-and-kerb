import test from 'node:test';
import assert from 'node:assert/strict';
import { Effects } from '../src/effects.js';

function play(six, facing) {
  const fx = new Effects();
  fx.env = { screenW: 1536, screenH: 864, floorY: 816, fullscreen: false, win: null };
  const popups = [];
  const original = fx.popup.bind(fx);
  fx.popup = (text, x, y, size) => {
    const item = original(text, x, y, size);
    popups.push({ text, item, x });
    return item;
  };
  fx.shot({ x: 700, y: 812, facing, six, petX: 660, petY: 816 });
  let shown = false;
  for (let t = 0; t < 20 && fx.alive; t += 1 / 60) {
    fx.update(1 / 60);
    shown ||= popups.some((p) => fx.items.includes(p.item));
  }
  return { fx, popups, shown };
}

for (const six of [true, false]) {
  for (const facing of [1, -1]) {
    test(`${six ? 'SIX' : 'FOUR'} facing ${facing}: popup is shown, everything ends`, () => {
      const { fx, popups, shown } = play(six, facing);
      assert.equal(popups.length, 1);
      assert.equal(popups[0].text, six ? 'SIX!' : 'FOUR!');
      assert.ok(shown, 'the popup reached the live effects list');
      assert.ok((popups[0].x - 768) * facing > 0, 'on the side the ball went');
      assert.equal(fx.alive, false);
    });
  }
}

test('a FOUR is hit along the ground', () => {
  const fx = new Effects();
  fx.env = { screenW: 1536, screenH: 864, floorY: 816, fullscreen: false, win: null };
  const ys = [];
  const g = { save() {}, restore() {}, fillRect: (x, y) => ys.push(y) };
  fx.shot({ x: 700, y: 812, facing: -1, six: false, petX: 740, petY: 816 });
  const [ball] = fx.items;
  for (let t = 0; t < 0.5; t += 1 / 60) {
    fx.update(1 / 60);
    if (fx.items.includes(ball)) ball.draw(g);
  }
  assert.ok(Math.min(...ys) > 816 - 20, `rose to ${816 - Math.min(...ys)}px`);
});
