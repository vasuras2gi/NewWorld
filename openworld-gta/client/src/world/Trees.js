// Trees, palms and shrubs: grown once at start (branches as tubes, foliage as cards of painted leaves), three levels of detail,
// all drawn by one BatchedMesh. A chunk only keeps a list of instance ids. ChunkManager.plant() hands the instances over.
import * as THREE from 'three';
import { chainCompile, GFX } from '../engine/GfxShared';
import { FAR_LAYER } from '../engine/ShaderPatch.js';

const SIZE = 1024;
// tiles of the leaf texture [x, y, w, h] in pixels; a card's stem is at the bottom edge of its tile
const TILE = {
  leaf: [0, 0, 512, 512], broad: [512, 0, 512, 512], pine: [0, 512, 512, 256], feather: [512, 512, 256, 256], flower: [768, 512, 256, 256],
  frond: [0, 776, 1024, 184], solid: [0, 976, 1024, 48],
};

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// ---------------------------------------------------------------------------------------------------- painted leaves
function paint() {
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true }), R = rng(4711);
  g.lineCap = 'round';
  const green = (h0, h1, l0, l1, s = 33) => { const l = l0 + R() * (l1 - l0); return [h0 + R() * (h1 - h0), s * (0.8 + R() * 0.4), l]; };
  const css = ([h, s, l], dl = 0) => `hsl(${h | 0},${s | 0}%,${Math.max(3, l + dl) | 0}%)`;
  const leaf = (x, y, len, wid, a, col, heart = 0) => {
    g.save(); g.translate(x, y); g.rotate(a);
    const G = g.createLinearGradient(0, -wid, 0, wid); G.addColorStop(0, css(col, 5)); G.addColorStop(0.49, css(col, 1)); G.addColorStop(0.51, css(col, -4)); G.addColorStop(1, css(col, -1));
    g.fillStyle = G; g.beginPath(); g.moveTo(0, 0);
    g.bezierCurveTo(len * (0.10 - heart * 0.18), -wid * 1.25, len * 0.62, -wid * 1.05, len, 0);
    g.bezierCurveTo(len * 0.62, wid * 1.05, len * (0.10 - heart * 0.18), wid * 1.25, 0, 0); g.fill();
    g.strokeStyle = css(col, 13); g.lineWidth = Math.max(0.8, wid * 0.09); g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.92, 0); g.stroke();
    if (wid > 9) { g.lineWidth = 0.7; g.globalAlpha = 0.5; for (let i = 1; i < 6; i++) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(len * i * 0.14, 0); g.lineTo(len * (i * 0.14 + 0.12), s * wid * 0.62); g.stroke(); } }
    g.restore();
  };
  const clip = ([x, y, w, h], f) => { g.save(); g.beginPath(); g.rect(x + 3, y + 3, w - 6, h - 6); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
  const twig = (x0, y0, a, len, w, each, n = 8) => { // a bending twig that calls each(x, y, angle, t)
    let x = x0, y = y0, b = a; const da = (R() - 0.5) * 0.10; g.strokeStyle = '#4a3a26'; const P = [];
    for (let i = 1; i <= n; i++) { b += da; const nx = x + (Math.cos(b) * len) / n, ny = y + (Math.sin(b) * len) / n; g.lineWidth = w * (1 - (i / n) * 0.7); g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); x = nx; y = ny; P.push([x, y, b, i / n]); }
    for (const p of P) each(...p);
  };
  // dark leaves behind first, bright ones on top: the card has depth of its own
  const sprig = (t, spec) => clip(t, (w, h) => {
    for (let layer = 0; layer < 3; layer++) twig(w / 2 + (layer - 1) * 14, h - 2, -Math.PI / 2 + (R() - 0.5) * 0.12, h * 0.68, 6, (x, y, a, q) => {
      for (const s of [-1, 1]) twig(x, y, a + s * (0.95 - q * 0.45 + R() * 0.25), h * (0.20 + 0.20 * Math.sin(Math.PI * Math.min(1, q * 1.05))) * (0.75 + R() * 0.45), 2.6, (u, v, b, k) => {
        for (const z of [-1, 1]) leaf(u, v, spec.len * (0.75 + R() * 0.5), spec.wid * (0.8 + R() * 0.4), b + z * (0.55 + R() * 0.5), green(spec.h0, spec.h1, 13 + layer * 7, 22 + layer * 9), spec.heart);
        if (k === 1) leaf(u, v, spec.len, spec.wid, b, green(spec.h0, spec.h1, 16 + layer * 7, 24 + layer * 9), spec.heart);
      }, spec.n);
    }, spec.m);
  });
  sprig(TILE.leaf, { len: 34, wid: 9, h0: 78, h1: 104, n: 5, m: 7, heart: 0 });
  sprig(TILE.broad, { len: 54, wid: 20, h0: 84, h1: 112, n: 3, m: 5, heart: 0.7 });
  clip(TILE.pine, (w, h) => {
    const needles = (x, y, a, dark) => { for (let i = 0; i < 9; i++) { const b = a + (R() - 0.5) * 2.1, l = 15 + R() * 15; g.strokeStyle = css(green(112, 150, 10 + dark, 20 + dark, 30)); g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke(); } };
    for (let layer = 0; layer < 3; layer++) twig(w / 2, h - 2, -Math.PI / 2, h * 0.80, 5, (x, y, a, q) => { for (const s of [-1, 1]) twig(x, y, a + s * (1.32 - q * 0.45), w * 0.40 * (1.05 - q * 0.85) * (0.7 + R() * 0.45), 2.2, (u, v, b) => needles(u, v, b, layer * 6), 11); needles(x, y, a, layer * 6); }, 10);
  });
  const feather = (w, h, layer) => twig(w / 2, h - 2, -Math.PI / 2 + (R() - 0.5) * 0.3, h * 0.68, 3, (x, y, a, q) => { for (const s of [-1, 1]) twig(x, y, a + s * (1.0 - q * 0.3), h * 0.36 * (1.1 - q * 0.6), 1.4, (u, v, b) => { for (const z of [-1, 1]) leaf(u, v, 12, 3.2, b + z * 1.1, green(76, 100, 18 + layer * 7, 28 + layer * 8)); }, 9); }, 6);
  clip(TILE.feather, (w, h) => { for (let l = 0; l < 3; l++) feather(w, h, l); });
  clip(TILE.flower, (w, h) => {
    feather(w, h, 0); feather(w, h, 1);
    for (let i = 0; i < 120; i++) { const r = Math.sqrt(R()) * w * 0.40, a = R() * 6.283, x = w / 2 + Math.cos(a) * r, y = h * 0.45 + Math.sin(a) * r * 0.95; for (let k = 0; k < 5; k++) { g.fillStyle = `hsl(${6 + R() * 16},${78 + R() * 12}%,${34 + R() * 20}%)`; g.beginPath(); g.ellipse(x + Math.cos(k * 1.257) * 5, y + Math.sin(k * 1.257) * 5, 6, 3.6, k * 1.257, 0, 6.283); g.fill(); } }
  });
  clip(TILE.frond, (w, h) => {
    for (let layer = 0; layer < 2; layer++) for (let i = 0; i < 84; i++) for (const s of [-1, 1]) {
      const t = (i + R() * 0.6) / 84, x = 10 + t * (w - 70), l = h * 0.62 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) ** 0.6 * (0.85 + R() * 0.2), a = s * (1.02 - t * 0.55 + (R() - 0.5) * 0.16);
      leaf(x, h / 2, l, 4.4, a, green(74, 98, 17 + layer * 8, 27 + layer * 9, 36));
    }
    g.strokeStyle = '#7f8748'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w * 0.6, h / 2); g.stroke(); g.lineWidth = 3.5; g.beginPath(); g.moveTo(w * 0.6, h / 2); g.lineTo(w - 40, h / 2); g.stroke();
  });
  { const [x, y, w, h] = TILE.solid; g.fillStyle = '#fff'; g.fillRect(x, y, w, h); }
  // colour under the transparent pixels = the tile's mean, otherwise the smaller mip levels get dark fringes
  const img = g.getImageData(0, 0, SIZE, SIZE), d = img.data;
  for (const k in TILE) {
    const [x, y, w, h] = TILE[k]; let r = 0, gg = 0, b = 0, n = 0;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const o = (j * SIZE + i) * 4; if (d[o + 3] > 128) { r += d[o]; gg += d[o + 1]; b += d[o + 2]; n++; } }
    r /= n || 1; gg /= n || 1; b /= n || 1;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const o = (j * SIZE + i) * 4; if (d[o + 3] < 40) { d[o] = r; d[o + 1] = gg; d[o + 2] = b; } }
  }
  const t = new THREE.DataTexture(new Uint8Array(d.buffer), SIZE, SIZE, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------------------------------------------- growing
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
class Grower {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.a = []; this.i = []; }
  vert(p, n, u, v, c, kind, flutter) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(u / SIZE, v / SIZE); this.c.push(c[0], c[1], c[2]); this.a.push(kind, flutter); return this.p.length / 3 - 1; }
  /** Bark tube through points [x, y, z, radius]. */
  tube(P, seg, col) {
    const [tx, ty, tw, th] = TILE.solid, row = [], U = V(), W = V(), T = V(), n = V(), q = V();
    for (let i = 0; i < P.length; i++) {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (!i) U.set(Math.abs(T.y) > 0.9 ? 1 : 0, Math.abs(T.y) > 0.9 ? 0 : 1, 0);
      U.addScaledVector(T, -U.dot(T)).normalize(); W.crossVectors(T, U); row.push(this.p.length / 3);
      for (let k = 0; k <= seg; k++) { const f = (k / seg) * Math.PI * 2; n.copy(U).multiplyScalar(Math.cos(f)).addScaledVector(W, Math.sin(f)); q.set(P[i][0], P[i][1], P[i][2]).addScaledVector(n, P[i][3]); this.vert(q, n, tx + tw / 2, ty + th / 2, P[i][4] || col, 0, 0); }
    }
    for (let i = 1; i < P.length; i++) for (let k = 0; k < seg; k++) { const a = row[i - 1] + k, b = row[i] + k; this.i.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  /** One leaf card: stem at p, growing along d, s = its sideways direction. shade(q, n) returns the brightness there. */
  card(tile, p, d, s, w, h, norm, tint, flutter = 1) {
    const [tx, ty, tw, th] = TILE[tile], q = V(), n = V(), id = [];
    for (const [a, b] of [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]]) { q.copy(p).addScaledVector(s, a * w).addScaledVector(d, b * h); const k = norm(q, n); id.push(this.vert(q, n, tx + (a + 0.5) * tw, ty + (1 - b) * th, [tint[0] * k, tint[1] * k, tint[2] * k], 1, flutter * (0.3 + 0.7 * b))); }
    this.i.push(id[0], id[1], id[2], id[0], id[2], id[3]);
  }
  build() {
    const g = new THREE.BufferGeometry(), F = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
    g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('uv', F(this.u, 2)); g.setAttribute('color', F(this.c, 3)); g.setAttribute('aT', F(this.a, 2)); g.setIndex(this.i); return g;
  }
}
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const S01 = THREE.MathUtils.smoothstep;

/** Leaf cards on the surface of a cloud of lumps [x, y, z, r]; soft light from the shape of the whole crown. */
function foliage(G, R, lumps, o, lod) {
  const total = lumps.reduce((s, l) => s + l[3] * l[3], 0), N = Math.round(o.cards * [1, 0.36, 0.12][lod]), size = o.size * [1, 1.55, 2.5][lod];
  const box = new THREE.Box3(); for (const l of lumps) { box.expandByPoint(V(l[0] - l[3], l[1] - l[3], l[2] - l[3])); box.expandByPoint(V(l[0] + l[3], l[1] + l[3], l[2] + l[3])); }
  const C = box.getCenter(V()), H = box.getSize(V()).multiplyScalar(0.5), low = C.clone(); low.y -= H.y * 0.45;
  const d = V(), s = V(), p = V(), dir = V(), e = V();
  for (const l of lumps) {
    const n = Math.max(lod === 2 ? 2 : 3, Math.round((N * l[3] * l[3]) / total)), c = V(l[0], l[1], l[2]), off = R() * 6.283;
    const norm = (q, out) => {
      out.copy(q).sub(c).normalize().multiplyScalar(0.75); e.copy(q).sub(low).normalize(); out.add(e); out.y += 0.18; out.normalize();
      const r = Math.hypot((q.x - C.x) / H.x, (q.y - C.y) / H.y, (q.z - C.z) / H.z), up = (q.y - box.min.y) / (2 * H.y), own = q.distanceTo(c) / l[3];
      return (0.42 + 0.58 * S01(r, 0.3, 0.95)) * (0.62 + 0.46 * up) * (0.66 + 0.40 * S01(own, 0.3, 1.05));
    };
    for (let i = 0; i < n; i++) {
      const y = 1 - ((i + 0.5) / n) * (o.under ?? 1.75), rr = Math.sqrt(Math.max(0, 1 - y * y)), a = off + i * 2.39996; d.set(Math.cos(a) * rr, y, Math.sin(a) * rr);
      dir.copy(d).multiplyScalar(0.62).add(V((R() - 0.5) * 1.3, (R() - 0.5) * 0.9 + o.lift, (R() - 0.5) * 1.3)).normalize();
      s.set(R() - 0.5, (R() - 0.5) * 0.7, R() - 0.5).addScaledVector(d, -0.6 * (R() - 0.5)); s.addScaledVector(dir, -s.dot(dir)).normalize();
      const w = size * (0.8 + R() * 0.4), k = l[3] * (0.62 + R() * 0.34); p.copy(c).addScaledVector(d, k).addScaledVector(dir, -w * 0.5);
      const t = 0.88 + R() * 0.24, warm = (R() - 0.5) * 0.12, tile = o.flower && d.y > -0.1 && R() < o.flower ? 'flower' : o.tile;
      G.card(tile, p, dir, s, w * (o.wide || 1), w, norm, [t * (1 + warm), t, t * (1 - warm)]);
    }
  }
}
const bend = (a, b, r0, r1, n, sag, R) => { const P = []; for (let i = 0; i <= n; i++) { const t = i / n, w = Math.sin(Math.PI * t); P.push([a[0] + (b[0] - a[0]) * t + w * (R() - 0.5) * sag, a[1] + (b[1] - a[1]) * t - w * sag * 0.6, a[2] + (b[2] - a[2]) * t + w * (R() - 0.5) * sag, r0 + (r1 - r0) * t]); } return P; };

function broadleaf(seed, o) {
  return [0, 1, 2].map((lod) => {
    const R = rng(seed), G = new Grower(), bark = lin(o.bark), seg = [9, 6, 4][lod], top = [(R() - 0.5) * 0.3, o.trunk, (R() - 0.5) * 0.3], r = o.r;
    const mid = [(R() - 0.5) * 0.2, o.trunk * 0.5, (R() - 0.5) * 0.2];
    G.tube([[0, -0.3, 0, r * 1.9], [0, 0.12, 0, r * 1.45], [mid[0] * 0.4, 0.55, mid[2] * 0.4, r * 1.06], [mid[0], mid[1], mid[2], r * 0.92], [top[0], top[1], top[2], r * 0.80]], seg, bark);
    const lumps = [];
    for (let i = 0; i < o.limbs; i++) {
      const a = i * 2.39996 + R() * 0.5, t = (i + 0.6) / o.limbs, el = o.flat ? 0.5 + R() * 0.2 : 0.35 + t * 0.95, L = o.reach * (0.8 + R() * 0.35) * (o.flat ? 1 : 1.12 - t * 0.25);
      const e = [top[0] + Math.cos(a) * Math.cos(el) * L, top[1] + Math.sin(el) * L * (o.tall || 1), top[2] + Math.sin(a) * Math.cos(el) * L], y0 = o.trunk * (0.80 + 0.2 * t), s = [top[0] * (y0 / o.trunk), y0, top[2] * (y0 / o.trunk)];
      if (lod < 2) G.tube(bend(s, e, r * 0.52, r * 0.14, lod ? 2 : 5, 0.34, rng(seed * 97 + i)), [6, 4][lod], bark);
      lumps.push([e[0], e[1] + 0.12, e[2], o.lump * (0.85 + R() * 0.35)]);
      for (let k = 0; k < 2; k++) { const b = a + (k ? 0.75 : -0.75) + (R() - 0.5) * 0.4, l2 = L * (0.62 + R() * 0.2), f = [top[0] + Math.cos(b) * l2 * Math.cos(el) * 1.05, e[1] - L * 0.10 + (R() - 0.35) * 0.5, top[2] + Math.sin(b) * l2 * Math.cos(el) * 1.05]; const m = [(s[0] + e[0]) / 2, (s[1] + e[1]) / 2 - 0.1, (s[2] + e[2]) / 2]; if (!lod) G.tube(bend(m, f, r * 0.22, r * 0.07, 3, 0.2, rng(seed * 89 + i * 2 + k)), 5, bark); lumps.push([f[0], f[1], f[2], o.lump * (0.62 + R() * 0.3)]); }
    }
    lumps.push([top[0], top[1] + o.reach * (o.flat ? 0.62 : 0.95) * (o.tall || 1), top[2], o.lump * 1.05]);
    foliage(G, R, lumps, o, lod); return G.build();
  });
}
function pine(seed, o) {
  return [0, 1, 2].map((lod) => {
    const R = rng(seed), G = new Grower(), bark = lin(o.bark), H = o.h, P = []; for (let i = 0; i <= 5; i++) { const t = i / 5; P.push([(R() - 0.5) * 0.06 * t, t * H - (i ? 0 : 0.3), (R() - 0.5) * 0.06 * t, o.r * (i ? 1 - t * 0.92 : 1.6)]); }
    G.tube(P, [8, 5, 4][lod], bark);
    const rows = [18, 11, 9][lod], per = [7, 6, 5][lod], y0 = 1.25, d = V(), s = V(), p = V();
    for (let j = 0; j < rows; j++) for (let i = 0; i < per; i++) {
      const t = (j + (i / per) * 0.8) / rows, a = i * (6.2832 / per) + j * 1.13 + R() * 0.35, L = (o.w * (1 - t) ** 0.85 + 0.28) * (0.84 + R() * 0.3), y = y0 + (H - y0 + 0.1) * t, droop = 0.05 - 0.42 * (1 - t) + (R() - 0.5) * 0.16;
      d.set(Math.cos(a), droop, Math.sin(a)).normalize(); p.set(0, y, 0);
      const norm = (q, out) => { const r = Math.hypot(q.x, q.z); out.set(q.x / (r + 0.3), 0.62, q.z / (r + 0.3)).normalize(); return (0.36 + 0.64 * S01(r / (L + 0.01), 0.1, 0.95)) * (0.72 + 0.34 * t); };
      const k = 0.88 + R() * 0.24, roll = (R() - 0.5) * 0.7, w = L * [1.05, 1.35, 1.7][lod];
      for (const e of lod < 2 ? [roll, roll + 1.25] : [roll]) { s.set(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(Math.cos(e)); s.y += Math.sin(e); s.addScaledVector(d, -s.dot(d)).normalize(); G.card('pine', p, d, s, w, L * 1.12, norm, [k, k, k], 0.6); }
    }
    return G.build();
  });
}
function palm(seed, o) {
  return [0, 1, 2].map((lod) => {
    const R = rng(seed), G = new Grower(), A = lin(0x8a7355), B = lin(0x5d4a34), n = [26, 9, 4][lod], P = [], lean = o.lean, H = o.h, X = (t) => lean * t * t;
    for (let i = 0; i <= n; i++) { const t = i / n, ring = lod ? 0 : i % 2; P.push([X(t), t * H - (i ? 0 : 0.3), 0, (0.2 - 0.075 * t + (i ? 0 : 0.10)) * (ring ? 1.07 : 0.97), ring ? A : B]); }
    G.tube(P, [9, 6, 4][lod], A);
    const T = V(X(1), H + 0.05, 0), fr = [22, 14, 9][lod], sg = [7, 4, 2][lod], [tx, ty, tw, th] = TILE.frond;
    if (!lod) for (let i = 0; i < 6; i++) { const a = i * 1.05, r = 0.21, c = [T.x + Math.cos(a) * r, T.y - 0.24 - (i % 2) * 0.1, Math.sin(a) * r]; G.tube([[c[0], c[1] + 0.12, c[2], 0.01], [c[0], c[1] + 0.08, c[2], 0.085], [c[0], c[1], c[2], 0.11], [c[0], c[1] - 0.09, c[2], 0.08], [c[0], c[1] - 0.13, c[2], 0.01]], 7, lin(i % 3 ? 0x6b6a2a : 0x5a3c1c)); }
    for (let i = 0; i < fr; i++) {
      const t = i / fr, a = i * 2.39996 + R() * 0.3, el = 1.15 - t * 1.55 + (R() - 0.5) * 0.15, L = 2.75 * (0.86 + R() * 0.25) * (t > 0.92 ? 0.8 : 1), dead = t > 0.9, tint = dead ? [1.9, 1.1, 0.75] : [0.92 + R() * 0.2, 0.92 + R() * 0.2, 0.9];
      const ca = Math.cos(a), sa = Math.sin(a), w = (lod === 2 ? 1.0 : 0.86) * (0.9 + R() * 0.2); let x = 0, y = 0, prev = null;
      for (let k = 0; k <= sg; k++) {
        const u = k / sg, e = el - u * u * 1.35 - u * 0.25, cx = T.x + ca * x, cz = sa * x, cy = T.y + y, row = [];
        for (const q of [-1, 0, 1]) { const up = V(-ca * Math.sin(e), Math.cos(e), -sa * Math.sin(e)), side = V(-sa, 0, ca), fold = q ? 0.36 : 0, pt = V(cx, cy, cz).addScaledVector(side, q * w * 0.5 * Math.cos(fold)).addScaledVector(up, -Math.abs(q) * w * 0.5 * Math.sin(fold)), nn = up.clone().addScaledVector(side, q * 0.45).normalize(); if (nn.y < 0.1) nn.y = 0.1; const sh = (0.55 + 0.45 * u) * (dead ? 0.8 : 0.82 + 0.25 * (1 - t)); row.push(G.vert(pt, nn.normalize(), tx + 2 + u * (tw - 6), ty + th / 2 + q * (th / 2 - 3), tint.map((c) => c * sh), 1, 0.4 + u)); }
        if (prev) for (const j of [0, 1]) G.i.push(prev[j], row[j], prev[j + 1], prev[j + 1], row[j], row[j + 1]);
        prev = row; x += (Math.cos(e) * L) / sg; y += (Math.sin(e) * L) / sg;
      }
    }
    return G.build();
  });
}
function shrub(seed, r, o) { return [0, 1, 2].map((lod) => { const R = rng(seed), G = new Grower(), L = [[0, r * 0.12, 0, r * 0.66]]; for (let i = 0; i < 6; i++) { const a = i * 1.047 + R(); L.push([Math.cos(a) * r * 0.46, r * (R() * 0.5 - 0.22), Math.sin(a) * r * 0.46, r * (0.42 + R() * 0.16)]); } foliage(G, R, L, o, lod); return G.build(); }); }

const KINDS = {
  neem: () => broadleaf(11, { trunk: 2.5, r: 0.19, limbs: 6, reach: 2.0, lump: 1.02, cards: 300, size: 0.98, tile: 'leaf', lift: 0.1, bark: 0x5e5042, tall: 1.05 }),
  neem2: () => broadleaf(29, { trunk: 2.7, r: 0.17, limbs: 5, reach: 1.85, lump: 1.0, cards: 260, size: 0.98, tile: 'leaf', lift: 0.05, bark: 0x665848, tall: 1.3 }),
  peepal: () => broadleaf(37, { trunk: 2.3, r: 0.25, limbs: 6, reach: 2.25, lump: 1.08, cards: 290, size: 1.08, tile: 'broad', lift: -0.05, bark: 0x7a7064, tall: 1.05 }),
  gulmohar: () => broadleaf(53, { trunk: 2.6, r: 0.18, limbs: 7, reach: 2.6, lump: 0.86, cards: 330, size: 0.92, tile: 'feather', flower: 0.42, lift: 0.15, flat: 1, bark: 0x6f665b, tall: 0.95 }),
  pine: () => pine(7, { h: 8.2, w: 2.05, r: 0.17, bark: 0x4d3a2c }), pine2: () => pine(19, { h: 9.6, w: 1.75, r: 0.18, bark: 0x54402f }),
  palm: () => palm(5, { h: 6.2, lean: 0.9 }), palm2: () => palm(23, { h: 7.2, lean: 0.35 }),
  jungle: () => broadleaf(71, { trunk: 7.2, r: 0.3, limbs: 7, reach: 3.3, lump: 1.55, cards: 380, size: 1.5, tile: 'broad', lift: 0.0, flat: 1, bark: 0x5b4632, tall: 0.9 }),
  bush: () => shrub(3, 0.72, { cards: 70, size: 0.52, tile: 'leaf', lift: 0.25, under: 1.35 }), clump: () => shrub(13, 1.25, { cards: 120, size: 0.98, tile: 'broad', lift: 0.05 }),
};

function treeMaterial() {
  const m = new THREE.MeshStandardMaterial({ map: paint(), vertexColors: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, envMapIntensity: 0.7 });
  return chainCompile(m, 'trees2', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aT; varying vec3 vTW; varying vec2 vKS; uniform float uGTime, uGWind;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvKS = vec2(aT.x, clamp(1.0 - vColor.a, 0.0, 1.0)); vColor.a = 1.0; if (aT.x < 0.5) vColor.rgb = color;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 o = vec3(batchingMatrix[3].xyz); float ph = o.x * 0.31 + o.z * 0.27, g = 0.35 + uGWind;
        float sway = (sin(uGTime * 0.9 + ph) + 0.5 * sin(uGTime * 2.1 + ph * 1.7)) * g * 0.0032 * position.y * position.y;
        transformed.xz += vec2(sway, sway * 0.6);
        vec3 f = vec3(sin(uGTime * 2.7 + position.x * 3.1 + ph), sin(uGTime * 3.3 + position.z * 2.7), cos(uGTime * 2.3 + position.y * 2.9 + ph));
        transformed += f * aT.y * g * 0.028;
        vTW = (batchingMatrix * vec4(transformed, 1.0)).xyz;
      }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTW; varying vec2 vKS;')
      .replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, vMapUv, -0.9);') // single leaves instead of a smear
      .replace('#include <alphatest_fragment>', `float bkH = 0.0;
        {
          float dc = distance(vTW, cameraPosition);
          // smaller mip levels thin the leaves out: lower the threshold with distance, and keep the edge one pixel wide
          diffuseColor.a = clamp((diffuseColor.a - mix(0.42, 0.20, smoothstep(12.0, 80.0, dc))) / max(fwidth(diffuseColor.a), 1e-3) + 0.5, 0.0, 1.0);
          if (vKS.x < 0.5) {
            diffuseColor.a = 1.0;
            vec2 q = vec2((vTW.x + vTW.z) * 9.0 + gNoise(vTW.xz * 4.0) * 1.5, vTW.y * 1.6);
            float ridge = gNoise(q) * 0.6 + gNoise(q * 2.7 + 4.0) * 0.4, crack = smoothstep(0.36, 0.16, gNoise(vec2(q.x * 1.5, q.y * 0.5 + 7.0)));
            float k = 1.0 - smoothstep(20.0, 60.0, dc); bkH = (ridge - crack * 0.4) * k;
            diffuseColor.rgb *= mix(0.85, (0.62 + 0.62 * ridge) * (1.0 - 0.42 * crack), k);
          } else {
            float lf = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); // gaps between the leaves are dark, their faces are not
            diffuseColor.rgb *= mix(vec3(0.74, 0.84, 0.72), vec3(1.02, 0.94, 0.80), gNoise(vTW.xz * 0.21 + vTW.y * 0.13)) * mix(0.55, 1.10, smoothstep(0.01, 0.085, lf));
          }
        }
        #include <alphatest_fragment>`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = normalize(vNormal); // the crown's shape lights the cards, whichever side is seen
        if (vKS.x < 0.5) normal = gBump(-vViewPosition, normal, bkH * 0.05, 1.0);
        float snow = vKS.y * smoothstep(0.42, 0.80, (vec4(normal, 0.0) * viewMatrix).y * 0.75 + gNoise(vTW.xz * 3.1 + vTW.y * 2.3) * 0.55 - 0.08);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.83, 0.90), snow * (vKS.x < 0.5 ? 0.35 : 0.92));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vKS.x > 0.5) { // sunlight through the leaves
          float back = pow(max(dot(-normalize(vViewPosition), uGSunV), 0.0), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.2, 0.5) * uGSunCol * (uGSunI * uGDay * (0.04 + 0.62 * back) * (1.0 - snow));
        }`);
  });
}

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Vector4(), _e = new THREE.Euler();
export class TreeBatch {
  constructor(scene) {
    this.scene = scene; this.kinds = {}; let v = 0, i = 0; const all = {};
    for (const k in KINDS) { all[k] = KINDS[k](); for (const g of all[k]) { v += g.attributes.position.count; i += g.index.count; } }
    this.mat = treeMaterial(); this.cap = 1536;
    const b = (this.mesh = new THREE.BatchedMesh(this.cap, v, i, this.mat));
    for (const k in all) this.kinds[k] = all[k].map((g) => { const id = b.addGeometry(g); g.dispose(); return id; });
    b.name = 'trees'; b.sortObjects = false; b.perObjectFrustumCulled = true; b.frustumCulled = false; b.castShadow = b.receiveShadow = true; b.matrixAutoUpdate = false; b.layers.enable(FAR_LAYER);
    scene.add(b); this.byKey = new Map(); this.items = []; this.at = 0; this.tris = i / 3;
  }
  /** list: { kind, x, y, z (world), ry, s: number | [x, y, z], tint: [r, g, b], snow } */
  add(key, list) {
    let L = this.byKey.get(key); if (!L) this.byKey.set(key, (L = []));
    for (const t of list) {
      if (this.items.length >= this.cap) this.mesh.setInstanceCount((this.cap = Math.round(this.cap * 1.5)));
      const G = this.kinds[t.kind], id = this.mesh.addInstance(G[2]), s = Array.isArray(t.s) ? t.s : [t.s, t.s, t.s], c = t.tint || [1, 1, 1];
      this.mesh.setMatrixAt(id, _m.compose(_p.set(t.x, t.y, t.z), _q.setFromEuler(_e.set(0, t.ry || 0, 0)), _s.set(...s)));
      this.mesh.setColorAt(id, _c.set(c[0], c[1], c[2], 1 - (t.snow || 0)));
      const it = { id, G, x: t.x, y: t.y, z: t.z, s: Math.max(...s) * (t.kind === 'bush' ? 0.45 : t.kind === 'clump' ? 0.8 : 1), far: t.kind === 'bush' ? 85 : t.kind === 'clump' ? 90 + 50 * Math.max(...s) : 300, lod: 2, on: true, n: this.items.length };
      this.items.push(it); L.push(it);
    }
  }
  remove(key) {
    const L = this.byKey.get(key); if (!L) return; this.byKey.delete(key);
    for (const it of L) { this.mesh.deleteInstance(it.id); const last = this.items.pop(); if (last !== it) { this.items[it.n] = last; last.n = it.n; } }
  }
  /** A quarter of the trees per frame choose their level of detail. */
  /** Takes away whatever stands inside a rectangle. */
  clear(r) {
    for (const L of this.byKey.values()) for (let i = L.length - 1; i >= 0; i--) {
      const it = L[i];
      if (it.x < r.minX || it.x > r.maxX || it.z < r.minZ || it.z > r.maxZ) continue;
      this.mesh.deleteInstance(it.id); const last = this.items.pop(); if (last !== it) { this.items[it.n] = last; last.n = it.n; }
      L.splice(i, 1);
    }
  }
  update(cam) {
    const I = this.items, n = Math.ceil(I.length / 4), k = (GFX.quality >= 2 ? 1 : GFX.quality === 1 ? 0.7 : 0.45) * GFX.detail;
    for (let j = 0; j < n; j++) {
      const t = I[(this.at = (this.at + 1) % I.length)], h = t.lod;
      const dx = t.x - cam.x, dy = t.y - cam.y, dz = t.z - cam.z;
      const d2 = dx*dx + dy*dy + dz*dz, scale = t.s * k, far = t.far * k;
      const near = scale * (h === 0 ? 20 : 17), mid = scale * (h <= 1 ? 54 : 48);
      const l = d2 < near*near ? 0 : d2 < mid*mid ? 1 : 2, on = d2 < far*far;
      if (l !== h) { t.lod = l; this.mesh.setGeometryIdAt(t.id, t.G[l]); }
      if (on !== t.on) { t.on = on; this.mesh.setVisibleAt(t.id, on); }
    }
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); this.mat.map.dispose(); this.mat.dispose(); }
}
