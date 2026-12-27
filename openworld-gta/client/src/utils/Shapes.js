// Building blocks for modelled objects: boxes with chamfered edges, turned parts, plates cut to a side view.
// Every vertex carries aE (0..1): 1 on a chamfer, where paint wears off first.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const withEdge = (g, fn) => { // non-indexed, and every vertex knows whether it lies on a chamfer
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.normal, a = new Float32Array(n.count);
  if (fn) for (let i = 0; i < n.count; i++) a[i] = fn(q, i);
  q.setAttribute('aE', new THREE.BufferAttribute(a, 1)); q.clearGroups(); return q;
};
/** Box with chamfered edges. */
export function chamferBox(w, h, d, max = 0.0028) {
  const m = Math.min(w, h, d);
  if (m < 0.0045) return withEdge(new THREE.BoxGeometry(w, h, d), () => 0.25);
  const c = Math.min(max, m * 0.2), S = [w / 2, h / 2, d / 2], P = [], N = [], E = [];
  const pt = (s, axis) => s.map((v, i) => v * (i === axis ? S[i] : S[i] - c)); // the corner's point on the face of this axis
  const tri = (a, b, e, n, edge) => {
    const u = b.map((v, i) => v - a[i]), v = e.map((x, i) => x - a[i]), cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) [b, e] = [e, b];
    P.push(...a, ...b, ...e); for (let i = 0; i < 3; i++) { N.push(...n); E.push(edge); }
  };
  for (let ax = 0; ax < 3; ax++) {
    const b = (ax + 1) % 3, e = (ax + 2) % 3;
    for (const s of [-1, 1]) { // faces
      const at = (i, j) => { const q = [0, 0, 0]; q[ax] = s; q[b] = i; q[e] = j; return pt(q, ax); }, n = [0, 0, 0]; n[ax] = s;
      tri(at(-1, -1), at(1, -1), at(1, 1), n, 0); tri(at(-1, -1), at(1, 1), at(-1, 1), n, 0);
      for (const t of [-1, 1]) { // edges between faces ax and b, running along e
        const q = (j) => { const v = [0, 0, 0]; v[ax] = s; v[b] = t; v[e] = j; return v; }, n2 = [0, 0, 0]; n2[ax] = s * 0.7071; n2[b] = t * 0.7071;
        const A = pt(q(-1), ax), B = pt(q(1), ax), C = pt(q(1), b), D = pt(q(-1), b); tri(A, B, C, n2, 1); tri(A, C, D, n2, 1);
      }
    }
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) tri(pt([x, y, z], 0), pt([x, y, z], 1), pt([x, y, z], 2), [x * 0.577, y * 0.577, z * 0.577], 1);
  const g = new THREE.BufferGeometry(), F = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
  g.setAttribute('position', F(P, 3)); g.setAttribute('normal', F(N, 3)); g.setAttribute('uv', F(new Float32Array((P.length / 3) * 2), 2)); g.setAttribute('aE', F(E, 1));
  return g;
}
/** Turned part along Y with chamfered ends. */
export function turned(r1, r0, len, seg) {
  const c = Math.min(0.0022, len * 0.25, Math.min(r0, r1) * 0.3), h = len / 2, P = [[0, -h], [r0 - c, -h], [r0, -h + c], [r1, h - c], [r1 - c, h], [0, h]].map(([x, y]) => new THREE.Vector2(Math.max(0, x), y));
  return withEdge(toCreasedNormals(new THREE.LatheGeometry(P, seg), 0.5), (q, i) => { const y = Math.abs(q.attributes.normal.getY(i)); return y > 0.3 && y < 0.95 ? 1 : 0; });
}
/** Outline [[z, y, radius], ...] of a side view, cut from a plate of width w with rounded edges. */
export function sidePlate(pts, w, bevel, soft, holes = []) {
  const trace = (path, L) => { const n = L.length; for (let i = 0; i < n; i++) { const a = L[(i + n - 1) % n], p = L[i], b = L[(i + 1) % n], rr = p[2] ?? 0.004, la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), ka = Math.min(rr, la * 0.48) / la, kb = Math.min(rr, lb * 0.48) / lb, s = [p[0] + (a[0] - p[0]) * ka, p[1] + (a[1] - p[1]) * ka], e = [p[0] + (b[0] - p[0]) * kb, p[1] + (b[1] - p[1]) * kb]; if (i) path.lineTo(...s); else path.moveTo(...s); path.quadraticCurveTo(p[0], p[1], e[0], e[1]); } path.closePath(); return path; };
  const sh = trace(new THREE.Shape(), pts); for (const h of holes) sh.holes.push(trace(new THREE.Path(), h));
  const g = new THREE.ExtrudeGeometry(sh, { depth: w - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: soft ? 3 : 1, curveSegments: 4 });
  g.translate(0, 0, -(w - 2 * bevel) / 2); g.rotateY(-Math.PI / 2);
  return withEdge(toCreasedNormals(g, soft ? 1.0 : 0.55), (q, i) => { const x = Math.abs(q.attributes.normal.getX(i)); return soft ? 0 : x > 0.25 && x < 0.95 ? 1 : 0; });
}
