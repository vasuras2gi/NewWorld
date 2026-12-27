// node pack.mjs <outDir> <type...> : joins the built vehicles into vehicles.bin + vehicles.json for the game.
//  vertex = 8 x int16: x y z (type scale), material * 256 + ambient occlusion, octahedral normal, uv
import fs from 'fs'; import zlib from 'zlib'; import { createRequire } from 'module'; import * as Y from './types.mjs'; import { MATS } from './mats.mjs';
const { MeshoptEncoder: E } = createRequire(import.meta.url)('meshoptimizer'); await E.ready;
const [dir, ...names] = process.argv.slice(2), VB = [], IB = [], types = {}; let nv = 0, ni = 0;
const lin = (h) => [16, 8, 0].map((s) => { const c = ((h >> s) & 255) / 255; return +(c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5); });
const step = (v, k) => Math.max(-32767 + (32767 % k), Math.min(32767 - (32767 % k), Math.round(v / k) * k)); // fewer distinct values pack better
const q15 = (v) => Math.max(-32767, Math.min(32767, Math.round(v * 32767))), oct = (x, y, z) => { const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / l, b = y / l; if (z < 0) { const t = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1); b = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1); a = t; } return [step(a * 32767, 16), step(b * 32767, 16)]; };
const mulInv = (t, r = 0) => { const c = Math.cos(r), s = Math.sin(r); return [1, 0, 0, -t[0], 0, c, -s, -c * t[1] + s * t[2], 0, s, c, -s * t[1] - c * t[2]]; }, TURN = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0], ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
for (const name of names) {
  const S = Y[name], man = JSON.parse(fs.readFileSync(`out/${name}.pack.json`)), raw = fs.readFileSync(`out/${name}.pack.bin`), buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length), F = (o, n) => new Float32Array(buf, o, n);
  let ext = 0; const box = [9, 9, 9, -9, -9, -9]; for (const q of man.pieces) { const P = F(q.p, q.v * 3); for (let i = 0; i < P.length; i++) { ext = Math.max(ext, Math.abs(P[i])); if (q.lod === 0 && !/^(wheel|brake|rotor|prop|tailRotor)/.test(q.part)) { box[i % 3] = Math.min(box[i % 3], P[i]); box[(i % 3) + 3] = Math.max(box[(i % 3) + 3], P[i]); } } }
  const scale = Math.ceil(ext * 100 + 1) / 100, ranges = {}, v0 = nv, kq = Math.max(1, Math.round((0.0002 * 32767) / scale)), pq = (v) => step((v / scale) * 32767, kq); // 0.2 mm
  for (const part of [...new Set(man.pieces.map((q) => q.part))]) for (let lod = 0; lod < 4; lod++) for (const pass of ['o', 'g']) {
    const L = man.pieces.filter((q) => q.part === part && q.lod === lod && (MATS[q.m].kind === 8 || MATS[q.m].kind === 9 ? 'g' : 'o') === pass); if (!L.length) continue;
    const key = new Map(), V = [], I = [];
    for (const q of L) { const P = F(q.p, q.v * 3), N = F(q.n, q.v * 3), A = F(q.a, q.v), U = q.u >= 0 ? F(q.u, q.v * 2) : null, T = new Uint32Array(buf, q.t, q.i), re = new Uint32Array(q.v);
      for (let i = 0; i < q.v; i++) { const r = [pq(P[i * 3]), pq(P[i * 3 + 1]), pq(P[i * 3 + 2]), q.m * 256 + Math.min(252, Math.round(Math.max(0, Math.min(1, A[i])) * 63) * 4), ...oct(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]), U ? q15(U[i * 2]) : 0, U ? q15(U[i * 2 + 1]) : 0], k = r.join(); let j = key.get(k); if (j === undefined) { j = V.length; key.set(k, j); V.push(r); } re[i] = j; }
      for (let i = 0; i < T.length; i += 3) { const a = re[T[i]], b = re[T[i + 1]], c = re[T[i + 2]]; if (a !== b && b !== c && a !== c) I.push(a, b, c); } }
    const idx = new Uint32Array(I), [remap, n] = E.reorderMesh(idx, true, false), out = new Int16Array(n * 8); for (let i = 0; i < V.length; i++) if (remap[i] !== 0xffffffff) out.set(V[i], remap[i] * 8);
    for (let i = 0; i < idx.length; i++) idx[i] += nv; ((ranges[part] ||= {})[pass] ||= [])[lod] = [ni, idx.length]; VB.push(out); IB.push(idx); nv += n; ni += idx.length;
  }
  // moving parts: name, node of the rig, inverse bind matrix
  const parts = [{ n: 'body', inv: ID }], draws = [0, 1, 2, 3].map(() => ({ o: [], g: [] })), at = (geo, p) => { for (let l = 0; l < 4; l++) for (const k of ['o', 'g']) { const r = ranges[geo]?.[k]?.[l]; if (r) draws[l][k].push([...r, p]); } }; at('body', 0); at('glass', 0);
  const part = (n, inv, ...geos) => { if (!geos.some((g) => ranges[g])) return; parts.push({ n, inv }); for (const g of geos) at(g, parts.length - 1); };
  const up = S.raise || 0, hi = (p) => p && [p[0], p[1] + up, p[2]], hinge = S.hinge && { hood: hi(S.hinge.hood), door: hi(S.hinge.door) }; // jacked-up bodies are modelled at normal height
  if (hinge?.hood) part('hood', mulInv(hinge.hood), 'hood'); if (hinge?.door) part('door', mulInv(hinge.door), 'door', 'glassDoor');
  const sw = S.cab?.wheel && [S.cab.wheel[0] + up, S.cab.wheel[1], S.cab.wheel[2]]; if (sw) part('steer', mulInv([-S.cab.x, sw[0], sw[1]], sw[2]), 'steer');
  for (const q of S.rig || []) part(q.n, q.in || q.spin ? ID : mulInv(q.t, -(q.r || 0)), ...q.geos);
  const V = S.wheel, wheels = []; if (V) for (const [i, z] of [V.zf, V.zr, ...(V.more || [])].entries()) for (const s of [-1, 1]) { const w = wheels.length; wheels.push([s * V.x, V.r, z]); part('w' + w, s < 0 ? TURN : ID, i && V.rear ? V.rear : 'wheel'); part('b' + w, s < 0 ? TURN : ID, (i === 0) === (s > 0) ? 'brakeF' : 'brakeR'); }
  part('taxi', ID, 'taxi'); part('police', ID, 'police');
  types[name] = { s: scale, box: box.map((v) => +v.toFixed(3)), parts: parts.map((p) => ({ n: p.n, inv: p.inv.map((v) => +v.toFixed(6)) })), lods: draws, hinge, wheels, r: V?.r, cab: S.cab && { x: S.cab.x, hip: [S.cab.hip[0] + up, S.cab.hip[1]], wheel: sw, half: S.cab.half, r: S.wheelStyle?.r ?? 0.182, lean: S.cab.seat?.a ?? 0.36, floor: S.cab.floor + up, rear: S.cab.bench && [S.cab.bench.y + up, S.cab.bench.z, S.cab.bench.a] }, info: man.info?.mirror ? { ...man.info, mirror: [man.info.mirror[0] + up, man.info.mirror[1], man.info.mirror[2]] } : man.info || {}, ...(S.rig ? { rig: S.rig.map(({ geos, ...q }) => q), r: S.wheelR } : {}), ...(S.ride ? { ride: S.ride } : {}) };
  console.log(name, 'verts', nv - v0, 'scale', scale, draws.map((d) => d.o.reduce((a, r) => a + r[1] / 3, 0) + '+' + d.g.reduce((a, r) => a + r[1] / 3, 0)).join(' | '));
}
const vb = new Int16Array(nv * 8); { let o = 0; for (const a of VB) { vb.set(a, o); o += a.length; } } const ib = new Uint32Array(ni); { let o = 0; for (const a of IB) { ib.set(a, o); o += a.length; } }
const ev = E.encodeVertexBufferLevel(new Uint8Array(vb.buffer), nv, 16, 3, 0), ei = E.encodeIndexBuffer(new Uint8Array(ib.buffer), ni, 4), gz = zlib.gzipSync(Buffer.concat([ev, ei]), { level: 9 });
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/vehicles.bin', gz);
const json = JSON.stringify({ v: 1, verts: nv, idx: ni, bytes: [ev.length, ei.length], mats: MATS.map((m) => [...lin(m.hex), m.rough, m.metal, m.coat, m.kind, m.a]), names: MATS.map((m) => m.name), types }); fs.writeFileSync(dir + '/vehicles.json', json);
console.log('verts', nv, 'tris', ni / 3, 'raw', ((vb.byteLength + ib.byteLength) / 1e6).toFixed(2) + ' MB', 'packed', (gz.length / 1e6).toFixed(3) + ' MB', 'json', (json.length / 1e3).toFixed(1) + ' kB');
