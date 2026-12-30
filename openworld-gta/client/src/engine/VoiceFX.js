// NPC voices: real recorded pain / yell / scream / death clips (spatial through AudioManager), chosen by gender + emotion.
// Optional Hindi lines (browser speechSynthesis, hi-IN) are assembled from small pools below; they are OFF by default (F8).

import { lipTrack, loudness } from "../animation/Faces";

const rnd = (a) => a[Math.floor(Math.random() * a.length)];
const chance = (p) => Math.random() < p;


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

// Real recorded voice clips (public/voices: male + female sprite sheets, CC0 / OGA-BY, see CREDITS.txt).
// Each NPC gets a fixed voice (bank by gender, pitch / tone by age + a personal offset); the emotion decides WHICH clip category
// plays and how it is coloured (distress = higher + louder, defeated = lower + muffled + quieter), so a hit, a panic and a death
// never sound like the same sample. Hindi TTS lines (phrase pools above) are OFF by default - robotic - press F8 to try them.
export class VoiceFX {
  constructor(audio) {
    this.audio = audio;
    this.voices = [];
    this.speakUntil = 0;
    this.speakPrio = 0;
    this.speech = false;
    this.bank = { m: null, f: null, hm: null, hf: null, lm: null, lf: null };
    this.hindi = (typeof localStorage === "undefined") || localStorage.getItem("hindiLines") !== "0"; // recorded Hindi lines; toggled from the F1 sheet
    this._clipT = {};
    if (typeof window !== "undefined") window.__VOICE__ = this;
    this._hLast = 0;
    this.man = null;
    this._loading = false;
    this._last = {};
    const iv = setInterval(() => { if (this.audio?.ctx) { this._ensure(); if (this.bank.m && this.bank.f && this.bank.hm && this.bank.hf) clearInterval(iv); } }, 1500);
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", (e) => {
        if (e.code === "F8" && !e.repeat) { this.speech = !this.speech; try { window.__GAME_TOAST__?.(this.speech ? "HINDI SPEECH ON" : "HINDI SPEECH OFF"); } catch { /* optional */ } }
      });
      if (window.speechSynthesis) {
        const load = () => { this.voices = window.speechSynthesis.getVoices().filter((v) => /^hi\b|^hi[-_]/i.test(v.lang) || /hindi|हिन्दी/i.test(v.name)); };
        load();
        window.speechSynthesis.addEventListener?.("voiceschanged", load);
      }
    }
  }

  async _ensure() {
    const ctx = this.audio?.ctx;
    if (!ctx || this._loading || (this.bank.m && this.bank.f && this.bank.hm && this.bank.hf)) return;
    this._loading = true;
    try {
      const base = (import.meta.env?.BASE_URL || "/") + "voices/";
      this.man = await (await fetch(base + "vox.json")).json();
      for (const g of ["m", "f"]) {
        const buf = await (await fetch(`${base}vox_${g}.mp3`)).arrayBuffer();
        this.bank[g] = await ctx.decodeAudioData(buf);
      }
      try {
        const hm = await (await fetch(base + "hindi.json")).json();
        this.man.hm = hm.m; this.man.hf = hm.f;
        for (const g of ["m", "f"]) {
          const buf = await (await fetch(`${base}hindi_${g}.mp3`)).arrayBuffer();
          this.bank["h" + g] = await ctx.decodeAudioData(buf);
        }
      } catch (err) { console.warn("hindi clips failed to load", err); this.bank.hm = this.bank.hf = this.bank.hm || {}; }
      try { // the second recording: every line cut out by name (categories, plus "say:<words over the head>")
        const all = await (await fetch(base + "lines.json")).json();
        for (const g of ["m", "f"]) {
          this.man["l" + g] = all[g];
          this.bank["l" + g] = await ctx.decodeAudioData(await (await fetch(`${base}lines_${g}.mp3`)).arrayBuffer());
        }
      } catch (err) { console.warn("voice lines failed to load", err); }
    } catch (err) { console.warn("voice clips failed to load", err); this._loading = false; }
  }

  // ---- per-NPC persona: gender bank + a stable personal pitch, so one person always sounds like one person
  _persona(n) {
    if (n._vp) return n._vp;
    const female = (n.rig?.gender ?? n.gender ?? n.look?.gender) === "female"; // the body on screen decides the voice
    const elder = n.age === "elder", child = n.age === "child" || n.age === "kid";
    n._vp = {
      g: female ? "f" : "m",
      gender: female ? "female" : "male",
      child,
      rate: (child ? 1.28 : elder ? 0.9 : 1) * (0.9 + Math.random() * 0.2),
      vt: 0, st: 0,
      pitch: (female ? 1.12 : 0.92) * (child ? 1.25 : elder ? 0.9 : 1) * (0.9 + Math.random() * 0.22), // TTS only
      trate: (elder ? 0.95 : 1.1) + Math.random() * 0.22,
    };
    return n._vp;
  }

  _pos(n) {
    const p = n?.mesh?.position;
    return p ? { x: p.x, y: p.y + 1.5, z: p.z } : null;
  }

  // pick a clip of a category (avoids repeating the last one), falling back to a neighbouring category
  _pick(g, cats) {
    const man = this.man?.[g];
    if (!man) return null;
    for (const cat of cats) {
      const list = man[cat];
      if (!list || !list.length) continue;
      const key = g + cat;
      let i = Math.floor(Math.random() * list.length);
      if (list.length > 1 && i === this._last[key]) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
      this._last[key] = i;
      return list[i];
    }
    return null;
  }

  // play one clip. tone: >0 distressed (higher, louder), <0 defeated (lower, muffled, quieter)
  _play(n, cats, { vol = 1, tone = 0, delay = 0, rate = 1, maxLen = 99, onlyBank = null, words = "" } = {}) {
    const A = this.audio;
    if (!A || !A.ctx || A.muted) return;
    this._ensure();
    const P = this._persona(n);
    const g = onlyBank || P.g;
    const buf = this.bank[g];
    if (!buf) return;
    const clip = this._pick(g, cats);
    if (!clip) return;
    const pos = this._pos(n);
    const spoken = g[0] === "h" || g[0] === "l", woman = g.endsWith("f"); // words, as against grunts and screams
    const v = A._voice(pos, { vol: 1.15 * vol * (1 + Math.max(0, tone) * 0.35) * (1 + Math.min(0, tone) * 0.4), wet: spoken ? 0.07 : 0.18, maxDist: 85 });
    if (!v) return;
    const ctx = A.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // playing faster also raises the voice, so each sex keeps inside its own range or a man turns into a woman
    const [slow, fast] = spoken ? (woman ? [0.98, 1.06] : [0.94, 1.02]) : woman ? [0.95, 1.18] : [0.84, 1.03];
    src.playbackRate.value = Math.min(fast + (P.child ? 0.14 : 0), Math.max(slow, P.rate * rate * (1 + tone * 0.1) * (0.97 + Math.random() * 0.06)));
    let out = src;
    if (tone < 0) { // defeated / dying: warmer and dull
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 3200 + 4200 * (1 + tone); src.connect(lp); out = lp;
    }
    out.connect(v.out);
    const t = v.when + delay;
    const dur = Math.min(clip[1], maxLen);
    src.start(t, clip[0], dur);
    this._mouth(n, dur / src.playbackRate.value, tone >= 0, delay, words || (spoken ? "" : "आ"), buf, clip[0], dur);
    // soft tail so cut clips never click
    if (dur < clip[1]) { try { v.out.gain.setTargetAtTime(0.0001, t + dur - 0.05, 0.02); } catch { /* ignore */ } }
  }

  // the lips move while a sound comes out
  _mouth(n, sec, loud, delay = 0, words = "", buf = null, from = 0, len = 0) {
    const h = n?.rig?.human;
    if (!h) return;
    const go = () => { h.loud = loud; if (buf) { h.lips = lipTrack(words, sec, loudness(buf, from, len, sec)); } else h.talk = sec; };
    if (delay > 0.05) setTimeout(go, delay * 1000); else go();
  }

  setHindi(on) { this.hindi = !!on; try { localStorage.setItem("hindiLines", on ? "1" : "0"); } catch { /* optional */ } }

  // a recorded Hindi line (kinds: hit / angry / fear). rate-limited globally and per NPC so it never turns into spam.
  line(n, cats, { chance: p = 1, delay = 0, vol = 1 } = {}) {
    if (!this.hindi || !n || !this.audio?.ctx || Math.random() > p) return;
    const P = this._persona(n);
    const now = performance.now();
    if (now - this._hLast < 2200 || now - (P.ht || 0) < 7000) return;
    // 'bachao' (fear) is rare: long global cooldown on that category
    if (cats[0] === "fear" && now - (this._clipT.fear || 0) < 30000) return;
    // the first category that has a recording wins; the two recordings are drawn from in proportion
    let key = null, cat = null;
    for (const c of cats) {
      const from = ["h" + P.g, "l" + P.g].filter((k) => this.bank[k] instanceof AudioBuffer && this.man?.[k]?.[c]?.length);
      if (!from.length) continue;
      let at = Math.random() * from.reduce((s, k) => s + this.man[k][c].length, 0);
      key = from.find((k) => (at -= this.man[k][c].length) < 0) || from[0];
      cat = c;
      break;
    }
    if (!key) return;
    this._hLast = now; P.ht = now;
    if (cats[0] === "fear") this._clipT.fear = now;
    // only a touch of difference between speakers: more and the words blur and the voice changes sex
    const r = 0.96 + Math.random() * 0.08;
    this._play(n, [cat], { vol: 1.15 * vol, tone: 0.3, delay, rate: r, onlyBank: key });
  }

  // the words shown over someone's head, spoken in the same words. Only a little pitch change: they are the focus.
  speak(n, text) {
    if (!this.hindi || !n || !this.audio?.ctx) return;
    const P = this._persona(n);
    const key = "l" + P.g;
    if (!(this.bank[key] instanceof AudioBuffer) || !this.man?.[key]?.["say:" + text]) return;
    const now = performance.now();
    if (now - (P.st || 0) < 700) return;
    P.st = now;
    this._hLast = now; // nobody else blurts a random line over it
    this._play(n, ["say:" + text], { words: text, vol: 1.35, onlyBank: key, rate: (P.g === "f" ? 1 : 0.98) / P.rate * (0.95 + 0.1 * ((P.pitch * 7) % 1)) });
  }

  // ------------------------------------------------------------------ emotion -> clips
  sound(kind, n, intensity = 1) {
    const P = this._persona(n);
    const f = P.g === "f";
    switch (kind) {
      case "grunt": this._play(n, ["grunt", "pain"], { vol: 0.8 * intensity }); break;
      case "pain": this._play(n, ["pain", "grunt"], { vol: intensity, tone: 0.4 }); break;
      case "scream": f ? this._play(n, ["scream", "pain"], { vol: 1.1, tone: 0.8 }) : this._play(n, ["yell", "pain"], { vol: 1.1, tone: 0.9, rate: 1.12 }); break;
      case "yell": f ? this._play(n, ["pain", "scream"], { vol: 1, tone: 0.5 }) : this._play(n, ["yell"], { vol: 1.1, tone: 0.2, rate: 0.95 }); break;
      case "cry": case "moan": this._play(n, f ? ["sigh", "pain", "grunt"] : ["pain", "grunt"], { vol: 0.6, tone: -0.6, rate: 0.9 }); break;
      case "gurgle": this._play(n, f ? ["pain"] : ["death", "pain"], { vol: 0.55, tone: -0.9, rate: 0.85 }); break;
      case "gasp": this._play(n, f ? ["gasp", "grunt"] : ["grunt"], { vol: 0.7, tone: 0.3 }); break;
      case "cough": this._play(n, ["cough"], { vol: 0.6, tone: -0.3, maxLen: 1.5, onlyBank: "m" }); break;
      default: break;
    }
  }

  // ------------------------------------------------------------------ game events
  hurt(n, amount = 10, zone = "torso", melee = false) {
    if (!n || !this.audio?.ctx || n.hp <= 0) return;
    const P = this._persona(n);
    const now = performance.now();
    if (now - P.vt < 260) return;
    P.vt = now;
    const f = P.g === "f";
    const armed = n.isArmed || n.isFighter || n.gang;
    const big = amount >= 30 || zone === "head";
    if (armed && !f && chance(0.6)) this._play(n, ["yell", "pain"], { vol: 1, tone: 0.1, rate: 0.95 });           // angry bark back
    else this._play(n, big ? ["pain"] : ["grunt", "pain"], { vol: big ? 1.1 : 0.85, tone: big ? 0.5 : 0 });
    // a civilian who survives panics: scream (female) / shout (male), a little later
    if (!armed && chance(big ? 0.7 : 0.45)) setTimeout(() => this.sound("scream", n), 350 + Math.random() * 350);
    if (zone === "lLeg" || zone === "rLeg") setTimeout(() => this.sound("moan", n), 800);
    const place = "zone_" + (zone === "head" ? "head" : zone === "lArm" || zone === "rArm" ? "arm" : zone === "lLeg" || zone === "rLeg" ? "leg" : "torso");
    if (armed) this.line(n, ["angry"], { chance: 0.5, delay: 0.25 });
    else this.line(n, big || chance(0.4) ? [place, "hit", "angry"] : ["hit", "angry"], { chance: big ? 0.6 : 0.35, delay: 0.3 });
    if (this.speech) this.say(armed && chance(0.7) ? "angry" : "hit", n, { prio: 2, delay: 0.15, ctx: { zone } });
  }

  died(n) {
    if (!n || !this.audio?.ctx) return;
    const P = this._persona(n);
    P.vt = performance.now();
    const f = P.g === "f";
    const t = (ms, fn) => setTimeout(fn, ms);
    if (f) this._play(n, ["scream"], { vol: 1.1, tone: 0.7 }); else this._play(n, ["death"], { vol: 1.2, tone: 0.2 });
    t(700 + Math.random() * 300, () => this.sound("gurgle", n));
    t(1700 + Math.random() * 500, () => { if (chance(0.7)) this.sound(f ? "moan" : "cough", n); });
    t(3000 + Math.random() * 800, () => { if (chance(0.5)) this.sound("moan", n); });
    this.line(n, ["last"], { chance: 0.5, delay: 0.9, vol: 0.7 });
    if (this.speech) this.say("last", n, { prio: 3, delay: 0.9 });
  }

  // everyone around who sees a killing reacts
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
      const base = 250 + i * 330 + Math.random() * 300;
      setTimeout(() => this.sound(chance(0.25) ? "gasp" : "scream", n), base);
      setTimeout(() => this.line(n, chance(0.6) ? ["witness", "fear"] : ["fear"], { chance: 0.4 }), base + 700);
      if (this.speech) setTimeout(() => this.say(chance(0.5) ? "witness" : "fear", n, { prio: 2 }), base + 500);
    }
  }

  carjack(n, angry = false) {
    this.sound("gasp", n);
    setTimeout(() => this.sound(angry ? "yell" : "scream", n), 350);
    this.line(n, angry ? ["carjackAngry", "angry"] : ["carjack", "hit", "fear"], { chance: 0.8, delay: 0.9 });
    if (this.speech) this.say(angry ? "carjackAngry" : "carjack", n, { prio: 3, delay: 0.5 });
  }

  // ------------------------------------------------------------------ optional Hindi TTS (off by default)
  _pickVoice(gender) {
    if (!this.voices.length) return null;
    const want = gender === "female" ? /kalpana|swara|female|google|neerja/i : /hemant|madhur|male|prabhat/i;
    return this.voices.find((v) => want.test(v.name)) || this.voices[0];
  }

  say(kind, n, { prio = 1, delay = 0, ctx = {} } = {}) {
    const A = this.audio;
    if (!this.speech || !A || A.muted || typeof window === "undefined" || !window.speechSynthesis || !this.voices.length) return;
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
      if (now < this.speakUntil && prio <= this.speakPrio) return;
      if (now - P.st < 900) return;
      const syn = window.speechSynthesis;
      if (syn.speaking && prio > this.speakPrio) syn.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "hi-IN";
      const voice = this._pickVoice(P.gender);
      if (voice) u.voice = voice;
      u.pitch = Math.min(2, P.pitch);
      u.rate = Math.min(1.8, P.trate);
      u.volume = Math.max(0.12, Math.min(1, vol * A.volume * 1.3));
      this.speakPrio = prio;
      this.speakUntil = now + 500 + text.length * 80;
      P.st = now;
      this._mouth(n, text.length * 0.075, false);
      try { syn.speak(u); } catch { /* speech not available */ }
    };
    if (delay > 0) setTimeout(go, delay * 1000); else go();
  }

  shout(kind, n, prio = 2) { this.say(kind, n, { prio }); }
}
