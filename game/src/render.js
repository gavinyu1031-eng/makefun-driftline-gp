// render.js — all drawing for Driftline GP.
//
// The circuit itself (terrain, asphalt, kerbs, scenery) is pre-rendered once
// per track into an offscreen canvas at half scale; each frame then blits
// the visible slice and draws the moving parts on top: item boxes, boost
// pads, slicks, seeker shells, particles and the karts. HUD and menu
// screens are drawn here too, from state main.js owns. No images anywhere —
// every pixel is canvas paths, so the game is fully self-contained.

import { SAMPLES, ROAD_HALF, RUNOFF, rng, wrapAngle } from './tracks.js';
import { ITEMS, formatTime } from './race.js';

const FONT = '"Trebuchet MS", "Segoe UI", Verdana, sans-serif';

export function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, color, align = 'center', weight = 700, italic = false) {
  ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function outlined(ctx, str, x, y, size, fill, stroke, width = 6) {
  ctx.font = `italic 900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.strokeText(str, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(str, x, y);
}

// ---------------------------------------------------------------- scenery
function distToRoad(track, x, y) {
  let best = Infinity;
  for (let i = 0; i < SAMPLES; i += 6) {
    const p = track.line[i];
    const d = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

function drawScenery(ctx, track, rand) {
  const th = track.def.theme;
  const b = track.bounds;
  const W = b.maxX - b.minX, H = b.maxY - b.minY;

  // Ground: base + soft mottling so it never reads as flat colour.
  ctx.fillStyle = th.ground;
  ctx.fillRect(b.minX, b.minY, W, H);
  for (let i = 0; i < 260; i++) {
    const x = b.minX + rand() * W, y = b.minY + rand() * H;
    const r = 60 + rand() * 240;
    ctx.fillStyle = rand() < 0.5 ? th.ground2 : th.sand;
    ctx.globalAlpha = 0.10 + rand() * 0.14;
    ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rand() * 0.5), rand() * 3, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Water: harbour bay / neon canal / canyon river, along the south edge
  // with a wavy shoreline and sparkle.
  const waterY = b.maxY - 330;
  ctx.fillStyle = th.water;
  ctx.beginPath();
  ctx.moveTo(b.minX, b.maxY);
  ctx.lineTo(b.minX, waterY + 60);
  for (let x = b.minX; x <= b.maxX; x += 90) {
    ctx.lineTo(x, waterY + Math.sin(x * 0.004 + track.def.seed) * 55 + rand() * 22);
  }
  ctx.lineTo(b.maxX, b.maxY);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = th.sand; ctx.lineWidth = 16; ctx.globalAlpha = 0.85;
  ctx.beginPath();
  for (let x = b.minX; x <= b.maxX; x += 90) {
    const y = waterY + Math.sin(x * 0.004 + track.def.seed) * 55;
    x === b.minX ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke(); ctx.globalAlpha = 1;
  ctx.strokeStyle = th.water2; ctx.lineWidth = 4;
  for (let i = 0; i < 90; i++) {
    const x = b.minX + rand() * W, y = waterY + 40 + rand() * 280;
    ctx.globalAlpha = 0.25 + rand() * 0.4;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 26 + rand() * 50, y); ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Buildings / mesas, kept clear of the road and its runoff.
  const placed = [];
  for (let i = 0; i < 130 && placed.length < 46; i++) {
    const x = b.minX + 120 + rand() * (W - 240);
    const y = b.minY + 120 + rand() * (H - 520);
    if (distToRoad(track, x, y) < ROAD_HALF + RUNOFF + 150) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < 230)) continue;
    placed.push({ x, y });
    const w = 110 + rand() * 170, h = 90 + rand() * 150;
    const rot = (rand() - 0.5) * 0.5;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    rr(ctx, -w / 2 + 14, -h / 2 + 18, w, h, 10); ctx.fill();
    ctx.fillStyle = th.building[Math.floor(rand() * th.building.length)];
    rr(ctx, -w / 2, -h / 2, w, h, 10); ctx.fill();
    ctx.fillStyle = th.roof;
    rr(ctx, -w / 2 + 12, -h / 2 + 12, w - 24, h - 24, 7); ctx.fill();
    if (th.dark) {
      // Lit windows and a neon sign strip.
      for (let wy = -h / 2 + 22; wy < h / 2 - 16; wy += 24) {
        for (let wx = -w / 2 + 20; wx < w / 2 - 14; wx += 26) {
          if (rand() < 0.45) continue;
          ctx.fillStyle = rand() < 0.8 ? '#ffd98a' : '#9be8ff';
          ctx.globalAlpha = 0.55 + rand() * 0.45;
          ctx.fillRect(wx, wy, 11, 13);
        }
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = rand() < 0.5 ? '#ff2e88' : '#37e6ff';
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 18;
      ctx.fillRect(-w / 2 + 8, -h / 2 + 8, w - 16, 7);
      ctx.shadowBlur = 0;
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      for (let k = 0; k < 5; k++) {
        ctx.fillRect(-w / 2 + 20 + rand() * (w - 52), -h / 2 + 20 + rand() * (h - 46), 16, 12);
      }
    }
    ctx.restore();
  }

  // Trees / cacti and rocks.
  for (let i = 0; i < 340; i++) {
    const x = b.minX + rand() * W, y = b.minY + rand() * (H - 300);
    const d = distToRoad(track, x, y);
    if (d < ROAD_HALF + 46) continue;
    const r = 17 + rand() * 26;
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.beginPath(); ctx.ellipse(x + 9, y + 12, r, r * 0.72, 0, 0, 7); ctx.fill();
    if (track.def.id === 'canyon' && rand() < 0.4) {
      ctx.fillStyle = '#8d8d93';
      ctx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2, rad = r * (0.6 + rand() * 0.55);
        const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad * 0.8;
        k === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
      }
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.3, r * 0.4, r * 0.24, -0.5, 0, 7); ctx.fill();
    } else {
      ctx.fillStyle = th.trunk;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill();
      ctx.fillStyle = th.tree;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = th.treeTop;
      ctx.beginPath(); ctx.arc(x - r * 0.28, y - r * 0.3, r * 0.62, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(x + r * 0.34, y + r * 0.18, r * 0.45, 0, 7); ctx.fill();
      if (th.dark) {
        ctx.fillStyle = '#b8ffd9';
        for (let k = 0; k < 4; k++) {
          ctx.globalAlpha = 0.5 + rand() * 0.5;
          ctx.beginPath();
          ctx.arc(x + (rand() - 0.5) * r * 1.5, y + (rand() - 0.5) * r * 1.5, 2.4, 0, 7);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    }
  }
}

function strokeLine(ctx, line, width, style, offset = 0) {
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES; i++) {
    const p = line[i % SAMPLES];
    const x = p.x + p.nx * offset, y = p.y + p.ny * offset;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.stroke();
}

export function makeTrackCanvas(track) {
  const th = track.def.theme;
  const b = track.bounds;
  const scale = 0.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((b.maxX - b.minX) * scale);
  canvas.height = Math.ceil((b.maxY - b.minY) * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  ctx.translate(-b.minX, -b.minY);
  const rand = rng(track.def.seed * 31 + 7);

  drawScenery(ctx, track, rand);

  // Dirt shortcut under the asphalt edges so it reads as a cut, not a road.
  const sc = track.shortcut;
  if (sc) {
    ctx.strokeStyle = th.dirt;
    ctx.lineWidth = sc.half * 2 + 26;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(sc.a.x, sc.a.y); ctx.lineTo(sc.b.x, sc.b.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 9;
    for (const off of [-24, 24]) {
      const dx = sc.b.x - sc.a.x, dy = sc.b.y - sc.a.y;
      const m = Math.hypot(dx, dy), nx = -dy / m * off, ny = dx / m * off;
      ctx.setLineDash([34, 26]);
      ctx.beginPath();
      ctx.moveTo(sc.a.x + nx, sc.a.y + ny);
      ctx.lineTo(sc.b.x + nx, sc.b.y + ny);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Little wooden sign at the entrance: an arrow, for the curious.
    const ang = Math.atan2(sc.b.y - sc.a.y, sc.b.x - sc.a.x);
    ctx.save(); ctx.translate(sc.a.x, sc.a.y); ctx.rotate(ang);
    ctx.fillStyle = '#7a5230';
    ctx.fillRect(-6, -sc.half - 44, 12, 44);
    rr(ctx, -34, -sc.half - 86, 84, 40, 6); ctx.fill();
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.moveTo(-16, -sc.half - 66); ctx.lineTo(16, -sc.half - 66);
    ctx.lineTo(6, -sc.half - 76); ctx.lineTo(30, -sc.half - 66);
    ctx.lineTo(6, -sc.half - 56); ctx.lineTo(16, -sc.half - 66);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // Kerbs: alternating segments peeking out from under the asphalt.
  for (let i = 0; i < SAMPLES; i += 6) {
    const a = track.line[i], c = track.line[(i + 7) % SAMPLES];
    ctx.strokeStyle = (i / 6) % 2 === 0 ? th.kerbA : th.kerbB;
    ctx.lineWidth = ROAD_HALF * 2 + 30;
    ctx.lineCap = 'butt';
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  }
  // Asphalt, then a slightly lighter worn racing line through the middle.
  strokeLine(ctx, track.line, ROAD_HALF * 2, th.road);
  ctx.globalAlpha = 0.10;
  strokeLine(ctx, track.line, ROAD_HALF * 1.15, '#ffffff');
  ctx.globalAlpha = 1;
  // Asphalt speckle.
  ctx.fillStyle = th.dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.13)';
  for (let i = 0; i < 1500; i++) {
    const p = track.line[Math.floor(rand() * SAMPLES)];
    const lat = (rand() - 0.5) * ROAD_HALF * 1.85;
    ctx.fillRect(p.x + p.nx * lat, p.y + p.ny * lat, 4, 4);
  }
  // Edge lines (glowing at night) and the dashed centre line.
  if (th.dark) { ctx.shadowColor = th.roadEdge; ctx.shadowBlur = 16; }
  strokeLine(ctx, track.line, 7, th.roadEdge, ROAD_HALF - 9);
  strokeLine(ctx, track.line, 7, th.roadEdge, -(ROAD_HALF - 9));
  ctx.shadowBlur = 0;
  ctx.strokeStyle = th.line;
  ctx.lineWidth = 8;
  ctx.setLineDash([46, 40]);
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES; i++) {
    const p = track.line[i % SAMPLES];
    i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Start/finish checker band and the gantry over it.
  const s = track.line[0];
  ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.ang);
  const sq = 26;
  for (let row = 0; row < 2; row++) {
    for (let col = -4; col < 4; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#14181f' : '#f7f7f7';
      ctx.fillRect(row * sq - sq, col * sq, sq, sq);
    }
  }
  ctx.fillStyle = '#222831';
  ctx.fillRect(-10, -ROAD_HALF - 66, 20, 44);
  ctx.fillRect(-10, ROAD_HALF + 22, 20, 44);
  ctx.fillStyle = th.accent;
  rr(ctx, -26, -ROAD_HALF - 30, 52, ROAD_HALF * 2 + 60, 14); ctx.fill();
  ctx.fillStyle = th.dark ? '#14181f' : '#20304a';
  ctx.save(); ctx.rotate(Math.PI / 2);
  ctx.font = `italic 900 44px ${FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('DRIFTLINE GP', 0, 2);
  ctx.restore();
  ctx.restore();

  // Corner chevron boards on the tightest bends.
  for (let i = 0; i < SAMPLES; i += 30) {
    const p = track.line[i];
    if (p.curve < 0.52) continue;
    const side = Math.sign(wrapAngle(track.line[(i + 24) % SAMPLES].ang - p.ang)) || 1;
    const bx = p.x - p.nx * side * (ROAD_HALF + 52);
    const by = p.y - p.ny * side * (ROAD_HALF + 52);
    ctx.save(); ctx.translate(bx, by); ctx.rotate(p.ang);
    ctx.fillStyle = '#20304a';
    rr(ctx, -34, -22, 68, 44, 6); ctx.fill();
    ctx.strokeStyle = th.accent; ctx.lineWidth = 9; ctx.lineJoin = 'round';
    for (const off of [-16, 6]) {
      ctx.beginPath();
      ctx.moveTo(off - 8 * side, -13);
      ctx.lineTo(off + 8 * side, 0);
      ctx.lineTo(off - 8 * side, 13);
      ctx.stroke();
    }
    ctx.restore();
  }
  return { canvas, scale, bounds: b };
}

// ------------------------------------------------------------------- karts
export function drawKart(ctx, kart, t) {
  const slip = kart.speed > 60
    ? Math.max(-0.55, Math.min(0.55, wrapAngle(Math.atan2(kart.vy, kart.vx) - kart.angle) * 0.55))
    : 0;
  ctx.save();
  ctx.translate(kart.x, kart.y);
  // Shadow first, offset down-right, so karts sit on the road.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(7, 11, 38, 25, kart.angle, 0, 7); ctx.fill();
  ctx.rotate(kart.angle + slip + kart.spinAngle);

  if (kart.cometTime > 0) {
    ctx.shadowColor = '#ffd94d';
    ctx.shadowBlur = 34 + Math.sin(t * 18) * 10;
  }
  // Wheels: chunky rears, steering fronts.
  const wheel = (x, y, w, h, steer) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(steer);
    ctx.fillStyle = '#171a20';
    rr(ctx, -w / 2, -h / 2, w, h, 5); ctx.fill();
    ctx.fillStyle = '#3a4152';
    rr(ctx, -w / 2 + 3, -h / 2 + 3, w - 6, h - 6, 4); ctx.fill();
    ctx.fillStyle = '#c8cfda';
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, 7); ctx.fill();
    ctx.restore();
  };
  wheel(24, -25, 17, 12, kart.steerVis * 0.5);
  wheel(24, 25, 17, 12, kart.steerVis * 0.5);
  wheel(-24, -27, 21, 15, 0);
  wheel(-24, 27, 21, 15, 0);

  // Body: tapered nose, side pods, engine cover.
  ctx.fillStyle = kart.color;
  ctx.beginPath();
  ctx.moveTo(42, 0);
  ctx.quadraticCurveTo(40, -17, 18, -20);
  ctx.lineTo(-16, -23);
  ctx.quadraticCurveTo(-34, -22, -35, -10);
  ctx.lineTo(-35, 10);
  ctx.quadraticCurveTo(-34, 22, -16, 23);
  ctx.lineTo(18, 20);
  ctx.quadraticCurveTo(40, 17, 42, 0);
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = kart.trim;
  ctx.beginPath();   // centre stripe
  ctx.moveTo(42, 0); ctx.lineTo(14, -7); ctx.lineTo(-30, -7);
  ctx.lineTo(-30, 7); ctx.lineTo(14, 7); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(38, -3); ctx.quadraticCurveTo(20, -16, -8, -18);
  ctx.lineTo(-8, -11); ctx.quadraticCurveTo(18, -9, 34, 2);
  ctx.closePath(); ctx.fill();
  // Nose number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(27, 0, 10.5, 0, 7); ctx.fill();
  text(ctx, String(kart.position), 27, 1, 14, '#20304a');
  // Seat + driver: torso, arms to the wheel, helmet with visor.
  ctx.fillStyle = '#222831';
  rr(ctx, -22, -14, 26, 28, 8); ctx.fill();
  ctx.fillStyle = kart.trim;
  ctx.beginPath(); ctx.ellipse(-8, 0, 13, 12, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = kart.trim; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-4, -9); ctx.lineTo(11, -7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4, 9); ctx.lineTo(11, 7); ctx.stroke();
  ctx.strokeStyle = '#171a20'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.ellipse(13, 0, 5, 10, 0, 0, 7); ctx.stroke();
  ctx.fillStyle = kart.color;
  ctx.beginPath(); ctx.arc(-9, 0, 11.5, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(-9, 0, 11.5, -0.7, 0.7); ctx.lineTo(-9, 0); ctx.fill();
  ctx.fillStyle = '#20304a';
  ctx.beginPath(); ctx.ellipse(-2.5, 0, 5, 8.5, 0, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-4.5, -3.5, 2, 3.4, 0.4, 0, 7); ctx.fill();
  // Rear spoiler on two struts, exhausts.
  ctx.fillStyle = '#222831';
  ctx.fillRect(-38, -16, 7, 6); ctx.fillRect(-38, 10, 7, 6);
  ctx.fillStyle = kart.trim;
  rr(ctx, -44, -27, 11, 54, 4); ctx.fill();
  ctx.fillStyle = kart.color;
  rr(ctx, -44, -27, 11, 12, 4); ctx.fill();
  rr(ctx, -44, 15, 11, 12, 4); ctx.fill();
  ctx.fillStyle = '#9aa5b5';
  ctx.beginPath(); ctx.arc(-37, -9, 4, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(-37, 9, 4, 0, 7); ctx.fill();
  // Boost flames straight from the exhausts.
  if (kart.boostTime > 0) {
    const fl = 30 + kart.boostLevel * 13 + Math.sin(t * 42 + kart.id) * 9;
    for (const ey of [-9, 9]) {
      const grad = ctx.createLinearGradient(-40, ey, -40 - fl, ey);
      grad.addColorStop(0, '#fff3b0');
      grad.addColorStop(0.4, kart.boostLevel >= 3 ? '#ff9f1c' : '#4dc9ff');
      grad.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-40, ey - 6); ctx.lineTo(-40 - fl, ey); ctx.lineTo(-40, ey + 6);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();

  if (kart.shieldTime > 0) {
    ctx.save(); ctx.translate(kart.x, kart.y);
    ctx.fillStyle = 'rgba(77,201,255,0.16)';
    ctx.strokeStyle = 'rgba(140,225,255,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, 52 + Math.sin(t * 6) * 3, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.ellipse(-18, -24, 13, 7, -0.7, 0, 7); ctx.fill();
    ctx.restore();
  }
  if (kart.spinTime > 0) {
    ctx.save(); ctx.translate(kart.x, kart.y - 52);
    for (let i = 0; i < 3; i++) {
      const a = t * 7 + i * 2.1;
      text(ctx, '★', Math.cos(a) * 24, Math.sin(a) * 8, 19, '#ffd94d');
    }
    ctx.restore();
  }
}

function drawItemBox(ctx, box, t) {
  const bob = Math.sin(t * 3.2 + box.spin) * 5;
  ctx.save(); ctx.translate(box.x, box.y + bob);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(4, 26 - bob, 22, 8, 0, 0, 7); ctx.fill();
  ctx.rotate(Math.sin(t * 2.1 + box.spin) * 0.22);
  const grad = ctx.createLinearGradient(-24, -24, 24, 24);
  grad.addColorStop(0, '#7be8ff'); grad.addColorStop(0.55, '#c792ff'); grad.addColorStop(1, '#ff7bd5');
  ctx.fillStyle = grad;
  rr(ctx, -24, -24, 48, 48, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 3.5;
  rr(ctx, -24, -24, 48, 48, 10); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  rr(ctx, -24, -24, 48, 17, 9); ctx.fill();
  outlined(ctx, '?', 0, 2, 36, '#ffffff', '#5b2a86', 5);
  ctx.restore();
}

function drawBoostPad(ctx, pad, t) {
  ctx.save(); ctx.translate(pad.x, pad.y); ctx.rotate(pad.ang);
  ctx.fillStyle = 'rgba(20,26,38,0.55)';
  rr(ctx, -52, -62, 104, 124, 12); ctx.fill();
  for (let i = 0; i < 3; i++) {
    const phase = (t * 2.4 + pad.pulse + i * 0.33) % 1;
    ctx.strokeStyle = `rgba(255,${150 + Math.floor(phase * 80)},40,${0.35 + phase * 0.65})`;
    ctx.lineWidth = 13; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const x = -34 + i * 32;
    ctx.beginPath();
    ctx.moveTo(x - 13, -42); ctx.lineTo(x + 15, 0); ctx.lineTo(x - 13, 42);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------- world
export function drawWorld(ctx, race, prerender, cam, w, h, t) {
  const th = race.def.theme;
  ctx.fillStyle = th.sky;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(cam.zoom, cam.zoom);
  ctx.translate(-cam.x, -cam.y);

  const b = prerender.bounds;
  ctx.drawImage(prerender.canvas, b.minX, b.minY,
    (b.maxX - b.minX), (b.maxY - b.minY));

  for (const pad of race.track.boosts) drawBoostPad(ctx, pad, t);
  for (const s of race.slicks) {
    ctx.save(); ctx.translate(s.x, s.y);
    ctx.fillStyle = 'rgba(18,16,24,0.82)';
    ctx.beginPath(); ctx.ellipse(0, 0, 40, 30, s.x % 3, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(120,90,200,0.35)';
    ctx.beginPath(); ctx.ellipse(-11, -8, 17, 9, -0.5, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(77,201,255,0.30)';
    ctx.beginPath(); ctx.ellipse(13, 7, 13, 7, 0.4, 0, 7); ctx.fill();
    ctx.restore();
  }
  for (const box of race.track.boxes) if (box.taken <= 0) drawItemBox(ctx, box, t);

  // Particles under the karts (smoke/dust), flames and stars above.
  for (const p of race.particles) {
    if (p.kind === 'flame' || p.kind === 'star') continue;
    const f = 1 - p.life / p.maxLife;
    ctx.globalAlpha = f * (p.kind === 'smoke' ? 0.42 : 0.5);
    ctx.fillStyle = p.kind === 'smoke' ? '#e8ecf2' : p.kind === 'dust' ? '#c9a86a' : '#ffd94d';
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * (1.6 - f * 0.6), 0, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  const sorted = [...race.karts].sort((a, c) => a.y - c.y);
  for (const kart of sorted) drawKart(ctx, kart, t);

  for (const p of race.particles) {
    if (p.kind !== 'flame' && p.kind !== 'star' && p.kind !== 'spark') continue;
    const f = 1 - p.life / p.maxLife;
    ctx.globalAlpha = f;
    ctx.fillStyle = p.kind === 'flame' ? '#ffb703' : '#ffe74d';
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.55 * f + 2, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const pr of race.projectiles) {
    ctx.save(); ctx.translate(pr.x, pr.y); ctx.rotate(pr.angle + t * 9);
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath(); ctx.ellipse(4, 8, 24, 15, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath(); ctx.arc(0, 0, 23, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fill();
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath(); ctx.arc(0, 0, 8, 0, 7); ctx.fill();
    ctx.strokeStyle = '#b81f42'; ctx.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9);
      ctx.lineTo(Math.cos(a) * 22, Math.sin(a) * 22);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Name tags + held-item icons, so the pack reads at a glance.
  for (const kart of race.karts) {
    if (kart.isPlayer) continue;
    const label = kart.item ? `${kart.name} ${ITEMS[kart.item].icon}` : kart.name;
    ctx.font = `700 21px ${FONT}`;
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(16,22,34,0.62)';
    rr(ctx, kart.x - tw / 2 - 9, kart.y - 86, tw + 18, 30, 9); ctx.fill();
    text(ctx, label, kart.x, kart.y - 70, 21, '#ffffff');
  }
  ctx.restore();

  // Boost speed-lines vignette.
  if (race.player.boostTime > 0) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + Math.sin(t * 13 + i) * 0.05;
      const r0 = Math.max(w, h) * 0.42, r1 = r0 + 60 + (i % 5) * 22;
      ctx.beginPath();
      ctx.moveTo(w / 2 + Math.cos(a) * r0, h / 2 + Math.sin(a) * r0);
      ctx.lineTo(w / 2 + Math.cos(a) * r1, h / 2 + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }
}

// --------------------------------------------------------------------- HUD
function panel(ctx, x, y, w, h, alpha = 0.62) {
  ctx.fillStyle = `rgba(14,20,32,${alpha})`;
  rr(ctx, x, y, w, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.5;
  rr(ctx, x, y, w, h, 14); ctx.stroke();
}

const ORDINAL = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export function drawMinimap(ctx, race, x, y, w, h) {
  panel(ctx, x, y, w, h, 0.55);
  const b = race.track.bounds;
  const sx = (w - 26) / (b.maxX - b.minX), sy = (h - 26) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = x + w / 2 - (b.minX + b.maxX) / 2 * s;
  const oy = y + h / 2 - (b.minY + b.maxY) / 2 * s;
  const px = (p) => [ox + p.x * s, oy + p.y * s];
  ctx.strokeStyle = 'rgba(255,255,255,0.30)';
  ctx.lineWidth = 9; ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= SAMPLES; i += 4) {
    const [mx, my] = px(race.track.line[i % SAMPLES]);
    i === 0 ? ctx.moveTo(mx, my) : ctx.lineTo(mx, my);
  }
  ctx.stroke();
  ctx.strokeStyle = race.def.theme.accent;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  // Shortcut dashed on the map — a hint, if you look.
  const sc = race.track.shortcut;
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2.5; ctx.setLineDash([5, 5]);
  ctx.beginPath();
  const [ax, ay] = px(sc.a), [bx, by] = px(sc.b);
  ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  ctx.setLineDash([]);
  for (const kart of race.karts) {
    const [mx, my] = px(kart);
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = kart.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = kart.isPlayer ? 2.5 : 1.5;
    ctx.beginPath(); ctx.arc(mx, my, kart.isPlayer ? 6.5 : 5, 0, 7); ctx.fill(); ctx.stroke();
  }
}

export function drawHUD(ctx, race, w, h, ui) {
  const player = race.player;
  const u = Math.min(1, w / 1280);          // gentle HUD scaling

  // Standings, top-left.
  const sw = 196 * u + 40, sh = race.karts.length * 27 + 16;
  panel(ctx, 16, 16, sw, sh);
  race.standings.forEach((kart, i) => {
    const y = 16 + 22 + i * 27;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,207,63,0.22)';
      rr(ctx, 22, y - 13, sw - 12, 26, 8); ctx.fill();
    }
    text(ctx, String(i + 1), 40, y, 17, '#ffffff');
    ctx.fillStyle = kart.color;
    ctx.beginPath(); ctx.arc(62, y, 8, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
    text(ctx, kart.name, 78, y, 17, kart.isPlayer ? '#ffcf3f' : '#e8ecf2', 'left');
    if (kart.finished) text(ctx, '🏁', 16 + sw - 24, y, 16, '#fff');
    else if (kart.item) text(ctx, ITEMS[kart.item].icon, 16 + sw - 24, y, 16, '#fff');
  });

  // Lap + clock, top-centre.
  const lapShown = Math.min(player.lap, race.def.laps);
  panel(ctx, w / 2 - 150, 16, 300, 74);
  text(ctx, `LAP ${lapShown} / ${race.def.laps}`, w / 2, 40, 30, '#ffffff');
  text(ctx, formatTime(race.time), w / 2, 70, 19, '#9be8ff');
  if (isFinite(player.bestLap)) {
    text(ctx, `best ${formatTime(player.bestLap)}`, w / 2 + 196, 40, 16, 'rgba(255,255,255,0.75)', 'left');
  }
  text(ctx, race.def.name, w / 2, 112, 16, 'rgba(255,255,255,0.8)');

  drawMinimap(ctx, race, w - 246, 16, 230, 168);

  // Big position + item slot, bottom-left.
  outlined(ctx, ORDINAL[player.position - 1], 92, h - 128, 64, '#ffffff', 'rgba(16,22,34,0.85)', 9);
  text(ctx, `of ${race.karts.length}`, 92, h - 84, 18, 'rgba(255,255,255,0.85)');
  const ix = 168, iy = h - 158, isz = 92;
  panel(ctx, ix, iy, isz, isz, 0.68);
  if (player.roulette > 0) {
    const icons = Object.values(ITEMS);
    const pick = icons[Math.floor(ui.t * 14) % icons.length];
    text(ctx, pick.icon, ix + isz / 2, iy + isz / 2 - 6, 46, '#fff');
    text(ctx, '···', ix + isz / 2, iy + isz - 15, 18, '#9be8ff');
  } else if (player.item) {
    const item = ITEMS[player.item];
    ctx.strokeStyle = item.color; ctx.lineWidth = 3;
    rr(ctx, ix + 3, iy + 3, isz - 6, isz - 6, 12); ctx.stroke();
    text(ctx, item.icon, ix + isz / 2, iy + isz / 2 - 10, 46, '#fff');
    text(ctx, 'SPACE', ix + isz / 2, iy + isz - 16, 15, item.color);
  } else {
    text(ctx, '—', ix + isz / 2, iy + isz / 2 - 8, 34, 'rgba(255,255,255,0.35)');
    text(ctx, 'grab a ?', ix + isz / 2, iy + isz - 16, 14, 'rgba(255,255,255,0.55)');
  }
  if (player.shieldTime > 0) text(ctx, '🫧 shield up', ix + isz / 2, iy - 18, 16, '#9be8ff');
  if (player.cometTime > 0) text(ctx, '☄️ COMET!', ix + isz / 2, iy - 18, 18, '#ffd94d');

  // Drift charge meter, bottom-centre: blue → orange → purple boost tiers.
  if (player.drifting || player.driftCharge > 0) {
    const bw = 260, bx = w / 2 - bw / 2, by = h - 74;
    panel(ctx, bx - 8, by - 26, bw + 16, 52, 0.55);
    text(ctx, 'DRIFT BOOST', w / 2, by - 11, 14, 'rgba(255,255,255,0.85)');
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    rr(ctx, bx, by + 2, bw, 14, 7); ctx.fill();
    const frac = Math.min(1, player.driftCharge / 1.5);
    const col = player.driftCharge > 1.5 ? '#c792ff' : player.driftCharge > 1.0 ? '#ff9f1c' : '#4dc9ff';
    ctx.fillStyle = col;
    if (frac > 0.02) { rr(ctx, bx, by + 2, bw * frac, 14, 7); ctx.fill(); }
    for (const mark of [0.65 / 1.5, 1.0 / 1.5]) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(bx + bw * mark - 1, by, 2, 18);
    }
  }

  // Speedometer, bottom-right.
  const cx = w - 118, cy = h - 108, rad = 82;
  panel(ctx, cx - rad - 14, cy - rad - 14, (rad + 14) * 2, (rad + 14) * 2, 0.5);
  const kmh = Math.round(Math.abs(player.fwdSpeed) * 0.36);
  const frac = Math.min(1, Math.abs(player.fwdSpeed) / 800);
  ctx.strokeStyle = 'rgba(255,255,255,0.20)';
  ctx.lineWidth = 13; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, cy, rad - 12, Math.PI * 0.78, Math.PI * 2.22); ctx.stroke();
  ctx.strokeStyle = player.boostTime > 0 ? '#ff9f1c' : '#4dc9ff';
  ctx.beginPath();
  ctx.arc(cx, cy, rad - 12, Math.PI * 0.78, Math.PI * (0.78 + 1.44 * frac));
  ctx.stroke();
  text(ctx, String(kmh), cx, cy - 8, 52, '#ffffff');
  text(ctx, 'km/h', cx, cy + 30, 17, 'rgba(255,255,255,0.75)');
  if (player.boostTime > 0) text(ctx, 'BOOST!', cx, cy + 56, 19, '#ff9f1c');

  // Centre banner (lap calls, wrong way, item names).
  if (ui.banner && ui.banner.until > ui.t) {
    const a = Math.min(1, (ui.banner.until - ui.t) / 0.4);
    ctx.globalAlpha = a;
    outlined(ctx, ui.banner.text, w / 2, h * 0.30, 58, ui.banner.color || '#ffffff', 'rgba(16,22,34,0.9)', 10);
    if (ui.banner.sub) text(ctx, ui.banner.sub, w / 2, h * 0.30 + 48, 22, '#e8ecf2');
    ctx.globalAlpha = 1;
  }
  if (player.wrongWay && race.phase === 'racing') {
    if (Math.floor(ui.t * 2.4) % 2 === 0) {
      outlined(ctx, '⚠ WRONG WAY ⚠', w / 2, h * 0.42, 44, '#ff5d5d', 'rgba(16,22,34,0.9)', 9);
    }
  }
  if (!player.onRoad && !player.onDirt && race.phase === 'racing' && player.speed > 120) {
    text(ctx, 'off-road — grip gone, speed bleeding', w / 2, h - 34, 17, 'rgba(255,255,255,0.85)');
  }

  // Countdown numerals.
  if (race.phase === 'countdown') {
    const n = Math.ceil(race.countdown);
    const fracIn = 1 - (race.countdown - Math.floor(race.countdown));
    ctx.save();
    ctx.translate(w / 2, h * 0.40);
    const scale = 1 + (1 - fracIn) * 0.45;
    ctx.scale(scale, scale);
    ctx.globalAlpha = Math.min(1, fracIn * 3);
    outlined(ctx, n > 0 ? String(n) : 'GO!', 0, 0, 150, n > 0 ? '#ffcf3f' : '#7be382', 'rgba(16,22,34,0.92)', 16);
    ctx.restore();
    text(ctx, 'hold ↑ / W to launch — drift with SHIFT', w / 2, h * 0.40 + 118, 21, '#ffffff');
  } else if (ui.goUntil > ui.t) {
    outlined(ctx, 'GO!', w / 2, h * 0.40, 150, '#7be382', 'rgba(16,22,34,0.92)', 16);
  }

  text(ctx, ui.muted ? '🔇 M' : '🔊 M', w - 40, h - 24, 16, 'rgba(255,255,255,0.7)');
}

// ------------------------------------------------------------------ screens
export function drawButtons(ctx, buttons, hoverId, t) {
  for (const btn of buttons) {
    const hover = btn.id === hoverId;
    const lift = hover ? -2 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rr(ctx, btn.x, btn.y + 5, btn.w, btn.h, 16); ctx.fill();
    const grad = ctx.createLinearGradient(btn.x, btn.y, btn.x, btn.y + btn.h);
    if (btn.primary) {
      grad.addColorStop(0, hover ? '#ffd94d' : '#ffcf3f');
      grad.addColorStop(1, hover ? '#ffb703' : '#f59e0b');
    } else {
      grad.addColorStop(0, hover ? 'rgba(52,68,96,0.95)' : 'rgba(30,42,64,0.92)');
      grad.addColorStop(1, hover ? 'rgba(38,52,78,0.95)' : 'rgba(22,32,50,0.92)');
    }
    ctx.fillStyle = grad;
    rr(ctx, btn.x, btn.y + lift, btn.w, btn.h, 16); ctx.fill();
    ctx.strokeStyle = btn.primary ? '#fff3b0' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    rr(ctx, btn.x, btn.y + lift, btn.w, btn.h, 16); ctx.stroke();
    text(ctx, btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + lift + 1,
      btn.fontSize || 25, btn.primary ? '#20304a' : '#ffffff');
    if (btn.primary && hover) {
      ctx.strokeStyle = `rgba(255,217,77,${0.5 + Math.sin(t * 8) * 0.3})`;
      ctx.lineWidth = 4;
      rr(ctx, btn.x - 5, btn.y + lift - 5, btn.w + 10, btn.h + 10, 20); ctx.stroke();
    }
  }
}

function shade(ctx, w, h, alpha = 0.45) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `rgba(10,16,28,${alpha})`);
  grad.addColorStop(0.55, `rgba(10,16,28,${alpha * 0.55})`);
  grad.addColorStop(1, `rgba(10,16,28,${alpha + 0.18})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

export function drawTitle(ctx, w, h, ui) {
  shade(ctx, w, h, 0.38);
  const bob = Math.sin(ui.t * 1.8) * 5;
  outlined(ctx, 'DRIFTLINE', w / 2, h * 0.20 + bob, Math.min(118, w * 0.105), '#ffcf3f', '#20304a', 15);
  outlined(ctx, 'G P', w / 2, h * 0.20 + 92 + bob, 64, '#4dc9ff', '#20304a', 11);
  text(ctx, 'Eight karts. Three circuits. One very rude shortcut on each.',
    w / 2, h * 0.20 + 152 + bob, 23, '#ffffff');
  drawButtons(ctx, ui.buttons, ui.hover, ui.t);
  text(ctx, '↑↓←→ / WASD drive · SHIFT drift (release for boost) · SPACE item · P pause · M mute',
    w / 2, h - 58, 19, 'rgba(255,255,255,0.9)');
  text(ctx, 'Touch buttons and gamepad work too. Best of three laps wins the harbour.',
    w / 2, h - 30, 17, 'rgba(255,255,255,0.65)');
}

export function drawSelect(ctx, w, h, ui, tracks, builtTracks) {
  shade(ctx, w, h, 0.62);
  outlined(ctx, 'CHOOSE YOUR CIRCUIT', w / 2, 66, 52, '#ffffff', '#20304a', 10);
  const cardW = Math.min(372, (w - 120) / 3), cardH = 330;
  const totalW = cardW * 3 + 36;
  const x0 = w / 2 - totalW / 2, y0 = 118;
  tracks.forEach((def, i) => {
    const x = x0 + i * (cardW + 18);
    const selected = ui.trackIdx === i;
    const hover = ui.hover === `track-${i}`;
    ctx.fillStyle = selected ? 'rgba(255,207,63,0.20)' : 'rgba(20,30,48,0.88)';
    rr(ctx, x, y0 + (hover && !selected ? -4 : 0), cardW, cardH, 20); ctx.fill();
    ctx.strokeStyle = selected ? '#ffcf3f' : 'rgba(255,255,255,0.28)';
    ctx.lineWidth = selected ? 4 : 2;
    rr(ctx, x, y0 + (hover && !selected ? -4 : 0), cardW, cardH, 20); ctx.stroke();
    // Mini circuit map.
    const bt = builtTracks[i];
    const b = bt.bounds;
    const s = Math.min((cardW - 44) / (b.maxX - b.minX), 168 / (b.maxY - b.minY));
    const ox = x + cardW / 2 - (b.minX + b.maxX) / 2 * s;
    const oy = y0 + 104 - (b.minY + b.maxY) / 2 * s;
    ctx.strokeStyle = def.theme.road;
    ctx.lineWidth = 15; ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let k = 0; k <= SAMPLES; k += 5) {
      const p = bt.line[k % SAMPLES];
      k === 0 ? ctx.moveTo(ox + p.x * s, oy + p.y * s) : ctx.lineTo(ox + p.x * s, oy + p.y * s);
    }
    ctx.stroke();
    ctx.strokeStyle = def.theme.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    const sc = bt.shortcut;
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(ox + sc.a.x * s, oy + sc.a.y * s);
    ctx.lineTo(ox + sc.b.x * s, oy + sc.b.y * s);
    ctx.stroke(); ctx.setLineDash([]);
    text(ctx, def.name, x + cardW / 2, y0 + 214, 27, '#ffffff');
    wrapText(ctx, def.tag, x + cardW / 2, y0 + 246, cardW - 36, 19, '#c9d6e8');
    wrapText(ctx, `💡 ${def.hint}`, x + cardW / 2, y0 + 300, cardW - 36, 16, '#ffe9b0');
    if (selected) text(ctx, '✓', x + cardW - 30, y0 + 30, 30, '#ffcf3f');
  });

  text(ctx, 'RIVALS', w / 2 - 330, y0 + cardH + 52, 19, 'rgba(255,255,255,0.8)', 'right');
  text(ctx, 'YOUR KART', w / 2 + 142, y0 + cardH + 52, 19, 'rgba(255,255,255,0.8)', 'right');
  // Colour swatches are buttons too (main lays them out); draw the rings here.
  ui.swatches.forEach((sw, i) => {
    ctx.fillStyle = sw.color;
    ctx.beginPath(); ctx.arc(sw.x, sw.y, 19, 0, 7); ctx.fill();
    ctx.strokeStyle = ui.colorIdx === i ? '#ffffff' : 'rgba(255,255,255,0.35)';
    ctx.lineWidth = ui.colorIdx === i ? 4 : 2;
    ctx.stroke();
  });
  drawButtons(ctx, ui.buttons, ui.hover, ui.t);
}

function wrapText(ctx, str, cx, y, maxW, size, color) {
  ctx.font = `600 ${size}px ${FONT}`;
  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxW && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  lines.forEach((l, i) => text(ctx, l, cx, y + i * (size + 5), size, color));
}

export function drawHowTo(ctx, w, h, ui) {
  shade(ctx, w, h, 0.72);
  const pw = Math.min(760, w - 80), ph = Math.min(600, h - 90);
  const x = w / 2 - pw / 2, y = h / 2 - ph / 2;
  panel(ctx, x, y, pw, ph, 0.94);
  outlined(ctx, 'HOW TO RACE', w / 2, y + 52, 46, '#ffcf3f', '#20304a', 9);
  const rows = [
    ['Drive', '↑ ↓ ← →  or  W A S D  (gamepad + touch too)'],
    ['Drift', 'Hold SHIFT + steer through a corner, release for a boost'],
    ['Item', 'SPACE — grab a ? box first; trailing racers get better loot'],
    ['Items', '🔥 Turbo · 🫧 Shield · 🛢️ Oil slick · 🐚 Seeker shell · ☄️ Comet'],
    ['Boost pads', 'Orange chevrons: free speed, no questions asked'],
    ['Off-road', 'Grass and sand scrub your speed; the dirt shortcut is faster'],
    ['Shortcuts', 'One per circuit, dashed on the minimap. The sign points the way'],
    ['Pause / mute', 'P or ESC · M'],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 118 + i * 48;
    text(ctx, k, x + 196, ry, 21, '#4dc9ff', 'right');
    text(ctx, v, x + 216, ry, 20, '#e8ecf2', 'left');
  });
  text(ctx, 'Three laps, eight karts. A hit spins you exactly once — then you race on.',
    w / 2, y + ph - 86, 19, '#ffe9b0');
  drawButtons(ctx, ui.buttons, ui.hover, ui.t);
}

export function drawPause(ctx, w, h, ui) {
  shade(ctx, w, h, 0.6);
  outlined(ctx, 'PAUSED', w / 2, h * 0.30, 76, '#ffffff', '#20304a', 12);
  text(ctx, 'The harbour waits for no one. (It is waiting.)', w / 2, h * 0.30 + 62, 21, '#c9d6e8');
  drawButtons(ctx, ui.buttons, ui.hover, ui.t);
}

export function drawResults(ctx, w, h, race, ui) {
  shade(ctx, w, h, 0.58);
  const player = race.player;
  const title = player.position === 1 ? '🏆 YOU WIN THE HARBOUR!'
    : player.position <= 3 ? `PODIUM — ${ORDINAL[player.position - 1].toUpperCase()} PLACE`
      : `FINISHED ${ORDINAL[player.position - 1].toUpperCase()}`;
  outlined(ctx, title, w / 2, 74, 54, player.position === 1 ? '#ffcf3f' : '#ffffff', '#20304a', 11);
  text(ctx, `${race.def.name} · ${race.difficulty.name} rivals · your best lap ${formatTime(player.bestLap)}`,
    w / 2, 122, 20, '#c9d6e8');

  const tw = Math.min(640, w - 100), tx = w / 2 - tw / 2, ty = 152;
  panel(ctx, tx, ty, tw, race.karts.length * 46 + 58, 0.9);
  text(ctx, 'POS', tx + 52, ty + 30, 16, 'rgba(255,255,255,0.6)');
  text(ctx, 'DRIVER', tx + 150, ty + 30, 16, 'rgba(255,255,255,0.6)', 'left');
  text(ctx, 'TIME / GAP', tx + tw - 218, ty + 30, 16, 'rgba(255,255,255,0.6)');
  text(ctx, 'BEST LAP', tx + tw - 30, ty + 30, 16, 'rgba(255,255,255,0.6)', 'right');
  const winner = race.standings[0];
  race.standings.forEach((kart, i) => {
    const ry = ty + 72 + i * 46;
    if (kart.isPlayer) {
      ctx.fillStyle = 'rgba(255,207,63,0.20)';
      rr(ctx, tx + 10, ry - 21, tw - 20, 42, 10); ctx.fill();
    }
    if (i === 0) text(ctx, '👑', tx + 24, ry, 22, '#ffcf3f');
    text(ctx, ORDINAL[i], tx + 62, ry, 22, i === 0 ? '#ffcf3f' : '#ffffff');
    ctx.fillStyle = kart.color;
    ctx.beginPath(); ctx.arc(tx + 112, ry, 13, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2; ctx.stroke();
    text(ctx, kart.name, tx + 138, ry, 23, kart.isPlayer ? '#ffcf3f' : '#e8ecf2', 'left');
    let timeStr;
    if (kart.finished) {
      timeStr = i === 0 || !winner.finished
        ? formatTime(kart.finishTime)
        : `+${(kart.finishTime - winner.finishTime).toFixed(2)}`;
    } else {
      // Still racing when you crossed: estimate the gap from progress.
      const gapSamples = Math.max(0, race.def.laps * SAMPLES - kart.total);
      const eta = gapSamples * race.track.step / 430;
      const behind = winner.finished ? race.time - winner.finishTime : 0;
      timeStr = `+${(behind + eta).toFixed(1)}s …`;
    }
    text(ctx, timeStr, tx + tw - 218, ry, 21, '#9be8ff');
    text(ctx, formatTime(kart.bestLap), tx + tw - 30, ry, 19, 'rgba(255,255,255,0.8)', 'right');
  });
  if (player.position > 3) {
    text(ctx, 'Tip: drift every corner and save the seeker shell for the final lap.',
      w / 2, ty + race.karts.length * 46 + 92, 19, '#ffe9b0');
  }
  drawButtons(ctx, ui.buttons, ui.hover, ui.t);
}
