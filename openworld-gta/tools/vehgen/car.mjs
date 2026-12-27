// Car bodies: the skin (one implicit surface per type) and everything cut from it.
import { curve, smax, smin, ss, clamp, lerp, bump, surface } from './core.mjs';

/** The outer skin of a car. All shape decisions live in the parameter object S (see types.mjs). */
export function skin(S) {
  const { wheel: w } = S, tan = S.shoulderTilt ?? 0.24;
  const W = curve(S.wid), belt = curve(S.belt), top = curve(S.top), crease = curve(S.crease), under = curve(S.under);
  const nose = curve(S.nose), tail = curve(S.tail), wsZ = curve(S.ws), blZ = curve(S.bl), roof = curve(S.roof), gB = curve(S.gBelt), gR = curve(S.gRail), rail = curve(S.rail);
  const arch = (y, z) => Math.min(Math.hypot(z - w.zf, y - (w.yc ?? w.r)), Math.hypot(z - w.zr, y - (w.yc ?? w.r)));
  // half width of the lower body at height y, station z
  const X = (y, z) => {
    const t = y - S.yWide, c = y - crease(z); let x = W(z);
    x -= t > 0 ? S.upIn * (t / 0.34) ** 2 : S.loIn * (t / 0.38) ** 2;
    x -= tan * (Math.sqrt(c * c + 0.00012) + c) * 0.5;                         // the shoulder leans in above the crease
    x -= S.scallop * Math.exp(-(((c + 0.055) / 0.042) ** 2));                    // shallow hollow under it
    const L = y - S.yLow; x += S.lowOut * Math.exp(-((L / 0.05) ** 2));          // lower door line
    const a = arch(y, z); x += S.flare * (1 - ss(S.archR + 0.02, S.archR + S.flareW, a)); // wheel arches swell
    return x;
  };
  const Ht = (x, z) => { const q = Math.min(1.05, Math.abs(x) / (W(z) - 0.03)); return top(z) + (belt(z) - top(z)) * q ** S.crownP + (S.power ? S.power * bump((Math.abs(x) - S.powerX) / S.powerW) * ss(S.powerZ[0], S.powerZ[1], z) * (1 - ss(S.powerZ[2], S.powerZ[3], z)) : 0); };
  const plan = (x, c, p, w0) => c * (Math.abs(x) / w0) ** p, dplan = (x, c, p, w0) => (c * p * (Math.abs(x) / w0) ** (p - 1)) / w0;
  const side = (x, y, z) => Math.abs(x) - X(y, z);
  const front = (x, y, z) => { const d = dplan(x, S.nosePlan[0], S.nosePlan[1], S.w0); return (nose(y) + plan(x, S.nosePlan[0], S.nosePlan[1], S.w0) - z) / Math.sqrt(1 + d * d); };
  const rear = (x, y, z) => { const d = dplan(x, S.tailPlan[0], S.tailPlan[1], S.w0); return (z - tail(y) + plan(x, S.tailPlan[0], S.tailPlan[1], S.w0)) / Math.sqrt(1 + d * d); };
  const lid = (x, y, z) => y - Ht(x, z);
  const lower = (x, y, z) => {
    let d = smax(side(x, y, z), lid(x, y, z), S.kShoulder);
    d = smax(d, front(x, y, z), S.kFront); d = smax(d, rear(x, y, z), S.kRear);
    return smax(d, under(z) - y, S.kUnder);
  };
  // greenhouse
  const gx = (y, z) => { const b = belt(z), t = clamp((y - b) / (rail(z) - b), -0.3, 1.4); return gB(z) + (gR(z) - gB(z)) * t + S.glassBulge * 4 * t * (1 - t); };
  const gs = (x, y, z) => (Math.abs(x) - gx(y, z)) * 0.93;
  const ws = (x, y, z) => (wsZ(y) + S.wsPlan * (x / 0.75) ** 2 - z) * S.wsN;
  const bl = (x, y, z) => (z - blZ(y) + S.blPlan * (x / 0.75) ** 2) * S.blN;
  const rf = (x, y, z) => y - roof(z) + S.roofCrown * (x / 0.6) ** 2;
  const house = (x, y, z) => { let d = smax(gs(x, y, z), rf(x, y, z), S.kRail); d = smax(d, ws(x, y, z), S.kA); return Math.max(smax(d, bl(x, y, z), S.kC), belt(z) - 0.14 - y); };
  const f = (x, y, z) => smin(lower(x, y, z), house(x, y, z), S.kBelt);
  return { f, lower, house, side, front, rear, lid, gs, ws, bl, rf, X, W, belt, top, crease, arch, roof, rail, gx, under, nose, tail, S };
}
export const skinMesh = (K, h = 0.0125) => surface(K.f, K.S.box, h, { half: true, slack: K.S.slack ?? 1.6 });

// ---- panels ---------------------------------------------------------------------------------------------------------
import { Skin, cut, refine, fold, push, mirror, poly, join, mesh, keep, drop, project, grad, add as addV, lathe, tube, plate, rbox, rrect, circle, xf, loops, clone, flip, roundPoly } from './core.mjs';
import { M as MT } from './mats.mjs';
const GAP = 0.011;
const SEAM = [[0.0012, 0.0004, 30], [0.0026, 0.0016, 62], [0.003, 0.004, 90], [0.003, 0.018, 90], [0.0085, 0.0195, 20]];
const LIP = [[0.0015, 0.0006, 35], [0.003, 0.003, 80], [0.003, 0.03, 90]];

/** All pieces of the skin. seams: 1 = real gaps, else the width of a dark line (0 = pieces touch). */
export function panels(S, { seams = 1, h = 0.0125 } = {}) {
  const yc = S.wheel.yc ?? S.wheel.r, K = skin(S), f = K.f, C = S.cuts, sk = seams < 1 ? new Skin(skinMesh(K, h), f) : null; let rest = sk ? null : skinMesh(K, h); const out = {};
  const take = (name, g, { gap = GAP, m = MT.paint, prof = SEAM, from = 3, fine = 0.0065 } = {}) => {
    if (sk) { gap = gap && prof ? seams : 0; sk.split('rest', gap ? (x, y, z) => g(x, y, z) + gap / 2 : g, name); if (gap) sk.split('rest', (x, y, z) => g(x, y, z) - gap / 2, 'seam'); out[name] = { m, g }; return null; }
    refine(rest, g, 0.012, fine, f, 2);
    const [A, r0] = cut(rest, gap ? (x, y, z) => g(x, y, z) + gap / 2 : g, f), [strip, r1] = gap ? cut(r0, (x, y, z) => g(x, y, z) - gap / 2, f) : [mesh(), r0];
    rest = r1; A.m = m; strip.m = MT.gap; out[name] = { A, strip, prof, from, g }; return A;
  };
  // under side and wheel arches
  take("under", (x, y, z) => y - K.under(z) - 0.03, { gap: 0, m: MT.under, prof: null });
  const arch = (x, y, z) => { let d = 9; for (const c of [S.wheel.zf, S.wheel.zr]) { const q = y < yc ? Math.abs(z - c) + (yc - y) * 0.03 : Math.hypot(z - c, (y - yc) * (S.archFlat ?? 1.0)); d = Math.min(d, q - S.archR); } return Math.max(d, 0.5 - Math.abs(x)); };
  take('arch', arch, { gap: 0, prof: null }); delete out.arch;
  const line = (p) => { const c = curve(p); return c; };
  // glass
  const lift = (x, y, z) => K.lower(x, y, z);
  take('windshield', (x, y, z) => Math.max(smax(smax(K.gs(x, y, z) + C.wsSide, K.rf(x, y, z) + C.wsTop, 0.06), C.cowl - lift(x, y, z), 0.05), z - 0.25), { gap: 0.006, m: MT.glass, prof: null });
  take('backlight', (x, y, z) => Math.max(smax(smax(K.gs(x, y, z) + C.blSide, K.rf(x, y, z) + C.blTop, 0.08), C.deck - lift(x, y, z), 0.05), 0.25 - z), { gap: 0.006, m: MT.glass, prof: null });
  const zA = line(C.zA), zB = line(C.zB), zC = line(C.zC), zW = line(C.zW), yBot = line(C.yBot);
  const dlo = (x, y, z) => { let d = smax(K.rf(x, y, z) + C.dloTop, K.belt(z) + C.dloBelt - y, 0.035); d = smax(d, K.ws(x, y, z) + C.dloA, 0.045); d = smax(d, z - zW(y), 0.07); return Math.max(d, 0.4 - Math.abs(x)); };
  const pB = (x, y, z) => Math.abs(z - zB(y)) - C.bPillar;
  out.dlo = dlo;
  take('winF', (x, y, z) => smax(dlo(x, y, z), z - zB(y) + C.bPillar, 0.03), { gap: 0.004, m: MT.glass, prof: null });
  const zP = C.zP && line(C.zP), pw = C.cPillar ?? 0.035;
  if (S.doors === 4 || S.quarter) take('winR', (x, y, z) => { const d = smax(dlo(x, y, z), zB(y) + C.bPillar - z, 0.03); return zP ? smax(d, z - zP(y) + pw, 0.03) : d; }, { gap: 0.004, m: MT.glass, prof: null });
  if (zP) { take('winQ', (x, y, z) => smax(dlo(x, y, z), zP(y) + pw - z, 0.03), { gap: 0.004, m: MT.glass, prof: null }); take('pillarC', (x, y, z) => Math.max(dlo(x, y, z), Math.abs(z - zP(y)) - pw), { gap: 0, m: C.cBody ? MT.paint : MT.gloss, prof: null }); }
  if (S.doors === 4 || S.quarter || C.bBlack) take('pillarB', (x, y, z) => Math.max(dlo(x, y, z), pB(x, y, z)), { gap: 0, m: MT.gloss, prof: null });
  if (C.trim) take('trim', (x, y, z) => dlo(x, y, z) - C.trim, { gap: 0, m: MT.black, prof: null });
  // lamps, grille, intakes
  const uF = (x, z) => Math.abs(x) * 0.75 + (z - S.nose[2][1]) * 0.8, uR = (x, z) => Math.abs(x) * 0.75 + (S.tail[2][1] - z) * 0.8;
  const PF = (pts, r) => { const q = poly(pts, r); return (x, y, z) => (z < -1 ? q(uF(x, z), y) : 9); }, PR = (pts, r) => { const q = poly(pts, r); return (x, y, z) => (z > 1 ? q(uR(x, z), y) : 9); };
  const FR = (pts, r) => { const q = poly([...pts, ...pts.slice().reverse().filter((p) => p[0] > 0).map((p) => [-p[0], p[1], p[2]])], r); return (x, y, z) => (z < -1 ? q(x, y) : 9); };
  take('headlamp', PF(C.head, C.headR), { m: MT.lens, gap: 0.008 });
  take('taillamp', PR(C.tail, C.tailR), { m: MT.tailLens, gap: 0.008 });
  C.grille && take('grille', FR(C.grille, C.grilleR), { m: MT.black, gap: 0.004 });
  C.intake && take('intake', FR(C.intake, C.intakeR), { m: MT.black, gap: 0.004 });
  C.vent && take('vent', FR(C.vent, C.ventR), { m: MT.black, gap: 0.004 });
  C.fog && take('fog', PF(C.fog, C.fogR), { m: MT.black, gap: 0.004 });
  if (C.diffuser) { const q = poly(C.diffuser, 0.03); take('diffuser', (x, y, z) => (z > 1.2 ? q(uR(x, z), y) : 9), { m: MT.black, gap: 0.004 }); }
  if (C.skirt) take('skirt', (x, y, z) => Math.max(y - C.skirt, 0.4 - Math.abs(x)), { m: MT.black, gap: 0.004 });
  if (C.clad) take('clad', (x, y, z) => { let d = 9; for (const c of [S.wheel.zf, S.wheel.zr]) d = Math.min(d, Math.hypot(z - c, y - yc) - S.archR - C.clad); return Math.max(d, 0.5 - Math.abs(x)); }, { gap: 0.004, m: MT[C.cladM ?? 'black'] });
  if (C.sideVent) { const q = poly(C.sideVent, C.sideVentR ?? 0.03); take('sideVent', (x, y, z) => (Math.abs(x) > 0.55 ? q(z, y) : 9), { m: MT.black, gap: 0.004 }); }
  if (C.stripe) { const q = C.stripe; take('stripe', q.fn, { m: MT[q.m ?? 'paint2'], gap: 0, prof: null }); }
  // opening panels
  const hoodW = line(C.hoodW), hoodF = line(C.hoodF), cowlZ = line(C.cowlZ);
  take('hood', (x, y, z) => { const a = Math.abs(x); let d = smax(a - hoodW(z), hoodF(a) - z, 0.05); d = smax(d, z - cowlZ(a), 0.03); return Math.max(d, -0.06 - K.lid(x, y, z)); });
  take('cowl', (x, y, z) => { const a = Math.abs(x); return Math.max(cowlZ(a) - z, a - 0.74, z + 0.6, K.gs(x, y, z) + 0.02, -0.05 - K.lid(x, y, z), K.ws(x, y, z) - 0.03); }, { m: MT.black, gap: 0.004 });
  if (C.trunkW) { const tw = line(C.trunkW), tf = line(C.trunkF); take('trunk', (x, y, z) => { const a = Math.abs(x); let d = smax(a - tw(y), tf(a) - z, 0.05); return smax(d, C.trunkY - y, 0.06); }); }
  const frame = (x, y, z) => y - (K.belt(z) + C.dloBelt - (C.trim || 0) - 0.0015);
  take('doorF', (x, y, z) => { let d = smax(zA(y) - z, yBot(z) - y, 0.08); d = smax(d, z - zB(y), 0.03); d = smax(d, frame(x, y, z), 0.02); return Math.max(d, 0.4 - Math.abs(x)); });
  if (S.doors === 4) take('doorR', (x, y, z) => { let d = smax(zB(y) - z, yBot(z) - y, 0.04); d = smax(d, C.archGap - Math.hypot(z - S.wheel.zr, y - yc), 0.08); d = smax(d, z - zC(y), 0.08); d = smax(d, frame(x, y, z), 0.02); return Math.max(d, 0.4 - Math.abs(x)); });
  const bF = line(C.bumpF), bR = line(C.bumpR);
  take('bumperF', (x, y, z) => Math.max(z - bF(y), y - 0.9), { m: MT.paint });
  take('bumperR', (x, y, z) => Math.max(bR(y) - z, y - C.bumpRTop), { m: MT.paint });
  if (C.fuel) { const q = poly(rrect(0.17, 0.17, 0.04, 5, C.fuel[0], C.fuel[1])); take('fuel', (x, y, z) => (x > 0.6 ? q(z, y) : 9)); }
  if (sk) { out.rest = { m: MT.paint }; return { K, out, sk }; }
  rest.m = MT.paint; out.shell = { A: rest, strip: mesh(), prof: SEAM, from: 3 };
  return { K, out };
}
