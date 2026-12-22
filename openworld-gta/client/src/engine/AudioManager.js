// Fully procedural city audio (WebAudio, no asset files): engine, wind, rain, city bed, birds, sirens, gunshots, explosions, impacts.
// The AudioContext is only created after the first user gesture (browser autoplay rules). Press N to mute.

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.55;
    this._birdT = 4;
    this._lastHit = 0;
    const start = () => {
      this.init();
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyN" && !e.repeat && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) this.toggleMute();
    });
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    // shared noise buffer (2 s, looped) for wind / rain / city bed / bursts
    const len = ctx.sampleRate * 2;
    const nb = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = nb.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.97 * b0 + 0.03 * w; d[i] = w * 0.5 + b0 * 3.2; } // slightly pink
    this.noiseBuf = nb;

    const loopNoise = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = nb;
      src.loop = true;
      src.loopStart = Math.random();
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start();
      return { g, f };
    };
    this.city = loopNoise("lowpass", 380, 0.4);
    this.wind = loopNoise("bandpass", 600, 0.6);
    this.rain = loopNoise("highpass", 1800, 0.3);

    // engine: two detuned oscillators through a low-pass + a rumble layer
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = "lowpass";
    this.engFilter.frequency.value = 500;
    this.engA = ctx.createOscillator(); this.engA.type = "sawtooth";
    this.engB = ctx.createOscillator(); this.engB.type = "square";
    const gb = ctx.createGain(); gb.gain.value = 0.45;
    this.engA.connect(this.engFilter); this.engB.connect(gb); gb.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.engA.start(); this.engB.start();

    // siren (two-tone wail)
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc = ctx.createOscillator(); this.sirenOsc.type = "triangle";
    const sf = ctx.createBiquadFilter(); sf.type = "bandpass"; sf.frequency.value = 1000; sf.Q.value = 0.8;
    this.sirenOsc.connect(sf); sf.connect(this.sirenGain); this.sirenGain.connect(this.master);
    this.sirenOsc.start();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // s: { dt, inCar, speedKmh, rpm, throttle, rain, night, wantedLevel, policeDist, airborne, heli }
  update(s) {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "suspended") { ctx?.resume?.(); return; }
    const t = ctx.currentTime;
    // never hand WebAudio a NaN/Infinity: it throws, and one bad input used to throw every single frame
    const sm = (p, v, tc = 0.08) => { if (Number.isFinite(v)) p.setTargetAtTime(v, t, tc); };
    const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
    s = { ...s, speedKmh: Math.abs(num(s.speedKmh)), rpm: num(s.rpm, 850), rain: num(s.rain), night: num(s.night), dt: num(s.dt, 0.016), policeDist: num(s.policeDist, 999), wantedLevel: num(s.wantedLevel) };

    // ---- engine ----
    const sp = Math.min(1, s.speedKmh / 220);
    const rpm = Math.max(0, Math.min(1, ((s.rpm ?? 850) - 800) / 6200));
    const f0 = s.heli ? 38 + sp * 20 : 34 + rpm * 120;
    sm(this.engA.frequency, f0);
    sm(this.engB.frequency, f0 * 1.51);
    sm(this.engFilter.frequency, 260 + rpm * 1300 + (s.throttle ? 350 : 0));
    sm(this.engGain.gain, s.inCar ? 0.05 + rpm * 0.1 + (s.throttle ? 0.05 : 0) : 0, 0.12);

    // ---- ambience ----
    const cityLvl = 0.045 * (1 - s.night * 0.45);
    sm(this.city.g.gain, s.inCar ? cityLvl * 0.5 : cityLvl, 0.4);
    sm(this.wind.g.gain, Math.min(0.2, 0.012 + sp * 0.16), 0.2);
    sm(this.wind.f.frequency, 400 + sp * 1400, 0.2);
    sm(this.rain.g.gain, Math.min(0.2, s.rain * 0.16), 0.4);

    // ---- siren: audible while chased, louder the closer the nearest police car ----
    const near = s.wantedLevel > 0 ? Math.max(0, 1 - (s.policeDist ?? 200) / 160) : 0;
    sm(this.sirenGain.gain, near * 0.06, 0.2);
    if (near > 0) {
      const ph = (t * 0.55) % 1;
      sm(this.sirenOsc.frequency, 700 + Math.abs(Math.sin(ph * Math.PI)) * 650, 0.03);
    }

    // ---- birds (day, dry, on foot) ----
    this._birdT -= s.dt;
    if (this._birdT <= 0) {
      this._birdT = 2.5 + Math.random() * 6;
      if (s.night < 0.3 && s.rain < 0.2 && !s.inCar) this.chirp();
    }
  }

  _tone(freq0, freq1, dur, vol, type = "sine") {
    const ctx = this.ctx; if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq0, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), ctx.currentTime + dur);
    g.gain.setValueAtTime(0, ctx.currentTime);
    g.gain.linearRampToValueAtTime(vol, ctx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(this.master);
    o.start(); o.stop(ctx.currentTime + dur + 0.05);
  }

  _burst(dur, vol, freq, type = "lowpass", q = 0.7) {
    const ctx = this.ctx; if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(ctx.currentTime, Math.random());
    src.stop(ctx.currentTime + dur + 0.05);
  }

  chirp() {
    const base = 2400 + Math.random() * 1600;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) setTimeout(() => this._tone(base, base * 1.35, 0.07, 0.025), i * 110);
  }

  gunshot(kind = "pistol") {
    if (!this.ctx) return;
    const big = kind === "shotgun" ? 1.4 : kind === "rifle" || kind === "smg" ? 1.0 : 0.8;
    this._burst(0.16 * big, 0.5, kind === "pistol" ? 3200 : 2200, "lowpass", 0.5);
    this._tone(150, 45, 0.16 * big, 0.45 * big);
  }

  explosion(power = 1) {
    if (!this.ctx) return;
    this._burst(1.1 * power, 0.9, 700, "lowpass", 0.5);
    this._tone(90, 22, 0.9 * power, 0.8);
  }

  impact(strength = 1) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this._lastHit < 120) return;
    this._lastHit = now;
    this._burst(0.18, Math.min(0.6, 0.25 * strength), 900, "lowpass", 0.8);
    this._tone(110, 50, 0.14, Math.min(0.5, 0.25 * strength));
  }

  glass() {
    if (!this.ctx) return;
    this._burst(0.22, 0.3, 5200, "highpass", 0.6);
  }

  ui() {
    this._tone(880, 1320, 0.12, 0.12, "triangle");
  }
}
