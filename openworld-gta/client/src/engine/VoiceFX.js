// NPC voices: procedural pain / scream / cry / dying sounds (WebAudio formant synth, spatial through AudioManager)
// plus short Hindi lines spoken with the browser's speechSynthesis (hi-IN) when a Hindi voice exists.
// Lines are assembled from small pools (opener + core + closer, body-part complaints, gendered endings) and every NPC
// gets its own pitch / speed, so crowds never repeat the same hard-coded sentence in the same voice.

const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;

// vowel formants (F1, F2, F3)
const VOWEL = {
  a: [800, 1200, 2800], o: [500, 900, 2600], e: [480, 1900, 2800], u: [330, 800, 2500], i: [300, 2200, 3000], ae: [650, 1700, 2700],
};

// ------------------------------------------------------------------ Hindi phrase pools (Devanagari so hi-IN voices read them correctly)
const G = (m, f, g) => (g === "female" ? f : m);
const PHRASES = {
  // short reflex words right after being hit
  hit: (g) => [
    "आह!", "उफ़!", "अरे!", "ओह!", "हाय!", "आऊ!", "अरे बाप रे!", "हे भगवान!", "आआह!", "सी...!",
    G("मर गया!", "मर गई!", g), G("मार दिया रे!", "मार दिया रे!", g), "क्यों मारा?!", "अरे क्या कर रहा है?!",
  ],
  // complaint that matches where it hurt
  zone: (z, g) => ({
    head: ["मेरा सिर!", "सिर फट गया!", "आँखों के आगे अँधेरा...", "मेरा सिर घूम रहा है!"],
    torso: ["मेरी पसली!", "मेरा पेट!", "साँस नहीं आ रही...", "सीने में लगी है!"],
    lArm: ["मेरा हाथ!", "मेरी बाँह!", "हाथ टूट गया!"],
    rArm: ["मेरा हाथ!", "मेरी बाँह!", "हाथ टूट गया!"],
    lLeg: ["मेरी टाँग!", "पैर टूट गया!", "मैं चल नहीं पा रहा..."].map((s) => (g === "female" ? s.replace("पा रहा", "पा रही") : s)),
    rLeg: ["मेरी टाँग!", "पैर टूट गया!", "मैं चल नहीं पा रहा..."].map((s) => (g === "female" ? s.replace("पा रहा", "पा रही") : s)),
    car: ["गाड़ी ने मार दिया!", "अँधा है क्या?!", "देख के चला!", "मेरी हड्डी!"],
  }[z] || ["आह! बहुत दर्द हो रहा है!"]),
  // civilians who run
  fear: (g) => [
    "बचाओ! बचाओ!", "भागो भागो!", "पुलिस बुलाओ!", "अरे ये पागल है!", "कोई रोको इसे!", "हे भगवान!", "मुझे मत मारो!",
    "मुझे छोड़ दो, प्लीज़!", "अरे बाप रे!", "मदद करो कोई!", "मैंने कुछ नहीं किया!", "माफ़ कर दो भाई!", "ये क्या हो रहा है!",
    G("मैं मर जाऊँगा!", "मैं मर जाऊँगी!", g), "पुलिस! पुलिस!",
  ],
  // armed / fighters who are hit (anger + threat): opener + core + closer
  angryOpen: ["अबे", "ओए", "सुन बे", "ऐ", "रुक", "ठहर", "अबे ओ"],
  angryCore: [
    "तेरी इतनी हिम्मत!", "तुझे छोड़ूँगा नहीं", "अब तू गया", "मुझसे पंगा लेता है?", "अभी बताता हूँ तुझे", "हाथ लगा के देख",
    "तेरी तो!", "जान से मार दूँगा", "तू जानता नहीं मैं कौन हूँ", "आज तेरा आख़िरी दिन है", "वहीं रुक, भाग मत", "अब देख मैं क्या करता हूँ",
  ],
  angryClose: ["साले!", "कमीने!", "समझा?", "हरामी!", "बेवकूफ़!", "देख लूँगा तुझे!"],
  // others seeing a killing
  witness: (g) => [
    "अरे उसने मार दिया!", "ख़ून! ख़ून!", "किसी ने मार डाला!", "हत्यारा! हत्यारा!", "हे भगवान, ये क्या किया!", "पुलिस को फ़ोन करो!",
    G("वो मर गया!", "वो मर गया!", g), "अरे ये तो ख़ूनी है!", "भागो यहाँ से!", "इसे पकड़ो!", "ऊपरवाले, बचा ले!",
  ],
  // last words
  last: ["माँ...", "आह... नहीं...", "बचा लो...", "हे राम...", "मैं... मर रहा हूँ...", "पानी...", "मेरे बच्चे...", "क्यों...?", "सब ख़त्म..."],
  lastF: ["माँ...", "आह... नहीं...", "बचा लो...", "हे राम...", "मैं... मर रही हूँ...", "पानी...", "मेरे बच्चे...", "क्यों...?"],
  // carjack victim
  carjack: (g) => [
    "मेरी गाड़ी! मेरी गाड़ी!", "अरे छोड़ मेरी गाड़ी!", "गाड़ी मत ले जा!", "चोर! चोर!", "अरे ये क्या कर रहा है!", "मुझे जाने दो!",
    "प्लीज़ मुझे मत मारो!", "ले जा गाड़ी, मुझे छोड़ दे!", "अबे उतर मेरी गाड़ी से!", "पुलिस! कार चोर!", "अरे रुक, किश्त बाकी है अभी!",
  ],
  // victim who comes back angry
  carjackAngry: ["अबे रुक, मेरी गाड़ी वापस कर!", "तुझे छोड़ूँगा नहीं चोर!", "वापस कर मेरी गाड़ी साले!", "आज तू नहीं बचेगा!", "अबे रुक कमीने!"],
};

function buildLine(kind, ctx = {}) {
  const g = ctx.gender || "male";
  switch (kind) {
    case "hit": {
      const r = Math.random();
      if (r < 0.4) return rnd(PHRASES.hit(g));
      if (r < 0.75) return rnd(PHRASES.zone(ctx.zone || "torso", g));
      return `${rnd(PHRASES.hit(g))} ${rnd(PHRASES.zone(ctx.zone || "torso", g))}`;
    }
    case "angry": {
      const parts = [];
      if (chance(0.7)) parts.push(rnd(PHRASES.angryOpen));
      parts.push(rnd(PHRASES.angryCore));
      if (chance(0.6)) parts.push(rnd(PHRASES.angryClose));
      return parts.join(" ");
    }
    case "fear": return rnd(PHRASES.fear(g));
    case "witness": return rnd(PHRASES.witness(g));
    case "last": return rnd(g === "female" ? PHRASES.lastF : PHRASES.last);
    case "carjack": return rnd(PHRASES.carjack(g));
    case "carjackAngry": return rnd(PHRASES.carjackAngry);
    default: return "आह!";
  }
}

export class VoiceFX {
  constructor(audio) {
    this.audio = audio;
    this.voices = [];
    this.speakUntil = 0;
    this.speakPrio = 0;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      const load = () => { this.voices = window.speechSynthesis.getVoices().filter((v) => /^hi\b|^hi[-_]/i.test(v.lang) || /hindi|हिन्दी/i.test(v.name)); };
      load();
      window.speechSynthesis.addEventListener?.("voiceschanged", load);
    }
  }

  // ---- per-NPC persona (stable pitch/speed so one person always sounds like one person)
  _persona(n) {
    if (n._vp) return n._vp;
    const female = (n.gender ?? n.look?.gender) === "female";
    const elder = n.age === "elder", child = n.age === "child" || n.age === "kid";
    n._vp = {
      gender: female ? "female" : "male",
      f0: (female ? 205 : 118) * (child ? 1.45 : elder ? 0.92 : 1) * (0.88 + Math.random() * 0.26),
      pitch: (female ? 1.12 : 0.92) * (child ? 1.25 : elder ? 0.9 : 1) * (0.9 + Math.random() * 0.22),
      rate: (elder ? 0.95 : 1.1) + Math.random() * 0.22,
      vt: 0, // last vocal time
      st: 0, // last speech time
    };
    return n._vp;
  }

  _pos(n) {
    const p = n?.mesh?.position;
    return p ? { x: p.x, y: p.y + 1.5, z: p.z } : null;
  }

  // ------------------------------------------------------------------ procedural formant voice
  // segs: [{ t, dur, f0:[a,b], vow:[v1,v2], vol, breath, vib, rough }]
  _vocal(pos, persona, segs, vol = 1) {
    const A = this.audio;
    const ctx = A.ctx;
    if (!ctx) return;
    const v = A._voice(pos, { vol: 0.9 * vol, wet: 0.2, maxDist: 90 });
    if (!v) return;
    for (const s of segs) {
      const t = v.when + s.t, dur = s.dur;
      const f0a = persona.f0 * s.f0[0], f0b = persona.f0 * s.f0[1];
      const src = ctx.createOscillator();
      src.type = "sawtooth";
      src.frequency.setValueAtTime(f0a, t);
      src.frequency.linearRampToValueAtTime(f0b, t + dur);
      // vibrato / shake
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = s.vibF || 5.5 + Math.random() * 1.5;
      lg.gain.value = (s.vib ?? 0.02) * f0a;
      lfo.connect(lg); lg.connect(src.frequency);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(Math.max(0.001, s.vol), t + Math.min(0.04, dur * 0.25));
      env.gain.setValueAtTime(Math.max(0.001, s.vol), t + dur * 0.55);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      // formant bank
      const mix = ctx.createGain(); mix.gain.value = 1;
      const [va, vb] = s.vow;
      for (let k = 0; k < 3; k++) {
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.Q.value = k === 0 ? 7 : 11;
        bp.frequency.setValueAtTime(VOWEL[va][k] * (persona.gender === "female" ? 1.12 : 1), t);
        bp.frequency.linearRampToValueAtTime(VOWEL[vb][k] * (persona.gender === "female" ? 1.12 : 1), t + dur);
        const fg = ctx.createGain(); fg.gain.value = k === 0 ? 1 : k === 1 ? 0.7 : 0.35;
        src.connect(bp); bp.connect(fg); fg.connect(mix);
      }
      let tail = mix;
      if (s.rough) {
        const ws = ctx.createWaveShaper(); ws.curve = A.growlCurve || A._makeCurve(2); mix.connect(ws); tail = ws;
      }
      tail.connect(env);
      // breath (aspirated noise through the same envelope)
      if (s.breath) {
        const nz = ctx.createBufferSource(); nz.buffer = A.white; nz.loop = true;
        const nb = ctx.createBiquadFilter(); nb.type = "bandpass"; nb.frequency.value = 1500; nb.Q.value = 0.8;
        const ng = ctx.createGain(); ng.gain.value = s.breath;
        nz.connect(nb); nb.connect(ng); ng.connect(env);
        nz.start(t); nz.stop(t + dur + 0.05);
      }
      env.connect(v.out);
      src.start(t); lfo.start(t);
      src.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
    }
  }

  _inhale(pos, persona, t0, dur = 0.22, vol = 0.5) {
    const A = this.audio;
    if (!A.ctx) return;
    const v = A._voice(pos, { vol: vol, wet: 0.1, maxDist: 60 });
    if (!v) return;
    A._noise(v, v.when + t0, dur, 0.8, { type: "bandpass", f: 1800, f2: 900, q: 0.9, attack: dur * 0.5 });
  }

  // ------------------------------------------------------------------ sound kinds
  sound(kind, n, intensity = 1) {
    const A = this.audio;
    if (!A || !A.ctx || A.muted) return;
    const P = this._persona(n);
    const pos = this._pos(n);
    const j = () => 0.92 + Math.random() * 0.16;
    switch (kind) {
      case "grunt":
        this._vocal(pos, P, [{ t: 0, dur: 0.13 * j(), f0: [0.95, 0.72], vow: ["a", "o"], vol: 0.5 * intensity, breath: 0.25, rough: true }], 1);
        break;
      case "pain": {
        const r = Math.random();
        this._vocal(pos, P, [
          { t: 0, dur: 0.32 * j(), f0: [1.15, 0.85], vow: ["a", r < 0.5 ? "o" : "ae"], vol: 0.65 * intensity, breath: 0.12, vib: 0.03 },
          ...(chance(0.5) ? [{ t: 0.4, dur: 0.22, f0: [1, 0.78], vow: ["o", "u"], vol: 0.4, breath: 0.15 }] : []),
        ], 1.1);
        break;
      }
      case "scream":
        this._vocal(pos, P, [
          { t: 0, dur: (0.7 + Math.random() * 0.5) * j(), f0: [1.9, 2.5], vow: ["a", "ae"], vol: 0.8, breath: 0.1, vib: 0.045, vibF: 7.5, rough: true },
          { t: 0.85, dur: 0.5, f0: [2.4, 1.7], vow: ["ae", "a"], vol: 0.6, vib: 0.05, vibF: 8, rough: true },
        ], 1.5);
        break;
      case "cry": {
        const segs = [];
        const pulses = 3 + Math.floor(Math.random() * 3);
        for (let i = 0; i < pulses; i++) segs.push({ t: i * 0.42, dur: 0.28, f0: [1.5 - i * 0.04, 1.1], vow: ["u", "a"], vol: 0.5, breath: 0.2, vib: 0.05, vibF: 9 });
        this._vocal(pos, P, segs, 1);
        for (let i = 1; i < pulses; i++) this._inhale(pos, P, i * 0.42 - 0.12, 0.12, 0.3);
        break;
      }
      case "moan":
        this._vocal(pos, P, [{ t: 0, dur: 1.0 * j(), f0: [1.0, 0.62], vow: ["o", "u"], vol: 0.5 * intensity, breath: 0.3, vib: 0.04, vibF: 4.5 }], 1);
        break;
      case "gurgle": {
        this._vocal(pos, P, [
          { t: 0, dur: 0.5, f0: [0.6, 0.5], vow: ["u", "o"], vol: 0.4, breath: 0.55, vib: 0.1, vibF: 15, rough: true },
          { t: 0.65, dur: 0.4, f0: [0.5, 0.4], vow: ["o", "u"], vol: 0.3, breath: 0.6, vib: 0.1, vibF: 13, rough: true },
        ], 0.9);
        break;
      }
      case "gasp":
        this._inhale(pos, P, 0, 0.26, 0.8);
        this._vocal(pos, P, [{ t: 0.2, dur: 0.12, f0: [1.2, 1.1], vow: ["a", "a"], vol: 0.35, breath: 0.4 }], 1);
        break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ Hindi speech
  _pickVoice(gender) {
    if (!this.voices.length) return null;
    const want = gender === "female" ? /kalpana|swara|female|google|neerja/i : /hemant|madhur|male|prabhat/i;
    return this.voices.find((v) => want.test(v.name)) || this.voices[0];
  }

  // prio: 1 chatter, 2 hurt/angry, 3 death / big events
  say(kind, n, { prio = 1, delay = 0, ctx = {} } = {}) {
    const A = this.audio;
    if (!A || A.muted || typeof window === "undefined" || !window.speechSynthesis || !this.voices.length) return;
    const P = this._persona(n);
    const pos = n?.mesh?.position;
    let vol = 1;
    if (pos) {
      const L = A.listener;
      const d = Math.hypot(pos.x - L.x, pos.z - L.z);
      if (d > 38) return;
      vol = 1 / (1 + Math.pow(d / 11, 1.5));
    }
    const text = buildLine(kind, { gender: P.gender, ...ctx });
    const go = () => {
      const now = performance.now();
      if (now < this.speakUntil && prio <= this.speakPrio) return;      // someone more important is already talking
      if (now - P.st < 900) return;
      const syn = window.speechSynthesis;
      if (syn.speaking && prio > this.speakPrio) syn.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "hi-IN";
      const voice = this._pickVoice(P.gender);
      if (voice) u.voice = voice;
      u.pitch = Math.min(2, P.pitch * (kind === "angry" ? 0.9 : kind === "fear" ? 1.12 : 1));
      u.rate = Math.min(1.8, P.rate * (kind === "fear" || kind === "witness" ? 1.15 : kind === "last" ? 0.7 : 1));
      u.volume = Math.max(0.12, Math.min(1, vol * A.volume * 1.3));
      this.speakPrio = prio;
      this.speakUntil = now + 500 + text.length * 80;
      P.st = now;
      try { syn.speak(u); } catch { /* speech not available */ }
    };
    if (delay > 0) setTimeout(go, delay * 1000); else go();
  }

  // ------------------------------------------------------------------ game events
  hurt(n, amount = 10, zone = "torso", melee = false) {
    if (!n || !this.audio?.ctx || n.hp <= 0) return;
    const P = this._persona(n);
    const now = performance.now();
    if (now - P.vt < 260) return;
    P.vt = now;
    const big = amount >= 30;
    this.sound(big ? "pain" : "grunt", n, big ? 1 : 0.9);
    const armed = n.isArmed || n.isFighter || n.gang;
    if (chance(big ? 0.7 : 0.4)) this.say(armed && chance(0.7) ? "angry" : "hit", n, { prio: 2, delay: 0.12, ctx: { zone } });
    // civilians who survive: scream and run, sometimes crying while they go
    if (!armed && !(n.hp <= 0)) {
      if (chance(0.45)) setTimeout(() => this.sound(chance(0.5) ? "scream" : "cry", n), 380 + Math.random() * 300);
      if (chance(0.5)) this.say("fear", n, { prio: 2, delay: 0.9 + Math.random() * 0.6 });
    }
    // crippled legs: cries of pain on the ground
    if (zone === "lLeg" || zone === "rLeg") setTimeout(() => this.sound("moan", n), 900);
  }

  died(n, byPlayer = false) {
    if (!n || !this.audio?.ctx) return;
    const P = this._persona(n);
    P.vt = performance.now();
    const t = (ms, f) => setTimeout(f, ms);
    if (chance(0.55)) this.sound("scream", n); else this.sound("pain", n, 1.2);
    t(550, () => this.sound("gurgle", n));
    t(1500, () => this.sound(chance(0.5) ? "moan" : "gasp", n, 0.7));
    t(2600 + Math.random() * 600, () => { if (chance(0.6)) this.sound("gasp", n); });
    if (chance(0.55)) this.say("last", n, { prio: 3, delay: 0.7 });
  }

  // everyone around who sees a killing reacts (screams, cries, shouts)
  witnesses(pos, list, max = 3) {
    if (!pos || !list || !this.audio?.ctx) return;
    const near = [];
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (!n || !n.mesh || !n.mesh.visible || n.state === "respawning" || n.state === "dying") continue;
      const d = Math.hypot(n.mesh.position.x - pos.x, n.mesh.position.z - pos.z);
      if (d < 30) near.push([d, n]);
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(max, near.length); i++) {
      const n = near[i][1];
      const base = 250 + i * 330 + Math.random() * 250;
      const kid = n.age === "child" || n.age === "kid" || n.gender === "female";
      setTimeout(() => this.sound(kid && chance(0.5) ? "cry" : "scream", n), base);
      setTimeout(() => this.say(chance(0.5) ? "witness" : "fear", n, { prio: 2 }), base + 500);
    }
  }

  carjack(n, angry = false) {
    this.sound("gasp", n);
    this.say(angry ? "carjackAngry" : "carjack", n, { prio: 3, delay: 0.15 });
  }

  // generic shout for fighters / victims on demand
  shout(kind, n, prio = 2) { this.say(kind, n, { prio }); }
}
