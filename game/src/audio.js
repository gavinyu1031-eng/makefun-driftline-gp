// audio.js — every sound in Driftline GP is synthesised with WebAudio.
// No audio files, no network: an engine hum that tracks your speed, skid
// noise while drifting, countdown beeps, item jingles, boost whooshes,
// crash thuds, a finish fanfare and a little chiptune bassline that only
// plays during the race. M toggles mute; the context starts on the first
// user gesture, as browsers require.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = false;
    this.beat = 0;
    this.nextBeat = 0;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows speed.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start();

    // Skid: looped filtered noise, gain follows drift.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this.skid = ctx.createBufferSource();
    this.skid.buffer = buf; this.skid.loop = true;
    this.skidFilter = ctx.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 900;
    this.skidFilter.Q.value = 1.4;
    this.skidGain = ctx.createGain();
    this.skidGain.gain.value = 0;
    this.skid.connect(this.skidFilter).connect(this.skidGain).connect(this.master);
    this.skid.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.55;
  }

  // Called every frame with the player kart's state.
  update(speedRatio, drifting, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 55 + Math.abs(speedRatio) * 165;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(320 + Math.abs(speedRatio) * 900, t, 0.08);
    this.engineGain.gain.setTargetAtTime(racing ? 0.045 + Math.abs(speedRatio) * 0.05 : 0, t, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting ? 0.07 : 0, t, 0.06);
    if (this.musicOn && racing) this.scheduleMusic();
  }

  tone(freq, dur, { type = 'sine', vol = 0.16, slide = 0, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  noise(dur, { freq = 800, vol = 0.2, type = 'lowpass', delay = 0, slideTo = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.setValueAtTime(freq, t0);
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.02);
  }

  beep(final) { this.tone(final ? 880 : 440, final ? 0.55 : 0.22, { type: 'square', vol: 0.12 }); }
  click() { this.tone(660, 0.07, { type: 'triangle', vol: 0.1 }); }
  pickup() { [660, 880, 1320].forEach((f, i) => this.tone(f, 0.12, { type: 'triangle', vol: 0.13, delay: i * 0.06 })); }
  roulette() { this.tone(520 + Math.random() * 500, 0.05, { type: 'square', vol: 0.045 }); }
  itemReady() { this.tone(1046, 0.16, { type: 'triangle', vol: 0.15 }); this.tone(1568, 0.22, { type: 'triangle', vol: 0.13, delay: 0.09 }); }
  boost() { this.noise(0.55, { freq: 500, slideTo: 2600, vol: 0.16, type: 'bandpass' }); this.tone(220, 0.5, { type: 'sawtooth', vol: 0.05, slide: 660 }); }
  driftBoost(level) { this.boost(); this.tone(700 + level * 260, 0.3, { type: 'triangle', vol: 0.14 }); }
  crash() { this.noise(0.22, { freq: 320, vol: 0.3 }); this.tone(90, 0.25, { type: 'sine', vol: 0.3, slide: -50 }); }
  bump() { this.noise(0.1, { freq: 500, vol: 0.14 }); }
  spin() { this.tone(900, 0.7, { type: 'sine', vol: 0.14, slide: -650 }); }
  shieldUp() { this.tone(523, 0.3, { type: 'sine', vol: 0.12 }); this.tone(784, 0.4, { type: 'sine', vol: 0.12, delay: 0.08 }); }
  shieldBreak() { this.noise(0.3, { freq: 2400, vol: 0.16, type: 'highpass' }); this.tone(1200, 0.3, { slide: -800, vol: 0.1 }); }
  launch() { this.noise(0.4, { freq: 900, slideTo: 300, vol: 0.14, type: 'bandpass' }); }
  slickDrop() { this.tone(300, 0.18, { type: 'sine', vol: 0.1, slide: -140 }); }
  lapJingle(finalLap) {
    const notes = finalLap ? [784, 988, 1175, 1568] : [659, 880];
    notes.forEach((f, i) => this.tone(f, 0.2, { type: 'triangle', vol: 0.14, delay: i * 0.1 }));
  }
  fanfare() {
    [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) =>
      this.tone(f, 0.34, { type: 'square', vol: 0.09, delay: i * 0.16 }));
    this.noise(1.2, { freq: 6000, vol: 0.05, type: 'highpass', delay: 0.2 });
  }
  sadTrombone() {
    [392, 370, 349, 311].forEach((f, i) =>
      this.tone(f, 0.42, { type: 'sawtooth', vol: 0.07, delay: i * 0.34 }));
  }

  // A driving 8th-note bassline in A minor with a sparse lead stab.
  // Scheduled a beat ahead from update(); purely decorative, never blocks.
  scheduleMusic() {
    const ctx = this.ctx;
    const spb = 60 / 132 / 2; // 132 BPM, eighth notes
    if (this.nextBeat < ctx.currentTime) { this.nextBeat = ctx.currentTime + 0.05; }
    while (this.nextBeat < ctx.currentTime + 0.18) {
      const delay = this.nextBeat - ctx.currentTime;
      const bass = [110, 0, 110, 0, 130.8, 0, 110, 0, 98, 0, 98, 0, 146.8, 0, 164.8, 0];
      const lead = [440, 0, 0, 523.3, 0, 0, 659.3, 0, 587.3, 0, 0, 523.3, 0, 440, 0, 0];
      const b = bass[this.beat % 16], l = lead[this.beat % 16];
      if (b) this.tone(b, spb * 0.92, { type: 'triangle', vol: 0.11, delay });
      if (l && this.beat % 32 >= 16) this.tone(l, spb * 1.6, { type: 'square', vol: 0.028, delay });
      if (this.beat % 4 === 2) this.noise(0.05, { freq: 7000, vol: 0.025, type: 'highpass', delay });
      this.beat++;
      this.nextBeat += spb;
    }
  }
}
