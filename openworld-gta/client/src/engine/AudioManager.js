// Procedural "premium" game audio (WebAudio, no asset files).
// Signal flow:  voices -> stereo pan + distance low-pass -> sfx bus ----------------> master -> glue compressor -> limiter -> out
//                                                         \-> reverb send -> convolver (generated city IR) -/
// Everything spatial takes an optional world position; distance gives level, muffling, more reverb and a
// speed-of-sound delay (a far gunshot arrives late and dull, a near one is sharp and dry).
// The AudioContext starts on the first user gesture (browser autoplay rules). N toggles mute.

const SPEED_OF_SOUND = 343;

export class AudioManager {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.7;
    this._cricketT = 2;
    this._stepT = 0;
    this._stepSide = 0;
    this._lastHit = 0;
    this._lastFlesh = 0;
    this._lastPunch = 0;
    this._voiceTimes = [];
    this._prevThrottle = false;
    this._prevRpm = 0;
    this._sirenPh = 0;
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    const start = () => {
      this.init();
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    window.addEventListener("keydown", (e) => {
      if (e.code === "F9" && !e.repeat && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) this.toggleMute();
    });
  }

  // ------------------------------------------------------------------ setup
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC({ latencyHint: "interactive" }));

    // master: glue compressor + brick-wall-ish limiter so stacked explosions never clip
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -18; glue.knee.value = 12; glue.ratio.value = 3; glue.attack.value = 0.006; glue.release.value = 0.22;
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -3; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
    this.master.connect(glue); glue.connect(limit); limit.connect(ctx.destination);

    this.sfx = ctx.createGain(); this.sfx.gain.value = 1; this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 1; this.amb.connect(this.master);

    // generated stereo impulse response: early reflections off buildings + a 2.4 s diffuse city tail
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._makeIR(2.4);
    this.revIn = ctx.createGain(); this.revIn.gain.value = 1;
    const revHP = ctx.createBiquadFilter(); revHP.type = "highpass"; revHP.frequency.value = 180;
    const revOut = ctx.createGain(); revOut.gain.value = 0.55;
    this.revIn.connect(revHP); revHP.connect(this.reverb); this.reverb.connect(revOut); revOut.connect(this.master);

    // noise sources: white (transients) and pink-ish (beds)
    this.white = this._noiseBuffer(1.5, false);
    this.pink = this._noiseBuffer(3, true);

    // soft-clip curve for engine growl
    this.growlCurve = this._makeCurve(2.4);
    this.satCurve = this._makeCurve(1.8);

    this._initAmbience();
    this._initEngine();
    this._initSiren();
    this._initTransit();
    this._prepareGuns();
  }

  _noiseBuffer(sec, pink) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (pink) {
          b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
          d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18;
        } else d[i] = w;
      }
    }
    return buf;
  }

  _makeIR(sec) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        // diffuse tail, darker as it decays
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t / sec, 2.6) * (t < 0.012 ? t / 0.012 : 1) * 0.6;
      }
      // discrete early reflections (building faces) differ per ear -> wide image
      for (let k = 0; k < 9; k++) {
        const at = Math.floor(ctx.sampleRate * (0.017 + k * 0.021 + Math.random() * 0.02 + c * 0.004));
        if (at < len) d[at] += (Math.random() < 0.5 ? -1 : 1) * (0.55 - k * 0.05);
      }
      // simple one-pole low-pass on the tail
      let y = 0;
      for (let i = 0; i < len; i++) { y += (d[i] - y) * (0.55 - 0.4 * (i / len)); d[i] = y; }
    }
    return buf;
  }

  _makeCurve(drive) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) / Math.tanh(drive); }
    return c;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  // ------------------------------------------------------------------ spatial voice plumbing
  // returns { out, when } or null: `out` is the node a voice should connect into
  _voice(pos, { vol = 1, wet = 0.25, maxDist = 260, dry = 1 } = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== "running") return null;
    // voice budget: at most 40 one-shots started per 250 ms (big gunfights stay smooth)
    const now = ctx.currentTime;
    const vt = this._voiceTimes;
    while (vt.length && now - vt[0] > 0.25) vt.shift();
    if (vt.length > 40) return null;
    vt.push(now);

    let dist = 0, pan = 0;
    if (pos) {
      const L = this.listener;
      const dx = pos.x - L.x, dz = pos.z - L.z;
      dist = Math.hypot(dx, (pos.y ?? L.y) - L.y, dz);
      if (dist > maxDist) return null;
      // listener yaw: camera looks along (-sin yaw, -cos yaw); its right is (cos yaw, -sin yaw)
      const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
      pan = dist > 0.5 ? Math.max(-0.9, Math.min(0.9, (dx * rx + dz * rz) / dist)) : 0;
    }
    const att = pos ? 1 / (1 + Math.pow(dist / 9, 1.35)) : 1;
    const g = ctx.createGain();
    g.gain.value = vol * att;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = pos ? Math.max(900, 18000 / (1 + dist / 22)) : 20000; // air absorbs highs over distance
    g.connect(p); p.connect(lp);
    const d = ctx.createGain(); d.gain.value = dry; lp.connect(d); d.connect(this.sfx);
    const w = ctx.createGain(); w.gain.value = wet * (0.6 + Math.min(1.4, dist / 40)); lp.connect(w); w.connect(this.revIn);
    const when = now + 0.005 + (pos ? Math.min(0.9, dist / SPEED_OF_SOUND) : 0);
    // free the graph after the longest tail
    setTimeout(() => { try { g.disconnect(); p.disconnect(); lp.disconnect(); d.disconnect(); w.disconnect(); } catch { /* already gone */ } }, 4500 + (when - now) * 1000);
    return { out: g, when, dist };
  }

  // filtered noise burst with an ADSR-ish envelope and an optional filter sweep
  _noise(v, t, dur, vol, { type = "bandpass", f = 1000, f2 = null, q = 0.8, attack = 0.002, pink = false, rate = 1, sat = false } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = pink ? this.pink : this.white;
    src.playbackRate.value = rate;
    const fl = ctx.createBiquadFilter();
    fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (f2) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f2), t + dur);
    const g = ctx.createGain();
    if (pink) vol *= 3; // the pink buffer is ~1/3 the level of white noise
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (sat) { // gentle tape-style saturation: thicker, louder-feeling transient without clipping
      const ws = ctx.createWaveShaper(); ws.curve = this.satCurve; src.connect(fl); fl.connect(ws); ws.connect(g);
    } else { src.connect(fl); fl.connect(g); }
    g.connect(v.out);
    src.start(t, Math.random() * 1.2);
    src.stop(t + dur + 0.05);
  }

  // pitched sweep (thumps, booms, pings, whooshes)
  _osc(v, t, dur, vol, f1, f2, type = "sine", attack = 0.003) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f1, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(15, f2), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(v.out);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------ vehicle engine profiles
  // cyl = cylinders (firing order), idle/max = rev range, fund/sub/h2 = harmonic mix, lump = idle lope,
  // drive = growl saturation, lp = brightness, exh = exhaust breath, whine = turbo/supercharger, pops = lift-off crackle
  static ENGINES = {
    sedan:   { cyl: 4, idle: 800, max: 6200, fund: 0.45, sub: 0.28, h2: 0.14, lump: 0.22, drive: 0.75, lp: 0.9, exh: 0.45, whine: 0, whineF: 1800, vol: 0.8, pops: 0 },
    taxi:    { cyl: 4, idle: 760, max: 5600, fund: 0.45, sub: 0.32, h2: 0.12, lump: 0.3, drive: 0.85, lp: 0.85, exh: 0.55, whine: 0.2, whineF: 1500, vol: 0.85, pops: 0 },
    sports:  { cyl: 6, idle: 950, max: 8400, fund: 0.5, sub: 0.22, h2: 0.3, lump: 0.18, drive: 1.35, lp: 1.35, exh: 0.85, whine: 1, whineF: 2200, vol: 1, pops: 5 },
    police:  { cyl: 8, idle: 700, max: 6300, fund: 0.5, sub: 0.5, h2: 0.16, lump: 0.42, drive: 1.3, lp: 1, exh: 1, whine: 0.35, whineF: 1600, vol: 1.05, pops: 3 },
    suv:     { cyl: 6, idle: 700, max: 5600, fund: 0.45, sub: 0.42, h2: 0.14, lump: 0.28, drive: 0.95, lp: 0.85, exh: 0.65, whine: 0.15, whineF: 1500, vol: 0.95, pops: 0 },
    truck:   { cyl: 6, idle: 550, max: 3000, fund: 0.4, sub: 0.55, h2: 0.1, lump: 0.5, drive: 1, lp: 0.6, exh: 0.9, whine: 0.9, whineF: 2600, vol: 1.05, pops: 0, diesel: true },
    monster: { cyl: 8, idle: 600, max: 5200, fund: 0.55, sub: 0.65, h2: 0.2, lump: 0.55, drive: 1.8, lp: 0.8, exh: 1.2, whine: 0.5, whineF: 1400, vol: 1.15, pops: 6 },
    bike:    { cyl: 4, idle: 1300, max: 13500, fund: 0.5, sub: 0.14, h2: 0.34, lump: 0.12, drive: 1.25, lp: 1.6, exh: 0.75, whine: 0.25, whineF: 3000, vol: 0.9, pops: 4 },
    plane:   { cyl: 2, idle: 1500, max: 3000, fund: 0.5, sub: 0.4, h2: 0.2, lump: 0.6, drive: 0.9, lp: 0.75, exh: 0.5, whine: 0, whineF: 1500, vol: 0.9, pops: 0 },
  };

  // ------------------------------------------------------------------ traffic: the 3 closest cars have their own 3D engines with doppler
  _initTrafficVoices() {
    const ctx = this.ctx;
    this.tv = [];
    for (let i = 0; i < 3; i++) {
      const o = ctx.createOscillator(); o.type = "sawtooth";
      const og = ctx.createGain(); og.gain.value = 0.5;
      const nz = this._loop(this.pink, "bandpass", 300, 1.5, null);
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 700;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner();
      o.connect(og); og.connect(lp); nz.g.connect(lp); nz.g.gain.value = 0.9;
      lp.connect(g); g.connect(p); p.connect(this.sfx);
      const rv = ctx.createGain(); rv.gain.value = 0.25; p.connect(rv); rv.connect(this.revIn);
      o.start();
      this.tv.push({ o, nz, lp, g, p, car: null, prevD: 0 });
    }
  }

  _updateTraffic(list, dt) {
    if (!this.tv) return;
    const t = this.ctx.currentTime, L = this.listener;
    const sm = (p, v, tc) => { if (Number.isFinite(v)) p.setTargetAtTime(v, t, tc); };
    for (let i = 0; i < 3; i++) {
      const v = this.tv[i];
      const c = list && list[i];
      if (!c) { sm(v.g.gain, 0, 0.3); v.car = null; continue; }
      const dx = c.x - L.x, dz = c.z - L.z, d = Math.hypot(dx, dz);
      const vRad = v.car === c.ref && dt > 0 ? (v.prevD - d) / dt : 0; // + approaching
      v.car = c.ref; v.prevD = d;
      const dop = Math.max(0.8, Math.min(1.25, SPEED_OF_SOUND / (SPEED_OF_SOUND - Math.max(-40, Math.min(40, vRad)))));
      const spN = Math.min(1, Math.abs(c.speed || 0) / 30);
      const E = AudioManager.ENGINES[c.type] || AudioManager.ENGINES.sedan;
      const fire = ((E.idle + spN * 0.55 * (E.max - E.idle)) / 60) * (E.cyl / 2) * dop;
      sm(v.o.frequency, fire, 0.08);
      sm(v.nz.f.frequency, fire * 3, 0.08);
      sm(v.lp.frequency, (300 + spN * 1200) * E.lp / (1 + d / 40), 0.1);
      sm(v.g.gain, (0.05 + spN * 0.05) * E.vol / (1 + Math.pow(d / 8, 1.5)), 0.12);
      sm(v.p.pan, d > 0.5 ? Math.max(-0.85, Math.min(0.85, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d)) : 0, 0.08);
    }
  }

  // ------------------------------------------------------------------ continuous layers
  _loop(buf, type, f, q, dest) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const g = ctx.createGain(); g.gain.value = 0;
    s.connect(fl); fl.connect(g); if (dest) g.connect(dest);
    s.start(0, Math.random() * 2);
    return { s, f: fl, g };
  }

  _initAmbience() {
    this.city = this._loop(this.pink, "lowpass", 320, 0.5, this.amb);      // distant traffic rumble
    this.cityHi = this._loop(this.pink, "bandpass", 1400, 0.4, this.amb);   // far-off urban hiss
    this.wind = this._loop(this.pink, "bandpass", 500, 0.7, this.amb);
    this.rain = this._loop(this.white, "highpass", 2600, 0.3, this.amb);
    this.rainLow = this._loop(this.pink, "lowpass", 900, 0.4, this.amb);
    this.road = this._loop(this.pink, "lowpass", 260, 0.7, this.sfx);       // tyre roar on asphalt
    this.screech = this._loop(this.white, "bandpass", 1900, 6, this.sfx);   // tyre squeal
  }

  _initEngine() {
    const ctx = this.ctx;
    this.engOut = ctx.createGain(); this.engOut.gain.value = 0; this.engOut.connect(this.sfx);
    const toRev = ctx.createGain(); toRev.gain.value = 0.08; this.engOut.connect(toRev); toRev.connect(this.revIn);
    this.engLP = ctx.createBiquadFilter(); this.engLP.type = "lowpass"; this.engLP.Q.value = 1.4; this.engLP.frequency.value = 600;
    this.engShape = ctx.createWaveShaper(); this.engShape.curve = this.growlCurve; this.engShape.oversample = "2x";
    this.engDrive = ctx.createGain(); this.engDrive.gain.value = 0.6;
    this.engDrive.connect(this.engShape); this.engShape.connect(this.engLP); this.engLP.connect(this.engOut);
    // firing-order lump: amplitude wobble at half the firing frequency (lumpy idle, smooth at high rpm)
    this.engAM = ctx.createGain(); this.engAM.gain.value = 1; this.engAM.connect(this.engDrive);
    this.engLfo = ctx.createOscillator(); this.engLfo.frequency.value = 12;
    this.engLfoDepth = ctx.createGain(); this.engLfoDepth.gain.value = 0.3;
    this.engLfo.connect(this.engLfoDepth); this.engLfoDepth.connect(this.engAM.gain); this.engLfo.start();
    const mk = (type, vol) => { const o = ctx.createOscillator(); o.type = type; const g = ctx.createGain(); g.gain.value = vol; o.connect(g); g.connect(this.engAM); o.start(); o._g = g; return o; };
    this.engF = mk("sawtooth", 0.5);   // firing fundamental
    this.engSub = mk("triangle", 0.35); // half-order rumble (triangle: round, not buzzy)
    this.engH = mk("sawtooth", 0.18);  // 2nd harmonic, slightly detuned
    this.engH.detune.value = 9;
    // exhaust breath: noise band tracking the firing frequency
    this.exh = this._loop(this.pink, "bandpass", 200, 2.2, this.engAM);
    this._initTrafficVoices();
    // turbo / gearbox whine
    this.whine = ctx.createOscillator(); this.whine.type = "sine";
    this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineG); this.whineG.connect(this.engOut); this.whine.start();
    // helicopter blade chop: noise gated by a ~17 Hz pulse
    this.heliG = ctx.createGain(); this.heliG.gain.value = 0; this.heliG.connect(this.sfx);
    const chop = this._loop(this.pink, "lowpass", 420, 0.9, this.heliG); chop.g.gain.value = 1;
    this.heliAM = ctx.createOscillator(); this.heliAM.type = "square"; this.heliAM.frequency.value = 17;
    const amd = ctx.createGain(); amd.gain.value = 0.5; this.heliAM.connect(amd); amd.connect(chop.g.gain); this.heliAM.start();
  }

  _initSiren() {
    const ctx = this.ctx;
    this.sirenG = ctx.createGain(); this.sirenG.gain.value = 0;
    this.sirenPan = ctx.createStereoPanner();
    const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1100; bp.Q.value = 0.7;
    const sh = ctx.createWaveShaper(); sh.curve = this._makeCurve(1.6);
    this.sirenA = ctx.createOscillator(); this.sirenA.type = "sawtooth";
    this.sirenB = ctx.createOscillator(); this.sirenB.type = "square";
    const gb = ctx.createGain(); gb.gain.value = 0.35;
    this.sirenA.connect(sh); this.sirenB.connect(gb); gb.connect(sh);
    sh.connect(bp); bp.connect(this.sirenG); this.sirenG.connect(this.sirenPan); this.sirenPan.connect(this.sfx);
    const rs = ctx.createGain(); rs.gain.value = 0.5; this.sirenPan.connect(rs); rs.connect(this.revIn);
    this.sirenA.start(); this.sirenB.start();
  }

  // ------------------------------------------------------------------ per frame
  // s: { dt, inCar, heli, speedKmh, rpm, throttle, brake, drift, rain, night, wantedLevel, policeDist, policePos,
  //      listener:{x,y,z,yaw}, footSpeed, grounded }
  update(s) {
    const ctx = this.ctx;
    if (!ctx || ctx.state === "suspended") { ctx?.resume?.(); return; }
    const t = ctx.currentTime;
    // never hand WebAudio a NaN/Infinity: it throws (and one bad input used to throw every frame)
    const sm = (p, v, tc = 0.08) => { if (Number.isFinite(v)) p.setTargetAtTime(v, t, tc); };
    const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
    const dt = num(s.dt, 0.016), speedKmh = Math.abs(num(s.speedKmh)), rain = num(s.rain), night = num(s.night);
    const wanted = num(s.wantedLevel), policeDist = num(s.policeDist, 999);
    if (s.listener && Number.isFinite(s.listener.x)) this.listener = s.listener;

    // ---- engine ----
    const sp = Math.min(1, speedKmh / 200);
    const rpmN = Math.max(0, Math.min(1, (num(s.rpm, 850) - 800) / 6200));
    const thr = !!s.throttle;
    const inCar = !!s.inCar && !s.heli;
    // every vehicle class has its own engine: cylinder count, rev range, timbre, exhaust and whine
    const E = AudioManager.ENGINES[s.vehicle] || AudioManager.ENGINES.sedan;
    const rpmReal = E.idle + rpmN * (E.max - E.idle);
    const fire = (rpmReal / 60) * (E.cyl / 2); // firing frequency (Hz)
    sm(this.engF.frequency, fire, 0.05);
    sm(this.engSub.frequency, fire * 0.5, 0.05);
    sm(this.engH.frequency, fire * 2, 0.05);
    sm(this.engF._g.gain, E.fund, 0.2);
    sm(this.engSub._g.gain, E.sub, 0.2);
    sm(this.engH._g.gain, E.h2, 0.2);
    sm(this.engLfo.frequency, fire * 0.5, 0.05);
    sm(this.engLfoDepth.gain, E.lump * (1 - rpmN * 0.75), 0.1);
    sm(this.exh.f.frequency, fire * (E.diesel ? 7 : 3), 0.05);
    sm(this.exh.f.Q, E.diesel ? 5 : 2.2, 0.2);
    sm(this.exh.g.gain, inCar ? E.exh * (thr ? 1 : 0.4) : 0, 0.08);
    sm(this.engDrive.gain, (thr ? 0.8 + rpmN * 0.8 : 0.4) * E.drive, 0.06);
    sm(this.engLP.frequency, (240 + rpmN * 2000 + (thr ? 700 : 0)) * E.lp, 0.06);
    sm(this.engOut.gain, inCar ? (0.045 + rpmN * 0.04 + (thr ? 0.022 : 0)) * E.vol : 0, 0.12);
    sm(this.whine.frequency, E.whineF + rpmN * E.whineF * 2.2, 0.05);
    sm(this.whineG.gain, inCar && thr ? E.whine * (0.002 + rpmN * 0.008) : 0, 0.1);
    // lift-off at high rpm: exhaust crackle / pops
    if (inCar && E.pops && this._prevThrottle && !thr && rpmN > 0.5) this._exhaustPops(2 + Math.floor(rpmN * E.pops));
    if (inCar && E.diesel && this._prevThrottle && !thr && rpmN > 0.4) this._airHiss();
    this._prevThrottle = thr;
    // gear change: a sharp rpm drop while on throttle -> short "blip" through the drivetrain
    if (inCar && thr && this._prevRpm - rpmN > 0.18) this._gearShift();
    this._prevRpm = rpmN;

    // helicopter
    sm(this.heliG.gain, s.heli ? 0.16 + sp * 0.1 : 0, 0.2);
    sm(this.heliAM.frequency, 15 + sp * 6, 0.2);

    // tyres: road roar with speed, squeal when drifting / braking hard at speed
    sm(this.road.g.gain, inCar ? Math.min(0.16, sp * 0.2) : 0, 0.15);
    sm(this.road.f.frequency, 160 + sp * 520, 0.15);
    const squeal = inCar && speedKmh > 25 && (s.drift || (s.brake && speedKmh > 45)) ? Math.min(0.07, 0.025 + sp * 0.06) : 0;
    sm(this.screech.g.gain, squeal, squeal ? 0.05 : 0.12);
    if (squeal) sm(this.screech.f.frequency, 1500 + Math.sin(t * 9) * 220 + Math.random() * 300, 0.03);

    // ---- ambience ----
    const cityLvl = 0.05 * (1 - night * 0.5);
    sm(this.city.g.gain, inCar ? cityLvl * 0.45 : cityLvl * (0.85 + Math.sin(t * 0.13) * 0.15), 0.6);
    sm(this.cityHi.g.gain, inCar ? 0.004 : 0.012 * (1 - night * 0.6), 0.6);
    const windLvl = inCar ? Math.min(0.12, sp * 0.14) : 0.01 + Math.max(0, Math.sin(t * 0.21)) * 0.012;
    sm(this.wind.g.gain, windLvl, 0.3);
    sm(this.wind.f.frequency, 380 + sp * 1600 + Math.sin(t * 0.37) * 80, 0.3);
    sm(this.rain.g.gain, Math.min(0.16, rain * 0.13) * (inCar ? 1.3 : 1), 0.5); // rain on the roof is louder
    sm(this.rainLow.g.gain, Math.min(0.08, rain * 0.07), 0.5);

    // ---- police siren: slow wail far away, fast yelp when close; panned towards the nearest cruiser ----
    const near = wanted > 0 ? Math.max(0, 1 - policeDist / 220) : 0;
    sm(this.sirenG.gain, near * near * 0.09, 0.25);
    if (near > 0) {
      const yelp = policeDist < 45;
      this._sirenPh = (this._sirenPh + dt / (yelp ? 0.34 : 4.2)) % 1;
      const tri = this._sirenPh < 0.5 ? this._sirenPh * 2 : 2 - this._sirenPh * 2;
      const f = 620 + tri * 900;
      sm(this.sirenA.frequency, f, 0.02);
      sm(this.sirenB.frequency, f * 1.006, 0.02);
      if (s.policePos) {
        const L = this.listener, dx = s.policePos.x - L.x, dz = s.policePos.z - L.z, d = Math.hypot(dx, dz) || 1;
        sm(this.sirenPan.pan, Math.max(-0.8, Math.min(0.8, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d)), 0.1);
      }
    }

    // ---- footsteps ----
    const fs = num(s.footSpeed);
    if (!s.inCar && s.grounded && fs > 0.8) {
      this._stepT -= dt;
      if (this._stepT <= 0) {
        this._stepT = Math.max(0.24, 0.62 - fs * 0.045);
        this.footstep(Math.min(1, fs / 7), rain > 0.2);
      }
    } else this._stepT = 0.05;

    // ---- life: crickets at night (filtered noise pulses, no synthetic beeps) ----
    this._cricketT -= dt;
    if (this._cricketT <= 0) {
      this._cricketT = 0.9 + Math.random() * 1.8;
      if (night > 0.6 && rain < 0.2 && !s.inCar) this.crickets();
    }

    this._updateTraffic(s.traffic, dt);
    try { this._updateTransit(s, dt); } catch (e) { if (!this._trErr) { this._trErr = true; console.warn("transit audio failed", e); } }
  }


  // ------------------------------------------------------------------ metro + aircraft (positional beds with doppler)
  _initTransit() {
    const ctx = this.ctx;
    const chain = (rev) => {
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner();
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3000;
      g.connect(lp); lp.connect(p); p.connect(this.sfx);
      const rv = ctx.createGain(); rv.gain.value = rev; p.connect(rv); rv.connect(this.revIn);
      return { g, p, lp };
    };
    // 2 aircraft voices: broadband jet roar + low rumble + turbine whine
    this.jets = [0, 1].map(() => {
      const c = chain(0.25);
      const roar = this._loop(this.pink, "bandpass", 700, 0.6, c.g); roar.g.gain.value = 1.4;
      const rumble = this._loop(this.pink, "lowpass", 140, 0.7, c.g); rumble.g.gain.value = 1.6;
      const hiss = this._loop(this.white, "highpass", 2400, 0.4, c.g); hiss.g.gain.value = 0.18;
      const whine = ctx.createOscillator(); whine.type = "sawtooth"; whine.frequency.value = 900;
      const wf = ctx.createBiquadFilter(); wf.type = "bandpass"; wf.frequency.value = 1400; wf.Q.value = 3;
      const wg = ctx.createGain(); wg.gain.value = 0.05;
      whine.connect(wf); wf.connect(wg); wg.connect(c.g); whine.start();
      return { ...c, roar, rumble, hiss, whine, wf, id: null, prevD: 0 };
    });
    // 1 metro voice for the closest train: wheel roar, rail clack, traction-motor whine
    const m = chain(0.35);
    const roar = this._loop(this.pink, "lowpass", 220, 0.8, m.g); roar.g.gain.value = 1.2;
    const wheel = this._loop(this.pink, "bandpass", 1100, 0.9, m.g); wheel.g.gain.value = 0.4;
    const clackG = ctx.createGain(); clackG.gain.value = 0;
    const clk = this._loop(this.white, "bandpass", 2100, 1.4, clackG); clk.g.gain.value = 1;
    clackG.connect(m.g);
    const lfo = ctx.createOscillator(); lfo.type = "square"; lfo.frequency.value = 2;
    const lfoD = ctx.createGain(); lfoD.gain.value = 0.18; lfo.connect(lfoD); lfoD.connect(clackG.gain);
    const clkBias = ctx.createConstantSource(); clkBias.offset.value = 0.18; clkBias.connect(clackG.gain); clkBias.start(); lfo.start();
    const motor = ctx.createOscillator(); motor.type = "triangle"; motor.frequency.value = 200;
    const mg = ctx.createGain(); mg.gain.value = 0; motor.connect(mg); mg.connect(m.g); motor.start();
    this.metroV = { ...m, roar, wheel, clk, clackG, lfo, motor, mg, id: null, prevD: 0 };
    this._trainState = new Map();
  }

  _updateTransit(s, dt) {
    const ctx = this.ctx, t = ctx.currentTime, L = this.listener;
    const sm = (p, v, tc = 0.1) => { if (Number.isFinite(v)) p.setTargetAtTime(v, t, tc); };
    const pan = (dx, dz, d) => (d > 0.5 ? Math.max(-0.9, Math.min(0.9, (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d)) : 0);
    // ---- aircraft ----
    const air = (s.air || []).map((a) => ({ a, d: Math.hypot(a.x - L.x, a.y - L.y, a.z - L.z) })).sort((x, y) => x.d - y.d);
    this.jets.forEach((j, i) => {
      const e = air[i];
      if (!e || e.d > 1800) { sm(j.g.gain, 0, 0.3); j.id = null; return; }
      const { a, d } = e;
      const dx = a.x - L.x, dz = a.z - L.z;
      const vRad = j.id === a.id && dt > 0 ? (j.prevD - d) / dt : 0; // + approaching
      j.id = a.id; j.prevD = d;
      const dop = Math.max(0.78, Math.min(1.25, SPEED_OF_SOUND / (SPEED_OF_SOUND - Math.max(-120, Math.min(120, vRad)))));
      const thr = Math.max(0.05, Math.min(1, a.throttle));
      const dist = 1 / (1 + Math.pow(d / (a.big ? 140 : 90), 1.25));
      sm(j.g.gain, (0.12 + 0.88 * thr * thr) * dist * (a.big ? 1.1 : 0.8), 0.25);
      sm(j.lp.frequency, Math.max(500, (900 + 9000 * thr) / (1 + d / 450)), 0.3);
      sm(j.roar.f.frequency, (350 + 900 * thr) * dop, 0.2);
      sm(j.rumble.f.frequency, 110 + 120 * thr, 0.3);
      sm(j.whine.frequency, (500 + 1200 * thr) * dop, 0.15);
      sm(j.wf.frequency, (900 + 1500 * thr) * dop, 0.2);
      sm(j.p.pan, pan(dx, dz, d), 0.15);
    });
    // ---- metro ----
    const trains = s.metro || [];
    let best = null, bd = 1e9;
    for (const tr of trains) {
      const d = Math.hypot(tr.x - L.x, tr.y - L.y, tr.z - L.z);
      if (d < bd) { bd = d; best = tr; }
      // station events (positional one-shots) for every train near enough to matter
      const prev = this._trainState.get(tr.id) || { state: tr.state, beeped: false };
      if (d < 260) {
        const pos = { x: tr.x, y: tr.y, z: tr.z };
        if (prev.state === "run" && tr.state === "dwell") { this.metroArrive(pos); prev.beeped = false; }
        else if (prev.state === "dwell" && tr.state === "run") this.metroDepart(pos);
        else if (tr.state === "dwell" && !prev.beeped && tr.dwell < 2.6) { prev.beeped = true; this.metroDoorBeep(pos); }
      }
      prev.state = tr.state;
      this._trainState.set(tr.id, prev);
    }
    const mv = this.metroV;
    if (!best || bd > 320) { sm(mv.g.gain, 0, 0.3); return; }
    const vRad = mv.id === best.id && dt > 0 ? (mv.prevD - bd) / dt : 0;
    mv.id = best.id; mv.prevD = bd;
    const sp = Math.min(1, Math.abs(best.v) / 21);
    const dist = 1 / (1 + Math.pow(bd / 38, 1.4));
    const idle = best.state === "dwell" ? 0.06 : 0.0;
    sm(mv.g.gain, (idle + sp * 1.1) * dist, 0.2);
    sm(mv.lp.frequency, Math.max(450, 7000 / (1 + bd / 60)), 0.25);
    sm(mv.roar.f.frequency, 160 + sp * 200, 0.2);
    sm(mv.wheel.f.frequency, 700 + sp * 900, 0.2);
    sm(mv.lfo.frequency, Math.max(0.5, Math.abs(best.v) / 4.6), 0.15); // a rail joint every ~9 m, one per bogie pair
    sm(mv.motor.frequency, (150 + Math.abs(best.v) * 22) * Math.max(0.85, Math.min(1.15, SPEED_OF_SOUND / (SPEED_OF_SOUND - Math.max(-30, Math.min(30, vRad))))), 0.15);
    sm(mv.mg.gain, sp * 0.05 * (best.accel ? 1 : 0.6), 0.2);
    sm(mv.p.pan, pan(best.x - L.x, best.z - L.z, bd), 0.15);
  }

  // station arrival: brake hiss + two-tone chime
  metroArrive(pos) {
    const v = this._voice(pos, { vol: 0.9, wet: 0.5, maxDist: 280 });
    if (!v) return;
    const t = v.when;
    this._noise(v, t, 2.4, 0.22, { type: "highpass", f: 3200, f2: 1800, q: 0.5, attack: 0.25 });
    this._osc(v, t + 0.5, 0.9, 0.2, 5200, 2600, "sine", 0.3); // brake squeal fading out
    this._osc(v, t + 2.0, 1.1, 0.35, 880, 880, "sine", 0.01);
    this._osc(v, t + 2.45, 1.4, 0.35, 660, 660, "sine", 0.01);
    this._osc(v, t + 2.0, 1.1, 0.1, 1760, 1760, "sine", 0.01);
  }

  // closing-doors warning: three quick pips then pneumatic hiss
  metroDoorBeep(pos) {
    const v = this._voice(pos, { vol: 0.7, wet: 0.35, maxDist: 220 });
    if (!v) return;
    const t = v.when;
    for (let i = 0; i < 3; i++) this._osc(v, t + i * 0.28, 0.16, 0.3, 1480, 1480, "square", 0.004);
    this._noise(v, t + 1.1, 0.7, 0.25, { type: "highpass", f: 2500, q: 0.5, attack: 0.02 });
  }

  // departure: relay clunk + rising motor whine
  metroDepart(pos) {
    const v = this._voice(pos, { vol: 0.7, wet: 0.4, maxDist: 240 });
    if (!v) return;
    const t = v.when;
    this._osc(v, t, 0.22, 0.4, 120, 60, "sine", 0.004);
    this._osc(v, t + 0.3, 3.2, 0.12, 180, 640, "triangle", 0.6);
  }

  // ------------------------------------------------------------------ one-shots
  _exhaustPops(n) {
    for (let i = 0; i < n; i++) {
      const v = this._voice(null, { vol: 0.35, wet: 0.25 });
      if (!v) return;
      const t = v.when + 0.03 + i * (0.05 + Math.random() * 0.09);
      this._noise(v, t, 0.05, 0.7, { type: "lowpass", f: 1800, q: 0.7 });
      this._osc(v, t, 0.06, 0.5, 140, 60);
    }
  }

  _gearShift() {
    const v = this._voice(null, { vol: 0.25, wet: 0.05 });
    if (!v) return;
    this._noise(v, v.when, 0.06, 0.5, { type: "bandpass", f: 2400, q: 2 });
    this._osc(v, v.when, 0.08, 0.35, 90, 55, "square");
  }

  // soft heel + toe roll, like a recorded shoe on pavement: no clicks, no tonal thump
  footstep(intensity = 0.5, wet = false) {
    const v = this._voice(null, { vol: 0.2 + intensity * 0.16, wet: 0.04 });
    if (!v) return;
    this._stepSide ^= 1;
    const p = 0.92 + Math.random() * 0.14 + this._stepSide * 0.04;
    this._noise(v, v.when, 0.09, 0.9, { type: "lowpass", f: 380 * p, q: 0.6, attack: 0.006, pink: true });          // heel
    this._noise(v, v.when + 0.045, 0.08, 0.28, { type: "bandpass", f: 1500 * p, q: 0.6, attack: 0.012, pink: true }); // toe scuff
    if (wet) this._noise(v, v.when + 0.01, 0.12, 0.22, { type: "bandpass", f: 3200, q: 0.7, attack: 0.01 });
  }

  crickets() {
    const v = this._voice({ x: this.listener.x + (Math.random() - 0.5) * 40, y: this.listener.y, z: this.listener.z + (Math.random() - 0.5) * 40 }, { vol: 0.25, wet: 0.35 });
    if (!v) return;
    const f = 4200 + Math.random() * 700;
    for (let i = 0; i < 5; i++) this._noise(v, v.when + i * 0.05, 0.03, 0.4, { type: "bandpass", f, q: 18, attack: 0.006 });
  }

  _airHiss() {
    const v = this._voice(null, { vol: 0.25, wet: 0.1 });
    if (v) this._noise(v, v.when + 0.1, 0.5, 0.6, { type: "highpass", f: 3000, q: 0.5, attack: 0.02 });
  }

  // Per weapon character. crack = supersonic snap, body = muzzle blast (noise through a closing low-pass, saturated),
  // low = short sub punch (no long "boom" sweeps), echoes = slap-back off buildings, mech = action noises.
  static GUNS = {
    pistol:  { crack: [3000, 0.014, 0.9], body: [1500, 520, 0.11, 0.75], low: [85, 0.07, 0.45], wet: 0.32, echo: [0.2, 2], casing: true },
    smg:     { crack: [3900, 0.011, 0.75], body: [1900, 760, 0.07, 0.55], low: [105, 0.05, 0.3], wet: 0.24, echo: [0.15, 1], casing: true },
    rifle:   { crack: [4600, 0.02, 1.1], body: [1150, 330, 0.17, 0.9], low: [72, 0.1, 0.6], wet: 0.46, echo: [0.27, 2], casing: true },
    shotgun: { crack: [2300, 0.028, 0.85], body: [850, 170, 0.32, 1.05], low: [58, 0.16, 0.95], wet: 0.56, echo: [0.33, 2] },
    sniper:  { crack: [6200, 0.03, 1.25], body: [950, 190, 0.38, 1.0], low: [52, 0.24, 1.05], wet: 0.85, echo: [0.45, 3], casing: true },
    mauser:  { crack: [3400, 0.014, 0.9], body: [1600, 520, 0.11, 0.75], low: [90, 0.07, 0.45], wet: 0.34, echo: [0.2, 2], casing: true },
    revolver:{ crack: [3000, 0.02, 1.0], body: [1100, 300, 0.2, 0.95], low: [65, 0.12, 0.8], wet: 0.5, echo: [0.3, 2] },
    tommy:   { crack: [2600, 0.012, 0.7], body: [1200, 420, 0.1, 0.8], low: [80, 0.07, 0.55], wet: 0.3, echo: [0.18, 1], casing: true },
    ak47:    { crack: [4200, 0.02, 1.1], body: [1000, 300, 0.18, 0.95], low: [66, 0.1, 0.65], wet: 0.46, echo: [0.27, 2], casing: true },
    scar:    { crack: [4800, 0.02, 1.1], body: [1250, 340, 0.16, 0.9], low: [74, 0.1, 0.6], wet: 0.46, echo: [0.27, 2], casing: true },
  };

  // ------------------------------------------------------------------ pre-rendered gunshots
  // Each gun is synthesised once into stereo buffers (3 variants) from a physical recipe:
  //   blast  = Friedlander pressure pulse (the real shape of a muzzle blast: instant rise, decay, negative lobe)
  //   crack  = supersonic bullet N-wave (rifles / sniper)
  //   roar   = expanding gas: noise through a closing low-pass
  //   bark   = the weapon's resonant mid "voice" (what makes an AK sound different from a 9mm)
  //   sub    = chest thump, a fast-falling sine
  // then the dry shot is driven into a soft clipper (every real gun recording is clipped: that IS the punch)
  // and the street answers with stereo slap-back echoes, each darker than the last.
  static GUN_SYNTH = {
    pistol:  { len: 0.9, blast: 1.0, T: 0.0011, B: 2.2, roar: 0.55, tau: 0.045, f0: 5200, f1: 900, bark: [1100, 1.2, 0.5, 0.03], crack: 0.3, cT: 0.00025, sub: [95, 55, 0.05, 0.6], drive: 3.2, echo: [[0.09, 0.24], [0.21, 0.13], [0.38, 0.06]] },
    smg:     { len: 0.7, blast: 0.85, T: 0.0009, B: 2.4, roar: 0.5, tau: 0.034, f0: 6200, f1: 1300, bark: [1500, 1.4, 0.45, 0.022], crack: 0.28, cT: 0.00022, sub: [110, 70, 0.035, 0.42], drive: 3.0, echo: [[0.08, 0.18], [0.19, 0.09]] },
    rifle:   { len: 1.3, blast: 1.0, T: 0.0016, B: 2.0, roar: 0.7, tau: 0.075, f0: 5600, f1: 700, bark: [850, 1.1, 0.6, 0.05], crack: 0.95, cT: 0.0004, sub: [80, 45, 0.085, 0.75], drive: 4.0, echo: [[0.11, 0.3], [0.26, 0.18], [0.47, 0.09], [0.75, 0.04]] },
    minigun: { len: 0.6, blast: 0.9, T: 0.0013, B: 2.2, roar: 0.55, tau: 0.04, f0: 5600, f1: 1000, bark: [950, 1.2, 0.5, 0.03], crack: 0.7, cT: 0.00035, sub: [90, 60, 0.04, 0.45], drive: 3.5, echo: [[0.1, 0.14]] },
    shotgun: { len: 1.6, blast: 1.1, T: 0.0032, B: 1.6, roar: 0.8, tau: 0.13, f0: 3300, f1: 350, bark: [520, 0.9, 0.6, 0.09], crack: 0.22, cT: 0.0003, sub: [62, 34, 0.12, 0.75], drive: 3.6, echo: [[0.13, 0.34], [0.3, 0.2], [0.55, 0.1], [0.9, 0.05]] },
    sniper:  { len: 2.2, blast: 1.2, T: 0.004, B: 1.5, roar: 0.85, tau: 0.17, f0: 4300, f1: 300, bark: [600, 0.9, 0.6, 0.12], crack: 1.0, cT: 0.0006, sub: [52, 28, 0.16, 0.8], drive: 4.2, echo: [[0.16, 0.4], [0.38, 0.26], [0.7, 0.15], [1.1, 0.08], [1.6, 0.04]] },
    railgun: { len: 2.0, blast: 1.0, T: 0.0035, B: 1.6, roar: 0.6, tau: 0.14, f0: 7000, f1: 900, bark: [3100, 7, 0.45, 0.25], crack: 1.0, cT: 0.0005, sub: [55, 30, 0.15, 0.75], drive: 3.5, echo: [[0.15, 0.34], [0.36, 0.2], [0.66, 0.1], [1.05, 0.05]] },
    plasma:  { len: 0.8, blast: 0.6, T: 0.001, B: 2.4, roar: 0.5, tau: 0.06, f0: 8000, f1: 2000, bark: [2400, 3, 0.5, 0.05], crack: 0, cT: 0.0003, sub: [120, 60, 0.05, 0.4], drive: 2.5, echo: [[0.1, 0.15], [0.24, 0.08]] },
    // C96: sharp, high, whip-like (fast 7.63 mm round)
    mauser:  { len: 1.0, blast: 0.95, T: 0.0012, B: 2.2, roar: 0.55, tau: 0.05, f0: 6000, f1: 1100, bark: [1300, 1.4, 0.5, 0.035], crack: 0.6, cT: 0.0003, sub: [100, 60, 0.05, 0.55], drive: 3.4, echo: [[0.09, 0.24], [0.22, 0.13], [0.4, 0.06]] },
    // .357 magnum: a big round boom, long body, loud slap-back
    revolver:{ len: 1.5, blast: 1.15, T: 0.0022, B: 1.8, roar: 0.75, tau: 0.09, f0: 4200, f1: 600, bark: [700, 1.0, 0.6, 0.06], crack: 0.4, cT: 0.0003, sub: [72, 38, 0.1, 0.9], drive: 4.0, echo: [[0.12, 0.34], [0.28, 0.2], [0.5, 0.1], [0.8, 0.05]] },
    // .45 ACP: subsonic, no crack, a deep thumpy "chug"
    tommy:   { len: 0.8, blast: 1.0, T: 0.0017, B: 2.0, roar: 0.6, tau: 0.05, f0: 3600, f1: 700, bark: [720, 1.1, 0.6, 0.04], crack: 0, cT: 0.0003, sub: [85, 50, 0.06, 0.7], drive: 3.4, echo: [[0.1, 0.18], [0.24, 0.08]] },
    // 7.62x39: heavier, lower bark than the M4
    ak47:    { len: 1.3, blast: 1.05, T: 0.0019, B: 1.9, roar: 0.75, tau: 0.08, f0: 5000, f1: 600, bark: [680, 1.0, 0.65, 0.055], crack: 0.9, cT: 0.00045, sub: [72, 40, 0.09, 0.8], drive: 4.2, echo: [[0.11, 0.3], [0.26, 0.18], [0.47, 0.09], [0.75, 0.04]] },
    // SCAR: crisp, bright, tight
    scar:    { len: 1.3, blast: 1.0, T: 0.0015, B: 2.1, roar: 0.65, tau: 0.07, f0: 6200, f1: 800, bark: [1000, 1.2, 0.55, 0.045], crack: 1.0, cT: 0.0004, sub: [82, 46, 0.08, 0.7], drive: 4.0, echo: [[0.11, 0.3], [0.26, 0.18], [0.47, 0.09], [0.75, 0.04]] },
    grenade: { len: 1.0, blast: 0.9, T: 0.005, B: 1.3, roar: 0.35, tau: 0.08, f0: 1800, f1: 300, bark: [300, 1.0, 0.5, 0.06], crack: 0, cT: 0.0003, sub: [70, 40, 0.1, 0.9], drive: 2.5, echo: [[0.12, 0.2], [0.3, 0.1]] },
  };

  // the synthesis (~20 ms per variant) runs in a Web Worker, so the game thread never pays for it;
  // a gun whose buffers are not back yet simply uses the layered live recipe for its first shots
  _prepareGuns() {
    if (this._gunBufs) return;
    this._gunBufs = {};
    const ids = Object.keys(AudioManager.GUN_SYNTH);
    const sr = this.ctx.sampleRate;
    const accept = (id, list) => {
      if (!this.ctx) return;
      this._gunBufs[id] = list.map(([L, R]) => {
        const b = this.ctx.createBuffer(2, L.length, sr);
        b.copyToChannel(L, 0); b.copyToChannel(R, 1);
        return b;
      });
    };
    try {
      const src = `const synth = ${synthGunChannels.toString()};
        onmessage = (e) => { const { id, P, sr, seeds } = e.data; const list = seeds.map((s) => synth(P, s, sr));
          postMessage({ id, list }, list.flatMap((c) => [c[0].buffer, c[1].buffer])); };`;
      const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
      const w = new Worker(url);
      let left = ids.length;
      w.onmessage = (e) => { accept(e.data.id, e.data.list); if (--left <= 0) { w.terminate(); URL.revokeObjectURL(url); } };
      w.onerror = (e) => { console.warn("gun synth worker", e.message); w.terminate(); };
      ids.forEach((id, i) => w.postMessage({ id, P: AudioManager.GUN_SYNTH[id], sr, seeds: [0, 1, 2].map((k) => 1 + k * 7919 + (i + 1) * 104729) }));
    } catch (e) {
      console.warn("gun synth: no worker", e);
    }
  }

  _renderGun(P, seed) {
    const [L, R] = synthGunChannels(P, seed, this.ctx.sampleRate);
    const b = this.ctx.createBuffer(2, L.length, this.ctx.sampleRate);
    b.copyToChannel(L, 0); b.copyToChannel(R, 1);
    return b;
  }

  // silenced = suppressor fitted: a dull muffled "pfft" with the crack of the bullet still audible for supersonic guns
  gunshot(kind = "pistol", pos = null, silenced = false) {
    if (!this.ctx) return;
    const glock = kind === "glock";
    if (glock) kind = "pistol";
    if (kind === "rpg") return this.rocket(pos);
    if (kind === "flamethrower") {
      const v = this._voice(pos, { vol: 0.5, wet: 0.2 });
      if (v) this._noise(v, v.when, 0.22, 0.6, { type: "lowpass", f: 1100, f2: 500, q: 0.5, attack: 0.02, pink: true });
      return;
    }
    const bufs = this._gunBufs?.[AudioManager.GUN_SYNTH[kind] ? kind : "pistol"];
    if (bufs) {
      const G = AudioManager.GUNS[kind] || AudioManager.GUNS.rifle;
      const v = this._voice(pos, { vol: (pos ? 0.85 : 1.25) * (silenced ? 0.2 : 1), wet: G.wet * (pos ? 1 : 0.7) * (silenced ? 0.25 : 1), maxDist: silenced ? 90 : 600 });
      if (!v) return;
      const src = this.ctx.createBufferSource();
      src.buffer = bufs[(Math.random() * bufs.length) | 0];
      src.playbackRate.value = (0.96 + Math.random() * 0.08) * (glock ? 1.07 : 1) * (silenced ? 0.82 : 1);
      if (silenced) {
        const lp = this.ctx.createBiquadFilter();
        lp.type = "lowpass"; lp.frequency.value = 1500; lp.Q.value = 0.5;
        src.connect(lp); lp.connect(v.out);
      } else src.connect(v.out);
      src.start(v.when);
      if (!pos) this._gunMech(v, v.when, kind, G);
      return;
    }
    const G = AudioManager.GUNS[kind] || AudioManager.GUNS.pistol;
    const v = this._voice(pos, { vol: pos ? 1.0 : 2.3, wet: G.wet, maxDist: 450 }); // your own gun is the loudest thing you hear
    if (!v) return;
    const t = v.when, j = 0.95 + Math.random() * 0.1;
    this._noise(v, t, G.crack[1], G.crack[2], { type: "highpass", f: G.crack[0] * j, q: 0.5, attack: 0.0006 });
    this._noise(v, t, G.body[2], G.body[3], { type: "lowpass", f: G.body[0] * j, f2: G.body[1], q: 0.8, attack: 0.0012, sat: true });
    this._osc(v, t, G.low[1], G.low[2], G.low[0] * j, G.low[0] * 0.72, "sine", 0.002);
    for (let k = 1; k <= G.echo[1]; k++) { // the street answering: each echo later, darker and quieter
      const et = t + G.echo[0] * k * (0.85 + Math.random() * 0.3);
      this._noise(v, et, G.body[2] * 1.6, G.body[3] * (0.2 / k), { type: "lowpass", f: G.body[0] * 0.6 / k, q: 0.6, attack: 0.006, pink: true });
    }
    if (!pos) { // the gun's own mechanics, only audible for the player's weapon
      this._noise(v, t + 0.01, 0.02, 0.14, { type: "bandpass", f: 4000, q: 6 });
      if (kind === "shotgun") {
        this._noise(v, t + 0.4, 0.05, 0.3, { type: "bandpass", f: 2100, q: 5 });
        this._noise(v, t + 0.53, 0.06, 0.34, { type: "bandpass", f: 1600, q: 5 });
      }
      if (kind === "sniper") {
        this._noise(v, t + 0.55, 0.06, 0.25, { type: "bandpass", f: 2600, q: 5 });
        this._noise(v, t + 0.72, 0.06, 0.25, { type: "bandpass", f: 2000, q: 5 });
      }
      if (G.casing && Math.random() < 0.8) this._casing(t + 0.34 + Math.random() * 0.2);
    }
  }

  // reload / handling sounds: metal clacks made of short resonant noise bursts
  reloadSfx(name, kind = "pistol") {
    if (!this.ctx) return;
    const v = this._voice(null, { vol: 0.55, wet: 0.05 });
    if (!v) return;
    const t = v.when;
    const click = (dt, f, g, q = 5, d = 0.02) => this._noise(v, t + dt, d, g, { type: "bandpass", f, q, attack: 0.0006 });
    const thud = (dt, f, g, d = 0.05) => this._noise(v, t + dt, d, g, { type: "lowpass", f, q: 0.7, attack: 0.002, pink: true });
    if (name === "magout") { click(0, 2400, 0.5); click(0.04, 1500, 0.35, 3, 0.03); }
    else if (name === "magin") { click(0, 1900, 0.55, 4, 0.03); thud(0.02, 480, 0.55); click(0.07, 3200, 0.3); }
    else if (name === "rack") { click(0, 3000, 0.5, 3); click(0.07, 2200, 0.65, 3, 0.03); thud(0.075, 600, 0.4); }
    else if (name === "cylopen") { click(0, 2600, 0.45); click(0.05, 1800, 0.4, 4, 0.04); }
    else if (name === "cylclose") { click(0, 2000, 0.55, 4, 0.03); thud(0.01, 520, 0.5); }
    else if (name === "brass") { this._casing(t + 0.03); this._casing(t + 0.12); }
    else if (name === "speedin") { click(0, 2300, 0.45); thud(0.03, 600, 0.4); }
    else if (name === "shell") { click(0, 1700, 0.5, 4, 0.03); thud(0.02, 560, 0.35, 0.04); click(0.06, 2900, 0.3); }
    else if (name === "pump") { click(0, 1500, 0.6, 2.5, 0.06); thud(0.01, 650, 0.5); click(0.14, 2100, 0.65, 2.5, 0.05); thud(0.145, 700, 0.45); }
    else if (name === "silencer") { click(0, 1400, 0.45, 3, 0.05); click(0.07, 2200, 0.4, 5, 0.03); thud(0.04, 400, 0.4); }
  }

  // the player's own weapon: action cycling right after the blast, pump / bolt work, brass on the floor
  _gunMech(v, t, kind, G) {
    const m = this._voice(null, { vol: 0.5, wet: 0.06 });
    if (!m) return;
    if (kind === "revolver") {
      this._noise(m, t + 0.2, 0.012, 0.4, { type: "bandpass", f: 2800, q: 4, attack: 0.0005 }); // hammer cocks back for the next shot
      this._noise(m, t + 0.24, 0.01, 0.3, { type: "bandpass", f: 3600, q: 5, attack: 0.0005 }); // cylinder indexes
    }
    if (kind === "pistol" || kind === "smg" || kind === "rifle" || kind === "minigun" || kind === "mauser" || kind === "tommy" || kind === "ak47" || kind === "scar") {
      this._noise(m, t + 0.012, 0.018, 0.35, { type: "bandpass", f: 3200, q: 3, attack: 0.0006 }); // bolt carrier slams back
      this._noise(m, t + 0.045, 0.02, 0.28, { type: "bandpass", f: 2300, q: 3, attack: 0.0006 }); // and home again
    }
    if (kind === "shotgun") {
      this._noise(m, t + 0.38, 0.06, 0.5, { type: "bandpass", f: 1500, q: 2.5, attack: 0.003 }); // pump back (ka-)
      this._noise(m, t + 0.39, 0.03, 0.3, { type: "lowpass", f: 600, q: 0.7, attack: 0.002, pink: true });
      this._noise(m, t + 0.53, 0.05, 0.6, { type: "bandpass", f: 2100, q: 2.5, attack: 0.002 }); // forward (-chunk)
      this._noise(m, t + 0.535, 0.03, 0.35, { type: "lowpass", f: 700, q: 0.7, attack: 0.002, pink: true });
    }
    if (kind === "sniper") {
      this._noise(m, t + 0.55, 0.05, 0.45, { type: "bandpass", f: 2400, q: 3, attack: 0.002 }); // bolt up/back
      this._noise(m, t + 0.66, 0.07, 0.3, { type: "bandpass", f: 1500, q: 2, attack: 0.006 });
      this._noise(m, t + 0.8, 0.05, 0.5, { type: "bandpass", f: 2000, q: 3, attack: 0.002 }); // forward/down
    }
    if (G.casing && Math.random() < 0.85) this._casing(t + 0.34 + Math.random() * 0.2);
  }

  // brass hitting the ground: resonant noise "tink"s (a struck metal tube, not a beep)
  _casing(t) {
    const v = this._voice(null, { vol: 0.16, wet: 0.12 });
    if (!v) return;
    const f = 4200 + Math.random() * 1800;
    for (let i = 0; i < 3; i++) {
      const tt = t + i * (0.06 + Math.random() * 0.07);
      this._noise(v, tt, 0.07 - i * 0.015, 0.9 / (i + 1), { type: "bandpass", f: f * (1 + i * 0.03), q: 30, attack: 0.0005 });
    }
  }

  rocket(pos = null) {
    const v = this._voice(pos, { vol: 1, wet: 0.45, maxDist: 420 });
    if (!v) return;
    this._osc(v, v.when, 0.25, 0.8, 90, 35);
    this._noise(v, v.when, 0.9, 0.8, { type: "bandpass", f: 500, f2: 2600, q: 0.7, attack: 0.03, pink: true });
    this._noise(v, v.when, 0.05, 0.7, { type: "highpass", f: 2500, q: 0.5 });
  }

  explosion(power = 1, pos = null) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: 1.6 * Math.min(1.5, power), wet: 0.75, maxDist: 700 });
    if (!v) return;
    const t = v.when;
    this._noise(v, t, 0.06, 1.0, { type: "highpass", f: 1500, q: 0.4, attack: 0.001 });                        // shock crack
    this._osc(v, t, 0.9 * power, 0.9, 55, 32);                                                                  // sub boom
    this._noise(v, t, 1.4 * power, 0.9, { type: "lowpass", f: 160, q: 0.7, attack: 0.003, pink: true, sat: true }); // ground shake
    this._noise(v, t, 2.0 * power, 0.95, { type: "lowpass", f: 3200, f2: 140, q: 0.6, attack: 0.004, pink: true }); // fireball roar
    // debris raining down
    for (let i = 0; i < 14; i++) {
      const tt = t + 0.25 + Math.random() * 1.8 * power;
      this._noise(v, tt, 0.04 + Math.random() * 0.06, 0.12 + Math.random() * 0.18, { type: "bandpass", f: 700 + Math.random() * 3200, q: 1.5 });
    }
  }

  impact(strength = 1, pos = null) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this._lastHit < 60) return;
    this._lastHit = now;
    const v = this._voice(pos, { vol: Math.min(1, 0.45 * strength), wet: 0.3 });
    if (!v) return;
    this._noise(v, v.when, 0.06, 0.8, { type: "bandpass", f: 2600, q: 0.8, attack: 0.0008 }); // chip / spark
    this._osc(v, v.when, 0.05, 0.3, 140, 100);
    this._noise(v, v.when + 0.02, 0.18, 0.18, { type: "lowpass", f: 900, q: 0.5, attack: 0.01, pink: true }); // dust / debris settle
  }

  flesh(pos = null) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this._lastFlesh < 70) return;
    this._lastFlesh = now;
    const v = this._voice(pos, { vol: 0.6, wet: 0.12 });
    if (!v) return;
    this._noise(v, v.when, 0.09, 0.8, { type: "lowpass", f: 700, q: 0.8, attack: 0.001 });
    this._osc(v, v.when, 0.11, 0.55, 95, 48);
    this._noise(v, v.when + 0.012, 0.06, 0.3, { type: "bandpass", f: 1300, q: 3.5 }); // wet squelch
  }

  punch(heavy = false, pos = null) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this._lastPunch < 50) return;
    this._lastPunch = now;
    const v = this._voice(pos, { vol: heavy ? 2.6 : 2.0, wet: 0.12 });
    if (!v) return;
    const t = v.when;
    this._noise(v, t, heavy ? 0.16 : 0.11, heavy ? 1.0 : 0.8, { type: "lowpass", f: 520, q: 0.8, attack: 0.001, pink: true, sat: true }); // body thud
    this._osc(v, t, 0.07, heavy ? 0.6 : 0.4, 95, 70);                                                    // short sub punch
    this._noise(v, t, 0.05, heavy ? 0.9 : 0.7, { type: "lowpass", f: 2200, q: 0.6, attack: 0.0006 });    // skin slap
    if (heavy) this._noise(v, t + 0.008, 0.03, 0.45, { type: "highpass", f: 3000, q: 0.7 });            // bone crack
  }

  bodyFall(pos = null, heavy = 1) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: 0.7 * heavy, wet: 0.15 });
    if (!v) return;
    const t = v.when + 0.28 + Math.random() * 0.12;
    this._noise(v, t, 0.16, 1.0, { type: "lowpass", f: 300, q: 0.7, attack: 0.002, pink: true, sat: true });
    this._osc(v, t, 0.08, 0.45, 70, 52);
    this._noise(v, t + 0.14, 0.11, 0.5, { type: "lowpass", f: 420, q: 0.7, attack: 0.003, pink: true }); // limbs land
    this._noise(v, t + 0.02, 0.22, 0.12, { type: "bandpass", f: 2200, q: 0.7, attack: 0.02 }); // cloth
  }

  crash(strength = 1, pos = null) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: Math.min(2.6, 1.2 + strength * 0.9), wet: 0.4, maxDist: 350 });
    if (!v) return;
    const t = v.when;
    this._osc(v, t, 0.3, 1.0, 95, 32);                                                          // chassis thud
    this._noise(v, t, 0.45, 0.85, { type: "bandpass", f: 1600, f2: 700, q: 0.7, attack: 0.001 }); // crunch
    for (const f of [520, 1310, 2470]) this._noise(v, t + Math.random() * 0.02, 0.4 + Math.random() * 0.3, 0.35, { type: "bandpass", f: f * (0.9 + Math.random() * 0.2), q: 14, attack: 0.001 }); // panel ring
    this._noise(v, t + 0.12, 0.5, 0.25, { type: "lowpass", f: 1200, q: 0.5, attack: 0.04, pink: true }); // scrape / settle
    if (strength > 0.8 && Math.random() < 0.6) this.glass(pos, t + 0.03);
  }

  // a corrugated sheet: 0.2 a step on it, 0.6 it buckles, 1 it tears and the halves clatter down
  tin(k = 0.5, pos = null) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: 0.35 + k * 1.3, wet: 0.35, maxDist: 160 });
    if (!v) return;
    const t = v.when, p = 0.9 + Math.random() * 0.2;
    this._noise(v, t, 0.05 + k * 0.1, 0.6, { type: "lowpass", f: 420, q: 0.8, attack: 0.001, pink: true });
    for (const [f, d, g] of [[310, 0.5, 0.5], [780, 0.35, 0.45], [1460, 0.28, 0.35], [2900, 0.16, 0.25]]) this._noise(v, t + Math.random() * 0.012, d * (0.4 + k), g, { type: "bandpass", f: f * p, f2: f * p * 0.93, q: 12, attack: 0.001 });
    if (k > 0.5) this._noise(v, t + 0.03, 0.3 * k, 0.5, { type: "bandpass", f: 2600, f2: 900, q: 1.2, attack: 0.004 }); // the crumple
    if (k >= 1) for (let i = 0; i < 4; i++) this._noise(v, t + 0.12 + Math.random() * 0.45, 0.12, 0.35, { type: "bandpass", f: 900 + Math.random() * 2600, q: 9, attack: 0.001 });
  }

  /** street animals: k = bark | growl | snarl | yelp | pant | sniff | moo | snort | whistle; size changes the voice */
  animal(k, pos = null, size = 1) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: k === "moo" ? 0.75 : k === "bark" ? 0.9 : 0.6, wet: 0.22, maxDist: k === "bark" || k === "moo" ? 90 : 35 });
    if (!v) return;
    const t = v.when, p = (1.25 - (size - 1) * 2) * (0.94 + Math.random() * 0.12);
    switch (k) {
      case "bark": for (let i = 0, n = Math.random() < 0.45 ? 2 : 1; i < n; i++) { const s = t + i * 0.2; this._osc(v, s, 0.13, 0.4, 560 * p, 250 * p, "sawtooth", 0.008); this._osc(v, s, 0.11, 0.3, 840 * p, 420 * p, "square", 0.006); this._noise(v, s, 0.12, 1.1, { type: "bandpass", f: 1150 * p, f2: 620 * p, q: 1.6, attack: 0.004, sat: true }); } break;
      case "growl": case "snarl": { const d = k === "growl" ? 1.1 : 0.4; for (let i = 0; i < d * 26; i++) this._noise(v, t + i / 26 + Math.random() * 0.006, 0.045, 0.75, { type: "bandpass", f: (k === "growl" ? 230 : 420) * p + Math.random() * 60, q: 2.2, attack: 0.004, pink: true, sat: true }); this._osc(v, t, d, 0.16, 92 * p, 78 * p, "sawtooth", 0.08); break; }
      case "yelp": this._osc(v, t, 0.1, 0.4, 820 * p, 1500 * p, "triangle", 0.01); this._osc(v, t + 0.09, 0.2, 0.4, 1480 * p, 640 * p, "triangle", 0.01); if (Math.random() < 0.5) this._osc(v, t + 0.34, 0.16, 0.25, 1200 * p, 700 * p, "triangle", 0.01); break;
      case "pant": case "sniff": for (let i = 0; i < 5; i++) this._noise(v, t + i * (k === "pant" ? 0.24 : 0.13), k === "pant" ? 0.14 : 0.07, 0.4, { type: "bandpass", f: i % 2 ? 1500 : 2100, q: 0.9, attack: 0.03 }); break;
      case "moo": this._osc(v, t, 0.5, 0.3, 118, 158, "sawtooth", 0.18); this._osc(v, t + 0.4, 1.15, 0.34, 160, 104, "sawtooth", 0.12); this._noise(v, t, 1.5, 0.3, { type: "bandpass", f: 330, f2: 520, q: 5, attack: 0.25, pink: true }); break;
      case "snort": this._noise(v, t, 0.3, 1, { type: "bandpass", f: 620, f2: 260, q: 1.1, attack: 0.02, pink: true }); break;
      case "whistle": this._osc(v, t, 0.16, 0.16, 1500, 2500, "sine", 0.03); this._osc(v, t + 0.22, 0.24, 0.16, 2500, 1700, "sine", 0.03); break;
    }
  }

  glass(pos = null, at = null) {
    if (!this.ctx) return;
    const v = this._voice(pos, { vol: 0.5, wet: 0.3 });
    if (!v) return;
    const t0 = at ?? v.when;
    this._noise(v, t0, 0.12, 0.6, { type: "highpass", f: 4200, q: 0.5, attack: 0.0008 });
    for (let i = 0; i < 8; i++) {
      this._noise(v, t0 + Math.random() * 0.4, 0.04 + Math.random() * 0.07, 0.5, { type: "bandpass", f: 3000 + Math.random() * 5000, q: 22, attack: 0.0005 });
    }
  }

  ui() {
    const v = this._voice(null, { vol: 0.2, wet: 0.05 });
    if (!v) return;
    this._osc(v, v.when, 0.09, 0.4, 880, 1320, "triangle");
    this._osc(v, v.when + 0.06, 0.12, 0.3, 1320, 1760, "sine");
  }
}

// Pure function (no outside references): it is also stringified into the synthesis worker.
function synthGunChannels(P, seed, sr) {
  {
    const len = Math.floor(sr * P.len);
    let s = seed >>> 0;
    const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const vary = (x, a = 0.08) => x * (1 - a + rnd() * a * 2);
    const bq = (type, f, q) => {
      const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
      let b0, b1, b2;
      if (type === "bp") { b0 = al; b1 = 0; b2 = -al; } else if (type === "lp") { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; } else { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
      return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: (-2 * cs) / a0, a2: (1 - al) / a0 };
    };
    const run = (c, st, x) => { const y = c.b0 * x + c.b1 * st[0] + c.b2 * st[1] - c.a1 * st[2] - c.a2 * st[3]; st[1] = st[0]; st[0] = x; st[3] = st[2]; st[2] = y; return y; };
    const T = vary(P.T), tau = vary(P.tau), bark = [vary(P.bark[0], 0.06), P.bark[1], P.bark[2], vary(P.bark[3])];
    const sub = [vary(P.sub[0], 0.05), P.sub[1], vary(P.sub[2]), P.sub[3]];
    const dryLen = Math.min(len, Math.floor(sr * Math.max(tau * 6, sub[2] * 5, 0.12)));
    const chans = [];
    for (let c = 0; c < 2; c++) {
      const dry = new Float32Array(len);
      const roarSt = [0, 0, 0, 0], roarSt2 = [0, 0, 0, 0], barkSt = [0, 0, 0, 0], crackSt = [0, 0, 0, 0];
      const barkF = bq("bp", bark[0] * (c ? 1.03 : 0.97), bark[1]);
      const crackF = bq("hp", 2500, 0.7);
      let roarF = bq("lp", P.f0, 0.7), ph = 0;
      for (let i = 0; i < dryLen; i++) {
        const t = i / sr;
        if ((i & 31) === 0) roarF = bq("lp", P.f1 + (P.f0 - P.f1) * Math.exp(-t / (tau * 0.7)), 0.7);
        const n = rnd() * 2 - 1;
        // Friedlander blast (positive phase then the suction lobe)
        let x = t < T * 6 ? P.blast * (1 - t / T) * Math.exp(-P.B * t / T) : 0;
        // gas roar, 2-pole closing low-pass on white noise
        const atk = Math.min(1, t / 0.0004);
        x += P.roar * atk * Math.exp(-t / tau) * run(roarF, roarSt2, run(roarF, roarSt, n)) * 1.6;
        // the weapon's mid bark
        x += bark[2] * atk * Math.exp(-t / bark[3]) * run(barkF, barkSt, n) * 2.2;
        // supersonic N-wave crack + its sizzle
        if (P.crack > 0) {
          if (t < P.cT) x += P.crack * (1 - 2 * t / P.cT);
          if (t < 0.004) x += P.crack * 0.5 * Math.exp(-t / 0.0012) * run(crackF, crackSt, n);
        }
        // chest thump
        const f = sub[1] + (sub[0] - sub[1]) * Math.exp(-t / (sub[2] * 0.5));
        ph += (2 * Math.PI * f) / sr;
        x += sub[3] * Math.min(1, t / 0.0015) * Math.exp(-t / sub[2]) * Math.sin(ph);
        // hard drive only on the first ~30 ms (the crack + blast), clean tail: the thump stays round, never a buzzing square
        const dr = 1 + (P.drive - 1) * Math.exp(-t / 0.03);
        dry[i] = Math.tanh(x * dr) / Math.tanh(dr);
      }
      // street slap-back: each echo later, darker and quieter; L/R arrive at different times (wide image)
      const out = new Float32Array(len);
      out.set(dry);
      for (let k = 0; k < P.echo.length; k++) {
        const [dl, g] = P.echo[k];
        const off0 = Math.floor(sr * (vary(dl, 0.12) + c * 0.009 * (k + 1)));
        const lp = bq("lp", 2400 / (1 + k * 0.9), 0.6);
        for (let sm = 0; sm < 3; sm++) { // three smeared reflections per echo (a wall is not a mirror)
          const off = off0 + Math.floor(sr * sm * 0.011);
          const gg = g * (sm === 0 ? 0.32 : 0.12); // echoes always well under the shot itself
          const st = [0, 0, 0, 0];
          for (let i = 0; i < dryLen && i + off < len; i++) out[i + off] += gg * run(lp, st, dry[i]);
        }
      }
      chans.push(out);
    }
    let peak = 1e-6;
    for (const d of chans) for (let i = 0; i < len; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    const fade = Math.floor(sr * 0.05);
    for (let c = 0; c < 2; c++) {
      const d = chans[c], g = 0.95 / peak;
      for (let i = 0; i < len; i++) d[i] *= g * (i > len - fade ? (len - i) / fade : 1);
    }
    return chans;
  }
}
