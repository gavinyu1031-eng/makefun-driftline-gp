// race.js — the simulation: kart physics, drifting, items, AI drivers,
// lap/position bookkeeping and collisions. Pure logic, no drawing: render.js
// reads this state, main.js feeds it input and drains its event queue for
// sound. Fixed-timestep friendly — main steps it at 120 Hz substeps.

import {
  SAMPLES, ROAD_HALF, RUNOFF, buildTrack, nearestSample, shortcutDist,
  wrapAngle, wrapIndex, rng,
} from './tracks.js';

export const ITEMS = {
  turbo:  { name: 'Turbo Can',   icon: '🔥', color: '#ff7b33', blurb: 'Instant boost' },
  shield: { name: 'Bubble Shield', icon: '🫧', color: '#4dc9ff', blurb: 'Blocks one hit' },
  slick:  { name: 'Oil Slick',   icon: '🛢️', color: '#8d6e63', blurb: 'Drop behind you' },
  seeker: { name: 'Seeker Shell', icon: '🐚', color: '#ff4d6d', blurb: 'Homes on the kart ahead' },
  comet:  { name: 'Comet Star',  icon: '☄️', color: '#ffd94d', blurb: 'Fast, glowing, untouchable' },
};

export const DRIVERS = [
  { name: 'YOU',   color: '#ffcf3f', trim: '#20304a', skill: 1.0,  aggro: 0.5 },
  { name: 'Pip',   color: '#ff5d5d', trim: '#ffffff', skill: 0.94, aggro: 0.7 },
  { name: 'Marlo', color: '#4dc9ff', trim: '#123a5c', skill: 0.97, aggro: 0.4 },
  { name: 'June',  color: '#7be382', trim: '#1d4d2a', skill: 0.92, aggro: 0.3 },
  { name: 'Vega',  color: '#c792ff', trim: '#3a1d5c', skill: 0.99, aggro: 0.8 },
  { name: 'Otto',  color: '#ff9f43', trim: '#5c3312', skill: 0.90, aggro: 0.5 },
  { name: 'Sable', color: '#f2f2f2', trim: '#222831', skill: 0.96, aggro: 0.6 },
  { name: 'Rook',  color: '#3fd0c9', trim: '#0f3d3a', skill: 0.93, aggro: 0.9 },
];

export const DIFFICULTIES = [
  { id: 'rookie', name: 'Rookie', aiSpeed: 0.90, aiAggro: 0.5, blurb: 'Friendly rivals, gentle rubber-banding' },
  { id: 'pro',    name: 'Pro',    aiSpeed: 0.97, aiAggro: 1.0, blurb: 'Proper racing lines, items fly' },
  { id: 'turbo',  name: 'Turbo',  aiSpeed: 1.03, aiAggro: 1.5, blurb: 'They want your trophy. Badly.' },
];

const TOP_SPEED = 565;        // world units / second on asphalt
const BOOST_SPEED = 790;
const ACCEL = 360;
const BRAKE = 620;
const REVERSE_TOP = 175;
const KART_R = 27;

let kartSeq = 0;

export class Kart {
  constructor(driver, isPlayer, index = 0) {
    this.id = kartSeq++;
    this.driver = driver;
    this.name = driver.name;
    this.color = driver.color;
    this.trim = driver.trim;
    this.isPlayer = isPlayer;
    this.x = 0; this.y = 0; this.angle = 0;
    this.vx = 0; this.vy = 0;
    this.steerVis = 0;          // smoothed steering for the front wheels
    this.sampleIdx = 0;         // nearest centreline sample
    this.total = 0;             // unwrapped progress, in samples
    this.lateral = 0;
    this.onRoad = true; this.onDirt = false;
    this.drifting = false; this.driftDir = 0; this.driftCharge = 0;
    this.boostTime = 0; this.boostLevel = 0;
    this.spinTime = 0; this.spinAngle = 0;
    this.shieldTime = 0; this.cometTime = 0;
    this.item = null; this.roulette = 0;
    this.lap = 1; this.lapStart = 0; this.lapTimes = []; this.bestLap = Infinity;
    this.finished = false; this.finishTime = 0;
    this.position = 8;
    this.wrongWay = false;
    this.padCooldown = 0;
    this.slickImmune = 0;
    this.ai = {
      lane: 0, phase: (index * 1.37) % 6.28, wobble: 0.28 + (index % 5) * 0.07,
      itemDelay: 0, shortcutLap: -1, wantsShortcut: index % 2 === 0,
      mistake: 0, mistakeTimer: 4 + index * 1.3,
    };
  }
  get speed() { return Math.hypot(this.vx, this.vy); }
  get fwdSpeed() { return this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle); }
}

export class Race {
  constructor(trackDef, difficulty, playerColor, seed = 1) {
    this.track = buildTrack(trackDef);
    this.def = trackDef;
    this.difficulty = difficulty;
    this.rand = rng(seed * 7919 + trackDef.seed);
    this.phase = 'countdown';       // countdown → racing → done
    this.countdown = 3.6;
    this.time = 0;
    this.events = [];
    this.projectiles = [];
    this.slicks = [];
    this.particles = [];
    this.karts = DRIVERS.map((d, i) => {
      const k = new Kart(d, i === 0, i);
      if (i === 0 && playerColor) { k.color = playerColor; }
      return k;
    });
    this.player = this.karts[0];
    this.placeGrid();
    this.updatePositions();
  }

  placeGrid() {
    const line = this.track.line;
    // Two staggered columns behind the start line; player starts 5th so
    // there is a pack to fight through from the first corner.
    const order = [1, 2, 3, 4, 0, 5, 6, 7];
    order.forEach((kartIdx, slot) => {
      const k = this.karts[kartIdx];
      const row = Math.floor(slot / 2), col = slot % 2;
      const back = 26 + row * 30;                    // samples behind line
      const idx = wrapIndex(-back);
      const p = line[idx];
      const lat = col === 0 ? -46 : 46;
      k.x = p.x + p.nx * lat; k.y = p.y + p.ny * lat;
      k.angle = p.ang;
      k.sampleIdx = idx;
      k.total = -back;
      k.lateral = lat;
      k.ai.lane = lat * 0.7;
    });
  }

  emit(type, kart, extra = {}) { this.events.push({ type, kart, ...extra }); }

  // ---- items ------------------------------------------------------------
  grantItem(kart) {
    // Comeback weighting: leaders get defence, trailers get artillery.
    const pos = kart.position;
    const table = pos <= 2
      ? [['slick', 34], ['shield', 30], ['turbo', 26], ['seeker', 10]]
      : pos <= 5
        ? [['turbo', 30], ['seeker', 26], ['shield', 20], ['slick', 14], ['comet', 10]]
        : [['comet', 26], ['turbo', 30], ['seeker', 30], ['shield', 14]];
    let roll = this.rand() * 100;
    for (const [item, w] of table) { roll -= w; if (roll <= 0) return item; }
    return 'turbo';
  }

  useItem(kart) {
    if (!kart.item || kart.spinTime > 0) return;
    const item = kart.item;
    kart.item = null;
    const back = { x: kart.x - Math.cos(kart.angle) * 44, y: kart.y - Math.sin(kart.angle) * 44 };
    switch (item) {
      case 'turbo':
        kart.boostTime = Math.max(kart.boostTime, 1.7); kart.boostLevel = 2;
        this.emit('boost', kart); break;
      case 'comet':
        kart.cometTime = 4.6; kart.boostTime = Math.max(kart.boostTime, 4.6); kart.boostLevel = 3;
        this.emit('boost', kart); break;
      case 'shield':
        kart.shieldTime = 14; this.emit('shieldUp', kart); break;
      case 'slick':
        this.slicks.push({ x: back.x, y: back.y, life: 26, owner: kart, r: 36 });
        kart.slickImmune = 1.6; this.emit('slickDrop', kart); break;
      case 'seeker': {
        const ahead = this.karts
          .filter((o) => o !== kart && !o.finished && o.total > kart.total)
          .sort((a, b) => a.total - b.total)[0] || null;
        this.projectiles.push({
          x: kart.x + Math.cos(kart.angle) * 46, y: kart.y + Math.sin(kart.angle) * 46,
          angle: kart.angle, speed: 760, life: 7, owner: kart, target: ahead, age: 0,
        });
        this.emit('launch', kart); break;
      }
    }
    this.emit('itemUsed', kart, { item });
  }

  spinKart(kart, cause) {
    if (kart.spinTime > 0 || kart.finished) return;
    if (kart.cometTime > 0) return;
    if (kart.shieldTime > 0) {
      kart.shieldTime = 0;
      this.emit('shieldBreak', kart);
      return;
    }
    kart.spinTime = 1.45;               // exactly one spin, then control returns
    kart.drifting = false; kart.driftCharge = 0;
    kart.boostTime = 0;
    this.emit('spin', kart, { cause });
    for (let i = 0; i < 10; i++) this.spawnParticle(kart.x, kart.y, 'star');
  }

  spawnParticle(x, y, kind, vx = 0, vy = 0) {
    if (this.particles.length > 700) return;
    this.particles.push({
      x, y, vx: vx + (this.rand() - 0.5) * 60, vy: vy + (this.rand() - 0.5) * 60,
      life: 0, maxLife: kind === 'smoke' ? 0.8 : 0.55, kind,
      size: 6 + this.rand() * 12,
    });
  }

  // ---- AI ---------------------------------------------------------------
  aiInput(kart, dt) {
    const track = this.track, line = track.line;
    const ai = kart.ai;
    // Occasional human-ish mistake: a lifted throttle or a wide line.
    ai.mistakeTimer -= dt;
    if (ai.mistakeTimer <= 0) {
      ai.mistakeTimer = 5 + this.rand() * 9;
      ai.mistake = this.rand() < 0.35 ? 0.55 + this.rand() * 0.5 : 0;
    }
    if (ai.mistake > 0) ai.mistake -= dt;

    const speed = kart.speed;
    const look = Math.round(16 + speed / track.step * 0.52);
    let targetIdx = wrapIndex(kart.sampleIdx + look);
    let lane = ai.lane + Math.sin(this.time * ai.wobble + ai.phase) * 26;

    // Shortcut: some drivers dive for the dirt cut once a lap.
    const sc = track.shortcut;
    let target = null;
    if (sc && ai.wantsShortcut && ai.shortcutLap !== kart.lap) {
      const untilFrom = wrapIndex(sc.from - kart.sampleIdx);
      const span = wrapIndex(sc.to - sc.from);
      const sinceFrom = wrapIndex(kart.sampleIdx - sc.from);
      if (untilFrom < 46) {
        target = { x: sc.a.x, y: sc.a.y };
      } else if (sinceFrom < span) {
        const f = Math.min(1, sinceFrom / span + 0.25);
        target = { x: sc.a.x + (sc.b.x - sc.a.x) * f, y: sc.a.y + (sc.b.y - sc.a.y) * f };
        if (sinceFrom > span - 8) ai.shortcutLap = kart.lap;
      }
    }
    if (!target) {
      // Avoid the kart directly ahead by shifting lane.
      for (const o of this.karts) {
        if (o === kart) continue;
        const gap = o.total - kart.total;
        if (gap > 0 && gap < 16 && Math.abs(o.lateral - lane) < 52) {
          lane += (lane <= o.lateral ? -58 : 58) * (0.5 + kart.driver.aggro * 0.5);
        }
      }
      lane = Math.max(-72, Math.min(72, lane));
      const p = line[targetIdx];
      target = { x: p.x + p.nx * lane, y: p.y + p.ny * lane };
    }

    const desired = Math.atan2(target.y - kart.y, target.x - kart.x);
    const diff = wrapAngle(desired - kart.angle);
    const steer = Math.max(-1, Math.min(1, diff * 2.4));

    // Corner speed from curvature ahead, skill, difficulty, rubber-banding.
    const curve = Math.max(
      line[wrapIndex(kart.sampleIdx + 22)].curve,
      line[wrapIndex(kart.sampleIdx + 44)].curve * 0.9,
    );
    const rubber = 1 + Math.max(-0.045, Math.min(0.07,
      (this.player.total - kart.total) / 2600));
    let targetSpeed = TOP_SPEED * kart.driver.skill * this.difficulty.aiSpeed * rubber;
    // Curvature over the lookahead window runs ~0.15 (straight) to ~1.7
    // (hairpin) on these circuits; map that to a cornering speed factor.
    targetSpeed *= Math.max(0.38, Math.min(1, 1.25 - curve * 0.62));
    if (ai.mistake > 0) targetSpeed *= 0.78;
    if (Math.abs(diff) > 0.9) targetSpeed *= 0.55;

    const throttle = speed < targetSpeed + 25;
    const brake = speed > targetSpeed + 95;
    const drift = Math.abs(diff) > 0.52 && speed > 345 && curve > 0.30;

    // Item use: hold briefly, then fire with aggression-scaled eagerness.
    let item = false;
    if (kart.item) {
      ai.itemDelay -= dt;
      if (ai.itemDelay <= 0) {
        const someoneAhead = this.karts.some((o) => o !== kart && o.total > kart.total && o.total - kart.total < 260);
        const someoneBehind = this.karts.some((o) => o !== kart && kart.total - o.total > 0 && kart.total - o.total < 90);
        item = kart.item === 'turbo' || kart.item === 'comet' || kart.item === 'shield'
          ? this.rand() < 0.9
          : kart.item === 'seeker' ? someoneAhead
            : someoneBehind || this.rand() < 0.3 * this.difficulty.aiAggro;
        ai.itemDelay = 0.4 + this.rand() * 1.6 / this.difficulty.aiAggro;
      }
    } else {
      ai.itemDelay = 0.5 + this.rand() * 2.2 / this.difficulty.aiAggro;
    }
    return { steer, throttle, brake, drift, item };
  }

  // ---- physics ----------------------------------------------------------
  stepKart(kart, input, dt) {
    const track = this.track;
    if (kart.roulette > 0) {
      kart.roulette -= dt;
      if (this.rand() < dt * 14) this.emit('roulette', kart);
      if (kart.roulette <= 0) {
        kart.item = this.grantItem(kart);
        this.emit('itemReady', kart, { item: kart.item });
      }
    }
    if (input.item) this.useItem(kart);
    kart.boostTime = Math.max(0, kart.boostTime - dt);
    kart.shieldTime = Math.max(0, kart.shieldTime - dt);
    kart.cometTime = Math.max(0, kart.cometTime - dt);
    kart.padCooldown = Math.max(0, kart.padCooldown - dt);
    kart.slickImmune = Math.max(0, kart.slickImmune - dt);

    const spinning = kart.spinTime > 0;
    if (spinning) {
      kart.spinTime -= dt;
      kart.spinAngle += dt * 11 * Math.max(0.25, kart.spinTime);
    } else {
      kart.spinAngle *= Math.max(0, 1 - dt * 8);
    }

    const fwd = { x: Math.cos(kart.angle), y: Math.sin(kart.angle) };
    let fSpeed = kart.vx * fwd.x + kart.vy * fwd.y;
    let lSpeed = -kart.vx * fwd.y + kart.vy * fwd.x;

    // Steering: sharper while drifting, scaled by speed, reversed in reverse.
    const speedRatio = Math.min(1, Math.abs(fSpeed) / 300);
    const wantDrift = input.drift && Math.abs(input.steer) > 0.25 && fSpeed > 265 && !spinning;
    if (wantDrift && !kart.drifting) {
      kart.drifting = true;
      kart.driftDir = Math.sign(input.steer);
      kart.driftCharge = 0;
      this.emit('driftStart', kart);
    }
    if (kart.drifting) {
      if (!input.drift || fSpeed < 190 || spinning) {
        // Release: charge converts to boost — the heart of the game feel.
        if (kart.driftCharge > 0.65 && !spinning) {
          const level = kart.driftCharge > 1.5 ? 3 : kart.driftCharge > 1.0 ? 2 : 1;
          kart.boostTime = Math.max(kart.boostTime, 0.55 + level * 0.42);
          kart.boostLevel = level;
          this.emit('driftBoost', kart, { level });
        }
        kart.drifting = false; kart.driftCharge = 0;
      } else {
        kart.driftCharge += dt * (0.75 + Math.abs(input.steer) * 0.55);
        if (this.rand() < dt * 46) {
          this.spawnParticle(
            kart.x - fwd.x * 26, kart.y - fwd.y * 26, 'smoke',
            -kart.vx * 0.12, -kart.vy * 0.12);
        }
      }
    }

    if (!spinning && this.phase !== 'countdown') {
      const turnRate = (kart.drifting ? 3.05 : 2.35) * (0.35 + 0.65 * speedRatio);
      const steerEff = kart.drifting
        ? kart.driftDir * (0.72 + 0.38 * Math.abs(input.steer))
        : input.steer;
      kart.angle += steerEff * turnRate * dt * (fSpeed < -8 ? -1 : 1);
    }
    kart.steerVis += ((input.steer || 0) - kart.steerVis) * Math.min(1, dt * 10);

    // Engine / brake / reverse.
    const boosting = kart.boostTime > 0;
    const surfaceTop = kart.onRoad ? 1 : kart.onDirt ? 0.72 : 0.46;
    const top = (boosting ? BOOST_SPEED : TOP_SPEED) * (boosting ? Math.max(surfaceTop, 0.85) : surfaceTop);
    if (this.phase !== 'countdown' && !spinning) {
      if (input.throttle) {
        const power = ACCEL * (boosting ? 1.5 : 1) * Math.max(0.12, 1 - fSpeed / (top * 1.12));
        fSpeed += power * dt;
      }
      if (input.brake) {
        if (fSpeed > 24) fSpeed -= BRAKE * dt;
        else fSpeed = Math.max(-REVERSE_TOP, fSpeed - ACCEL * 0.72 * dt);
      }
    }
    // Drag + rolling resistance; off-road scrubs speed hard.
    const drag = kart.onRoad || kart.onDirt ? 0.16 : 0.85;
    fSpeed -= fSpeed * drag * dt;
    if (!input.throttle && !boosting) fSpeed -= fSpeed * 0.35 * dt;
    if (fSpeed > top) fSpeed -= (fSpeed - top) * Math.min(1, dt * 2.2);

    // Lateral grip: velocity mostly follows the nose; drifting loosens it.
    const grip = kart.drifting ? 2.1 : 9.5;
    lSpeed -= lSpeed * Math.min(1, grip * dt);
    if (spinning) { fSpeed -= fSpeed * Math.min(1, dt * 2.4); lSpeed -= lSpeed * Math.min(1, dt * 3); }

    const nf = { x: Math.cos(kart.angle), y: Math.sin(kart.angle) };
    kart.vx = nf.x * fSpeed - nf.y * lSpeed;
    kart.vy = nf.y * fSpeed + nf.x * lSpeed;
    kart.x += kart.vx * dt;
    kart.y += kart.vy * dt;

    if (boosting && this.rand() < dt * 60) {
      this.spawnParticle(kart.x - nf.x * 34, kart.y - nf.y * 34, 'flame',
        -nf.x * 190, -nf.y * 190);
    }
    if (!kart.onRoad && !kart.onDirt && kart.speed > 170 && this.rand() < dt * 30) {
      this.spawnParticle(kart.x, kart.y, 'dust', -kart.vx * 0.1, -kart.vy * 0.1);
    }

    this.updateProgress(kart);
    this.collideWorld(kart, dt);
    this.checkPickups(kart);
  }

  updateProgress(kart) {
    const near = nearestSample(this.track, kart.x, kart.y, kart.sampleIdx);
    let delta = near.index - kart.sampleIdx;
    if (delta > SAMPLES / 2) delta -= SAMPLES;
    if (delta < -SAMPLES / 2) delta += SAMPLES;
    delta = Math.max(-46, Math.min(46, delta));   // no teleporting progress
    kart.sampleIdx = near.index;
    kart.lateral = near.lateral;
    kart.distToLine = near.dist;
    const prevTotal = kart.total;
    kart.total += delta;
    kart.onDirt = shortcutDist(this.track, kart.x, kart.y) <= this.track.shortcut.half;
    kart.onRoad = near.dist <= ROAD_HALF;
    kart.wrongWay = this.phase === 'racing' && kart.fwdSpeed > 130 &&
      Math.abs(wrapAngle(kart.angle - this.track.line[kart.sampleIdx].ang)) > 2.35;

    const lapNow = Math.floor(kart.total / SAMPLES) + 1;
    if (lapNow > kart.lap && kart.total > 0) {
      const lapTime = this.time - kart.lapStart;
      if (kart.lap >= 1 && prevTotal > 0) {
        kart.lapTimes.push(lapTime);
        kart.bestLap = Math.min(kart.bestLap, lapTime);
      }
      kart.lapStart = this.time;
      kart.lap = lapNow;
      if (lapNow <= this.def.laps) this.emit('lap', kart, { lap: lapNow, lapTime });
    }
    if (!kart.finished && kart.total >= this.def.laps * SAMPLES) {
      kart.finished = true;
      kart.finishTime = this.time;
      // The finish crossing is also the final lap crossing above, which
      // already recorded that lap — only add one here if it somehow didn't.
      if (kart.lapTimes.length < this.def.laps) {
        const lapTime = this.time - kart.lapStart;
        if (lapTime > 1) {
          kart.lapTimes.push(lapTime);
          kart.bestLap = Math.min(kart.bestLap, lapTime);
        }
      }
      this.emit('finish', kart);
    }
  }

  collideWorld(kart, dt = 0) {
    // Barrier at the edge of the runoff (the shortcut chord gets its own).
    const p = this.track.line[kart.sampleIdx];
    const dx = kart.x - p.x, dy = kart.y - p.y;
    const dist = Math.hypot(dx, dy);
    const limit = ROAD_HALF + RUNOFF;
    const onShortcut = shortcutDist(this.track, kart.x, kart.y) <= this.track.shortcut.half + RUNOFF;
    if (dist > limit && !onShortcut && dist > 0.001) {
      const nx = dx / dist, ny = dy / dist;
      kart.x = p.x + nx * limit;
      kart.y = p.y + ny * limit;
      // Scrape along the barrier: ease the nose toward the track direction
      // so a head-on hit slides and recovers instead of sticking fast.
      const tangent = kart.fwdSpeed >= 0 ? p.ang : p.ang + Math.PI;
      kart.angle += wrapAngle(tangent - kart.angle) * Math.min(1, dt * 2.6);
      const outward = kart.vx * nx + kart.vy * ny;
      if (outward > 0) {
        kart.vx -= nx * outward * 1.35;
        kart.vy -= ny * outward * 1.35;
        if (outward > 150) {
          this.emit('crash', kart, { strength: outward });
          for (let i = 0; i < 8; i++) this.spawnParticle(kart.x, kart.y, 'spark');
        } else if (outward > 55) {
          this.emit('bump', kart);
        }
      }
    }
  }

  checkPickups(kart) {
    if (this.phase !== 'racing' || kart.finished) return;
    for (const box of this.track.boxes) {
      if (box.taken > 0) continue;
      if (Math.hypot(kart.x - box.x, kart.y - box.y) < 46 && !kart.item && kart.roulette <= 0) {
        box.taken = 6;
        kart.roulette = 0.85;
        this.emit('pickup', kart);
      }
    }
    if (kart.padCooldown <= 0) {
      for (const pad of this.track.boosts) {
        if (Math.hypot(kart.x - pad.x, kart.y - pad.y) < 78) {
          kart.boostTime = Math.max(kart.boostTime, 1.05);
          kart.boostLevel = Math.max(kart.boostLevel, 2);
          kart.padCooldown = 1.4;
          this.emit('padBoost', kart);
          break;
        }
      }
    }
  }

  collideKarts() {
    for (let i = 0; i < this.karts.length; i++) {
      for (let j = i + 1; j < this.karts.length; j++) {
        const a = this.karts[i], b = this.karts[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > KART_R * 2 || d < 0.001) continue;
        const nx = dx / d, ny = dy / d;
        const push = (KART_R * 2 - d) / 2;
        a.x -= nx * push; a.y -= ny * push;
        b.x += nx * push; b.y += ny * push;
        const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rel < 0) {
          const impulse = -rel * 0.72;
          a.vx -= nx * impulse; a.vy -= ny * impulse;
          b.vx += nx * impulse; b.vy += ny * impulse;
          if (-rel > 130) this.emit('bump', a.isPlayer ? a : b);
        }
        // A comet kart bowls through the pack.
        if (a.cometTime > 0 && b.cometTime <= 0) this.spinKart(b, 'comet');
        if (b.cometTime > 0 && a.cometTime <= 0) this.spinKart(a, 'comet');
      }
    }
  }

  stepHazards(dt) {
    for (const box of this.track.boxes) box.taken = Math.max(0, box.taken - dt);
    for (const s of this.slicks) {
      s.life -= dt;
      for (const k of this.karts) {
        if (k === s.owner && k.slickImmune > 0) continue;
        if (Math.hypot(k.x - s.x, k.y - s.y) < s.r + 14 && k.speed > 90) {
          this.spinKart(k, 'slick');
          s.life = Math.min(s.life, 0.01);
        }
      }
    }
    this.slicks = this.slicks.filter((s) => s.life > 0);

    for (const pr of this.projectiles) {
      pr.age += dt; pr.life -= dt;
      if (pr.target && !pr.target.finished) {
        const desired = Math.atan2(pr.target.y - pr.y, pr.target.x - pr.x);
        const diff = wrapAngle(desired - pr.angle);
        pr.angle += Math.max(-2.6 * dt, Math.min(2.6 * dt, diff * 3.2 * dt * 3));
      }
      pr.x += Math.cos(pr.angle) * pr.speed * dt;
      pr.y += Math.sin(pr.angle) * pr.speed * dt;
      if (this.rand() < dt * 40) this.spawnParticle(pr.x, pr.y, 'spark');
      for (const k of this.karts) {
        if (k === pr.owner && pr.age < 0.45) continue;
        if (Math.hypot(k.x - pr.x, k.y - pr.y) < 42) {
          this.spinKart(k, 'seeker');
          pr.life = 0;
          break;
        }
      }
      // Shells die on the barrier.
      const near = nearestSample(this.track, pr.x, pr.y, pr.owner.sampleIdx);
      if (near.dist > ROAD_HALF + RUNOFF + 30 &&
          shortcutDist(this.track, pr.x, pr.y) > this.track.shortcut.half + RUNOFF) {
        pr.life = 0;
        this.emit('shellWall', pr.owner);
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);

    for (const p of this.particles) {
      p.life += dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= 1 - dt * 2.2; p.vy *= 1 - dt * 2.2;
    }
    this.particles = this.particles.filter((p) => p.life < p.maxLife);
  }

  updatePositions() {
    const sorted = [...this.karts].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.total - a.total;
    });
    sorted.forEach((k, i) => { k.position = i + 1; });
    this.standings = sorted;
  }

  // One simulation step. playerInput drives kart 0 unless autopilot is on
  // (demo/attract mode and screenshot presets).
  step(dt, playerInput, autopilot = false) {
    if (this.phase === 'countdown') {
      const before = Math.ceil(this.countdown);
      this.countdown -= dt;
      const after = Math.ceil(this.countdown);
      if (after !== before && after >= 0) this.emit('countBeep', this.player, { n: after });
      if (this.countdown <= 0) {
        this.phase = 'racing';
        for (const k of this.karts) k.lapStart = 0;
        this.emit('go', this.player);
      }
    } else {
      // Racing, or done-for-the-player while the AI finishes behind the
      // results table: the clock keeps running either way.
      this.time += dt;
    }
    for (const kart of this.karts) {
      const input = kart.isPlayer && !autopilot
        ? playerInput
        : this.phase === 'racing' || autopilot
          ? this.aiInput(kart, dt)
          : { steer: 0, throttle: false, brake: false, drift: false, item: false };
      this.stepKart(kart, input, dt);
    }
    this.collideKarts();
    this.stepHazards(dt);
    this.updatePositions();
    if (this.player.finished && this.phase === 'racing') this.phase = 'done';
  }
}

export function formatTime(t) {
  if (!isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
