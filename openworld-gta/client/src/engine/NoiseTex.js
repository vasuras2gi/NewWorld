// Two tiling noise textures shared by every procedural surface shader. Evaluating value noise in the shader costs four
// hashes per octave per pixel; one fetch here returns four independent signals, already filtered (mips = no shimmer).
//
//   tNz   r, g: smooth value noise, 32 cells per tile   b: 5-octave fbm, 8 base cells per tile   a: white noise per texel
//   tNzG  rg: gradient of tNz.r   ba: gradient of tNz.g   (0.5 = flat)
//
// GLSL: nz(p) = texture(tNz, p / 32.0), so p is in noise cells like a classic noise(p) call.
import * as THREE from "three";

const S = 512, CELLS = 32;
let tex = null;

function lattice(n, seed) {
  const a = new Float32Array(n * n);
  let s = seed >>> 0;
  for (let i = 0; i < a.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; a[i] = ((s >>> 8) & 0xffff) / 65535; }
  return a;
}

function field(n, seed) { // periodic smooth value noise with n x n cells, sampled S x S
  const L = lattice(n, seed), out = new Float32Array(S * S);
  const xi = new Int32Array(S), xf = new Float32Array(S);
  for (let i = 0; i < S; i++) { const p = ((i + 0.5) / S) * n, k = Math.floor(p), f = p - k; xi[i] = k % n; xf[i] = f * f * (3 - 2 * f); }
  for (let y = 0; y < S; y++) {
    const y0 = xi[y] * n, y1 = ((xi[y] + 1) % n) * n, fy = xf[y];
    for (let x = 0; x < S; x++) {
      const x0 = xi[x], x1 = (x0 + 1) % n, fx = xf[x];
      const a = L[y0 + x0] + (L[y0 + x1] - L[y0 + x0]) * fx, b = L[y1 + x0] + (L[y1 + x1] - L[y1 + x0]) * fx;
      out[y * S + x] = a + (b - a) * fy;
    }
  }
  return out;
}

export function noiseTextures() {
  if (tex) return tex;
  const r = field(CELLS, 11), g = field(CELLS, 97);
  const fbm = new Float32Array(S * S);
  let amp = 0.5;
  for (let o = 0; o < 5; o++) { const f = field(8 << o, 300 + o * 17); for (let i = 0; i < fbm.length; i++) fbm[i] += f[i] * amp; amp *= 0.5; }
  const w = lattice(S, 5);
  const d = new Uint8Array(S * S * 4), n = new Uint8Array(S * S * 4);
  const cell = S / CELLS; // texels per cell: gradient in units of 1 / cell
  const G = (f, x, y) => { const xa = (x + 1) & (S - 1), xb = (x - 1) & (S - 1), ya = (y + 1) & (S - 1), yb = (y - 1) & (S - 1); return [(f[y * S + xa] - f[y * S + xb]) * cell * 0.5, (f[ya * S + x] - f[yb * S + x]) * cell * 0.5]; };
  const enc = (v) => Math.max(0, Math.min(255, Math.round((v * 0.25 + 0.5) * 255)));
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, j = i * 4;
    d[j] = r[i] * 255; d[j + 1] = g[i] * 255; d[j + 2] = Math.min(255, (fbm[i] / 0.96875) * 255); d[j + 3] = w[i] * 255;
    const a = G(r, x, y), b = G(g, x, y);
    n[j] = enc(a[0]); n[j + 1] = enc(a[1]); n[j + 2] = enc(b[0]); n[j + 3] = enc(b[1]);
  }
  const mk = (data) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  };
  tex = { tNz: { value: mk(d) }, tNzG: { value: mk(n) } };
  return tex;
}

export const GLSL_NZ = `
uniform sampler2D tNz, tNzG;
vec4 nz(vec2 p) { return texture2D(tNz, p * 0.03125); }
vec4 nzGrad(vec2 p) { return (texture2D(tNzG, p * 0.03125) - 0.5) * 4.0; } // d/dx, d/dy of nz().r and of nz().g
`;
