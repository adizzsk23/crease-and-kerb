// BS 55: procedural pixel art and poses. A blond left-hander. The only text is "55" on
// the shirt and his initials on the bat.
import { ART, MARGIN, px, linePoints, pixelMap, shirtNumber, sampleKeyframes } from './art.js';

const C = {
  jersey: '#2E9BE6', jerseyShade: '#1F76C2', jerseyLight: '#6CC3F5',
  number: '#1B2340',
  trousers: '#23272F', trousersShade: '#14171C',
  shell: '#2A3FA8', shellShade: '#1C2C7A', shellShine: '#4C63D0',
  grille: '#B8C0C8', grilleDark: '#6E7681',
  skin: '#E8B48C', skinShade: '#C98E68',
  hair: '#F2D06B', beard: '#DDA63F', beardDark: '#A9742A',
  ink: '#2B2F3A',
  glove: '#F2F2F2', gloveShade: '#BFC4CA',
  pad: '#2E333D', padShade: '#22262E', padLine: '#6A7380',
  shoe: '#F2F2F2', sole: '#9AA3AD',
  blade: '#E9CF96', bladeEdge: '#B8935A', grip: '#1A1A1A',
  logoDark: '#1B3A8C', logoLight: '#2E9BE6',
};

// H shell, h shell shade, s shine, K skin, k skin shade, E eye,
// Y hair, B beard, b dark beard, G grille, g dark grille
const HEAD = [
  '....HHHHHH.......',
  '..HHHssHHHHH.....',
  '.HHHssHHHHHHH....',
  '.HHssHHHHHHHHH...',
  'HHHsHHHHHHHHHH...',
  'HHHHHHHHHHHHHH...',
  'hHHHHHHHHHHHHHhh.',
  'hhhhhhhhhhhhhhhhh',
  'hHHhkKKKKEKKEK...',
  'hHHhkKKKKEKKEKg..',
  'YHHGGGGGGGGGGGGG.',
  'YYhbBBGBBBGBBGBG.',
  'YYYbBBGBBBGBBGBG.',
  '.YYbBBGBBBGBBGBg.',
  '....bBBBBBBBBB...',
  '.....bbBBBBbb....',
];
const HEAD_COLORS = {
  H: C.shell, h: C.shellShade, s: C.shellShine, K: C.skin, k: C.skinShade, E: C.number,
  Y: C.hair, B: C.beard, b: C.beardDark, G: C.grille, g: C.grilleDark,
};
const HEAD_X = 17;
const HEAD_Y = 14;

// Distances along the bat, measured from the top hand.
const HANDLE_TOP = -2;
const BOTTOM_HAND = 3;
const BLADE_TOP = 5;
const GROUND = 45; // lowest art row the bat may touch

// The blade face, handle end first. B dark blue, S light blue, e edge, w wood.
const BLADE = [
  '.eee.',
  'eBBwe',
  'eBwBe',
  'eBBwe',
  'eBwBe',
  'eBBwe',
  'ewwwe',
  'ewSSe',
  'eSwwe',
  'ewSwe',
  'ewwSe',
  'eSSwe',
  'eeeee',
];
const BLADE_COLORS = { B: C.logoDark, S: C.logoLight, e: C.bladeEdge, w: C.blade };
const REACH = BLADE_TOP + BLADE.length - 1;

/** Turn the bat just enough that its toe rests on the ground, not below it. */
function groundAngle(hand, angle) {
  const rad = (angle * Math.PI) / 180;
  const room = Math.max(0, GROUND - hand[1]);
  if (Math.sin(rad) * REACH <= room + 0.5) return rad;
  const flat = Math.asin(room / REACH);
  return Math.cos(rad) >= 0 ? flat : Math.PI - flat;
}

/** Samples the blade face per art pixel, so the initials turn with the bat. */
function drawBat(g, hand, bat, flip) {
  const rad = groundAngle(hand, bat.angle);
  const cos = Math.cos(rad), sin = Math.sin(rad);
  const hx = Math.round(hand[0]), hy = Math.round(hand[1]);
  for (let dy = -REACH - 3; dy <= REACH + 3; dy++) {
    for (let dx = -REACH - 3; dx <= REACH + 3; dx++) {
      const along = Math.round(dx * cos + dy * sin);
      const across = Math.round(dx * sin - dy * cos);
      if (along >= HANDLE_TOP && along < BLADE_TOP) {
        if (across === 0) px(g, hx + dx, hy + dy, 1, 1, C.grip);
      } else if (along >= BLADE_TOP && along <= REACH && Math.abs(across) <= 2) {
        const color = BLADE_COLORS[BLADE[along - BLADE_TOP][2 + (flip ? -across : across)]];
        if (color) px(g, hx + dx, hy + dy, 1, 1, color);
      }
    }
  }
}

const ARM_HALF = 6.5; // shoulder to elbow, and elbow to hand

/** Where the elbow goes: out towards the bowler for the front arm, tucked back for the other. */
function elbow([x0, y0], [x1, y1], isBack) {
  const d = Math.hypot(x1 - x0, y1 - y0) || 1;
  const bend = Math.min(isBack ? 2 : 3.5, Math.sqrt(Math.max(0, ARM_HALF ** 2 - (d / 2) ** 2)));
  let nx = -(y1 - y0) / d, ny = (x1 - x0) / d;
  const outward = isBack ? -nx + ny : nx - ny * 0.5;
  if (outward < 0) { nx = -nx; ny = -ny; }
  return [(x0 + x1) / 2 + nx * bend, (y0 + y1) / 2 + ny * bend];
}

/** Short sleeve, then bare skin with a few flecks of ink, bent at the elbow. */
function drawArm(g, shoulder, hand, shaded, joint) {
  const [ex, ey] = joint || elbow(shoulder, hand, shaded);
  const points = linePoints(shoulder[0], shoulder[1], ex, ey)
    .concat(linePoints(ex, ey, hand[0], hand[1]).slice(1));
  points.forEach(([x, y]) => px(g, x - 1, y - 1, 2, 2, shaded ? C.skinShade : C.skin));
  points.forEach(([x, y], i) => {
    if (i % 3 === 0) px(g, x - (i % 2), y - 1, 1, 1, C.ink);
  });
  points.slice(0, 3).forEach(([x, y]) => {
    px(g, x - 1, y - 1, 3, 3, shaded ? C.jerseyShade : C.jersey);
  });
}

/** A closed batting glove: padded back, shaded fingers wrapped round the handle. */
function drawGlove(g, hand) {
  px(g, hand[0] - 1, hand[1] - 1, 3, 3, C.glove);
  px(g, hand[0] - 1, hand[1] + 1, 3, 1, C.gloveShade);
  px(g, hand[0] + 1, hand[1], 1, 1, C.gloveShade);
}

/** One leg from the hip down to footY, drawn row by row. `knee` pushes the knee forward. */
function drawLeg(g, hipX, hipY, footX, footY, shaded, knee = 0, heelUp = false) {
  const rows = footY - hipY;
  for (let r = 0; r < rows; r++) {
    const fromFoot = rows - 1 - r;
    const k = r / Math.max(1, rows - 1);
    const x = Math.round(hipX + (footX - hipX) * k + Math.sin(k * Math.PI) * knee);
    const y = hipY + r;
    if (fromFoot === 0) {
      if (heelUp) px(g, x + 3, y, 2, 1, C.sole); // only the toe is down
      else px(g, x, y, 5, 1, C.sole);
    } else if (fromFoot === 1) {
      px(g, x, y, 5, 1, C.shoe);
    } else if (fromFoot <= 4 && r > 0) {
      px(g, x, y, 4, 1, shaded ? C.padShade : C.pad);
      if (fromFoot === 4) px(g, x, y, 5, 1, C.pad); // knee roll
      else if (fromFoot === 3) px(g, x, y, 4, 1, C.padLine);
      else px(g, x + 1, y, 1, 1, C.padLine);
    } else {
      px(g, x, y, 4, 1, shaded ? C.trousersShade : C.trousers);
    }
  }
}

/** A leg stretched out in front of him, seen from the side. */
function drawFlatLeg(g, x, y, shaded) {
  px(g, x, y, 4, 3, shaded ? C.trousersShade : C.trousers);
  px(g, x + 4, y, 7, 3, shaded ? C.padShade : C.pad);
  px(g, x + 4, y, 1, 3, C.padLine);
  px(g, x + 6, y + 1, 5, 1, C.padLine);
  px(g, x + 11, y - 2, 2, 5, C.shoe);
  px(g, x + 13, y - 2, 1, 5, C.sole);
}

// Cycles per second match the ground he covers, so his planted foot does not slide.
const GAIT = {
  walk: { stride: 4, lift: 2, rate: 1.8 },
  run: { stride: 5, lift: 3, rate: 3.9 },
};

/** One foot over a cycle: planted and moving back, then lifted and swung forward. */
function footAt(cycle, stride, lift) {
  const u = ((cycle % 1) + 1) % 1;
  if (u < 0.5) return { x: stride * (1 - 4 * u), up: 0 };
  const k = (u - 0.5) * 2;
  return { x: -stride * Math.cos(k * Math.PI), up: Math.round(Math.sin(k * Math.PI) * lift) };
}

function drawLegs(g, pose) {
  const hip = 38 + (pose.bob || 0);
  const p = pose.legPhase || 0;
  switch (pose.legs) {
    case 'walk':
    case 'run': {
      const { stride, lift } = GAIT[pose.legs];
      const back = footAt(p + 0.5, stride, lift);
      const front = footAt(p, stride, lift);
      drawLeg(g, 20, hip, 21 + back.x, 46 - back.up, true);
      drawLeg(g, 23, hip, 22 + front.x, 46 - front.up, false);
      break;
    }
    case 'sit':
      drawFlatLeg(g, 24, 42, true);
      drawFlatLeg(g, 22, 43, false);
      break;
    case 'tuck': {
      const kick = Math.round(Math.sin(p));
      drawLeg(g, 20, hip, 18 - kick, 44, true);
      drawLeg(g, 24, hip, 26 + kick, 44, false);
      break;
    }
    case 'dangle':
      drawLeg(g, 20, hip, 20 + p, 46, true);
      drawLeg(g, 24, hip, 24 + p * 1.3, 46, false);
      break;
    case 'crouch':
      drawLeg(g, 20, hip, 18, 46, true);
      drawLeg(g, 24, hip, 26, 46, false);
      break;
    default: {
      const [back, front] = pose.feet || [19, 25];
      const shift = Math.round(pose.stride ? pose.lean : 0);
      drawLeg(g, 20 + shift, hip, back, 46, true, 0, pose.stride > 1.5);
      drawLeg(g, 24 + shift, hip, front, 46, false, pose.stride || 0);
    }
  }
}

/** `tilt` leans him forward: the shoulders move that far ahead of the hips. */
function drawTorso(g, y, lean, flip, tilt) {
  for (let r = 0; r < 9; r++) {
    const x = 18 + lean + Math.round(tilt * (1 - r / 8));
    if (r === 0) {
      px(g, x + 1, y, 10, 1, C.jersey);
      continue;
    }
    px(g, x, y + r, 12, 1, r === 8 ? C.jerseyShade : C.jersey);
    px(g, x, y + r, 2, 1, C.jerseyShade);
    if (r < 8) px(g, x + 10, y + r, 1, 1, C.jerseyLight);
  }
  shirtNumber(g, '55', 20 + lean + Math.round(tilt / 2), y + 2, C.number, C.jerseyLight, flip);
}

function draw(g, pose, flip) {
  const bob = Math.round(pose.bob || 0);
  const lean = Math.round(pose.lean || 0);
  const back = pose.backHand.map(Math.round);
  const front = pose.frontHand.map(Math.round);
  const { bat } = pose;
  const batHand = pose.batHand || front;
  const tilt = Math.round(pose.tilt || 0);
  const backShoulder = [20 + lean + tilt, 32 + bob];
  g.setTransform(1, 0, 0, 1, MARGIN, MARGIN);
  g.clearRect(-MARGIN, -MARGIN, ART, ART);
  if (!pose.grip) {
    drawArm(g, backShoulder, back, true);
    drawGlove(g, back);
  }
  // Batting to the right, a left-hander has his back to us: arms and bat go behind him.
  const fromBehind = pose.batting && !flip;
  if (fromBehind) drawArmsOnBat();
  else if (bat && bat.behind) drawBat(g, batHand, bat, flip);
  drawLegs(g, { ...pose, bob });
  drawTorso(g, 29 + bob, lean, flip, tilt);
  pixelMap(g, HEAD, HEAD_X + lean + tilt, HEAD_Y + bob + Math.round(pose.headDy || 0), HEAD_COLORS);
  if (!fromBehind) drawArmsOnBat();

  function drawArmsOnBat() {
    if (pose.grip) drawArm(g, backShoulder, back, true, pose.backElbow);
    drawArm(g, [28 + lean + tilt, 32 + bob], front, false, pose.frontElbow);
    if (bat && !bat.behind) drawBat(g, batHand, bat, flip);
    if (pose.grip) drawGlove(g, back);
    drawGlove(g, front);
  }
}

// ------------------------------------------------------------------ poses

// He is a left-hander, right hand on top. Batting to the left his chest faces us;
// batting to the right we see his back, and draw() puts his arms behind him.
// Angles run downwards through 90 so the bat swings like a pendulum past his pads.
const STANCE = { // crouched, bat tapping behind the back foot
  t: 0, hands: [25, 34], angle: 138, behind: false, bob: 2, lean: 0, tilt: 1, headDy: 0, stride: 0.5,
  feet: [18, 25], frontElbow: [31, 37], backElbow: [20, 37],
};

// The lofted slog, played for SIX. He sinks onto his back leg, clears the front one,
// leans back to get under the ball, then rises through it up onto his toes.
const SLOG = [
  STANCE,
  { t: 0.18, hands: [18, 30], angle: 210, behind: false, bob: 2, lean: -1, tilt: -1, headDy: 0, stride: 0.5,
    feet: [17, 27], frontElbow: [24, 37], backElbow: [13, 33] },
  // Loaded: knees bent, hands high and back.
  { t: 0.35, ease: 0.7, hands: [10, 25], angle: 250, behind: false, bob: 2, lean: -2, tilt: -2, headDy: 0,
    stride: 1.4, feet: [15, 31], frontElbow: [18, 35], backElbow: [9, 32] },
  // Hips go first, the hands follow and the blade lags.
  { t: 0.41, ease: 1.5, hands: [21, 31], angle: 160, behind: false, bob: 2, lean: 1, tilt: -1, headDy: 0,
    stride: 2, feet: [16, 32], frontElbow: [27, 36], backElbow: [16, 36] },
  // Contact in front of the pad, shoulders behind it.
  { t: 0.45, hands: [31, 29], angle: 75, behind: false, bob: 1, lean: 1, tilt: -2, headDy: 0,
    stride: 1.4, feet: [16, 32], frontElbow: [33, 34], backElbow: [25, 36] },
  // Arms thrown out after the ball.
  { t: 0.52, hands: [37, 26], angle: -15, behind: false, bob: 0, lean: 1, tilt: -2, headDy: 0,
    stride: 1, feet: [17, 32], frontElbow: [34, 32], backElbow: [29, 33] },
  // Held like a lofted straight drive: high hands, high front elbow, bat up in front.
  { t: 0.64, hands: [40, 23], angle: -58, behind: false, bob: 0, lean: 2, tilt: -1, headDy: 0,
    stride: 1.6, feet: [18, 32], frontElbow: [39, 31], backElbow: [32, 32] },
  { t: 0.84, ease: 0.6, hands: [41, 20], angle: -92, behind: false, bob: -1, lean: 2, tilt: 1, headDy: 0,
    stride: 1.6, feet: [19, 32], frontElbow: [43, 28], backElbow: [35, 30] },
  { t: 1.1, hands: [41, 20], angle: -97, behind: false, bob: -1, lean: 2, tilt: 1, headDy: 0,
    stride: 1.6, feet: [19, 32], frontElbow: [43, 28], backElbow: [35, 30] },
];
const BACKLIFT = SLOG[2];

/** Both hands on the handle: front arm on top, back arm just below it. */
function grip(hands, angle, behind, rest) {
  const rad = groundAngle(hands, angle);
  return {
    grip: true,
    frontHand: hands,
    backHand: [hands[0] + Math.cos(rad) * BOTTOM_HAND, hands[1] + Math.sin(rad) * BOTTOM_HAND],
    batHand: hands,
    bat: { angle, behind },
    ...rest,
  };
}

// The straight drive, played for FOUR. Same timing as the slog, but he leans into it:
// long stride onto a bent front knee, back heel up, head over the ball, hands ahead of
// the blade to keep it down, then a high front elbow with the bat face up in front.
const DRIVE = [
  STANCE,
  { t: 0.2, hands: [20, 31], angle: 205, bob: 1, lean: -1, tilt: 1, headDy: 0, stride: 0.5,
    feet: [18, 28], frontElbow: [26, 35], backElbow: [16, 34] },
  { t: 0.35, ease: 0.7, hands: [18, 27], angle: 240, bob: 1, lean: 0, tilt: 2, headDy: 0, stride: 1,
    feet: [17, 31], frontElbow: [25, 32], backElbow: [16, 32] },
  { t: 0.41, ease: 1.5, hands: [27, 30], angle: 165, bob: 1, lean: 2, tilt: 3, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [34, 29], backElbow: [22, 34] },
  { t: 0.45, hands: [36, 31], angle: 112, bob: 1, lean: 2, tilt: 4, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [41, 32], backElbow: [30, 36] },
  { t: 0.51, hands: [39, 31], angle: 55, bob: 1, lean: 2, tilt: 4, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [42, 35], backElbow: [34, 37] },
  { t: 0.62, hands: [39, 27], angle: -20, bob: 1, lean: 2, tilt: 4, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [42, 33], backElbow: [35, 36] },
  { t: 0.8, ease: 0.6, hands: [42, 23], angle: -76, bob: 1, lean: 2, tilt: 4, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [44, 30], backElbow: [36, 35] },
  { t: 1.1, hands: [42, 23], angle: -80, bob: 1, lean: 2, tilt: 4, headDy: 1, stride: 2,
    feet: [17, 34], frontElbow: [44, 30], backElbow: [36, 35] },
];

function swing(t, frames = SLOG) {
  const { hands, angle, behind = false, ...body } = sampleKeyframes(frames, t);
  return grip(hands, angle, behind, { ...body, legs: 'stand', batting: true });
}

const SHADOW_SLOWDOWN = 1.4;
const poses = {
  idle: (t) => {
    const bob = Math.floor(t / 0.8) % 2;
    return grip([35, 28], 90, false, { legs: 'stand', bob }); // leaning on his bat
  },
  // Strolling down the pitch, tapping it with the toe of the bat once per stride.
  walk: (t) => {
    const cycle = t * GAIT.walk.rate;
    const sway = Math.sin(cycle * 2 * Math.PI);
    const bob = Math.cos(cycle * 4 * Math.PI) > 0.3 ? 1 : 0; // lowest with his feet apart
    const hand = [32, 29 + bob];
    return {
      legs: 'walk', legPhase: cycle, bob,
      backHand: [18 + sway * 3, 39 + bob - Math.abs(sway)],
      frontHand: hand, batHand: hand,
      bat: { angle: 72 - Math.max(0, sway) * 24, behind: false },
    };
  },
  // Running between the wickets, bat out in front.
  run: (t) => {
    const cycle = t * GAIT.run.rate;
    const sway = Math.sin(cycle * 2 * Math.PI);
    const bob = Math.cos(cycle * 4 * Math.PI) > 0.3 ? 1 : 0;
    const hand = [30 + sway, 35 + bob];
    return {
      legs: 'run', legPhase: cycle, bob, lean: 2,
      backHand: [17 + sway * 3, 36 + bob - Math.abs(sway) * 2],
      frontHand: hand, batHand: hand,
      bat: { angle: 12 + sway * 12, behind: false },
    };
  },
  shadow: (t) => swing(t / SHADOW_SLOWDOWN),
  slog: (t, pet) => swing(t, pet && !pet.six ? DRIVE : SLOG),
  charge: (t) => {
    const { hands: [x, y], angle, behind, ...body } = BACKLIFT;
    return grip([x + (Math.floor(t * 24) % 2), y], angle, behind, { ...body, legs: 'stand', batting: true });
  },
  sit: () => ({
    backHand: [19, 42], frontHand: [30, 41], batHand: [1, 43],
    bat: { angle: 0, behind: true }, legs: 'sit', bob: 5,
  }),
  sleep: (t) => ({
    ...poses.sit(), headDy: 1 + (Math.floor(t / 1.2) % 2),
  }),
  fall: (t) => {
    const up = Math.floor(t / 0.12) % 2 === 0;
    const front = up ? [34, 24] : [33, 35];
    return {
      backHand: up ? [12, 35] : [12, 24], frontHand: front, batHand: front,
      bat: { angle: up ? -50 : 50, behind: false }, legs: 'tuck', legPhase: t * 14,
    };
  },
  dragged: (t, pet) => {
    const swingX = Math.max(-4, Math.min(4, (-pet.swing * pet.facing) / 200));
    return {
      backHand: [15, 14], frontHand: [34, 14], batHand: [17, 12],
      bat: { angle: 0, behind: false }, legs: 'dangle', legPhase: swingX,
    };
  },
  land: () => grip([33, 31], 60, false, { legs: 'crouch', bob: 2 }),
  crouch: () => grip([25, 36], 138, false, { legs: 'crouch', bob: 3 }),
  celebrate: () => ({
    backHand: [16, 25], frontHand: [33, 21], batHand: [33, 21],
    bat: { angle: -75, behind: false }, legs: 'stand',
  }),
};

export const stokes = {
  id: 'stokes',
  name: 'BS 55',
  allowsWindows: true,
  speeds: { walk: 70, run: 190 },
  // `w` is the weight, `d` the duration range in seconds.
  behaviours: {
    idle: { w: 3, d: [1.5, 4] },
    walk: { w: 4, d: [2, 6] },
    run: { w: 1.2, d: [1, 2.5] },
    shadow: { w: 1.2, d: [1.6, 1.6] },
    sit: { w: 1, d: [4, 9] },
    hop: { w: 1.5 },
  },
  sleep: { chance: 0.4, d: [8, 16] },
  flipChance: 0.4,
  click: 'slog',
  // Where the bat meets the ball, in art pixels.
  contact: { six: [36, 43], four: [32, 44] },
  // Shots go left, except in the left `turnZone` of the screen, where they go right.
  batFacing: -1,
  turnZone: 0.2,
  pose: (state, t, pet) => (poses[state] || poses.idle)(t, pet),
  draw,
};
