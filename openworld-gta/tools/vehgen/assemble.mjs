import * as C from './core.mjs'; import { panels } from './car.mjs'; import * as Q from './parts.mjs'; import { interior, steering } from './interior.mjs'; import { M as MT } from './mats.mjs';
const { fold, mirror, push, flip, keep, drop, cut, xf, mesh, join, rbox, tube, lathe, hit, stick, normalAt } = C;
/** Places on the decal sheet: see engine/VehicleDecals.js */
export const UV = { plate: [0, 0.94, 0.25, 1], cluster: [0, 0.64, 0.25, 0.76], screen: [0.25, 0.64, 0.5, 0.76], sign: [0, 0.57, 0.25, 0.64], text: [0.25, 0.57, 0.5, 0.64], box: [0.5, 0.5, 1, 0.76] };
/** Moved skin P of M: what lay on the centre line stays on it, so that both halves still meet. */
function mid(M, P) { for (let i = 0; i < M.p.length; i += 3) if (Math.abs(M.p[i]) < 0.0008) P.p[i] = 0; return P; }
/** Close-up model: { part: [meshes] } with parts body, hood, door, glass, glassDoor, steer. */
export function detailed(S) {
  const { K, out } = panels(S), T = { body: [], hood: [], door: [], glass: [], glassDoor: [], steer: [] }, B = (...a) => T.body.push(...a), both = (...L) => { for (const M of L) B(M, mirror(M)); };
  const f = K.f, tag = (k, M) => { M.ex = k; return M; };
  const seam = (q) => fold(q.A, q.prof, { from: q.from, m2: MT.gap });
  // plain panels, both sides
  for (const n of ['shell', 'fuel', 'doorR', 'bumperF', 'bumperR', 'trunk', 'cowl', 'diffuser', 'skirt', 'clad']) if (out[n]) both(...seam(out[n]));
  for (const n of ['stripe', 'pillarC']) if (out[n] && (n === 'stripe' || S.cuts.cBody)) both(out[n].A);
  if (out.under) { both(out.under.A); }
  for (const M of seam(out.hood)) T.hood.push(M, mirror(M)); { const u = flip(push(out.hood.A, -0.014)), hw = C.curve(S.cuts.hoodW), hf = C.curve(S.cuts.hoodF), hc = C.curve(S.cuts.cowlZ), [pad, rim] = cut(u, (x, y, z) => C.smax(C.smax(Math.abs(x) - hw(z) + 0.1, hf(Math.abs(x)) + 0.13 - z, 0.06), z - hc(Math.abs(x)) + 0.1, 0.06)); pad.m = MT.black; rim.m = MT.jamb; T.hood.push(pad, mirror(pad), rim, mirror(rim)); }
  // front doors: the right one is part of the body, the left one swings
  const dr = seam(out.doorF); B(...dr); T.door.push(...dr.map(mirror));
  const jamb = flip(fold(out.doorF.A, [[0.011, 0.003, 90], [0.011, 0.06, 90]], { from: 0, m2: MT.jamb })[1]); B(mirror(jamb));
  // glass
  const pane = (M, m) => { const G = mid(M, push(M, -0.0035)); G.m = m; return G; };
  { const w = out.windshield.A, g = out.windshield.g, [clear, band] = cut(C.refine(C.clone(w), (x, y, z) => g(x, y, z) + 0.035, 0.01, 0.007, f, 1), (x, y, z) => g(x, y, z) + 0.035, f); for (const M of [pane(clear, MT.glass), pane(band, MT.frit)]) T.glass.push(M, mirror(M)); }
  { const w = out.backlight.A, g = out.backlight.g, [clear, band] = cut(C.refine(C.clone(w), (x, y, z) => g(x, y, z) + 0.03, 0.01, 0.007, f, 1), (x, y, z) => g(x, y, z) + 0.03, f); for (const M of [pane(clear, MT.glass), pane(band, MT.frit)]) T.glass.push(M, mirror(M)); }
  if (out.winR && out.winR.A.t.length) { const p = pane(out.winR.A, S.privacy ? MT.glassDark : MT.glass); T.glass.push(p, mirror(p)); }
  const wf = pane(out.winF.A, MT.glass); T.glass.push(wf); T.glassDoor.push(mirror(wf));
  if (out.winQ) { const p = pane(out.winQ.A, S.privacy ? MT.glassDark : MT.glass); T.glass.push(p, mirror(p)); }
  if (out.pillarC && !S.cuts.cBody) { const [p] = fold(push(out.pillarC.A, 0.001), [[0.001, 0.001, 45], [0.001, 0.01, 90]]); both(p); }
  if (out.pillarB) { const [p] = fold(push(out.pillarB.A, 0.001), [[0.001, 0.001, 45], [0.001, 0.01, 90]]); both(p); }
  if (out.trim) for (const M of fold(push(out.trim.A, 0.0012), [[0.0008, 0.0008, 45], [0.001, 0.02, 90]])) { M.m = MT[S.cuts.trimM ?? 'black']; B(M); const zb = C.curve(S.cuts.zB), [d, r] = cut(mirror(M), (x, y, z) => z - zb(y)); T.door.push(d); B(r); }
  // inner side of roof and pillars
  { const up = (M) => keep(M, (x, y, z) => K.belt(z) + 0.0 - y, f), L = [out.shell, out.doorF, out.doorR].filter(Boolean).map((q) => up(q.A)).filter((M) => M.t.length).map((M) => { const I = flip(mid(M, push(M, -0.028))); I.m = MT[S.cab.liner ?? 'liner']; return I; }); both(...L); const win = [out.winF, out.winR, out.winQ, out.windshield, out.backlight].filter((q) => q && q.A.t.length); for (const q of win) { const D = flip(fold(q.A, [[0.005, 0.004, 90], [0.005, 0.03, 90]], { from: 0, m2: MT.gap })[1]); both(D); } }
  // wheel houses
  for (const c of [S.wheel.zf, S.wheel.zr]) { const r = S.archR + 0.012, x1 = S.houseX?.[1] ?? S.wheel.x + 0.11, x0 = S.houseX?.[0] ?? S.wheel.x - 0.3, L = lathe([[r, x1], [r, x0], [0.05, x0]], 26, MT.under, Math.PI * -0.12, Math.PI * 1.12); both(tag(1, flip(xf(L, { r: [-Math.PI / 2, 0, 0], t: [0, S.wheel.yc ?? S.wheel.r, c] })))); }
  // lamps and openings
  both(...Q.headlamp(K, out.headlamp, S).filter((M) => M.m !== MT.lens)); for (const M of Q.headlamp(K, out.headlamp, S).filter((M) => M.m === MT.lens)) T.glass.push(M, mirror(M));
  both(...Q.taillamp(K, out.taillamp, S));
  for (const n of ['grille', 'intake', 'fog', 'vent']) if (out[n]) both(...Q.grille(K, out[n], S.openings[n])); if (out.sideVent) both(...Q.grille(K, out.sideVent, { sink: 0.02, depth: 0.09, ...S.openings.sideVent, pattern: (x, y, z) => S.openings.sideVent.pattern(z, y) }));
  const front = (x, y) => hit(f, [x, y, -3.4], [0, 0, 1]), back = (x, y) => hit(f, [x, y, 3.4], [0, 0, -1]), sideP = (y, z) => hit(f, [1.6, y, z], [-1, 0, 0]);
  if (S.plateF) B(...Q.licence(UV.plate).map((M) => tag(1, M)).map((M) => stick(M, f, front(0, S.plateF), { off: 0.012, n: C.unit([0, normalAt(f, front(0, S.plateF))[1], -1]) })));
  if (S.plateR) B(...Q.licence(UV.plate).map((M) => tag(1, M)).map((M) => stick(M, f, back(0, S.plateR), { off: 0.006, n: C.unit([0, normalAt(f, back(0, S.plateR))[1], 1]) })));
  if (S.badge) { const b = lathe([[0, 0.006], [0.02, 0.0055], [0.034, 0.003], [0.036, 0]], 20, MT.chrome); B(stick(xf(b, { r: [0, -Math.PI / 2, 0] }), f, front(0, S.badge[0]), { off: S.badge[2] ?? 0.004 }), stick(xf(b, { r: [0, -Math.PI / 2, 0] }), f, back(0, S.badge[1]), { off: 0.002 })); }
  // handles and mirrors
  for (const [y, z] of S.handles) { const p = sideP(y, z), H = Q.handle(S.handleL ?? 0.19, MT[S.handleM ?? 'paint']).map((M) => stick(tag(1, M), f, p)); const isF = z < S.cuts.zB[1][1]; for (const M of H) { B(M); (isF ? T.door : T.body).push(mirror(M)); } }
  { const [y, z] = S.mirror.at, p = hit(f, [1.6, y, z], [-1, 0, 0]), H = Q.mirrorCap(S).map((M) => xf(tag(1, M), { t: [p[0] - 0.01, p[1], p[2]] })); B(...H); T.door.push(...H.map(mirror)); }
  if (S.wipers) for (const w of S.wipers) B(...Q.wiper(K, ...w));
  if (S.fin) B(Q.finAntenna(K, S.fin)); if (S.rails) both(...Q.roofRail(K, S.rails).map((M) => tag(1, M))); if (S.wing) B(...Q.wing(K, S.wing).map((M) => tag(1, M))); if (S.fins) both(...Q.diffuserFins(K, S.fins).map((M) => tag(1, M))); if (S.lip) both(...Q.frontLip(K, S.lip).map((M) => tag(1, M)));
  for (const e of S.exhaust || []) both(...Q.exhaust(...e).map((M) => tag(1, M)));
  // cabin
  const skinSide = join([out.shell, out.doorF, out.doorR].filter(Boolean).map((q) => q.A));
  S.cab.skin = skinSide; const I = interior(K, S, UV).map((M) => tag(2, M)), zA = C.curve(S.cuts.zA), zB = C.curve(S.cuts.zB);
  B(...I); // split the left front card off so that it swings with the door
  { const D = (x, y, z) => Math.max(zA(y) + 0.012 - z, z - zB(y) + 0.012, x + 0.5, S.cuts.yBot[0][1] - y, y - K.belt(z) - 0.02), L = []; for (const M of T.body) { if (!I.includes(M) || !M.card) { L.push(M); continue; } const [a, b] = cut(M, D); a.ex = b.ex = 2; if (a.t.length) T.door.push(a); if (b.t.length) L.push(b); } T.body = L; }
  // things nobody should see through: engine bay and boot
  const box = (w, h, d, t, m = 'gap') => xf(rbox(w, h, d, 0.01, 1, MT[m]), { t }); if (S.block) for (const b of S.block) B(box(...b));
  if (S.engine) B(...Q.engine(S.engine).map((M) => tag(2, M)));
  T.steer.push(...steering(S.wheelStyle || {}));
  return { K, out, T };
}

/** Models for a distance, cut from one watertight skin. level 1: separate parts, dark seam lines; 2, 3: one closed shell. */
export function light(S, level) {
  const { K, out, sk } = panels(S, { seams: level === 1 ? 0.0095 : 0, h: level === 1 ? 0.0165 : 0.022 }), T = { body: [], hood: [], door: [], glass: [], glassDoor: [], steer: [] }, far = level > 2, one = level > 1, mat = {};
  for (const [n, q] of Object.entries(out)) if (q.m !== undefined) mat[n] = q.m; mat.seam = MT.gap; const lay = (from, g, to, m) => { if (sk.split(from, g, to)) mat[to] = m; };
  if (mat.trim !== undefined) mat.trim = MT[S.cuts.trimM ?? 'black'];
  // lamps drawn onto the skin
  if (far) { mat.headlamp = MT.head; mat.taillamp = MT.tail; } else {
    const g = out.headlamp.g, L = S.lamp; for (const [x, y, r] of L.units) lay('headlamp', (X, Y) => Math.hypot(Math.abs(X) - x, Y - y) - r * 0.95, 'unit', MT.head);
    if (L.drl) lay('headlamp', (x, y, z) => Math.max(g(x, y, z) + L.drl.in, -(g(x, y, z) + L.drl.in + L.drl.w * 1.3), L.drl.clip ? L.drl.clip(x, y, z) : -1), 'drl', MT.drl);
    if (L.ind) lay('headlamp', (x, y, z) => Math.max(g(x, y, z) + 0.008, L.ind(x, y, z)), 'indF', MT.ind); mat.headlamp = MT.gloss;
    const q = out.taillamp.g; S.rearLamp.bars.forEach((b, i) => lay('taillamp', (x, y, z) => Math.max(q(x, y, z) + (b.in ?? 0.008), b.fn(x, y, z, q)), 'bar' + i, MT[b.m])); mat.taillamp = MT[S.rearLamp.base ?? 'tailLens'];
    for (const n of ['grille', 'intake', 'fog', 'vent', 'sideVent']) if (out[n]) { const G = S.openings[n]; if (G.frame) lay(n, (x, y, z) => -(out[n].g(x, y, z) + G.frame), n + 'Fr', MT[G.frameM ?? 'chrome']); }
  }
  const W = { windshield: 1, backlight: 1, winF: 1, winR: 1, winQ: 1 }; if (one) for (const n in W) if (mat[n] !== undefined) mat[n] = MT.glassO; else if (S.privacy) { mat.winR = MT.glassDark; if (mat.winQ !== undefined) mat.winQ = MT.glassDark; }
  if (far) { for (const n of ['fuel', 'cowl', 'fog', 'vent']) if (mat[n] !== undefined) mat[n] = MT.paint; for (const n of ['skirt', 'diffuser', 'under', 'grille', 'intake', 'clad', 'sideVent']) if (mat[n] !== undefined) mat[n] = MT.black; for (const n of S.cuts.cBody ? ['pillarB', 'trim'] : ['pillarB', 'pillarC', 'trim']) if (mat[n] !== undefined) mat[n] = MT.glassO; }
  // halves joined per material, so that the reduction sees one closed skin
  const put = (dst, names, only) => { const by = {}; for (const n of names) { if (mat[n] === undefined) continue; const M = sk.part(n, mat[n]); if (M.t.length) (by[mat[n]] ||= []).push(M); } for (const L of Object.values(by)) { const M = join(L); if (only !== -1) dst.push(M); if (only !== 1) dst.push(mirror(M)); } };
  const all = Object.keys(mat).filter((n) => n !== 'arch');
  if (one) put(T.body, all); else { const own = new Set(['hood', 'doorF', 'windshield', 'backlight', 'winF', 'winR', 'winQ']); put(T.body, all.filter((n) => !own.has(n))); put(T.hood, ['hood']); put(T.body, ['doorF'], 1); put(T.door, ['doorF'], -1); put(T.glass, ['windshield', 'backlight', 'winR', 'winQ']); put(T.glass, ['winF'], 1); put(T.glassDoor, ['winF'], -1); }
  return { K, out, T };
}

/** Equipment that only some cars of a type carry: { part: [meshes] }. */
export function extras(S, K, far = false) { const f = K.f, top = (x, z) => hit(f, [x, 3, z], [0, -1, 0])[1], E = {}; if (S.taxi) { const z = S.taxi.z; E.taxi = Q.roofSign(far).map((M) => xf(M, { t: [0, top(0.2, z), z] })); }
  if (S.police) { const P = S.police; E.police = [...Q.lightBar(P.w ?? 1.12, far).map((M) => xf(M, { t: [0, top(0.42, P.z), P.z] })), ...(P.push ? Q.pushBar(P.push, far) : []), ...(far ? [] : [...Q.spotLamp().map((M) => xf(M, { t: P.spot })), ...(P.whips || []).map(([x, z]) => { const y = top(x, z); return tube([[x, y - 0.01, z], [x, y + 0.05, z + 0.01], [x, y + 0.5, z + 0.09]], [0.009, 0.005, 0.0035], 5, MT.black); })])]; }
  return E; }
