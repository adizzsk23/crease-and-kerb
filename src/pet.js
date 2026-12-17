// State machine and physics. World units are CSS px; (x, y) is the feet.
// No DOM in here, so it can be tested with plain Node.

const GRAVITY = 2400;
const AIR_DRAG = 0.15;
const BOUNCE_THRESHOLD = 900;
const BOUNCE_DAMP = 0.35;
const WALL_DAMP = 0.6;
const MAX_THROW = 3000;
const EDGE = 12;
const HOP_RANGE = 700;
const HOP_CLEARANCE = 30;
const BORED_AFTER = 180;

const SLOG_TIME = 1.3; // 1.1s swing plus 0.2s holding the finish
const BACKLIFT_TIME = 0.35;
const CONTACT_TIME = 0.45;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// States where nothing moves quickly, so the main loop can tick slowly.
const CALM = new Set(['idle', 'sit', 'sleep', 'gone']);
const GROUNDED_FREE = new Set(['idle', 'walk', 'run', 'shadow', 'sit', 'sleep', 'land']);

export class Pet {
  /**
   * hooks: contact(isSix), dust(), land(impactSpeed). All optional.
   * height: sprite height in CSS px.
   */
  constructor(character, { height = 80, hooks = {}, rng = Math.random } = {}) {
    this.character = character;
    this.height = height;
    this.hooks = hooks;
    this.rng = rng;
    this.env = null;
    this.surfaces = [];
    this.surface = null;
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.facing = 1;
    this.state = 'idle';
    this.t = 0;
    this.dur = 2;
    this.sinceInteraction = 0;
    this.swing = 0;
    this.six = false;
    this.contacted = false;
    this.hopping = false;
    this.floorOnly = false;
    this.dustIn = 0;
  }

  get calm() { return CALM.has(this.state); }
  get airborne() { return this.state === 'fall'; }
  get busy() { return this.state === 'slog' || this.state === 'celebrate'; }
  get canSwing() { return this.surface !== null && GROUNDED_FREE.has(this.state); }

  range([lo, hi]) { return lo + (hi - lo) * this.rng(); }

  set(state, dur = Infinity) {
    this.state = state;
    this.t = 0;
    this.dur = dur;
  }

  // ------------------------------------------------------------ surroundings

  setEnv(env) {
    const first = this.env === null;
    const wasFullscreen = !first && this.env.fullscreen;
    this.env = env;
    this.rebuildSurfaces();
    if (first) {
      if (env.fullscreen) this.set('gone');
      else this.dropIn(env.screenW * (0.3 + 0.4 * this.rng()));
      return;
    }
    if (env.fullscreen) {
      if (this.state !== 'gone' && this.state !== 'dragged') this.detach();
    } else if (wasFullscreen) {
      if (this.state === 'gone' || this.y > env.floorY) this.dropIn();
    }
  }

  setCharacter(character) {
    this.character = character;
    this.rebuildSurfaces();
  }

  rebuildSurfaces() {
    const { env, surface: old } = this;
    if (!env) return;
    this.surfaces = [];
    if (!env.fullscreen) {
      this.surfaces.push({
        id: 'floor', y: env.floorY, x0: EDGE, x1: env.screenW - EDGE, left: 0,
      });
      const { win } = env;
      if (win && this.character.allowsWindows && !win.maximized
          && win.y >= this.height && win.y < env.floorY - 20) {
        this.surfaces.push({
          id: `win:${win.id}`, y: win.y, x0: win.x + 10, x1: win.x + win.w - 10, left: win.x,
        });
      }
    }
    if (!old) return;

    const now = this.surfaces.find((s) => s.id === old.id);
    if (!now) {
      this.detach();
      return;
    }
    this.surface = now;
    this.x += now.left - old.left;
    this.y = now.y;
    const onScreen = clamp(this.x, EDGE, env.screenW - EDGE);
    const offEdge = this.x < now.x0 - 1 || this.x > now.x1 + 1;
    if (now.id === 'floor') {
      this.x = onScreen;
    } else if (offEdge || onScreen !== this.x) {
      this.x = onScreen;
      this.detach();
    }
  }

  /** The floor went away: a short wobble, then the drop. */
  detach() {
    if (!this.surface) return;
    this.surface = null;
    this.vx = 0;
    this.vy = 0;
    this.hopping = false;
    this.set('wobble', 0.1);
  }

  fall() {
    this.surface = null;
    this.set('fall');
  }

  /** Enter from above the top of the screen and land on the taskbar. */
  dropIn(x = EDGE + this.rng() * (this.env.screenW - 2 * EDGE)) {
    this.x = x;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.hopping = false;
    this.floorOnly = true;
    this.fall();
  }

  // ------------------------------------------------------------ interaction

  touch() { this.sinceInteraction = 0; }

  /** Stand still while a press might still become a click, hold or drag. */
  steady() {
    this.touch();
    if (this.canSwing) this.set('idle', 2);
  }

  grab() {
    this.touch();
    this.surface = null;
    this.vx = 0;
    this.vy = 0;
    this.hopping = false;
    this.floorOnly = false;
    this.swing = 0;
    this.set('dragged');
  }

  dragTo(x, y) {
    if (this.state !== 'dragged') return;
    this.x = clamp(x, EDGE, this.env.screenW - EDGE);
    this.y = clamp(y, this.height, this.env.floorY);
  }

  throwWith(vx, vy) {
    if (this.state !== 'dragged') return;
    this.touch();
    const speed = Math.hypot(vx, vy);
    const k = speed > MAX_THROW ? MAX_THROW / speed : 1;
    this.vx = vx * k;
    this.vy = vy * k;
    if (Math.abs(this.vx) > 40) this.facing = Math.sign(this.vx);
    this.fall();
  }

  /** Turn to the side he bats towards, or the other way if that edge is too close. */
  takeGuard() {
    const { batFacing, turnZone = 0 } = this.character;
    if (!batFacing) return;
    const room = batFacing < 0 ? this.x : this.env.screenW - this.x;
    this.facing = room < this.env.screenW * turnZone ? -batFacing : batFacing;
  }

  startCharge() {
    if (!this.canSwing) return false;
    this.touch();
    this.takeGuard();
    this.set('charge');
    return true;
  }

  /** Swing. From a charge he is already in the backlift, so he skips it. */
  slog(six) {
    const charged = this.state === 'charge';
    if (!charged && !this.canSwing) return false;
    this.touch();
    this.six = six;
    this.contacted = false;
    this.takeGuard();
    this.set('slog', SLOG_TIME);
    if (charged) this.t = BACKLIFT_TIME;
    return true;
  }

  // ------------------------------------------------------------ brain

  hopTarget() {
    if (!this.surface || this.surface.id !== 'floor') return null;
    const s = this.surfaces.find((o) => o.id !== 'floor');
    if (!s || this.surface.y - s.y > HOP_RANGE) return null;
    const x0 = Math.max(s.x0, EDGE), x1 = Math.min(s.x1, this.env.screenW - EDGE);
    return x1 - x0 < 30 ? null : { x: (x0 + x1) / 2, y: s.y };
  }

  pickNext() {
    const options = Object.entries(this.character.behaviours)
      .filter(([name]) => name !== 'hop' || this.hopTarget())
      .map(([name, b]) => {
        const bored = name === 'sit' && this.sinceInteraction > BORED_AFTER;
        return [name, b, b.w * (bored ? 3 : 1)];
      });
    let roll = this.rng() * options.reduce((sum, o) => sum + o[2], 0);
    const [name, b] = options.find((o) => (roll -= o[2]) < 0) || options[0];
    if (name === 'hop') {
      this.set('crouch', 0.18);
      return;
    }
    if ((name === 'walk' || name === 'run') && this.rng() < this.character.flipChance) {
      this.facing *= -1;
    }
    if (name === 'shadow') this.takeGuard();
    this.set(name, this.range(b.d));
  }

  jump() {
    const target = this.hopTarget();
    if (!target) {
      this.set('idle', 1);
      return;
    }
    const rise = this.y - target.y + HOP_CLEARANCE;
    this.vy = -Math.sqrt(2 * GRAVITY * rise);
    const time = -this.vy / GRAVITY + Math.sqrt((2 * HOP_CLEARANCE) / GRAVITY);
    // Air drag shortens the flight, so aim for the distance it really covers.
    this.vx = ((target.x - this.x) * AIR_DRAG) / (1 - Math.exp(-AIR_DRAG * time));
    if (Math.abs(this.vx) > 1) this.facing = Math.sign(this.vx);
    this.hopping = true;
    this.fall();
  }

  onTimeUp() {
    switch (this.state) {
      case 'wobble': this.fall(); break;
      case 'crouch': this.jump(); break;
      case 'slog':
        if (this.six) this.set('celebrate', 0.8);
        else this.set('idle', 1);
        break;
      case 'sit':
        if (this.rng() < this.character.sleep.chance) {
          this.set('sleep', this.range(this.character.sleep.d));
        } else this.pickNext();
        break;
      case 'land': this.set('idle', 0.6); break;
      default: this.pickNext();
    }
  }

  // ------------------------------------------------------------ update

  update(dt) {
    if (!this.env) return;
    this.t += dt;
    this.sinceInteraction += dt;
    if (this.state === 'gone' || this.state === 'dragged') return;
    if (this.state === 'fall') {
      this.updateAir(dt);
      return;
    }
    if (this.state === 'walk' || this.state === 'run') this.updateWalk(dt);
    if (this.state === 'slog' && !this.contacted && this.t >= CONTACT_TIME) {
      this.contacted = true;
      this.hooks.contact?.(this.six);
    }
    if (this.t >= this.dur) this.onTimeUp();
  }

  updateWalk(dt) {
    const s = this.surface;
    const speed = this.character.speeds[this.state];
    this.x += this.facing * speed * dt;
    if (this.state === 'run') {
      this.dustIn -= dt;
      if (this.dustIn <= 0) {
        this.dustIn = 0.09;
        this.hooks.dust?.();
      }
    }
    const lo = Math.max(s.x0, EDGE), hi = Math.min(s.x1, this.env.screenW - EDGE);
    const over = this.facing > 0 ? this.x >= hi : this.x <= lo;
    if (!over) return;
    const edge = this.facing > 0 ? hi : lo;
    const realEdge = s.id !== 'floor' && edge === (this.facing > 0 ? s.x1 : s.x0);
    if (realEdge && this.rng() < 0.3) {
      this.x = edge + this.facing * 2;
      this.vx = this.facing * speed;
      this.vy = -150;
      this.fall();
    } else {
      this.x = edge;
      this.facing *= -1;
    }
  }

  updateAir(dt) {
    const { env } = this;
    const prevY = this.y;
    this.vx *= Math.exp(-AIR_DRAG * dt);
    this.x += this.vx * dt;
    // The half step keeps the arc the same at any frame rate, so hops land true.
    this.y += (this.vy + (GRAVITY * dt) / 2) * dt;
    this.vy += GRAVITY * dt;

    const lo = EDGE, hi = env.screenW - EDGE;
    if (this.x < lo || this.x > hi) {
      this.x = clamp(this.x, lo, hi);
      this.vx *= -WALL_DAMP;
    }
    if (!this.hopping && this.vy < 0 && this.y < this.height) {
      this.y = this.height;
      this.vy = Math.abs(this.vy) * 0.4;
    }

    if (env.fullscreen) {
      if (this.y > env.screenH + this.height) this.set('gone');
      return;
    }
    if (this.vy > 0) {
      const hit = this.surfaces
        .filter((s) => !this.floorOnly || s.id === 'floor')
        .filter((s) => prevY <= s.y && s.y <= this.y && this.x >= s.x0 && this.x <= s.x1)
        .sort((a, b) => a.y - b.y)[0];
      if (hit) this.touchDown(hit);
    }
    // The floor can move up past him (taskbar un-hiding). Never lose him below it.
    if (this.state === 'fall' && this.y > env.floorY) {
      this.touchDown(this.surfaces.find((s) => s.id === 'floor'));
    }
  }

  touchDown(surface) {
    const speed = this.vy;
    this.y = surface.y;
    this.hooks.land?.(speed);
    if (speed > BOUNCE_THRESHOLD) {
      this.vy = -speed * BOUNCE_DAMP;
      this.vx *= 0.8;
      return;
    }
    this.surface = surface;
    this.vx = 0;
    this.vy = 0;
    this.hopping = false;
    this.floorOnly = false;
    this.set('land', 0.15);
  }
}
