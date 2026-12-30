// =====================================================================================
//  Faces: expressions and lips. An expression is seven numbers HumanBatch bends the real head with; lips are a small
//  track of [how open, how round] made from the words themselves and, when there is a recording, from its loudness.
//  smile (-1 corners down .. 1 up), brow (-1 down .. 1 up), slant (1 angry .. -1 sad), snarl (upper lip, nose),
//  round (1 "oo" .. -1 "ee"), jaw (0 .. 1 open), lids (-0.6 wide .. 1 shut)
// =====================================================================================
export const FACES = {
  khush: ["Khush", [0.95, 0.15, 0, 0, -0.2, 0, 0.12]],
  hasi: ["Zor se hasna", [1, 0.35, 0, 0.1, -0.3, 0.55, 0.4]],
  gussa: ["Gussa", [-0.5, -0.5, 1, 0.45, -0.1, 0.05, 0.16]],
  cheekh: ["Cheekhna", [-0.3, -0.3, 0.9, 0.9, -0.5, 1, 0.1]],
  dar: ["Dara hua", [-0.4, 1, -0.8, 0, -0.5, 0.3, -0.5]],
  dukh: ["Dukhi", [-0.9, 0.3, -1, 0, 0, 0, 0.35]],
  dard: ["Dard", [-0.55, -0.6, 0.5, 1, -0.7, 0.35, 0.75]],
  hairan: ["Hairan", [0, 1.2, -0.1, 0, 0.45, 0.5, -0.6]],
  nafrat: ["Nafrat", [-0.55, -0.2, 0.6, 1, 0, 0, 0.35]],
  shaq: ["Shaq", [-0.2, -0.35, 0.35, 0, 0.15, 0, 0.42]],
  band: ["Aankhein band", [0, 0, 0, 0, 0, 0, 1]],
};
export const FACE_LIST = Object.entries(FACES).map(([k, f]) => [k, f[0]]);
export const NEUTRAL = [0, 0, 0, 0, 0, 0, 0];

// ---------- lips ----------
const HZ = 24;
const VOWEL = { a: [0.75, -0.1], "ा": [1, 0], "आ": [1, 0], "अ": [0.65, 0], i: [0.28, -0.7], e: [0.42, -0.6], y: [0.25, -0.5], "ि": [0.26, -0.6], "ी": [0.26, -0.8], "इ": [0.26, -0.6], "ई": [0.26, -0.8], "े": [0.42, -0.6], "ै": [0.55, -0.5], "ए": [0.42, -0.6], "ऐ": [0.55, -0.5], o: [0.5, 0.8], u: [0.24, 1], "ो": [0.5, 0.85], "ौ": [0.6, 0.7], "ु": [0.22, 0.95], "ू": [0.22, 1], "उ": [0.22, 0.95], "ऊ": [0.22, 1], "ओ": [0.5, 0.85], "औ": [0.6, 0.7] };
const SHUT = /[mbpमबपभ]/, TEETH = /[fvwफव]/, INDIC = /[क-ह]/;

/** The words as mouth shapes, spread over sec seconds. env: loudness 0..1 at HZ, if there is a recording. */
export function lipTrack(text, sec, env = null) {
  const n = Math.max(2, Math.ceil(sec * HZ)), open = new Float32Array(n), round = new Float32Array(n), S = [], t = (text || "").toLowerCase();
  let sum = 0;
  const add = (j, r, w) => { S.push([j, r, w]); sum += w; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i], v = VOWEL[c];
    if (v) { if (t[i - 1] === c) S.length && (S[S.length - 1][2] += 0.6, sum += 0.6); else add(v[0], v[1], 1); } else if (/[,.!?;|…।]/.test(c)) add(0, 0, 2.2); else if (/\s/.test(c)) add(0.08, 0, 0.5);
    else if (/[\p{L}]/u.test(c)) { add(SHUT.test(c) ? 0 : TEETH.test(c) ? 0.07 : 0.2, 0, SHUT.test(c) ? 0.55 : 0.35); if (INDIC.test(c) && !VOWEL[t[i + 1]] && t[i + 1] !== "्" && /[क-ह]/.test(t[i + 1] || "")) add(0.55, 0, 0.7); }
  }
  if (!S.length) for (let i = 0; i < sec * 5; i++) add(i % 2 ? 0.12 : 0.6 + 0.3 * Math.sin(i * 2.3), Math.sin(i * 1.7) * 0.6, 1);
  sum = S.reduce((a, s) => a + s[2], 0);
  let k = 0, end = S[0][2];
  for (let i = 0; i < n; i++) {
    const at = (i / n) * sum;
    while (k < S.length - 1 && at > end) end += S[++k][2];
    const l = env ? Math.min(1, env[Math.min(env.length - 1, i)] * 1.5) : 0.85;
    open[i] = S[k][0] * l; round[i] = S[k][1] * Math.min(1, l * 1.6);
  }
  return { open, round, hz: HZ, sec, t: 0 };
}
/** Loudness of a piece of a recording, 0..1, at the rate lipTrack wants. shown: how long it lasts when played faster or slower. */
export function loudness(buf, from = 0, sec = buf.duration, shown = sec) {
  const d = buf.getChannelData(0), sr = buf.sampleRate, n = Math.max(2, Math.ceil(shown * HZ)), e = new Float32Array(n), w = (sec * sr) / n;
  let top = 0.02;
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.floor(from * sr + i * w), z = Math.min(d.length, j + w); j < z; j += 12) { s += d[j] * d[j]; c++; } e[i] = c ? Math.sqrt(s / c) : 0; top = Math.max(top, e[i]); }
  for (let i = 0; i < n; i++) e[i] = Math.pow(e[i] / top, 0.7);
  return e;
}
/** Where the lips are after dt more seconds; null when the sentence is over. */
const _o = [0, 0];
export function lipsAt(L, dt) {
  L.t += dt;
  if (L.t >= L.sec) return null;
  const f = Math.max(0, L.t) * L.hz, i = Math.min(L.open.length - 1, Math.floor(f)), j = Math.min(L.open.length - 1, i + 1), u = f - i;
  _o[0] = L.open[i] + (L.open[j] - L.open[i]) * u; _o[1] = L.round[i] + (L.round[j] - L.round[i]) * u;
  return _o;
}
