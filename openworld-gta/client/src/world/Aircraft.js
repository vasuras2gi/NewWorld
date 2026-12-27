// Aircraft and the street cow, modelled for the prop kit (Props.js calls these with its kit k). Aircraft: ground y = 0, nose to -z.
import * as THREE from 'three';
import { Sculpt } from './MonsterSculpt';

const PI = Math.PI, SG = [-1, 1], TINT = -1;
const lerp = (a, b, t) => a + (b - a) * t;
/** Skin over cross-sections [z, rx, ry, cy], from angle a0 to a1 (0 = top, + = right). */
function loft(k, mat, c, S, seg, a0 = -PI, a1 = PI, grow = 0, o = {}) {
  const n = k.lod ? Math.max(3, Math.round(seg * 0.45)) : seg, V = [], I = [], rows = [];
  const at = (z) => { let i = 0; while (i < S.length - 2 && z > S[i + 1][0]) i++; const A = S[i], B = S[i + 1], P = S[Math.max(0, i - 1)], Q = S[Math.min(S.length - 1, i + 2)], h = B[0] - A[0], t = Math.min(1, Math.max(0, (z - A[0]) / h)); return [1, 2, 3].map((j) => { const m0 = i ? ((B[j] - P[j]) / (B[0] - P[0])) * h : B[j] - A[j], m1 = i < S.length - 2 ? ((Q[j] - A[j]) / (Q[0] - A[0])) * h : B[j] - A[j], t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * A[j] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * B[j] + (t3 - t2) * m1; }); };
  for (let i = 0; i < S.length - 1; i++) { const m = k.lod ? 1 : 3; for (let j = 0; j < m; j++) rows.push(lerp(S[i][0], S[i + 1][0], j / m)); } rows.push(S[S.length - 1][0]);
  const R = o.z ? rows.filter((z) => z > o.z[0] && z < o.z[1]).concat(o.z).sort((a, b) => a - b) : rows;
  for (const z of R) { const [rx, ry, cy] = at(z); for (let i = 0; i <= n; i++) { const a = lerp(a0, a1, i / n); V.push(Math.sin(a) * (Math.max(0.001, rx) + grow), cy + Math.cos(a) * (Math.max(0.001, ry) + grow), z); } }
  const w = n + 1; for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < n; i++) { const q = j * w + i; I.push(q, q + w, q + 1, q + 1, q + w, q + w + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); g.setIndex(I); g.computeVertexNormals();
  if (a1 - a0 > 6.28) { const N = g.attributes.normal; for (let j = 0; j < R.length; j++) { const p = j * w, q = p + n, x = N.getX(p) + N.getX(q), y = N.getY(p) + N.getY(q), z = N.getZ(p) + N.getZ(q), l = Math.hypot(x, y, z) || 1; N.setXYZ(p, x / l, y / l, z / l); N.setXYZ(q, x / l, y / l, z / l); } }
  return k.put(g, mat, c, 0, 0, 0, o);
}
/** Wing panel between two aerofoil sections { p: [x, y, z] of the leading edge, c: chord, t: thickness }; up: thickness axis. */
function wing(k, mat, c, A, B, up = [0, 1, 0], o = {}) {
  const f = [[0, 0], [0.04, 0.55], [0.15, 0.95], [0.35, 1], [0.65, 0.62], [1, 0.04], [0.65, -0.35], [0.35, -0.55], [0.15, -0.55], [0.04, -0.38]], V = [], I = [], n = f.length;
  for (const s of [A, B]) for (const [u, v] of f) V.push(s.p[0] + up[0] * v * s.t, s.p[1] + up[1] * v * s.t, s.p[2] + u * s.c);
  const T = (a, b, d) => { I.push(a, b, d); }; for (let i = 0; i < n; i++) { const j = (i + 1) % n; T(i, j, i + n); T(j, j + n, i + n); } for (let i = 1; i < n - 1; i++) { T(0, i + 1, i); T(n, n + i, n + i + 1); }
  // wind outwards whichever side it is on
  const g0 = new THREE.BufferGeometry(); const P = new THREE.Float32BufferAttribute(V, 3); const ctr = new THREE.Vector3(); for (let i = 0; i < 2 * n; i++) ctr.add(new THREE.Vector3().fromBufferAttribute(P, i)); ctr.divideScalar(2 * n);
  { let vol = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(); for (let i = 0; i < I.length; i += 3) { a.fromBufferAttribute(P, I[i]).sub(ctr); b.fromBufferAttribute(P, I[i + 1]).sub(ctr); d.fromBufferAttribute(P, I[i + 2]).sub(ctr); vol += a.dot(b.cross(d)); } if (vol < 0) for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } }
  g0.setAttribute('position', P); g0.setIndex(I); const g = g0.toNonIndexed(); g.computeVertexNormals(); return k.put(g, mat, c, 0, 0, 0, o);
}
const tyre = (k, x, r, z, w) => { k.cyl('rubber', 0x15161a, x, r, z, r, r, w, { rz: PI / 2, seg: 16 }); for (const s of SG) k.cyl('steel', 0x9aa1a9, x + s * w * 0.42, r, z, r * 0.5, r * 0.5, w * 0.25, { rz: PI / 2, seg: 10, fine: true }); };
const nacelle = (k, x, y, z, r, L, c) => { // intake lip, fan, cone, exhaust
  k.lathe('gloss', c, x, y, z, [[r * 0.8, L * 0.36], [r * 0.98, L * 0.5], [r * 1.04, L * 0.2], [r * 0.98, -L * 0.15], [r * 0.7, -L * 0.48], [r * 0.62, -L * 0.46]].reverse(), { rx: -PI / 2, seg: 22, crease: 1.2 });
  k.lathe('steel', 0xc4c9ce, x, y, z, [[r * 0.8, L * 0.44], [r * 0.9, L * 0.53], [r * 1.0, L * 0.47]].reverse(), { rx: -PI / 2, seg: 22 }); k.cyl('iron', 0x15171b, x, y, z - L * 0.36, r * 0.82, r * 0.82, 0.03, { rx: PI / 2, seg: 20 });
  for (let i = 0; i < 16; i++) k.box('steel', 0x5b6067, x + Math.cos(i * 0.3927) * r * 0.48, y + Math.sin(i * 0.3927) * r * 0.48, z - L * 0.385, r * 0.62, r * 0.09, 0.02, { rz: i * 0.3927, rx: 0.4, fine: true }); k.lathe('gloss', 0x2a2d31, x, y, z - L * 0.37, [[r * 0.2, 0], [r * 0.12, r * 0.18], [0, r * 0.26]], { rx: -PI / 2, seg: 12 }); k.lathe('iron', 0x3a3633, x, y, z + L * 0.42, [[0, r * 0.7], [r * 0.3, 0.1], [r * 0.45, -0.1]].reverse(), { rx: PI / 2, seg: 14 });
};

export function liner(k) {
  const W = 0xeceae4, S = [[-21.4, 0.02, 0.02, 3.55], [-21.0, 0.62, 0.6, 3.6], [-20.0, 1.25, 1.25, 3.78], [-18.3, 1.82, 1.85, 4.02], [-16, 2.08, 2.1, 4.2], [-6, 2.1, 2.12, 4.22], [8, 2.1, 2.12, 4.22], [12.5, 1.85, 1.75, 4.55], [17, 1.1, 1.05, 5.15], [20.6, 0.34, 0.36, 5.6], [21.4, 0.03, 0.05, 5.7]];
  loft(k, 'gloss', W, S, 32); loft(k, 'gloss', 0xb3b6b8, S, 10, PI * 0.74, PI * 1.26, 0.006, { z: [-17, 12] }); loft(k, 'gloss', TINT, S, 32, -PI, PI, 0.012, { z: [13.2, 20.9] });
  for (const s of SG) { loft(k, 'gloss', TINT, S, 3, s * 1.72, s * 1.94, 0.012, { z: [-19.4, 13.3] }); loft(k, 'glass', 0x10161c, S, 6, s * 0.06, s * 0.98, 0.014, { z: [-19.55, -18.5] }); }
  if (k.lod) for (const s of SG) loft(k, 'glass', 0x39434b, S, 1, s * 1.34, s * 1.46, 0.012, { z: [-15, 11] }); else for (const s of SG) { for (let i = 0; i < 44; i++) { const z = -15 + i * 0.58; if (Math.abs(z + 1) < 0.4) continue; k.box('glass', 0x12181e, s * 2.07, 4.72, z, 0.03, 0.34, 0.23, { c: 0.01, rz: s * 0.22 }); } for (const z of [-16.4, 11.6]) { const x = z < 0 ? 2.05 : 1.9; k.box('gloss', 0xd4d3cd, s * x, 4.45, z, 0.03, 1.75, 0.92, { rz: s * 0.1 }); k.box('glass', 0x12181e, s * (x + 0.012), 4.85, z, 0.03, 0.3, 0.2, { rz: s * 0.1 }); } }
  for (const s of SG) {
    wing(k, 'gloss', 0xc9ccce, { p: [s * 1.5, 3.2, -4.6], c: 8.2, t: 0.42 }, { p: [s * 6.4, 3.65, -1.4], c: 4.9, t: 0.28 }); wing(k, 'gloss', 0xc9ccce, { p: [s * 6.4, 3.65, -1.4], c: 4.9, t: 0.28 }, { p: [s * 17.2, 4.5, 5.5], c: 1.7, t: 0.11 }); wing(k, 'gloss', TINT, { p: [s * 17.2, 4.5, 5.5], c: 1.7, t: 0.07 }, { p: [s * 17.75, 6.3, 7.0], c: 0.7, t: 0.03 }, [s, 0.3, 0]);
    for (const x of [4.4, 9.2, 12.4]) k.ball('gloss', 0xc9ccce, s * x, 3.38 + x * 0.045, 1.6 + x * 0.42, 0.16, 0.2, 1.1, { seg: 8, fine: true });
    nacelle(k, s * 6.1, 2.05, -2.9, 1.12, 4.0, TINT); wing(k, 'gloss', W, { p: [s * 6.1, 2.9, -3.2], c: 3.6, t: 0.16 }, { p: [s * 6.1, 3.7, -1.2], c: 3.4, t: 0.12 }, [1, 0, 0]);
    wing(k, 'gloss', 0xc9ccce, { p: [s * 0.4, 5.6, 15.6], c: 3.9, t: 0.2 }, { p: [s * 6.6, 6.15, 19.1], c: 1.5, t: 0.08 }); k.rod('steel', 0x8b9096, [[s * 2.7, 3.2, 1.2], [s * 2.5, 0.6, 1.2]], 0.14, { n: 1 }); for (const e of SG) tyre(k, s * 2.5 + e * 0.32, 0.58, 1.2, 0.4);
  }
  wing(k, 'gloss', TINT, { p: [0, 5.5, 12.8], c: 6.8, t: 0.26 }, { p: [0, 12.4, 19.0], c: 2.5, t: 0.12 }, [1, 0, 0]); k.rod('steel', 0x8b9096, [[0, 2.4, -15.4], [0, 0.5, -15.2]], 0.11, { n: 1 }); for (const e of SG) tyre(k, e * 0.24, 0.42, -15.2, 0.28);
  k.ball('glow', 0xc0281f, -17.8, 6.3, 7.4, 0.07, 0.07, 0.12, { seg: 6 }); k.ball('glow', 0x2a9a4a, 17.8, 6.3, 7.4, 0.07, 0.07, 0.12, { seg: 6 }); k.ball('glow', 0xf4f2e6, 0, 5.72, 21.4, 0.08, 0.08, 0.1, { seg: 6 });
}
export function jet(k) {
  const W = 0xeceae4, S = [[-9.1, 0.02, 0.02, 2.25], [-8.7, 0.34, 0.32, 2.28], [-7.6, 0.72, 0.68, 2.42], [-6.2, 1.02, 1.05, 2.6], [-4, 1.1, 1.14, 2.65], [3, 1.1, 1.14, 2.65], [5.6, 0.86, 0.85, 2.85], [8.2, 0.2, 0.24, 3.2], [8.7, 0.02, 0.04, 3.24]];
  loft(k, 'gloss', W, S, 26); for (const s of SG) { loft(k, 'gloss', TINT, S, 3, s * 1.75, s * 2.15, 0.01, { z: [-8.4, 7.8] }); loft(k, 'glass', 0x10161c, S, 5, s * 0.07, s * 1.1, 0.012, { z: [-7.1, -6.0] }); for (let i = 0; i < 7; i++) k.ball('glass', 0x12181e, s * 1.07, 2.98, -3.8 + i * 1.05, 0.04, 0.17, 0.24, { seg: 9 }); k.box('gloss', 0xd4d3cd, s * 1.06, 2.78, -5.0, 0.03, 1.25, 0.66, { rz: s * 0.05, fine: true });
    wing(k, 'gloss', 0xd4d5d3, { p: [s * 0.7, 1.9, -1.2], c: 3.6, t: 0.2 }, { p: [s * 8.1, 2.5, 2.5], c: 1.2, t: 0.07 }); wing(k, 'gloss', TINT, { p: [s * 8.1, 2.5, 2.5], c: 1.2, t: 0.05 }, { p: [s * 8.4, 3.5, 3.4], c: 0.5, t: 0.02 }, [s, 0.3, 0]); nacelle(k, s * 1.75, 3.25, 4.6, 0.54, 2.7, W); k.box('gloss', W, s * 1.2, 3.2, 4.7, 0.6, 0.12, 1.2);
    wing(k, 'gloss', 0xd4d5d3, { p: [0, 6.6, 7.6], c: 1.7, t: 0.1 }, { p: [s * 2.8, 6.7, 8.8], c: 0.9, t: 0.05 }); k.rod('steel', 0x8b9096, [[s * 1.35, 1.9, 1.4], [s * 1.35, 0.4, 1.4]], 0.07, { n: 1 }); tyre(k, s * 1.35, 0.34, 1.4, 0.24); }
  wing(k, 'gloss', TINT, { p: [0, 3.4, 4.4], c: 3.5, t: 0.14 }, { p: [0, 6.7, 7.5], c: 1.7, t: 0.08 }, [1, 0, 0]); k.rod('steel', 0x8b9096, [[0, 1.7, -6.3], [0, 0.35, -6.2]], 0.06, { n: 1 }); tyre(k, 0, 0.28, -6.2, 0.2);
}
export function light(k) { // high-wing single
  const W = 0xeceae4, S = [[-3.75, 0.3, 0.3, 1.3], [-3.5, 0.5, 0.46, 1.3], [-2.5, 0.56, 0.54, 1.32], [-1.9, 0.58, 0.62, 1.4], [-1.1, 0.6, 0.82, 1.58], [0.6, 0.58, 0.8, 1.58], [1.6, 0.42, 0.52, 1.48], [3.9, 0.12, 0.2, 1.5], [4.1, 0.03, 0.08, 1.52]];
  loft(k, 'gloss', W, S, 20); for (const s of SG) { loft(k, 'gloss', TINT, S, 4, s * 1.7, s * 2.4, 0.008, { z: [-3.5, 3.9] }); loft(k, 'glass', 0x1a242b, S, 4, s * 0.75, s * 1.45, 0.01, { z: [-0.95, 0.9] }); loft(k, 'glass', 0x1a242b, S, 4, s * 0.04, s * 1.1, 0.012, { z: [-1.75, -1.05] });
    wing(k, 'gloss', W, { p: [0, 2.38, -1.3], c: 1.65, t: 0.12 }, { p: [s * 3.4, 2.44, -1.3], c: 1.65, t: 0.12 }); wing(k, 'gloss', TINT, { p: [s * 3.4, 2.44, -1.3], c: 1.65, t: 0.12 }, { p: [s * 5.4, 2.52, -1.1], c: 1.15, t: 0.07 }); k.rod('gloss', W, [[s * 0.52, 1.0, -0.5], [s * 2.6, 2.4, -0.6]], 0.035, { n: 1 });
    wing(k, 'gloss', W, { p: [0, 1.6, 3.1], c: 1.0, t: 0.06 }, { p: [s * 1.75, 1.62, 3.4], c: 0.65, t: 0.03 }); k.rod('steel', 0xb4b8bc, [[s * 0.4, 0.95, -0.5], [s * 1.1, 0.3, -0.45]], 0.04, { n: 1 }); tyre(k, s * 1.16, 0.23, -0.45, 0.16); }
  wing(k, 'gloss', TINT, { p: [0, 1.6, 2.7], c: 1.4, t: 0.06 }, { p: [0, 2.95, 3.7], c: 0.6, t: 0.03 }, [1, 0, 0]); k.rod('steel', 0xb4b8bc, [[0, 0.9, -2.7], [0, 0.25, -2.75]], 0.035, { n: 1 }); tyre(k, 0, 0.2, -2.75, 0.14);
  k.lathe('gloss', TINT, 0, 1.3, -3.74, [[0.19, 0], [0.15, 0.16], [0, 0.3]], { rx: -PI / 2, seg: 14 }); for (const s of SG) k.box('plastic', 0x1b1d21, 0, 1.3 + s * 0.52, -3.84, 0.15, 0.92, 0.025, { ry: s * 0.35, c: 0.01 }); k.box('iron', 0x101214, 0, 1.18, -3.72, 0.62, 0.14, 0.05);
}

/** Lying in the street, legs folded, chewing. One melted skin, not a pile of balls. */
export function cow(k) {
  const b = new THREE.Object3D(); b.updateMatrixWorld(true); const s = new Sculpt({ b }, k.lod), H = 0xffffff, D = 0xb8a898, N = 0x6a5850, C = (a, c, ra, rb, col = H) => s.cap('b', a, c, ra, rb, col), E = (c, r, col = H, rot) => s.ell('b', c, r, col, rot); s.group(0.05, 0.05);
  C([0, 0.5, -0.45], [0, 0.48, 0.75], 0.36, 0.38); E([0, 0.38, 0.2], [0.46, 0.34, 0.7]); E([0, 0.84, -0.38], [0.13, 0.2, 0.26]); E([0, 0.72, 0.85], [0.26, 0.2, 0.3]); for (const x of SG) E([x * 0.3, 0.42, 0.78], [0.2, 0.32, 0.36]);
  C([0, 0.62, -0.62], [0.02, 0.98, -1.02], 0.24, 0.13); C([0, 0.42, -0.72], [0.01, 0.72, -1.0], 0.07, 0.05, D); E([0.03, 1.08, -1.12], [0.12, 0.13, 0.17]); C([0.03, 1.04, -1.2], [0.05, 0.93, -1.44], 0.095, 0.07); E([0.05, 0.915, -1.47], [0.085, 0.07, 0.06], N);
  for (const x of SG) { C([x * 0.24, 0.36, -0.5], [x * 0.34, 0.14, -0.86], 0.12, 0.07); C([x * 0.34, 0.13, -0.86], [x * 0.3, 0.08, -0.5], 0.065, 0.045, D); C([x * 0.42, 0.24, 0.66], [x * 0.54, 0.12, 0.4], 0.13, 0.08); C([x * 0.54, 0.11, 0.42], [x * 0.5, 0.08, 0.86], 0.06, 0.045, D); }
  s.group(0.008, 0.016); for (const x of SG) { const h = 0x5a4c40; C([0.03 + x * 0.06, 1.16, -1.05], [0.03 + x * 0.15, 1.21, -1.05], 0.034, 0.028, h); C([0.03 + x * 0.15, 1.21, -1.05], [0.03 + x * 0.19, 1.29, -1.08], 0.028, 0.017, h); C([0.03 + x * 0.19, 1.29, -1.08], [0.03 + x * 0.17, 1.36, -1.12], 0.017, 0.007, h); }
  s._skin(s.groups[s.groups.length - 2]); s._skin(s.groups[s.groups.length - 1]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(s.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(s.N, 3)); g.setIndex(s.I);
  const at = k.C.length; k.put(g, 'cloth', TINT, 0, 0, 0); s.I.forEach((v, i) => { for (let j = 0; j < 3; j++) k.C[at + i * 3 + j] = s.C[v * 3 + j]; }); // the sculpt's own shading and patches, times the coat colour
  for (const x of SG) { k.ball('gloss', 0x0c0908, 0.03 + x * 0.105, 1.1, -1.2, 0.022, 0.024, 0.028, { seg: 8 }); k.ball('rubber', 0x17110f, 0.05 + x * 0.045, 0.925, -1.525, 0.014, 0.018, 0.01, { seg: 6, fine: true }); k.ball('rubber', 0x2a2220, x * 0.3, 0.05, -0.44, 0.055, 0.045, 0.08, { seg: 8 }); k.ball('rubber', 0x2a2220, x * 0.5, 0.05, 0.93, 0.055, 0.045, 0.08, { seg: 8 });
    k.sheet('cloth', TINT, (u, v) => { const w = 0.075 * Math.sin(PI * Math.min(1, v * 0.8 + 0.2)); return [0.03 + x * (0.1 + v * 0.23), 1.1 - v * 0.1 + (u - 0.5) * 2 * w * 0.7, -1.03 + (u - 0.5) * 2 * w * 0.5 + 0.03 * Math.abs(u - 0.5)]; }, 4, 6, { shade: 0.8 }); }
  k.rod('cloth', TINT, [[0, 0.7, 1.12], [0.14, 0.42, 1.2], [0.36, 0.1, 1.14], [0.6, 0.04, 0.98]], 0.02, { n: 12, shade: 0.85 }); k.ball('cloth', 0x2a2220, 0.68, 0.045, 0.92, 0.11, 0.035, 0.05, { ry: 0.6, seg: 8 });
}
