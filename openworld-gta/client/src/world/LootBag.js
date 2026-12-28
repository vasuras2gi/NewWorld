// =====================================================================================
//  LootBag - the side bag the player wears and everything that goes into it.
//  [\] puts it on or takes it off. stash() acts out picking money up with the left hand
//  (the right keeps the gun) and pushing it into the bag, one wad at a time.
// =====================================================================================
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { reachTo, ARM } from "../animation/Reach";
import { leftHand, makeItem } from "./StoreLife";

export const BAG_KEY = "Backslash";
const REACH = 0.3, CARRY = 0.36, DROP = 0.14, TOGGLE = 0.7;
const BAG_AT = new THREE.Vector3(-0.14, -0.015, 0.128), BAG_YAW = -0.85; // back of the left hip, in the spine's frame
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _t = new THREE.Vector3(), _e = new THREE.Vector3(), _u = new THREE.Vector3(), _f = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const ELBOW = new THREE.Vector3(-1, -0.35, 0.5); // out to the left and a little back, in the spine's frame
const sm = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };

// the left arm onto a point with the elbow held out to the side, so it never flies up behind the back
function armTo(root, mid, target, w) {
  if (w <= 0.01) return;
  root.parent.updateWorldMatrix(true, false);
  _t.copy(target); root.parent.worldToLocal(_t).sub(root.position);
  const len = _t.length(), [l1, l2] = ARM;
  if (len < 0.05) return;
  const D = THREE.MathUtils.clamp(len, Math.abs(l1 - l2) + 0.05, (l1 + l2) * 0.992);
  _t.multiplyScalar(1 / len);
  _e.copy(ELBOW).addScaledVector(_t, -ELBOW.dot(_t)).normalize();
  const a = Math.acos(THREE.MathUtils.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1));
  _u.copy(_t).multiplyScalar(Math.cos(a)).addScaledVector(_e, Math.sin(a)); // upper arm
  _f.copy(_t).multiplyScalar(D).addScaledVector(_u, -l1).normalize(); // forearm
  const flex = Math.acos(THREE.MathUtils.clamp(_u.dot(_f), -1, 1));
  _y.copy(_u).negate();
  _z.copy(_u).multiplyScalar(_u.dot(_f)).sub(_f).normalize(); // the elbow hinge folds towards -z
  _x.crossVectors(_y, _z);
  root.quaternion.slerp(_q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)), w);
  mid.rotation.set(mid.rotation.x + (flex - mid.rotation.x) * w, mid.rotation.y * (1 - w), mid.rotation.z * (1 - w));
}

function leatherTexture(base) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = base;
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2600; i++) { // grain
    const v = Math.random() < 0.5 ? "0,0,0" : "255,235,200";
    g.fillStyle = `rgba(${v},${0.04 + Math.random() * 0.09})`;
    g.beginPath(); g.arc(Math.random() * 128, Math.random() * 128, 0.6 + Math.random() * 1.5, 0, 6.3); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// a flat strap laid along the body: width across it, lifted slightly off the clothes
function ribbon(points, width, thick) {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal"), N = 72, pos = [], uv = [], idx = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i <= N; i++) {
    curve.getPointAt(i / N, p); curve.getTangentAt(i / N, t);
    out.set(p.x, p.y - Math.max(-0.1, Math.min(0.37, p.y)), p.z).normalize(); // away from the middle of the body
    side.crossVectors(t, out).normalize().multiplyScalar(width / 2);
    for (const [s, h] of [[-1, 1], [1, 1], [1, 0], [-1, 0]]) {
      pos.push(p.x + side.x * s + out.x * thick * h, p.y + side.y * s + out.y * thick * h, p.z + side.z * s + out.z * thick * h);
      uv.push(s * 0.5 + 0.5, (i / N) * 8);
    }
    if (i === N) continue;
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k, b = i * 4 + ((k + 1) % 4);
      idx.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, curve };
}

export class LootBag {
  constructor(hooks) {
    this.hooks = hooks;
    this.worn = localStorage.getItem("lootBag") === "1";
    this.group = null;
    this.job = null;
    this.act = null; // putting it on / taking it off
    this.fill = 0;
    this.pulse = 0;
    this.onKey = (e) => {
      if (e.code !== BAG_KEY || e.repeat || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
      e.preventDefault();
      this.toggle();
    };
    window.addEventListener("keydown", this.onKey);
    window.__BAG__ = this;
  }

  destroy() {
    window.removeEventListener("keydown", this.onKey);
    this.group?.parent?.remove(this.group);
    if (window.__BAG__ === this) delete window.__BAG__;
  }

  get busy() { return !!this.job; }

  build(rig) {
    const g = (this.group = new THREE.Group());
    const leather = new THREE.MeshStandardMaterial({ map: leatherTexture("#6a4526"), roughness: 0.6, metalness: 0.05 });
    const dark = new THREE.MeshStandardMaterial({ map: leatherTexture("#3d2716"), roughness: 0.55, metalness: 0.05 });
    const webbing = new THREE.MeshStandardMaterial({ map: leatherTexture("#2a1d12"), roughness: 0.7, side: THREE.DoubleSide });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc39a4e, roughness: 0.32, metalness: 0.85 });
    const bag = (this.bag = new THREE.Group());
    bag.position.copy(BAG_AT);
    bag.rotation.y = BAG_YAW;
    const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    this.body = add(bag, new RoundedBoxGeometry(0.27, 0.205, 0.092, 4, 0.036), leather);
    const front = (this.front = new THREE.Group()); // everything on the outer face moves out as the bag fills
    bag.add(front);
    add(front, new RoundedBoxGeometry(0.282, 0.128, 0.026, 3, 0.012), dark, 0, 0.043, 0.042); // the flap
    add(front, new RoundedBoxGeometry(0.2, 0.07, 0.018, 2, 0.008), leather, 0, -0.055, 0.047); // outer pocket
    for (const x of [-0.072, 0.072]) {
      add(front, new THREE.BoxGeometry(0.022, 0.085, 0.006), webbing, x, -0.005, 0.059);
      add(front, new THREE.TorusGeometry(0.015, 0.0035, 6, 4), brass, x, -0.03, 0.064).rotation.z = Math.PI / 4;
    }
    for (const x of [-0.128, 0.128]) add(bag, new THREE.TorusGeometry(0.02, 0.0045, 6, 14), brass, x, 0.108, 0).rotation.y = Math.PI / 2; // strap rings
    g.add(bag);
    bag.updateMatrix();
    const ring = (x) => new THREE.Vector3(x, 0.118, 0).applyMatrix4(bag.matrix);
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    // from the front ring, across the chest, over the right shoulder and down the back
    const { geo, curve } = ribbon([ring(-0.128), v(-0.17, 0.14, -0.088), v(-0.085, 0.2, -0.158), v(0.01, 0.285, -0.188), v(0.085, 0.375, -0.176), v(0.122, 0.458, -0.105), v(0.127, 0.478, 0.0), v(0.115, 0.445, 0.085), v(0.06, 0.345, 0.128), v(-0.025, 0.23, 0.127), v(-0.085, 0.14, 0.14), ring(0.128)], 0.038, 0.008);
    add(g, geo, webbing);
    const at = curve.getPointAt(0.27), buckle = add(g, new THREE.TorusGeometry(0.026, 0.0055, 6, 4), brass, at.x, at.y, at.z - 0.01);
    buckle.rotation.z = Math.PI / 4;
    this.shoulder = v(0.09, 0.39, -0.14);
    g.visible = this.worn;
    rig.spine.add(g);
  }

  toggle() {
    if (this.job) return;
    this.worn = !this.worn;
    localStorage.setItem("lootBag", this.worn ? "1" : "0");
    this.act = { t: 0 };
    this.hooks.toast?.(this.worn ? "BAG PEHAN LIYA  [ \\ ]" : "BAG RAKH DIYA  [ \\ ]");
  }

  /**
   * items: [{ pos, mesh?, done() }]   stand: where to stand   face: what to look at
   * onDone() after the last one; onCancel(items not taken) if the player walks away
   */
  stash(items, { stand, face, onDone, onCancel, owner } = {}) {
    if (this.job || !items.length || !this.group) return false;
    if (!this.worn) { this.worn = true; localStorage.setItem("lootBag", "1"); }
    this.act = null;
    this.group.visible = true;
    const P = this.hooks.player.mesh.position;
    this.job = { items: items.slice(), stand: stand || null, from: P.clone(), face: face || null, onDone, onCancel, owner, i: 0, t: 0, age: 0, phase: "reach", target: new THREE.Vector3() };
    return true;
  }

  cancel(silent = false) {
    const J = this.job;
    if (!J) return;
    this.job = null;
    let next = J.i;
    if (J.phase !== "reach" && J.items[next]) this.deposit(J.items[next++]); // already in the hand: it goes in
    if (!silent) J.onCancel?.(J.items.slice(next));
  }

  deposit(it) {
    it.mesh?.parent?.remove(it.mesh);
    this.fill = Math.min(1, this.fill + 0.14);
    this.pulse = 1;
    it.done?.();
  }

  update(dt) {
    const H = this.hooks, P = H.player, rig = P?.rig;
    if (!rig?.spine) return;
    if (!this.group) this.build(rig);
    if (this.act) { // a hand goes to the strap; the bag appears or goes while it is there
      const a = this.act;
      a.t += dt;
      const w = sm(a.t / 0.28) * (1 - sm((a.t - 0.45) / 0.25));
      if (a.t > 0.34) this.group.visible = this.worn;
      reachTo(rig.leftArm, rig.lElbow, rig.spine.localToWorld(_a.copy(this.shoulder)), ARM[0], ARM[1], 1, w);
      if (a.t >= TOGGLE) { this.act = null; this.group.visible = this.worn; }
    }
    if (this.pulse > 0) this.pulse = Math.max(0, this.pulse - dt * 4);
    if (this.bag) { // fuller with every wad
      const k = 1 + this.fill * 0.35 + Math.sin(this.pulse * Math.PI) * 0.18;
      this.body.scale.z = k;
      this.front.position.z = (k - 1) * 0.046;
      if (!this.worn) this.fill = 0;
    }
    if (this.job) this.run(dt);
  }

  run(dt) {
    const J = this.job, H = this.hooks, P = H.player, rig = P.rig, it = J.items[J.i];
    J.age += dt;
    J.t += dt;
    const moving = ["KeyW", "KeyA", "KeyS", "KeyD"].some((k) => H.input.isPressed(k));
    if (H.getMode() !== "foot" || (moving && J.age > 0.25)) { this.cancel(); return; }
    if (J.stand) { // the player is walked up to it and held there
      const k = sm(J.age / 0.35);
      P.mesh.position.x = J.from.x + (J.stand.x - J.from.x) * k;
      P.mesh.position.z = J.from.z + (J.stand.z - J.from.z) * k;
    }
    const look = J.face || it.pos;
    P.mesh.rotation.y = Math.atan2(-(look.x - P.mesh.position.x), -(look.z - P.mesh.position.z));
    const hand = leftHand(rig);
    // bend towards what is being picked up, deeper for something low
    const bend = J.phase === "reach" ? sm(J.t / REACH) : J.phase === "carry" ? 1 - sm(J.t / (CARRY * 0.7)) : 0;
    const low = Math.max(0, Math.min(1, (P.mesh.position.y + 1.05 - it.pos.y) / 0.45));
    rig.spine.rotation.x -= bend * (0.28 + low * 0.5);
    rig.head.rotation.x -= 0.2 + bend * 0.15;
    rig.spine.updateWorldMatrix(true, false);
    const mouth = this.bag.localToWorld(_c.set(0, 0.125, 0.01));
    let w = 1;
    if (J.phase === "reach") {
      if (J.i === 0) { w = sm(J.t / REACH); J.target.copy(it.pos); } // the first reach starts from wherever the arm is
      else J.target.lerpVectors(mouth, it.pos, sm(J.t / REACH));
    } else if (J.phase === "carry") {
      const k = sm(J.t / CARRY);
      J.target.lerpVectors(it.pos, mouth, k);
      J.target.y += Math.sin(k * Math.PI) * 0.1;
    } else J.target.copy(mouth);
    armTo(rig.leftArm, rig.lElbow, J.target, w);
    if (J.phase !== "reach" && it.mesh) {
      hand.getWorldPosition(_b);
      it.mesh.position.copy(_b);
      it.mesh.scale.setScalar(J.phase === "drop" ? 1 - sm(J.t / DROP) * 0.8 : 1);
    }
    if (J.phase === "reach" && J.t >= REACH) {
      J.phase = "carry"; J.t = 0;
      if (!it.mesh) { it.mesh = makeItem("cash"); it.mesh.position.copy(it.pos); this.scene(rig).add(it.mesh); }
    } else if (J.phase === "carry" && J.t >= CARRY) { J.phase = "drop"; J.t = 0; }
    else if (J.phase === "drop" && J.t >= DROP) {
      this.deposit(it);
      J.i++; J.t = 0; J.phase = "reach";
      if (J.i >= J.items.length) { this.job = null; J.onDone?.(); }
    }
  }

  // the world, from the player's own body up
  scene(rig) {
    let o = rig.group;
    while (o.parent) o = o.parent;
    return o;
  }
}
