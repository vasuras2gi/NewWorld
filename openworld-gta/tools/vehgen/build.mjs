// node build.mjs <type> : every level of detail of one vehicle -> out/<type>.pack.json/.bin (merged by pack.mjs)
import fs from 'fs'; import * as Y from './types.mjs'; import { detailed, light, extras } from './assemble.mjs'; import { xf, mirror, lathe, mesh, join } from './core.mjs'; import { reduceMat, reduceMany, group, tris } from './simp.mjs'; import { buildRigid } from './rigid.mjs'; import { tree, bake } from './ao.mjs'; import * as W from './wheels.mjs'; import { M as MT, MATS } from './mats.mjs';
export const PARTS = ['body', 'hood', 'door', 'glass', 'glassDoor', 'steer'], OPT = ['taxi', 'police'];
const see = (M) => { const k = MATS[M.m].kind; return k !== 8 && k !== 9; };
export function wheelSet(V, caliper) { // [lod] = meshes, axle at the origin, outer face +x
  const st = W.STYLES[V.style], full = [...W.tyre(V.r, V.w, V.rim, { chunky: V.chunky }), ...W.rim(V.rim, V.w, st)], br = (front) => W.brake(V.rim * 0.72, V.w * 0.12, { front, m: caliper });
  const flat = (seg) => [lathe([[V.rim * 0.98, V.w * 0.46], [V.r, V.w * 0.42, 1], [V.r, -V.w * 0.42]], seg, MT.tyre), lathe([[0, V.w * 0.4], [V.rim * 0.99, V.w * 0.46]], seg, MT.rimFar)];
  const far = (seg) => [lathe([[V.rim * 0.98, V.w * 0.47], [V.r * 0.97, V.w * 0.5, 1], [V.r, V.w * 0.38, 1], [V.r, -V.w * 0.38, 1], [V.r * 0.97, -V.w * 0.5], [V.rim, -V.w * 0.47]], seg, MT.tyre), lathe([[0, V.w * 0.36], [V.rim * 0.3, V.w * 0.36, 1], [V.rim * 0.99, V.w * 0.44]], seg, MT.rimFar)];
  return { wheel: [full.map((M) => reduceMat(M, M.k ?? 1)), full.map((M) => reduceMat(M, 4.5 * (M.k ? 3 : 1))), far(14), flat(8)], brakeF: [br(true).map((M) => reduceMat(M, 1)), br(true).map((M) => reduceMat(M, 5)), [], []], brakeR: [br(false).map((M) => reduceMat(M, 1)), br(false).map((M) => reduceMat(M, 5)), [], []] };
}
export function buildCar(S, log = console.log) {
  const t0 = performance.now(), full = detailed(S), D = full.T, w = S.cab.wheel, V = S.wheel, L = [{}, {}, {}, {}]; if (w) D.steer = D.steer.map((M) => xf(M, { t: [-S.cab.x, w[0], w[1]], r: [-w[2], 0, 0] }));
  const raise = (T) => { if (S.raise) for (const k of PARTS) if (T[k]) T[k] = T[k].map((M) => { const q = xf(M, { t: [0, S.raise, 0] }); q.ex = M.ex; return q; }); return T; }; raise(D); if (S.addons) { const A = S.addons(S); for (const k in A) D[k].push(...A[k]); }
  for (const k of PARTS) L[0][k] = group(D[k] || []).map((M) => { const q = reduceMat(M, k === 'steer' ? 0.3 : 1); q.ex = M.ex; return q; });
  const wh = wheelSet(V, S.caliper), put = (set, fr) => { const o = []; for (const [z, br] of [[V.zf, wh.brakeF], [V.zr, wh.brakeR]]) for (const k of [1, -1]) for (const M of [...wh.wheel[set], ...br[set]]) o.push(xf(k > 0 ? M : mirror(M), { t: [k * V.x, V.r, z] })); return o; };
  const small = [...D.body, ...D.door].filter((M) => M.ex === 1); const ex = (k, tag, e) => (D[k] || []).filter((M) => M.ex === tag && M.t.length).map((M) => { const q = reduceMat(M, e); q.ex = tag; return q; });
  for (const lv of [1, 2, 3]) {
    const F = raise(light(S, lv).T); const E = lv === 1 ? 0.0032 : lv === 2 ? 0.009 : 0.03;
    if (lv === 1) for (const k of PARTS) L[1][k] = [...reduceMany(F[k] || [], E, { nw: 0.6 }), ...ex(k, 1, 4), ...(k === 'steer' ? D.steer.map((M) => { const q = reduceMat(M, 6); q.ex = 2; return q; }) : ex(k, 2, 7))];
    else L[lv].body = [...reduceMany([...F.body], E, { nw: lv === 2 ? 0.55 : 0.5, target: lv === 3 ? 380 : 0 }), ...(lv === 2 ? reduceMany(small.filter((M) => !M.uv), S.addons ? 0.03 : 0.012, { nw: S.addons ? 0.1 : 0.3 }) : []), ...small.filter((M) => M.uv)];
  }
  L[3].body.push(...put(3));
  // shading from the finished car, wheels in place
  const ray = tree([...PARTS.flatMap((k) => L[0][k] || []), ...put(0)].filter(see));
  for (const l of L) for (const k of PARTS) for (const M of l[k] || []) if (see(M)) bake(M, ray, { off: l === L[0] ? 0.004 : l === L[1] ? 0.012 : 0.03, lift: M.ex === 2 || k === 'steer' ? 0.34 : 0 });
  { const a = extras(S, full.K), b = extras(S, full.K, true); for (const k of OPT) if (a[k]) { L.forEach((l, i) => (l[k] = i === 3 ? b[k].map((M) => reduceMat(M, 24)) : a[k].map((M) => (M.uv ? { ...M } : reduceMat(M, [1, 4, 11][i]))))); const own = tree([...L[0].body, ...L[0].hood, ...L[0][k]].filter(see)); for (const l of L) for (const M of l[k]) bake(M, own, { off: 0.006, lift: 0.1 }); } }
  for (const k of ['wheel', 'brakeF', 'brakeR']) { const own = tree([...wh.wheel[0], ...wh.brakeF[0]]); wh[k].forEach((q) => q.forEach((M) => bake(M, own, { ground: false, reach: 0.3, off: 0.004 }))); }
  log(S.name, L.map((l, i) => 'L' + i + ' ' + [...PARTS, ...OPT].map((k) => (l[k] ? k[0] + k[k.length - 1] + tris(l[k]) : '')).join(' ')).join(' | '), '| wheel', wh.wheel.map(tris).join('/'), 'brake', wh.brakeF.map(tris).join('/'), ((performance.now() - t0) / 1000).toFixed(0) + 's');
  return { lods: L, wheels: wh };
}
export function write(name, R, S) { // raw floats, packed later
  const man = { name, info: S.info || {}, pieces: [] }, ch = []; let o = 0; const put = (A) => { const b = Buffer.from(A.buffer, A.byteOffset, A.byteLength); ch.push(b); const q = o; o += b.length; return q; };
  const one = (part, lod, M) => { if (M.t.length) man.pieces.push({ part, lod, m: M.m, v: M.p.length / 3, i: M.t.length, p: put(new Float32Array(M.p)), n: put(new Float32Array(M.n)), t: put(new Uint32Array(M.t)), a: put(new Float32Array(M.ao || new Array(M.p.length / 3).fill(1))), u: M.uv ? put(new Float32Array(M.uv)) : -1 }); };
  R.lods.forEach((l, i) => { for (const [k, L] of Object.entries(l)) for (const M of L) one(k, i, M); }); if (R.wheels) for (const [k, S] of Object.entries(R.wheels)) S.forEach((L, i) => { for (const M of L) one(k, i, M); });
  fs.mkdirSync('out', { recursive: true }); fs.writeFileSync(`out/${name}.pack.bin`, Buffer.concat(ch)); fs.writeFileSync(`out/${name}.pack.json`, JSON.stringify(man));
}
if (process.argv[1].endsWith('build.mjs')) for (const n of process.argv.slice(2)) write(n, Y[n].make ? buildRigid(Y[n]) : buildCar(Y[n]), Y[n]);
