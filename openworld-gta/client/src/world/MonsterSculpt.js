// =====================================================================================
//  MonsterSculpt — models creatures from muscles instead of boxes.
//  Flesh is a sum of capsules / ellipsoids hung on the bones, melted together and turned into ONE skinned skin
//  (surface nets), so shoulders, elbows and knees bend instead of showing separate blocks. Horns, claws, plates and cloth are
//  added to the same mesh: a whole monster is a single draw call. aK = (material kind, wear / sway).
// =====================================================================================
import * as THREE from 'three';
import { chainCompile } from '../engine/GfxShared';

export const SKIN = 0, HORN = 1, STEEL = 2, CLOTH = 3, ROCK = 4, GLOW = 5;
const V = THREE.Vector3, M4 = THREE.Matrix4, _v = new V(), _n = new V(), _m = new M4(), _e = new THREE.Euler(), _q = new THREE.Quaternion(), ONE = new V(1, 1, 1);
const v3 = (a) => new V(a[0], a[1], a[2]);

export class Sculpt {
  /** bones: { name: Object3D } already in the pose the body is modelled in; lod 0 near, 1 far. */
  constructor(bones, lod) {
    this.names = Object.keys(bones); this.at = {}; this.lod = lod; this.groups = []; this.P = []; this.N = []; this.C = []; this.K = []; this.SI = []; this.SW = []; this.I = [];
    this.names.forEach((n, i) => (this.at[n] = { m: bones[n].matrixWorld.clone(), i })); this.group(0.03, 0.03);
  }
  /** Following flesh belongs to a new body: k = how softly shapes melt together, cell = detail. */
  group(k, cell, kind = SKIN, tint = null) { this.g = { k, cell: cell * (this.lod ? 2.1 : 1), kind, tint, A: [], cuts: [] }; this.groups.push(this.g); return this; }
  cap(b, a, c, ra, rb, col) { const { m, i } = this.at[b], A = v3(a).applyMatrix4(m), B = v3(c).applyMatrix4(m); return this._add({ t: 0, a: A, d: B.clone().sub(A), ra, rb, l: Math.max(1e-6, B.distanceToSquared(A)), b: i, col, o: A.clone().add(B).multiplyScalar(0.5), R: A.distanceTo(B) / 2 + Math.max(ra, rb), h: ['x', 'y', 'z'].map((q) => Math.abs(A[q] - B[q]) / 2 + Math.max(ra, rb)) }); }
  ell(b, c, r, col, rot) { return this._add(this._loc(1, b, c, r, col, rot)); }
  box(b, c, h, round, col, rot) { const p = this._loc(2, b, c, h, col, rot); p.rd = round; return this._add(p); }
  cut(b, c, r, col, rot) { this.g.cuts.push(this._loc(1, b, c, r, col, rot)); return this; }
  _loc(t, b, c, r, col, rot = [0, 0, 0]) { const { m, i } = this.at[b], w = m.clone().multiply(new M4().compose(v3(c), _q.setFromEuler(_e.set(...rot)), ONE)); const E = w.elements, h = [0, 1, 2].map((q) => (t === 2 ? Math.abs(E[q]) * r[0] + Math.abs(E[q + 4]) * r[1] + Math.abs(E[q + 8]) * r[2] : Math.hypot(E[q] * r[0], E[q + 4] * r[1], E[q + 8] * r[2]))); return { h, t, inv: w.clone().invert().elements.slice(), r, b: i, col, o: new V().setFromMatrixPosition(w), R: t === 2 ? Math.hypot(...r) : Math.max(...r) }; }
  _add(p) { p.c = new THREE.Color(p.col); this.g.A.push(p); return this; }
  _dist(p, x, y, z) {
    if (p.t === 0) { const X = x - p.a.x, Y = y - p.a.y, Z = z - p.a.z, h = Math.min(1, Math.max(0, (X * p.d.x + Y * p.d.y + Z * p.d.z) / p.l)); return Math.hypot(X - p.d.x * h, Y - p.d.y * h, Z - p.d.z * h) - p.ra - (p.rb - p.ra) * h; }
    const e = p.inv, X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14], r = p.r;
    if (p.t === 1) { const a = X / r[0], b = Y / r[1], c = Z / r[2], k0 = Math.hypot(a, b, c), k1 = Math.hypot(a / r[0], b / r[1], c / r[2]); return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; }
    const a = Math.abs(X) - r[0] + p.rd, b = Math.abs(Y) - r[1] + p.rd, c = Math.abs(Z) - r[2] + p.rd; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - p.rd;
  }
  _field(g, x, y, z) {
    let s = 0; const lim = g.k * 8;
    for (const p of g.A) { s += Math.exp(-this._dist(p, x, y, z) / g.k); }
    for (const p of g.cuts) { const d = this._dist(p, x, y, z); s *= 1 - Math.min(0.9999, Math.exp(-Math.max(0, d) / (g.k * 0.5)) * (d < 0 ? 1 : 0.999)); }
    return s > 0 ? Math.min(lim, -g.k * Math.log(s)) : lim;
  }
  _skin(g) { // surface nets over a sparse sum
    if (!g.A.length) return;
    const h = g.cell, k = g.k, mg = k * 5 + h, lo = new V(1e9, 1e9, 1e9), hi = new V(-1e9, -1e9, -1e9);
    for (const p of g.A) for (const a of ['x', 'y', 'z']) { const q = p.h['xyz'.indexOf(a)] + k * 2 + 2 * h; lo[a] = Math.min(lo[a], p.o[a] - q); hi[a] = Math.max(hi[a], p.o[a] + q); }
    const nx = Math.ceil((hi.x - lo.x) / h) + 1, ny = Math.ceil((hi.y - lo.y) / h) + 1, nz = Math.ceil((hi.z - lo.z) / h) + 1, F = new Float32Array(nx * ny * nz), id = (i, j, l) => i + nx * (j + ny * l);
    const span = (p, m, f) => { const q = (c, r, l, n) => [Math.max(0, Math.floor((c - r - m - l) / h)), Math.min(n - 1, Math.ceil((c + r + m - l) / h))], [a0, a1] = q(p.o.x, p.h[0], lo.x, nx), [b0, b1] = q(p.o.y, p.h[1], lo.y, ny), [c0, c1] = q(p.o.z, p.h[2], lo.z, nz); for (let l = c0; l <= c1; l++) for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) f(id(i, j, l), this._dist(p, lo.x + i * h, lo.y + j * h, lo.z + l * h)); };
    for (const p of g.A) span(p, mg, (n, d) => { if (d < mg) F[n] += Math.exp(-d / k); });
    for (const p of g.cuts) span(p, k * 3, (n, d) => { F[n] *= 1 - Math.min(0.9999, Math.exp(-Math.max(0, d) / (k * 0.5)) * (d < 0 ? 1 : 0.999)); });
    for (let i = 0; i < F.length; i++) F[i] = F[i] > 0 ? Math.min(mg, -k * Math.log(F[i])) : mg;
    const at = new Int32Array(F.length).fill(-1), base = this.P.length / 3, pos = [], C8 = [], E = [];
    for (let c = 0; c < 8; c++) C8.push([c & 1, (c >> 1) & 1, c >> 2]); for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) E.push([a, a | b]);
    const val = new Float32Array(8);
    for (let l = 0; l < nz - 1; l++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0; for (let c = 0; c < 8; c++) { const q = C8[c]; if ((val[c] = F[id(i + q[0], j + q[1], l + q[2])]) < 0) mask |= 1 << c; } if (mask === 0 || mask === 255) continue;
      let x = 0, y = 0, z = 0, n = 0; for (const [a, b] of E) { if (val[a] < 0 === val[b] < 0) continue; const t = val[a] / (val[a] - val[b]), A = C8[a], B = C8[b]; x += A[0] + (B[0] - A[0]) * t; y += A[1] + (B[1] - A[1]) * t; z += A[2] + (B[2] - A[2]) * t; n++; }
      at[id(i, j, l)] = pos.length / 3; pos.push(lo.x + (i + x / n) * h, lo.y + (j + y / n) * h, lo.z + (l + z / n) * h);
    }
    const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; a += base; b += base; c += base; d += base; if (f) this.I.push(a, b, c, a, c, d); else this.I.push(a, c, b, a, d, c); };
    for (let l = 1; l < nz - 1; l++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const s = F[id(i, j, l)] < 0;
      if (s !== F[id(i + 1, j, l)] < 0) quad(at[id(i, j - 1, l - 1)], at[id(i, j, l - 1)], at[id(i, j, l)], at[id(i, j - 1, l)], s);
      if (s !== F[id(i, j + 1, l)] < 0) quad(at[id(i - 1, j, l - 1)], at[id(i - 1, j, l)], at[id(i, j, l)], at[id(i, j, l - 1)], s);
      if (s !== F[id(i, j, l + 1)] < 0) quad(at[id(i - 1, j - 1, l)], at[id(i, j - 1, l)], at[id(i, j, l)], at[id(i - 1, j, l)], s);
    }
    const e = h * 0.4, kw = k * 1.7, nb = this.names.length, W = new Float64Array(nb), ao = Math.max(0.05, h * 3), all = g;
    for (let i = 0; i < pos.length; i += 3) {
      let x = pos[i], y = pos[i + 1], z = pos[i + 2]; const near = (p, r) => Math.abs(x - p.o.x) < p.h[0] + r && Math.abs(y - p.o.y) < p.h[1] + r && Math.abs(z - p.o.z) < p.h[2] + r; g = { k, A: all.A.filter((p) => near(p, k * 6)), cuts: all.cuts.filter((p) => near(p, k * 3 + ao)) }; const d0 = this._field(g, x, y, z); _n.set(this._field(g, x + e, y, z) - d0, this._field(g, x, y + e, z) - d0, this._field(g, x, y, z + e) - d0); const gl = _n.length() / e; _n.normalize();
      const st = Math.max(-h * 0.5, Math.min(h * 0.5, d0 / Math.max(0.4, gl))); x -= _n.x * st; y -= _n.y * st; z -= _n.z * st;
      W.fill(0); let s = 0, r = 0, gg = 0, b = 0; for (const p of g.A) { const d = this._dist(p, x, y, z); if (d > k * 9) continue; const w = Math.exp(-d / k); s += w; r += p.c.r * w; gg += p.c.g * w; b += p.c.b * w; W[p.b] += Math.exp(-d / kw); }
      r /= s; gg /= s; b /= s; for (const p of g.cuts) if (p.col !== undefined) { const d = this._dist(p, x, y, z), w = Math.max(0, 1 - Math.abs(d) / (k * 1.2)), c = (p.c ??= new THREE.Color(p.col)); r += (c.r - r) * w; gg += (c.g - gg) * w; b += (c.b - b) * w; }
      const o = 0.42 + 0.58 * Math.min(1, Math.max(0, this._field(g, x + _n.x * ao, y + _n.y * ao, z + _n.z * ao) / ao)); this._vert(x, y, z, _n, r * o, gg * o, b * o, all.kind, 1 - o, W);
    }
  }
  _vert(x, y, z, n, r, g, b, kind, e, W) {
    this.P.push(x, y, z); this.N.push(n.x, n.y, n.z); this.C.push(r, g, b); this.K.push(kind, e);
    if (typeof W === 'number') { this.SI.push(W, 0, 0, 0); this.SW.push(1, 0, 0, 0); return; }
    const I = [0, 0, 0, 0], S = [0, 0, 0, 0]; let t = 0; for (let q = 0; q < 4; q++) { let bi = 0, bw = 0; for (let i = 0; i < W.length; i++) if (W[i] > bw) { bw = W[i]; bi = i; } if (bw <= 0) break; I[q] = bi; S[q] = bw; W[bi] = 0; } t = S[0] + S[1] + S[2] + S[3] || 1;
    this.SI.push(...I); this.SW.push(...S.map((s) => s / t));
  }
  /** Any geometry on one bone. */
  geo(b, g, { col = 0xffffff, kind = STEEL, pos = [0, 0, 0], rot = [0, 0, 0], s = [1, 1, 1], edge = null, shade = null, fine = false } = {}) {
    if (fine && this.lod) return this; const { m, i } = this.at[b], w = m.clone().multiply(new M4().compose(v3(pos), _q.setFromEuler(_e.set(...rot)), v3(s))), nm = new THREE.Matrix3().getNormalMatrix(w), p = g.attributes.position, n = g.attributes.normal, E = g.attributes.aE, c = new THREE.Color(col), base = this.P.length / 3, idx = g.index?.array;
    for (let q = 0; q < p.count; q++) { _v.fromBufferAttribute(p, q).applyMatrix4(w); _n.fromBufferAttribute(n, q).applyMatrix3(nm).normalize(); const f = shade ? shade(q) : 1; this._vert(_v.x, _v.y, _v.z, _n, c.r * f, c.g * f, c.b * f, kind, edge ? edge(q) : E ? E.getX(q) : 0, i); }
    const cnt = idx ? idx.length : p.count; for (let q = 0; q < cnt; q += 3) this._tri(base + (idx ? idx[q] : q), base + (idx ? idx[q + 1] : q + 1), base + (idx ? idx[q + 2] : q + 2)); return this;
  }
  _tri(a, b, c) { // wound the way its normals point
    const P = this.P, N = this.N, ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2], wx = P[c * 3] - P[a * 3], wy = P[c * 3 + 1] - P[a * 3 + 1], wz = P[c * 3 + 2] - P[a * 3 + 2];
    const d = (uy * wz - uz * wy) * (N[a * 3] + N[b * 3] + N[c * 3]) + (uz * wx - ux * wz) * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) + (ux * wy - uy * wx) * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]); if (d < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  /** Grid of points f(u, v) in the space of bone b; w(u, v) -> { bone: weight } blends it over several bones. */
  sheet(b, f, nu, nv, { col = 0xffffff, col2 = col, kind = CLOTH, w = null, sway = null, edge = null, flat = [1, 1], fine = false } = {}) {
    if (fine && this.lod) return this; if (this.lod) { nu = Math.max(2, Math.round(nu * 0.45)); nv = Math.max(1, Math.round(nv * 0.5)); }
    const { m, i } = this.at[b], Q = [], c0 = new THREE.Color(col), c1 = new THREE.Color(col2), base = this.P.length / 3, st = nu + 1, a = new V(), d = new V(); for (let y = 0; y <= nv; y++) for (let x = 0; x <= nu; x++) Q.push(v3(f(x / nu, y / nv)).applyMatrix4(m));
    for (let y = 0; y <= nv; y++) for (let x = 0; x <= nu; x++) {
      const p = Q[y * st + x]; a.copy(Q[y * st + Math.min(nu, x + 1)]).sub(Q[y * st + Math.max(0, x - 1)]); d.copy(Q[Math.min(nv, y + 1) * st + x]).sub(Q[Math.max(0, y - 1) * st + x]); _n.crossVectors(d, a);
      if (_n.lengthSq() > 1e-14) _n.normalize(); else if (y) { const q = (base + (y - 1) * st + x) * 3; _n.set(this.N[q], this.N[q + 1], this.N[q + 2]); } else { const e = Math.min(nv, 1) * st, l = e + ((x + nu - 1) % nu), r = e + ((x + 1) % nu); a.copy(Q[r]).sub(Q[l]); d.copy(Q[e + x]).sub(p); _n.crossVectors(d, a); if (_n.lengthSq() > 1e-14) _n.normalize(); else _n.set(0, 1, 0); } // a point: tip or pole
      const u = x / nu, v = y / nv; let W = i; if (w) { W = new Float64Array(this.names.length); const o = w(u, v); for (const n in o) W[this.at[n].i] += o[n]; }
      this._vert(p.x, p.y, p.z, _n, c0.r + (c1.r - c0.r) * v, c0.g + (c1.g - c0.g) * v, c0.b + (c1.b - c0.b) * v, kind, sway ? sway(u, v) : edge ? edge(u, v) : 0, W);
    }
    for (let y = 0; y < nv; y++) for (let x = 0; x < nu; x++) { const q = base + y * st + x; this.I.push(q, q + st, q + 1, q + 1, q + st, q + st + 1); } void flat; return this;
  }
  /** Tapered tube through points: horns, claws, fingers, hafts. r = [start, end] or a function of t. */
  tube(b, pts, r, { col = 0xe8dcc0, col2 = col, kind = HORN, n = 8, s = 8, ring = 0, amp = 0.05, pow = 1, sx = 1, fine = false, w = null } = {}) {
    if (fine && this.lod) return this; if (this.lod) { n = Math.max(2, Math.ceil(n * 0.5)); s = Math.max(4, Math.ceil(s * 0.55)); ring = 0; } const c = new THREE.CatmullRomCurve3(pts.map(v3)), fr = c.computeFrenetFrames(n, false), R = typeof r === 'function' ? r : (t) => r[0] + (r[1] - r[0]) * t ** pow;
    return this.sheet(b, (u, v) => { const j = Math.round(v * n), t = Math.min(1, v), p = c.getPointAt(t), a = -u * 6.28319, q = R(t) * (ring ? 1 + amp * Math.sin(t * ring * 6.283) : 1); return p.addScaledVector(fr.normals[j], Math.cos(a) * q * sx).addScaledVector(fr.binormals[j], Math.sin(a) * q).toArray(); }, this.lod ? Math.round(s / 0.45) : s, this.lod ? n * 2 : n, { col, col2, kind, w });
  }
  /** Curved plate: part of an ellipsoid (azimuth a from the front, -z; polar p from the top) with a thick rim. */
  shell(b, c, r, [a0, a1], [p0, p1], th, { col = 0x5a5c68, kind = STEEL, nu = 14, nv = 8, warp = null, fine = false, rot = [0, 0, 0] } = {}) {
    if (fine && this.lod) return this; const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), C = v3(c), f = (u, v) => { // over the outside, round the rim, back on the inside
      const eu = Math.min(1, Math.max(0, (u - 0.04) / 0.92)), ev = Math.min(1, Math.max(0, (v - 0.06) / 0.88)), rim = u < 0.02 || u > 0.98 || v < 0.03 || v > 0.97, a = a0 + (a1 - a0) * eu, p = p0 + (p1 - p0) * ev, k = (rim ? 1 - th : 1) * (warp ? warp(eu, ev) : 1); return _v.set(Math.sin(a) * Math.sin(p) * r[0] * k, Math.cos(p) * r[1] * k, -Math.cos(a) * Math.sin(p) * r[2] * k).applyQuaternion(q).add(C).toArray(); };
    return this.sheet(b, f, nu, nv, { col, kind, edge: (u, v) => (u < 0.09 || u > 0.91 || v < 0.1 || v > 0.9 ? 1 : 0) });
  }
  ball(b, c, r, { col = 0xffffff, kind = GLOW, seg = 10, fine = false, rot } = {}) { return this.geo(b, new THREE.SphereGeometry(1, this.lod ? 6 : seg, this.lod ? 4 : Math.round(seg * 0.7)), { col, kind, pos: c, s: typeof r === 'number' ? [r, r, r] : r, rot, fine }); }
  build() {
    for (const g of this.groups) this._skin(g); const g = new THREE.BufferGeometry(), F = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
    g.setAttribute('position', F(this.P, 3)); g.setAttribute('normal', F(this.N, 3)); g.setAttribute('color', F(this.C, 3)); g.setAttribute('aK', F(this.K, 2)); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(this.SI), 4)); g.setAttribute('skinWeight', F(this.SW, 4));
    g.setIndex(this.P.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.I), 1) : new THREE.BufferAttribute(new Uint16Array(this.I), 1)); return g;
  }
}

/** One material for everything: pores and veins, horn grain, worn steel, woven cloth, cracked rock with lava, glow. */
export function monsterMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, emissive: 0x000000 });
  return chainCompile(m, 'monster1', (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aK; varying vec3 vB; varying vec2 vK; uniform float uGTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vB = position; vK = aK; if (aK.x > 2.5 && aK.x < 3.5) { float ph = uGTime * 2.6 + position.x * 3.0 - position.y * 2.2; transformed += objectNormal * (sin(ph) * 0.05 + sin(ph * 1.7 + position.z * 4.0) * 0.025) * aK.y; }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `
        varying vec3 vB; varying vec2 vK;
        float mH(vec3 p) { return gHash(p.xy + p.z * vec2(37.0, 17.0)); }
        float mN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0);
          return mix(mix(mix(mH(i), mH(i + e.yxx), f.x), mix(mH(i + e.xyx), mH(i + e.yyx), f.x), f.y), mix(mix(mH(i + e.xxy), mH(i + e.yxy), f.x), mix(mH(i + e.xyy), mH(i + e.yyy), f.x), f.y), f.z); }
void main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mk = floor(vK.x + 0.5), mE = vK.y, mBump = 0.0, mRo = 0.6, mMe = 0.0; vec3 mGl = vec3(0.0); float mD = length(vViewPosition), mF = uGDetail * (1.0 - smoothstep(9.0, 26.0, mD));
        { float big = mN(vB * 3.1), mid = mN(vB * 11.0), fin = mF > 0.01 ? mN(vB * 62.0) : 0.5;
          if (mk < 0.5) { float w = abs(mN(vB * vec3(44.0, 70.0, 44.0)) * 2.0 - 1.0), ve = abs(mN(vB * 5.5 + 9.0) * 2.0 - 1.0), v = (1.0 - smoothstep(0.0, 0.10, ve)) * smoothstep(0.35, 0.7, big);
            diffuseColor.rgb *= (0.72 + 0.5 * big) * (0.82 + 0.34 * mid) * mix(1.0, 0.78 + 0.34 * w, mF); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.5, 0.66), v * 0.7);
            mBump = (w * 0.0013 + fin * 0.0011 + v * 0.0030) * mF; mRo = 0.50 + 0.24 * mid + 0.10 * fin;
          } else if (mk < 1.5) { diffuseColor.rgb *= (0.7 + 0.45 * mid) * (0.86 + 0.24 * fin); mBump = (mid * 0.004 + fin * 0.0012) * mF; mRo = 0.42 + 0.2 * fin;
          } else if (mk < 2.5) { float sc = mN(vB * vec3(9.0, 90.0, 60.0)), ru = smoothstep(0.62, 0.85, mid * 0.6 + big * 0.5); diffuseColor.rgb = mix(diffuseColor.rgb * (0.7 + 0.5 * big), vec3(0.16, 0.075, 0.035), ru * 0.4 * (1.0 - mE)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.61, 0.6), smoothstep(0.35, 0.9, mE * (0.5 + 0.7 * mid)) * 0.75);
            mMe = 0.86 - 0.6 * ru; mRo = 0.30 + 0.16 * sc + 0.4 * ru; mBump = (sc * 0.0006 + mid * 0.0012) * mF;
          } else if (mk < 3.5) { diffuseColor.rgb *= (0.85 + 0.6 * big) * (0.85 + 0.25 * fin); mRo = 0.93; mBump = (sin(vB.x * 420.0) + sin(vB.y * 420.0)) * 0.0004 * (1.0 - smoothstep(2.0, 6.0, mD)) + mid * 0.004 * mF; if (!gl_FrontFacing) diffuseColor.rgb *= 0.6;
          } else if (mk < 4.5) { float c1 = abs(mN(vB * 2.3 + big * 0.6) * 2.0 - 1.0), c2 = abs(mN(vB * 6.1 + 4.0) * 2.0 - 1.0), cg = clamp(big * 2.4 - 0.7, 0.0, 1.0), cr = (1.0 - smoothstep(0.0, 0.05, c1)) * cg, c3 = (1.0 - smoothstep(0.0, 0.045, c2)) * smoothstep(0.4, 0.7, big);
            diffuseColor.rgb *= (0.6 + 0.7 * mid) * (0.75 + 0.45 * fin) * (1.0 - 0.7 * max(cr, c3)); mBump = mid * 0.03 + fin * 0.006 * mF - max(cr, c3) * 0.03; mRo = 0.92;
            float hot = (0.65 + 0.35 * sin(uGTime * 1.7 + big * 9.0)); mGl = (vec3(1.0, 0.16, 0.015) * pow(cr, 1.6) * 2.4 + vec3(1.0, 0.5, 0.1) * pow(cr, 6.0) * 1.2 + vec3(0.9, 0.12, 0.01) * c3 * 0.8) * hot;
          } else { mGl = diffuseColor.rgb * (1.25 + 0.25 * sin(uGTime * 5.0 + vB.y * 9.0)); diffuseColor.rgb *= 0.15; mRo = 0.35; } }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(mRo, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mMe;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (uGQ > 0.5 && mD < 30.0) normal = gBump(-vViewPosition, normal, mBump, 1.0);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mGl;');
  });
}
