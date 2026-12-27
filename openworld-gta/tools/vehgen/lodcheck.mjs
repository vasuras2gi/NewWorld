import * as Y from './types.mjs'; import { reduceMat, reduceMany, reduce, group, tris } from './simp.mjs'; import { MATS } from './mats.mjs';
const S = Y[process.argv[2]], G = S.make(); const tot = [0, 0, 0, 0, 0];
for (const [k, q] of Object.entries(G.parts)) { const A = group(q), big = A.filter((M) => !M.ex && !M.uv), names = [...new Set(big.map((M) => MATS[M.m].name))];
  for (const n of names) { const L = big.filter((M) => MATS[M.m].name === n), r = [[0.011, 0.45], [0.02, 0.3], [0.035, 0.2], [0.05, 0.1], [0.07, 0.05]].map(([e, nw]) => tris(reduceMany(L, e, { nw }))); r.forEach((v, i) => (tot[i] += v)); console.log(k, n, r.join(' ')); } } console.log('total', tot.join(' '));
