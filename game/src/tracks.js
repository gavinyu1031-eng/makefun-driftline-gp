// tracks.js — circuit definitions and geometry for Driftline GP.
//
// Each circuit is a closed Catmull-Rom spline through hand-placed control
// points. We resample it into SAMPLES evenly spaced centreline points with a
// tangent, a normal and a curvature estimate at every step. Everything else
// in the game (physics, AI, minimap, lap counting) works in "sample space":
// a kart's progress is the index of its nearest centreline sample, unwrapped
// across laps, so cutting a corner can never fake a lap and the designed
// dirt shortcuts still advance progress honestly through the samples they
// bypass.

export const SAMPLES = 720;          // centreline samples per lap
export const ROAD_HALF = 104;        // half the asphalt width, world units
export const RUNOFF = 96;            // grass/dirt you may use before the wall

// Deterministic PRNG (mulberry32) so scenery and item rolls are stable
// for a given seed — screenshot presets rely on this.
export function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TRACKS = [
  {
    id: 'harbour',
    name: 'Harbourlight Circuit',
    tag: 'Sunny quays, cranes and a lighthouse hairpin',
    hint: 'Shortcut: the dirt cut behind the fish market, exit on the boost pad.',
    laps: 3,
    seed: 1103,
    // Control points, world units. Start/finish sits on the long south quay.
    points: [
      [0, 620], [620, 660], [1180, 560], [1520, 300], [1460, -60],
      [1080, -180], [1120, -560], [760, -820], [300, -760], [120, -420],
      [-260, -520], [-640, -820], [-1080, -700], [-1240, -300],
      [-980, 40], [-1120, 380], [-760, 620], [-380, 560],
    ],
    theme: {
      sky: '#8fd3f4', ground: '#57a773', ground2: '#4c9868',
      water: '#2e86c9', water2: '#57b6e8', sand: '#ecd9a0',
      road: '#3d4451', roadEdge: '#f4f6f8', kerbA: '#e4572e', kerbB: '#f7f7f7',
      line: '#ffd94d', dirt: '#b08954', wall: '#d8dee6',
      tree: '#2f7d4f', treeTop: '#43a566', trunk: '#7a5230',
      building: ['#f2c879', '#e88ca0', '#9fd0e8', '#f7ead1', '#c3e2b8'],
      roof: '#8a5a44', accent: '#ffb703', dark: false,
    },
    // Dirt shortcut: a chord between two centreline fractions (of a lap).
    shortcut: { from: 0.545, to: 0.635 },
    boosts: [0.08, 0.31, 0.635, 0.86],
    boxes: [0.16, 0.42, 0.70, 0.93],
  },
  {
    id: 'neon',
    name: 'Neon Mile',
    tag: 'Midnight downtown, slick corners, glowing kerbs',
    hint: 'Shortcut: the service alley between the towers — narrow, fast, rude.',
    laps: 3,
    seed: 2207,
    points: [
      [0, 700], [700, 700], [1240, 520], [1380, 120], [1040, -120],
      [1240, -520], [880, -840], [420, -700], [360, -320], [-80, -520],
      [-520, -860], [-1020, -760], [-1280, -380], [-1040, -40],
      [-1300, 340], [-920, 660], [-420, 560],
    ],
    theme: {
      sky: '#0b1026', ground: '#171d33', ground2: '#131830',
      water: '#0e2a4a', water2: '#155e8a', sand: '#232a47',
      road: '#262c42', roadEdge: '#37e6ff', kerbA: '#ff2e88', kerbB: '#37e6ff',
      line: '#ffe74d', dirt: '#3a3358', wall: '#4a5578',
      tree: '#123b3a', treeTop: '#1d6f6a', trunk: '#2a2f4a',
      building: ['#1d2440', '#252c4e', '#1a2b45', '#2b2145', '#14263d'],
      roof: '#0e1328', accent: '#ff2e88', dark: true,
    },
    shortcut: { from: 0.40, to: 0.495 },
    boosts: [0.05, 0.27, 0.495, 0.78],
    boxes: [0.13, 0.36, 0.62, 0.90],
  },
  {
    id: 'canyon',
    name: 'Canyon Switchback',
    tag: 'Sunset mesas, a river ford and one very brave bridge',
    hint: 'Shortcut: the dry riverbed under the bridge. Mind the rocks.',
    laps: 3,
    seed: 3311,
    points: [
      [0, 640], [640, 600], [1100, 760], [1500, 420], [1320, 0],
      [900, 60], [820, -380], [1180, -720], [760, -940], [260, -800],
      [40, -440], [-420, -640], [-880, -920], [-1260, -620],
      [-1080, -180], [-1320, 220], [-900, 560], [-420, 480],
    ],
    theme: {
      sky: '#f7b267', ground: '#d99a5b', ground2: '#cd8a4c',
      water: '#3f8f8a', water2: '#63b8ad', sand: '#efc98a',
      road: '#6b4a3a', roadEdge: '#f7ead1', kerbA: '#c1443c', kerbB: '#f7ead1',
      line: '#ffe9b0', dirt: '#a9743f', wall: '#9c6644',
      tree: '#5d7d3c', treeTop: '#7ba24d', trunk: '#6e4a2f',
      building: ['#c97b4a', '#b4653a', '#d98e5f', '#a85f38', '#e0a06a'],
      roof: '#7d4a2d', accent: '#ffd166', dark: false,
    },
    shortcut: { from: 0.60, to: 0.69 },
    boosts: [0.10, 0.34, 0.69, 0.88],
    boxes: [0.19, 0.45, 0.74, 0.95],
  },
];

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Build the sampled centreline plus everything derived from it.
export function buildTrack(def) {
  const pts = def.points, n = pts.length;
  const raw = [];
  const per = 60;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i],
          p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    for (let j = 0; j < per; j++) raw.push(catmull(p0, p1, p2, p3, j / per));
  }
  // Resample to SAMPLES points evenly by arc length.
  const segLen = [];
  let total = 0;
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLen.push(d); total += d;
  }
  const step = total / SAMPLES;
  const line = [];
  let acc = 0, idx = 0, need = 0;
  for (let s = 0; s < SAMPLES; s++) {
    while (acc + segLen[idx] < need) { acc += segLen[idx]; idx = (idx + 1) % raw.length; }
    const a = raw[idx], b = raw[(idx + 1) % raw.length];
    const f = segLen[idx] > 0 ? (need - acc) / segLen[idx] : 0;
    line.push({ x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f });
    need += step;
  }
  for (let i = 0; i < SAMPLES; i++) {
    const prev = line[(i - 1 + SAMPLES) % SAMPLES], next = line[(i + 1) % SAMPLES];
    const dx = next.x - prev.x, dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    line[i].tx = dx / m; line[i].ty = dy / m;      // tangent
    line[i].nx = -dy / m; line[i].ny = dx / m;     // normal (left)
    line[i].ang = Math.atan2(dy, dx);
  }
  // Curvature: heading change over a window, smoothed. AI braking uses this.
  for (let i = 0; i < SAMPLES; i++) {
    let turn = 0;
    for (let k = 4; k <= 28; k += 4) {
      const a = line[(i + k) % SAMPLES].ang, b = line[(i + k - 4) % SAMPLES].ang;
      turn += Math.abs(wrapAngle(a - b));
    }
    line[i].curve = turn;
  }
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const p of line) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const at = (frac, lateral = 0) => {
    const p = line[Math.floor(frac * SAMPLES) % SAMPLES];
    return { x: p.x + p.nx * lateral, y: p.y + p.ny * lateral, ang: p.ang };
  };
  const shortcut = def.shortcut ? {
    a: at(def.shortcut.from), b: at(def.shortcut.to),
    from: Math.floor(def.shortcut.from * SAMPLES),
    to: Math.floor(def.shortcut.to * SAMPLES),
    half: 58,
  } : null;
  return {
    def, line, length: total, step,
    bounds: { minX: minX - 520, minY: minY - 520, maxX: maxX + 520, maxY: maxY + 520 },
    shortcut,
    boosts: def.boosts.map((f) => ({ ...at(f), frac: f, pulse: f * 10 })),
    boxes: def.boxes.flatMap((f) => [-46, 0, 46].map((lat) => ({
      ...at(f, lat), frac: f, lat, taken: 0, spin: f * 10 + lat * 0.05,
    }))),
  };
}

export function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function wrapIndex(i) {
  return ((i % SAMPLES) + SAMPLES) % SAMPLES;
}

// Nearest centreline sample to (x, y), searching a window around `hint`
// (a kart never teleports, so a local search is exact in practice and fast).
// Returns { index, dist, lateral } where lateral is signed distance from the
// centreline along the normal.
export function nearestSample(track, x, y, hint) {
  const line = track.line;
  let best = hint, bestD = Infinity;
  const W = 90;
  for (let k = -W; k <= W; k++) {
    const i = wrapIndex(hint + k);
    const dx = x - line[i].x, dy = y - line[i].y;
    const d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = i; }
  }
  const p = line[best];
  const lateral = (x - p.x) * p.nx + (y - p.y) * p.ny;
  return { index: best, dist: Math.sqrt(bestD), lateral };
}

// Distance from a point to the shortcut chord (Infinity when no shortcut).
export function shortcutDist(track, x, y) {
  const s = track.shortcut;
  if (!s) return Infinity;
  const vx = s.b.x - s.a.x, vy = s.b.y - s.a.y;
  const wx = x - s.a.x, wy = y - s.a.y;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));
  return Math.hypot(wx - vx * t, wy - vy * t);
}
