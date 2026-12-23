// main.js — Driftline GP's shell: screen state machine (title → circuit
// select → race → results), the fixed-timestep loop, camera, mouse/touch
// menus, and wiring simulation events to sound and banners.
//
// URL parameters (also handy for screenshots):
//   ?shot=race|title|neon|results   deterministic preset scenes
//   ?demo                            attract mode: the AI races, you watch
//   ?track=0|1|2&diff=0|1|2          jump straight into a race

import { TRACKS, buildTrack } from './tracks.js';
import { Race, DIFFICULTIES, ITEMS } from './race.js';
import {
  makeTrackCanvas, drawWorld, drawHUD, drawTitle, drawSelect,
  drawHowTo, drawPause, drawResults,
} from './render.js';
import { Input } from './input.js';
import { SoundBank } from './audio.js';

const W = 1280, H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const stage = document.getElementById('stage');
const input = new Input(canvas);
const sound = new SoundBank();

const KART_COLORS = ['#ffcf3f', '#ff5d5d', '#4dc9ff', '#7be382', '#c792ff', '#ff9f43', '#f2f2f2', '#3fd0c9'];

const ui = {
  screen: 'title',           // title | select | howto | racing | paused | results
  t: 0,
  trackIdx: 0,
  diffIdx: 1,
  colorIdx: 0,
  hover: null,
  buttons: [],
  cards: [],
  swatches: [],
  banner: null,
  goUntil: 0,
  muted: false,
  demo: false,
  frozen: false,             // screenshot presets hold their staged frame
  finishTimer: 0,
};

let race = null;
let prerender = null;
const prerenderCache = new Map();
const builtTracks = TRACKS.map((def) => buildTrack(def));
const cam = { x: 0, y: 0, zoom: 0.82 };
const mouse = { x: -99, y: -99 };

function getPrerender(trackDef, track) {
  if (!prerenderCache.has(trackDef.id)) {
    prerenderCache.set(trackDef.id, makeTrackCanvas(track));
  }
  return prerenderCache.get(trackDef.id);
}

function newRace(trackIdx, diffIdx, { demo = false } = {}) {
  const def = TRACKS[trackIdx];
  race = new Race(def, DIFFICULTIES[diffIdx], KART_COLORS[ui.colorIdx], 42 + trackIdx * 7 + diffIdx);
  prerender = getPrerender(def, race.track);
  ui.demo = demo;
  ui.finishTimer = 0;
  ui.banner = null;
  cam.x = race.player.x;
  cam.y = race.player.y;
  cam.zoom = 0.9;
  sound.musicOn = !demo;
}

function startDemo() {
  newRace(ui.trackIdx, 1, { demo: true });
  race.phase = 'racing';           // attract mode skips the countdown
  race.countdown = 0;
  fastForward(7);
}

function fastForward(seconds) {
  const dt = 1 / 60;
  const steps = Math.floor(seconds / dt);
  for (let i = 0; i < steps; i++) race.step(dt, null, true);
  race.events.length = 0;
  cam.x = race.player.x;
  cam.y = race.player.y;
}

function banner(text, sub = '', color = '#ffffff', seconds = 2.2) {
  ui.banner = { text, sub, color, until: ui.t + seconds };
}

// ------------------------------------------------------------- menu layout
function layoutButtons() {
  const cx = W / 2;
  ui.cards = [];
  ui.swatches = [];
  switch (ui.screen) {
    case 'title':
      ui.buttons = [
        { id: 'race', label: '🏁  RACE', x: cx - 170, y: H * 0.60, w: 340, h: 72, primary: true, fontSize: 32 },
        { id: 'howto', label: 'How to play', x: cx - 130, y: H * 0.60 + 92, w: 260, h: 56 },
      ];
      break;
    case 'howto':
      ui.buttons = [
        { id: 'back', label: '← Back', x: cx - 110, y: H - 118, w: 220, h: 58, primary: true },
      ];
      break;
    case 'select': {
      const cardW = Math.min(372, (W - 120) / 3), cardH = 330;
      const totalW = cardW * 3 + 36;
      const x0 = cx - totalW / 2, y0 = 118;
      ui.cards = TRACKS.map((_, i) => ({ id: `track-${i}`, x: x0 + i * (cardW + 18), y: y0, w: cardW, h: cardH }));
      const rowY = y0 + cardH + 26;
      ui.buttons = DIFFICULTIES.map((d, i) => ({
        id: `diff-${i}`, label: d.name, x: cx - 310 + i * 118, y: rowY, w: 108, h: 52,
        primary: ui.diffIdx === i, fontSize: 21,
      }));
      ui.swatches = KART_COLORS.map((color, i) => ({
        id: `color-${i}`, color, x: cx + 168 + i * 52, y: rowY + 26,
      }));
      ui.buttons.push(
        { id: 'start', label: '🏁  START RACE', x: cx - 190, y: rowY + 84, w: 380, h: 70, primary: true, fontSize: 30 },
        { id: 'back', label: '← Menu', x: 36, y: H - 92, w: 150, h: 54, fontSize: 21 },
      );
      break;
    }
    case 'paused':
      ui.buttons = [
        { id: 'resume', label: '▶  Resume', x: cx - 150, y: H * 0.46, w: 300, h: 64, primary: true },
        { id: 'restart', label: '↻  Restart race', x: cx - 150, y: H * 0.46 + 82, w: 300, h: 58 },
        { id: 'quit', label: '✕  Quit to menu', x: cx - 150, y: H * 0.46 + 158, w: 300, h: 58 },
      ];
      break;
    case 'results': {
      const y = H - 104;
      ui.buttons = [
        { id: 'again', label: '↻  Race again', x: cx - 430, y, w: 270, h: 64, primary: true },
        { id: 'change', label: 'Change circuit', x: cx - 140, y, w: 280, h: 64 },
        { id: 'menu', label: 'Main menu', x: cx + 160, y, w: 270, h: 64 },
      ];
      break;
    }
    default:
      ui.buttons = [];
  }
}

function activate(id) {
  sound.ensure();
  sound.click();
  if (id === 'race') { ui.screen = 'select'; }
  else if (id === 'howto') { ui.screen = 'howto'; }
  else if (id === 'back') { ui.screen = ui.screen === 'howto' ? 'title' : 'title'; if (ui.screen === 'title') startDemo(); }
  else if (id.startsWith('track-')) { ui.trackIdx = Number(id.slice(6)); }
  else if (id.startsWith('diff-')) { ui.diffIdx = Number(id.slice(5)); }
  else if (id.startsWith('color-')) { ui.colorIdx = Number(id.slice(6)); }
  else if (id === 'start') {
    newRace(ui.trackIdx, ui.diffIdx);
    ui.screen = 'racing';
  } else if (id === 'resume') { ui.screen = 'racing'; }
  else if (id === 'restart' || id === 'again') {
    newRace(ui.trackIdx, ui.diffIdx);
    ui.screen = 'racing';
  } else if (id === 'change') { ui.screen = 'select'; startDemo(); }
  else if (id === 'quit' || id === 'menu') { ui.screen = 'title'; startDemo(); }
  layoutButtons();
}

function hitTest(x, y) {
  for (const btn of ui.buttons) {
    if (x >= btn.x && x <= btn.x + btn.w && y >= btn.y && y <= btn.y + btn.h) return btn.id;
  }
  for (const card of ui.cards) {
    if (x >= card.x && x <= card.x + card.w && y >= card.y && y <= card.y + card.h) return card.id;
  }
  for (const sw of ui.swatches) {
    if (Math.hypot(x - sw.x, y - sw.y) < 24) return sw.id;
  }
  return null;
}

function toCanvas(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) / rect.width * W,
    y: (e.clientY - rect.top) / rect.height * H,
  };
}

canvas.addEventListener('pointermove', (e) => {
  const p = toCanvas(e);
  mouse.x = p.x; mouse.y = p.y;
  ui.hover = hitTest(p.x, p.y);
  canvas.style.cursor = ui.hover ? 'pointer' : 'default';
});
canvas.addEventListener('pointerdown', (e) => {
  sound.ensure();
  const p = toCanvas(e);
  const id = hitTest(p.x, p.y);
  if (id) activate(id);
  else if (ui.screen === 'select') {
    // Clicking a card also previews it as the demo backdrop next visit.
  }
});
window.addEventListener('keydown', () => sound.ensure(), { once: false });

// ------------------------------------------------------------ race events
function handleEvents() {
  for (const ev of race.events) {
    const mine = ev.kart && ev.kart.isPlayer && !ui.demo;
    switch (ev.type) {
      case 'countBeep': if (!ui.demo) sound.beep(ev.n === 0); break;
      case 'go':
        if (!ui.demo) { sound.beep(true); ui.goUntil = ui.t + 0.9; }
        break;
      case 'pickup': if (mine) sound.pickup(); break;
      case 'roulette': if (mine) sound.roulette(); break;
      case 'itemReady':
        if (mine) {
          sound.itemReady();
          banner(`${ITEMS[ev.item].icon} ${ITEMS[ev.item].name}`, `${ITEMS[ev.item].blurb} — SPACE to use`, ITEMS[ev.item].color, 1.6);
        }
        break;
      case 'boost': case 'padBoost': if (mine) sound.boost(); break;
      case 'driftBoost': if (mine) sound.driftBoost(ev.level); break;
      case 'crash': if (mine) { sound.crash(); } break;
      case 'bump': if (mine) sound.bump(); break;
      case 'spin':
        if (mine) { sound.spin(); banner('💫 SPUN OUT!', 'back on the throttle…', '#ff5d5d', 1.5); }
        break;
      case 'shieldUp': if (mine) sound.shieldUp(); break;
      case 'shieldBreak':
        if (mine) { sound.shieldBreak(); banner('🫧 Shield saved you!', '', '#4dc9ff', 1.5); }
        break;
      case 'launch': if (mine) sound.launch(); break;
      case 'slickDrop': if (mine) sound.slickDrop(); break;
      case 'lap':
        if (mine) {
          const final = ev.lap === race.def.laps;
          sound.lapJingle(final);
          banner(final ? '🔔 FINAL LAP!' : `LAP ${ev.lap}`,
            ev.lapTime ? `last lap ${ev.lapTime.toFixed(2)}s` : '',
            final ? '#ffcf3f' : '#ffffff', 2.0);
        }
        break;
      case 'finish':
        if (mine) {
          if (ev.kart.position === 1) sound.fanfare(); else sound.sadTrombone();
        }
        break;
    }
  }
  race.events.length = 0;
}

function handleInputEvents() {
  for (const ev of input.drainEvents()) {
    if (ev === 'mute') {
      ui.muted = !ui.muted;
      sound.ensure();
      sound.setMuted(ui.muted);
    } else if (ev === 'item' && ui.screen === 'racing') {
      pendingItem = true;
    } else if (ev === 'pause') {
      if (ui.screen === 'racing' && !ui.demo) { ui.screen = 'paused'; layoutButtons(); }
      else if (ui.screen === 'paused') { ui.screen = 'racing'; layoutButtons(); }
    } else if (ev === 'confirm') {
      if (ui.screen === 'title') activate('race');
      else if (ui.screen === 'select') activate('start');
      else if (ui.screen === 'results') activate('again');
      else if (ui.screen === 'howto') activate('back');
    } else if (ev === 'restart' && (ui.screen === 'racing' || ui.screen === 'results')) {
      activate('again');
    } else if (ev.startsWith('track') && ui.screen === 'select') {
      ui.trackIdx = Number(ev.slice(5)) - 1;
    }
  }
}

let pendingItem = false;

// ------------------------------------------------------------------- loop
let last = performance.now();
let accumulator = 0;
const STEP = 1 / 120;

function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  ui.t += dt;
  handleInputEvents();

  const simulating = !ui.frozen &&
    ['title', 'select', 'howto', 'racing', 'results'].includes(ui.screen);
  if (simulating && race) {
    const autopilot = ui.demo || ui.screen !== 'racing';
    const timescale = ui.screen === 'racing' && race.phase === 'done' ? 0.4 : 1;
    accumulator += dt * timescale;
    let guard = 0;
    while (accumulator >= STEP && guard++ < 40) {
      const controls = input.state();
      if (pendingItem) { controls.item = true; pendingItem = false; }
      race.step(STEP, controls, autopilot);
      accumulator -= STEP;
    }
    if (guard >= 40) accumulator = 0;
    handleEvents();

    if (ui.screen === 'racing' && race.phase === 'done' && !ui.demo) {
      ui.finishTimer += dt;
      if (ui.finishTimer > 1.7) {
        ui.screen = 'results';
        ui.demo = true;              // AI keeps racing behind the table
        sound.musicOn = false;
        layoutButtons();
      }
    }
  }

  // Camera: lead the player by velocity, zoom out a touch at speed.
  if (race) {
    const p = race.player;
    const tx = p.x + p.vx * 0.34, ty = p.y + p.vy * 0.34;
    const k = 1 - Math.exp(-dt * 4.2);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
    const targetZoom = (H / 1010) * (1.06 - Math.min(0.16, p.speed / 5200));
    cam.zoom += (targetZoom - cam.zoom) * (1 - Math.exp(-dt * 2.2));
  }

  stage.classList.toggle('racing', ui.screen === 'racing' && !ui.demo);

  // Draw.
  if (race) drawWorld(ctx, race, prerender, cam, W, H, ui.t);
  if (ui.screen === 'racing' || ui.screen === 'paused') {
    drawHUD(ctx, race, W, H, ui);
    if (ui.screen === 'paused') drawPause(ctx, W, H, ui);
  } else if (ui.screen === 'title') {
    drawTitle(ctx, W, H, ui);
  } else if (ui.screen === 'select') {
    drawSelect(ctx, W, H, ui, TRACKS, builtTracks);
  } else if (ui.screen === 'howto') {
    drawHowTo(ctx, W, H, ui);
  } else if (ui.screen === 'results') {
    drawResults(ctx, W, H, race, ui);
  }

  const p = race ? race.player : null;
  sound.update(
    p ? p.fwdSpeed / 800 : 0,
    !!(p && p.drifting && ui.screen === 'racing'),
    ui.screen === 'racing' && !ui.demo && race.phase !== 'countdown',
  );
}

// ------------------------------------------------------------------- boot
const params = new URLSearchParams(location.search);
function boot() {
  const shot = params.get('shot');
  if (shot === 'race') {
    ui.trackIdx = 0; ui.diffIdx = 1;
    newRace(0, 1, { demo: true });
    fastForward(21.5);
    race.player.item = 'seeker';
    ui.frozen = true;
    ui.screen = 'racing';
  } else if (shot === 'neon') {
    ui.trackIdx = 1; ui.diffIdx = 1;
    newRace(1, 1, { demo: true });
    fastForward(16.5);
    race.player.item = 'comet';
    race.player.shieldTime = 9;
    ui.frozen = true;
    ui.screen = 'racing';
  } else if (shot === 'results') {
    ui.trackIdx = 0; ui.diffIdx = 0;
    newRace(0, 0, { demo: true });
    // Run the whole race headlessly (autopilot) to a real finish.
    let guard = 0;
    while (!race.player.finished && guard++ < 60 * 240) race.step(1 / 60, null, true);
    race.events.length = 0;
    ui.frozen = true;
    ui.screen = 'results';
  } else if (shot === 'title') {
    ui.screen = 'title';
    startDemo();
  } else if (params.has('demo')) {
    newRace(0, 1, { demo: true });
    race.phase = 'racing';
    race.countdown = 0;
    ui.screen = 'racing';
  } else if (params.has('track')) {
    ui.trackIdx = Math.max(0, Math.min(2, Number(params.get('track')) || 0));
    ui.diffIdx = Math.max(0, Math.min(2, Number(params.get('diff') ?? 1) || 0));
    newRace(ui.trackIdx, ui.diffIdx);
    ui.screen = 'racing';
  } else {
    ui.screen = 'title';
    startDemo();
  }
  layoutButtons();
  requestAnimationFrame(frame);
}

boot();

// Small debug/playtest handle (also what the screenshot presets use).
window.__driftline = {
  get screen() { return ui.screen; },
  get race() { return race; },
  get player() { return race ? race.player : null; },
  start(track = 0, diff = 1) {
    ui.trackIdx = track; ui.diffIdx = diff;
    newRace(track, diff);
    ui.screen = 'racing';
    layoutButtons();
  },
};
