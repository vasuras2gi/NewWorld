import * as THREE from "three";
import { CoverSystem } from "../physics/CoverSystem";

// Persistent blood: ground splatters + wound stains painted on living characters.
let scene = null;
let splatTex = null;
const splats = [];
let splatIdx = 0;
const MAX_SPLATS = 90;
let splatGeo = null;
let woundGeo = null;
let dripGeo = null;
let woundPlane = null; // shared quad for every wound decal (no per-hit geometry upload)
const woundMats = [];
// blood on walls / vehicles: a pooled ring of decals (world space on buildings, parented to the car on vehicles)
const wallDecals = [];
let wallIdx = 0;
const MAX_WALL = 80;
const _q = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();

function makeTex() {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.clearRect(0, 0, S, S);
  const grd = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S * 0.36);
  grd.addColorStop(0, "rgba(96,4,4,0.95)");
  grd.addColorStop(0.7, "rgba(120,6,6,0.85)");
  grd.addColorStop(1, "rgba(120,6,6,0)");
  g.fillStyle = grd;
  g.beginPath();
  // jagged irregular blob
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    const r = S * (0.2 + Math.random() * 0.2);
    const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  for (let i = 0; i < 26; i++) { // satellite droplets and streaks
    const a = Math.random() * Math.PI * 2, d = S * (0.28 + Math.random() * 0.2);
    g.fillStyle = `rgba(${90 + Math.random() * 40},4,4,${0.55 + Math.random() * 0.4})`;
    g.beginPath();
    g.ellipse(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1.5 + Math.random() * 4, 1 + Math.random() * 2.5, a, 0, 6.3);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const _Y = new THREE.Vector3(0, 1, 0), _up = new THREE.Vector3(), _qy = new THREE.Quaternion();
export const BloodFX = {
  init(sc) {
    if (scene === sc) return;
    // a new engine (e.g. React StrictMode re-mount) gets a new scene: drop decals that belong to the old one
    splats.length = 0;
    splatIdx = 0;
    wallDecals.length = 0;
    wallIdx = 0;
    this._wallMats = null;
    this._warm = false;
    this._wt = null;
    scene = sc;
    splatTex = makeTex();
    splatGeo = new THREE.PlaneGeometry(1, 1);
    splatGeo.rotateX(-Math.PI / 2);
    woundGeo = new THREE.SphereGeometry(1, 7, 5);
    dripGeo = new THREE.BoxGeometry(0.018, 1, 0.012);
    woundPlane = new THREE.PlaneGeometry(1, 1);
    woundMats.length = 0;
    [0x5a0505, 0x7a0a0a, 0x8f0f0f].forEach((c) => woundMats.push(new THREE.MeshStandardMaterial({ color: c, roughness: 0.35, metalness: 0.0, emissive: 0x1a0000 })));
  },

  // Build every lazily-created asset up front (3 canvas textures, all splat meshes + materials, wound decal materials)
  // and park one mesh of each kind in the scene, so the GPU warm-up pass compiles / uploads them before the first kill.
  prewarm() {
    if (!scene || this._warm) return;
    this._warm = true;
    const mats = this._woundTex();
    this._warmMeshes = mats.map((mt) => {
      const m = new THREE.Mesh(woundPlane, mt);
      m.scale.setScalar(0.01);
      m.position.set(0, -50, 0);
      m.visible = false;
      scene.add(m);
      return m;
    });
    for (let i = 0; i < MAX_SPLATS; i++) {
      this.splat(0, -50, 0, 0.01);
      splats[i].visible = false;
    }
    splatIdx = 0;
  },

  // Lays a flat stain on what is really drawn at (x,z): height into out.y, tilt of the ground there into quat. r = its half size.
  layFlat(x, y, z, r, yaw, out, quat) {
    const sf = window.__SURFACE_HEIGHT__, rn = window.__DRAWN_TOP__;
    const at = (px, pz) => { const s = sf ? sf(px, pz, y + 0.4) : y; const h = Math.abs(s - y) > 0.8 ? y : s; return rn ? rn(px, pz, h) : h; };
    const c = rn ? rn(x, z, y) : y;
    // a kerb is a step, not a slope: only sides that agree with each other tilt the stain
    const slope = (a, b) => (Math.abs(a + b - 2 * c) > 0.06 ? 0 : (a - b) / (2 * r));
    const sx = slope(at(x + r, z), at(x - r, z)), sz = slope(at(x, z + r), at(x, z - r));
    _up.set(-sx, 1, -sz).normalize();
    quat.setFromUnitVectors(_Y, _up).multiply(_qy.setFromAxisAngle(_Y, yaw));
    out.set(x, c, z);
  },

  // wet blood decal on the floor / pavement
  splat(x, y, z, size = 1.0) {
    if (!scene) return;
    let m = splats[splatIdx];
    if (!m) {
      m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5, opacity: 1 }));
      m.renderOrder = 2;
      scene.add(m);
      splats[splatIdx] = m;
    }
    splatIdx = (splatIdx + 1) % MAX_SPLATS;
    this.layFlat(x, y, z, 0.4 * size, Math.random() * 6.28, m.position, m.quaternion);
    m.position.y += 0.02;
    m.scale.set(size, 1, size * (0.7 + Math.random() * 0.5));
    m.material.opacity = 0.95;
    m.userData.age = 0;
    m.visible = true;
  },

  // ---- blood on walls and cars -------------------------------------------------------------
  // `world` = { chunkManager, cars: () => meshes }, set by the engine. A few rays fly out of the wound (biased along the
  // direction the victim was hit, plus a wide fan); whatever solid thing they reach within ~3-4 m gets a spatter / runnel.
  world: null,

  _wallNormal(px, py, pz, hit, out) {
    if (hit.type === "car" && hit.hitCar) {
      const c = hit.hitCar, rot = c.rotation.y, cos = Math.cos(rot), sin = Math.sin(rot);
      const dx = px - c.position.x, dz = pz - c.position.z;
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      const ax = Math.abs(lx) / 1.15, az = Math.abs(lz) / 2.3, ay = Math.abs(py - (c.position.y + 0.8)) / 0.78;
      let nx = 0, ny = 0, nz = 0;
      if (ay > ax && ay > az) ny = Math.sign(py - (c.position.y + 0.8));
      else if (ax > az) nx = Math.sign(lx); else nz = Math.sign(lz);
      // local -> world (inverse of the rotation above)
      out.set(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      return true;
    }
    const cm = this.world && this.world.chunkManager;
    if (!cm) return false;
    let best = 0.09, found = false;
    for (const boxes of cm.getActiveColliders().values()) {
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (px < b.minX - 0.1 || px > b.maxX + 0.1 || pz < b.minZ - 0.1 || pz > b.maxZ + 0.1) continue;
        if (py > b.maxY + 0.1 || (b.minY !== undefined && py < b.minY - 0.1)) continue;
        const dxm = Math.abs(px - b.minX), dxp = Math.abs(px - b.maxX), dzm = Math.abs(pz - b.minZ), dzp = Math.abs(pz - b.maxZ);
        const m = Math.min(dxm, dxp, dzm, dzp);
        if (m < best) {
          best = m; found = true;
          if (m === dxm) out.set(-1, 0, 0); else if (m === dxp) out.set(1, 0, 0); else if (m === dzm) out.set(0, 0, -1); else out.set(0, 0, 1);
        }
      }
    }
    return found;
  },

  _placeWall(px, py, pz, n, hit, size) {
    const mats = this._wallMats || (this._wallMats = this._woundTex().map((m) => m.clone()));
    let m = wallDecals[wallIdx];
    if (!m) {
      m = new THREE.Mesh(woundPlane, mats[0]);
      m.renderOrder = 3;
      scene.add(m);
      wallDecals[wallIdx] = m;
    }
    wallIdx = (wallIdx + 1) % MAX_WALL;
    if (m.parent && m.parent !== scene) m.parent.remove(m);
    if (m.parent !== scene && !hit.hitCar) scene.add(m);
    // 0 = entry/halo, 1 = spatter, 2 = runnel: spray on walls is mostly spatter and runnels
    const r = Math.random();
    m.material = mats[r < 0.15 ? 0 : r < 0.6 ? 1 : 2];
    _q.setFromUnitVectors(_z, n);
    if (hit.hitCar) {
      const car = hit.hitCar;
      car.add(m);
      _o.set(px + n.x * 0.025, py + n.y * 0.025, pz + n.z * 0.025);
      car.worldToLocal(_o);
      m.position.copy(_o);
      // normal into car-local space (the car only rotates about Y)
      _d.copy(n).applyAxisAngle(THREE.Object3D.DEFAULT_UP, -car.rotation.y);
      m.quaternion.setFromUnitVectors(_z, _d);
    } else {
      m.position.set(px + n.x * 0.025, py + n.y * 0.025, pz + n.z * 0.025);
      m.quaternion.copy(_q);
    }
    m.rotateZ(Math.random() * 6.283);
    m.scale.set(size, size * (m.material === mats[2] ? 1.5 : 1), 1);
    m.material.opacity = 1;
    m.userData.age = 0;
    m.visible = true;
  },

  sprayWalls(x, y, z, dir, count = 9) {
    const w = this.world;
    if (!scene || !w || !w.chunkManager) return;
    const cars = w.cars ? w.cars() : [];
    const rays = count > 14 ? 8 : count > 8 ? 5 : 3;
    const reach = count > 14 ? 4.4 : 3.4;
    _o.set(x, y, z);
    const bx = dir && dir.x ? dir.x : 0, bz = dir && dir.z ? dir.z : 0;
    const close = cars.filter((c) => c.visible && (c.position.x - x) ** 2 + (c.position.z - z) ** 2 < (reach + 2.6) ** 2 && Math.abs(c.position.y - y) < 3);
    // one drop is always thrown at a car that stands right there
    let at = null, ad = 3.4 * 3.4;
    for (const c of close) { const d = (c.position.x - x) ** 2 + (c.position.z - z) ** 2; if (d < ad) { ad = d; at = c; } }
    for (let i = at ? -1 : 0; i < rays; i++) {
      // half of the rays follow the hit direction, the rest fan out around the victim
      const along = i % 2 === 0;
      const a = Math.random() * Math.PI * 2;
      _d.set(
        along ? bx + (Math.random() - 0.5) * 1.1 : Math.cos(a),
        (Math.random() - 0.35) * 0.7,
        along ? bz + (Math.random() - 0.5) * 1.1 : Math.sin(a)
      ).normalize();
      if (i < 0) _d.set(at.position.x - x + (Math.random() - 0.5) * 0.8, at.position.y + 0.75 - y, at.position.z - z + (Math.random() - 0.5) * 0.8).normalize();
      const hit = CoverSystem.raycastCover(_o, _d, reach, w.chunkManager, []);
      const wall = hit.hit && hit.type !== "ground" ? hit.dist : reach;
      let onCar = null, car = null, cd = wall;
      for (const c of close) {
        const h = w.carHit?.(c, _o, _d, cd);
        if (h) { onCar = h; car = c; cd = h.point.distanceTo(_o); }
      }
      if (onCar) { w.carMark(onCar, car, 0.2 + (1 - cd / reach) * (0.2 + Math.random() * 0.2)); continue; }
      if (!hit.hit || hit.type === "ground") continue;
      let px = _o.x + _d.x * hit.dist, py = _o.y + _d.y * hit.dist, pz = _o.z + _d.z * hit.dist;
      if (!this._wallNormal(px, py, pz, hit, _n)) continue;
      const near = 1 - hit.dist / reach;                      // closer wall -> heavier spray
      this._placeWall(px, py, pz, _n, hit, 0.35 + near * (0.55 + Math.random() * 0.5));
    }
  },

  // spray a few decals away from a hit
  groundBlood(x, y, z, dir, n = 1, size = 1) {
    const sf = typeof window !== "undefined" ? window.__SURFACE_HEIGHT__ : null;
    for (let i = 0; i < n; i++) {
      const d = 0.4 + Math.random() * 2.2;
      const sx = x + (dir?.x || 0) * d + (Math.random() - 0.5) * 0.8;
      const sz = z + (dir?.z || 0) * d + (Math.random() - 0.5) * 0.8;
      // sample the floor under THIS spot (it used to reuse the victim's spot, so blood sprayed off a kerb or bridge
      // edge hung at the old height) and never accept a surface above the wound itself (roofs, decks)
      let sy = sf ? sf(sx, sz, y + 0.2) : 0;
      if (sy > y - 0.15) sy = sf ? sf(sx, sz, y - 1.0) : 0;
      if (sy > y - 0.15) continue;
      this.splat(sx, sy, sz, size * (0.5 + Math.random() * 0.9));
    }
  },

  // a few decals per frame: hide any that no longer have a surface under / behind them
  _validate() {
    const sf = typeof window !== "undefined" ? window.__SURFACE_HEIGHT__ : null;
    const cm = this.world && this.world.chunkManager;
    if (sf) {
      for (let k = 0; k < 3 && splats.length; k++) {
        const m = splats[(this._vs = ((this._vs || 0) + 1) % splats.length)];
        if (!m || !m.visible || m.position.y < -10) continue;
        const s = sf(m.position.x, m.position.z, m.position.y + 0.6);
        if (m.position.y - s > 0.3) m.visible = false;
      }
    }
    if (cm && wallDecals.length) {
      for (let k = 0; k < 2; k++) {
        const m = wallDecals[(this._vw = ((this._vw || 0) + 1) % wallDecals.length)];
        if (!m || !m.visible || m.parent !== scene) continue;
        const px = m.position.x, py = m.position.y, pz = m.position.z;
        let ok = false;
        for (const boxes of cm.getActiveColliders().values()) {
          for (let i = 0; i < boxes.length && !ok; i++) {
            const b = boxes[i];
            if (px < b.minX - 0.25 || px > b.maxX + 0.25 || pz < b.minZ - 0.25 || pz > b.maxZ + 0.25) continue;
            if (py > b.maxY + 0.25 || (b.minY !== undefined && py < b.minY - 0.25)) continue;
            ok = true;
          }
          if (ok) break;
        }
        if (!ok) { m.visible = false; m.material.opacity = 0; }
      }
    }
  },

  update(dt) {
    this._validate();
    for (let i = 0; i < wallDecals.length; i++) {
      const m = wallDecals[i];
      if (!m || !m.visible) continue;
      m.userData.age += dt;
      if (m.userData.age > 150) {
        m.material.opacity -= dt * 0.1;
        if (m.material.opacity <= 0) { m.visible = false; if (m.parent && m.parent !== scene) m.parent.remove(m); }
      }
    }
    for (let i = 0; i < splats.length; i++) {
      const m = splats[i];
      if (!m || !m.visible) continue;
      m.userData.age += dt;
      if (m.userData.age > 70) {
        m.material.opacity -= dt * 0.15;
        if (m.material.opacity <= 0) m.visible = false;
      }
    }
  },

  // small canvas decals: bullet entry (dark hole + thin wet halo), spatter, and a drip streak
  _woundTex() {
    if (this._wt) return this._wt;
    const mk = (draw) => {
      const S = 64, c = document.createElement("canvas");
      c.width = c.height = S;
      const g = c.getContext("2d");
      draw(g, S);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide });
    };
    const blob = (g, S, r, col) => {
      g.fillStyle = col;
      g.beginPath();
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * 6.283, rr = r * (0.7 + Math.random() * 0.6);
        const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.closePath();
      g.fill();
    };
    this._wt = [
      mk((g, S) => { // entry wound: wet halo + dark hole
        blob(g, S, 13, "rgba(120,8,8,0.55)");
        blob(g, S, 8, "rgba(100,5,5,0.85)");
        g.fillStyle = "rgba(25,0,0,0.98)";
        g.beginPath(); g.arc(S / 2, S / 2, 3.4, 0, 6.283); g.fill();
        for (let k = 0; k < 6; k++) { const a = Math.random() * 6.283, d = 14 + Math.random() * 10; g.fillStyle = "rgba(110,6,6,0.8)"; g.beginPath(); g.arc(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 1 + Math.random() * 1.6, 0, 6.283); g.fill(); }
      }),
      mk((g, S) => { // spatter
        blob(g, S, 9, "rgba(105,5,5,0.8)");
        for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, d = 6 + Math.random() * 20; g.fillStyle = `rgba(${90 + Math.random() * 40},4,4,0.85)`; g.beginPath(); g.ellipse(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 0.8 + Math.random() * 2.4, 0.7 + Math.random() * 1.6, a, 0, 6.283); g.fill(); }
      }),
      mk((g, S) => { // runnel streak running down
        blob(g, S, 7, "rgba(105,5,5,0.85)");
        const gr = g.createLinearGradient(0, S / 2, 0, S);
        gr.addColorStop(0, "rgba(105,5,5,0.9)"); gr.addColorStop(1, "rgba(105,5,5,0)");
        g.fillStyle = gr;
        g.fillRect(S / 2 - 2.2, S / 2, 4.4, S / 2 - 2);
        g.beginPath(); g.arc(S / 2, S - 6, 2.6, 0, 6.283); g.fill();
      }),
    ];
    return this._wt;
  },

  // Real bodies soak the blood into their skin and clothes, and tear open (character shader). The hit test only knows a
  // rough body shape, so the bullet's line itself decides which part it goes through, where it enters and where it leaves.
  _woundHuman(rig, parts, at, dir, amount, source) {
    const l = dir ? Math.hypot(dir.x, dir.y, dir.z) : 0, R = [0.105, 0.165, 0.165, 0.06, 0.06, 0.05, 0.05, 0.09, 0.09, 0.065, 0.065], v = new THREE.Vector3();
    const dx = l ? dir.x / l : 0, dy = l ? dir.y / l : 0, dz = l ? dir.z / l : 0;
    let q = 1e9, best = null, t = 0, r = 0;
    for (let i = 0; i < parts.length; i++) {
      const [p, ox, oy, oz] = parts[i];
      if (!p || !p.visible) continue;
      for (const k of i === 1 ? [0.06, 0.2, 0.34] : i === 0 ? [oy] : i === 2 ? [0] : [oy * 0.4, oy, oy * 1.6]) {
        p.localToWorld(v.set(ox, k, oz)).sub(at);
        const s = v.x * dx + v.y * dy + v.z * dz, m = Math.hypot(v.x - dx * s, v.y - dy * s, v.z - dz * s) / R[i] + Math.abs(s) * 0.25;
        if (m < q) { q = m; best = p; t = s; r = R[i]; }
      }
    }
    if (!best) return;
    const trunk = best === rig.spine || best === rig.pelvis, head = best === rig.head, rifle = source === "rifle" || source === "sniper";
    const power = source === "shotgun" ? 1.15 : rifle ? 1 : source === "pistol" ? 0.65 : 0, max = trunk ? 0.115 : head ? 0.075 : 0.05, size = Math.min(0.1, 0.045 + amount * 0.0009);
    const hit = (s, dmg, rad) => rig.human.wound(best, best.worldToLocal(v.set(at.x + dx * s, at.y + dy * s, at.z + dz * s)), rad, dmg, max);
    hit(power ? t - r - 0.03 : 0, amount * power, size);
    if (rifle && (trunk || head)) hit(t + r + 0.03, amount * 0.8, size * 1.25); // out at the other side
    (rig._wounds || (rig._wounds = [])).length || rig._wounds.push({});
  },

  // PUT THE WOUND EXACTLY WHERE THE BULLET LANDED: find the nearest body part, convert the hit point to its space
  // source: what hit him; a rifle or shotgun tears flesh open much sooner than a pistol, and rifles go through
  woundAt(rig, worldPoint, shotDir, amount = 10, source = "") {
    if (!rig || !scene || !worldPoint) return;
    const parts = [
      [rig.head, 0, 0.12, 0], [rig.spine, 0, 0.26, 0], [rig.pelvis, 0, 0, 0],
      [rig.leftArm, 0, -0.14, 0], [rig.rightArm, 0, -0.14, 0], [rig.lElbow, 0, -0.12, 0], [rig.rElbow, 0, -0.12, 0],
      [rig.leftLeg, 0, -0.2, 0], [rig.rightLeg, 0, -0.2, 0], [rig.lKnee, 0, -0.2, 0], [rig.rKnee, 0, -0.2, 0],
    ];
    rig.group.updateMatrixWorld(true);
    let best = null, bd = 1e9;
    const v = new THREE.Vector3();
    if (rig.human) return this._woundHuman(rig, parts, worldPoint, shotDir, amount, source);
    for (const [p, ox, oy, oz] of parts) {
      if (!p) continue;
      v.set(ox, oy, oz);
      p.localToWorld(v);
      const d = v.distanceToSquared(worldPoint);
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return;
    const list = rig._wounds || (rig._wounds = []);
    if (list.length >= 14) { const old = list.shift(); old.parent?.remove(old); }
    const mats = this._woundTex();
    const kind = amount > 30 ? 1 : (Math.random() < 0.3 ? 2 : 0);
    const size = Math.min(0.13, 0.04 + amount * 0.0013) * (kind === 2 ? 1.4 : 1);
    const m = new THREE.Mesh(woundPlane || (woundPlane = new THREE.PlaneGeometry(1, 1)), mats[kind]);
    m.scale.set(size, size, 1);
    const lp = best.worldToLocal(worldPoint.clone());
    m.position.copy(lp);
    // face the shooter: plane normal = direction back toward where the bullet came from
    const n = new THREE.Vector3(-(shotDir?.x || 0), -(shotDir?.y || 0), -(shotDir?.z || 1));
    best.updateWorldMatrix(true, false);
    const q = new THREE.Quaternion();
    best.getWorldQuaternion(q);
    n.applyQuaternion(q.invert()).normalize();
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    if (kind === 2) { // streak must run downward in world space
      const upL = new THREE.Vector3(0, 1, 0).applyQuaternion(q); // q is already the inverse bone rotation
      const yAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion);
      const ang = Math.atan2(n.dot(new THREE.Vector3().crossVectors(yAxis, upL)), yAxis.dot(upL));
      m.rotateZ(ang);
    } else m.rotateZ(Math.random() * 6.28);
    best.add(m);
    list.push(m);
  },

  // fallback when there is no exact impact point (melee, explosions): small spatter near a limb
  wound(rig, zone = "torso", amount = 10) {
    if (!rig || !scene) return;
    const part = zone === "head" ? rig.head : zone === "torso" || zone === "chest" ? rig.spine : zone === "arm" ? rig.rightArm : rig.rightLeg;
    if (!part) return;
    const wp = new THREE.Vector3(0.05 * (Math.random() - 0.5), zone === "head" ? 0.12 : zone === "torso" ? 0.2 : -0.18, -0.12);
    part.updateWorldMatrix(true, false);
    part.localToWorld(wp);
    this.woundAt(rig, wp, { x: 0, y: 0, z: 1 }, amount * 0.6);
  },

  clear(rig) {
    rig?.human?.clearWounds();
    const list = rig?._wounds;
    if (!list || !list.length) return;
    for (const m of list) m.parent?.remove?.(m);
    list.length = 0;
  },
};
