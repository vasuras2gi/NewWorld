// Levels of detail for everything that is not a car body: bikes, truck, plane, helicopter.
//  S.make() -> { parts: { body: [...], glass: [...], ... }, wheels: { name: [...] } } (wheels stand at the origin, axle = x)
//  piece.ex: 1 small thing, 2 inside: neither survives past the second level.
import { xf, lathe, join, mirror } from './core.mjs'; import { reduceMat, reduceMany, group, tris } from './simp.mjs'; import { tree, bake } from './ao.mjs'; import { M as MT, MATS } from './mats.mjs';
const see = (M) => { const k = MATS[M.m].kind; return k !== 8 && k !== 9; };
const disc = (R, w, rim, seg) => [lathe([[rim * 0.98, w * 0.44], [R * 0.985, w * 0.44], [R, w * 0.2], [R, -w * 0.2], [R * 0.985, -w * 0.44], [rim * 0.98, -w * 0.44]], seg, MT.tyre), lathe([[0, w * 0.2], [rim * 0.99, w * 0.42]], seg, MT.rimFar), mirror(lathe([[0, w * 0.2], [rim * 0.99, w * 0.42]], seg, MT.rimFar))];
/** One material at a time (panels that share an edge would lock each other), then a hard cap if it is still too fine. */
function coarse(L, err, nw, target) {
  const by = new Map(); for (const M of L) { if (!by.has(M.m)) by.set(M.m, []); by.get(M.m).push(M); }
  let out = [], n = 0; for (const k of [1, 1.45, 2.1, 3]) { out = [...by.values()].map((q) => reduceMany(q, err * k, { nw: nw / k })); n = tris(out.flat()); if (!target || n <= target * 1.1) return out.flat(); }
  return [...by.values()].flatMap((q, i) => { const t = tris(out[i]); if (t < 24) return out[i]; const s = reduceMany(q, err * 6, { sloppy: true, target: Math.max(12, Math.round((t / n) * target)) }); return tris(s) && tris(s) < t ? s : out[i]; });
}
export function buildRigid(S, log = console.log) {
  const t0 = performance.now(), G = S.make(), L = [{}, {}, {}, {}], W = {}, keepEx = (M, q) => { q.ex = M.ex; return q; };
  const all = Math.max(1, tris(Object.values(G.parts).flat().filter((M) => !M.ex && !M.uv)));
  for (const [k, q] of Object.entries(G.parts)) {
    const A = group(q); if (!A.length) continue; const f = S.fine?.[k] ?? S.fine?.all ?? 1;
    L[0][k] = A.map((M) => (M.uv ? M : keepEx(M, reduceMat(M, f)))); L[1][k] = A.map((M) => (M.uv ? { ...M } : keepEx(M, reduceMat(M.mid || M, (M.ex ? 6 : 3.6) * f))));
    const big = A.filter((M) => !M.ex && !M.uv).map((M) => M.lo || M), card = A.filter((M) => M.uv && !M.ex), part = tris(big) / all;
    L[2][k] = [...coarse(big, S.err2 ?? 0.014, 0.4, Math.round((S.mid ?? 2400) * Math.max(part, 0.05))), ...card.map((M) => ({ ...M }))]; L[3][k] = [...coarse(big, S.err3 ?? 0.045, 0.12, Math.round((S.far ?? 400) * Math.max(part, 0.05))), ...card.map((M) => ({ ...M }))];
  }
  for (const [k, q] of Object.entries(G.wheels || {})) { const s = S.simpleWheel?.[k]; W[k] = [q.map((M) => reduceMat(M, 1)), q.filter((M) => MATS[M.m].name !== 'gap').map((M) => reduceMat(M, 5)), s ? disc(...s, 14) : reduceMany(q, 0.02, { nw: 0.3 }), s ? disc(...s, 8) : reduceMany(q, 0.05, { nw: 0.2 })]; }
  // far away nothing opens and nobody looks in: one closed shell with dark panes
  for (const l of [L[2], L[3]]) for (const k of ['glass', 'door', 'glassDoor', 'hood', 'steer']) if (l[k]) { if (k !== 'steer') (l.body ||= []).push(...l[k].filter((M) => MATS[M.m].kind !== 9).map((M) => (MATS[M.m].kind === 8 ? { ...M, m: MT.glassO } : M))); delete l[k]; }
  if (S.lod) S.lod(L, W, G); // hand-made replacements
  const put = Object.entries(S.stand || {}).flatMap(([k, p]) => (Array.isArray(p[0]) ? p : [p]).flatMap((t) => (W[k][0] || []).map((M) => xf(M, { t })))), ray = tree([...Object.entries(L[0]).flatMap(([k, q]) => (S.noShade?.includes(k) ? [] : q)), ...put].filter(see));
  L.forEach((l, i) => { for (const [k, q] of Object.entries(l)) for (const M of q) if (see(M)) bake(M, ray, { off: [0.003, 0.009, 0.025, 0.04][i], lift: M.ex === 2 ? 0.34 : 0.05 }); });
  for (const [k, q] of Object.entries(W)) { const own = tree(W[k][0]); q.forEach((l) => l.forEach((M) => bake(M, own, { ground: false, reach: 0.25, off: 0.004 }))); }
  log(S.name, L.map((l, i) => 'L' + i + ' ' + Object.entries(l).map(([k, q]) => k + tris(q)).join(' ')).join(' | '), '|', Object.entries(W).map(([k, q]) => k + ' ' + q.map(tris).join('/')).join(' '), ((performance.now() - t0) / 1000).toFixed(0) + 's');
  return { lods: L, wheels: W };
}
