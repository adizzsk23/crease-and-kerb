// Browser preview: fakes the taskbar, one draggable window and the env events.
// Only loaded when window.__TAURI__ is missing.

const TASKBAR = 48;
const TITLE_BAR = 32;

const CSS = `
  body { background: linear-gradient(160deg, #24405f, #16202e) !important; color: #dfe7ee;
         font: 14px "Segoe UI", sans-serif; }
  #demo-taskbar { position: fixed; left: 0; right: 0; bottom: 0; height: ${TASKBAR}px;
                  background: #10161f; border-top: 1px solid #2c3a4c; }
  #demo-window { position: fixed; background: #f3f5f7; color: #26303a; box-sizing: border-box;
                 box-shadow: 0 12px 40px #0008; }
  #demo-window header { height: ${TITLE_BAR}px; line-height: ${TITLE_BAR}px; padding: 0 12px;
                        background: #dde3e9; }
  #demo-window p { margin: 16px 12px; line-height: 1.7; }
  body.fullscreen #demo-taskbar { display: none; }
  body.fullscreen #demo-window { background: #000; color: #889; }
  body.fullscreen #demo-window header { display: none; }
`;

export function start({ pet, effects, onEnv, onMode, overPet, wake, canvas }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  const taskbar = document.createElement('div');
  taskbar.id = 'demo-taskbar';
  const win = document.createElement('div');
  win.id = 'demo-window';
  win.innerHTML = `<header>Fake window (drag me)</header>
    <p>Click him to slog, hold to charge, drag to throw.<br>
    F fullscreen, X maximize, M mode, S slog, 6 six</p>`;
  document.head.append(style);
  document.body.append(taskbar, win);

  const rect = {
    x: Math.round(innerWidth * 0.3), y: Math.round(innerHeight * 0.45),
    w: Math.min(460, innerWidth * 0.5), h: 220,
  };
  let fullscreen = false;
  let maximized = false;
  let mode = 'stokes';

  function publish() {
    const floorY = innerHeight - TASKBAR;
    const r = fullscreen ? { x: 0, y: 0, w: innerWidth, h: innerHeight }
      : maximized ? { x: 0, y: 0, w: innerWidth, h: floorY } : rect;
    Object.assign(win.style, {
      left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`,
    });
    document.body.classList.toggle('fullscreen', fullscreen);
    onEnv({
      screenW: innerWidth, screenH: innerHeight, floorY, fullscreen,
      win: { id: 1, ...r, maximized },
    });
  }

  // The canvas covers everything, so the window drag is hit-tested here.
  let grab = null;
  const onTitle = (x, y) => !fullscreen && !maximized
    && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + TITLE_BAR;
  canvas.addEventListener('pointerdown', (e) => {
    if (overPet(e.clientX, e.clientY) || !onTitle(e.clientX, e.clientY)) return;
    grab = { dx: rect.x - e.clientX, dy: rect.y - e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (grab) {
      rect.x = e.clientX + grab.dx;
      rect.y = e.clientY + grab.dy;
      publish();
    }
    canvas.style.cursor = overPet(e.clientX, e.clientY) ? '' : 'default';
  });
  canvas.addEventListener('pointerup', () => { grab = null; });

  window.addEventListener('keydown', (e) => {
    switch (e.key.toLowerCase()) {
      case 'f': fullscreen = !fullscreen; publish(); break;
      case 'x': maximized = !maximized; publish(); break;
      case 'm':
        mode = mode === 'stokes' ? 'hamilton' : 'stokes';
        onMode(mode);
        break;
      case 's': pet.slog(Math.random() < 0.35); wake(); break;
      case '6': pet.slog(true); wake(); break;
      default:
    }
  });
  window.addEventListener('resize', publish);

  window.demo = { pet, effects, wake }; // handy in the console
  publish();
}
