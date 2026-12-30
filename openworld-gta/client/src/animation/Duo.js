// =====================================================================================
//  Duo — plays a pair clip (PairClips.js) with two people of the world: puts them together, poses both from the
//  same clock, closes the hands on the other one, and at the right moment lets the second one fall, die or stand up.
//  A person here is { mesh, rig, anim, n (NPC) | u (police unit) | player }.
// =====================================================================================
import * as THREE from "three";
import { BONE_LIST } from "./AnimationClips";
import { createEmptyPose } from "./AnimationController";
import { ARM, reachTo } from "./Reach";

const _p = new THREE.Vector3(), sm = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
const SPOT = {
  throat: ["head", 0, -0.005, -0.075], nape: ["head", 0, 0.03, 0.05], jawR: ["head", 0.085, 0.06, -0.04], jawL: ["head", -0.085, 0.06, -0.04], mouth: ["head", 0, 0.07, -0.15], chest: ["spine", 0, 0.33, -0.15], back: ["spine", 0, 0.3, 0.13], waist: ["pelvis", 0, 0.08, 0.13],
  shoulderR: ["rightArm", 0, 0.03, -0.05], shoulderL: ["leftArm", 0, 0.03, -0.05], wristR: ["rElbow", 0, -0.22, 0], wristL: ["lElbow", 0, -0.22, 0], palmR: ["rElbow", 0, -0.33, -0.02], elbowR: ["rElbow", 0, 0, 0], elbowL: ["lElbow", 0, 0, 0],
};
/** The hands that hold on, at second t. Both rigs have their poses already. */
export function closeGrips(grips, t, a, b, only = 1) {
  for (const g of grips || []) {
    const w = sm((t - g.s0) / 0.14) * sm((g.s1 - t) / 0.16) * only, S = SPOT[g.to];
    if (w < 0.02 || !S) continue;
    const me = g.who === "b" ? b : a, foe = g.who === "b" ? a : b, on = foe[S[0]];
    on.updateWorldMatrix(true, false);
    _p.set(S[1], S[2], S[3]).applyMatrix4(on.matrixWorld);
    reachTo(g.hand === "L" ? me.leftArm : me.rightArm, g.hand === "L" ? me.lElbow : me.rElbow, _p, ARM[0], ARM[1], 1, w);
  }
}
const second = new WeakMap();
/** The second one's track as a clip of its own. */
export function pairClip(c) { let q = second.get(c.pair); if (!q || q.keys !== c.pair.keys || q.duration !== c.duration) second.set(c.pair, (q = { id: `${c.id}#b`, keys: c.pair.keys, duration: c.duration, mask: "full", loop: false })); return q; }
export function faceAt(faces, u) { let f = ""; for (const [t, n] of faces || []) if (u >= t - 0.001) f = n; return f; }

function read(rig, o) {
  o.pelvisX = rig.pelvis.position.x; o.pelvisY = rig.pelvis.position.y; o.pelvisZ = rig.pelvis.position.z;
  for (const b of BONE_LIST) if (rig[b]) { const r = rig[b].rotation, w = (v) => Math.atan2(Math.sin(v), Math.cos(v)); o[b][0] = w(r.x); o[b][1] = w(r.y); o[b][2] = w(r.z); }
  return o;
}

export class Duo {
  /** opt: { end, onHit(duo), onEnd(duo), ground(x, z, y), hold (who stays where he is: "a" | "b") } */
  constructor(a, b, clip, opt) {
    const P = clip.pair;
    Object.assign(this, { a, b, clip, P, opt, t: 0, hit: false, over: false, end: opt.end || P.end, at: Math.min(P.at ?? clip.duration, clip.duration - 0.02) });
    const pa = a.mesh.position, pb = b.mesh.position;
    let h = Math.atan2(-(pb.x - pa.x), -(pb.z - pa.z));
    if (P.face < 0) h = b.mesh.rotation.y;
    if (Math.hypot(pb.x - pa.x, pb.z - pa.z) < 0.05) h = a.mesh.rotation.y;
    this.h = h; this.hb = P.face < 0 ? h : h + Math.PI;
    const fx = -Math.sin(h), fz = -Math.cos(h), stay = opt.hold || "b";
    const A = stay === "a" ? pa.clone() : new THREE.Vector3(pb.x - fx * P.gap, pa.y, pb.z - fz * P.gap), B = stay === "a" ? new THREE.Vector3(pa.x + fx * P.gap, pb.y, pa.z + fz * P.gap) : pb.clone();
    A.y = opt.ground(A.x, A.z, pb.y + 0.3); B.y = opt.ground(B.x, B.z, pb.y + 0.3);
    this.pos = [A, B]; this.pose = [createEmptyPose(), createEmptyPose()]; this.from = [read(a.rig, createEmptyPose()), read(b.rig, createEmptyPose())]; this.mix = createEmptyPose();
    this.h0 = [a.mesh.rotation.y, b.mesh.rotation.y];
    for (const w of [a, b]) { w.anim.stopOverlays(); w.anim.setBase("idle", 1); }
  }
  put(i, w, clip, dt) {
    const u = Math.min(1, this.t / this.clip.duration), k = sm(this.t / 0.22), g = w.mesh, to = i ? this.hb : this.h, d = to - this.h0[i];
    g.position.lerp(this.pos[i], 1 - Math.exp(-14 * dt)); g.rotation.set(0, this.h0[i] + Math.atan2(Math.sin(d), Math.cos(d)) * k, 0);
    w.anim.sampleClip(clip, u, this.pose[i]);
    let p = this.pose[i];
    if (k < 1) { const m = this.mix, f = this.from[i]; m.pelvisX = f.pelvisX; m.pelvisY = f.pelvisY; m.pelvisZ = f.pelvisZ; for (const b of BONE_LIST) { m[b][0] = f[b][0]; m[b][1] = f[b][1]; m[b][2] = f[b][2]; } w.anim.blendPose(m, p, "full", k); p = m; }
    w.anim.applyToRig(p, dt, true);
    if (w.rig.human) w.rig.human.clipFace = faceAt(i ? this.P.faces : this.clip.faces, u);
  }
  update(dt) {
    if (this.over) return;
    this.t += dt;
    const { a, b } = this, done = this.t >= this.clip.duration;
    this.put(0, a, this.clip, dt);
    if (!this.gone) this.put(1, b, pairClip(this.clip), dt);
    if (!this.gone) { a.mesh.updateMatrixWorld(true); b.mesh.updateMatrixWorld(true); closeGrips(this.P.grips, this.t, a.rig, b.rig); }
    if (!this.hit && this.t >= this.at) { this.hit = true; this.gone = this.end !== "none"; if (b.rig.human) b.rig.human.clipFace = ""; this.opt.onHit?.(this); }
    if (done) this.stop();
  }
  stop() {
    if (this.over) return;
    this.over = true;
    for (const w of this.gone ? [this.a] : [this.a, this.b]) { if (w.rig.human) w.rig.human.clipFace = ""; w.anim.blendFrom(0.3); }
    this.opt.onEnd?.(this);
  }
}
