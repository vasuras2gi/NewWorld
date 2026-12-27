// node big.mjs <type>: pieces with vertices far outside the vehicle, or not numbers
import * as Y from './types.mjs'; import { MATS } from './mats.mjs';
const S = Y[process.argv[2]], G = S.make(), LIM = +process.argv[3] || 8;
for (const [k, L] of Object.entries({ ...G.parts, ...G.wheels })) L.forEach((M, i) => { let n = 0, w = -1; for (let j = 0; j < M.p.length; j++) if (!(Math.abs(M.p[j]) < LIM)) { n++; if (w < 0) w = j; } if (n) { const v = Math.floor(w / 3) * 3; console.log(k, '#' + i, MATS[M.m].name, 'ex', M.ex, 'bad', n, 'of', M.p.length, 'first', M.p.slice(v, v + 3), 'other', M.p.slice(0, 3)); } });
