// Bullet-hole / crack decals. Pooled quads laid flat on the surface that was actually hit (wall, ground, car body, car glass).
// World decals fade after a while and hide when far away (their chunk may be unloaded); car decals ride along on the car.
import * as THREE from 'three';
import { vehicleOf } from './RealVehicle';

const POOL = 220;
const Z = new THREE.Vector3(0, 0, 1);

function mkTex(kind) {
  const S = 64, fine = kind === 'glass' || kind === 'blood' ? 4 : 1, c = document.createElement('canvas'); // seen from close by: four times as sharp
  c.width = c.height = S * fine;
  const g = c.getContext('2d');
  g.scale(fine, fine);
  const cx = S / 2, cy = S / 2;
  const jag = (r, n, col, w) => {
    g.strokeStyle = col; g.lineWidth = w;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random() * 0.5;
      g.beginPath(); g.moveTo(cx, cy);
      let x = cx, y = cy;
      for (let k = 1; k <= 3; k++) { x += Math.cos(a + (Math.random() - 0.5) * 0.5) * r / 3; y += Math.sin(a + (Math.random() - 0.5) * 0.5) * r / 3; g.lineTo(x, y); }
      g.stroke();
    }
  };
  if (kind === 'blood') { // splatter on a window: a thick middle, thrown drops and runs hanging down from it
    const red = (a) => `rgba(${92 + Math.random() * 50 | 0},${2 + Math.random() * 8 | 0},${4 + Math.random() * 8 | 0},${a})`;
    const dot = (x, y, r, a) => { g.fillStyle = red(a); g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); };
    for (let i = 0; i < 26; i++) { const a = Math.random() * 6.283, r = Math.pow(Math.random(), 1.6) * 13; dot(cx + Math.cos(a) * r, cy - 6 + Math.sin(a) * r, 2 + Math.random() * 4.5, 0.8); }
    for (let i = 0; i < 90; i++) { const a = Math.random() * 6.283, r = 9 + Math.pow(Math.random(), 1.4) * 21; dot(cx + Math.cos(a) * r, cy - 6 + Math.sin(a) * r, 0.4 + Math.random() * 1.5, 0.9); }
    for (let i = 0; i < 6; i++) {
      const x = cx - 13 + Math.random() * 26, y = cy - 4 + Math.random() * 6, len = 8 + Math.random() * 24, w = 1 + Math.random() * 1.6;
      g.strokeStyle = red(0.85); g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 2, Math.min(S - 3, y + len)); g.stroke();
      dot(x, Math.min(S - 3, y + len), w * 0.9, 0.9);
    }
  } else if (kind === 'glass') {
    jag(26, 9, 'rgba(235,245,255,0.95)', 1.4);
    g.strokeStyle = 'rgba(235,245,255,0.8)'; g.lineWidth = 1;
    for (let r = 8; r < 24; r += 8) { g.beginPath(); for (let i = 0; i <= 10; i++) { const a = (i / 10) * 6.283, rr = r + (Math.random() - 0.5) * 3; i ? g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr) : g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.stroke(); }
    g.fillStyle = 'rgba(8,12,18,0.95)'; g.beginPath(); g.arc(cx, cy, 2.2, 0, 6.283); g.fill();
  } else if (kind === 'concrete') {
    const gr = g.createRadialGradient(cx, cy, 1, cx, cy, 20); gr.addColorStop(0, 'rgba(20,18,16,0.9)'); gr.addColorStop(0.45, 'rgba(70,64,58,0.55)'); gr.addColorStop(1, 'rgba(200,195,185,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 20, 0, 6.283); g.fill();
    jag(18, 6, 'rgba(40,36,32,0.55)', 1);
    g.fillStyle = 'rgba(8,8,8,0.95)'; g.beginPath(); g.arc(cx, cy, 2.6, 0, 6.283); g.fill();
  } else if (kind === 'metal') {
    g.fillStyle = 'rgba(210,214,220,0.55)'; g.beginPath(); g.arc(cx, cy, 7, 0, 6.283); g.fill();
    jag(11, 7, 'rgba(230,235,240,0.7)', 1);
    g.fillStyle = 'rgba(10,10,12,0.95)'; g.beginPath(); g.arc(cx, cy, 3, 0, 6.283); g.fill();
  } else { // ground / asphalt: small dark pit with chips
    const gr = g.createRadialGradient(cx, cy, 1, cx, cy, 12); gr.addColorStop(0, 'rgba(10,10,10,0.85)'); gr.addColorStop(1, 'rgba(60,60,60,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, 12, 0, 6.283); g.fill();
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(160,160,160,0.6)'; g.fillRect(cx + (Math.random() - 0.5) * 22, cy + (Math.random() - 0.5) * 22, 1.5, 1.5); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BulletHoles {
  constructor(scene) {
    this.scene = scene;
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.mats = {};
    for (const k of ['glass', 'concrete', 'metal', 'ground', 'blood']) {
      this.mats[k] = new THREE.MeshBasicMaterial({ map: mkTex(k), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true, side: k === 'glass' || k === 'blood' ? THREE.DoubleSide : THREE.FrontSide }); // a window is seen from inside too
    }
    this.mats.gore = this.mats.blood; // the same spatter on paintwork (stays when the windows go)
    this.sizes = { gore: 0.4, glass: 0.26, concrete: 0.3, metal: 0.1, ground: 0.26, blood: 0.5 }; // flat marks: on curved bodywork a big one would stand off the surface
    this.pool = [];
    for (let i = 0; i < POOL; i++) {
      const m = new THREE.Mesh(this.geo, this.mats.concrete);
      m.visible = false; m.frustumCulled = true; m.renderOrder = 5;
      m.userData = { age: 0, car: null };
      scene.add(m);
      this.pool.push(m);
    }
    this.next = 0;
    this._q = new THREE.Quaternion();
    this._v = new THREE.Vector3();
    this._acc = 0;
    this.wait = [];
  }

  // point/normal in world space; parent = a car mesh to ride along with (or null)
  add(point, normal, kind, parent = null, size = 0) {
    if (!point || !normal) return;
    const veh = parent ? vehicleOf(parent) : null, carMesh = parent;
    if (veh) parent = veh.body; // rides on the sprung body, not on the player's car group (which outlives the car)
    const m = this.pool[this.next];
    this.next = (this.next + 1) % POOL;
    if (m.parent !== this.scene) { m.parent?.remove(m); this.scene.add(m); }
    m.material = this.mats[kind] || this.mats.concrete;
    const n = this._v.copy(normal).normalize();
    const wet = kind === 'blood' || kind === 'gore';
    if (wet) { // no random turn: the runs hang downwards
      const x = new THREE.Vector3(0, 1, 0).cross(n);
      if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
      x.normalize();
      this._q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, n.clone().cross(x), n));
    } else {
      this._q.setFromUnitVectors(Z, n);
      this._q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, Math.random() * 6.283));
    }
    const s = (size || this.sizes[kind] || 0.25) * (0.8 + Math.random() * 0.5);
    m.scale.set(s, s, 1);
    const wp = new THREE.Vector3().copy(point).addScaledVector(n, wet ? 0.008 : parent ? 0.006 : 0.012);
    m.renderOrder = wet ? 4 : 5; // the cracks show on top of the blood
    if (parent) {
      parent.updateWorldMatrix(true, false);
      parent.add(m);
      m.position.copy(parent.worldToLocal(wp));
      const pq = new THREE.Quaternion(); parent.getWorldQuaternion(pq);
      m.quaternion.copy(pq.invert().multiply(this._q));
      m.scale.set(s / (parent.scale.x || 1), s / (parent.scale.y || 1), 1);
    } else {
      m.position.copy(wp);
      m.quaternion.copy(this._q);
    }
    m.userData.age = 0; m.userData.car = carMesh; m.userData.veh = veh; m.userData.hp = veh ? veh.repairs : undefined; m.userData.glass = kind === 'glass' || kind === 'blood';
    m.visible = true;
  }

  /** A shot at a wall or an object: its collision box is only roughly its shape, so the mark waits for the real surface. */
  addWall(point, dir, normal, kind) {
    if (this.wait.length < 24 && (dir || normal)) this.wait.push({ p: point.clone(), d: new THREE.Vector3().copy(dir || normal).multiplyScalar(dir ? 1 : -1), kind });
  }

  _flush() {
    for (let k = 0; k < 2 && this.wait.length; k++) {
      const w = this.wait.shift(), hit = this.world?.traceVisible(w.p, w.d, 0.7, 1.6);
      if (hit) this.add(hit.point, hit.normal, w.kind);
    }
  }

  hideGlassOn(car) {
    for (const m of this.pool) if (m.userData.car === car && (m.material === this.mats.glass || m.material === this.mats.blood)) m.visible = false;
  }

  update(dt, playerPos) {
    if (this.wait.length) this._flush();
    for (const m of this.pool) { // another car took the place of this one, it was repaired, burnt out, or its windows fell out
      const u = m.userData, v = u.veh; if (!m.visible || !v) continue;
      if (vehicleOf(u.car) !== v || (u.glass && v.glassGone) || (u.hp !== undefined && v.repairs !== u.hp)) m.visible = false;
    }
    this._acc += dt;
    if (this._acc < 0.5) return;
    const step = this._acc; this._acc = 0;
    for (const m of this.pool) {
      if (!m.visible) continue;
      const u = m.userData;
      u.age += step;
      if (u.car) { if (!u.car.parent || !u.car.visible) m.visible = false; continue; } // car gone / respawned: drop its marks
      if (u.age > 240) { m.visible = false; continue; }
      if (playerPos && (Math.abs(m.position.x - playerPos.x) > 230 || Math.abs(m.position.z - playerPos.z) > 230)) m.visible = false; // chunk unloaded
    }
  }
}
