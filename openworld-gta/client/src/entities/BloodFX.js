import * as THREE from "three";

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

export const BloodFX = {
  init(sc) {
    if (scene === sc) return;
    // a new engine (e.g. React StrictMode re-mount) gets a new scene: drop decals that belong to the old one
    splats.length = 0;
    splatIdx = 0;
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

  // wet blood decal on the floor / pavement
  splat(x, y, z, size = 1.0) {
    if (!scene) return;
    let m = splats[splatIdx];
    if (!m) {
      m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, opacity: 1 }));
      m.renderOrder = 2;
      scene.add(m);
      splats[splatIdx] = m;
    }
    splatIdx = (splatIdx + 1) % MAX_SPLATS;
    m.position.set(x, y + 0.035, z);
    m.rotation.y = Math.random() * 6.28;
    m.scale.set(size, 1, size * (0.7 + Math.random() * 0.5));
    m.material.opacity = 0.95;
    m.userData.age = 0;
    m.visible = true;
  },

  // spray a few decals away from a hit
  groundBlood(x, y, z, dir, n = 1, size = 1) {
    const sy = typeof window !== "undefined" && window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, y + 1) : 0;
    for (let i = 0; i < n; i++) {
      const d = 0.4 + Math.random() * 2.2;
      this.splat(x + (dir?.x || 0) * d + (Math.random() - 0.5) * 0.8, sy, z + (dir?.z || 0) * d + (Math.random() - 0.5) * 0.8, size * (0.5 + Math.random() * 0.9));
    }
  },

  update(dt) {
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

  // PUT THE WOUND EXACTLY WHERE THE BULLET LANDED: find the nearest body part, convert the hit point to its space
  woundAt(rig, worldPoint, shotDir, amount = 10) {
    if (!rig || !scene || !worldPoint) return;
    const parts = [
      [rig.head, 0, 0.12, 0], [rig.spine, 0, 0.26, 0], [rig.pelvis, 0, 0, 0],
      [rig.leftArm, 0, -0.14, 0], [rig.rightArm, 0, -0.14, 0], [rig.lElbow, 0, -0.12, 0], [rig.rElbow, 0, -0.12, 0],
      [rig.leftLeg, 0, -0.2, 0], [rig.rightLeg, 0, -0.2, 0], [rig.lKnee, 0, -0.2, 0], [rig.rKnee, 0, -0.2, 0],
    ];
    rig.group.updateMatrixWorld(true);
    let best = null, bd = 1e9;
    const v = new THREE.Vector3();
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
    const list = rig?._wounds;
    if (!list || !list.length) return;
    for (const m of list) m.parent?.remove(m);
    list.length = 0;
  },
};
