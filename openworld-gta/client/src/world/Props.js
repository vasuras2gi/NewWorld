// Street furniture and market goods as modelled objects (bench, hydrant, post box, stall, thela, crates...), all drawn by one
// BatchedMesh with two levels of detail. A chunk only keeps instance ids: ChunkManager.plant() swaps { prop } parts for
// instances, SmashProps uses the same models for everything that can be broken.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { chamferBox, sidePlate, withEdge } from '../utils/Shapes';
import { weldGeometry } from '../utils/PackGeo';
import { GFX, chainCompile } from '../engine/GfxShared';
import { cow, jet, light, liner } from './Aircraft';

// name: [roughness, metalness, code]; code 0 paint / metal, 1 wood, 2 light, 3 cloth, 4 stone, 5 plastic / rubber
const MAT = { gloss: [0.24, 0.12, 5], steel: [0.38, 0.9, 0], paint: [0.42, 0.25, 0], iron: [0.55, 0.6, 0], wood: [0.72, 0, 1], glow: [0.6, 0, 2], cloth: [0.92, 0, 3], stone: [0.9, 0, 4], wall: [0.88, 0, 0], plastic: [0.45, 0, 5], rubber: [0.85, 0, 5], glass: [0.06, 0.2, 5], food: [0.6, 0, 5], card: [0.9, 0, 3] };
export const TINT = -1; // colour comes from the instance
const rng = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _c = new THREE.Color(), _o = new THREE.Vector3(1, 1, 1);

export class PropKit {
  constructor(lod) { this.lod = lod; this.P = []; this.N = []; this.C = []; this.U = []; this.A = []; this.r = rng(77); }
  put(geo, mat, color, x, y, z, o = {}) {
    if (this.lod && o.fine) return this;
    let g = geo.index ? geo.toNonIndexed() : geo; if (!g.attributes.aE) g = withEdge(g);
    const pa = g.attributes.position, n = pa.count, [ro, me, code] = MAT[mat], tint = color === TINT, k = tint ? (o.shade ?? 1) : 1;
    _c.setHex(tint ? 0xffffff : color).multiplyScalar(k);
    g.computeBoundingBox(); const b = g.boundingBox, L = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z], ax = o.grain ?? L.indexOf(Math.max(...L)), u0 = this.r() * 7, v0 = this.r() * 5;
    for (let i = 0; i < n; i++) { const q = [pa.getX(i), pa.getY(i), pa.getZ(i)]; this.U.push(q[ax] + u0, q[(ax + 1) % 3] + q[(ax + 2) % 3] * 1.13 + v0); this.A.push(ro * 255, me * 255, g.attributes.aE.getX(i) * 255, (code * 2 + (tint ? 1 : 0)) * 10); this.C.push(_c.r, _c.g, _c.b); }
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(o.rx || 0, o.ry || 0, o.rz || 0)), _o.set(1, 1, 1)); g.applyMatrix4(_m);
    for (const v of g.attributes.position.array) this.P.push(v); for (const v of g.attributes.normal.array) this.N.push(v);
    return this;
  }
  box(mat, c, x, y, z, w, h, d, o = {}) { return this.put(this.lod ? new THREE.BoxGeometry(w, h, d) : chamferBox(w, h, d, o.c ?? 0.012), mat, c, x, y, z, o); }
  /** Turned part: profile [[radius, y], ...] from bottom to top. */
  lathe(mat, c, x, y, z, prof, o = {}) { return this.put(toCreasedNormals(new THREE.LatheGeometry(prof.map(([a, b]) => new THREE.Vector2(a, b)), this.lod ? Math.min(8, o.seg ?? 8) : o.seg ?? 18), o.crease ?? 0.6), mat, c, x, y, z, o); }
  cyl(mat, c, x, y, z, r0, r1, h, o = {}) { const b = this.lod ? 0 : Math.min(0.012, r0 * 0.25, r1 * 0.25, h * 0.2); return this.lathe(mat, c, x, y, z, b > 0.001 ? [[0, -h / 2], [r0 - b, -h / 2], [r0, -h / 2 + b], [r1, h / 2 - b], [r1 - b, h / 2], [0, h / 2]] : [[0, -h / 2], [r0, -h / 2], [r1, h / 2], [0, h / 2]], o); }
  rod(mat, c, pts, r, o = {}) { return this.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), !!o.closed, 'catmullrom', o.tension ?? 0.3), this.lod ? Math.max(2, Math.ceil((o.n ?? 12) / 3)) : o.n ?? 12, r, this.lod ? 4 : 7, !!o.closed), mat, c, 0, 0, 0, o); }
  ball(mat, c, x, y, z, a, b, d, o = {}) { const g = new THREE.SphereGeometry(1, this.lod ? 6 : o.seg ?? 12, this.lod ? 4 : Math.ceil((o.seg ?? 12) * 0.65)); g.scale(a, b, d); return this.put(g, mat, c, x, y, z, o); }
  plate(mat, c, x, y, z, pts, w, o = {}) { return this.put(sidePlate(pts, w, Math.min(o.bevel ?? 0.01, w * 0.3), !!o.soft, o.holes), mat, c, x, y, z, o); }
  /** Cloth: f(u, v) -> [x, y, z], seen from both sides. */
  sheet(mat, c, f, nu, nv, o = {}) {
    if (this.lod) { nu = Math.max(2, nu >> 1); nv = Math.max(2, nv >> 1); }
    const V = [], I = []; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) V.push(...f(i / nu, j / nv));
    const w = nu + 1; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * w + i; I.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    for (const s of [1, -1]) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(s > 0 ? I : I.map((_, i) => I[i - (i % 3) + [0, 2, 1][i % 3]])); g.computeVertexNormals(); this.put(g, mat, c, 0, s * -0.0015, 0, { grain: 0, ...o }); }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', F(this.P, 3)); g.setAttribute('normal', F(this.N, 3)); g.setAttribute('color', F(this.C, 3)); g.setAttribute('uv', F(this.U, 2));
    g.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(this.A), 4, true)); return g;
  }
}

// ---------------------------------------------------------------- shared pieces
const awning = (k, w, d, y, tilt, stripes = 7) => { // striped canvas roof with a scalloped front edge
  for (let i = 0; i < stripes; i++) {
    const a = -w / 2 + (w * i) / stripes, b = a + w / stripes, white = i % 2, sag = (x, v) => -0.07 * Math.sin(Math.PI * v) * (0.6 + 0.4 * Math.cos((x / w) * 6.28));
    k.sheet('cloth', white ? 0xe9e4d8 : TINT, (u, v) => { const x = a + (b - a) * u; return [x, y + sag(x, v) + (0.5 - v) * -tilt * d, (v - 0.5) * d]; }, 2, 6);
    const yF = y + 0.5 * tilt * d * 1; k.sheet('cloth', white ? 0xe9e4d8 : TINT, (u, v) => [a + (b - a) * u, y + 0.5 * -tilt * d - v * (0.11 + 0.07 * Math.sin(Math.PI * u)), -d / 2 - 0.005], 4, 1, { fine: yF < -99 });
  }
};
const parasol = (k, r, y, h, c = TINT) => { // eight ribs, sagging cloth between them
  const n = 8; for (let i = 0; i < n; i++) { const a0 = (i / n) * 6.2832, a1 = ((i + 1) / n) * 6.2832; k.sheet('cloth', i % 2 ? 0xece7dc : c, (u, v) => { const a = a0 + (a1 - a0) * u, R = r * v * (1 - 0.045 * Math.sin(Math.PI * u) * v); return [Math.cos(a) * R, y + h * (1 - v ** 1.35) - 0.05 * v * Math.sin(Math.PI * u), Math.sin(a) * R]; }, 3, 5); if (i % 1 === 0) k.sheet('cloth', i % 2 ? 0xece7dc : c, (u, v) => { const a = a0 + (a1 - a0) * u, R = r * (1 - 0.045 * Math.sin(Math.PI * u)); return [Math.cos(a) * R, y - 0.05 * Math.sin(Math.PI * u) - v * 0.12, Math.sin(a) * R]; }, 3, 1); k.rod('steel', 0xb8bcc2, [[0, y + h - 0.03, 0], [Math.cos(a0) * r * 0.5, y + h * 0.58, Math.sin(a0) * r * 0.5], [Math.cos(a0) * r, y - 0.005, Math.sin(a0) * r]], 0.008, { n: 5, fine: true }); }
  k.ball('plastic', 0xe5e7eb, 0, y + h + 0.03, 0, 0.03, 0.05, 0.03, { seg: 8 });
};
const planks = (k, c, x, y, z, w, d, n, t = 0.03, o = {}) => { for (let i = 0; i < n; i++) k.box('wood', c, x, y, z + ((i + 0.5) / n - 0.5) * d, w, t, d / n - 0.012, { c: 0.006, ...o }); };
// Bake lettering into the near truck mesh, without a texture or extra draw calls.
function rollSign(k) {
  const glyphs = {
    K:[5,5,6,5,5], A:[2,5,7,5,5], T:[7,2,2,2,2], H:[5,5,7,5,5],
    I:[7,2,2,2,7], R:[6,5,6,5,5], O:[7,5,5,5,7], L:[4,4,4,4,7], S:[7,4,7,1,7],
  };
  const verts = [];
  [...'KATHI ROLLS'].forEach((letter,i) => {
    glyphs[letter]?.forEach((row,j) => {
      for (let bit=0;bit<3;bit++) {
        if (!(row & (4 >> bit))) continue;
        const x = (21.5-i*4-bit)*.035, y = (2.5-j)*.026;
        verts.push(x,y,0, x,y-.026,0, x-.035,y,0, x-.035,y,0, x,y-.026,0, x-.035,y-.026,0);
      }
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
  g.computeVertexNormals();
  k.box('paint',0x962118,-.75,2.72,-1.14,2.19,.21,.018);
  k.put(g,'glow',0xffedbe,-.75,2.72,-1.152);
  // Three chalk menus under the awning and a stack of paper cups on the sill.
  for (let i = 0; i < 3; i++) {
    const x = -.75 + (i-1)*.73;
    k.box('wood',0x71472d,x,2.04,-1.136,.68,.41,.03);
    k.box('wall',0x1c2927,x,2.04,-1.154,.63,.36,.012);
    k.box('card',0xffc363,x,2.15,-1.165,.32,.03,.006);
    for (let j=0; j<3; j++) {
      const width = .24 + ((i+j)%3)*.06;
      k.box('card',0xeee4ca,x+.245-width/2,2.06-j*.07,-1.165,width,.014,.006);
      k.box('card',0xeee4ca,x-.2,2.06-j*.07,-1.165,.08,.017,.006);
    }
  }
  for (let i=0; i<3; i++) k.cyl('card',0xf5e9d2,-1.83,1.41+i*.034,-1.31,.042,.056,.13,{seg:10});
}

const wheel = (k, x, y, z, r, w, spokes = 0, tyre = 0x15161a) => {
  k.put(new THREE.TorusGeometry(r - w / 2, w / 2, k.lod ? 5 : 8, k.lod ? 10 : 22), 'rubber', tyre, x, y, z, { ry: Math.PI / 2 });
  if (spokes) for (let i = 0; i < spokes; i++) k.box(spokes > 10 ? 'steel' : 'wood', spokes > 10 ? 0xb8bcc2 : 0x7a4a28, x, y, z, spokes > 10 ? 0.008 : 0.03, (r - w) * 2, spokes > 10 ? 0.008 : 0.04, { rx: (i * Math.PI) / spokes, fine: spokes > 10 && i % 2 === 1 }); else k.cyl('steel', 0x9aa1a9, x, y, z, r * 0.62, r * 0.62, w * 0.6, { rz: Math.PI / 2 });
  k.cyl('steel', 0x6b7280, x, y, z, r * 0.14 + 0.01, r * 0.14 + 0.01, w * 1.5, { rz: Math.PI / 2, seg: 10 });
};
const heap = (k, mat, col, w, d, h, size, n, seed) => { // round goods piled up
  const R = rng(seed); k.ball(mat, col, 0, 0, 0, w * 0.46, h * 0.86, d * 0.46, { shade: 0.6, seg: 10 }); if (k.lod) return;
  for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, a = i * 2.39996, r = Math.sqrt(t), s = size * (0.85 + R() * 0.3); k.ball(mat, col, Math.cos(a) * r * w * 0.44, h * 0.9 * Math.sqrt(Math.max(0, 1 - t)) + size * 0.15, Math.sin(a) * r * d * 0.44, s, s * (0.82 + R() * 0.2), s, { seg: 7, shade: 0.78 + R() * 0.32 }); }
};

/** Hand-painted lettering in the manner of a Hindi signboard: a headline with letters hanging from it (read from -z). */
export const lettering = (k, mat, col, x0, y, z, w, h, seed) => {
  if (k.lod) { k.box(mat, col, -x0 - w / 2, y - h * 0.45, z, w, h * 0.5, 0.004); return; }
  const R = rng(seed), b = (x, yy, ww, hh, rz = 0) => k.box(mat, col, -x, yy, z, ww, hh, 0.004, { rz: -rz }); let x = x0;
  while (x < x0 + w - h) {
    const n = 2 + Math.floor(R() * 3), lw = h * 0.66, W = Math.min(n * lw, x0 + w - x); b(x + W / 2, y, W, h * 0.13);
    for (let i = 0; i * lw < W - 0.01; i++) { const c = x + i * lw, q = Math.floor(R() * 5); b(c + lw * 0.78, y - h * 0.45, h * 0.13, h * 0.85); if (q === 0) { b(c + lw * 0.45, y - h * 0.5, lw * 0.5, h * 0.12); b(c + lw * 0.22, y - h * 0.68, h * 0.12, h * 0.34); } else if (q === 1) { b(c + lw * 0.4, y - h * 0.38, lw * 0.5, h * 0.13, 0.7); b(c + lw * 0.4, y - h * 0.68, lw * 0.5, h * 0.13, -0.7); } else if (q === 2) { b(c + lw * 0.25, y - h * 0.32, h * 0.13, h * 0.5); b(c + lw * 0.48, y - h * 0.56, lw * 0.5, h * 0.13); } else if (q === 3) { b(c + lw * 0.42, y - h * 0.62, lw * 0.42, h * 0.32, 0.78); } else { b(c + lw * 0.45, y - h * 0.3, lw * 0.5, h * 0.12, -0.5); b(c + lw * 0.42, y - h * 0.78, lw * 0.6, h * 0.12, 0.3); } if (R() < 0.3) b(c + lw * 0.6, y + h * 0.26, lw * 0.6, h * 0.11, 0.5); }
    x += W + h * 0.45;
  }
};
export const packets = (k, w, y, z, seed, h = 0.2) => { const R = rng(seed), c = [0xa8281f, 0x23508c, 0xc79a2a, 0x2f6b3f, 0xd9d0bd, 0x6a3a70, 0xb8691d]; for (let x = -w / 2 + 0.07; x < w / 2 - 0.05;) { const q = 0.07 + R() * 0.08, hh = h * (0.6 + R() * 0.4); k.box('card', c[Math.floor(R() * 7)], x + q / 2, y + hh / 2, z, q, hh, 0.1, { fine: true, c: 0.002 }); x += q + 0.012; } };

// ---------------------------------------------------------------- the models: { size: [w, h, d] it is made at, far: drawn up to, f(kit) }, y = 0 at its foot
export const PROPS = {
  // Street bookstall. The night strip and the shelf stock share the prop batch.
  newsstand: { size: [3.0, 2.85, 1.65], f(k) {
    k.box('paint', TINT, 0, 1.26, .26, 2.74, 2.52, .93);
    k.box('wood', 0x4b3327, 0, .49, -.31, 2.75, .98, .68);
    k.box('wood', 0xb38352, 0, 1, -.34, 2.88, .07, .82);
    for (const x of [-1.33, 1.33]) k.box('steel', 0x4b5152, x, 1.71, -.62, .065, 1.55, .065);
    k.box('cloth', TINT, 0, 2.58, 0, 3, .17, 1.65, {rx:-.14});
    k.box('glow', 0xffdf99, 0, 2.35, -.52, 2.56, .04, .06);
    k.box('cloth', TINT, 0, 2.37, -.79, 3, .22, .06);
    k.box('wood', 0x281c19, 0, 1.66, -.23, 2.53, 1.25, .09);
    const covers = [0xe1d2ac,0xd55832,0x426677,0xd3ad45,0x66876a,0xd7c6ab];
    for (let i = 0; i < 7; i++) {
      k.box('cloth', 0xf3e3be, (i-3)*.43, 2.37, -.827, .19, .22, .024);
    }
    if (k.lod) return;
    for (let j = 0; j < 3; j++) {
      const y = 1.08+j*.39;
      k.box('wood', 0x825439, 0, y, -.39, 2.52, .04, .28);
      for (let i = 0; i < 10; i++) {
        const x = (i-4.5)*.24;
        k.box('card', covers[(i+2*j)%6], x, y+.18, -.36, .215, .31, .05, {rx:.13});
        k.box('card', 0xf7eed6, x, y+.26, -.39, .16, .04, .018);
      }
    }
  } },
  bench: { size: [1.8, 0.92, 0.62], f(k) {
    for (const x of [-0.74, 0.74]) { k.plate('iron', 0x23272c, x, 0, 0, [[-0.27, 0, 0.01], [-0.20, 0, 0.02], [-0.17, 0.36, 0.06], [0.14, 0.33, 0.05], [0.2, 0, 0.02], [0.28, 0, 0.01], [0.21, 0.36, 0.04], [0.34, 0.92, 0.02], [0.29, 0.93, 0.02], [0.17, 0.44, 0.05], [-0.24, 0.45, 0.03]], 0.05, { bevel: 0.008 }); k.rod('iron', 0x23272c, [[x, 0.42, -0.21], [x, 0.63, -0.23], [x, 0.67, -0.14], [x, 0.66, 0.1], [x, 0.63, 0.24]], 0.018, { n: 14 }); }
    for (let i = 0; i < 5; i++) k.box('wood', 0x7b4a2a, 0, 0.465, -0.2 + i * 0.085, 1.78, 0.032, 0.07, { c: 0.008 });
    for (let i = 0; i < 4; i++) k.box('wood', 0x7b4a2a, 0, 0.56 + i * 0.1, 0.205 + i * 0.026, 1.78, 0.075, 0.03, { rx: 0.25, c: 0.008 });
  } },
  glasswall: { size: [8, 9, 0.5], lift: 1, far: 420, f(k) { // one bay of a terminal's curtain wall
    k.box('glass', 0x2c3f4a, 0, 5.5, 0, 8, 9, 0.12); for (let i = 0; i <= 4; i++) k.box('steel', 0xaab0b5, -4 + i * 2, 5.5, -0.1, i % 4 ? 0.09 : 0.22, 9, i % 4 ? 0.16 : 0.4); for (let i = 0; i <= 4; i++) k.box('steel', 0xaab0b5, 0, 1.05 + i * 2.22, -0.1, 8, 0.09, 0.16);
    for (let i = 0; i < 3; i++) k.box('glow', 0xf0dcae, -2.6 + i * 2.6, 9.0, -0.064, 1.5, 0.05, 0.01); k.box('plastic', 0x55666e, 0, 3.4, -0.063, 7.8, 0.12, 0.01, { fine: true });
  } },
  cow: { size: [1.1, 1.4, 2.7], f: cow },
  liner: { size: [36, 12.4, 43], far: 700, f: liner }, jet: { size: [17, 6.8, 18], far: 450, f: jet }, light: { size: [11, 3, 8], far: 300, f: light },
  hydrant: { size: [0.5, 0.88, 0.5], f(k) {
    k.lathe('paint', TINT, 0, 0, 0, [[0, 0], [0.185, 0], [0.185, 0.045], [0.13, 0.055], [0.12, 0.1], [0.115, 0.5], [0.135, 0.52], [0.16, 0.53], [0.16, 0.575], [0.13, 0.585], [0.125, 0.64], [0.145, 0.65], [0.145, 0.68], [0.12, 0.74], [0.075, 0.79], [0.03, 0.81], [0.03, 0.86], [0, 0.86]], { seg: 20 });
    for (const [a, r] of [[0, 0.06], [Math.PI, 0.06], [Math.PI / 2, 0.08]]) { const c = Math.cos(a), s = Math.sin(a); k.cyl('paint', TINT, c * 0.16, 0.42, s * 0.16, r, r, 0.13, { rz: Math.PI / 2, ry: -a, seg: 14 }); k.cyl('steel', 0xaab0b6, c * 0.235, 0.42, s * 0.235, r * 0.85, r * 0.85, 0.035, { rz: Math.PI / 2, ry: -a, seg: 6 }); }
    for (let i = 0; i < 8; i++) { const a = i * 0.785; k.cyl('steel', 0x8b9097, Math.cos(a) * 0.145, 0.585, Math.sin(a) * 0.145, 0.013, 0.013, 0.03, { seg: 6, fine: true }); k.cyl('steel', 0x8b9097, Math.cos(a) * 0.158, 0.055, Math.sin(a) * 0.158, 0.014, 0.014, 0.03, { seg: 6, fine: true }); }
    k.rod('steel', 0x777d84, [[0.12, 0.4, 0.1], [0.15, 0.3, 0.13], [0.1, 0.26, 0.16], [0.02, 0.32, 0.22]], 0.007, { fine: true });
  } },
  bin: { size: [0.6, 0.98, 0.6], f(k) { // slatted litter bin with a hooded lid
    k.cyl('plastic', 0x101317, 0, 0.42, 0, 0.215, 0.225, 0.78, { seg: 14 });
    for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.2832; k.box('paint', TINT, Math.cos(a) * 0.25, 0.43, Math.sin(a) * 0.25, 0.022, 0.72, 0.055, { ry: -a, c: 0.006 }); }
    for (const y of [0.09, 0.44, 0.79]) k.lathe('iron', 0x2b3036, 0, y, 0, [[0.262, -0.02], [0.275, -0.02], [0.275, 0.02], [0.262, 0.02], [0.262, -0.02]], { seg: 24 });
    k.lathe('paint', TINT, 0, 0, 0, [[0.23, 0.80], [0.285, 0.81], [0.285, 0.85], [0.25, 0.92], [0.16, 0.975], [0, 0.985]], { seg: 22, shade: 0.8 }); k.box('plastic', 0x08090b, 0, 0.885, -0.235, 0.24, 0.075, 0.06, { rx: -0.45 });
    for (const a of [0.78, 2.35, 3.93, 5.5]) k.cyl('iron', 0x23272c, Math.cos(a) * 0.2, 0.03, Math.sin(a) * 0.2, 0.025, 0.025, 0.06, { seg: 8, fine: true });
  } },
  postbox: { size: [0.5, 1.45, 0.5], f(k) { // Indian pillar box
    k.lathe('paint', 0x15171a, 0, 0, 0, [[0, 0], [0.25, 0], [0.25, 0.16], [0.22, 0.18], [0, 0.18]], { seg: 24 });
    k.lathe('paint', TINT, 0, 0, 0, [[0.215, 0.17], [0.215, 1.13], [0.255, 1.16], [0.265, 1.2], [0.255, 1.24], [0.2, 1.31], [0.1, 1.37], [0.04, 1.39], [0.04, 1.43], [0, 1.44]], { seg: 24 });
    k.box('plastic', 0x050506, 0, 1.03, -0.205, 0.24, 0.035, 0.03); k.box('paint', TINT, 0, 1.065, -0.225, 0.28, 0.022, 0.06, { rx: 0.4, shade: 0.8 }); k.box('paint', 0xf3efe4, 0, 0.86, -0.208, 0.2, 0.16, 0.02); for (let i = 0; i < 4; i++) k.box('plastic', 0x23262b, 0, 0.91 - i * 0.032, -0.219, 0.14, 0.009, 0.006, { fine: true });
    k.box('paint', TINT, 0, 0.5, -0.2, 0.26, 0.4, 0.045, { shade: 0.88 }); k.cyl('steel', 0xc9a24a, 0.09, 0.52, -0.23, 0.016, 0.016, 0.02, { rx: Math.PI / 2, seg: 8, fine: true });
  } },
  bollard: { size: [0.24, 0.95, 0.24], f(k) { k.lathe('iron', 0x2f343a, 0, 0, 0, [[0, 0], [0.12, 0], [0.12, 0.06], [0.085, 0.09], [0.075, 0.14], [0.068, 0.7], [0.085, 0.72], [0.085, 0.76], [0.068, 0.78], [0.08, 0.84], [0.075, 0.9], [0.04, 0.945], [0, 0.95]], { seg: 16 }); k.lathe('paint', 0xe7b416, 0, 0, 0, [[0.071, 0.56], [0.074, 0.56], [0.0735, 0.66], [0.07, 0.66]], { seg: 16 }); } },
  sign: { size: [1.1, 3.4, 0.6], far: 150, f(k) {
    k.cyl('steel', 0x8d949c, 0, 1.68, 0, 0.032, 0.032, 3.36, { seg: 10 }); k.cyl('stone', 0x8c8a85, 0, 0.04, 0, 0.13, 0.12, 0.1, { seg: 12 });
    k.plate('paint', TINT, 0, 0, 0.04, [[-0.5, 3.0, 0.03], [0.5, 3.0, 0.03], [0.5, 3.28, 0.03], [-0.5, 3.28, 0.03]], 0.02, { ry: Math.PI / 2 }); for (const s of [-1, 1]) { k.box('paint', 0xf1efe8, 0, 3.17, 0.04 + s * 0.012, 0.78, 0.07, 0.004, { fine: true }); k.box('paint', 0xf1efe8, -0.06, 3.07, 0.04 + s * 0.012, 0.5, 0.03, 0.004, { fine: true }); }
    k.cyl('paint', 0xc62828, 0, 2.5, -0.045, 0.3, 0.3, 0.018, { rx: Math.PI / 2, seg: 28 }); k.cyl('paint', 0xf3f0e8, 0, 2.5, -0.052, 0.235, 0.235, 0.018, { rx: Math.PI / 2, seg: 28 }); k.box('paint', 0x15171a, 0, 2.5, -0.062, 0.05, 0.28, 0.006); k.box('paint', 0xc62828, 0, 2.5, -0.066, 0.04, 0.46, 0.005, { rz: 0.78 });
  } },
  kiosk: { size: [1.7, 2.35, 1.3], far: 150, f(k) { // paan / newspaper stall
    k.box('paint', TINT, 0, 0.45, 0.02, 1.5, 0.9, 1.0); for (const x of [-0.5, 0, 0.5]) k.box('paint', TINT, x, 0.46, -0.49, 0.42, 0.7, 0.03, { shade: 0.78 }); planks(k, 0x8a5a34, 0, 0.93, -0.06, 1.62, 1.2, 5);
    k.box('paint', TINT, 0, 1.5, 0.47, 1.5, 1.2, 0.05, { shade: 0.7 }); for (const x of [-0.73, 0.73]) { k.box('paint', TINT, x, 1.5, 0.12, 0.05, 1.2, 0.76, { shade: 0.85 }); k.cyl('steel', 0x9aa1a9, x, 1.5, -0.5, 0.02, 0.02, 1.2, { seg: 8 }); }
    k.box('iron', 0x7c8288, 0, 2.14, -0.08, 1.75, 0.05, 1.45, { rx: -0.09 }); k.box('paint', 0xf2c230, 0, 2.24, -0.74, 1.6, 0.26, 0.05, { rx: -0.05 }); k.box('paint', 0xa11d1d, 0, 2.24, -0.772, 1.2, 0.1, 0.01);
    const R = rng(5), col = [0xc62828, 0x1d6fb8, 0xe9b21c, 0x2e8b45, 0xefe9dc, 0x7c3a9a]; for (let s = 0; s < 3; s++) { k.box('wood', 0x6b4426, 0, 1.12 + s * 0.3, 0.35, 1.4, 0.025, 0.22); for (let i = 0; i < 11; i++) k.box('card', col[Math.floor(R() * 6)], -0.6 + i * 0.12, 1.225 + s * 0.3, 0.34, 0.09, 0.15 + R() * 0.05, 0.12, { fine: true }); }
    for (let i = 0; i < 6; i++) k.box('card', col[(i * 2) % 6], -0.6 + i * 0.24, 0.965, -0.35, 0.2, 0.03 + R() * 0.03, 0.28, { ry: (R() - 0.5) * 0.2 }); for (let i = 0; i < 7; i++) k.box('plastic', col[(i + 2) % 6], -0.63 + i * 0.21, 1.86, -0.52, 0.1, 0.32, 0.015, { fine: true });
    for (let i = 0; i < 3; i++) k.cyl('glass', [0xd9a441, 0xb5522a, 0xe5dcc8][i], 0.35 + i * 0.15, 1.04, 0.0, 0.055, 0.055, 0.18, { seg: 10, fine: true });
  } },
  meter: { size: [0.26, 1.45, 0.2], f(k) { k.cyl('steel', 0x7f868e, 0, 0.55, 0, 0.032, 0.032, 1.1, { seg: 10 }); k.plate('paint', 0x3b4249, 0, 0, 0, [[-0.1, 1.08, 0.02], [0.1, 1.08, 0.02], [0.12, 1.3, 0.05], [0.07, 1.43, 0.06], [-0.07, 1.43, 0.06], [-0.12, 1.3, 0.05]], 0.15, { ry: Math.PI / 2, soft: true, bevel: 0.03 }); k.box('glass', 0x9ed0c0, 0, 1.32, -0.075, 0.12, 0.08, 0.012); k.box('steel', 0xb7bcc2, 0, 1.19, -0.078, 0.09, 0.07, 0.012); } },
  cone: { size: [0.42, 0.72, 0.42], f(k) { k.box('rubber', 0x1b1c1f, 0, 0.02, 0, 0.42, 0.04, 0.42, { c: 0.015 }); k.lathe('plastic', 0xe4571b, 0, 0, 0, [[0.165, 0.035], [0.16, 0.06], [0.125, 0.22]], { seg: 20 }); k.lathe('plastic', 0xe9e7e0, 0, 0, 0, [[0.126, 0.22], [0.096, 0.36]], { seg: 20 }); k.lathe('plastic', 0xe4571b, 0, 0, 0, [[0.095, 0.36], [0.075, 0.45]], { seg: 20 }); k.lathe('plastic', 0xe9e7e0, 0, 0, 0, [[0.076, 0.45], [0.057, 0.54]], { seg: 20 }); k.lathe('plastic', 0xe4571b, 0, 0, 0, [[0.056, 0.54], [0.03, 0.68], [0.024, 0.71], [0.018, 0.71], [0.012, 0.6]], { seg: 20 }); } },
  cafe: { size: [2.6, 2.75, 2.6], far: 130, f(k) { // round table, umbrella, two chairs
    k.cyl('paint', 0xe8e4da, 0, 0.74, 0, 0.45, 0.45, 0.035, { seg: 28 }); k.cyl('steel', 0x8b9299, 0, 0.38, 0, 0.03, 0.03, 0.72, { seg: 10 }); k.lathe('iron', 0x33383e, 0, 0, 0, [[0, 0], [0.28, 0], [0.28, 0.03], [0.06, 0.07], [0.04, 0.12], [0, 0.12]], { seg: 20 }); k.cyl('paint', 0xefece4, 0, 1.6, 0, 0.02, 0.02, 1.8, { seg: 8 }); parasol(k, 1.3, 2.2, 0.45);
    for (const s of [-1, 1]) { k.cyl('wood', 0x8a5a34, s * 0.85, 0.45, 0, 0.21, 0.21, 0.035, { seg: 20 }); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.rod('iron', 0x24282d, [[s * 0.85 + a * 0.13, 0.44, b * 0.13], [s * 0.85 + a * 0.19, 0, b * 0.19]], 0.011, { n: 2 }); k.rod('iron', 0x24282d, [[s * 1.0, 0.44, -0.17], [s * 1.09, 0.8, -0.15], [s * 1.12, 0.88, 0], [s * 1.09, 0.8, 0.15], [s * 1.0, 0.44, 0.17]], 0.013, { n: 16 }); for (const z of [-0.07, 0.07]) k.rod('iron', 0x24282d, [[s * 1.03, 0.45, z], [s * 1.11, 0.86, z]], 0.008, { n: 2, fine: true }); }
    for (const [x, z] of [[-0.2, 0.08], [0.17, -0.12]]) { k.cyl('plastic', 0xf5f2ea, x, 0.765, z, 0.07, 0.075, 0.012, { seg: 14, fine: true }); k.cyl('plastic', 0xf5f2ea, x, 0.8, z, 0.028, 0.038, 0.06, { seg: 12, fine: true }); }
  } },
  planter: { size: [1.5, 0.62, 1.5], f(k) { for (const [x, z, w, d] of [[0, -0.68, 1.5, 0.14], [0, 0.68, 1.5, 0.14], [-0.68, 0, 0.14, 1.22], [0.68, 0, 0.14, 1.22]]) { k.box('stone', TINT, x, 0.27, z, w, 0.54, d, { c: 0.02 }); k.box('stone', TINT, x, 0.58, z, w + 0.06 * (w > d ? 1 : 1), 0.08, d + 0.06, { c: 0.02, shade: 1.12 }); } k.box('stone', 0x33261b, 0, 0.5, 0, 1.24, 0.08, 1.24); } },
  busstop: { size: [3.4, 2.7, 1.6], far: 220, f(k) {
    for (const x of [-1.55, 1.55]) { for (const z of [-0.45, 0.6]) k.box('steel', 0x6f767e, x, 1.25, z, 0.08, 2.5, 0.08); k.box('glass', 0x9fc0cf, x, 1.35, 0.08, 0.02, 1.7, 0.9); } k.box('glass', 0x9fc0cf, 0, 1.4, 0.6, 3.0, 1.6, 0.02); for (const x of [-0.5, 0.5]) k.box('steel', 0x6f767e, x, 1.4, 0.6, 0.04, 1.6, 0.04); for (const y of [0.58, 2.22]) k.box('steel', 0x6f767e, 0, y, 0.6, 3.1, 0.05, 0.05);
    k.sheet('paint', TINT, (u, v) => [(u - 0.5) * 3.5, 2.5 + 0.16 * Math.sin(Math.PI * v) + 0.06 * (1 - v), -0.75 + v * 1.55], 2, 8); k.box('paint', TINT, 0, 2.52, -0.76, 3.5, 0.16, 0.05, { shade: 0.8 });
    for (let i = 0; i < 3; i++) k.box('steel', 0xa3aab1, 0, 0.47, 0.18 + i * 0.12, 2.2, 0.03, 0.1); for (const x of [-0.95, 0.95]) k.box('steel', 0x6f767e, x, 0.23, 0.3, 0.06, 0.46, 0.3);
    k.box('steel', 0x3b4249, 1.05, 1.42, 0.52, 0.86, 1.36, 0.08); k.box('glow', 0xc9dbe6, 1.05, 1.42, 0.475, 0.76, 1.24, 0.012); k.box('paint', 0xb3261e, 1.05, 1.78, 0.466, 0.6, 0.3, 0.008); k.box('paint', 0x243b53, 1.05, 1.2, 0.466, 0.5, 0.5, 0.008);
  } },
  vending: { size: [0.95, 1.9, 0.82], far: 130, f(k) {
    k.box('paint', TINT, 0, 0.98, 0.02, 0.94, 1.82, 0.76, { c: 0.03 }); k.box('plastic', 0x111418, 0, 0.05, 0.02, 0.86, 0.1, 0.7); k.box('plastic', 0x0c0f13, -0.1, 1.17, -0.365, 0.64, 1.18, 0.03); k.box('glow', 0xe8eef2, -0.1, 1.17, -0.372, 0.58, 1.12, 0.02, {});
    const col = [0xc62828, 0x1d5fae, 0xe08a1c, 0x2e8b45, 0x5b2d86]; for (let r = 0; r < 5; r++) { k.box('steel', 0x9aa1a9, -0.1, 0.68 + r * 0.215, -0.39, 0.58, 0.015, 0.03, { fine: true }); for (let i = 0; i < 6; i++) k.cyl('plastic', col[(r * 2 + i) % 5], -0.34 + i * 0.096, 0.765 + r * 0.215, -0.39, 0.03, 0.03, 0.14, { seg: 8, fine: true }); }
    k.box('plastic', 0x16191d, 0.34, 1.2, -0.37, 0.18, 0.5, 0.03); k.box('glow', 0x7fd6a0, 0.34, 1.35, -0.388, 0.12, 0.06, 0.008); for (let i = 0; i < 9; i++) k.box('steel', 0xb7bcc2, 0.30 + (i % 3) * 0.04, 1.24 - Math.floor(i / 3) * 0.045, -0.388, 0.026, 0.028, 0.01, { fine: true }); k.box('plastic', 0x08090b, -0.1, 0.36, -0.37, 0.56, 0.2, 0.03); k.box('paint', 0xf3efe6, 0, 1.83, -0.362, 0.86, 0.09, 0.01);
  } },
  bikerack: { size: [1.7, 1.0, 1.8], f(k) {
    for (let i = 0; i < 3; i++) k.rod('steel', 0xa3aab1, [[-0.6 + i * 0.6, 0, -0.35], [-0.6 + i * 0.6, 0.62, -0.35], [-0.6 + i * 0.6, 0.78, -0.18], [-0.6 + i * 0.6, 0.78, 0.18], [-0.6 + i * 0.6, 0.62, 0.35], [-0.6 + i * 0.6, 0, 0.35]], 0.025, { n: 24 });
    const x = 0.12, F = (a, b, r = 0.017) => k.rod('paint', TINT, [[x, ...a], [x, ...b]], r, { n: 1 }); wheel(k, x, 0.34, -0.52, 0.34, 0.035, 12); wheel(k, x, 0.34, 0.52, 0.34, 0.035, 12);
    F([0.34, 0.52], [0.36, 0.08]); F([0.36, 0.08], [0.82, 0.2]); F([0.36, 0.08], [0.78, -0.32]); F([0.78, -0.32], [0.8, 0.19]); F([0.34, 0.52], [0.78, 0.18], 0.012); F([0.34, -0.52], [0.92, -0.3]); k.box('rubber', 0x17181b, x, 0.89, 0.22, 0.13, 0.05, 0.26, { c: 0.02 }); k.rod('steel', 0xb7bcc2, [[x - 0.28, 0.93, -0.18], [x - 0.24, 0.97, -0.3], [x, 0.95, -0.3], [x + 0.24, 0.97, -0.3], [x + 0.28, 0.93, -0.18]], 0.012, { n: 14 }); k.cyl('steel', 0x7f868e, x + 0.03, 0.36, 0.08, 0.09, 0.09, 0.012, { rz: Math.PI / 2 });
  } },
  phone: { size: [0.95, 2.35, 0.95], far: 150, f(k) {
    k.box('paint', TINT, 0, 0.08, 0, 0.95, 0.16, 0.95); k.box('paint', TINT, 0, 2.2, 0, 0.97, 0.16, 0.97); k.box('paint', TINT, 0, 2.31, 0, 0.8, 0.07, 0.8); for (const x of [-0.43, 0.43]) for (const z of [-0.43, 0.43]) k.box('paint', TINT, x, 1.15, z, 0.09, 2.0, 0.09);
    for (const [x, z, r] of [[0, -0.44, 0], [0.44, 0, 1], [-0.44, 0, 1]]) { k.box('glass', 0x86a4b0, x, 1.25, z, r ? 0.01 : 0.78, 1.75, r ? 0.78 : 0.01); for (let i = 0; i < 6; i++) k.box('paint', TINT, x, 0.42 + i * 0.34, z, r ? 0.03 : 0.78, 0.028, r ? 0.78 : 0.03); for (const t of [-0.16, 0.16]) k.box('paint', TINT, r ? x : t, 1.25, r ? t : z, r ? 0.03 : 0.024, 1.75, r ? 0.024 : 0.03); }
    k.box('paint', TINT, 0, 1.15, 0.43, 0.8, 2.0, 0.03, { shade: 0.7 }); k.box('plastic', 0x15181c, 0, 1.35, 0.33, 0.3, 0.5, 0.14); k.box('glow', 0xf3ead0, 0, 2.2, -0.488, 0.6, 0.09, 0.006);
  } },
  aframe: { size: [0.7, 1.05, 0.6], f(k) { for (const s of [-1, 1]) { k.box('wood', 0x8a5a34, 0, 0.53, s * 0.17, 0.66, 1.06, 0.03, { rx: s * -0.28 }); k.box('paint', 0x1e2a26, 0, 0.56, s * 0.18, 0.54, 0.78, 0.034, { rx: s * -0.28 }); for (let i = 0; i < 4; i++) k.box('paint', i ? 0xe9e4d6 : TINT, (i % 2) * 0.03 - 0.01, 0.82 - i * 0.14, s * (0.128 + i * 0.041), i ? 0.34 - i * 0.03 : 0.42, i ? 0.022 : 0.07, 0.006, { rx: s * -0.28, fine: true }); } } },
  pole: { size: [2.5, 8.6, 0.5], far: 260, f(k) { // wooden utility pole
    k.cyl('wood', 0x5d4531, 0, 4.2, 0, 0.15, 0.105, 8.6, { seg: 12 }); k.box('wood', 0x5d4531, 0, 7.8, 0.1, 2.4, 0.13, 0.11); k.box('wood', 0x5d4531, 0, 7.1, 0.1, 1.7, 0.11, 0.1); for (const x of [-1.05, -0.45, 0.45, 1.05]) k.lathe('plastic', 0x7a4a30, x, 7.87, 0.1, [[0.02, 0], [0.05, 0.02], [0.03, 0.05], [0.055, 0.07], [0.03, 0.1], [0.04, 0.13], [0, 0.15]], { seg: 10 }); for (const s of [-1, 1]) k.rod('iron', 0x4b5056, [[0, 7.35, 0.1], [s * 0.7, 7.75, 0.12]], 0.015, { n: 1 });
    k.lathe('iron', 0x80878f, 0.36, 6.0, 0, [[0, 0], [0.22, 0.02], [0.24, 0.06], [0.24, 0.72], [0.22, 0.76], [0, 0.8]], { seg: 18 }); for (let i = 0; i < 8; i++) { const a = i * 0.785; k.box('iron', 0x80878f, 0.36 + Math.cos(a) * 0.255, 6.4, Math.sin(a) * 0.255, 0.05, 0.55, 0.012, { ry: -a, fine: true }); } k.rod('rubber', 0x17181b, [[0.36, 6.8, 0], [0.5, 7.1, 0.05], [0.45, 7.75, 0.1]], 0.012); k.rod('rubber', 0x17181b, [[0.12, 0.2, 0.09], [0.12, 6.1, 0.06]], 0.018, { n: 2 }); for (let i = 0; i < 7; i++) k.rod('steel', 0x8b9299, [[-0.13, 2 + i * 0.5, 0], [-0.27, 2 + i * 0.5, 0]], 0.011, { n: 1, fine: true });
  } },
  drum: { size: [0.6, 0.9, 0.6], f(k) { k.lathe('paint', TINT, 0, 0, 0, [[0, 0.02], [0.28, 0.02], [0.295, 0], [0.3, 0.02], [0.29, 0.04], [0.285, 0.28], [0.3, 0.29], [0.3, 0.31], [0.285, 0.32], [0.285, 0.57], [0.3, 0.58], [0.3, 0.6], [0.285, 0.61], [0.29, 0.86], [0.3, 0.88], [0.295, 0.9], [0.28, 0.875], [0, 0.875]], { seg: 24, crease: 0.9 }); k.cyl('steel', 0x9aa1a9, 0.17, 0.885, 0, 0.035, 0.035, 0.025, { seg: 10, fine: true }); k.cyl('steel', 0x9aa1a9, -0.18, 0.885, 0.05, 0.02, 0.02, 0.02, { seg: 8, fine: true }); } },
  pallet: { size: [1.25, 0.15, 1.05], f(k) { for (let i = 0; i < 7; i++) k.box('wood', 0xa98a62, 0, 0.135, -0.45 + i * 0.15, 1.2, 0.022, 0.1, { c: 0.004 }); for (const x of [-0.55, 0, 0.55]) { for (const z of [-0.44, 0, 0.44]) k.box('wood', 0x96774f, x, 0.07, z, 0.1, 0.09, 0.12); k.box('wood', 0xa98a62, x, 0.012, 0, 0.1, 0.022, 1.0); } } },
  container: { size: [6.05, 2.6, 2.44], far: 400, f(k) {
    k.box('paint', TINT, 0, 1.3, 0, 5.95, 2.46, 2.34, { shade: 0.86 }); for (const x of [-2.96, 2.96]) for (const z of [-1.16, 1.16]) { k.box('paint', TINT, x, 1.3, z, 0.13, 2.6, 0.13); for (const y of [0.06, 2.54]) k.box('iron', 0x3b4046, x, y, z, 0.18, 0.12, 0.16); } for (const y of [0.07, 2.53]) for (const z of [-1.17, 1.17]) k.box('paint', TINT, 0, y, z, 5.9, 0.14, 0.1);
    for (const s of [-1, 1]) k.sheet('paint', TINT, (u, v) => { const n = u * 20, t = n - Math.floor(n), h = u >= 1 ? 0 : t < 0.25 ? 0 : t < 0.375 ? (t - 0.25) * 8 : t < 0.75 ? 1 : t < 0.875 ? (0.875 - t) * 8 : 0; return [(u - 0.5) * 5.8, 0.13 + v * 2.34, s * (1.175 + h * 0.04)]; }, k.lod ? 80 : 160, 1);
    for (const z of [-0.55, 0.55]) { k.box('paint', TINT, -2.99, 1.3, z, 0.05, 2.3, 1.06); for (const q of [-0.25, 0.25]) { k.cyl('steel', 0x9aa1a9, -3.04, 1.3, z + q, 0.02, 0.02, 2.4, { seg: 8 }); k.box('steel', 0x9aa1a9, -3.05, 1.05, z + q + 0.1, 0.03, 0.05, 0.28, { fine: true }); } }
  } },
  lounger: { size: [0.7, 0.8, 1.95], f(k) { for (let i = 0; i < 9; i++) k.box('wood', 0xb58a5a, 0, 0.32, -0.88 + i * 0.13, 0.62, 0.022, 0.1, { c: 0.005 }); for (let i = 0; i < 6; i++) k.box('wood', 0xb58a5a, 0, 0.36 + i * 0.07, 0.3 + i * 0.11, 0.62, 0.022, 0.1, { rx: -0.57, c: 0.005 }); for (const x of [-0.31, 0.31]) { k.box('wood', 0x9a7044, x, 0.29, -0.1, 0.04, 0.06, 1.75); for (const z of [-0.85, 0.65]) k.box('wood', 0x9a7044, x, 0.15, z, 0.05, 0.3, 0.05); } k.box('cloth', TINT, 0, 0.352, -0.37, 0.56, 0.05, 1.12, { c: 0.02 }); k.box('cloth', TINT, 0, 0.58, 0.55, 0.56, 0.05, 0.72, { rx: -0.57, c: 0.02 }); } },
  parasol: { size: [2.6, 2.75, 2.6], far: 150, f(k) { k.cyl('paint', 0xefece4, 0, 1.25, 0, 0.026, 0.022, 2.6, { seg: 10 }); parasol(k, 1.35, 2.1, 0.5); } },
  picnic: { size: [2.0, 0.8, 1.9], f(k) { planks(k, 0x93643a, 0, 0.76, 0, 2.0, 0.85, 5, 0.04); for (const s of [-1, 1]) planks(k, 0x93643a, 0, 0.45, s * 0.78, 2.0, 0.3, 2, 0.04); for (const x of [-0.72, 0.72]) { for (const s of [-1, 1]) k.box('wood', 0x7c5230, x, 0.38, s * 0.42, 0.07, 0.95, 0.1, { rx: s * -0.62 }); k.box('wood', 0x7c5230, x + 0.05, 0.4, 0, 0.05, 0.09, 1.85); k.box('wood', 0x7c5230, x + 0.05, 0.71, 0, 0.05, 0.08, 0.8); } } },
  mailbox: { size: [0.3, 1.3, 0.55], f(k) { k.box('wood', 0x7b5a3c, 0, 0.5, 0, 0.09, 1.0, 0.09); k.box('wood', 0x7b5a3c, 0, 1.0, 0, 0.2, 0.03, 0.46); k.plate('paint', TINT, 0, 0, 0, [[-0.11, 1.02, 0.005], [0.11, 1.02, 0.005], [0.11, 1.2, 0.1], [-0.11, 1.2, 0.1]].map((p) => [p[0], p[1] + (p[1] > 1.1 ? 0.05 : 0), p[2]]), 0.5, { ry: Math.PI / 2, bevel: 0.008 }); k.box('paint', 0xc62828, 0.122, 1.22, 0.08, 0.012, 0.16, 0.03); k.box('steel', 0xb7bcc2, 0, 1.2, -0.262, 0.05, 0.02, 0.02, { fine: true }); } },
  hoop: { size: [1.3, 3.6, 1.2], far: 160, f(k) { k.cyl('iron', 0x4b525a, 0, 1.6, 0, 0.065, 0.055, 3.2, { seg: 12 }); k.rod('iron', 0x4b525a, [[0, 2.9, 0], [0, 3.15, 0.25], [0, 3.15, 0.42]], 0.035, { n: 6 }); k.box('paint', 0xeceae3, 0, 3.15, 0.45, 1.2, 0.8, 0.035); for (const [y, w, h] of [[3.02, 0.5, 0.03], [3.38, 0.5, 0.03]]) k.box('paint', 0xc62828, 0, y, 0.472, w, h, 0.006); for (const x of [-0.24, 0.24]) k.box('paint', 0xc62828, x, 3.2, 0.472, 0.03, 0.38, 0.006); k.put(new THREE.TorusGeometry(0.225, 0.011, 6, 24), 'paint', 0xe4571b, 0, 2.88, 0.73, { rx: Math.PI / 2 }); for (let i = 0; i < 12; i++) { const a = i * 0.5236, b = a + 0.5236; k.rod('cloth', 0xe9e7e0, [[Math.cos(a) * 0.22, 2.87, 0.73 + Math.sin(a) * 0.22], [Math.cos(b) * 0.16, 2.66, 0.73 + Math.sin(b) * 0.16], [Math.cos(a) * 0.13, 2.46, 0.73 + Math.sin(a) * 0.13]], 0.005, { n: 4, fine: true }); } } },
  scooter: { size: [0.65, 1.1, 1.7], far: 120, f(k) {
    if (!k.mobile) { wheel(k, 0, 0.24, -0.6, 0.24, 0.09); wheel(k, 0, 0.24, 0.55, 0.24, 0.1); } k.plate('paint', TINT, 0, 0, 0, [[0.05, 0.3, 0.06], [0.72, 0.38, 0.1], [0.82, 0.62, 0.08], [0.72, 0.74, 0.08], [0.12, 0.7, 0.1]], 0.36, { soft: true, bevel: 0.1 }); k.plate('paint', TINT, 0, 0, 0, [[-0.4, 0.26, 0.05], [0.12, 0.26, 0.04], [0.12, 0.33, 0.04], [-0.32, 0.34, 0.06], [-0.48, 0.92, 0.04], [-0.56, 0.9, 0.04]], 0.34, { soft: true, bevel: 0.03 }); k.plate('paint', TINT, 0, 0, 0, [[-0.86, 0.36, 0.08], [-0.75, 0.52, 0.1], [-0.5, 0.52, 0.08], [-0.36, 0.38, 0.08], [-0.42, 0.46, 0.06], [-0.6, 0.47, 0.08], [-0.78, 0.42, 0.08]], 0.16, { soft: true, bevel: 0.03 });
    k.plate('rubber', 0x1b1c1f, 0, 0, 0, [[0.0, 0.72, 0.04], [0.02, 0.8, 0.05], [0.35, 0.8, 0.05], [0.7, 0.86, 0.05], [0.8, 0.78, 0.04], [0.72, 0.72, 0.04]], 0.28, { soft: true, bevel: 0.05 }); k.rod('steel', 0x8b9299, [[0, 0.26, -0.6], [0, 0.95, -0.46]], 0.028, { n: 2 }); k.plate('paint', TINT, 0, 0, 0, [[-0.62, 0.9, 0.05], [-0.56, 1.05, 0.05], [-0.42, 1.04, 0.05], [-0.42, 0.92, 0.04]], 0.26, { soft: true, bevel: 0.05 }); k.ball('glow', 0xf1ede0, 0, 0.98, -0.59, 0.075, 0.065, 0.03); k.rod('rubber', 0x17181b, [[-0.34, 1.02, -0.36], [-0.14, 1.03, -0.45], [0.14, 1.03, -0.45], [0.34, 1.02, -0.36]], 0.018, { n: 10 }); for (const s of [-1, 1]) { k.rod('steel', 0x8b9299, [[s * 0.24, 1.03, -0.4], [s * 0.3, 1.2, -0.42]], 0.006, { n: 2, fine: true }); k.ball('plastic', 0x15171a, s * 0.31, 1.23, -0.42, 0.055, 0.04, 0.012, { seg: 8, fine: true }); } k.box('glow', 0xa01818, 0, 0.62, 0.8, 0.14, 0.05, 0.03); k.cyl('steel', 0x6b7280, 0.16, 0.24, 0.5, 0.045, 0.04, 0.42, { rx: Math.PI / 2, seg: 10 });
  } },
  picket: { size: [3.6, 1.0, 0.08], f(k) { for (let i = 0; i < 9; i++) k.plate('paint', 0xe9e6dc, -1.6 + i * 0.4, 0, 0, [[-0.05, 0, 0.004], [0.05, 0, 0.004], [0.05, 0.88, 0.01], [0, 1.0, 0.01], [-0.05, 0.88, 0.01]], 0.025, { ry: Math.PI / 2, bevel: 0.004 }); for (const y of [0.28, 0.72]) k.box('paint', 0xdedace, 0, y, 0.03, 3.6, 0.07, 0.03); } },
  boulder: { size: [1.4, 0.9, 1.2], far: 170, f(k) { const R = rng(9), g = new THREE.IcosahedronGeometry(1, k.lod ? 1 : 3), p = g.attributes.position, d = []; for (let i = 0; i < 14; i++) d.push([new THREE.Vector3(R() - 0.5, R() - 0.35, R() - 0.5).normalize(), 0.68 + R() * 0.22]); const v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let r = 1; for (const [n, h] of d) { const q = v.dot(n); if (q > 0.01) r = Math.min(r, h / q); } r += 0.02 * Math.sin(v.x * 9 + v.y * 7) * Math.cos(v.z * 8); p.setXYZ(i, v.x * r * 0.78, v.y * r * 0.62, v.z * r * 0.66); } k.put(toCreasedNormals(g, 0.5), 'stone', TINT, 0, 0.36, 0); } },
  log: { size: [3.2, 0.55, 0.6], far: 130, f(k) { k.lathe('wood', 0x5d4632, 0, 0.27, 0, [[0.0, -1.6], [0.2, -1.6], [0.27, -1.57], [0.25, -0.9], [0.27, -0.2], [0.24, 0.5], [0.25, 1.1], [0.22, 1.58], [0.17, 1.6], [0, 1.6]], { rz: Math.PI / 2, seg: 14 }); for (const s of [-1, 1]) k.cyl('wood', 0xa9865c, s * 1.602, 0.27, 0, 0.17, 0.17, 0.012, { rz: Math.PI / 2, seg: 14, grain: 0 }); k.rod('wood', 0x5d4632, [[0.5, 0.4, 0.05], [0.7, 0.66, 0.2], [0.78, 0.9, 0.26]], 0.05, { n: 5 }); k.rod('wood', 0x5d4632, [[-0.6, 0.3, -0.15], [-0.7, 0.45, -0.4]], 0.045, { n: 3 }); for (let i = 0; i < 5; i++) k.ball('cloth', 0x4f6b2c, -1.1 + i * 0.5, 0.47, (i % 2) * 0.08 - 0.04, 0.24, 0.06, 0.12, { seg: 8, fine: true }); } },
  cactus: { size: [1.4, 3.0, 0.6], far: 200, f(k) { const rib = (pts, r) => { const n = k.lod ? 8 : 20, m = pts.length, V = [], I = []; for (let j = 0; j < m; j++) for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832, R = pts[j][3] * r * (i % 2 ? 1 : 0.82); V.push(pts[j][0] + Math.cos(a) * R * (pts[j][4] ?? 1), pts[j][1] + Math.cos(a) * R * (pts[j][5] ?? 0), pts[j][2] + Math.sin(a) * R); } for (let j = 0; j < m - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; I.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I); g.computeVertexNormals(); k.put(g, 'plastic', 0x4a6b34, 0, 0, 0); }; rib([[0, 0, 0, 0.85], [0, 0.5, 0, 1], [0, 1.6, 0, 1.05], [0, 2.6, 0, 0.95], [0, 2.85, 0, 0.7], [0, 2.97, 0, 0.3], [0, 3.0, 0, 0.01]], 0.24); rib([[0.1, 1.25, 0, 0.8, 0.1, 1], [0.4, 1.27, 0, 0.9, 0.2, 1], [0.58, 1.42, 0, 1, 0.8, 0.55], [0.62, 1.8, 0, 1], [0.62, 2.2, 0, 0.9], [0.62, 2.38, 0, 0.5], [0.62, 2.42, 0, 0.01]], 0.16); rib([[-0.1, 1.6, 0, 0.8, -0.1, 1], [-0.36, 1.62, 0, 0.9, -0.2, 1], [-0.52, 1.75, 0, 1, 0.8, -0.55], [-0.55, 2.05, 0, 1], [-0.55, 2.3, 0, 0.8], [-0.55, 2.4, 0, 0.01]], 0.14); } },
  manhole: { size: [0.8, 0.04, 0.8], far: 70, f(k) { k.cyl('iron', 0x3a3f45, 0, 0.012, 0, 0.4, 0.4, 0.024, { seg: 28 }); k.cyl('iron', 0x2c3035, 0, 0.018, 0, 0.35, 0.35, 0.026, { seg: 28 }); for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (i * i + j * j < 17 && (i + j) % 2) k.box('iron', 0x454b52, i * 0.075, 0.034, j * 0.075, 0.05, 0.008, 0.02, { fine: true, ry: 0.4 }); } },
  handtruck: { size: [0.5, 1.25, 0.5], f(k) { for (const x of [-0.18, 0.18]) k.rod('paint', TINT, [[x, 0.08, 0], [x, 1.05, 0.12], [x * 0.7, 1.2, 0.2]], 0.017, { n: 8 }); for (let i = 0; i < 4; i++) k.box('paint', TINT, 0, 0.25 + i * 0.24, 0.02 + i * 0.03, 0.36, 0.035, 0.015); k.box('steel', 0x9aa1a9, 0, 0.03, -0.14, 0.42, 0.015, 0.28); for (const x of [-0.24, 0.24]) wheel(k, x, 0.13, 0.08, 0.13, 0.05); } },
  parklamp: { size: [0.42, 4.3, 0.42], far: 260, f(k) {
    k.lathe('iron', 0x20252b, 0, 0, 0, [[0, 0], [0.2, 0], [0.2, 0.08], [0.15, 0.14], [0.13, 0.5], [0.1, 0.56], [0.075, 0.75], [0.055, 1.4], [0.045, 3.2], [0.07, 3.25], [0.05, 3.32], [0.05, 3.5], [0.13, 3.58], [0.13, 3.62], [0, 3.62]], { seg: 14 }); k.rod('iron', 0x20252b, [[-0.3, 3.1, 0], [0.3, 3.1, 0]], 0.016, { n: 1 });
    k.lathe('glow', 0xffe2a8, 0, 0, 0, [[0.09, 3.62], [0.15, 4.0], [0, 4.0]], { seg: 6, crease: 0.1 }); for (let i = 0; i < 6; i++) { const a = i * 1.0472; k.rod('iron', 0x20252b, [[Math.sin(a) * 0.095, 3.6, Math.cos(a) * 0.095], [Math.sin(a) * 0.158, 4.02, Math.cos(a) * 0.158]], 0.009, { n: 1 }); } k.lathe('iron', 0x20252b, 0, 0, 0, [[0.2, 3.99], [0.2, 4.02], [0.1, 4.16], [0.04, 4.2], [0.03, 4.28], [0, 4.3]], { seg: 6, crease: 0.1 });
  } },
  foodtruck: { size: [5.3, 3.2, 2.3], far: 320, f(k) { // serving window towards -z, cab at +x
    k.plate('paint', TINT, 0, 0, 0, [[-2.6, 0.55, 0.06], [1.35, 0.55, 0.04], [1.35, 2.95, 0.12], [-2.6, 2.95, 0.12]], 2.2, { ry: Math.PI / 2 * -1 + Math.PI, bevel: 0.05 }); k.plate('paint', TINT, 0, 0, 0, [[1.38, 0.5, 0.03], [2.62, 0.5, 0.1], [2.65, 1.15, 0.12], [2.45, 1.3, 0.1], [1.95, 2.25, 0.12], [1.38, 2.3, 0.05]], 2.05, { ry: Math.PI / 2, bevel: 0.07 });
    k.plate('glass', 0x18232b, 0, 0, 0, [[1.6, 1.3, 0.05], [2.3, 1.3, 0.05], [1.9, 2.1, 0.06], [1.6, 2.12, 0.05]], 2.07, { ry: Math.PI / 2, bevel: 0.01 }); k.box('glass', 0x18232b, 2.225, 1.76, 0, 0.03, 0.85, 1.75, { rz: 0.49 }); k.box('steel', 0xc3c8cd, 2.63, 0.62, 0, 0.12, 0.2, 2.0); for (const z of [-0.75, 0.75]) k.box('glow', 0xf3ead0, 2.65, 0.95, z, 0.04, 0.18, 0.3); k.box('plastic', 0x15181c, 2.655, 0.93, 0, 0.03, 0.16, 0.9);
    k.box('iron', 0x23272c, -0.2, 0.5, 0, 4.9, 0.14, 1.7);
    for (const side of [-1,1]) {
      for (const x of [-1.75, 1.85]) {
        const axis = { rx: Math.PI/2, seg: 20 };
        k.cyl('rubber', 0x1b1b1c, x,.42,side*.985,.42,.42,.28,axis);
        k.cyl('steel', 0x959899, x,.42,side*1.13,.245,.245,.03,axis);
        k.cyl('iron', 0x363636, x,.42,side*1.15,.16,.16,.03,axis);
        k.cyl('steel', 0xadafb1, x,.42,side*1.17,.093,.093,.05,axis);
      }
      k.box('plastic',0x1a1c21,2.18,1.49,side*1.15,.04,.04,.32);
      k.box('iron',0x383939,2.18,1.59,side*1.3,.12,.26,.1);
      k.box('steel',0x979797,1.7,1.19,side*1.04,.16,.04,.04);
    }
    if (!k.lod) rollSign(k);
    k.box('plastic', 0x15181c, -0.75, 1.85, -1.09, 2.5, 1.0, 0.06); k.box('glow', 0xffe7b8, -0.75, 1.9, -1.105, 2.34, 0.86, 0.04); const R = rng(8); for (let i = 0; i < 9; i++) k.box('card', [0xb3261e, 0xe0a11c, 0x2e7d46, 0x7a4a28][i % 4], -1.75 + i * 0.25, 1.62 + R() * 0.1, -1.13, 0.17, 0.26, 0.03, { fine: true }); k.box('steel', 0xaeb4ba, -0.75, 1.32, -1.28, 2.6, 0.04, 0.42); for (let i = 0; i < 3; i++) k.cyl('plastic', [0xb3261e, 0xe0a11c, 0x7a4a28][i], -0.2 + i * 0.1, 1.42, -1.3, 0.03, 0.022, 0.18, { seg: 8, fine: true });
    const o = new PropKit(k.lod); awning(o, 2.7, 0.95, 0, 0, 9); graft(k, o.build(), -0.75, 2.42, -1.55); for (const x of [-2.05, 0.55]) k.rod('steel', 0xaeb4ba, [[x, 1.9, -1.1], [x, 2.38, -1.95]], 0.014, { n: 1 });
    k.box('paint', 0xf3efe6, -0.75, 2.72, -1.115, 2.3, 0.24, 0.02); k.box('paint', 0xb3261e, -0.75, 2.72, -1.128, 1.7, 0.11, 0.01); k.box('paint', 0xf3efe6, -0.6, 0.95, -1.112, 3.7, 0.12, 0.01); k.box('steel', 0x9aa1a9, -1.6, 3.05, 0.3, 0.7, 0.22, 0.7); k.cyl('steel', 0xaeb4ba, -0.4, 3.12, 0.4, 0.13, 0.13, 0.35, { seg: 14 }); k.cyl('steel', 0xaeb4ba, -0.4, 3.33, 0.4, 0.2, 0.05, 0.1, { seg: 14 }); k.box('paint', TINT, -0.6, 1.8, 1.11, 3.6, 1.6, 0.03, { shade: 0.9 });
  } },
  barrier: { size: [1.25, 1.05, 0.5], f(k) { for (const y of [0.45, 0.8]) for (let i = 0; i < 6; i++) k.box('paint', i % 2 ? 0xeceae3 : 0xe4571b, -0.5 + i * 0.2, y, 0, 0.2, 0.2, 0.03, { c: 0.002 }); for (const x of [-0.52, 0.52]) for (const s of [-1, 1]) k.box('iron', 0x8d949c, x, 0.46, s * 0.1, 0.035, 0.96, 0.035, { rx: s * -0.21 }); for (const x of [-0.45, 0.45]) { k.cyl('plastic', 0x15181c, x, 0.94, 0, 0.05, 0.05, 0.05, { seg: 10 }); k.lathe('glow', 0xf0a020, x, 0.96, 0, [[0.05, 0], [0.055, 0.05], [0.03, 0.1], [0, 0.11]], { seg: 10 }); } } },
  // ---- Rangpur: what hangs, stands and rusts in an old Indian street
  auto: { size: [1.3, 1.8, 2.7], far: 130, f(k) { // three-wheeler: black and yellow hood, green body. drives to -z
    const Y = 0xc79a1a, V = 0x2c5a35, K = 0x16181a;
    k.plate('paint', V, 0, 0, 0, [[-0.55, 0.3, 0.03], [1.22, 0.3, 0.06], [1.26, 0.92, 0.08], [0.74, 0.92, 0.05], [0.66, 0.42, 0.06], [-0.55, 0.4, 0.03]], 1.24, { soft: true, bevel: 0.05 });
    k.plate('paint', Y, 0, 0, 0, [[-1.12, 0.5, 0.05], [-1.0, 1.02, 0.08], [-0.82, 1.08, 0.04], [-0.5, 0.42, 0.05], [-0.5, 0.3, 0.03], [-0.98, 0.42, 0.05]], 0.78, { soft: true, bevel: 0.06 });
    for (const x of [-0.6, 0.6]) { k.plate('cloth', K, x, 0, 0, [[0.62, 0.9, 0.02], [1.25, 0.9, 0.04], [1.24, 1.52, 0.1], [0.66, 1.66, 0.04]], 0.03, { bevel: 0.008 }); k.rod('iron', K, [[x * 0.66, 1.05, -0.92], [x * 0.96, 1.62, -0.6], [x, 1.68, 0.1], [x, 1.62, 0.9]], 0.022, { n: 10 }); k.rod('iron', K, [[x, 0.4, -0.35], [x, 1.68, -0.3]], 0.018, { n: 2 }); }
    k.sheet('cloth', Y, (u, v) => [(u - 0.5) * 1.3, 1.64 + 0.09 * Math.sin(Math.min(1, v * 1.15 + 0.1) * 3.0) - 0.035 * (2 * u - 1) ** 2, -0.72 + v * 1.4], 6, 8); k.sheet('cloth', K, (u, v) => [(u - 0.5) * 1.28, 1.69 - 0.77 * v ** 1.7 - 0.03 * (2 * u - 1) ** 2, 0.66 + 0.62 * Math.sin(Math.min(1, v * 1.5) * 1.57)], 6, 8);
    if (!k.mobile) k.box('glass', 0x9fb6bd, 0, 1.34, -0.78, 1.0, 0.5, 0.012, { rx: 0.5 }); k.box('plastic', 0x2a2320, 0, 0.62, 0.42, 1.12, 0.14, 0.42, { c: 0.04 }); k.box('plastic', 0x2a2320, 0, 0.98, 0.68, 1.12, 0.5, 0.1, { c: 0.04 }); k.box('plastic', 0x1d1b1a, 0, 0.66, -0.2, 0.62, 0.12, 0.32, { c: 0.04 });
    k.rod('steel', 0x9a9ea2, [[-0.32, 1.02, -0.62], [0, 1.0, -0.72], [0.32, 1.02, -0.62]], 0.016, { n: 6, fine: true }); k.ball('glass', 0xe9ecec, 0, 0.8, -1.12, 0.1, 0.1, 0.05, { seg: 12 }); k.box('paint', 0xe5e1d2, 0, 0.42, 1.27, 0.5, 0.13, 0.015); for (const x of [-0.5, 0.5]) k.box('plastic', 0x9c1f18, x, 0.72, 1.27, 0.1, 0.16, 0.02);
    if (!k.mobile) for (const [x, z] of [[0, -0.92], [-0.52, 0.82], [0.52, 0.82]]) { k.cyl('rubber', 0x121314, x, 0.22, z, 0.22, 0.22, 0.13, { rz: Math.PI / 2, seg: 18 }); k.cyl('steel', 0x8b8f94, x, 0.22, z, 0.11, 0.11, 0.14, { rz: Math.PI / 2, seg: 12 }); } } },
  posters: { size: [2.2, 1.6, 0.03], far: 60, f(k, seed = 3) { // bills pasted over each other, half of them torn off
    const R = rng(seed); for (let i = 0; i < (k.lod ? 7 : 13); i++) { const w = 0.3 + R() * 0.3, h = w * (1.1 + R() * 0.5), x = (R() - 0.5) * (2.1 - w), y = h / 2 + R() * (1.55 - h), c = [0xcfc4a6, 0xb9ad92, 0xa8432f, 0xc0902c, 0xd6cfbc, 0x8a9a9c, 0xc4b48c][Math.floor(R() * 7)], a = (R() - 0.5) * 0.22, z = -0.004 - i * 0.0012; if (R() < 0.3) { k.box('card', 0xb5ab95, x, y, z, w * (0.3 + R() * 0.4), h * 0.4, 0.002, { rz: a * 4, c: 0.0004 }); continue; } k.box('card', c, x, y, z, w, h, 0.002, { rz: a, c: 0.0004 }); k.box('card', [0x7a1f18, 0x23282d, 0x1f3f66][i % 3], x, y + h * 0.27, z - 0.0015, w * 0.8, h * 0.17, 0.001, { rz: a, c: 0.0002 }); k.box('card', 0x4a443a, x, y - h * 0.08, z - 0.0015, w * 0.55, h * 0.32, 0.001, { rz: a, fine: true, c: 0.0002 }); for (let j = 0; j < 2; j++) k.box('card', 0x3a352c, x, y - h * (0.32 + j * 0.08), z - 0.0015, w * 0.7, h * 0.025, 0.001, { rz: a, fine: true, c: 0.0002 }); } } },
  channel: { size: [1.4, 2.3, 0.14], far: 75, f(k) { // collapsible steel gate
    k.box('plastic', 0x15120f, 0, 1.15, -0.01, 1.36, 2.26, 0.01); for (const y of [0.04, 2.26]) k.box('iron', 0x4a4f54, 0, y, -0.06, 1.4, 0.06, 0.1); for (let i = 0; i <= 11; i++) k.box('iron', 0x565c61, -0.66 + i * 0.12, 1.15, -0.06, 0.022, 2.2, 0.03, { fine: i % 2 === 1, c: 0.003 }); for (let i = 0; i < 11; i++) for (const y of [0.45, 1.15, 1.85]) for (const s of [-1, 1]) k.box('iron', 0x4a4f54, -0.6 + i * 0.12, y, -0.08, 0.012, 0.34, 0.006, { rz: s * 0.36, fine: true, c: 0.001 }); k.box('steel', 0xa88a4a, 0.1, 1.1, -0.1, 0.07, 0.09, 0.04); } },
  rebar: { size: [0.34, 1.5, 0.34], far: 120, f(k) { k.box('stone', 0x8d8a84, 0, 0.2, 0, 0.28, 0.4, 0.28); const R = rng(8); for (const x of [-0.1, 0.1]) for (const z of [-0.1, 0.1]) k.rod('iron', 0x6e4330, [[x, 0.3, z], [x + 0.01, 0.9, z], [x + (R() - 0.5) * 0.2, 1.3 + R() * 0.25, z + (R() - 0.5) * 0.2]], 0.011, { n: 4 }); for (const y of [0.55, 0.8]) for (const s of [-1, 1]) { k.box('iron', 0x6e4330, 0, y, s * 0.105, 0.22, 0.012, 0.012, { fine: true, c: 0.002 }); k.box('iron', 0x6e4330, s * 0.105, y, 0, 0.012, 0.012, 0.22, { fine: true, c: 0.002 }); } } },
  coil: { size: [1.2, 1.0, 0.3], far: 60, f(k) { // junction box with a bird's nest of cables
    const R = rng(17); k.box('iron', 0x6a6d6c, 0, 0.55, -0.09, 0.3, 0.42, 0.16); for (let i = 0; i < 9; i++) { const a = -0.55 + R() * 0.3, b = 0.25 + R() * 0.3, y = 0.3 + R() * 0.5, q = 0.12 + R() * 0.3; k.rod('rubber', 0x0c0d0f, [[a, 0.75 + R() * 0.2, -0.05], [a * 0.5, y - q, -0.14 - R() * 0.08], [0, y, -0.19], [b * 0.6, y - q * 0.8, -0.13], [b, 0.8 + R() * 0.15, -0.05]], 0.008, { n: 12, fine: i > 4 }); } k.put(new THREE.TorusGeometry(0.15, 0.022, 5, 16), 'rubber', 0x0c0d0f, 0.3, 0.32, -0.1, {}); k.rod('rubber', 0x0c0d0f, [[-0.1, 0.35, -0.1], [-0.13, 0.05, -0.08], [-0.06, -0.3, -0.05]], 0.01, { n: 6, fine: true }); } },
  neon: { size: [0.16, 1.8, 1.0], far: 160, f(k) { // blade sign across the pavement
    k.box('plastic', 0x1a1012, 0, 0.9, -0.55, 0.1, 1.76, 0.82); for (const y of [0.3, 1.5]) k.box('iron', 0x33373c, 0, y, -0.08, 0.04, 0.04, 0.2); const R = rng(5); for (const s of [-1, 1]) { for (const y of [0.05, 1.75]) k.box('glow', TINT, s * 0.055, y, -0.55, 0.02, 0.03, 0.78); for (const z of [-0.16, -0.94]) k.box('glow', TINT, s * 0.055, 0.9, z, 0.02, 1.7, 0.03); for (let i = 0; i < 4; i++) { const y = 0.3 + i * 0.4; k.box('glow', TINT, s * 0.056, y + 0.14, -0.55, 0.014, 0.04, 0.5); for (let j = 0; j < 3; j++) k.box('glow', TINT, s * 0.056, y - 0.01 - R() * 0.03, -0.74 + j * 0.19, 0.014, 0.24 - R() * 0.08, 0.045); if (R() < 0.6) k.box('glow', TINT, s * 0.056, y, -0.62, 0.014, 0.04, 0.2); } } } },
  // ---- parts of houses: the wall is the plane z = 0, they stick out towards -z (lift: built 1 m up, so no ground dirt on them)
  hdoor: { size: [1.15, 2.15, 0.2], far: 75, f(k) {
    for (const x of [-0.52, 0.52]) k.box('wood', 0x4a3322, x, 1.07, -0.05, 0.1, 2.14, 0.14); k.box('wood', 0x4a3322, 0, 2.1, -0.05, 1.14, 0.1, 0.14); k.box('paint', TINT, 0, 1.03, -0.03, 0.94, 2.04, 0.05); for (const x of [-0.235, 0.235]) for (const [y, h] of [[0.42, 0.62], [1.08, 0.5], [1.66, 0.46]]) { k.box('paint', TINT, x, y, -0.06, 0.38, h, 0.03, { shade: 0.86, c: 0.012 }); k.box('paint', TINT, x, y, -0.072, 0.26, h - 0.13, 0.03, { c: 0.01 }); }
    k.box('paint', TINT, 0, 1.03, -0.062, 0.03, 2.02, 0.03, { shade: 0.7 }); k.box('steel', 0x8b8f94, 0.05, 1.1, -0.095, 0.2, 0.03, 0.02); k.box('steel', 0xb08a3a, 0.02, 1.03, -0.105, 0.055, 0.075, 0.025); for (const x of [-0.12, 0.13]) k.put(new THREE.TorusGeometry(0.035, 0.007, 5, 12), 'steel', 0xa88a4a, x, 1.3, -0.1, { fine: true }); } },
  hwin: { size: [1.1, 1.0, 0.3], far: 75, f(k) { win(k, 0x111820); } }, hwinlit: { size: [1.1, 1.0, 0.3], far: 75, f(k) { win(k, 0xffd58a, 'glow'); } },
  hwinopen: { size: [1.9, 1.0, 0.5], far: 75, f(k) { win(k, 0x111820); for (const s of [-1, 1]) { const c = Math.cos(0.75), q = Math.sin(0.75), cx = s * (0.5 + 0.2 * c), cz = -0.08 - 0.2 * q; for (const o of [-0.19, 0.19]) k.box('paint', TINT, cx + o * c * s, 0.5, cz - o * q, 0.045, 0.86, 0.03, { ry: s * 0.75 }); for (const y of [0.09, 0.5, 0.91]) k.box('paint', TINT, cx, y, cz, 0.42, 0.045, 0.03, { ry: s * 0.75 }); for (let i = 0; i < 12; i++) if (i !== 6) k.box('paint', TINT, cx, 0.135 + i * 0.066, cz, 0.35, 0.05, 0.008, { ry: s * 0.75, rx: 0.5, shade: 0.88, fine: true }); } } },
  shutter: { size: [2.8, 2.3, 0.25], far: 90, f(k) {
    k.sheet('paint', TINT, (u, v) => [(u - 0.5) * 2.66, 2.04 * v + 0.05, -0.04 - 0.022 * Math.abs(Math.sin(v * 26 * Math.PI)) ** 0.7], 1, k.lod ? 8 : 104); k.box('iron', 0x4b5056, 0, 2.19, -0.12, 2.8, 0.22, 0.24, { c: 0.03 }); for (const x of [-1.36, 1.36]) k.box('iron', 0x4b5056, x, 1.05, -0.05, 0.07, 2.1, 0.09); k.box('iron', 0x3b4046, 0, 0.05, -0.07, 2.66, 0.09, 0.05); for (const x of [-0.8, 0.8]) { k.box('steel', 0x9aa1a9, x, 0.14, -0.085, 0.14, 0.04, 0.03, { fine: true }); k.box('steel', 0xb08a3a, x, 0.08, -0.11, 0.05, 0.07, 0.025, { fine: true }); } k.box('steel', 0x9aa1a9, 0, 1.0, -0.08, 0.2, 0.03, 0.04, { fine: true }); } },
  shopfront: { size: [2.8, 2.3, 0.7], far: 90, f(k) { // open kirana shop
    k.box('plastic', 0x1b1510, 0, 1.15, -0.02, 2.7, 2.28, 0.03); for (const x of [-1.36, 1.36]) k.box('wood', 0x5a3d27, x, 1.15, -0.12, 0.08, 2.3, 0.24); k.box('iron', 0x4b5056, 0, 2.24, -0.14, 2.8, 0.14, 0.28, { c: 0.03 });
    for (let s = 0; s < 4; s++) { k.box('wood', 0x7a5232, 0, 0.92 + s * 0.31, -0.1, 2.6, 0.025, 0.16); packets(k, 2.55, 0.935 + s * 0.31, -0.1, 11 + s, 0.25); } k.box('glow', 0xf4f1dd, 0, 2.13, -0.22, 1.2, 0.035, 0.035);
    k.box('paint', TINT, 0, 0.42, -0.42, 2.2, 0.82, 0.42); k.box('glass', 0x9fb6bd, 0, 0.5, -0.635, 1.9, 0.5, 0.01); k.box('wood', 0x7a5232, 0, 0.84, -0.42, 2.26, 0.03, 0.48); packets(k, 1.8, 0.28, -0.6, 31, 0.3); for (let i = 0; i < 6; i++) k.cyl('glass', [0xc88a3a, 0xa04a2a, 0xd9cfb8, 0x6d8a3a][i % 4], -0.9 + i * 0.17, 0.96, -0.45, 0.06, 0.06, 0.2, { seg: 10, fine: true });
    for (let i = 0; i < 9; i++) k.box('plastic', [0xc79a2a, 0xa8281f, 0x23508c, 0x2f6b3f][i % 4], -1.1 + i * 0.275, 1.86, -0.3, 0.1, 0.5, 0.02, { fine: true, c: 0.002 }); for (const x of [-0.7, 0.1]) { k.box('card', 0xb39a6d, x + 0.9, 0.22, -0.72, 0.4, 0.44, 0.34, { c: 0.06, fine: true }); } } },
  signboard: { size: [2.8, 0.62, 0.16], far: 110, f(k, seed = 21) { k.box('paint', TINT, 0, 0.31, -0.06, 2.74, 0.58, 0.05); for (const y of [0.02, 0.6]) k.box('iron', 0x55504a, 0, y, -0.07, 2.8, 0.04, 0.08); for (const x of [-1.38, 1.38]) k.box('iron', 0x55504a, x, 0.31, -0.07, 0.04, 0.6, 0.08); lettering(k, 'paint', 0xf5efdf, -1.0, 0.47, -0.089, 1.85, 0.25, seed); lettering(k, 'paint', 0xf0d27a, -0.75, 0.165, -0.089, 1.3, 0.09, seed + 23); k.ball('paint', 0xf0d27a, -1.12, 0.3, -0.085, 0.15, 0.15, 0.012, { seg: 14 }); } },
  signplain: { size: [2.8, 0.62, 0.16], far: 110, f(k, seed = 5) { k.box('paint', 0xf1ead8, 0, 0.31, -0.06, 2.74, 0.58, 0.05); for (const y of [0.02, 0.6]) k.box('paint', TINT, 0, y, -0.07, 2.8, 0.06, 0.08); lettering(k, 'paint', TINT, -1.25, 0.48, -0.089, 2.4, 0.3, seed); k.box('paint', 0x2a2c30, 0, 0.1, -0.088, 1.5, 0.035, 0.004, { fine: true }); } },
  acunit: { size: [0.82, 0.6, 0.4], far: 110, f(k) { k.box('paint', 0xd9d6cc, 0, 0.32, -0.23, 0.8, 0.54, 0.3, { c: 0.025 }); k.cyl('plastic', 0x1b1e22, -0.12, 0.32, -0.385, 0.215, 0.215, 0.012, { rx: Math.PI / 2, seg: 24 }); for (let i = 1; i < 5; i++) k.put(new THREE.TorusGeometry(0.045 * i, 0.005, 4, 20), 'steel', 0xa9adb0, -0.12, 0.32, -0.395, { fine: true }); for (let i = 0; i < 4; i++) k.box('steel', 0xa9adb0, -0.12, 0.32, -0.396, 0.42, 0.008, 0.006, { rz: i * 0.785, fine: true }); for (const x of [-0.3, 0.3]) { k.box('iron', 0x4b5056, x, 0.03, -0.2, 0.04, 0.04, 0.4); k.box('iron', 0x4b5056, x, -0.12, -0.17, 0.03, 0.4, 0.03, { rx: -0.75 }); } k.rod('rubber', 0x2a2c30, [[0.36, 0.25, -0.2], [0.46, 0.15, -0.12], [0.44, -0.35, -0.03]], 0.016, { n: 8 }); } },
  railing: { size: [2.8, 1.0, 1.3], far: 100, f(k) { // balcony rail, open towards the wall
    for (const y of [0.98, 0.1]) { k.rod('iron', TINT, [[-1.37, y, 0], [-1.37, y, -1.27], [1.37, y, -1.27], [1.37, y, 0]], y > 0.5 ? 0.024 : 0.014, { n: 24, tension: 0 }); } for (let i = 0; i <= 18; i++) { const x = -1.37 + i * 0.1522; k.rod('iron', TINT, [[x, 0, -1.27], [x, 0.98, -1.27]], i % 6 ? 0.009 : 0.02, { n: 1, fine: i % 3 !== 0 }); if (i % 3 === 1 && i < 18) k.put(new THREE.TorusGeometry(0.06, 0.007, 4, 14), 'iron', TINT, x + 0.076, 0.55, -1.27, { fine: true }); } for (const s of [-1, 1]) for (let i = 1; i < 9; i++) k.rod('iron', TINT, [[s * 1.37, 0, -i * 0.142], [s * 1.37, 0.98, -i * 0.142]], 0.009, { n: 1, fine: i % 2 === 1 }); } },
  sintex: { size: [1.45, 1.75, 1.45], far: 260, f(k) { k.lathe('plastic', TINT, 0, 0, 0, [[0, 0], [0.68, 0], [0.7, 0.05], [0.68, 0.1], [0.7, 0.15], [0.68, 0.34], [0.715, 0.38], [0.68, 0.42], [0.68, 0.7], [0.715, 0.74], [0.68, 0.78], [0.68, 1.05], [0.715, 1.09], [0.68, 1.13], [0.66, 1.3], [0.5, 1.45], [0.24, 1.56], [0.24, 1.6], [0.27, 1.6], [0.27, 1.68], [0.1, 1.73], [0, 1.73]], { seg: 26, crease: 0.9 }); k.box('paint', 0xe8e3d4, 0, 0.9, -0.69, 0.55, 0.2, 0.02, { fine: true }); k.rod('plastic', 0xd9d6cc, [[0.6, 0.12, -0.35], [0.8, 0.12, -0.45], [0.82, -0.3, -0.46]], 0.028, { n: 8 }); } },
  dish: { size: [1.0, 1.25, 1.0], far: 130, f(k) { const g = new THREE.LatheGeometry([[0, 0], [0.2, 0.02], [0.38, 0.09], [0.48, 0.16], [0.485, 0.15], [0.38, 0.075], [0.2, 0.0], [0, -0.02]].map(([a, b]) => new THREE.Vector2(a, b)), k.lod ? 8 : 26); k.put(g, 'paint', 0xc9c8c2, 0, 0.8, 0, { rx: -0.95 }); k.cyl('iron', 0x6b7075, 0, 0.38, 0.12, 0.025, 0.025, 0.78, { seg: 8 }); k.box('stone', 0x8f8c86, 0, 0.03, 0.12, 0.34, 0.06, 0.34); k.rod('iron', 0x6b7075, [[0, 0.5, -0.33], [0, 0.95, -0.55]], 0.011, { n: 1 }); k.box('plastic', 0xe5e2d8, 0, 0.98, -0.53, 0.06, 0.06, 0.13, { rx: 0.6 }); } },
  tinroof: { size: [4, 0.1, 4], far: 90, f(k, nv = 1) { for (const s of [-1, 1]) k.sheet('paint', TINT, (u, v) => [(u - 0.5) * 4, 0.05 + 0.028 * Math.sin(u * 26 * 6.2832) + (s > 0 ? 0.022 : 0), s > 0 ? v * 2.1 - 0.1 : v * 2 - 2], k.lod ? 26 : 156, nv, { shade: s > 0 ? 1 : 0.9 }); if (nv === 1) for (const z of [-1.7, -0.1, 1.7]) for (let i = 0; i < 9; i++) k.cyl('iron', 0x4a4340, -1.8 + i * 0.45, 0.09, z, 0.022, 0.012, 0.03, { seg: 6, fine: true }); } },
  shirt: { size: [0.55, 0.75, 0.08], far: 70, f(k) { const o = (u) => 0.012 * Math.sin(u * 19) + 0.008 * Math.sin(u * 41); k.sheet('cloth', TINT, (u, v) => [(u - 0.5) * (0.42 + 0.03 * Math.sin(v * 5)), 0.74 - v * 0.7, o(u) * (0.4 + v)], 12, 5); for (const s of [-1, 1]) k.sheet('cloth', TINT, (u, v) => [s * (0.19 + u * 0.13 + v * 0.015), 0.74 - u * 0.05 - v * 0.34, 0.01 * Math.sin(v * 12 + u * 5)], 3, 4, { shade: 0.88 }); for (const x of [-0.17, 0.17]) k.box('plastic', 0xb58a5a, x, 0.745, 0, 0.014, 0.07, 0.016, { fine: true }); } },
  sari: { size: [0.62, 1.35, 0.1], far: 70, f(k) { k.sheet('cloth', TINT, (u, v) => [(u - 0.5) * 0.6, 1.34 - v * (1.28 + 0.04 * Math.sin(u * 9)), (0.014 * Math.sin(u * 31) + 0.012 * Math.sin(u * 13 + 1)) * (0.5 + v)], 22, 6); for (const v0 of [0.86, 0.93]) k.sheet('cloth', 0xc79a2a, (u, v) => [(u - 0.5) * 0.602, 1.34 - (v0 + v * 0.03) * (1.28 + 0.04 * Math.sin(u * 9)), (0.014 * Math.sin(u * 31) + 0.012 * Math.sin(u * 13 + 1)) * (0.5 + v0) - 0.004], 22, 1, { fine: true }); } },
  basin: { size: [0.8, 0.32, 0.55], f(k) { k.plate('plastic', TINT, 0, 0, 0, [[-0.24, 0, 0.04], [0.24, 0, 0.04], [0.27, 0.3, 0.01], [-0.27, 0.3, 0.01]], 0.78, { soft: true, bevel: 0.03 }); k.box('glass', 0xb8d3dc, 0, 0.312, 0, 0.7, 0.012, 0.46); for (let i = 0; i < 12; i++) k.ball('plastic', 0xeef3f5, -0.28 + (i % 4) * 0.18, 0.32, -0.14 + Math.floor(i / 4) * 0.14, 0.07, 0.03, 0.06, { seg: 7, fine: true }); } },
  bucket: { size: [0.38, 0.4, 0.38], f(k) { k.lathe('plastic', TINT, 0, 0, 0, [[0, 0], [0.13, 0], [0.18, 0.36], [0.195, 0.37], [0.195, 0.39], [0.17, 0.385], [0.125, 0.02], [0, 0.02]], { seg: 20 }); k.cyl('glass', 0xa9c4cc, 0, 0.3, 0, 0.16, 0.16, 0.006, { seg: 16 }); k.rod('steel', 0xb7bcc2, [[-0.185, 0.36, 0], [-0.15, 0.3, -0.17], [0.15, 0.3, -0.17], [0.185, 0.36, 0]], 0.006, { n: 12, fine: true }); } },
  giant: { size: [5.2, 24, 5.2], far: 420, f(k) { // jungle giant: a fluted trunk running out into plank buttresses
    const n = k.lod ? 14 : 44, m = k.lod ? 7 : 20, V = [], I = [], R = rng(6), ph = [0.2, 1.35, 2.4, 3.6, 4.9].map((a) => a + R() * 0.3), am = ph.map(() => 0.8 + R() * 0.45);
    for (let j = 0; j <= m; j++) { const t = (j / m) ** 1.9, y = t * 24.5 - 0.5, r0 = 1.18 - 0.42 * t + 0.12 * Math.sin(t * 9); for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832; let r = r0 * (1 + 0.05 * Math.sin(a * 7 + y * 0.12) + 0.03 * Math.sin(a * 13 - y * 0.2)); ph.forEach((p, q) => { let d = Math.abs(a - p) % 6.2832; d = Math.min(d, 6.2832 - d); const e = Math.max(0, 1 - y / (5.6 * am[q])); r += 1.75 * am[q] * e * e * Math.exp(-((d / 0.13) ** 2)) + 0.35 * e * Math.exp(-((d / 0.4) ** 2)); }); V.push(Math.cos(a) * r, y, Math.sin(a) * r); } }
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i; I.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I); g.computeVertexNormals(); k.put(g, 'wood', 0x5b4633, 0, 0, 0, { grain: 1 });
    for (let i = 0; i < 5; i++) { const a = i * 1.3 + 0.7; k.rod('wood', 0x4a5a2c, [[Math.cos(a) * 1.3, 0.3, Math.sin(a) * 1.3], [Math.cos(a + 0.5) * 1.35, 6, Math.sin(a + 0.5) * 1.35], [Math.cos(a + 1.3) * 1.15, 13, Math.sin(a + 1.3) * 1.15], [Math.cos(a + 1.6) * 1.0, 22, Math.sin(a + 1.6) * 1.0]], 0.07, { n: 18 }); } } },
  // ---- things that break (SmashProps): fitted to the size asked for
  bag: { size: [0.65, 0.62, 0.6], f(k) { const g = new THREE.SphereGeometry(1, k.lod ? 8 : 20, k.lod ? 6 : 14), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), w = 1 + 0.07 * Math.sin(a * 5 + y * 4) + 0.05 * Math.sin(a * 11 - y * 9) * (1 - y * y), t = y > 0.55 ? 1 - ((y - 0.55) / 0.45) ** 1.3 * 0.82 : 1; p.setXYZ(i, x * w * t * 0.31, y < -0.72 ? -0.2 : y * 0.27, z * w * t * 0.29); } g.computeVertexNormals(); k.put(g, 'plastic', TINT, 0, 0.2, 0); for (let i = 0; i < 5; i++) { const a = i * 1.257; k.plate('plastic', TINT, Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03, [[-0.03, 0.44, 0.01], [0.03, 0.44, 0.01], [0.08, 0.6, 0.02], [0.0, 0.57, 0.02], [-0.07, 0.61, 0.02]], 0.008, { ry: a, rz: 0.0, fine: true }); } k.cyl('plastic', 0xd9d4c8, 0, 0.455, 0, 0.045, 0.045, 0.025, { seg: 8, fine: true }); } },
  carton: { size: [0.7, 0.5, 0.55], f(k) { k.box('card', TINT, 0, 0.24, 0, 0.7, 0.48, 0.55, { c: 0.006 }); k.box('card', TINT, 0, 0.485, -0.139, 0.7, 0.012, 0.272, { shade: 0.93 }); k.box('card', TINT, 0, 0.485, 0.139, 0.7, 0.012, 0.272, { shade: 1.04 }); k.box('plastic', 0xb59a6a, 0, 0.494, 0, 0.71, 0.004, 0.06); for (const s of [-1, 1]) k.box('plastic', 0xb59a6a, s * 0.352, 0.41, 0, 0.004, 0.16, 0.06); k.box('card', 0xefe9dc, 0.12, 0.26, -0.277, 0.2, 0.13, 0.004); k.box('card', 0x2a2c30, -0.2, 0.14, -0.277, 0.1, 0.08, 0.004, { fine: true }); } },
  crate: { size: [0.7, 0.6, 0.7], f(k) { k.box('wood', 0x2c1f14, 0, 0.3, 0, 0.62, 0.54, 0.62); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { k.box('wood', TINT, 0, 0.08 + i * 0.147, s * 0.325, 0.68, 0.125, 0.025, { c: 0.005 }); k.box('wood', TINT, s * 0.325, 0.08 + i * 0.147, 0, 0.025, 0.125, 0.63, { c: 0.005 }); } for (const x of [-1, 1]) for (const z of [-1, 1]) k.box('wood', TINT, x * 0.33, 0.3, z * 0.335, 0.06, 0.6, 0.03, { shade: 0.8 }); planks(k, TINT, 0, 0.585, 0, 0.68, 0.68, 5, 0.025); } },
  tyre: { size: [0.62, 0.22, 0.62], f(k) { k.lathe('rubber', TINT, 0, 0, 0, [[0.18, 0.03], [0.21, 0.005], [0.28, 0.0], [0.305, 0.03], [0.31, 0.11], [0.305, 0.19], [0.28, 0.22], [0.21, 0.215], [0.18, 0.19], [0.195, 0.11], [0.18, 0.03]], { seg: 26, crease: 1 }); for (let i = 0; i < 22; i++) { const a = i * 0.2856; k.box('rubber', TINT, Math.cos(a) * 0.31, 0.11, Math.sin(a) * 0.31, 0.012, 0.17, 0.05, { ry: -a, rx: 0, rz: 0, shade: 1.3, fine: true, c: 0.003 }); } } },
  dumpster: { size: [2.0, 1.4, 1.15], far: 150, f(k) {
    k.plate('paint', TINT, 0, 0, 0, [[-0.44, 0.14, 0.02], [0.52, 0.14, 0.02], [0.55, 1.3, 0.02], [-0.55, 1.06, 0.02]], 1.9, { bevel: 0.012 }); for (let i = 0; i < 6; i++) { const x = -0.8 + i * 0.32; k.box('paint', TINT, x, 0.62, -0.515, 0.06, 0.86, 0.05, { rx: 0.118, shade: 0.88 }); } k.box('paint', TINT, 0, 1.05, -0.56, 1.96, 0.07, 0.07); for (const s of [-1, 1]) { k.box('paint', TINT, s * 0.97, 1.18, 0, 0.06, 0.06, 1.14, { rx: -0.215 }); k.box('iron', 0x3b4046, s * 0.99, 0.75, 0, 0.08, 0.14, 0.5); for (const z of [-0.36, 0.42]) { k.cyl('rubber', 0x15161a, s * 0.8, 0.075, z, 0.075, 0.075, 0.05, { rz: Math.PI / 2, seg: 12 }); } }
    for (const s of [-1, 1]) { k.box('plastic', 0x1a1d21, s * 0.475, 1.215, 0.0, 0.92, 0.035, 1.16, { rx: -0.215, c: 0.012 }); for (const q of [-0.25, 0, 0.25]) k.box('plastic', 0x24282d, s * 0.475 + q, 1.24, 0, 0.05, 0.03, 0.95, { rx: -0.215, fine: true }); } k.box('paint', 0xe9e4d6, 0.45, 0.72, -0.512, 0.4, 0.2, 0.006, { rx: 0.118 });
  } },
  table: { size: [2.6, 0.8, 1.1], f(k) { planks(k, TINT, 0, 0.78, 0, 2.6, 1.1, 6, 0.04); for (const x of [-1.22, 0, 1.22]) for (const z of [-0.47, 0.47]) k.box('wood', TINT, x, 0.38, z, 0.07, 0.77, 0.07, { shade: 0.75 }); for (const z of [-0.47, 0.47]) k.box('wood', TINT, 0, 0.7, z, 2.5, 0.09, 0.035, { shade: 0.8 }); planks(k, TINT, 0, 0.2, 0, 2.5, 0.95, 4, 0.025); for (let i = 0; i < 5; i++) k.box(i % 2 ? 'cloth' : 'wood', i % 2 ? 0xb39a6d : 0x8a6a44, -1.0 + i * 0.5, 0.38, 0.05, 0.4, 0.32, 0.6, { c: 0.03, fine: true }); k.sheet('cloth', 0x5a6f86, (u, v) => [-1.31 + u * 2.62, 0.79 - v * 0.34 - 0.02 * Math.sin(u * 40), -0.565 - 0.015 * Math.sin(u * 60) * v], 40, 2); } },
  counter: { size: [3.0, 0.9, 1.2], f(k) { k.box('paint', TINT, 0, 0.43, 0, 2.92, 0.84, 1.12); for (let i = 0; i < 5; i++) k.box('paint', TINT, -1.17 + i * 0.585, 0.45, -0.565, 0.5, 0.66, 0.02, { shade: 0.82 }); k.box('steel', 0xaeb4ba, 0, 0.88, 0, 3.0, 0.04, 1.2); k.box('paint', 0xe9b21c, 0, 0.79, -0.57, 2.92, 0.07, 0.02); } },
  post: { size: [0.08, 2.4, 0.08], f(k) { k.cyl('wood', TINT, 0, 1.2, 0, 0.034, 0.03, 2.4, { seg: 9 }); for (const y of [0.5, 1.1, 1.7, 2.2]) k.cyl('wood', TINT, 0, y, 0, 0.038, 0.038, 0.02, { seg: 9, shade: 0.7, fine: true }); } },
  awning: { size: [3.1, 0.1, 1.9], far: 150, f(k) { awning(k, 3.1, 1.9, 0.12, 0.0); } },
  parasoltop: { size: [2.2, 0.1, 2.2], far: 150, f(k) { parasol(k, 1.25, -0.12, 0.4); } },
  produce: { size: [0.45, 0.45, 0.46], f(k) { for (const z of [-0.215, 0.215]) for (let i = 0; i < 3; i++) k.box('wood', 0x9a7447, 0, 0.045 + i * 0.075, z, 0.45, 0.06, 0.014, { c: 0.003 }); for (const x of [-0.218, 0.218]) for (let i = 0; i < 3; i++) k.box('wood', 0x9a7447, x, 0.045 + i * 0.075, 0, 0.014, 0.06, 0.42, { c: 0.003 }); k.box('wood', 0x3b2a1b, 0, 0.1, 0, 0.42, 0.18, 0.41); const o = new PropKit(k.lod); heap(o, 'food', TINT, 0.44, 0.42, 0.17, 0.043, 34, 3); const g = o.build(); graft(k, g, 0, 0.19, 0); } },
  heap: { size: [0.9, 0.42, 1.7], f(k) { heap(k, 'food', TINT, 0.95, 1.8, 0.34, 0.062, 74, 8); } },
  scale: { size: [0.35, 0.3, 0.3], f(k) { k.box('paint', 0x5b6f86, 0, 0.07, 0, 0.33, 0.12, 0.24); k.box('glow', 0x9fd08a, 0, 0.08, -0.123, 0.14, 0.04, 0.004); k.cyl('steel', 0xc3c8cd, 0, 0.15, 0, 0.16, 0.17, 0.02, { seg: 18 }); k.ball('food', 0xb03a2e, 0.03, 0.2, 0, 0.045, 0.04, 0.045, { seg: 8, fine: true }); k.ball('food', 0xb03a2e, -0.05, 0.2, 0.03, 0.045, 0.04, 0.045, { seg: 8, fine: true }); } },
  board: { size: [1.8, 0.42, 0.06], f(k) { k.box('wood', 0x6b4426, 0, 0.21, 0, 1.8, 0.42, 0.035); k.box('paint', TINT, 0, 0.21, -0.012, 1.72, 0.34, 0.03); k.box('paint', 0xc0392b, 0, 0.3, -0.029, 1.1, 0.07, 0.004); for (let i = 0; i < 3; i++) { k.box('paint', 0x6d5b3f, -0.55 + i * 0.55, 0.2, -0.029, 0.36, 0.035, 0.004, { fine: true }); k.box('paint', 0x6d5b3f, -0.55 + i * 0.55, 0.12, -0.029, 0.24, 0.035, 0.004, { fine: true }); } } },
  glasscase: { size: [1.3, 0.55, 0.9], f(k) { k.box('steel', 0xaeb4ba, 0, 0.02, 0, 1.3, 0.04, 0.9); for (const x of [-0.635, 0.635]) for (const z of [-0.435, 0.435]) k.box('steel', 0xaeb4ba, x, 0.28, z, 0.025, 0.54, 0.025); for (const z of [-0.435, 0.435]) k.box('steel', 0xaeb4ba, 0, 0.54, z, 1.3, 0.025, 0.025); for (const x of [-0.635, 0.635]) k.box('steel', 0xaeb4ba, x, 0.54, 0, 0.025, 0.025, 0.88); k.box('steel', 0xc3c8cd, 0, 0.29, 0.1, 1.25, 0.012, 0.6); const R = rng(4), c = [0xb8701f, 0xd08a2c, 0x9b4a1c]; for (let i = 0; i < 26; i++) k.put(new THREE.ConeGeometry(0.055, 0.07, 3), 'food', c[i % 3], -0.55 + (i % 9) * 0.137, i < 18 ? 0.075 : 0.33, (i < 18 ? -0.25 + Math.floor(i / 9) * 0.3 : 0.1) + R() * 0.05, { ry: R() * 6, fine: true }); k.box('glass', 0xa9c4cc, 0, 0.55, 0, 1.24, 0.008, 0.84); } },
  kadhai: { size: [0.85, 0.3, 0.85], f(k) { k.lathe('iron', 0x25282c, 0, 0, 0, [[0, 0.05], [0.17, 0.07], [0.3, 0.13], [0.39, 0.24], [0.41, 0.24], [0.32, 0.11], [0.18, 0.04], [0, 0.02]], { seg: 24, crease: 1 }); k.cyl('glass', 0x9a6a1c, 0, 0.185, 0, 0.33, 0.35, 0.012, { seg: 24 }); for (const s of [-1, 1]) k.rod('iron', 0x25282c, [[s * 0.38, 0.23, -0.08], [s * 0.46, 0.27, 0], [s * 0.38, 0.23, 0.08]], 0.014, { n: 8 }); for (let i = 0; i < 9; i++) k.ball('food', 0xc07a26, Math.cos(i * 2.4) * 0.09 * Math.sqrt(i), 0.2, Math.sin(i * 2.4) * 0.09 * Math.sqrt(i), 0.04, 0.022, 0.04, { seg: 7, fine: true }); k.rod('steel', 0xb7bcc2, [[0.1, 0.2, 0.05], [0.35, 0.42, 0.28]], 0.01, { n: 2 }); } },
  kettle: { size: [0.5, 0.55, 0.5], f(k) { k.lathe('steel', 0xb7bcc2, 0, 0, 0, [[0, 0.02], [0.19, 0.02], [0.21, 0.08], [0.19, 0.24], [0.12, 0.33], [0.1, 0.35], [0.1, 0.37], [0.03, 0.4], [0.03, 0.43], [0, 0.44]], { seg: 22 }); k.rod('steel', 0xb7bcc2, [[-0.18, 0.12, 0], [-0.27, 0.22, 0], [-0.3, 0.33, 0]], 0.026, { n: 8 }); k.rod('rubber', 0x1b1c1f, [[-0.13, 0.33, 0], [-0.12, 0.5, 0], [0.12, 0.5, 0], [0.13, 0.33, 0]], 0.013, { n: 14 }); } },
  cup: { size: [0.16, 0.18, 0.16], far: 40, f(k) { for (const [x, z] of [[-0.04, 0.03], [0.045, 0], [0, -0.05]]) { k.lathe('glass', 0xcfd9dc, x, 0, z, [[0, 0], [0.024, 0], [0.03, 0.09], [0.027, 0.09], [0.022, 0.01]], { seg: 10 }); k.cyl('food', 0x9c6236, x, 0.035, z, 0.022, 0.026, 0.06, { seg: 10 }); } } },
  stove: { size: [0.55, 0.28, 0.55], f(k) { k.box('steel', 0x9aa1a9, 0, 0.09, 0, 0.5, 0.14, 0.45); k.cyl('iron', 0x25282c, 0, 0.17, 0, 0.12, 0.12, 0.03, { seg: 16 }); for (let i = 0; i < 4; i++) k.box('iron', 0x25282c, Math.cos(i * 1.57) * 0.13, 0.2, Math.sin(i * 1.57) * 0.13, 0.14, 0.02, 0.02, { ry: -i * 1.57 }); k.lathe('steel', 0xb0b5ba, 0, 0.21, 0, [[0, 0], [0.16, 0], [0.175, 0.02], [0.18, 0.15], [0.19, 0.155], [0.17, 0.155], [0.165, 0.1], [0, 0.1]], { seg: 20 }); k.cyl('plastic', 0x15171a, 0.12, 0.08, -0.235, 0.025, 0.025, 0.03, { rx: Math.PI / 2, seg: 10, fine: true }); } },
  gas: { size: [0.36, 0.82, 0.36], f(k) { k.lathe('paint', TINT, 0, 0, 0, [[0, 0.03], [0.13, 0.03], [0.17, 0.09], [0.18, 0.14], [0.18, 0.5], [0.165, 0.58], [0.1, 0.65], [0.04, 0.67], [0, 0.67]], { seg: 22, crease: 1 }); k.lathe('paint', TINT, 0, 0, 0, [[0.125, 0], [0.145, 0], [0.145, 0.06], [0.125, 0.06]], { seg: 20, shade: 0.8 }); for (let i = 0; i < 3; i++) { const a = i * 2.09; k.box('paint', TINT, Math.cos(a) * 0.1, 0.71, Math.sin(a) * 0.1, 0.02, 0.14, 0.05, { ry: -a, shade: 0.8 }); } k.put(new THREE.TorusGeometry(0.105, 0.014, 6, 20), 'paint', TINT, 0, 0.79, 0, { rx: Math.PI / 2, shade: 0.8 }); k.cyl('steel', 0xc9a24a, 0, 0.7, 0, 0.022, 0.022, 0.08, { seg: 8 }); } },
  stool: { size: [0.4, 0.42, 0.4], f(k) { k.lathe('plastic', TINT, 0, 0, 0, [[0.155, 0.37], [0.17, 0.37], [0.165, 0.405], [0.14, 0.42], [0.03, 0.415], [0.03, 0.4], [0, 0.4]], { seg: 18 }); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { k.rod('plastic', TINT, [[x * 0.1, 0.39, z * 0.1], [x * 0.15, 0, z * 0.15]], 0.02, { n: 2 }); } k.lathe('plastic', TINT, 0, 0, 0, [[0.155, 0.14], [0.17, 0.14], [0.168, 0.17], [0.153, 0.17]], { seg: 16, shade: 0.9 }); } },
  cartbed: { size: [0.95, 0.5, 1.9], f(k) { planks(k, 0x8a5a34, 0, 0.44, 0, 0.93, 1.9, 9, 0.035, { }); for (const s of [-1, 1]) { k.box('paint', TINT, s * 0.46, 0.42, 0, 0.035, 0.18, 1.9); k.box('paint', TINT, 0, 0.42, s * 0.94, 0.93, 0.18, 0.035); for (let i = 0; i < 6; i++) k.box('paint', 0xe9b21c, s * 0.48, 0.42, -0.75 + i * 0.3, 0.008, 0.08, 0.08, { rx: 0.785, fine: true }); k.box('wood', 0x6b4426, s * 0.33, 0.28, 0, 0.06, 0.08, 1.8); } k.cyl('iron', 0x33383e, 0, 0.02, 0.05, 0.02, 0.02, 1.15, { rz: Math.PI / 2, seg: 8 }); for (const s of [-1, 1]) k.box('iron', 0x33383e, s * 0.36, 0.14, 0.05, 0.03, 0.24, 0.1); } },
  cartwheel: { size: [0.1, 0.7, 0.7], f(k) { wheel(k, 0, 0.35, 0, 0.35, 0.05, 14); } },
  handle: { size: [0.08, 0.08, 1.2], f(k) { for (const s of [-1, 1]) k.rod('wood', 0x7a4a28, [[s * 0.3, -0.05, -0.6], [s * 0.3, 0.06, 0.45]], 0.02, { n: 2 }); k.rod('wood', 0x7a4a28, [[-0.36, 0.06, 0.45], [0.36, 0.06, 0.45]], 0.022, { n: 2 }); } },
  cane: { size: [0.9, 0.5, 0.5], f(k) { const R = rng(3); for (let i = 0; i < 16; i++) { const z = (R() - 0.5) * 0.3, y = 0.05 + R() * 0.2; k.rod('plastic', i % 3 ? 0x7d8a3a : 0x93803e, [[-0.55, y, z], [0.55, y + (R() - 0.5) * 0.06, z + (R() - 0.5) * 0.06]], 0.02, { n: 2, fine: i > 8 }); } } },
  press: { size: [1.4, 0.9, 0.8], f(k) { k.box('steel', 0xaeb4ba, 0, 0.88, 0, 1.4, 0.035, 0.8); k.box('paint', TINT, 0, 0.5, 0, 1.3, 0.72, 0.7); k.box('paint', 0xf3efe6, 0, 0.55, -0.354, 0.9, 0.34, 0.01); k.box('paint', 0x2e8b45, 0, 0.55, -0.361, 0.7, 0.1, 0.006); for (const x of [-0.6, 0.6]) wheel(k, x, 0.2, 0, 0.2, 0.05, 10); for (const y of [1.06, 1.24]) k.cyl('steel', 0xc3c8cd, -0.35, y, 0, 0.08, 0.08, 0.36, { rx: Math.PI / 2, seg: 16 }); for (const z of [-0.2, 0.2]) k.box('iron', 0x2e6b3a, -0.35, 1.13, z, 0.28, 0.48, 0.03); k.put(new THREE.TorusGeometry(0.24, 0.018, 6, 22), 'iron', 0xb3261e, -0.35, 1.2, -0.26, {}); for (let i = 0; i < 3; i++) k.box('iron', 0xb3261e, -0.35, 1.2, -0.26, 0.46, 0.025, 0.02, { rz: i * 1.047 }); for (let i = 0; i < 4; i++) k.lathe('glass', 0xcfd9dc, 0.2 + i * 0.12, 0.9, -0.2, [[0, 0], [0.03, 0], [0.038, 0.13], [0.034, 0.13], [0.028, 0.01]], { seg: 10, fine: true }); } },
};
/** Road lamp with a curved arm reaching over the carriageway (+z), power line insulators; the light is a separate piece. */
export function roadLampGeometry(arm, far = false) {
  if (far) { // the same silhouette in a tenth of the triangles, for lamps further down the road
    const k = new PropKit(1), S = 0x59616a;
    k.lathe('iron', S, 0, 0, 0, [[0.2, 0], [0.12, 0.2], [0.1, 0.9], [0.06, 6.9]], { seg: 5 }); k.rod('iron', S, [[0, 6.8, 0], [0, 7.4, 0.3], [0, 7.48, arm * 0.45], [0, 7.05, arm - 0.72]], 0.045, { n: 12 });
    k.box('wood', 0x4d3c2e, 0, 6.5, 0, 0.09, 0.11, 1.25); k.box('iron', 0x6b747d, 0, 7.0, arm - 0.27, 0.3, 0.09, 1.0); return k.build();
  }
  const k = new PropKit(0), h = new PropKit(0), S = 0x59616a;
  k.cyl('stone', 0x8f8c86, 0, 0.06, 0, 0.3, 0.27, 0.16, { seg: 10 }); k.lathe('iron', S, 0, 0, 0, [[0.17, 0.12], [0.17, 0.16], [0.115, 0.2], [0.11, 0.9], [0.095, 0.95], [0.06, 6.9]], { seg: 10 }); k.box('iron', 0x474e56, 0, 0.62, 0.1, 0.12, 0.34, 0.03, { fine: true }); k.rod('iron', S, [[0, 6.8, 0], [0, 7.25, 0.12], [0, 7.5, 0.7], [0, 7.42, arm * 0.62], [0, 7.05, arm - 0.72]], 0.042, { n: 14 });
  k.box('wood', 0x4d3c2e, 0, 6.5, 0, 0.09, 0.11, 1.25); for (const z of [-0.5, 0.5]) k.lathe('plastic', 0x7a4a30, 0, 6.555, z, [[0.02, 0], [0.045, 0.02], [0.025, 0.05], [0.045, 0.07], [0, 0.11]], { seg: 8 });
  k.plate('iron', 0x6b747d, 0, 0, 0, [[-(arm + 0.25), 6.93, 0.05], [-(arm - 0.8), 6.96, 0.04], [-(arm - 0.8), 7.05, 0.05], [-(arm - 0.3), 7.1, 0.1], [-(arm + 0.22), 7.0, 0.05]], 0.34, { ry: Math.PI, soft: true, bevel: 0.03 });
  h.box('glow', 0xfff3c4, 0, 6.93, arm - 0.18, 0.24, 0.03, 0.62); return [k.build(), h.build()];
}
for (const k of ['hdoor', 'hwin', 'hwinlit', 'hwinopen', 'shutter', 'shopfront', 'signboard', 'signplain', 'acunit', 'railing', 'sintex', 'dish', 'tinroof', 'shirt', 'sari']) PROPS[k].lift = 1;
PROPS.posters2 = { ...PROPS.posters, f: (kit) => PROPS.posters.f(kit, 91) };
for (const k of ['posters', 'posters2', 'channel', 'rebar', 'coil', 'neon']) PROPS[k].lift = 1;
for (const k of ['signboard', 'signplain']) for (const n of [2, 3, 4]) PROPS[k + n] = { ...PROPS[k], f: (kit) => PROPS[k].f(kit, n * 37) }; // other shop names
function win(k, glass, mat = 'glass') { // framed window with an iron grille, a sill and a small concrete shade
  k.box(mat, glass, 0, 0.5, -0.012, 0.9, 0.86, 0.02); for (const x of [-0.48, 0.48]) k.box('wood', 0x54402f, x, 0.5, -0.04, 0.08, 1.0, 0.1); for (const y of [0.04, 0.96]) k.box('wood', 0x54402f, 0, y, -0.04, 0.9, 0.08, 0.1); k.box('wood', 0x54402f, 0, 0.5, -0.035, 0.045, 0.86, 0.05); k.box('stone', 0xa9a294, 0, -0.03, -0.1, 1.16, 0.06, 0.24); k.box('stone', 0xa9a294, 0, 1.1, -0.17, 1.25, 0.06, 0.36);
  for (let i = 0; i < 8; i++) k.rod('iron', 0x33373c, [[-0.39 + i * 0.111, 0.06, -0.082], [-0.39 + i * 0.111, 0.94, -0.082]], 0.0075, { n: 1, fine: true }); for (const y of [0.28, 0.72]) k.box('iron', 0x33373c, 0, y, -0.082, 0.88, 0.02, 0.008, { fine: true });
}
function graft(k, g, x, y, z) { const P = g.attributes.position.array; for (let i = 0; i < P.length; i += 3) k.P.push(P[i] + x, P[i + 1] + y, P[i + 2] + z); for (const [n, a] of [['normal', k.N], ['color', k.C], ['uv', k.U], ['aM', k.A]]) for (const v of g.attributes[n].array) a.push(v); }

export function buildProp(kind, lod = 0) { const k = new PropKit(lod); PROPS[kind].f(k); if (PROPS[kind].lift) for (let i = 1; i < k.P.length; i += 3) k.P[i] += PROPS[kind].lift; return k.build(); }

/** A prop that moves on its own: the tint is baked in, draw it with furnitureMaterial(). */
export function streetVehicleBody(kind, tint) {
  const k = new PropKit(0);
  k.mobile = true;
  PROPS[kind].f(k);
  return bakeTint(k.build(), tint);
}
export const tintedProp = (kind, tint, lod = 0) => bakeTint(buildProp(kind, lod), tint);
/** A corrugated sheet with enough points along its length to be dented (TinRoofs.js). */
export function tinSheet(tint) { const k = new PropKit(0); PROPS.tinroof.f(k, 12); for (let i = 1; i < k.P.length; i += 3) k.P[i] += 1; return weldGeometry(bakeTint(k.build(), tint ?? 0xffffff)); }
/** Where PropBatch puts a prop. */
export const propMatrix = (kind, x, y, z, { ry = 0, rx = 0, rz = 0, s = [1, 1, 1] }, m) => m.compose(_p.set(0, -(PROPS[kind].lift || 0) * s[1], 0).applyQuaternion(_q.setFromEuler(_e.set(rx, ry, rz))).add(_o.set(x, y, z)), _q, _s.set(...s));
function bakeTint(g, tint) { const C = g.attributes.color, A = g.attributes.aM.array; _c.setHex(tint); for (let i = 0; i < C.count; i++) if (Math.floor(A[i * 4 + 3] / 10 + 0.5) % 2) C.setXYZ(i, C.getX(i) * _c.r, C.getY(i) * _c.g, C.getZ(i) * _c.b); return g; }

export function propMaterial(wear = 1) { // wear 0: indoors, no chipped paint or rust
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
  return chainCompile(m, 'props1' + wear, (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aM; varying vec4 vPM; varying vec2 vPU; varying vec3 vPL, vPW;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nfloat pc = floor(aM.w * 25.5 + 0.5); vPM = vec4(aM.xyz, floor(pc * 0.5)); if (mod(pc, 2.0) < 0.5) vColor.rgb = color;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPU = uv; vPL = position; vPW = position;
        #ifdef USE_BATCHING
          vPW = (batchingMatrix * vec4(position, 1.0)).xyz;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vPM; varying vec2 vPU; varying vec3 vPL, vPW;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float pH = 0.0, pR = 0.0, pMe = vPM.y, pGl = 0.0, pD = length(vViewPosition), pF = 1.0 - smoothstep(9.0, 30.0, pD); int pk = int(vPM.w + 0.5);
        {
          vec3 fn = abs(cross(dFdx(vPW), dFdy(vPW))); vec2 q = fn.y > max(fn.x, fn.z) ? vPW.xz : fn.x > fn.z ? vPW.zy + 7.3 : vPW.xy + 3.1; float big = gNoise(q * 1.9), mid = gNoise(q * 13.0), fin = gNoise(q * 70.0);
          if (pk == 1) {
            float ring = fract(vPU.y * 26.0 + gNoise(vec2(vPU.x * 1.3, vPU.y * 7.0)) * 2.4), gr = smoothstep(0.0, 0.7, ring) * (1.0 - smoothstep(0.7, 1.0, ring)), por = smoothstep(0.62, 0.9, gNoise(vec2(vPU.x * 9.0, vPU.y * 260.0)));
            diffuseColor.rgb *= mix(vec3(0.92), mix(vec3(1.16, 1.12, 1.05), vec3(0.62, 0.56, 0.5), gr * 0.7) * (1.0 - 0.28 * por), 0.35 + 0.65 * pF) * (0.80 + 0.36 * big);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.4))) * vec3(1.05, 1.0, 0.94), 0.25 * big); pH = (-por * 0.0016 - gr * 0.0007) * pF;
          } else if (pk == 2) { pGl = 1.0;
          } else if (pk == 3) { diffuseColor.rgb *= 0.84 + 0.26 * big; vec2 w = vPU * 320.0; pH = (sin(w.x) + sin(w.y)) * 0.00012 * (1.0 - smoothstep(1.5, 5.0, pD));
          } else if (pk == 4) { diffuseColor.rgb *= (0.70 + 0.42 * big) * (0.84 + 0.30 * mid) * (1.0 - 0.18 * smoothstep(0.6, 0.85, fin) * pF); pH = (mid * 0.010 + fin * 0.0022) * pF;
          } else if (pk == 5) { diffuseColor.rgb *= 0.90 + 0.18 * mid; pR = (big - 0.5) * 0.25;
          } else { // paint over metal: chips on the edges, a little rust under them
            float chip = clamp(vPM.z * smoothstep(0.42, 0.68, mid * 0.6 + fin * 0.45) + smoothstep(0.80, 0.86, big * 0.55 + mid * 0.45), 0.0, 1.0) * (0.35 + 0.65 * pF) * ${wear.toFixed(2)};
            diffuseColor.rgb *= 0.88 + 0.2 * big; diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.30, 0.28, 0.26), vec3(0.20, 0.09, 0.04), smoothstep(0.35, 0.6, fin)), chip * 0.75); pR = chip * 0.25 + (big - 0.5) * 0.2; pMe = mix(pMe, 0.35, chip);
          }
          // dust and splashes near the ground, dirt in streaks
          float dust = (1.0 - smoothstep(0.0, 0.42, vPL.y + (mid - 0.5) * 0.25)) * 0.42 + smoothstep(0.55, 0.9, big) * 0.10; if (pk != 2) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.155, 0.115), dust);
          pR += dust * 0.4;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vPM.x + pR, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pMe;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (pF > 0.01) normal = gBump(-vViewPosition, normal, pH, 1.0);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * pGl * mix(1.5, 0.25, uGDay);');
  });
}

export class PropBatch {
  constructor(scene) {
    this.scene = scene; this.kinds = {}; const all = {}; let v = 0, ni = 0;
    for (const k in PROPS) { all[k] = [weldGeometry(buildProp(k, 0)), weldGeometry(buildProp(k, 1))]; for (const g of all[k]) { v += g.attributes.position.count; ni += g.index.count; } }
    this.mat = propMaterial(); this.cap = 1024; const b = (this.mesh = new THREE.BatchedMesh(this.cap, v, ni, this.mat));
    for (const k in all) { const g = all[k]; g[0].computeBoundingSphere(); this.kinds[k] = { r: g[0].boundingSphere.radius, id: g.map((q) => { const id = b.addGeometry(q); q.dispose(); return id; }) }; }
    b.name = 'props'; b.sortObjects = false; b.perObjectFrustumCulled = true; b.frustumCulled = false; b.castShadow = b.receiveShadow = true; b.matrixAutoUpdate = false;
    scene.add(b); this.items = []; this.byKey = new Map(); this.at = 0; this.tris = ni / 3;
  }
  /** One object: s = [x, y, z] scale, tint = colour hex. Returns a handle for drop(). */
  one(kind, x, y, z, { ry = 0, rx = 0, rz = 0, s = [1, 1, 1], tint = 0xffffff } = {}) {
    if (this.items.length >= this.cap) this.mesh.setInstanceCount((this.cap = Math.round(this.cap * 1.5)));
    const K = this.kinds[kind], id = this.mesh.addInstance(K.id[1]);
    this.mesh.setMatrixAt(id, _m.compose(_p.set(0, -(PROPS[kind].lift || 0) * s[1], 0).applyQuaternion(_q.setFromEuler(_e.set(rx, ry, rz))).add(_o.set(x, y, z)), _q, _s.set(...s))); this.mesh.setColorAt(id, _c.setHex(tint));
    const r = K.r * Math.max(...s), it = { id, K, x, y, z, near: 9 + 9 * Math.min(2.2, r), far: PROPS[kind].far ?? Math.min(130, 45 + 60 * r), lod: 1, on: true, n: this.items.length };
    this.items.push(it); return it;
  }
  drop(it) { if (it.id < 0) return; this.mesh.deleteInstance(it.id); it.id = -1; const last = this.items.pop(); if (last !== it) { this.items[it.n] = last; last.n = it.n; } }
  add(key, list) { let L = this.byKey.get(key); if (!L) this.byKey.set(key, (L = [])); for (const p of list) { const it = this.one(p.kind, p.x, p.y, p.z, p); if (p.tin) p.tin.it = it; L.push(it); } }
  remove(key) { const L = this.byKey.get(key); if (!L) return; this.byKey.delete(key); for (const it of L) this.drop(it); }
  /** Takes away whatever stands inside a rectangle. */
  clear(r) {
    for (const L of this.byKey.values()) for (let i = L.length - 1; i >= 0; i--) {
      const it = L[i];
      if (it.x < r.minX || it.x > r.maxX || it.z < r.minZ || it.z > r.maxZ) continue;
      this.drop(it);
      L.splice(i, 1);
    }
  }
  update(cam) {
    const I = this.items, n = Math.ceil(I.length / 5), k = (GFX.quality >= 2 ? 1 : GFX.quality === 1 ? 0.7 : 0.45) * GFX.detail;
    for (let j = 0; j < n; j++) {
      const t = I[(this.at = (this.at + 1) % I.length)];
      const dx = t.x - cam.x, dy = t.y - cam.y, dz = t.z - cam.z;
      const d2 = dx*dx + dy*dy + dz*dz;
      const near = t.near * k * (t.lod ? 1 : 1.12), far = t.far * k * (t.on ? 1.05 : 1);
      const l = d2 < near*near ? 0 : 1, on = d2 < far*far;
      if (l !== t.lod) { t.lod = l; this.mesh.setGeometryIdAt(t.id, t.K.id[l]); }
      if (on !== t.on) { t.on = on; this.mesh.setVisibleAt(t.id, on); }
    }
  }
  dispose() { this.scene.remove(this.mesh); this.mesh.dispose(); this.mat.dispose(); }
}
