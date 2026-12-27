// Colour grading: one film look per time of day and weather, a slight tint per district, blended continuously.
// PostFX reads the result as uniforms, so a change of look never touches a shader.
//   lift  added in the shadows          mid   colour of the mid tones (1 = neutral, > 1 brighter)
//   gain  colour of the highlights      sat / con / exp   multipliers on GFX.look
//   leaf  greens towards olive 0..1     sky   blues deeper and less cyan 0..1     vig  vignette strength
import * as THREE from 'three';
import { getDistrict, ROAD_CONFIG } from '../world/Terrain';

const S = THREE.MathUtils.smoothstep;
const K = ['lift', 'mid', 'gain'], N = ['sat', 'con', 'exp', 'leaf', 'sky', 'vig'];

export const GRADES = {
  noon: { lift: [0.0, 0.0035, 0.0075], mid: [1.02, 1.0, 0.965], gain: [1.055, 1.0, 0.925], sat: 1.06, con: 1.5, exp: 1.04, leaf: 0.62, sky: 0.55, vig: 0.9 },
  golden: { lift: [0.003, 0.002, 0.009], mid: [1.07, 0.985, 0.93], gain: [1.15, 0.99, 0.79], sat: 1.12, con: 1.35, exp: 1.06, leaf: 0.75, sky: 0.3, vig: 1.15 },
  dawn: { lift: [0.003, 0.004, 0.014], mid: [1.03, 0.99, 1.0], gain: [1.08, 0.985, 0.92], sat: 1.0, con: 1.0, exp: 1.03, leaf: 0.5, sky: 0.3, vig: 1.0 },
  dusk: { lift: [0.002, 0.003, 0.011], mid: [0.985, 0.98, 1.045], gain: [1.05, 0.97, 1.0], sat: 1.06, con: 1.25, exp: 1.04, leaf: 0.4, sky: 0.35, vig: 1.2 },
  night: { lift: [0.0, 0.0025, 0.007], mid: [0.955, 0.995, 1.055], gain: [1.08, 1.0, 0.885], sat: 1.06, con: 1.55, exp: 1.02, leaf: 0.35, sky: 0.25, vig: 1.25 },
  storm: { lift: [0.002, 0.006, 0.008], mid: [0.965, 1.005, 1.01], gain: [0.985, 1.005, 0.985], sat: 0.78, con: 1.35, exp: 0.98, leaf: 0.7, sky: 0.2, vig: 1.25 },
  inside: { lift: [0.002, 0.002, 0.004], mid: [1.015, 1.0, 0.98], gain: [1.03, 1.0, 0.95], sat: 1.0, con: 1.15, exp: 1.0, leaf: 0.3, sky: 0, vig: 1.0 },
};
/** Place moods: multiplied on top [mid rgb, gain rgb, sat]. */
const MOODS = {
  cyberpunk: [[1.0, 0.975, 1.05], [1.03, 0.98, 1.05], 1.08],
  slums: [[1.03, 1.0, 0.95], [1.03, 1.0, 0.95], 0.96],
  desert: [[1.05, 1.0, 0.91], [1.05, 1.0, 0.92], 0.95],
  industrial: [[0.99, 1.005, 0.98], [1.0, 1.005, 0.97], 0.88],
  mountains: [[0.97, 1.0, 1.045], [0.99, 1.0, 1.02], 0.94],
  jungle: [[0.985, 1.02, 0.96], [1.01, 1.01, 0.95], 1.02],
  coast: [[1.0, 1.0, 1.01], [1.02, 1.0, 0.98], 1.06],
};
const NONE = [[1, 1, 1], [1, 1, 1], 1];

export class ColorGrade {
  constructor() {
    this.lift = new THREE.Vector3(); this.mid = new THREE.Vector3(1, 1, 1); this.gain = new THREE.Vector3(1, 1, 1);
    this.sat = 1; this.con = 1; this.exp = 1; this.leaf = 0; this.sky = 0; this.vig = 1;
    this._m = [1, 1, 1, 1, 1, 1, 1]; // current mood, eased while walking between districts
    this._in = 0;
    this._w = {};
    this.force = null; // name of a grade to look at it on its own (dev)
  }

  /** time 0..1 (0.5 = noon), weather = WeatherSystem state, pos = player. */
  update(dt, time, weather, pos, inside) {
    const h = Math.sin((time - 0.25) * Math.PI * 2), W = this._w, ease = 1 - Math.exp(-dt * 1.2);
    const wet = Math.min(1, S(weather?.skyDarken ?? 0, 0.2, 0.55) * 0.9 + (weather?.rain ?? 0) * 0.3);
    const night = 1 - S(h, -0.22, -0.02), high = S(h, 0.22, 0.62), low = Math.max(0, 1 - night - high), am = time < 0.5;
    const sun = S(h, -0.04, 0.12); // sun over the horizon: gold, before / after it: blue hour
    W.noon = high; W.night = night;
    W.dawn = am ? low * (1 - sun * 0.55) : 0; W.golden = low * sun * (am ? 0.55 : 1); W.dusk = am ? 0 : low * (1 - sun);
    const wetK = wet * (1 - night * 0.6);
    for (const k of ['noon', 'night', 'dawn', 'golden', 'dusk']) W[k] *= 1 - wetK;
    W.storm = wetK;
    this._in += ((inside ? 1 : 0) - this._in) * (1 - Math.exp(-dt * 4));
    for (const k in W) if (k !== 'inside') W[k] *= 1 - this._in;
    W.inside = this._in;
    if (this.force) for (const k in GRADES) W[k] = k === this.force ? 1 : 0;
    const M = (!inside && pos && MOODS[getDistrict(Math.floor(pos.x / ROAD_CONFIG.chunkSize), Math.floor(pos.z / ROAD_CONFIG.chunkSize))]) || NONE;
    for (let i = 0; i < 7; i++) this._m[i] += ((i < 3 ? M[0][i] : i < 6 ? M[1][i - 3] : M[2]) - this._m[i]) * ease;
    for (const v of K) this[v].set(0, 0, 0);
    for (const n of N) this[n] = 0;
    for (const k in GRADES) {
      const w = W[k] || 0, G = GRADES[k];
      if (w < 1e-4) continue;
      for (const v of K) { this[v].x += G[v][0] * w; this[v].y += G[v][1] * w; this[v].z += G[v][2] * w; }
      for (const n of N) this[n] += G[n] * w;
    }
    const m = this._m;
    this.mid.x *= m[0]; this.mid.y *= m[1]; this.mid.z *= m[2];
    this.gain.x *= m[3]; this.gain.y *= m[4]; this.gain.z *= m[5];
    this.sat *= m[6];
  }
}

export const GLSL_GRADE = /* glsl */ `
  uniform vec3 uLift, uMid, uGain;
  uniform vec3 uSel; // leaf, sky, vignette
  // display-linear colour in, graded colour out
  vec3 gradeFilm(vec3 c, float amt) {
    float mx = max(c.r, max(c.g, c.b)) + 1e-4, mn = min(c.r, min(c.g, c.b));
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // greens: from plastic green to dry olive
    float leaf = clamp((c.g - max(c.r, c.b)) / mx * 3.2, 0.0, 1.0) * uSel.x * amt;
    c = mix(c, vec3(max(c.r, c.g * 0.80), c.g * 0.90, c.b * 0.72), leaf);
    // sky and glass: from cyan to a deeper azure
    float sky = clamp((c.b - c.r) / mx * 1.9, 0.0, 1.0) * step(c.g, c.b) * uSel.y * amt;
    c = mix(c, c * vec3(0.82, 0.90, 1.0), sky);
    // skin keeps its own colour: orange hues, neither grey nor neon
    float s = (mx - mn) / mx, hue = clamp((c.g - mn) / max(c.r - mn, 1e-4), 0.0, 1.0);
    float skin = step(c.g, c.r) * step(c.b, c.g) * smoothstep(0.15, 0.3, s) * (1.0 - smoothstep(0.65, 0.85, s)) * (1.0 - smoothstep(0.12, 0.35, abs(hue - 0.42)));
    vec3 g = c * mix(vec3(1.0), uGain, smoothstep(0.02, 0.75, l));            // highlights
    g = pow(max(g, vec3(0.0)), 1.0 / mix(vec3(1.0), uMid, 1.0 - 0.5 * l));     // mid tones
    g += uLift * (1.0 - smoothstep(0.0, 0.35, l));                            // shadows
    return mix(c, g, amt * (1.0 - 0.45 * skin));
  }
`;
