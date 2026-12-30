// =====================================================================================
//  PairClips — animations of two people together. A pair clip is an ordinary clip (what the first one does) with
//  clip.pair for the second:
//    { gap (metres between them), face (1: he faces us, -1: we stand behind him), keys (his own track, t 0..1),
//      grips [{ who, hand, to, s0, s1 }] (a hand that holds on to the other one), end ("kill" | "down" | "none"),
//      at (second in which that happens), force, zone, quiet, faces }
//  The Anim Studio edits both tracks; Duo.js plays them. Poses follow SceneClips: arm / leg x > 0 swings forward,
//  elbow x > 0, knee x < 0, spine x < 0 leans forward, pelvis x > 0 falls backwards.
// =====================================================================================
import { flow } from "./ParkourClips";

export const GRIP_SPOTS = [["throat", "Gala"], ["nape", "Gardan ke peeche"], ["jawR", "Jabda (seedhi taraf)"], ["jawL", "Jabda (ulti taraf)"], ["mouth", "Munh"], ["chest", "Seena / collar"], ["back", "Peeth"], ["waist", "Kamar"], ["shoulderR", "Seedha kandha"], ["shoulderL", "Ulta kandha"], ["wristR", "Seedhi kalai"], ["wristL", "Ulti kalai"], ["elbowR", "Seedhi kohni"], ["elbowL", "Ulti kohni"]];
export const newPair = (D, stand) => ({ gap: 0.8, face: 1, end: "none", at: D, force: 4, zone: "torso", quiet: false, grips: [], keys: [{ s: 0, pose: structuredClone(stand) }, { s: D, pose: structuredClone(stand) }] });

export function buildPairClips(C) {
  const clips = {}, L = C.linear.pts;
  const UP = {
    pelvisX: 0, pelvisY: 0.838, pelvisZ: 0, pelvis: [0, 0, 0], spine: [-0.03, 0, 0], head: [0.02, 0, 0],
    leftLeg: [0.04, 0, -0.04], lKnee: [-0.08, 0, 0], rightLeg: [0.04, 0, 0.04], rKnee: [-0.08, 0, 0],
    leftArm: [0.05, 0, -0.08], lElbow: [0.24, 0, 0], rightArm: [0.05, 0, 0.08], rElbow: [0.24, 0, 0],
  };
  const u = (o = {}) => ({ ...UP, ...o });
  const R = (x, y, z, e) => ({ rightArm: [x, y, z], rElbow: [e, 0, 0] }), Lf = (x, y, z, e) => ({ leftArm: [x, y, z], lElbow: [e, 0, 0] });
  const legs = (l, lk, r, rk, w = 0.06) => ({ leftLeg: [l, 0, -w], lKnee: [-lk, 0, 0], rightLeg: [r, 0, w], rKnee: [-rk, 0, 0] });
  const track = (dur, frames) => flow(frames.map(([s, p]) => [s, p]), Math.max(12, Math.round(dur * 18))).map(([s, pose]) => ({ t: s / dur, pose, curve: L }));
  /** frames: [second, pose of the first, pose of the second] */
  const add = (id, name, dur, pair, frames, faces) => {
    clips[id] = {
      id, name, category: "duo", mask: "full", loop: false, duration: dur, damage: 0, faces, keys: track(dur, frames.map((f) => [f[0], f[1]])),
      pair: { force: 4, zone: "torso", quiet: false, grips: [], ...pair, keys: track(dur, frames.map((f) => [f[0], f[2]])) },
    };
  };
  const wide = legs(0.42, 0.3, -0.34, 0.16, 0.08), hang = (k) => legs(0.3 + k, 0.5 + k, 0.3 - k, 0.5 - k * 0.6, 0.09);

  // ---------- by the throat: up, and down on the back ----------
  add("duo_slam", "Gala pakad ke patakna", 2.5, { gap: 0.62, face: 1, end: "kill", at: 1.64, force: 1.5, zone: "head", grips: [{ who: "a", hand: "R", to: "throat", s0: 0.16, s1: 1.74 }, { who: "b", hand: "R", to: "wristR", s0: 0.36, s1: 1.42 }, { who: "b", hand: "L", to: "wristR", s0: 0.42, s1: 1.42 }], faces: [[0, "dard"], [0.3, "dar"]] }, [
    [0, u(), u()],
    [0.24, u({ ...R(1.5, 0, 0.05, 0.12), ...Lf(0.1, 0, -0.3, 0.9), spine: [-0.1, 0.22, 0], ...wide, pelvisY: 0.79 }), u({ head: [0.35, 0, 0], spine: [0.12, 0, 0] })],
    [0.5, u({ ...R(1.55, 0, 0.05, 0.2), ...Lf(0.1, 0, -0.35, 1), spine: [-0.06, 0.2, 0], ...legs(0.5, 0.62, -0.3, 0.42, 0.1), pelvisY: 0.72 }), u({ head: [0.4, 0, 0], ...R(1.2, 0.3, 0, 1.8), ...Lf(1.2, -0.3, 0, 1.8), pelvisY: 0.8, ...legs(0.1, 0.3, 0, 0.3) })],
    [0.95, u({ ...R(1.98, 0, 0.05, 0.06), ...Lf(0.15, 0, -0.5, 0.8), spine: [0.08, 0.14, 0], head: [0.2, 0, 0], ...wide, pelvisY: 0.83 }), u({ pelvisY: 1.08, pelvis: [0.12, 0, 0], head: [0.5, 0.1, 0], ...R(1.6, 0.2, 0, 1.4), ...Lf(1.6, -0.2, 0, 1.4), ...hang(0.35) })],
    [1.16, u({ ...R(2.05, 0, 0.05, 0.05), ...Lf(0.2, 0, -0.55, 0.8), spine: [0.1, 0.12, 0], head: [0.22, 0, 0], ...wide, pelvisY: 0.835 }), u({ pelvisY: 1.13, pelvis: [0.14, 0.04, 0], head: [0.55, -0.1, 0], ...R(1.6, 0.2, 0, 1.4), ...Lf(1.6, -0.2, 0, 1.4), ...hang(-0.35) })],
    [1.38, u({ ...R(1.75, 0, 0.05, 0.1), ...Lf(-0.2, 0, -0.5, 0.9), spine: [-0.2, 0.1, 0], ...legs(0.8, 0.7, -0.4, 0.2, 0.1), pelvisY: 0.72, pelvisZ: -0.16 }), u({ pelvisY: 0.86, pelvis: [0.8, 0, 0], head: [0.3, 0, 0], ...R(1.4, 0.3, 0.3, 1.2), ...Lf(1.4, -0.3, -0.3, 1.2), ...hang(0.2) })],
    [1.62, u({ ...R(1.45, 0, 0.05, 0.08), ...Lf(-0.6, 0, -0.5, 0.9), spine: [-0.72, 0.06, 0], pelvis: [-0.36, 0, 0], head: [0.4, 0, 0], ...legs(1.5, 1.5, 0.1, 1.42, 0.12), pelvisY: 0.47, pelvisZ: -0.36 }), u({ pelvisY: 0.13, pelvisZ: -0.05, pelvis: [1.52, 0, 0], spine: [0.02, 0, 0], head: [-0.2, 0, 0], ...R(1.2, 0.2, 0.9, 0.7), ...Lf(1.2, -0.2, -0.9, 0.7), ...legs(0.8, 0.9, 0.5, 0.7, 0.2) })],
    [1.85, u({ ...R(1.3, 0, 0.05, 0.3), ...Lf(-0.3, 0, -0.4, 0.9), spine: [-0.6, 0.06, 0], pelvis: [-0.3, 0, 0], head: [0.3, 0, 0], ...legs(1.45, 1.5, 0.1, 1.4, 0.12), pelvisY: 0.48, pelvisZ: -0.34 }), u({ pelvisY: 0.12, pelvisZ: -0.05, pelvis: [1.55, 0, 0], ...R(0.4, 0, 1.2, 0.4), ...Lf(0.4, 0, -1.2, 0.4), ...legs(0.1, 0.2, 0.1, 0.2, 0.2) })],
    [2.5, u({ pelvisZ: -0.2 }), u({ pelvisY: 0.12, pelvisZ: -0.05, pelvis: [1.55, 0, 0], ...R(0.1, 0, 1.2, 0.3), ...Lf(0.1, 0, -1.2, 0.3) })],
  ], [[0, "gussa"], [0.38, "cheekh"], [0.7, "gussa"]]);

  // ---------- held up by the throat for a threat, then dropped ----------
  add("duo_hold", "Gala pakad ke dhamkana", 3.8, { gap: 0.62, face: 1, end: "down", at: 3.25, force: 5, grips: [{ who: "a", hand: "R", to: "throat", s0: 0.18, s1: 3.2 }, { who: "b", hand: "R", to: "wristR", s0: 0.4, s1: 3.1 }, { who: "b", hand: "L", to: "wristR", s0: 0.5, s1: 3.1 }], faces: [[0, "dar"], [0.3, "dard"], [0.6, "dar"]] }, [
    [0, u(), u()],
    [0.26, u({ ...R(1.5, 0, 0.05, 0.12), spine: [-0.1, 0.2, 0], ...wide, pelvisY: 0.79 }), u({ head: [0.35, 0, 0], spine: [0.12, 0, 0] })],
    [0.8, u({ ...R(1.86, 0, 0.05, 0.06), ...Lf(0.1, 0, -0.35, 0.7), spine: [0.04, 0.14, 0], head: [0.14, 0, 0], ...wide, pelvisY: 0.82 }), u({ pelvisY: 1.0, pelvis: [0.08, 0, 0], head: [0.45, 0.08, 0], ...R(1.5, 0.2, 0, 1.4), ...Lf(1.5, -0.2, 0, 1.4), ...hang(0.3) })],
    [1.4, u({ ...R(1.88, 0, 0.05, 0.06), ...Lf(0.1, 0, -0.3, 0.6), spine: [0.02, 0.14, 0], head: [0.08, 0.05, 0.06], ...wide, pelvisY: 0.82 }), u({ pelvisY: 1.01, pelvis: [0.1, 0.05, 0.03], head: [0.5, -0.1, 0], ...R(1.5, 0.2, 0, 1.4), ...Lf(1.5, -0.2, 0, 1.4), ...hang(-0.3) })],
    [2.1, u({ ...R(1.88, 0, 0.05, 0.1), ...Lf(1.0, 0.1, -0.1, 0.9), spine: [-0.06, 0.12, 0], head: [0.1, -0.04, 0], ...wide, pelvisY: 0.81 }), u({ pelvisY: 1.0, pelvis: [0.06, -0.05, -0.03], head: [0.42, 0.06, 0], ...R(1.5, 0.2, 0, 1.4), ...Lf(1.5, -0.2, 0, 1.4), ...hang(0.22) })],
    [2.8, u({ ...R(1.86, 0, 0.05, 0.08), ...Lf(0.3, 0, -0.2, 0.7), spine: [0, 0.14, 0], head: [0.1, 0.04, 0], ...wide, pelvisY: 0.82 }), u({ pelvisY: 0.99, pelvis: [0.08, 0, 0], head: [0.46, 0, 0], ...R(1.5, 0.2, 0, 1.4), ...Lf(1.5, -0.2, 0, 1.4), ...hang(-0.2) })],
    [3.2, u({ ...R(1.5, 0, 0.1, 0.05), spine: [-0.16, 0.24, 0], ...wide, pelvisY: 0.79 }), u({ pelvisY: 0.86, pelvis: [0.3, 0, 0], head: [0.2, 0, 0], ...R(1.1, 0.2, 0.3, 1), ...Lf(1.1, -0.2, -0.3, 1), ...legs(0.5, 0.6, 0.2, 0.5) })],
    [3.8, u(), u({ pelvisY: 0.3, pelvis: [1, 0, 0], ...R(0.5, 0, 0.8, 0.6), ...Lf(0.5, 0, -0.8, 0.6), ...legs(1, 1.1, 0.8, 0.9) })],
  ], [[0, "gussa"], [0.2, "nafrat"], [0.5, "gussa"], [0.86, "nafrat"]]);

  // ---------- from behind, without a sound ----------
  const lean = { pelvis: [0.32, 0, 0], spine: [0.1, 0, 0], head: [0.3, 0.15, 0] };
  add("duo_quiet", "Chupke se gala dabana (peeche se)", 2.7, { gap: 0.36, face: -1, end: "kill", at: 2.5, force: 0.2, quiet: true, grips: [{ who: "a", hand: "R", to: "shoulderL", s0: 0.24, s1: 2.35 }, { who: "a", hand: "L", to: "mouth", s0: 0.14, s1: 2.3 }, { who: "b", hand: "R", to: "elbowR", s0: 0.42, s1: 1.7 }, { who: "b", hand: "L", to: "elbowR", s0: 0.5, s1: 1.6 }], faces: [[0, "hairan"], [0.18, "dard"], [0.62, "band"]] }, [
    [0, u({ ...legs(0.6, 0.9, 0.1, 0.8), pelvisY: 0.66, spine: [-0.3, 0, 0] }), u()],
    [0.26, u({ ...R(1.6, 0.5, 0, 1.0), ...Lf(1.5, -0.3, 0, 1.2), spine: [-0.05, 0, 0], ...wide, pelvisY: 0.8 }), u({ head: [0.3, 0, 0], spine: [0.08, 0, 0], ...R(0.5, 0, 0.4, 0.8), ...Lf(0.5, 0, -0.4, 0.8) })],
    [0.6, u({ ...R(1.5, 0.7, 0, 1.7), ...Lf(1.7, -0.4, 0, 1.6), spine: [0.14, 0, 0], ...legs(0.5, 0.5, -0.3, 0.4, 0.1), pelvisY: 0.77 }), u({ ...lean, pelvisY: 0.8, ...R(1.5, 0.2, 0, 1.7), ...Lf(1.5, -0.2, 0, 1.7), ...legs(0.7, 0.4, 0.2, 0.6, 0.1) })],
    [1.0, u({ ...R(1.5, 0.7, 0, 1.7), ...Lf(1.7, -0.4, 0, 1.6), spine: [0.18, 0.08, 0], ...legs(0.5, 0.6, -0.3, 0.5, 0.1), pelvisY: 0.74 }), u({ ...lean, head: [0.35, -0.1, 0], pelvisY: 0.74, ...R(1.5, 0.2, 0, 1.7), ...Lf(1.5, -0.2, 0, 1.7), ...legs(0.3, 0.7, 0.9, 0.5, 0.12) })],
    [1.4, u({ ...R(1.5, 0.7, 0, 1.7), ...Lf(1.7, -0.4, 0, 1.6), spine: [0.14, -0.06, 0], ...legs(0.7, 0.9, -0.2, 0.7, 0.1), pelvisY: 0.68 }), u({ ...lean, pelvisY: 0.62, ...R(1.4, 0.2, 0, 1.6), ...Lf(1.2, -0.2, -0.2, 1.4), ...legs(1.0, 0.5, 0.7, 0.8, 0.14) })],
    [2.0, u({ ...R(1.4, 0.7, 0, 1.6), ...Lf(1.4, -0.3, 0, 1.3), spine: [-0.12, 0, 0], ...legs(1.35, 1.55, 0.1, 1.5, 0.14), pelvisY: 0.47, pelvisZ: 0.08 }), u({ pelvis: [0.55, 0, 0], spine: [-0.1, 0.05, 0], head: [-0.2, 0.25, 0], pelvisY: 0.27, pelvisZ: -0.06, ...R(0.3, 0, 0.3, 0.5), ...Lf(0.2, 0, -0.3, 0.4), ...legs(1.0, 0.7, 0.9, 0.5, 0.18) })],
    [2.5, u({ ...R(1.0, 0.3, 0.1, 0.8), ...Lf(1.0, -0.3, -0.1, 0.8), spine: [-0.45, 0, 0], ...legs(1.4, 1.6, 0.1, 1.55, 0.14), pelvisY: 0.45, pelvisZ: 0.18 }), u({ pelvis: [1.2, 0.1, 0], spine: [0, 0.05, 0], head: [-0.1, 0.4, 0], pelvisY: 0.16, pelvisZ: -0.1, ...R(0.2, 0, 0.6, 0.3), ...Lf(0.2, 0, -0.6, 0.3), ...legs(0.5, 0.5, 0.4, 0.4, 0.2) })],
    [2.7, u({ spine: [-0.3, 0, 0], ...legs(1.0, 1.2, 0.1, 1.2, 0.12), pelvisY: 0.56, pelvisZ: 0.2 }), u({ pelvis: [1.4, 0.1, 0], pelvisY: 0.13, pelvisZ: -0.1 })],
  ], [[0, "shaq"], [0.12, "gussa"], [0.8, "shaq"]]);

  add("duo_snap", "Gardan marodna (peeche se)", 1.5, { gap: 0.4, face: -1, end: "kill", at: 0.86, force: 0.6, quiet: true, zone: "torso", grips: [{ who: "a", hand: "R", to: "jawR", s0: 0.1, s1: 0.8 }, { who: "a", hand: "L", to: "jawL", s0: 0.1, s1: 0.8 }], faces: [[0, "hairan"], [0.48, "band"]] }, [
    [0, u({ ...legs(0.5, 0.8, 0.1, 0.7), pelvisY: 0.7, spine: [-0.26, 0, 0] }), u()],
    [0.28, u({ ...R(1.75, 0.25, 0, 0.9), ...Lf(1.75, -0.25, 0, 0.9), ...wide, pelvisY: 0.8 }), u({ head: [0.2, -0.25, 0], ...R(0.6, 0, 0.3, 1.2), ...Lf(0.6, 0, -0.3, 1.2) })],
    [0.5, u({ ...R(1.75, 0.25, 0, 0.9), ...Lf(1.75, -0.25, 0, 0.9), spine: [0, -0.2, 0], ...wide, pelvisY: 0.79 }), u({ head: [0.15, -0.5, 0], ...R(1.0, 0, 0.2, 1.7), ...Lf(1.0, 0, -0.2, 1.7) })],
    [0.66, u({ ...R(1.8, -0.1, 0, 0.7), ...Lf(1.7, 0.1, 0, 0.9), spine: [0, 0.45, 0], ...wide, pelvisY: 0.78 }), u({ head: [0.1, 1.25, 0.2], spine: [0, 0.2, 0], ...R(0.7, 0, 0.3, 1), ...Lf(0.7, 0, -0.3, 1) })],
    [0.86, u({ ...R(1.1, 0, 0.3, 0.7), ...Lf(1.1, 0, -0.3, 0.7), spine: [-0.05, 0.3, 0], ...wide, pelvisY: 0.8 }), u({ head: [-0.4, 0.9, 0.35], spine: [-0.2, 0.1, 0], pelvisY: 0.72, ...legs(0.5, 0.9, 0.4, 0.9), ...R(0.1, 0, 0.1, 0.1), ...Lf(0.1, 0, -0.1, 0.1) })],
    [1.5, u(), u({ pelvisY: 0.3, head: [-0.5, 0.7, 0.3], spine: [-0.6, 0, 0], ...legs(1.2, 2, 1.1, 2) })],
  ], [[0, "shaq"], [0.3, "gussa"], [0.7, "nafrat"]]);

  // ---------- held by the neck, two knees ----------
  const clinch = { ...R(1.45, 0.2, 0.05, 1.05), ...Lf(1.45, -0.2, -0.05, 1.05) }, bent = { ...R(0.9, 0, 0.35, 1.1), ...Lf(0.9, 0, -0.35, 1.1) };
  add("duo_knee", "Gardan pakad ke ghutne maarna", 2.2, { gap: 0.78, face: 1, end: "kill", at: 1.62, force: 9, zone: "head", grips: [{ who: "a", hand: "R", to: "nape", s0: 0.14, s1: 1.6 }, { who: "a", hand: "L", to: "nape", s0: 0.14, s1: 1.6 }], faces: [[0, "hairan"], [0.24, "dard"]] }, [
    [0, u(), u()],
    [0.3, u({ ...clinch, spine: [-0.1, 0, 0], ...wide, pelvisY: 0.79 }), u({ spine: [-0.4, 0, 0], head: [-0.2, 0, 0], ...bent, ...legs(0.1, 0.3, -0.2, 0.2) })],
    [0.52, u({ ...clinch, spine: [0.02, 0, 0], ...legs(0.35, 0.25, -0.6, 0.6, 0.08), pelvisY: 0.8 }), u({ spine: [-0.75, 0, 0], head: [-0.3, 0, 0], ...bent, pelvisY: 0.78, ...legs(0.3, 0.5, -0.1, 0.4) })],
    [0.72, u({ ...clinch, spine: [0.12, 0, 0], ...legs(-0.1, 0.1, 1.75, 2.0, 0.05), pelvisY: 0.84, pelvisZ: -0.12 }), u({ spine: [-0.5, 0, 0], head: [0.35, 0, 0], ...bent, pelvisY: 0.8, ...legs(0.3, 0.5, -0.1, 0.4) })],
    [1.05, u({ ...clinch, spine: [-0.05, 0, 0], ...legs(0.35, 0.3, -0.65, 0.6, 0.08), pelvisY: 0.79 }), u({ spine: [-0.85, 0, 0], head: [-0.35, 0, 0], ...R(0.3, 0, 0.2, 0.5), ...Lf(0.3, 0, -0.2, 0.5), pelvisY: 0.74, ...legs(0.5, 0.8, 0.1, 0.7) })],
    [1.28, u({ ...clinch, spine: [0.02, 0, 0], ...legs(0.4, 0.35, -0.8, 0.8, 0.08), pelvisY: 0.79 }), u({ spine: [-0.9, 0, 0], head: [-0.35, 0, 0], ...R(0.3, 0, 0.2, 0.5), ...Lf(0.3, 0, -0.2, 0.5), pelvisY: 0.74, ...legs(0.5, 0.8, 0.1, 0.7) })],
    [1.56, u({ ...clinch, spine: [0.2, 0, 0], ...legs(-0.15, 0.08, 1.95, 2.1, 0.05), pelvisY: 0.87, pelvisZ: -0.16 }), u({ spine: [-0.3, 0, 0], head: [0.7, 0, 0], ...R(0.5, 0, 0.6, 0.5), ...Lf(0.5, 0, -0.6, 0.5), pelvisY: 0.82, pelvis: [0.12, 0, 0], ...legs(0.2, 0.4, 0, 0.4) })],
    [2.2, u(), u({ pelvis: [1.2, 0, 0], pelvisY: 0.3 })],
  ], [[0, "gussa"], [0.28, "cheekh"], [0.45, "gussa"], [0.62, "cheekh"], [0.85, "nafrat"]]);

  // ---------- friends ----------
  const hugR = { ...R(1.25, 0.35, 0.1, 1.0), ...Lf(1.0, -0.3, -0.15, 1.05) };
  add("duo_hug", "Gale milna", 3, { gap: 0.32, face: 1, end: "none", at: 3, grips: [{ who: "a", hand: "R", to: "back", s0: 0.5, s1: 2.4 }, { who: "b", hand: "R", to: "back", s0: 0.55, s1: 2.4 }], faces: [[0, "khush"]] }, [
    [0, u(), u()],
    [0.45, u({ ...R(1.2, 0, 0.7, 0.5), ...Lf(1.0, 0, -0.7, 0.5), spine: [-0.05, 0, 0], pelvisZ: 0.05 }), u({ ...R(1.2, 0, 0.7, 0.5), ...Lf(1.0, 0, -0.7, 0.5), spine: [-0.05, 0, 0], pelvisZ: 0.05 })],
    [0.9, u({ ...hugR, spine: [-0.1, 0.1, 0.08], head: [-0.05, 0.25, 0.16], pelvisX: -0.07 }), u({ ...hugR, spine: [-0.1, 0.1, 0.08], head: [-0.05, 0.25, 0.16], pelvisX: -0.07 })],
    [1.35, u({ ...hugR, ...R(1.3, 0.35, 0.1, 0.85), spine: [-0.12, 0.1, 0.08], head: [-0.05, 0.25, 0.18], pelvisX: -0.07 }), u({ ...hugR, spine: [-0.12, 0.1, 0.08], head: [-0.05, 0.25, 0.18], pelvisX: -0.07 })],
    [2.1, u({ ...hugR, spine: [-0.1, 0.1, 0.08], head: [-0.05, 0.25, 0.16], pelvisX: -0.07 }), u({ ...hugR, ...R(1.3, 0.35, 0.1, 0.85), spine: [-0.1, 0.1, 0.08], head: [-0.05, 0.25, 0.16], pelvisX: -0.07 })],
    [3, u(), u()],
  ], [[0, "khush"]]);
  const shake = (x) => u({ ...R(x, -0.05, 0.02, 0.75), spine: [-0.05, 0.1, 0], head: [0.02, -0.05, 0] });
  add("duo_shake", "Haath milana", 2.2, { gap: 0.98, face: 1, end: "none", at: 2.2, grips: [{ who: "a", hand: "R", to: "palmR", s0: 0.36, s1: 1.72 }], faces: [[0, "khush"]] }, [[0, u(), u()], [0.42, shake(0.78), shake(0.78)], [0.66, shake(0.9), shake(0.9)], [0.86, shake(0.7), shake(0.7)], [1.06, shake(0.9), shake(0.9)], [1.26, shake(0.72), shake(0.72)], [1.6, shake(0.8), shake(0.8)], [2.2, u(), u()]], [[0, "khush"]]);
  return clips;
}
