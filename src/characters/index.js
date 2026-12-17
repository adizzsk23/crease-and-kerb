// Character registry, keyed by the mode name the backend sends.
import { stokes } from './stokes.js';

// Phase 2: replace this with `import { hamilton } from './hamilton.js'`.
// Until then focus mode is real (taskbar only, calmer), played by BS 55.
const hamiltonStandIn = {
  ...stokes,
  id: 'hamilton',
  name: 'LH 44 (stand-in)',
  allowsWindows: false,
  behaviours: {
    idle: { w: 5, d: [3, 8] },
    walk: { w: 2, d: [2, 5] },
    sit: { w: 3, d: [8, 20] },
  },
};

export const characters = { stokes, hamilton: hamiltonStandIn };

export const getCharacter = (mode) => characters[mode] || stokes;
