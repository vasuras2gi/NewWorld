// =====================================================================================
//  RealVehicle: puts a modelled vehicle (engine/VehicleBatch) behind the rig the whole game already talks to:
//  root.userData = { bodyGroup, hoodPivot, driverDoorPivot, wheels, frontWheelPivots, headLightMat, driver, ... }.
//  Traffic, police, parked cars, carjacking and the player's own car use it exactly like the old built-in cars.
// =====================================================================================
import * as THREE from "three";
import { Vehicle } from "../engine/VehicleBatch.js";
import { drawCluster, drawScreen } from "../engine/VehicleDecals.js";
import { REAL_SEAT, REAL_RIDE, applySeatPose } from "./SeatPose";

const R = Math.random;
// what the game calls a vehicle -> which model it is and how it is dressed
const LOOK = {
  sedan: { model: "sedan" },
  taxi: { model: "sedan", paint: 0xf0ac00, flake: 0.05, livery: 2, add: "taxi", plate: () => 0.75 + R() * 0.25 },
  police: { model: "sedan", paint: 0x0d1420, flake: 0.25, livery: 1, add: "police", dirt: 0.12 },
  sports: { model: "sports", dirt: 0.08 },
  suv: { model: "suv" },
  monster: { model: "monster", dirt: 0.5 },
  truck: { model: "truck", plate: () => 0.75 + R() * 0.25, dirt: 0.45 },
  bike: { model: { sport: "bikeSport", cruiser: "bikeCruiser", classic: "bikeClassic" }, open: true },
  plane: { model: "plane", open: true },
  heli: { model: "heli", open: true },
};
const EXTRAS = ["taxi", "police"]; // parts only some cars wear

/** The model of a vehicle type, or null when it is not in the pack. */
export function realModel(batch, type, variant = "sport") {
  const m = batch && LOOK[type]?.model;
  return (m && batch.data.types.get(typeof m === "string" ? m : m[variant] || m.sport)) || null;
}

/** Tells the seat code where the driver of each type sits. */
export function registerSeats(batch) {
  for (const type in LOOK) {
    const t = realModel(batch, type);
    if (t?.cab?.wheel) REAL_SEAT[type] = { x: -t.cab.x, y: t.cab.hip[0], z: t.cab.hip[1], s: t.cab.s || 0.97, cab: t.cab };
    else delete REAL_SEAT[type];
  }
  for (const v in LOOK.bike.model) {
    const t = realModel(batch, "bike", v);
    if (t?.ride) REAL_RIDE[v] = { ...t.ride, head: t.rig[0].t, rake: t.rig[0].r };
    else delete REAL_RIDE[v];
  }
}

// stands in for the lamp materials of the old cars: the game switches lamps with emissiveIntensity
class Lamp {
  constructor(v, set) { this.v = v; this.set = set; }
  get emissiveIntensity() { return this.v; }
  set emissiveIntensity(v) { if (v !== this.v) { this.v = v; this.set(v); } }
}

/** Builds the vehicle; null when the model is missing (the caller then falls back to the old one). */
export function buildReal(batch, type, colorHex, { sharedLights = false, variant = "sport" } = {}, makeDriver) {
  const t = realModel(batch, type, variant), look = LOOK[type];
  if (!t) return null;
  const root = new THREE.Group(), body = new THREE.Group(), nodes = {}, wheels = [], front = [];
  root.add(body);
  const pivot = (parent, p) => { const g = new THREE.Group(); g.position.set(p[0], p[1], p[2]); parent.add(g); return g; };
  const hoodPivot = t.hinge?.hood ? (nodes.hood = pivot(body, t.hinge.hood)) : null;
  const doorPivot = t.hinge?.door ? (nodes.door = pivot(body, t.hinge.door)) : null;
  let steer = null;
  if (t.cab?.wheel) { // the column leans back, the wheel turns on it
    const col = pivot(body, [-t.cab.x, t.cab.wheel[0], t.cab.wheel[1]]);
    col.rotation.x = -t.cab.wheel[2];
    col.add((steer = nodes.steer = new THREE.Group()));
  }
  (t.wheels || []).forEach((w, i) => {
    const p = pivot(root, w), spin = new THREE.Group();
    p.add(spin);
    nodes["b" + i] = p; nodes["w" + i] = spin;
    wheels.push(spin);
    if (i < 2) front.push(p);
  });
  // bikes and aircraft: a small tree of moving parts (fork with the front wheel in it, propeller, rotors)
  const place = {};
  for (const q of t.rig || []) {
    const up = q.in ? place[q.in] : null, p = new THREE.Group(), n = new THREE.Group(), tilt = up ? up.r : 0;
    const dy = q.t[1] - (up ? up.t[1] : 0), dz = q.t[2] - (up ? up.t[2] : 0), c = Math.cos(tilt), s = Math.sin(tilt); // into the frame of the part that carries it
    p.position.set(q.t[0] - (up ? up.t[0] : 0), dy * c + dz * s, dz * c - dy * s);
    p.rotation.x = (q.r || 0) - tilt;
    p.add(n);
    (up ? up.n : body).add(p);
    place[q.n] = { t: q.t, r: q.r || 0, n };
    nodes[q.n] = n;
    if (q.n[0] === "w") wheels.push(n);
    else if (q.turn === "y") front.push(n);
  }
  const veh = new Vehicle(batch, t.name, root, body, nodes), paint = look.paint ?? colorHex;
  veh.closed = !look.open;
  veh.setPaint(paint, look.flake ?? flakeFor(paint));
  veh.setPaint2(0xffffff);
  if (look.livery) veh.livery = look.livery;
  for (const n of EXTRAS) if (t.part[n] !== undefined && n !== look.add) veh.hidden |= 1 << t.part[n];
  veh.seed = look.plate ? look.plate() : R() * 0.749;
  veh.dirt = look.dirt ?? 0.1 + R() * R() * 0.55;
  veh.sign = type === "taxi" ? 1 : 0;
  veh.lights = !sharedLights || type === "police" ? -1 : 0; // -1: on by themselves when it gets dark

  const driver = makeDriver ? makeDriver() : null;
  if (driver) root.add(driver);
  root.userData = {
    real: veh, type, colorHex: paint, liftY: 0, driver, bodyGroup: body, bodyMesh: { castShadow: true }, hoodMesh: null, doorMesh: null, baseBodyMat: null,
    hoodPivot, driverDoorPivot: doorPivot, steerNode: steer, headLightMesh: null, tailLightMesh: null, sharedLights, wheels, frontWheelPivots: front,
    headLightMat: new Lamp(-1, (v) => { veh.lights = v > 1 ? 1 : 0; }),
    brakeLightMat: new Lamp(-1, (v) => { veh.brake = v > 1 ? 1 : 0; }),
    glassMesh: { visible: true }, glassHits: 0, glassDecals: [], glassBroken: false, hpSeen: 1,
    propeller: nodes.prop || null, mainRotor: nodes.rotor || null, tailRotor: nodes.tailRotor || null, afterburner: null, variant, ride: t.ride || null,
  };
  return root;
}

// the colours people really buy: mostly white, silver, grey and black, now and then a red or a blue one
const PAINTS = [0xeceeee, 0xf1f1ec, 0xe4e6e8, 0xb4b9be, 0xa4aab1, 0x8d9299, 0x5b6067, 0x3c4147, 0x191b1e, 0x101113, 0x1b2a4a, 0x274f86, 0x7a1518, 0xa81c1c, 0x4a2a20, 0xb9a98a, 0x2f4a3c, 0xe9ebed, 0x23262a, 0xc7ccd0];
const LOUD = [0xc4161c, 0xe0a106, 0x0f4fa8, 0x15181c, 0xe8eaec, 0xd4480c, 0x1d6b46, 0x6b7178];
export const carColor = (n, type) => { const L = type === "sports" || type === "monster" || type === "bike" ? LOUD : PAINTS; return L[Math.abs(Math.floor(n * 2654435761) >>> 7) % L.length]; };

// solid colours (white, red, taxi yellow) carry little metal, greys and blues sparkle
const _c = new THREE.Color(), _h = {};
function flakeFor(hex) {
  _c.setHex(hex).getHSL(_h);
  return _h.l > 0.75 ? 0.15 : _h.s > 0.8 && (_h.h < 0.12 || _h.h > 0.95) ? 0.22 : 0.7;
}

/** The Vehicle behind a car mesh (its root, or the player's car group around it), or null. */
export function vehicleOf(mesh) {
  if (!mesh) return null;
  if (mesh._veh) return mesh._veh;
  for (const c of mesh.children) if (c._veh) return c._veh;
  return null;
}

// ---- damage -------------------------------------------------------------------------------------------------------
/** Something hit the car from the world direction (dx, dz) (pointing at the car) with speed v (m/s). */
export function dentFrom(veh, dx, dz, v) {
  if (!veh || v < 4) return;
  const m = veh.root.matrixWorld.elements, l = Math.hypot(m[0], m[2]) || 1, b = veh.type.box;
  let x = (m[0] * dx + m[2] * dz) / l, z = (m[8] * dx + m[10] * dz) / l;
  const n = Math.hypot(x, z) || 1;
  x /= -n; z /= -n; // towards the side that was hit
  const hx = (b[3] - b[0]) * 0.43, hz = (b[5] - b[2]) * 0.48, k = Math.min(hx / (Math.abs(x) || 1e-6), hz / (Math.abs(z) || 1e-6));
  const y = b[1] + (b[4] - b[1]) * (0.28 + R() * 0.2), px = x * k, pz = z * k + (b[2] + b[5]) / 2;
  veh.dent(new THREE.Vector3(px + (Math.abs(z) > 0.5 ? (R() - 0.5) * 0.7 : 0), y, pz + (Math.abs(x) > 0.5 ? (R() - 0.5) * 0.9 : 0)), Math.min(0.85, 0.22 + v * 0.022));
  veh.dentAt = performance.now();
}

export function realDamage(root, hp) {
  const ud = root.userData, v = ud.real, was = ud.hpSeen;
  ud.hpSeen = hp;
  if (hp >= 1) {
    v.repair();
    v.brake = 0;
    if (ud.hoodPivot) ud.hoodPivot.rotation.x = 0;
    return;
  }
  if (hp < was - 0.02 && performance.now() - (v.dentAt || 0) > 250) { // damage without a known direction (bullets, scrapes)
    const b = v.type.box, side = R();
    const p = side < 0.55 ? [(R() - 0.5) * b[3] * 1.3, 0.62, b[2] * 0.93] : side < 0.8 ? [(R() < 0.5 ? b[0] : b[3]) * 0.92, 0.6, (R() - 0.5) * b[5] * 1.4] : [(R() - 0.5) * b[3] * 1.3, 0.66, b[5] * 0.93];
    v.dent(new THREE.Vector3(p[0], p[1] + (R() - 0.5) * 0.25, p[2]), Math.min(0.6, 0.12 + (was - hp) * 1.6));
  }
  if (hp <= 0 && v.burnt < 1) { // blown up
    v.burnt = 1; v.lights = 0; v.brake = 0; v.siren = -1; v.glassGone = true;
    ud.glassBroken = true;
    for (let i = 0; i < 3; i++) dentFrom(v, R() - 0.5, R() - 0.5, 14 + R() * 12);
  }
  if (ud.hoodPivot) ud.hoodPivot.rotation.x = hp <= 0 ? 0.62 : hp < 0.45 ? (0.45 - hp) * 0.75 : 0;
}

/** Bullets on glass: 0 nothing, 1 cracked, 2 the windows fall out. */
export function realGlassHit(root, isGlass) {
  // bullets crack a pane, they never make it vanish: the holes and the blood stay on it (a blast does blow it out)
  if (!isGlass || root.userData.real.glassGone) return 0;
  root.userData.glassHits++;
  return 1;
}

// ---- the player's own car -------------------------------------------------------------------------------------------
/** Live instruments and the inside mirror; made once, moved from car to car. */
export class CarCabin {
  constructor() {
    const c = (this.canvas = document.createElement("canvas"));
    c.width = 1024; c.height = 256;
    this.g = c.getContext("2d");
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.t = 0;
    this.n = 0;
    const geo = new THREE.PlaneGeometry(0.205, 0.046), uv = geo.attributes.uv; // mirrored left-right, a strip of the picture
    for (let i = 0; i < 4; i++) uv.setXY(i, 1 - uv.getX(i), 0.2 + uv.getY(i) * 0.6);
    this.mirror = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    this.mirror.visible = false;
  }
  /** on: the camera is at the driver's eye. */
  enter(root, on, mirrorTex) {
    const v = root?.userData.real;
    if (!v) { this.mirror.visible = false; return; }
    const at = v.type.info?.mirror;
    v.inside = on;
    v.liveScreen = on;
    if (on) v.batch.uniforms.uVLive.value = this.tex;
    this.mirror.visible = !!(on && at && mirrorTex);
    if (this.mirror.visible) {
      if (this.mirror.parent !== root.userData.bodyGroup) root.userData.bodyGroup.add(this.mirror);
      this.mirror.position.set(0, at[0], at[1]);
      this.mirror.rotation.x = at[2];
      if (this.mirror.material.map !== mirrorTex) { this.mirror.material.map = mirrorTex; this.mirror.material.needsUpdate = true; }
    }
  }
  draw(delta, s) {
    this.t -= delta;
    if (this.t > 0) return;
    this.t = 0.07;
    const d = new Date(), clock = s.clock || String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    drawCluster(this.g, 0, 0, 512, 256, { ...s, clock });
    if (this.n++ % 8 === 0) drawScreen(this.g, 512, 0, 512, 256, { time: clock, title: s.street || "SAGARPUR", map: s.map || null });
    this.tex.needsUpdate = true;
  }
  dispose() { this.tex.dispose(); this.mirror.geometry.dispose(); this.mirror.material.dispose(); }
}

/** Seats a character rig (figure from VehicleFactory.makeDriver) in a real car. */
export function seatDriver(grp, type) {
  const s = REAL_SEAT[type];
  if (!grp || !s) return grp;
  grp.position.set(s.x, s.y, s.z);
  grp.scale.setScalar(s.s);
  applySeatPose(grp.userData.rig, 0, 0, s);
  return grp;
}
