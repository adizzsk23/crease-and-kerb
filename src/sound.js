// Every sound is synthesised with WebAudio. No audio files.

const VOLUME = 0.5;

let ctx = null;
let master = null;
let enabled = true;
let sleepTimer = 0;

export function setSoundEnabled(on) {
  enabled = on;
  if (master) master.gain.value = on ? VOLUME : 0;
}

/** Call from a user gesture, otherwise the browser keeps audio muted. */
export function unlockAudio() {
  if (!enabled) return;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = VOLUME;
    master.connect(ctx.destination);
  }
  ctx.resume();
  // A running AudioContext costs CPU even when silent, so let it sleep.
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => ctx.suspend(), 6000);
}

function ready() {
  if (!enabled || !ctx) return false;
  unlockAudio();
  return true;
}

function noise(seconds) {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  return source;
}

function filter(type, frequency, q = 1) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

/** Gain node following [time, value] points relative to `start`. */
function envelope(start, points) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(points[0][1], start + points[0][0]);
  for (const [t, v] of points.slice(1)) g.gain.linearRampToValueAtTime(v, start + t);
  g.connect(master);
  return g;
}

export function thwack() {
  if (!ready()) return;
  const t = ctx.currentTime;
  const burst = noise(0.04);
  burst.connect(filter('bandpass', 1800, 0.8)).connect(envelope(t, [[0, 1], [0.04, 0]]));
  burst.start(t);
  const click = ctx.createOscillator();
  click.frequency.value = 120;
  click.connect(envelope(t, [[0, 0.9], [0.09, 0]]));
  click.start(t);
  click.stop(t + 0.1);
}

/** Starts now, swells from 0.3s and is gone by 1.8s. */
export function crowdRoar() {
  if (!ready()) return;
  const t = ctx.currentTime;
  const source = noise(2);
  const out = envelope(t, [[0, 0], [0.3, 0.05], [0.8, 0.35], [1.2, 0.3], [1.8, 0]]);
  source.connect(filter('lowpass', 900)).connect(out);
  source.connect(filter('bandpass', 400, 0.7)).connect(out);
  source.start(t);
}

export function pop() {
  if (!ready()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(600, t);
  osc.frequency.exponentialRampToValueAtTime(200, t + 0.12);
  osc.connect(envelope(t, [[0, 0.4], [0.14, 0]]));
  osc.start(t);
  osc.stop(t + 0.15);
}
