// input.js — keyboard, touch buttons and gamepad, unified into one
// per-frame control state the race simulation consumes. Edge-triggered
// actions (item, pause, mute, menu keys) are queued as events for main.js.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.events = [];           // 'item' | 'pause' | 'mute' | 'confirm' | 'back' | 'restart'
    this.touch = { steer: 0, throttle: false, brake: false, drift: false };
    this.padItemWas = false;
    this.padPauseWas = false;

    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(k);
      if (k === ' ' || k === 'enter' && false) this.events.push('item');
      if (k === 'x' || k === 'f') this.events.push('item');
      if (k === 'p' || k === 'escape') this.events.push('pause');
      if (k === 'm') this.events.push('mute');
      if (k === 'enter') this.events.push('confirm');
      if (k === 'r') this.events.push('restart');
      if (k === '1' || k === '2' || k === '3') this.events.push(`track${k}`);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());

    // Touch buttons are real DOM buttons (see index.html) so they get
    // proper press states; we just mirror their held state here.
    const bind = (id, on, off) => {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e) => { e.preventDefault(); el.classList.add('held'); on(); };
      const end = (e) => { e.preventDefault(); el.classList.remove('held'); off(); };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointerleave', end);
      el.addEventListener('pointercancel', end);
    };
    bind('t-left', () => { this.touch.steer = -1; }, () => { if (this.touch.steer < 0) this.touch.steer = 0; });
    bind('t-right', () => { this.touch.steer = 1; }, () => { if (this.touch.steer > 0) this.touch.steer = 0; });
    bind('t-gas', () => { this.touch.throttle = true; }, () => { this.touch.throttle = false; });
    bind('t-brake', () => { this.touch.brake = true; }, () => { this.touch.brake = false; });
    bind('t-drift', () => { this.touch.drift = true; }, () => { this.touch.drift = false; });
    const itemBtn = document.getElementById('t-item');
    if (itemBtn) {
      itemBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        itemBtn.classList.add('held');
        this.events.push('item');
      });
      itemBtn.addEventListener('pointerup', () => itemBtn.classList.remove('held'));
    }
    this.canvas = canvas;
  }

  // Current held controls. Steering is analogue when a gamepad stick is used.
  state() {
    const k = this.keys;
    let steer = 0;
    if (k.has('arrowleft') || k.has('a')) steer -= 1;
    if (k.has('arrowright') || k.has('d')) steer += 1;
    steer += this.touch.steer;
    let throttle = k.has('arrowup') || k.has('w') || this.touch.throttle;
    let brake = k.has('arrowdown') || k.has('s') || this.touch.brake;
    let drift = k.has('shift') || k.has('z') || k.has('c') || this.touch.drift;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const axis = pad.axes[0] || 0;
      if (Math.abs(axis) > 0.16) steer = Math.max(-1, Math.min(1, axis));
      const btn = (i) => pad.buttons[i] && pad.buttons[i].pressed;
      if (btn(7) || btn(0)) throttle = true;          // RT or A
      if (btn(6) || btn(1)) brake = true;             // LT or B
      if (btn(4) || btn(5)) drift = true;             // bumpers
      const itemNow = btn(2) || btn(3);               // X / Y
      if (itemNow && !this.padItemWas) this.events.push('item');
      this.padItemWas = itemNow;
      const pauseNow = btn(9);
      if (pauseNow && !this.padPauseWas) this.events.push('pause');
      this.padPauseWas = pauseNow;
      break;
    }
    return {
      steer: Math.max(-1, Math.min(1, steer)),
      throttle, brake, drift,
      item: false,   // item is edge-triggered via events; main sets it
    };
  }

  drainEvents() {
    const ev = this.events;
    this.events = [];
    return ev;
  }
}
