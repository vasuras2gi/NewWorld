import * as THREE from "three";
import { buildWeaponMesh, WEAPON_DEFS } from "./WeaponDefs";

// First-person weapon view model: the gun + both forearms drawn in front of the camera.
// Hip fire holds the gun low on the right; holding RMB brings the sights to the eye:
//   iron  = rear notch + front post (pistol / SMG / shotgun bead)
//   dot   = holographic red-dot (assault rifle)
//   scope = the model rises to the eye, then a full scope overlay takes over (sniper / railgun)
// Every mesh is built up front (and shares geometry with the weapon templates) so equipping never uploads anything mid-game.

// y = sight line height in the weapon's own space, rear = z of the rear sight / eyepiece, eye = eye-to-rear distance in ADS,
// hip = hip-fire offset of the weapon origin from the eye, R/L = where the hands grip, fov = ADS field of view in first person
const SIGHTS = {
  pistol:       { kind: "iron",  y: 0.101, rear: 0.03,  eye: 0.36, hip: [0.17, -0.17, -0.42], R: [0, -0.04, 0.03], L: [-0.01, -0.06, 0.02], fov: 52 },
  smg:          { kind: "iron",  y: 0.124, rear: 0.06,  eye: 0.17, hip: [0.15, -0.16, -0.3],  R: [0, -0.03, 0.02], L: [0, 0.0, -0.2], fov: 54 },
  shotgun:      { kind: "iron",  y: 0.101, rear: 0.0,   eye: 0.16, hip: [0.15, -0.16, -0.26], R: [0, -0.02, 0.08], L: [0, -0.015, -0.28], fov: 56 },
  rifle:        { kind: "dot",   y: 0.176, rear: -0.07, eye: 0.27, hip: [0.15, -0.17, -0.26], R: [0, -0.03, 0.04], L: [0, 0.01, -0.3], fov: 46 },
  sniper:       { kind: "scope", y: 0.135, rear: 0.04,  eye: 0.09, hip: [0.15, -0.17, -0.24], R: [0, -0.04, 0.05], L: [0, 0.0, -0.32], fov: 11 },
  railgun:      { kind: "scope", y: 0.15,  rear: 0.04,  eye: 0.09, hip: [0.15, -0.17, -0.24], R: [0, -0.04, 0.05], L: [0, 0.0, -0.32], fov: 11 },
  plasma:       { kind: "none",  y: 0.12,  rear: 0.0,   eye: 0.3,  hip: [0.15, -0.16, -0.28], R: [0, -0.04, 0.0], L: [0, 0.0, -0.3], fov: 50 },
  minigun:      { kind: "none",  y: 0.16,  rear: 0.0,   eye: 0.42, hip: [0.16, -0.2, -0.3],   R: [0, -0.05, 0.1], L: [0, -0.05, -0.15], fov: 60 },
  rpg:          { kind: "none",  y: 0.16,  rear: 0.0,   eye: 0.3,  hip: [0.17, -0.17, -0.2],  R: [0, -0.06, 0.04], L: [0, -0.06, -0.14], fov: 50 },
  grenade:      { kind: "none",  y: 0.14,  rear: 0.0,   eye: 0.3,  hip: [0.15, -0.17, -0.26], R: [0, -0.07, 0.0], L: [0, 0.0, -0.3], fov: 52 },
  flamethrower: { kind: "none",  y: 0.14,  rear: 0.0,   eye: 0.3,  hip: [0.16, -0.18, -0.24], R: [0, -0.04, 0.0], L: [0, -0.04, -0.3], fov: 62 },
};

const MAT = {
  sight: new THREE.MeshStandardMaterial({ color: 0x15191f, roughness: 0.5, metalness: 0.7 }),
  dotW: new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }),
  bead: new THREE.MeshBasicMaterial({ color: 0xfde68a, toneMapped: false }),
  red: new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false }),
  flash: new THREE.MeshBasicMaterial({ color: 0xffdd55, toneMapped: false }),
  glass: new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.12, depthWrite: false }),
  skin: new THREE.MeshStandardMaterial({ color: 0xe8b48c, roughness: 0.7, metalness: 0 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x1f7a8c, roughness: 0.85, metalness: 0 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.8, metalness: 0.05 }),
};
const GEO = { box: new THREE.BoxGeometry(1, 1, 1), circle: new THREE.CircleGeometry(1, 12), flash: new THREE.OctahedronGeometry(0.14, 0) };

function part(geo, mat, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function addSights(g, id) {
  const box = (mat, sx, sy, sz, x, y, z) => g.add(part(GEO.box, mat, sx, sy, sz, x, y, z));
  const dot = (mat, r, x, y, z) => { const c = part(GEO.circle, mat, r, r, 1, x, y, z); g.add(c); return c; };
  if (id === "pistol") {
    // rear notch (two ears) + front post, classic 3-dot
    box(MAT.sight, 0.016, 0.018, 0.012, -0.015, 0.094, 0.03);
    box(MAT.sight, 0.016, 0.018, 0.012, 0.015, 0.094, 0.03);
    box(MAT.sight, 0.006, 0.016, 0.01, 0, 0.093, -0.175);
    dot(MAT.dotW, 0.0016, -0.0135, 0.098, 0.0239);
    dot(MAT.dotW, 0.0016, 0.0135, 0.098, 0.0239);
    dot(MAT.dotW, 0.0016, 0, 0.097, -0.1699);
  } else if (id === "smg") {
    // rear aperture ring (four bars around a hole) + hooded front post
    box(MAT.sight, 0.03, 0.006, 0.01, 0, 0.134, 0.06);
    box(MAT.sight, 0.03, 0.006, 0.01, 0, 0.112, 0.06);
    box(MAT.sight, 0.006, 0.028, 0.01, -0.012, 0.123, 0.06);
    box(MAT.sight, 0.006, 0.028, 0.01, 0.012, 0.123, 0.06);
    box(MAT.sight, 0.012, 0.028, 0.012, 0, 0.108, 0.06);
    box(MAT.sight, 0.005, 0.028, 0.008, 0, 0.112, -0.3);
    box(MAT.sight, 0.026, 0.004, 0.02, 0, 0.132, -0.3);
    box(MAT.sight, 0.004, 0.03, 0.02, -0.012, 0.118, -0.3);
    box(MAT.sight, 0.004, 0.03, 0.02, 0.012, 0.118, -0.3);
  } else if (id === "shotgun") {
    // rib groove on the receiver + brass bead at the muzzle
    box(MAT.sight, 0.012, 0.02, 0.05, -0.012, 0.09, 0.0);
    box(MAT.sight, 0.012, 0.02, 0.05, 0.012, 0.09, 0.0);
    box(MAT.sight, 0.006, 0.01, 0.42, 0, 0.096, -0.33);
    const b = part(GEO.box, MAT.bead, 0.007, 0.007, 0.007, 0, 0.1015, -0.585);
    g.add(b);
  } else if (id === "rifle") {
    // holographic sight on the rail: base, hood, window frame, faint glass, red dot
    box(MAT.sight, 0.05, 0.016, 0.09, 0, 0.14, -0.06);
    box(MAT.sight, 0.006, 0.05, 0.07, -0.028, 0.172, -0.065);
    box(MAT.sight, 0.006, 0.05, 0.07, 0.028, 0.172, -0.065);
    box(MAT.sight, 0.062, 0.006, 0.07, 0, 0.2, -0.065);
    const gl = part(GEO.box, MAT.glass, 0.05, 0.044, 0.002, 0, 0.175, -0.07);
    g.add(gl);
    dot(MAT.red, 0.0009, 0, 0.176, -0.072);
  }
}

export class FPViewModel {
  constructor(scene) {
    this.root = new THREE.Group();
    this.root.name = "fp_viewmodel";
    this.root.visible = false;
    this.root.frustumCulled = false;
    scene.add(this.root);
    this.rig = new THREE.Group(); // animated offset (pose, sway, bob, recoil)
    this.root.add(this.rig);
    this.models = {};
    this.current = null;
    this.ads = 0;
    this.kick = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.bobPh = 0;
    this.scoped = false;
    this.active = false;
    for (const id of Object.keys(SIGHTS)) this._build(id);
    this._buildOverlay();
  }

  _build(id) {
    if (!WEAPON_DEFS[id]) return;
    const S = SIGHTS[id];
    const holder = new THREE.Group();
    const { group, muzzleZ } = buildWeaponMesh(id);
    holder.add(group);
    addSights(holder, id);
    // forearms: sleeve + glove, reaching back out of the bottom of the screen
    const arm = (h, side) => {
      const a = new THREE.Group();
      a.position.set(h[0], h[1], h[2]);
      a.add(part(GEO.box, MAT.skin, 0.05, 0.065, 0.085, 0, -0.005, 0.0));
      const fore = new THREE.Group();
      fore.rotation.set(0.55, side * 0.45, 0);
      fore.add(part(GEO.box, MAT.skin, 0.052, 0.052, 0.08, 0, 0, 0.07));
      fore.add(part(GEO.box, MAT.sleeve, 0.075, 0.075, 0.32, 0, 0, 0.25));
      a.add(fore);
      holder.add(a);
    };
    arm(S.R, -1);
    arm(S.L, id === "pistol" ? -0.4 : 1);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, id === "rpg" ? 0.09 : 0.06, muzzleZ);
    holder.add(muzzle);
    const flash = new THREE.Mesh(GEO.flash, MAT.flash);
    flash.visible = false;
    muzzle.add(flash);
    holder.traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; });
    holder.visible = false;
    this.rig.add(holder);
    this.models[id] = { holder, muzzle, flash, S };
  }

  _buildOverlay() {
    if (typeof document === "undefined") return;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:5;display:none;";
    // dark body of the scope tube with a soft lens edge, then a duplex reticle with a small center gap
    el.innerHTML = `
      <div style="position:absolute;inset:0;background:radial-gradient(circle at 50% 50%, rgba(0,0,0,0) 0, rgba(0,0,0,0) 34vmin, rgba(0,0,0,0.35) 39vmin, rgba(0,0,0,0.8) 41.2vmin, #000 42.5vmin);"></div>
      <div style="position:absolute;left:50%;top:50%;width:6px;height:25.2vmin;transform:translate(-50%,-129%);background:#000;"></div>
      <div style="position:absolute;left:50%;top:50%;width:84vmin;height:2px;transform:translate(-50%,-50%);background:linear-gradient(90deg,#000 0,#000 30%,rgba(0,0,0,.9) 30%,rgba(0,0,0,.9) 48.6%,transparent 48.6%,transparent 51.4%,rgba(0,0,0,.9) 51.4%,rgba(0,0,0,.9) 70%,#000 70%);"></div>
      <div style="position:absolute;left:50%;top:50%;width:2px;height:84vmin;transform:translate(-50%,-50%);background:linear-gradient(180deg,#000 0,#000 30%,rgba(0,0,0,.9) 30%,rgba(0,0,0,.9) 48.6%,transparent 48.6%,transparent 51.4%,rgba(0,0,0,.9) 51.4%,rgba(0,0,0,.9) 70%,#000 70%);"></div>
      <div style="position:absolute;left:50%;top:50%;width:25.2vmin;height:6px;transform:translate(-129%,-50%);background:#000;"></div>
      <div style="position:absolute;left:50%;top:50%;width:25.2vmin;height:6px;transform:translate(29%,-50%);background:#000;"></div>
      <div style="position:absolute;left:50%;top:50%;width:6px;height:25.2vmin;transform:translate(-50%,29%);background:#000;"></div>
      <div style="position:absolute;left:50%;top:50%;width:4px;height:4px;border-radius:50%;transform:translate(-50%,-50%);background:#ff2a2a;box-shadow:0 0 4px #ff2a2a;"></div>`;
    document.body.appendChild(el);
    this.overlay = el;
  }

  // ctx: { active, weaponId, aiming, dt, dx, dy, moveSpeed, reloadProgress (0..1 or -1), flashVisible, flashScale, flashRot, flashMat }
  update(camera, ctx) {
    const dt = Math.min(0.05, ctx.dt || 0.016);
    const m = ctx.active ? this.models[ctx.weaponId] : null;
    this.active = !!m;
    if (!m) {
      if (this.root.visible) this.root.visible = false;
      if (this.current) { this.current.holder.visible = false; this.current = null; }
      this._setScoped(false);
      this.ads = 0;
      return;
    }
    if (this.current !== m) {
      if (this.current) this.current.holder.visible = false;
      m.holder.visible = true;
      this.current = m;
      this.ads = 0;
      this.kick = 0;
    }
    const S = m.S;
    this.ads += ((ctx.aiming ? 1 : 0) - this.ads) * (1 - Math.exp(-(ctx.aiming ? 11 : 9) * dt));
    const a = this.ads * this.ads * (3 - 2 * this.ads); // smoothstep
    // mouse sway lags the view a little (heavier guns lag more), almost none when aimed
    const lag = 1 - a * 0.85;
    this.swayX += (THREE.MathUtils.clamp(-(ctx.dx || 0) * 0.00035, -0.03, 0.03) * lag - this.swayX) * (1 - Math.exp(-10 * dt));
    this.swayY += (THREE.MathUtils.clamp((ctx.dy || 0) * 0.00035, -0.03, 0.03) * lag - this.swayY) * (1 - Math.exp(-10 * dt));
    const spd = ctx.moveSpeed || 0;
    if (spd > 0.4) this.bobPh += dt * (4 + spd * 0.9);
    const bobAmt = Math.min(1, spd / 6) * (1 - a * 0.85);
    this.kick *= Math.exp(-15 * dt);
    if (ctx.shot) this.kick = Math.min(1.2, this.kick + (ctx.recoil || 0.2) * (1 - a * 0.35));

    const adsX = 0, adsY = -S.y, adsZ = -S.eye - S.rear;
    let x = S.hip[0] + (adsX - S.hip[0]) * a;
    let y = S.hip[1] + (adsY - S.hip[1]) * a;
    let z = S.hip[2] + (adsZ - S.hip[2]) * a;
    x += this.swayX + Math.sin(this.bobPh) * 0.009 * bobAmt;
    y += this.swayY + Math.abs(Math.cos(this.bobPh)) * -0.011 * bobAmt;
    z += this.kick * 0.055;
    let rx = this.kick * 0.16 + this.swayY * 1.5, ry = this.swayX * 2.2, rz = Math.sin(this.bobPh) * 0.02 * bobAmt + (1 - a) * 0.04;
    if (ctx.reloadProgress >= 0) {
      const r = Math.sin(Math.min(1, ctx.reloadProgress) * Math.PI);
      y -= r * 0.12; rx -= r * 0.5; rz += r * 0.55; x += r * 0.03;
    }
    this.rig.position.set(x, y, z);
    this.rig.rotation.set(rx, ry, rz);

    this.root.position.copy(camera.position);
    this.root.quaternion.copy(camera.quaternion);
    this.root.visible = true;

    const scoped = S.kind === "scope" && this.ads > 0.86;
    this._setScoped(scoped);
    m.holder.visible = !scoped;

    // the view model's own muzzle flash mirrors the player's (same material, colour and size)
    const f = m.flash;
    f.visible = !!ctx.flashVisible && !scoped;
    if (f.visible) {
      if (ctx.flashMat) f.material = ctx.flashMat;
      if (ctx.flashScale) f.scale.copy(ctx.flashScale);
      f.rotation.z = ctx.flashRot || 0;
    }
    this.root.updateMatrixWorld(true);
  }

  _setScoped(on) {
    if (this.scoped === on) return;
    this.scoped = on;
    if (this.overlay) this.overlay.style.display = on ? "block" : "none";
  }

  // where shots / tracers / muzzle particles start in first person
  getMuzzleWorldPosition(target) {
    if (!this.active || !this.current) return null;
    return this.current.muzzle.getWorldPosition(target);
  }

  // field of view while aiming in first person (null = engine default)
  adsFov(weaponId) {
    return SIGHTS[weaponId]?.fov ?? null;
  }

  // the HUD "+" is replaced by the real sights once they are up
  sightsUp() {
    return this.active && this.current && this.current.S.kind !== "none" && this.ads > 0.6;
  }

  dispose() {
    this.overlay?.remove();
    this.root.parent?.remove(this.root);
  }
}
