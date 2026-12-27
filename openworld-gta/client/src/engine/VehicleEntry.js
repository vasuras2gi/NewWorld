// =====================================================================================
//  Getting into, out of and stealing cars.
//   walk round the car to the driver's door (never through it) -> hand on the handle -> door swings
//   -> [driver grabbed by the collar, dragged out over the sill, slung to the road]
//   -> right leg in, duck under the roof, sit, left leg in -> pull the door shut
//  Everything is placed from the live car every frame, so a rolling car keeps its people with it.
//  Hands are put on the handle, the collar and the door pull with arm IK.
// =====================================================================================
import * as THREE from "three";
import { AnimationController } from "../animation/AnimationController";
import { solveArm, IKOut } from "../entities/ArmIK";
import { applyBikePose, applySeatPose, seatSpec, REAL_RIDE } from "../entities/SeatPose";
import { getTerrainHeight } from "../world/Terrain";

const ease = (k) => { k = k < 0 ? 0 : k > 1 ? 1 : k; return k * k * (3 - 2 * k); };
const cl = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const bump = (a, b, v) => Math.sin(Math.PI * cl((v - a) / (b - a)));
const lerp = THREE.MathUtils.lerp;
const turnTo = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const surf = (x, z, y) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, y) : getTerrainHeight(x, z));
const OPEN = -1.18;
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _s = new THREE.Vector3();

/** Puts a palm on a world point: side -1 left, 1 right; w 0..1. */
export function reach(rig, side, at, w, pole = null) {
  if (w <= 0.001) return;
  rig.spine.updateWorldMatrix(true, false);
  solveArm(rig, side, rig.spine.worldToLocal(_w.copy(at)), pole);
  const arm = side < 0 ? rig.leftArm : rig.rightArm, el = side < 0 ? rig.lElbow : rig.rElbow;
  arm.quaternion.slerp(IKOut.q, w);
  el.rotation.x = lerp(el.rotation.x, IKOut.flex, w);
}

const LEG = ["leftLeg", "lKnee", "lAnkle"], LEGR = ["rightLeg", "rKnee", "rAnkle"], ARM = ["leftArm", "lElbow"], ARMR = ["rightArm", "rElbow"];
/** Blends a rig toward sitting at the wheel, each part of the body in its own time. */
export const seatBlend = (rig, spec, w) => partBlend(rig, () => applySeatPose(rig, 0, 0, spec), w);
function partBlend(rig, pose, w) {
  const parts = [[["pelvis"], w.hip], [["spine", "head"], w.body], [LEG, w.l], [LEGR, w.r], [ARM, w.la], [ARMR, w.ra]];
  const keep = [];
  for (const [js, k] of parts) for (const j of js) if (rig[j]) keep.push([rig[j], k, rig[j].quaternion.clone()]);
  const p = rig.pelvis.position.clone();
  pose();
  for (const [o, k, q] of keep) o.quaternion.copy(q.slerp(_q.copy(o.quaternion), cl(k)));
  rig.pelvis.position.lerpVectors(p, _v.copy(rig.pelvis.position), cl(w.hip));
}
const _q = new THREE.Quaternion();

const mine = (seq) => seq.kind === "own" || seq.kind === "exit";
const dataOf = (seq) => (mine(seq) && seq.ref.modelRoot?.userData) || seq.carMesh.userData || {};
const doorOf = (seq) => dataOf(seq).driverDoorPivot || null;
export const hasDoor = (seq) => !!doorOf(seq);

const setDoor = (seq, open) => { if (mine(seq)) seq.ref.setDoorOpen(open); else seq.ref.doorTarget = open ? OPEN : 0; };

function frame(seq) {
  const cm = seq.carMesh;
  cm.updateMatrixWorld(true);
  const f = seq.fr || (seq.fr = {});
  f.h = cm.rotation.y;
  f.out = (f.out || new THREE.Vector3()).set(-Math.cos(f.h), 0, Math.sin(f.h));
  f.fwd = (f.fwd || new THREE.Vector3()).set(-Math.sin(f.h), 0, -Math.cos(f.h));
  if (!f.spec) {
    const ud = dataOf(seq), type = mine(seq) ? seq.ref.vehicleType : ud.type || seq.ref.type || "sedan";
    f.spec = seatSpec(type, ud.liftY || 0);
    f.door = doorOf(seq);
    const q = f.door.getWorldPosition(new THREE.Vector3());
    cm.worldToLocal(q);
    f.hinge = q;
    f.side = Math.abs(q.x) + 0.08; // the flank of the car
    // length of the body, for walking round it
    let len = 2.3;
    const b = ud._len || (ud._len = (() => {
      let l = 0;
      for (const w of ud.wheels || []) { const p = (w.isObject3D ? w : w.mesh || w.obj)?.getWorldPosition?.(new THREE.Vector3()); if (p) l = Math.max(l, Math.abs(cm.worldToLocal(p).z)); }
      return l ? l + 0.95 : 2.4;
    })());
    if (b > 1) len = b;
    f.len = len;
  }
  return f;
}
// point beside the car, car space -> world, on the ground
function beside(seq, x, z, o) {
  const m = seq.carMesh;
  o.set(x, 0.3, z).applyMatrix4(m.matrixWorld);
  o.y = surf(o.x, o.z, m.position.y + 0.3);
  return o;
}
const handle = (f, o) => f.door.localToWorld(o.set(-0.05, 0.2, 0.98));
const pull = (f, o) => f.door.localToWorld(o.set(0.06, 0.12, 0.72));

function approach(E, dt, seq, f, tx, tz) {
  // way points round the car when the player stands in front, behind or on the far side
  const P = E.player, m = seq.carMesh;
  if (!seq.way) {
    const L = m.worldToLocal(_v.copy(P.mesh.position)), X = f.side + 0.42, Z = f.len + 0.3;
    seq.way = [];
    if (L.x > -f.side + 0.1) {
      const zs = (Math.abs(L.z - Z) + (L.z > 0 ? 0 : 0.4)) < Math.abs(L.z + Z) ? Z : -Z;
      if (L.x > f.side - 0.1 && Math.abs(L.z) < f.len) seq.way.push([Math.max(L.x, X), zs]);
      seq.way.push([-X, zs]);
    }
    seq.way.push(null);
  }
  const w = seq.way[0];
  if (w) { beside(seq, w[0], w[1], _s); } else beside(seq, tx, tz, _s);
  const p = P.mesh.position, dx = _s.x - p.x, dz = _s.z - p.z, d = Math.hypot(dx, dz);
  const sp = Math.min(seq.way.length > 1 ? 5.4 : Math.max(1.1, d * 4.2), 5.4);
  const st = Math.min(d, sp * dt);
  if (d > 0.001) { p.x += (dx / d) * st; p.z += (dz / d) * st; }
  p.y += (_s.y - p.y) * (1 - Math.exp(-14 * dt));
  const faceCar = f.h - Math.PI / 2 + 0.25;
  const want = d > 0.7 || w ? Math.atan2(-dx, -dz) : faceCar;
  P.heading = turnTo(P.heading, want, 1 - Math.exp(-11 * dt));
  P.mesh.rotation.y = P.heading;
  P.anim.setBase("walk", 1);
  if (w && d < 0.35) seq.way.shift();
  return !w && d < 0.09;
}

/** One update of the whole sequence; `finish` is called when the player sits at the wheel. */
export function updateCarEntry(E, dt, seq, finish) {
  const P = E.player, R = P.rig, f = frame(seq), S = f.spec;
  const sx = -f.side - 0.5, sz = f.hinge.z + 1.12; // stance at the handle
  seq.st = seq.st || "go"; seq.t = (seq.t || 0) + dt;
  const go = (s) => { seq.st = s; seq.t = 0; seq.p0 = P.mesh.position.clone(); seq.h0 = P.heading; };
  const face = f.h - Math.PI / 2;
  P.vx = P.vz = 0;

  if (seq.st === "go") {
    const there = approach(E, dt, seq, f, sx, sz);
    P.anim.update(dt);
    if (there || seq.t > 3.2) go("open");
    return;
  }
  if (seq.st === "open") {
    const T = 0.5, t = seq.t;
    P.mesh.position.lerp(beside(seq, sx - 0.12 * ease(t / T), sz + 0.1, _s), 1 - Math.exp(-10 * dt));
    P.heading = turnTo(P.heading, face + 0.35, 1 - Math.exp(-10 * dt)); P.mesh.rotation.y = P.heading;
    if (t > 0.17) setDoor(seq, true);
    P.anim.setBase("idle", 1);
    P.anim.update(dt);
    R.spine.rotation.x += -0.16 * bump(0, 0.3, t) + 0.1 * bump(0.15, 0.6, t); // weight back as the door comes
    reach(R, -1, handle(f, _v), ease(t / 0.15) * (1 - ease((t - 0.36) / 0.16)));
    if (t >= T) go(seq.useRig ? "grab" : "in");
    return;
  }
  if (seq.st === "grab" || seq.st === "drag") { drag(E, dt, seq, f, go, face); return; }

  if (seq.st === "in") {
    const T = seq.kind === "own" ? 0.86 : 0.92, k = seq.t / T;
    const a = ease(k / 0.42), b = ease((k - 0.3) / 0.62);
    // beside the seat, back to the opening; then down and in
    beside(seq, -f.side - 0.16, S.z - 0.08, _s);
    const st = _v.copy(seq.p0).lerp(_s, a), seat = seq.carMesh.localToWorld(_w.set(S.x, S.y - 0.46 * S.s, S.z));
    P.mesh.position.set(lerp(st.x, seat.x, b), lerp(st.y, seat.y, ease((k - 0.42) / 0.5)), lerp(st.z, seat.z, b));
    P.heading = turnTo(seq.h0, f.h, ease(k / 0.6)); P.mesh.rotation.y = P.heading;
    P.mesh.scale.setScalar(lerp(1, S.s, ease((k - 0.4) / 0.6)));
    P.anim.setBase("walk", 1);
    P.anim.update(dt);
    const duck = bump(0.22, 0.98, k);
    seatBlend(R, S, { hip: ease((k - 0.38) / 0.5), r: ease((k - 0.22) / 0.34), l: ease((k - 0.6) / 0.4), body: ease((k - 0.6) / 0.4), la: ease((k - 0.8) / 0.2), ra: ease((k - 0.35) / 0.4) });
    R.rightLeg.rotation.x += 0.3 * bump(0.15, 0.6, k); R.leftLeg.rotation.x += 0.22 * bump(0.55, 1, k);
    R.spine.rotation.x -= 0.62 * duck; R.spine.rotation.z -= 0.22 * duck; R.head.rotation.x -= 0.18 * duck;
    // left hand rides on the open door until he sits
    if (f.door) reach(R, -1, f.door.localToWorld(_v.set(0.02, 0.34, 0.86)), ease((k - 0.12) / 0.2) * (1 - ease((k - 0.66) / 0.2)));
    if (k >= 1) go("shut");
    return;
  }
  if (seq.st === "shut") {
    const T = 0.42, t = seq.t;
    const seat = seq.carMesh.localToWorld(_w.set(S.x, S.y - 0.46 * S.s, S.z));
    P.mesh.position.copy(seat); P.heading = f.h; P.mesh.rotation.y = f.h; P.mesh.scale.setScalar(S.s);
    if (t > 0.1) setDoor(seq, false);
    P.anim.setBase("idle", 1); P.anim.update(dt);
    applySeatPose(R, 0, 0, S);
    const w = ease(t / 0.1) * (1 - ease((t - 0.28) / 0.12));
    R.spine.rotation.z += 0.16 * w; R.head.rotation.y += 0.4 * w;
    reach(R, -1, pull(f, _v), w);
    if (t >= T) finish();
  }
}

// ---- the driver is hauled out -------------------------------------------------------------
function drag(E, dt, seq, f, go, face) {
  const P = E.player, R = P.rig, S = f.spec, rig = seq.drvGrp.userData.rig, g = rig.group, t = seq.t;
  const G = 0.34, D = 1.18; // reach in | pull, stumble, sling
  const nearX = -f.side - 0.42, farX = -f.side - 1.12, z = S.z + 0.22;
  if (seq.st === "grab") {
    P.mesh.position.lerp(beside(seq, nearX, z, _s), 1 - Math.exp(-12 * dt));
    P.heading = turnTo(P.heading, face, 1 - Math.exp(-14 * dt)); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    const k = ease(t / G);
    R.spine.rotation.x -= 0.5 * k; R.head.rotation.x += 0.25 * k;
    // the driver sees him: head round, body away, a hand up
    rig.head.rotation.y = 0.95 * k; rig.spine.rotation.z = -0.22 * k;
    rig.leftArm.rotation.set(1.35, 0, -0.5 * k); rig.lElbow.rotation.x = 0.9 + 0.7 * k;
    collar(R, rig, k);
    if (t >= G) {
      E.police.reportCrime(P.mesh.position, seq.kind === "police" ? 130 : 35, seq.kind === "police" ? "cop" : "minor");
      seq.reported = true;
      g.updateMatrixWorld(true);
      E.scene.attach(g);
      seq.victim = {
        rig, grp: seq.drvGrp, anim: new AnimationController(rig), state: "pull",
        s0: g.scale.x, start: g.position.clone(), r: null, t: 0, yaw: f.h, car: seq.carMesh, brave: Math.random() < 0.45,
        voiceNpc: { gender: seq.carMesh.userData?.driverGender || (Math.random() < 0.25 ? "female" : "male"), mesh: g, hp: 100 },
      };
      E.voice?.carjack(seq.victim.voiceNpc, false);
      E.victims.push(seq.victim);
      go("drag");
    }
    return;
  }
  const V = seq.victim, k = Math.min(1, t / D);
  // the puller gives ground, then turns and lets go
  const back = ease((k - 0.1) / 0.6), sling = ease((k - 0.68) / 0.32);
  beside(seq, lerp(nearX, farX, back), z + 0.1 * back, _s);
  P.mesh.position.copy(_s);
  P.heading = turnTo(face, face - 1.15, sling); P.mesh.rotation.y = P.heading;
  P.anim.setBase("walk", 1); P.anim.update(dt);
  const jerk = bump(0, 0.3, k) + 0.5 * bump(0.32, 0.6, k);
  R.spine.rotation.x += lerp(-0.5, 0.1, ease(k / 0.35)) + 0.1 * jerk; R.pelvis.position.y -= 0.07 * bump(0.05, 0.8, k);
  R.spine.rotation.y += 0.35 * back - 0.2 * sling;

  // victim: torso first, one hand still on the wheel, legs follow over the sill, then bent double and stumbling
  const a = ease(k / 0.42), b = ease((k - 0.3) / 0.45);
  const sill = beside(seq, -f.side + 0.16, S.z + 0.05, _s).clone();
  const land = beside(seq, lerp(-f.side - 0.5, -f.side - 0.62, sling), z + 0.05 + 0.75 * sling, _s).clone();
  g.position.set(
    lerp(lerp(V.start.x, sill.x, a), land.x, b),
    lerp(lerp(V.start.y, V.start.y + 0.05, a), land.y, ease((k - 0.36) / 0.36)),
    lerp(lerp(V.start.z, sill.z, a), land.z, b)
  );
  g.scale.setScalar(lerp(V.s0, 1, b));
  V.yaw = f.h + 0.5 * a + (Math.PI / 2 - 0.5) * b + 0.95 * sling;
  g.rotation.set(0, V.yaw, 0);
  V.anim.setBase("crouch_walk", 1);
  V.anim.update(dt);
  const sit = 1 - ease((k - 0.34) / 0.34);
  seatBlend(rig, S, { hip: sit, body: sit * 0.9, l: 1 - ease((k - 0.26) / 0.3), r: 1 - ease((k - 0.42) / 0.3), la: sit, ra: 1 - ease((k - 0.2) / 0.2) });
  rig.spine.rotation.z += 0.5 * a * (1 - b); rig.spine.rotation.x -= 0.42 * b; rig.head.rotation.x += 0.35 * b;
  rig.leftLeg.rotation.z -= 0.5 * bump(0.15, 0.65, k);
  rig.pelvis.position.y += 0.03 * bump(0.55, 0.8, k);
  // his hands go for the wrists that hold him
  R.rElbow.updateWorldMatrix(true, false);
  const wrist = R.rElbow.localToWorld(new THREE.Vector3(0, -0.2, 0));
  reach(rig, -1, wrist, ease((k - 0.05) / 0.2)); reach(rig, 1, wrist, ease((k - 0.36) / 0.2) * 0.9);
  collar(R, rig, 1 - ease((k - 0.95) / 0.05));

  if (k >= 1) {
    g.updateMatrixWorld(true);
    const s = seq.kind === "police" ? 5.8 : 5.1;
    V.r = E.ragdolls.spawn(g.position, V.yaw,
      { x: (f.out.x * 0.42 - f.fwd.x * 0.9) * s, y: 1.5, z: (f.out.z * 0.42 - f.fwd.z * 0.9) * s },
      {}, "torso", rig, { isLiveKnockdown: true, isUnconscious: false });
    V.state = V.r ? "rag" : "getup"; V.t = 0; V.settle = 0;
    V.angry = seq.kind === "police" ? true : !!seq.ref.driverHostile;
    if (!V.r) V.anim.setBase("idle", 1);
    E.camShake = Math.max(E.camShake, 0.16);
    P.anim.blendFrom(0.25);
    go("in");
  }
}
// both fists on the jacket: right on the collar, left on the upper arm
function collar(R, rig, w) {
  if (w <= 0) return;
  rig.spine.updateWorldMatrix(true, true);
  reach(R, 1, rig.spine.localToWorld(_v.set(-0.07, 0.40, -0.1)), w);
  reach(R, -1, rig.leftArm.localToWorld(_v.set(-0.04, -0.1, -0.05)), w);
}

// ---- getting out -----------------------------------------------------------------------------
/** Starts climbing out; the engine has already put the player on foot. */
export function startCarExit(E) {
  const seq = { kind: "exit", ref: E.car, carMesh: E.car.mesh, elapsed: 0, duration: 99, exit: true };
  if (!doorOf(seq)) return false;
  E.carjackSeq = seq;
  E.car.setDoorOpen(true);
  E.player.anim.fresh = false;
  return true;
}
export function updateCarExit(E, dt, seq) {
  const P = E.player, R = P.rig;
  if (!doorOf(seq) || E.car.isDestroyed) { P.mesh.scale.setScalar(1); E.car.setDoorOpen(false); E.carjackSeq = null; return; }
  const f = frame(seq), S = f.spec, t = seq.elapsed;
  const T0 = 0.24, T1 = 0.92, T2 = 1.42;
  P.vx = P.vz = 0;
  const seat = seq.carMesh.localToWorld(new THREE.Vector3(S.x, S.y - 0.46 * S.s, S.z));
  if (t < T1) {
    const k = cl((t - T0) / (T1 - T0)), b = ease((k - 0.08) / 0.8);
    const st = beside(seq, -f.side - 0.3, S.z + 0.12, _s);
    P.mesh.position.set(lerp(seat.x, st.x, b), lerp(seat.y, st.y, ease((k - 0.05) / 0.6)), lerp(seat.z, st.z, b));
    P.mesh.scale.setScalar(lerp(S.s, 1, ease(k / 0.7)));
    P.heading = f.h + 0.75 * ease(k / 0.7); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    const duck = bump(0, 0.8, k);
    seatBlend(R, S, { hip: 1 - ease((k - 0.12) / 0.6), l: 1 - ease(k / 0.42), r: 1 - ease((k - 0.38) / 0.45), body: 1 - ease(k / 0.5), la: 1 - ease(t / 0.12), ra: 1 - ease(k / 0.35) });
    R.leftLeg.rotation.x += 0.25 * bump(0, 0.45, k); R.leftLeg.rotation.z -= 0.35 * bump(0, 0.6, k);
    R.spine.rotation.x -= 0.6 * duck; R.spine.rotation.z += 0.2 * duck;
    reach(R, -1, t < T0 + 0.1 ? pull(f, _v) : f.door.localToWorld(_v.set(0.02, 0.32, 0.86)), ease(t / 0.12) * (1 - ease((k - 0.7) / 0.3)));
    if (k > 0 && !seq.p1) seq.p1 = true;
  } else {
    if (!seq.p0) seq.p0 = P.mesh.position.clone();
    P.mesh.scale.setScalar(1);
    const k = (t - T1) / (T2 - T1);
    const st = beside(seq, -f.side - 0.72, f.hinge.z + 1.25, _s);
    P.mesh.position.lerpVectors(seq.p0, st, ease(k / 0.75));
    P.heading = turnTo(f.h + 0.75, f.h - 0.55, ease(k / 0.7)); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    if (k > 0.3) E.car.setDoorOpen(false);
    R.spine.rotation.y += -0.3 * bump(0.1, 0.9, k);
    reach(R, 1, f.door.localToWorld(_v.set(-0.08, 0.28, 0.8)), ease((k - 0.1) / 0.25) * (1 - ease((k - 0.5) / 0.25)));
  }
  const I = E.input, wants = I.isPressed("KeyW") || I.isPressed("KeyA") || I.isPressed("KeyS") || I.isPressed("KeyD") || I.isPressed("Space");
  if (t >= T2 || (t > T1 + 0.12 && wants)) {
    E.car.setDoorOpen(false);
    P.mesh.scale.setScalar(1);
    P.isGrounded = true; P.vy = 0;
    P.anim.blendFrom(0.2);
    E.carjackSeq = null;
  }
}

// ---- motorbikes ---------------------------------------------------------------------------------
//  fallen bike: crouch at the bars, one hand on the raised grip, one on the seat, legs drive it upright
//  taken bike:  rider grabbed by the jacket, hauled off over the near side, slung to the road
//  always:      near hand on the bar, far leg swung over the tail, down onto the saddle
const rideOf = (seq) => REAL_RIDE[mine(seq) ? seq.ref.bikeVariant : seq.carMesh.userData?.variant] || REAL_RIDE.sport;
const DEF_RIDE = { seat: [0.8, 0.28], grip: [0.32, 1.0, -0.42] };

function bikeFrame(seq) {
  const cm = seq.carMesh, f = seq.fr || (seq.fr = { ride: rideOf(seq) || DEF_RIDE, out: new THREE.Vector3(), fwd: new THREE.Vector3(), side: 0.42, len: 1.15 });
  cm.updateMatrixWorld(true);
  f.h = cm.rotation.y;
  f.out.set(-Math.cos(f.h), 0, Math.sin(f.h)); f.fwd.set(-Math.sin(f.h), 0, -Math.cos(f.h));
  return f;
}
// ground point beside the bike from its heading only (its roll must not move the feet)
function nextTo(seq, f, x, z, o) {
  const p = seq.carMesh.position;
  o.set(p.x - f.out.x * x - f.fwd.x * z, 0, p.z - f.out.z * x - f.fwd.z * z);
  o.y = surf(o.x, o.z, p.y + 0.3);
  return o;
}

/** k 0 standing beside the bike .. 1 riding. sd -1: standing on its left. Works both ways. */
function mountPose(E, dt, seq, f, k, sd) {
  const P = E.player, R = P.rig, ride = f.ride, cm = seq.carMesh;
  const st = nextTo(seq, f, sd * 0.5, ride.seat[1] - 0.1, _s);
  const over = ease((k - 0.3) / 0.45);
  P.mesh.position.set(lerp(st.x, cm.position.x, over), lerp(st.y, cm.position.y, ease((k - 0.5) / 0.4)), lerp(st.z, cm.position.z, over));
  P.mesh.position.y += 0.05 * bump(0.2, 0.75, k);
  P.heading = f.h; P.mesh.rotation.set(0, f.h, 0);
  P.anim.setBase("walk", 1); P.anim.update(dt);
  const far = ease((k - 0.62) / 0.3), near = ease((k - 0.74) / 0.26), hip = ease((k - 0.5) / 0.4);
  R.ride = ride;
  partBlend(R, () => applyBikePose(R, 0, 0, 1), { hip, body: ease((k - 0.55) / 0.45), l: sd < 0 ? near : far, r: sd < 0 ? far : near, la: ease((k - 0.7) / 0.3), ra: ease((k - 0.7) / 0.3) });
  // far leg up behind, over the tail, down the other side
  const leg = sd < 0 ? R.rightLeg : R.leftLeg, knee = sd < 0 ? R.rKnee : R.lKnee, sw = bump(0.12, 0.84, k);
  leg.rotation.x -= 0.75 * sw; leg.rotation.z += -sd * 1.05 * sw; knee.rotation.x -= 0.75 * sw;
  R.spine.rotation.x -= 0.5 * bump(0, 0.95, k); R.head.rotation.x += 0.25 * bump(0, 0.95, k);
  R.spine.rotation.z += -sd * -0.25 * sw;
  const G = ride.grip, w = ease(k / 0.16);
  reach(R, sd, cm.localToWorld(_v.set(sd * G[0], G[1], G[2])), w);
  reach(R, -sd, cm.localToWorld(_v.set(-sd * G[0], G[1], G[2])), ease((k - 0.28) / 0.2));
}

export function updateBikeEntry(E, dt, seq, finish) {
  const P = E.player, R = P.rig, f = bikeFrame(seq), cm = seq.carMesh, ride = f.ride;
  const go = (s) => { seq.st = s; seq.t = 0; seq.p0 = P.mesh.position.clone(); seq.h0 = P.heading; };
  seq.t = (seq.t || 0) + dt; P.vx = P.vz = 0;
  if (!seq.st) {
    seq.st = "go";
    const own = mine(seq), down = own ? seq.ref.bikeDown > 0 : !!seq.ref.fallen;
    seq.lift = down;
    // the side the bars point to when it lies there, otherwise the near side
    const L = cm.worldToLocal(_v.copy(P.mesh.position));
    seq.sd = down ? (Math.sin(cm.rotation.z) > 0 ? -1 : 1) : seq.useRig ? -1 : L.x > 0.1 ? 1 : -1;
    if (down) { seq.roll0 = cm.rotation.z; seq.y0 = cm.position.y; seq.ref.lifting = true; if (own) { seq.ref.runawayT = 0; seq.ref.speed = 0; } else if (cm.userData?.driver) cm.userData.driver.visible = false; }
  }
  const sd = seq.sd;
  if (seq.st === "go") {
    const far = seq.lift ? 1.48 : seq.useRig ? 0.74 : 0.62, z = seq.lift ? (ride.seat[1] + ride.grip[2]) / 2 + 0.05 : seq.useRig ? ride.seat[1] : ride.seat[1] - 0.1;
    // straight there, or round the tail when the bike is in between
    nextTo(seq, f, sd * far, z, _s);
    const p = P.mesh.position;
    if (seq.way === undefined) {
      const rx = (p.x - cm.position.x) * -f.out.x + (p.z - cm.position.z) * -f.out.z;
      seq.way = rx * sd < 0.2 && Math.hypot(p.x - _s.x, p.z - _s.z) > 0.9 ? 1 : 0;
    }
    if (seq.way) nextTo(seq, f, sd * 0.5, 1.75, _s);
    const dx = _s.x - p.x, dz = _s.z - p.z, d = Math.hypot(dx, dz), sp = Math.min(5, Math.max(1.1, d * 4.4)), m = Math.min(d, sp * dt);
    if (d > 0.001) { p.x += (dx / d) * m; p.z += (dz / d) * m; }
    p.y += (_s.y - p.y) * (1 - Math.exp(-14 * dt));
    const face = f.h + sd * Math.PI / 2 * (seq.lift || seq.useRig ? 1 : 0.35);
    P.heading = turnTo(P.heading, d > 0.7 || seq.way ? Math.atan2(-dx, -dz) : face, 1 - Math.exp(-11 * dt)); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    if (seq.way && d < 0.4) seq.way = 0;
    else if ((!seq.way && d < 0.08) || seq.t > 3) go(seq.lift ? "lift" : seq.useRig ? "grab" : "mount");
    return;
  }
  if (seq.st === "lift") {
    const T = 1.95, t = seq.t, k = t / T;
    const up = ease((k - 0.34) / 0.56), dn = ease(k / 0.24) * (1 - ease((k - 0.42) / 0.42));
    const heave = Math.sin(t * 31) * 0.012 * bump(0.3, 0.75, k);
    const roll = seq.roll0 * (1 - up) + heave;
    if (mine(seq)) seq.ref.roll = roll;
    cm.rotation.set(0, f.h, roll); cm.position.y = lerp(seq.y0, surf(cm.position.x, cm.position.z, seq.y0), up);
    cm.updateMatrixWorld(true);
    nextTo(seq, f, sd * lerp(1.48, 0.62, ease((k - 0.3) / 0.6)), (ride.seat[1] + ride.grip[2]) / 2 + 0.05, _s);
    P.mesh.position.copy(_s);
    P.heading = turnTo(P.heading, f.h + sd * Math.PI / 2, 1 - Math.exp(-12 * dt)); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    // sink into the legs, back long, then drive up
    squat(R, 0.31 * dn);
    R.spine.rotation.x -= 0.62 * dn + 0.25 * bump(0.5, 1, k); R.head.rotation.x += 0.45 * dn;
    const w = ease((k - 0.1) / 0.13) * (1 - ease((k - 0.95) / 0.05)), G = ride.grip;
    // facing the bike from its left, its nose is on his left hand
    reach(R, sd < 0 ? -1 : 1, cm.localToWorld(_v.set(sd * G[0] * lerp(0.35, 1, up), G[1], G[2])), w);
    reach(R, sd < 0 ? 1 : -1, cm.localToWorld(_v.set(sd * 0.1, ride.seat[0] - 0.02, ride.seat[1] + 0.22)), w);
    if (k >= 1) {
      seq.ref.lifting = false;
      if (mine(seq)) { const c = seq.ref; c.bikeDown = 0; c.roll = c.pitch = 0; c.speed = c.vx = c.vz = 0; c.runawayT = 0; } else seq.ref.fallen = null;
      cm.rotation.set(0, f.h, 0);
      go("mount");
    }
    return;
  }
  if (seq.st === "grab" || seq.st === "drag") { dragBike(E, dt, seq, f, go); return; }
  const T = 0.98, k = Math.min(1, seq.t / T), p0 = seq.p0;
  mountPose(E, dt, seq, f, k, sd);
  const a = ease(k / 0.25);
  if (a < 1) { P.mesh.position.lerpVectors(p0, _v.copy(P.mesh.position), a); P.heading = turnTo(seq.h0, f.h, a); P.mesh.rotation.y = P.heading; }
  if (seq.t >= T) { P.mesh.position.copy(cm.position); finish(); }
}

/** hips down by d metres, soles where they are */
function squat(R, d) {
  if (d < 0.004) return;
  const h = 0.725, L = Math.max(0.3, h - d), th = 0.39, sh = 0.335;
  for (const [leg, knee, an] of [[R.leftLeg, R.lKnee, R.lAnkle], [R.rightLeg, R.rKnee, R.rAnkle]]) {
    const flex0 = -knee.rotation.x, L0 = Math.sqrt(th * th + sh * sh + 2 * th * sh * Math.cos(flex0)), l = Math.max(0.3, L0 - d);
    const flex = Math.acos(THREE.MathUtils.clamp((l * l - th * th - sh * sh) / (2 * th * sh), -1, 1));
    const hipA = (fl, len) => Math.asin(THREE.MathUtils.clamp((sh * Math.sin(fl)) / len, -1, 1));
    const dh = hipA(flex, l) - hipA(flex0, L0);
    leg.rotation.x += dh; knee.rotation.x = -flex;
    if (an) an.rotation.x += flex - flex0 - dh;
  }
  R.pelvis.position.y -= d;
}

function dragBike(E, dt, seq, f, go) {
  const P = E.player, R = P.rig, rig = seq.drvGrp.userData.rig, g = rig.group, t = seq.t, cm = seq.carMesh, ride = f.ride;
  const G = 0.3, D = 1.02, face = f.h - Math.PI / 2, z = ride.seat[1];
  if (seq.st === "grab") {
    const k = ease(t / G);
    P.mesh.position.lerp(nextTo(seq, f, -0.62, z, _s), 1 - Math.exp(-12 * dt));
    P.heading = turnTo(P.heading, face, 1 - Math.exp(-14 * dt)); P.mesh.rotation.y = P.heading;
    P.anim.setBase("walk", 1); P.anim.update(dt);
    R.spine.rotation.x -= 0.18 * k;
    rig.head.rotation.y = 0.95 * k; rig.spine.rotation.z = -0.16 * k;
    collar(R, rig, k);
    if (t >= G) {
      E.police.reportCrime(cm.position, 35, "minor"); seq.reported = true;
      g.updateMatrixWorld(true);
      const saved = { parent: g.parent, pos: g.position.clone(), rot: g.rotation.clone(), scl: g.scale.clone() };
      E.scene.attach(g);
      const V = {
        rig, grp: seq.drvGrp, anim: new AnimationController(rig), state: "pull", s0: g.scale.x, start: g.position.clone(), r: null, t: 0, yaw: f.h,
        car: cm, brave: Math.random() < 0.4,
        voiceNpc: { gender: cm.userData?.driverGender || (Math.random() < 0.25 ? "female" : "male"), mesh: g, hp: 100 },
        restore: () => {
          E.ragdolls.release(V.r);
          g.parent?.remove(g); saved.parent?.add(g);
          g.position.copy(saved.pos); g.rotation.copy(saved.rot); g.scale.copy(saved.scl);
          g.visible = true; applyBikePose(rig, 0.45, 0); seq.drvGrp.visible = true;
        },
      };
      seq.victim = V; E.voice?.carjack(V.voiceNpc, false); E.victims.push(V);
      go("drag");
    }
    return;
  }
  const V = seq.victim, k = Math.min(1, t / D), back = ease(k / 0.62), sling = ease((k - 0.66) / 0.34);
  P.mesh.position.copy(nextTo(seq, f, lerp(-0.62, -1.42, back), z + 0.1 * back, _s));
  P.heading = turnTo(face, face - 1.15, sling); P.mesh.rotation.y = P.heading;
  P.anim.setBase("walk", 1); P.anim.update(dt);
  R.spine.rotation.x += lerp(-0.18, 0.14, ease(k / 0.3)); R.spine.rotation.y += 0.35 * back - 0.2 * sling;
  R.pelvis.position.y -= 0.05 * bump(0.05, 0.8, k);
  const b = ease((k - 0.06) / 0.6), land = nextTo(seq, f, lerp(-0.78, -0.95, sling), z + 0.05 + 0.7 * sling, _s).clone();
  g.position.set(lerp(V.start.x, land.x, b), lerp(V.start.y, land.y, b) + 0.12 * bump(0.05, 0.5, k), lerp(V.start.z, land.z, b));
  g.scale.setScalar(lerp(V.s0, 1, b));
  V.yaw = f.h + (Math.PI / 2) * ease((k - 0.12) / 0.5) + 0.95 * sling;
  g.rotation.set(0, V.yaw, 0);
  V.anim.setBase("crouch_walk", 1); V.anim.update(dt);
  const sit = 1 - ease((k - 0.12) / 0.45);
  partBlend(rig, () => applyBikePose(rig, 0.1, 0), { hip: sit, body: sit, l: 1 - ease((k - 0.05) / 0.35), r: 1 - ease((k - 0.25) / 0.4), la: 1 - ease(k / 0.2), ra: 1 - ease((k - 0.18) / 0.2) });
  rig.spine.rotation.z += 0.42 * bump(0, 0.6, k); rig.spine.rotation.x -= 0.35 * b; rig.head.rotation.x += 0.3 * b;
  rig.rightLeg.rotation.z += 0.5 * bump(0.15, 0.7, k); rig.leftLeg.rotation.z -= 0.4 * bump(0, 0.5, k);
  R.rElbow.updateWorldMatrix(true, false);
  const wrist = R.rElbow.localToWorld(new THREE.Vector3(0, -0.2, 0));
  reach(rig, -1, wrist, ease(k / 0.2)); reach(rig, 1, wrist, ease((k - 0.32) / 0.2) * 0.9);
  collar(R, rig, 1 - ease((k - 0.95) / 0.05));
  cm.rotation.z = 0.13 * bump(0, 0.7, k); // the machine rocks as the weight leaves it
  if (k >= 1) {
    cm.rotation.z = 0;
    g.updateMatrixWorld(true);
    V.r = E.ragdolls.spawn(g.position, V.yaw, { x: (f.out.x * 0.5 - f.fwd.x * 0.85) * 5, y: 1.5, z: (f.out.z * 0.5 - f.fwd.z * 0.85) * 5 }, {}, "torso", rig, { isLiveKnockdown: true, isUnconscious: false });
    V.state = V.r ? "rag" : "getup"; V.t = 0; V.settle = 0; V.angry = false;
    if (!V.r) V.anim.setBase("idle", 1);
    E.camShake = Math.max(E.camShake, 0.16); P.anim.blendFrom(0.25);
    go("mount");
  }
}

export function startBikeExit(E) {
  E.carjackSeq = { kind: "exit", ref: E.car, carMesh: E.car.mesh, elapsed: 0, duration: 99, exit: true, bikeExit: true };
  E.player.anim.fresh = false;
  return true;
}
export function updateBikeExit(E, dt, seq) {
  const P = E.player, f = bikeFrame(seq), T = 0.8, t = seq.elapsed, I = E.input;
  P.vx = P.vz = 0;
  mountPose(E, dt, seq, f, 1 - Math.min(1, t / T), -1);
  const wants = I.isPressed("KeyW") || I.isPressed("KeyA") || I.isPressed("KeyS") || I.isPressed("KeyD");
  if (t >= T || E.car.isDestroyed || E.car.bikeDown || (wants && t > T * 0.8)) {
    P.isGrounded = true; P.vy = 0; P.anim.blendFrom(0.2);
    E.carjackSeq = null;
  }
}
