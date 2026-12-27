// Mesh reduction (meshoptimizer) and ambient-occlusion baking.
import { createRequire } from 'module'; import { mesh, join } from './core.mjs';
const { MeshoptSimplifier: Q } = createRequire(import.meta.url)('meshoptimizer'); await Q.ready;
/** Fewer triangles, at most err metres away from the original; normals are kept as smooth as the surface was. */
export function reduce(M, err = 0.0005, { nw = 0.35, lock = false, target = 0, ao = 0.6 } = {}) {
  const n = M.p.length / 3; if (!M.t.length) return M;
  // weld identical corners first (folds and cuts leave a few doubles)
  const key = new Map(), re = new Uint32Array(n), P = [], A = [], U = []; const hasAo = !!M.ao;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(M.p[i * 3] * 2e4)},${Math.round(M.p[i * 3 + 1] * 2e4)},${Math.round(M.p[i * 3 + 2] * 2e4)},${Math.round(M.n[i * 3] * 50)},${Math.round(M.n[i * 3 + 1] * 50)},${Math.round(M.n[i * 3 + 2] * 50)}${M.uv ? ',' + Math.round(M.uv[i * 2] * 4096) + ',' + Math.round(M.uv[i * 2 + 1] * 4096) : ''}`;
    let q = key.get(k); if (q === undefined) { q = P.length / 3; key.set(k, q); P.push(M.p[i * 3], M.p[i * 3 + 1], M.p[i * 3 + 2]); A.push(M.n[i * 3], M.n[i * 3 + 1], M.n[i * 3 + 2], M.uv ? M.uv[i * 2] : 0, M.uv ? M.uv[i * 2 + 1] : 0, hasAo ? M.ao[i] : 0); } re[i] = q;
  }
  const I = []; for (let i = 0; i < M.t.length; i += 3) { const a = re[M.t[i]], b = re[M.t[i + 1]], c = re[M.t[i + 2]]; if (a !== b && b !== c && a !== c) I.push(a, b, c); }
  const pos = new Float32Array(P), at = new Float32Array(A), idx = new Uint32Array(I);
  // attribute error is scaled by the model extent inside meshoptimizer: express weights relative to a metre
  const [r] = Q.simplifyWithAttributes(idx, pos, 3, at, 6, [nw * 0.02 * 1, nw * 0.02, nw * 0.02, M.uv ? 0.05 : 0, M.uv ? 0.05 : 0, hasAo ? ao * 0.02 : 0], null, target * 3, err, ['ErrorAbsolute', ...(lock ? ['LockBorder'] : [])]);
  const map = new Int32Array(P.length / 3).fill(-1), R = { ...mesh(M.m), name: M.name }; if (M.uv) R.uv = []; if (hasAo) R.ao = [];
  for (const v of r) { let q = map[v]; if (q < 0) { q = map[v] = R.p.length / 3; R.p.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); R.n.push(A[v * 6], A[v * 6 + 1], A[v * 6 + 2]); if (M.uv) R.uv.push(A[v * 6 + 3], A[v * 6 + 4]); if (hasAo) R.ao.push(A[v * 6 + 5]); } R.t.push(q); }
  return R;
}

import { MATS } from './mats.mjs';
const SKIN = /^(paint|paint2|glass|glassDark|frit)$/, FINE = /^(lens|tail|tailLens|chrome|gloss|rim|satin|head|drl|ind|reverse)$/, HID = /^(gap|under|carpet|jamb|bowlDark)$/;
/** Error budget by material: shiny skin needs exact normals, dark corners do not. k scales everything. */
export function reduceMat(M, k = 1) { const n = MATS[M.m].name; return SKIN.test(n) ? reduce(M, 0.0010 * k, { nw: k > 1 ? 1.4 : 3.2 }) : FINE.test(n) ? reduce(M, 0.0009 * k, { nw: 0.9 }) : HID.test(n) ? reduce(M, 0.003 * k, { nw: 0.12 }) : reduce(M, 0.0017 * k, { nw: 0.5 }); }
/** Reduce several touching pieces as one skin, so that no cracks open between them; returns pieces again. */
export function reduceMany(L, err, { nw = 0.5, target = 0, sloppy = false } = {}) {
  L = L.filter((M) => M.t.length); if (!L.length) return [];
  const P = [], A = [], I = [], own = []; const key = new Map();
  L.forEach((M, li) => { const n = M.p.length / 3, re = new Uint32Array(n); for (let i = 0; i < n; i++) { const k = `${M.m}|${Math.round(M.p[i * 3] * 2e4)},${Math.round(M.p[i * 3 + 1] * 2e4)},${Math.round(M.p[i * 3 + 2] * 2e4)},${Math.round(M.n[i * 3] * 24)},${Math.round(M.n[i * 3 + 1] * 24)},${Math.round(M.n[i * 3 + 2] * 24)}`; let q = key.get(k); if (q === undefined) { q = P.length / 3; key.set(k, q); P.push(Math.round(M.p[i * 3] * 2e4) / 2e4, Math.round(M.p[i * 3 + 1] * 2e4) / 2e4, Math.round(M.p[i * 3 + 2] * 2e4) / 2e4); A.push(M.n[i * 3], M.n[i * 3 + 1], M.n[i * 3 + 2]); own.push(li); } re[i] = q; }
    for (let i = 0; i < M.t.length; i += 3) { const a = re[M.t[i]], b = re[M.t[i + 1]], c = re[M.t[i + 2]]; if (a !== b && b !== c && a !== c) I.push(a, b, c); } });
  const pos = new Float32Array(P), idx = new Uint32Array(I), w = nw * 0.02; let r;
  if (sloppy) [r] = Q.simplifySloppy(idx, pos, 3, null, target * 3, err / Q.getScale(pos, 3)); else [r] = Q.simplifyWithAttributes(idx, pos, 3, new Float32Array(A), 3, [w, w, w], null, target * 3, err, ['ErrorAbsolute', 'Prune']);
  const out = new Map(); for (let i = 0; i < r.length; i += 3) { const li = own[r[i]], m = L[li].m; let R = out.get(m); if (!R) { R = { ...mesh(m), map: new Map() }; out.set(m, R); } for (let k = 0; k < 3; k++) { const v = r[i + k]; let q = R.map.get(v); if (q === undefined) { q = R.p.length / 3; R.map.set(v, q); R.p.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); R.n.push(A[v * 3], A[v * 3 + 1], A[v * 3 + 2]); } R.t.push(q); } }
  return [...out.values()].map(({ map, ...R }) => R);
}

export const tris = (L) => Math.round(L.reduce((a, M) => a + M.t.length / 3, 0));
// a piece and its mirror image that meet on the centre line are reduced as one, so that no crack opens between them
export const group = (L) => { L = L.filter((M) => M.t.length); const o = []; for (let i = 0; i < L.length; i++) { const a = L[i], b = L[i + 1]; let mid = 0; if (b && !a.uv && a.m === b.m && a.p.length === b.p.length && a.p[0] === -b.p[0] && a.p[1] === b.p[1]) for (let k = 0; k < a.p.length && !mid; k += 3) mid = Math.abs(a.p[k]) < 1e-5; if (!mid) { o.push(a); continue; } const M = join([a, b], a.m); M.ex = a.ex; o.push(M); i++; } return o; };
