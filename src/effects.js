// The ball, popups, confetti, crowd and puffs. Positions are CSS px.
import * as sound from './sound.js';

const BALL_GRAVITY = 1500;
const POPUP_FONT = '"Arial Black", "Segoe UI Black", sans-serif';
const CONFETTI = ['#2E9BE6', '#6CC3F5', '#FFE14D', '#FFFFFF'];
const FAN_SHIRTS = ['#2E9BE6', '#FFE14D', '#1F76C2', '#6CC3F5'];
const FAN_SKIN = ['#E8B48C', '#C98E68', '#8A5A3C', '#F2CBA8'];

const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class Effects {
  constructor() {
    this.unit = 2; // CSS px per art pixel, set by main.js
    this.env = null;
    this.items = [];
    this.pending = []; // [{ in: seconds, run }]
  }

  get alive() { return this.items.length > 0 || this.pending.length > 0; }

  after(seconds, run) { this.pending.push({ in: seconds, run }); }

  update(dt) {
    const due = [];
    this.pending = this.pending.filter((p) => {
      p.in -= dt;
      if (p.in <= 0) due.push(p);
      return p.in > 0;
    });
    due.forEach((p) => p.run());
    // Items may add more items while updating (the ball calls FOUR), so collect
    // those separately instead of losing them to the filter.
    const current = this.items;
    this.items = [];
    const kept = current.filter((item) => item.update(dt));
    this.items = kept.concat(this.items);
  }

  draw(g) {
    for (const item of this.items) {
      g.save();
      item.draw(g);
      g.restore();
    }
  }

  // ---------------------------------------------------------------- shots

  /** x, y: where the bat met the ball. petX, petY: his feet. */
  shot({ x, y, facing, six, petX, petY }) {
    sound.thwack();
    if (!six) {
      this.items.push(this.ball(x, y, facing * rand(900, 1200), -rand(20, 70), true));
      return;
    }
    this.items.push(this.ball(x, y, facing * rand(550, 800), -rand(1500, 1850), false));
    sound.crowdRoar();
    this.after(0.35, () => {
      const { screenW } = this.env;
      const px = clamp(petX + facing * 160, 120, screenW - 120);
      const py = Math.max(70, petY - 220);
      this.items.push(this.popup('SIX!', px, py, 72));
      this.confetti(px, py);
      this.items.push(this.crowd(facing));
    });
  }

  ball(x, y, vx, vy, grounded) {
    const fx = this;
    const r = 1.5 * this.unit;
    const trail = [];
    let trailIn = 0, spin = 0, rolling = false;
    return {
      update(dt) {
        const { screenW, screenH, floorY } = fx.env;
        trailIn -= dt;
        if (trailIn <= 0) {
          trailIn = 0.018;
          trail.push([x, y]);
          if (trail.length > 6) trail.shift();
        }
        if (!rolling) vy += BALL_GRAVITY * dt;
        x += vx * dt;
        y += vy * dt;
        spin += (vx * dt) / r;
        if (grounded && y + r > floorY) {
          y = floorY - r;
          vy *= -0.45;
          vx *= 0.85;
          if (Math.abs(vy) < 60) { vy = 0; rolling = true; }
        }
        if (grounded && !this.called && (x < 0 || x > screenW)) {
          this.called = true;
          const px = vx > 0 ? screenW - 110 : 110;
          fx.items.push(fx.popup('FOUR!', px, floorY - 90, 48));
        }
        return x > -100 && x < screenW + 100 && y < screenH + 100;
      },
      draw(g) {
        trail.forEach(([tx, ty], i) => {
          g.globalAlpha = ((i + 1) / trail.length) * 0.45;
          const s = r * (0.6 + i * 0.2);
          g.fillStyle = '#FFFFFF';
          g.fillRect(tx - s / 2, ty - s / 2, s, s);
        });
        g.globalAlpha = 1;
        const u = fx.unit;
        g.fillStyle = '#FFFFFF';
        g.fillRect(x - r, y - r, r * 2, r * 2);
        g.fillStyle = '#9AA3AD';
        g.fillRect(x - u / 2 + Math.cos(spin) * u, y - u / 2 + Math.sin(spin) * u, u, u);
      },
    };
  }

  // ---------------------------------------------------------------- party

  popup(text, x, y, size) {
    const IN = 0.18, SETTLE = 0.14, HOLD = 1.2, OUT = 0.3;
    let t = 0;
    return {
      update(dt) {
        t += dt;
        return t < IN + SETTLE + HOLD + OUT;
      },
      draw(g) {
        const scale = t < IN ? (t / IN) * 1.25
          : t < IN + SETTLE ? 1.25 - 0.25 * ((t - IN) / SETTLE) : 1;
        g.globalAlpha = clamp((IN + SETTLE + HOLD + OUT - t) / OUT, 0, 1);
        g.translate(x, y);
        g.rotate(Math.sin(t * 14) * 0.06 * Math.exp(-t * 2));
        g.scale(scale, scale);
        g.font = `900 ${size}px ${POPUP_FONT}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineJoin = 'round';
        // Half of a stroke hides under the fill, so 12 shows as a 6px outline.
        g.lineWidth = 12;
        g.strokeStyle = '#1B2340';
        g.strokeText(text, 0, 0);
        g.fillStyle = '#FFE14D';
        g.fillText(text, 0, 0);
      },
    };
  }

  particle({ x, y, vx, vy, gravity, size, color, life, spin = 0 }) {
    let t = 0;
    return {
      update(dt) {
        t += dt;
        vy += gravity * dt;
        x += vx * dt;
        y += vy * dt;
        return t < life;
      },
      draw(g) {
        g.globalAlpha = clamp((life - t) / (life * 0.4), 0, 1);
        g.translate(x, y);
        if (spin) g.rotate(spin * t);
        g.fillStyle = color;
        g.fillRect(-size / 2, -size / 2, size, size);
      },
    };
  }

  confetti(x, y) {
    for (let i = 0; i < 60; i++) {
      const a = rand(0, Math.PI * 2), v = rand(120, 520);
      this.items.push(this.particle({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, gravity: 900,
        size: rand(4, 8), color: CONFETTI[i % 4], life: rand(1, 1.8), spin: rand(-12, 12),
      }));
    }
  }

  /** A row of fans popping up from behind the taskbar where the ball went. */
  crowd(facing) {
    const fx = this;
    const DURATION = 1.6, COUNT = 14;
    const fans = Array.from({ length: COUNT }, () => ({
      shirt: pick(FAN_SHIRTS), skin: pick(FAN_SKIN), lag: rand(0, 0.12),
    }));
    let t = 0;
    return {
      update(dt) {
        t += dt;
        return t < DURATION;
      },
      draw(g) {
        const { screenW, floorY } = fx.env;
        const u = fx.unit;
        const gap = u * 4;
        const start = facing > 0 ? screenW - COUNT * gap - 16 : 16;
        g.beginPath();
        g.rect(0, 0, screenW, floorY);
        g.clip();
        fans.forEach((fan, i) => {
          const k = t - fan.lag;
          const up = clamp(Math.min(k / 0.2, (DURATION - 0.12 - k) / 0.25), 0, 1);
          const jumpT = k - 0.3; // two jumps, 0.4s each
          const jumping = jumpT > 0 && jumpT < 0.8;
          const jump = jumping ? Math.abs(Math.sin((jumpT / 0.4) * Math.PI)) * 4 : 0;
          const x = start + i * gap;
          const y = floorY - Math.round(up * 4 + jump) * u;
          g.fillStyle = fan.skin;
          g.fillRect(x, y, u * 2, u);
          if (jumping) {
            g.fillRect(x - u, y - u, u, u * 2);
            g.fillRect(x + u * 2, y - u, u, u * 2);
          }
          g.fillStyle = fan.shirt;
          g.fillRect(x, y + u, u * 2, u * 3);
        });
      },
    };
  }

  puff(x, y) {
    sound.pop();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      this.items.push(this.particle({
        x, y, vx: Math.cos(a) * rand(60, 130), vy: Math.sin(a) * rand(60, 130), gravity: -60,
        size: this.unit * 2, color: i % 2 ? '#FFFFFF' : '#BFC4CA', life: rand(0.35, 0.55),
      }));
    }
  }

  dust(x, y, facing) {
    this.items.push(this.particle({
      x: x - facing * 8, y: y - this.unit, vx: -facing * rand(20, 50), vy: -rand(15, 45),
      gravity: 60, size: this.unit, color: '#BFC4CA', life: 0.35,
    }));
  }

  thud(x, y) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        this.items.push(this.particle({
          x: x + side * 8, y: y - this.unit, vx: side * rand(40, 130), vy: -rand(20, 80),
          gravity: 250, size: this.unit, color: '#BFC4CA', life: 0.35,
        }));
      }
    }
  }
}

/** Floating z's above a sleeping head. Purely a function of time. */
export function drawZzz(g, x, y, t, facing) {
  g.save();
  g.textAlign = 'center';
  for (let i = 0; i < 3; i++) {
    const k = ((t / 2.4 + i / 3) % 1);
    g.globalAlpha = Math.sin(k * Math.PI);
    g.font = `900 ${10 + k * 10}px ${POPUP_FONT}`;
    g.lineWidth = 3;
    g.lineJoin = 'round';
    g.strokeStyle = '#1B2340';
    g.fillStyle = '#FFFFFF';
    const zx = x + facing * (14 + k * 16) + Math.sin(k * 7) * 3;
    const zy = y - k * 40;
    g.strokeText('z', zx, zy);
    g.fillText('z', zx, zy);
  }
  g.restore();
}
