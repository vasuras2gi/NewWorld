// =====================================================================================
//  AnimalModels - street dogs, cows and bulls: one melted skin over a real skeleton.
//  Legs are placed by where the foot stands (two-bone IK), so paws and hooves do not slide.
//  Animals look towards -z; heights in metres. The coat (colours, patches, pale belly) is painted by
//  the shader, so every animal can look different while all of them share one program and one shape.
// =====================================================================================
import * as THREE from "three";
import { Sculpt } from "./MonsterSculpt";
import { chainCompile } from "../engine/GfxShared";

const FUR = 0, HORN = 1, DARK = 2, FLESH = 3, SG = [-1, 1];
const { sin, cos, atan2, acos, hypot, min, PI } = Math;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// hip / shoulder joints [x, y, z]; hind = thigh, shin, hock-to-foot; fore = upper arm, forearm, wrist-to-foot
export const RIG = {
  dog: {
    hips: [0.46, 0.2], hind: [0.062, -0.03, 0.03, 0.19, 0.19, 0.13], fore: [0.066, -0.075, -0.2, 0.16, 0.165, 0.085],
    chest: [0, 0, -0.2], neck: [0, 0.035, -0.25], head: [0, 0.128, -0.1], jaw: [0, -0.022, -0.055], ear: [0.034, 0.052, 0.0], tail: [0, 0.045, 0.1], seg: 0.11,
    m: [0.2, 0.12], r: 0.3, height: 0.72, long: 0.32,
  },
  cow: {
    hips: [1.1, 0.52], hind: [0.17, -0.06, 0.08, 0.44, 0.43, 0.37], fore: [0.17, -0.2, -0.57, 0.36, 0.36, 0.28],
    chest: [0, 0, -0.5], neck: [0, 0.06, -0.62], head: [0, 0.2, -0.46], jaw: [0, -0.1, -0.12], ear: [0.12, 0.02, 0.02], tail: [0, 0.14, 0.24], seg: 0.3,
    m: [0.12, 0.05], r: 0.55, height: 1.5, long: 0.85,
  },
};
RIG.bull = { ...RIG.cow, hips: [1.17, 0.54], hind: [0.18, -0.06, 0.08, 0.46, 0.46, 0.39], fore: [0.21, -0.22, -0.6, 0.38, 0.38, 0.3], neck: [0, 0.1, -0.64], height: 1.65, r: 0.62, long: 0.9 };
export const KINDS = ["dog", "cow", "bull"];
const LEGS = ["hL", "hR", "fL", "fR"];

export function buildRig(kind) {
  const q = RIG[kind], B = {}, bone = (n, p, x, y, z) => { const b = (B[n] = new THREE.Bone()); b.name = n; b.position.set(x, y, z); p?.add(b); return b; };
  const hips = bone("hips", null, 0, q.hips[0], q.hips[1]), chest = bone("chest", hips, ...q.chest), neck = bone("neck", chest, ...q.neck), head = bone("head", neck, ...q.head);
  bone("jaw", head, ...q.jaw);
  for (const s of SG) bone(s < 0 ? "earL" : "earR", head, s * q.ear[0], q.ear[1], q.ear[2]);
  let t = bone("tail1", hips, ...q.tail); t = bone("tail2", t, 0, 0, q.seg); bone("tail3", t, 0, 0, q.seg);
  for (const n of LEGS) {
    const h = n[0] === "h", L = h ? q.hind : q.fore, s = n[1] === "L" ? -1 : 1;
    // the shoulder joint is given from the hips but hangs on the chest
    const a = bone(n + "1", h ? hips : chest, s * L[0], L[1], h ? L[2] : L[2]), b = bone(n + "2", a, 0, -L[3], 0), c = bone(n + "3", b, 0, -L[4], 0);
    bone(n + "4", c, 0, -L[5], 0);
  }
  return B;
}

/** A pose: everything the drawing needs, in plain numbers (they are eased towards each other). */
export const newPose = () => ({ y: 0, pitch: 0, roll: 0, chest: 0, neck: 0, head: 0, turn: 0, jaw: 0, ear: 0, tail: 0, curl: 0, wag: 0, sway: 0, f: [0, 0, 0, 0].map(() => ({ y: 0, z: 0, m: 0 })) });

/** Put the bones into pose P. f = foot offsets from where it stands: z forward is negative, m = how far the foot folds back. */
export function applyPose(B, kind, P) {
  const q = RIG[kind], H = q.hips, hy = H[0] + P.y, hz = H[1], cp = cos(P.pitch), sp = sin(P.pitch), pc = P.pitch + P.chest, cc = cos(pc), sc = sin(pc);
  B.hips.position.set(0, hy, hz); B.hips.rotation.set(P.pitch, P.sway, P.roll);
  B.chest.rotation.set(P.chest, -P.sway * 1.6 + P.turn * 0.12, -P.roll);
  B.neck.rotation.set(P.neck - pc, P.turn * 0.45, 0); B.head.rotation.set(P.head - P.neck, P.turn * 0.45, P.tilt || 0);
  B.jaw.rotation.x = -P.jaw;
  B.earL.rotation.set(P.ear, 0, -(P.earOut || 0)); B.earR.rotation.set(P.ear, 0, P.earOut || 0);
  B.tail1.rotation.set(P.tail - P.pitch, P.wag, 0); B.tail2.rotation.set(P.curl, P.wag * 0.6, 0); B.tail3.rotation.set(P.curl, P.wag * 0.6, 0);
  const cy = hy + q.chest[1] * cp - q.chest[2] * sp, cz = hz + q.chest[1] * sp + q.chest[2] * cp;
  for (let i = 0; i < 4; i++) {
    const hind = i < 2, L = hind ? q.hind : q.fore, F = P.f[i], base = hind ? P.pitch : pc, c = hind ? cp : cc, s = hind ? sp : sc;
    const jy = (hind ? hy : cy) + L[1] * c - L[2] * s, jz = (hind ? hz : cz) + L[1] * s + L[2] * c;
    const stand = hind ? H[1] + L[2] + q.m[0] * 0.25 : H[1] + q.chest[2] + L[2] - q.m[1] * 0.2;
    const M = q.m[hind ? 0 : 1] - F.m, ty = F.y + (P.toe || 0) + L[5] * cos(M), tz = stand + F.z + L[5] * sin(M); // the hock / wrist
    let dy = ty - jy, dz = tz - jz; const a = L[3], b = L[4], D = clamp(hypot(dy, dz), Math.abs(a - b) + 0.01, a + b - 0.004), phi = atan2(-dz, -dy), al = acos(clamp((a * a + D * D - b * b) / (2 * a * D), -1, 1));
    const A = phi + (hind ? al : -al), ky = -cos(A) * a, kz = -sin(A) * a; dy = -cos(phi) * D; dz = -sin(phi) * D;
    const Bn = atan2(-(dz - kz), -(dy - ky)), n = LEGS[i];
    B[n + "1"].rotation.x = A - base; B[n + "2"].rotation.x = Bn - A; B[n + "3"].rotation.x = M - Bn; B[n + "4"].rotation.x = -M - F.m * 0.55;
  }
}

/** The point where a line from inside comes out through the last skin (so eyes and noses sit on it, whatever it melted into). */
function onSkin(K, b, p, d, sink = 0) {
  const m = K.at[b].m, g = K.g, v = new THREE.Vector3(), l = hypot(...d), st = g.cell * 0.12; let t = 0;
  for (; t < 0.5; t += st) { v.set(p[0] + (d[0] / l) * t, p[1] + (d[1] / l) * t, p[2] + (d[2] / l) * t).applyMatrix4(m); if (K._field(g, v.x, v.y, v.z) >= 0) break; }
  t -= sink; return [p[0] + (d[0] / l) * t, p[1] + (d[1] / l) * t, p[2] + (d[2] / l) * t];
}
function eye(K, s, p, d, r, iris) {
  const c = onSkin(K, "head", p, d, r * 0.45), l = hypot(...d), o = (k, y) => [c[0] + (d[0] / l) * r * k, c[1] + (d[1] / l) * r * k + r * y, c[2] + (d[2] / l) * r * k];
  K.ball("head", o(-0.22, 0), [r * 1.3, r * 1.12, r * 1.3], { col: 0x120b08, kind: DARK, seg: 10 }).ball("head", c, r, { col: iris, kind: DARK, seg: 12 }).ball("head", o(0.42, 0), r * 0.7, { col: 0x050303, kind: DARK, seg: 9, fine: true }).ball("head", o(0.95, 0.42), r * 0.2, { col: 0xffffff, kind: DARK, seg: 5, fine: true });
}

function dogBody(K) {
  const W = 0xffffff, S = 0xf7f4f1;
  K.group(0.014, 0.0135);
  K.cap("hips", [0, 0.0, 0.04], [0, 0.005, -0.18], 0.078, 0.074, W).ell("hips", [0, 0.0, 0.06], [0.078, 0.082, 0.09], W).ell("hips", [0, -0.012, -0.13], [0.07, 0.078, 0.1], W);
  K.cap("chest", [0, 0.0, 0.02], [0, -0.03, -0.17], 0.078, 0.1, W).ell("chest", [0, -0.065, -0.14], [0.08, 0.108, 0.14], W).ell("chest", [0, 0.045, -0.19], [0.055, 0.05, 0.09], W).ell("chest", [0, -0.05, -0.25], [0.07, 0.085, 0.06], W);
  K.cap("neck", [0, -0.02, 0.015], [0, 0.11, -0.082], 0.092, 0.062, W).cap("neck", [0, -0.065, -0.01], [0, 0.072, -0.09], 0.062, 0.048, W);
  for (const s of SG) {
    const h = s < 0 ? "L" : "R";
    K.cap("h" + h + "1", [0, 0.01, 0], [0, -0.17, -0.005], 0.066, 0.036, W).ell("h" + h + "1", [s * 0.004, -0.06, 0.02], [0.046, 0.09, 0.062], W);
    K.cap("f" + h + "1", [-s * 0.008, 0.045, 0.01], [0, -0.14, 0], 0.052, 0.034, W);
  }
  for (const s of SG) {
    const h = s < 0 ? "L" : "R";
    K.cap("h" + h + "2", [0, 0.012, 0], [0, -0.18, 0.004], 0.036, 0.0185, W).cap("h" + h + "3", [0, 0.006, 0.004], [0, -0.115, 0], 0.0195, 0.0165, S);
    K.cap("f" + h + "2", [0, 0.012, 0], [0, -0.16, 0], 0.034, 0.02, W).cap("f" + h + "3", [0, 0.004, 0], [0, -0.07, 0], 0.0205, 0.018, S);
    for (const g of ["h", "f"]) { K.ell(g + h + "4", [0, 0.003, -0.012], [0.0225, 0.018, 0.029], S); for (const t of SG) K.ell(g + h + "4", [t * 0.0095, -0.004, -0.033], [0.0095, 0.012, 0.015], S); }
  }
  K.group(0.009, 0.012);
  K.cap("jaw", [0, -0.003, 0.0], [0, -0.008, -0.076], 0.025, 0.0165, S);
  const T = 0.11; K.cap("tail1", [0, 0, -0.02], [0, 0, T], 0.03, 0.026, W).cap("tail2", [0, 0, 0], [0, 0, T], 0.026, 0.023, W).cap("tail3", [0, 0, 0], [0, 0, T * 0.8], 0.023, 0.009, W);
  K.group(0.009, 0.0105); // the head by itself, so that brow, cheeks and muzzle stay apart
  K.ell("head", [0, 0.016, -0.018], [0.05, 0.045, 0.066], W).cap("head", [0, 0.0, 0.0], [0, 0.0, 0.03], 0.045, 0.046, W);
  K.cap("head", [0, 0.0, -0.055], [0, -0.012, -0.15], 0.04, 0.025, 0xb8aca2).ell("head", [0, 0.006, -0.148], [0.021, 0.015, 0.022], 0x8a7c74);
  for (const s of SG) K.ell("head", [s * 0.03, -0.008, -0.036], [0.021, 0.026, 0.036], W).ell("head", [s * 0.02, 0.043, -0.056], [0.016, 0.0095, 0.018], W).ell("head", [s * 0.015, -0.015, -0.132], [0.0155, 0.017, 0.028], 0xb8aca2);
  for (const s of SG) eye(K, s, [s * 0.012, 0.022, -0.05], [s * 0.7, 0.16, -0.64], 0.0082, 0x3a1c06);
  for (const s of SG) { // ears: thin leaves with a darker inside
    const b = s < 0 ? "earL" : "earR";
    K.tube(b, [[0, -0.018, 0.0], [s * 0.006, 0.035, 0.002], [s * 0.012, 0.085, -0.004]], (t) => 0.04 * (1 - t * 0.93) ** 0.8, { col: W, col2: 0xb8a898, kind: FUR, n: 6, s: 8, sx: 0.58 });
  }
  K.ball("head", [0, 0.002, -0.171], [0.0178, 0.0142, 0.0135], { col: 0x0c0a0a, kind: DARK, seg: 10 });
  K.ball("jaw", [0, 0.012, -0.05], [0.0125, 0.004, 0.045], { col: 0xc0545c, kind: FLESH, seg: 8, fine: true });
  for (const s of SG) K.tube("head", [[s * 0.011, -0.022, -0.139], [s * 0.011, -0.036, -0.141]], [0.0034, 0.0008], { col: 0xf2ead8, kind: HORN, n: 3, s: 5, fine: true });
}

function cowBody(K, q, bull) {
  const W = 0xffffff, S = 0xdcd4cc, g = bull ? 1.08 : 1;
  K.group(0.055, 0.042);
  K.cap("hips", [0, 0.02, 0.1], [0, 0.0, -0.42], 0.25, 0.31 * g, W).ell("hips", [0, 0.03, 0.17], [0.25, 0.24, 0.2], W).ell("hips", [0, -0.12, -0.32], [0.3 * g, bull ? 0.28 : 0.33, 0.42], W);
  K.cap("chest", [0, 0, 0.05], [0, -0.03, -0.42], 0.31 * g, 0.3 * g, W).ell("chest", [0, -0.14, -0.2], [0.31 * g, 0.33, 0.42], W).ell("chest", [0, -0.14, -0.52], [0.2 * g, 0.29, 0.2], W);
  for (const s of SG) K.ell("hips", [s * 0.21, 0.19, -0.2], [0.07, 0.06, 0.09], W);
  K.cap("hips", [0, 0.27, 0.12], [0, 0.24, -0.4], 0.055, 0.06, W).cap("chest", [0, 0.25, 0.04], [0, 0.27, -0.3], 0.06, 0.07, W);
  K.ell("chest", [0, bull ? 0.36 : 0.3, -0.42], bull ? [0.16, 0.25, 0.25] : [0.11, 0.13, 0.2], W); // the zebu's hump
  for (const s of SG) { K.ell("hips", [s * 0.17, 0.17, -0.1], [0.075, 0.07, 0.1], W).ell("chest", [s * 0.19, -0.02, -0.46], [0.12, 0.27, 0.19], W); }
  K.cap("neck", [0, -0.03, 0.08], [0, 0.17, -0.42], (bull ? 0.25 : 0.2), 0.125 * g, W).cap("neck", [0, -0.16, 0.06], [0, 0.03, -0.38], (bull ? 0.2 : 0.15), 0.095, W);
  for (const s of SG) {
    const h = s < 0 ? "L" : "R";
    K.cap("h" + h + "1", [-s * 0.01, 0.02, 0.0], [0, -0.38, -0.01], 0.19, 0.095, W).ell("h" + h + "1", [0, -0.14, 0.04], [0.12, 0.23, 0.17], W);
    K.cap("f" + h + "1", [-s * 0.02, 0.12, 0.08], [0, -0.32, 0], 0.15, 0.09, W);
  }
  if (!bull) K.ell("hips", [0, -0.4, -0.06], [0.13, 0.12, 0.17], 0xe0b0a0);
  K.group(0.022, 0.032);
  for (const s of SG) {
    const h = s < 0 ? "L" : "R";
    K.cap("h" + h + "2", [0, 0.03, 0], [0, -0.4, 0.012], 0.098, 0.052, W).cap("h" + h + "3", [0, 0.01, 0.012], [0, -0.29, 0], 0.056, 0.042, S).ell("h" + h + "3", [0, -0.3, 0], [0.052, 0.045, 0.054], S);
    K.cap("f" + h + "2", [0, 0.03, 0], [0, -0.35, 0], 0.088, 0.054, W).cap("f" + h + "3", [0, 0, 0], [0, -0.2, 0], 0.052, 0.042, S).ell("f" + h + "3", [0, -0.22, 0], [0.052, 0.045, 0.054], S);
  }
  K.cap("jaw", [0, -0.01, 0.0], [0, -0.028, -0.17], 0.06, 0.045, S);
  K.group(0.02, 0.025); // the head by itself: broad forehead, long flat face, deep cheeks
  K.ell("head", [0, 0.06, -0.03], [0.115 * g, 0.075, 0.1], W).cap("head", [0, 0.03, 0.06], [0, 0.03, -0.04], 0.11 * g, 0.105 * g, W).cap("head", [0, 0.025, -0.09], [0, -0.085, -0.33], 0.083 * g, 0.056, W);
  for (const s of SG) K.ell("head", [s * 0.055, -0.035, -0.075], [0.045, 0.075, 0.095], W).ell("head", [s * 0.078 * g, 0.066, -0.105], [0.034, 0.024, 0.04], W).ell("head", [s * 0.05, 0.1, 0.0], [0.045, 0.035, 0.045], W);
  for (const s of SG) eye(K, s, [s * 0.03, 0.03, -0.12], [s, 0.08, -0.32], 0.028, 0x2a1408);
  K.group(0.016, 0.024, DARK);
  K.ell("head", [0, -0.098, -0.345], [0.078, 0.062, 0.05], 0x4a3a36);
  for (const s of SG) for (const l of ["h", "f"]) for (const t of SG) K.cap(l + (s < 0 ? "L" : "R") + "4", [t * 0.026, 0.015, -0.008], [t * 0.029, -0.02, -0.03], 0.034, 0.04, 0x2b2320); // cloven hooves
  // dewlap: a thin fold of skin from chin to brisket
  const w = (u) => ({ neck: 1 - u * 0.75, chest: u * 0.75 });
  for (const s of SG) K.sheet("neck", (u, v) => { const z = -0.36 + u * 0.46, top = -0.02 - u * 0.2, d = (bull ? 0.24 : 0.16) * sin(PI * (0.12 + u * 0.8)); return [s * 0.028 * (1 - v) + 0.012 * sin(u * 19) * v, top - v * d, z]; }, 14, 5, { col: 0xf0e8e0, kind: FUR, w });
  for (const s of SG) {
    const b = s < 0 ? "earL" : "earR", X = bull ? 1.25 : 0.95;
    K.sheet(b, (u, v) => { const wd = 0.062 * sin(PI * min(1, v * 0.84 + 0.13)); return [s * (v * 0.235), -v * 0.07 + (u - 0.5) * 2 * wd * 0.75, (u - 0.5) * 2 * wd * 0.6 + 0.035 * Math.abs(u - 0.5) * 2]; }, 6, 8, { col: W, col2: 0xb8a498, kind: FUR });
    K.tube("head", bull ? [[s * 0.075, 0.1, 0.0], [s * 0.19 * X, 0.14, 0.0], [s * 0.27 * X, 0.25, -0.05], [s * 0.24 * X, 0.4, -0.12]] : [[s * 0.07, 0.1, 0.01], [s * 0.15, 0.15, 0.02], [s * 0.2, 0.25, 0.0], [s * 0.16, 0.35, -0.03]], [bull ? 0.044 : 0.032, 0.007], { col: 0xa09078, col2: 0x2a2420, kind: HORN, n: 14, s: 10, ring: 7, amp: 0.05, pow: 1.3 });
    K.ball("head", [s * 0.034, -0.088, -0.388], [0.015, 0.018, 0.011], { col: 0x0a0606, kind: DARK, seg: 7, fine: true });
  }
  const T = q.seg; K.tube("tail1", [[0, 0, -0.05], [0, 0, T * 0.5], [0, 0, T]], [0.036, 0.024], { col: W, kind: FUR, n: 5, s: 8 }).tube("tail2", [[0, 0, 0], [0, 0, T * 0.5], [0, 0, T]], [0.024, 0.017], { col: W, kind: FUR, n: 5, s: 8 });
  K.tube("tail3", [[0, 0, -0.02], [0, 0, 0.06], [0, 0, 0.17], [0, 0, 0.3]], (t) => 0.017 + 0.036 * sin(PI * min(1, t * 1.05)), { col: 0x241c18, kind: DARK, n: 8, s: 8 });
}

// ------------------------------------------------------------------------------------ shapes
const cache = new Map();
export function animalBody(kind) {
  let c = cache.get(kind); if (c) return c;
  const B = buildRig(kind), P = newPose(), q = RIG[kind];
  P.neck = 0; P.tail = -0.1; applyPose(B, kind, P); B.hips.updateMatrixWorld(true);
  const geo = [0, 1].map((lod) => { const K = new Sculpt(B, lod); if (kind === "dog") dogBody(K); else cowBody(K, q, kind === "bull"); return K.build(); });
  c = { geo, inv: Object.values(B).map((b) => b.matrixWorld.clone().invert()) }; cache.set(kind, c); return c;
}
let waiting = null;
/** Shapes are made in a worker while the game loads. */
export function prepareAnimals() {
  return (waiting ??= new Promise((done) => {
    let w; const end = () => { w?.terminate(); done(); }; setTimeout(end, 20000);
    try {
      w = new Worker(new URL("./AnimalWorker.js", import.meta.url), { type: "module" }); w.onerror = end;
      w.onmessage = ({ data: d }) => {
        if (d.done) return end();
        if (!cache.has(d.kind)) cache.set(d.kind, { geo: d.geo.map(({ index, attrs }) => { const g = new THREE.BufferGeometry(); for (const k in attrs) g.setAttribute(k, new THREE.BufferAttribute(attrs[k][0], attrs[k][1])); g.setIndex(new THREE.BufferAttribute(index, 1)); return g; }), inv: d.inv.map((e) => new THREE.Matrix4().fromArray(e)) });
      };
    } catch { end(); }
  }));
}

/** coat: a / b = colours, patch = how much of b (0..1), size = of the patches, pale = belly and legs lighter (0..1), seed */
function coatMaterial(coat) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  const U = (m.userData.U = { uCoatA: { value: new THREE.Color() }, uCoatB: { value: new THREE.Color() }, uCoat: { value: new THREE.Vector4() }, uDirt: { value: 0 } });
  setCoat(m, coat);
  return chainCompile(m, "animal1", (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aK; varying vec3 vB; varying vec3 vBn; varying vec2 vK;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvB = position; vBn = normal; vK = aK;");
    sh.fragmentShader = sh.fragmentShader.replace("void main() {", `
      varying vec3 vB; varying vec3 vBn; varying vec2 vK; uniform vec3 uCoatA, uCoatB; uniform vec4 uCoat; uniform float uDirt;
      float aH(vec3 p) { return gHash(p.xy + p.z * vec2(37.0, 17.0)); }
      float aN(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); vec2 e = vec2(0.0, 1.0);
        return mix(mix(mix(aH(i), aH(i + e.yxx), f.x), mix(aH(i + e.xyx), aH(i + e.yyx), f.x), f.y), mix(mix(aH(i + e.xxy), aH(i + e.yxy), f.x), mix(aH(i + e.xyy), aH(i + e.yyy), f.x), f.y), f.z); }
      void main() {`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float aRo = 0.85, aBu = 0.0, aD = length(vViewPosition), aF = 1.0 - smoothstep(3.5, 12.0, aD), kd = floor(vK.x + 0.5);
        if (kd < 0.5) { // hair: patches, pale underside, fine strands lying back along the body
          float big = aN(vB * uCoat.y + uCoat.w) * 0.72 + aN(vB * uCoat.y * 2.7 + uCoat.w) * 0.28, pt = smoothstep(0.0, 0.035, uCoat.x - big);
          vec3 c = mix(uCoatA, uCoatB, pt); float low = clamp(-vBn.y * 0.75 + 0.15, 0.0, 1.0); c = mix(c, vec3(0.80, 0.75, 0.68), low * uCoat.z);
          float st = aN(vB * vec3(150.0, 150.0, 34.0)), md = aN(vB * vec3(34.0, 34.0, 12.0));
          diffuseColor.rgb *= c * (0.80 + 0.36 * md) * mix(1.0, 0.72 + 0.56 * st, aF); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.155, 0.11), uDirt * smoothstep(0.45, 0.8, aN(vB * 5.0 + 3.0)));
          aBu = (st * 0.0012 + md * 0.0016) * aF;
        } else if (kd < 1.5) { diffuseColor.rgb *= 0.8 + 0.35 * aN(vB * vec3(60.0, 14.0, 60.0)); aRo = 0.42; }
        else if (kd < 2.5) { aRo = 0.24; } else { aRo = 0.4; }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = aRo;")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (uGQ > 0.5 && aF > 0.01) normal = gBump(-vViewPosition, normal, aBu, 1.0);")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nif (kd < 0.5) { float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0); diffuseColor.rgb *= 1.0 + rim * 0.55; }");
  });
}
export function setCoat(m, c) {
  const U = m.userData.U; U.uCoatA.value.set(c.a); U.uCoatB.value.set(c.b); U.uCoat.value.set(c.patch, c.size, c.pale, c.seed || 0); U.uDirt.value = c.dirt ?? 0.35;
}

export class AnimalModel {
  constructor(kind, coat) {
    const { geo, inv } = animalBody(kind); this.kind = kind; this.geo = geo; this.B = buildRig(kind);
    this.group = new THREE.Group(); this.lean = new THREE.Group(); this.group.add(this.lean); this.lean.add(this.B.hips); // lean: rolls the whole body about the ground
    this.mat = coatMaterial(coat); this.mesh = new THREE.SkinnedMesh(geo[0], this.mat); this.mesh.bind(new THREE.Skeleton(Object.values(this.B), inv), new THREE.Matrix4());
    const q = RIG[kind]; this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, q.hips[0] * 0.8, 0), q.hips[0] * 2.4);
    this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.userData.noStand = this.group.userData.noStand = true; this.lean.add(this.mesh);
  }
  far(on) { const g = this.geo[on ? 1 : 0]; if (this.mesh.geometry !== g) this.mesh.geometry = g; }
  dispose() { this.group.removeFromParent(); this.mat.dispose(); this.mesh.skeleton.dispose(); }
}
