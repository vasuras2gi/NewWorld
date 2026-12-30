// =====================================================================================
//  SceneClips — everyday acting for missions and cutscenes: talking, pointing, waving, handing
//  something over, bowing the head, sitting, cheering. Smooth through every key (flow). They are
//  ordinary clips, so the Anim Studio can open and copy them.
//  Conventions: arm / leg x > 0 swings forward, elbow x > 0, knee x < 0, spine x < 0 leans forward,
//  head x > 0 looks up; left arm z < 0 goes out to the side (right arm z > 0).
// =====================================================================================
import { flow } from "./ParkourClips";

export function buildSceneClips(C) {
  const clips = {}, L = C.linear.pts;
  const UP = {
    pelvisX: 0, pelvisY: 0.838, pelvisZ: 0, pelvis: [0, 0, 0], spine: [-0.03, 0, 0], head: [0.02, 0, 0],
    leftLeg: [0.04, 0, -0.04], lKnee: [-0.08, 0, 0], rightLeg: [0.04, 0, 0.04], rKnee: [-0.08, 0, 0],
    leftArm: [0.05, 0, -0.08], lElbow: [0.24, 0, 0], rightArm: [0.05, 0, 0.08], rElbow: [0.24, 0, 0],
  };
  const u = (o = {}) => ({ ...UP, ...o });
  const add = (id, name, dur, frames, extra = {}) => {
    clips[id] = {
      id, name, category: "scene", mask: "full", loop: false, duration: dur, fadeIn: 0.22, fadeOutDur: 0.3,
      keys: flow(frames.map(([t, p]) => [t * dur, p]), Math.max(12, Math.round(dur * 14))).map(([t, pose]) => ({ t: t / dur, pose, curve: L })), ...extra,
    };
  };
  const R = (x, y, z, e) => ({ rightArm: [x, y, z], rElbow: [e, 0, 0] }), Lf = (x, y, z, e) => ({ leftArm: [x, y, z], lElbow: [e, 0, 0] });

  add("mission_talk", "Baat karna", 2.6, [[0, u()], [0.18, u({ ...R(0.5, 0.25, 0.12, 1.25), head: [0.05, 0.06, 0.02], spine: [-0.05, 0.05, 0] })], [0.34, u({ ...R(0.62, -0.05, 0.3, 1.0), ...Lf(0.25, 0, -0.12, 0.8), head: [-0.04, -0.05, -0.02] })], [0.52, u({ ...R(0.52, 0.2, 0.14, 1.3), ...Lf(0.5, -0.1, -0.22, 1.1), head: [0.05, 0.04, 0.03] })], [0.7, u({ ...R(0.35, 0.1, 0.12, 0.95), ...Lf(0.55, 0.1, -0.2, 0.95), head: [-0.03, 0.02, 0] })], [1, u()]]);
  add("mission_angry", "Gusse me bolna", 2.4, [[0, u()], [0.14, u({ ...R(1.2, 0.1, 0.1, 0.7), spine: [-0.16, 0.12, 0], head: [0.08, -0.05, 0], leftLeg: [0.2, 0, -0.05], lKnee: [-0.22, 0, 0], pelvisY: 0.82 })], [0.28, u({ ...R(0.95, 0.1, 0.12, 1.2), spine: [-0.08, 0.05, 0] })], [0.42, u({ ...R(1.3, 0.05, 0.08, 0.5), spine: [-0.2, 0.14, 0], head: [0.1, -0.06, 0] })], [0.6, u({ ...R(0.7, 0, 0.5, 1.1), ...Lf(0.7, 0, -0.5, 1.1), spine: [-0.1, 0, 0] })], [0.8, u({ ...R(0.6, 0, 0.6, 0.9), ...Lf(0.6, 0, -0.6, 0.9), head: [0.1, 0, 0] })], [1, u()]]);
  add("mission_point", "Ishaara karna", 1.9, [[0, u()], [0.25, u({ ...R(1.45, 0, 0.12, 0.1), spine: [-0.05, 0.16, 0], head: [0.02, 0.05, 0] })], [0.42, u({ ...R(1.55, 0, 0.08, 0.03), spine: [-0.07, 0.18, 0] })], [0.7, u({ ...R(1.52, 0, 0.1, 0.05), spine: [-0.06, 0.18, 0] })], [1, u()]]);
  add("mission_wave", "Haath hilana", 2, [[0, u()], [0.2, u({ ...R(2.45, 0, 0.5, 0.5), head: [0.06, 0, 0] })], [0.34, u({ ...R(2.45, 0, 0.75, 0.4) })], [0.48, u({ ...R(2.45, 0, 0.35, 0.7) })], [0.62, u({ ...R(2.45, 0, 0.75, 0.4) })], [0.76, u({ ...R(2.4, 0, 0.4, 0.7) })], [1, u()]]);
  add("mission_nod", "Haan me sir", 1.1, [[0, u()], [0.25, u({ head: [-0.3, 0, 0] })], [0.45, u({ head: [0.08, 0, 0] })], [0.65, u({ head: [-0.24, 0, 0] })], [1, u()]]);
  add("mission_no", "Na me sir", 1.3, [[0, u()], [0.2, u({ head: [0, 0.4, 0] })], [0.42, u({ head: [0, -0.4, 0] })], [0.62, u({ head: [0, 0.34, 0] })], [0.8, u({ head: [0, -0.2, 0] })], [1, u()]]);
  add("mission_give", "Cheez dena", 1.8, [[0, u()], [0.3, u({ ...R(1.1, -0.1, 0.05, 0.7), spine: [-0.1, 0.1, 0] })], [0.5, u({ ...R(1.32, -0.05, 0.02, 0.18), spine: [-0.16, 0.16, 0], leftLeg: [0.16, 0, -0.04], lKnee: [-0.18, 0, 0], pelvisY: 0.83 })], [0.68, u({ ...R(1.3, -0.05, 0.02, 0.2), spine: [-0.15, 0.16, 0], leftLeg: [0.16, 0, -0.04], lKnee: [-0.18, 0, 0], pelvisY: 0.83 })], [1, u()]]);
  add("mission_pick", "Zameen se uthana", 1.25, [[0, u()], [0.38, u({ pelvisY: 0.53, pelvisZ: 0.04, pelvis: [-0.28, 0, 0], spine: [-0.62, 0.1, 0], head: [0.2, 0, 0], leftLeg: [1.35, 0, -0.08], lKnee: [-1.75, 0, 0], rightLeg: [0.55, 0, 0.08], rKnee: [-1.7, 0, 0], ...R(1.35, 0, 0.02, 0.12), ...Lf(0.7, 0, -0.2, 0.9) })], [0.52, u({ pelvisY: 0.54, pelvisZ: 0.04, pelvis: [-0.27, 0, 0], spine: [-0.58, 0.1, 0], head: [0.2, 0, 0], leftLeg: [1.33, 0, -0.08], lKnee: [-1.72, 0, 0], rightLeg: [0.55, 0, 0.08], rKnee: [-1.68, 0, 0], ...R(1.3, 0, 0, 0.25), ...Lf(0.7, 0, -0.2, 0.9) })], [0.8, u({ ...R(0.75, 0, 0.05, 1.3), spine: [-0.1, 0, 0] })], [1, u()]]);
  add("mission_cheer", "Khushi manana", 2, [[0, u()], [0.18, u({ pelvisY: 0.76, lKnee: [-0.6, 0, 0], leftLeg: [0.32, 0, -0.05], rKnee: [-0.6, 0, 0], rightLeg: [0.32, 0, 0.05] })], [0.32, u({ pelvisY: 0.95, ...R(2.9, 0, 0.25, 0.3), ...Lf(2.9, 0, -0.25, 0.3), head: [0.25, 0, 0] })], [0.46, u({ pelvisY: 0.8, ...R(2.5, 0, 0.35, 0.9), ...Lf(2.5, 0, -0.35, 0.9), lKnee: [-0.45, 0, 0], leftLeg: [0.24, 0, -0.05], rKnee: [-0.45, 0, 0], rightLeg: [0.24, 0, 0.05] })], [0.6, u({ pelvisY: 0.95, ...R(2.9, 0, 0.25, 0.3), ...Lf(2.9, 0, -0.25, 0.3), head: [0.25, 0, 0] })], [0.78, u({ ...R(1.8, 0, 0.3, 1.3), ...Lf(1.8, 0, -0.3, 1.3) })], [1, u()]]);
  add("mission_sad", "Udaas sir jhukana", 3, [[0, u()], [0.25, u({ head: [-0.5, 0.05, 0], spine: [-0.16, 0, 0], ...R(0.12, 0.1, 0.02, 0.15), ...Lf(0.12, -0.1, -0.02, 0.15) })], [0.5, u({ head: [-0.55, -0.12, 0], spine: [-0.2, 0, 0] })], [0.72, u({ head: [-0.52, 0.12, 0], spine: [-0.18, 0, 0] })], [1, u()]]);
  add("mission_beg", "Haath jodna", 2.6, [[0, u()], [0.2, u({ ...R(0.95, 0.42, 0, 1.35), ...Lf(0.95, -0.42, 0, 1.35), spine: [-0.18, 0, 0], head: [-0.05, 0, 0] })], [0.4, u({ ...R(1.05, 0.42, 0, 1.3), ...Lf(1.05, -0.42, 0, 1.3), spine: [-0.32, 0, 0], head: [0.1, 0, 0] })], [0.6, u({ ...R(0.95, 0.42, 0, 1.38), ...Lf(0.95, -0.42, 0, 1.38), spine: [-0.18, 0, 0], head: [0.04, 0.1, 0] })], [0.8, u({ ...R(1.02, 0.42, 0, 1.32), ...Lf(1.02, -0.42, 0, 1.32), spine: [-0.3, 0, 0] })], [1, u()]]);
  const sit = u({ pelvisY: 0.2, pelvisZ: 0.05, pelvis: [0.12, 0, 0], spine: [-0.3, 0, 0], head: [0.1, 0, 0], leftLeg: [1.75, 0.2, -0.3], lKnee: [-1.95, 0, 0], rightLeg: [1.75, -0.2, 0.3], rKnee: [-1.95, 0, 0], ...R(0.95, 0.1, 0.05, 0.55), ...Lf(0.95, -0.1, -0.05, 0.55) });
  add("mission_sit", "Zameen par baithna", 5, [[0, u()], [0.1, u({ pelvisY: 0.52, spine: [-0.5, 0, 0], leftLeg: [1.2, 0, -0.1], lKnee: [-1.75, 0, 0], rightLeg: [1.2, 0, 0.1], rKnee: [-1.75, 0, 0] })], [0.18, sit], [0.45, { ...sit, head: [0.05, 0.25, 0] }], [0.75, { ...sit, head: [0.08, -0.25, 0] }], [0.86, sit], [0.94, u({ pelvisY: 0.55, spine: [-0.45, 0, 0], leftLeg: [1.15, 0, -0.1], lKnee: [-1.65, 0, 0], rightLeg: [1.15, 0, 0.1], rKnee: [-1.65, 0, 0] })], [1, u()]]);
  add("mission_phone", "Phone par baat", 4, [[0, u()], [0.12, u({ ...R(0.95, 0.35, 0.35, 2.35), head: [-0.02, -0.1, -0.1] })], [0.4, u({ ...R(0.97, 0.35, 0.36, 2.35), ...Lf(0.45, 0, -0.2, 1), head: [0.03, 0.12, -0.08], spine: [-0.05, 0.08, 0] })], [0.65, u({ ...R(0.95, 0.35, 0.34, 2.33), head: [-0.06, -0.15, -0.1] })], [0.88, u({ ...R(0.95, 0.35, 0.35, 2.35), head: [0, 0, -0.1] })], [1, u()]]);
  add("mission_salute", "Salaam", 1.8, [[0, u()], [0.25, u({ ...R(1.35, 0.55, 0.55, 2.1), head: [0.06, 0, 0] })], [0.7, u({ ...R(1.35, 0.55, 0.55, 2.1), head: [0.06, 0, 0] })], [1, u()]]);
  return clips;
}
