import * as THREE from "three";
import { getFlashGeometry, makeFlashMaterial } from "./MuzzleFX";
import { buildWeaponMesh, setWeaponOptic, setWeaponSilencer, WEAPON_DEFS } from "./WeaponDefs";
import { Piece } from "../engine/HumanBatch";
import { evalReload, applyReloadParts, resetReloadParts, dropPart, dropBrass, ReloadFX } from "./ReloadAnim";

// First-person weapon view model: the gun + both forearms drawn in front of the camera.
// Hip fire holds the gun low on the right; holding RMB brings the CURRENT sight to the eye:
//   iron  = the gun's own rear + front sights
//   dot   = holographic red dot on the rail
//   scope = the model rises to the eye, then a full scope overlay takes over
// The sight line, grips and muzzle come from the weapon model itself (WeaponDefs info), so every gun lines up.
// All guns are built up front and share geometry with the weapon templates: equipping never uploads anything mid-game.

const MAT = {
  skin: new THREE.MeshStandardMaterial({ color: 0xe8b48c, roughness: 0.7, metalness: 0 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x1f7a8c, roughness: 0.85, metalness: 0 }),
  cuff: new THREE.MeshStandardMaterial({ color: 0x175e6b, roughness: 0.9, metalness: 0 }),
  flash: makeFlashMaterial(0xffdd88),
};
const GEO = { box: new THREE.BoxGeometry(1, 1, 1), flash: getFlashGeometry() };
const _wp = new THREE.Vector3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3();
// hands on the gun, in the gun's own axes (x right, y up, z back): palm direction frame and where the wrist sits from the grip
const HANDS = {
  R: { rot: new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -0.2, 0.98), new THREE.Vector3(0, -0.98, -0.2)), wrist: [0.004, -0.040, 0.084], shoulder: [0.17, -0.27, 0.06], elbow: [0.45, -1, 0.1], curl: 0.86 },
  L: { rot: new THREE.Matrix4().makeRotationY(-0.62).multiply(new THREE.Matrix4().makeRotationZ(-0.25)).multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))), wrist: [-0.056, -0.040, 0.070], shoulder: [-0.17, -0.27, 0.04], elbow: [-0.7, -1, 0], curl: 0.62 },
  P: { rot: new THREE.Matrix4().makeRotationY(-0.35).multiply(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -0.2, 0.98), new THREE.Vector3(0, -0.98, -0.2))), wrist: [-0.052, -0.044, 0.070], shoulder: [-0.17, -0.27, 0.04], elbow: [-0.6, -1, 0], curl: 0.8 }, // two hands on a pistol
};
const _hm = new THREE.Matrix4();

function part(geo, mat, sx, sy, sz, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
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
    this.optic = "iron";
    for (const id of Object.keys(WEAPON_DEFS)) if (WEAPON_DEFS[id].isGun) this._build(id);
    this._buildOverlay();
  }

  /** Use the player's own sleeves and hands instead of the simple block arms. */
  setOwner(human) {
    if (!human) return;
    this.hands = { R: new Piece(human, "rArm"), L: new Piece(human, "lArm") };
    for (const k in this.hands) {
      const p = this.hands[k];
      p.cast = false;
      p.end = new Float64Array(16);
      p.zb = new Float64Array(3);
      this.root.add(p.node);
    }
    for (const id in this.models) for (const k in this.models[id].arms) for (const c of this.models[id].arms[k].a.children) c.visible = false;
  }

  _placeHands(m, on) {
    for (const k in this.hands) {
      const p = this.hands[k], H = k === "R" ? HANDS.R : m.info.twoHandPistol ? HANDS.P : HANDS.L;
      p.node.visible = on;
      if (!on) continue;
      const a = m.arms[k].a;
      _hm.multiplyMatrices(a.matrixWorld, H.rot);
      const e = p.end;
      for (let i = 0; i < 12; i++) e[i] = _hm.elements[i];
      _w.set(H.wrist[0], H.wrist[1], H.wrist[2]).applyMatrix4(a.matrixWorld);
      _v.set(H.shoulder[0], H.shoulder[1], H.shoulder[2]).applyMatrix4(this.root.matrixWorld);
      _h.set(H.elbow[0], H.elbow[1], H.elbow[2]).transformDirection(this.root.matrixWorld);
      p.reach(_v.x, _v.y, _v.z, _w.x, _w.y, _w.z, _h.x, _h.y, _h.z);
      const l = 1 / (Math.hypot(p.z[0], p.z[1], p.z[2]) || 1);
      for (let i = 0; i < 3; i++) p.zb[i] = p.z[i] * l * 0.45 + e[8 + i] * 0.55; // the forearm turns half the way with the hand
      p.g[0] = p.g[1] = H.curl;
    }
  }

  _build(id) {
    const { group, info } = buildWeaponMesh(id);
    if (!info) return;
    const holder = new THREE.Group();
    holder.add(group);
    // forearms: hand + wrist + sleeve, reaching back out of the bottom of the screen
    const arms = {};
    const arm = (h, side, pistolSupport, key) => {
      const a = new THREE.Group();
      arms[key] = { a, home: [h[0], h[1], h[2]] };
      a.position.set(h[0], h[1], h[2]);
      a.add(part(GEO.box, MAT.skin, 0.05, 0.062, 0.085, 0, -0.004, 0.0));
      a.add(part(GEO.box, MAT.skin, 0.018, 0.02, 0.05, side * 0.026, 0.012, -0.02)); // thumb
      const fore = new THREE.Group();
      fore.rotation.set(pistolSupport ? 0.75 : 0.55, side * (pistolSupport ? 0.25 : 0.45), 0);
      fore.add(part(GEO.box, MAT.skin, 0.05, 0.05, 0.08, 0, 0, 0.07));
      fore.add(part(GEO.box, MAT.cuff, 0.07, 0.07, 0.03, 0, 0, 0.12));
      fore.add(part(GEO.box, MAT.sleeve, 0.078, 0.078, 0.32, 0, 0, 0.28));
      a.add(fore);
      holder.add(a);
    };
    arm(info.R, -1, false, 'R');
    arm(info.L, info.twoHandPistol ? -0.4 : 1, !!info.twoHandPistol, 'L');
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, info.muzzle[0], info.muzzle[1]);
    holder.add(muzzle);
    const flash = new THREE.Mesh(GEO.flash, MAT.flash);
    flash.visible = false;
    muzzle.add(flash);
    holder.traverse((o) => { o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false; });
    holder.visible = false;
    this.rig.add(holder);
    this.models[id] = { holder, gun: group, muzzle, flash, info, optic: null, arms, sil: false, dropped: false };
  }

  _buildOverlay() {
    if (typeof document === "undefined") return;
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:5;display:none;";
    // dark scope tube with a soft lens edge, then a duplex reticle (thick outer posts, fine centre cross, red dot)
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

  // where the sight line sits for the gun's current optic: { y, rear, eye, kind }
  _sight(m, optic) {
    const I = m.info;
    if (I.builtinScope) return { kind: "scope", y: I.builtinScope.y, rear: I.builtinScope.rear, eye: 0.08 };
    if (optic === "scope" && I.scope) return { kind: "scope", y: I.scope.y, rear: I.scope.rear, eye: 0.08 };
    if (optic === "dot" && I.dot) return { kind: "dot", y: I.dot.y, rear: I.dot.rear, eye: 0.22 };
    if (I.noSights) return { kind: "none", y: I.iron.y, rear: I.iron.rear, eye: I.eye };
    return { kind: "iron", y: I.iron.y, rear: I.iron.rear, eye: I.eye };
  }

  // ctx: { active, weaponId, optic, aiming, dt, dx, dy, moveSpeed, reloadProgress (0..1 or -1), shot, recoil, flash* }
  update(camera, ctx) {
    const dt = Math.min(0.05, ctx.dt || 0.016);
    const m = ctx.active ? this.models[ctx.weaponId] : null;
    this.active = !!m;
    if (!m) {
      ReloadFX.fpActive = false;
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
    const optic = ctx.optic || "iron";
    if (m.optic !== optic) { setWeaponOptic(m.gun, optic); m.optic = optic; }
    // suppressor on / off (J) moves the muzzle out
    const sil = !!ctx.silenced && !!m.info.canSilence;
    if (m.sil !== sil) {
      m.sil = sil;
      setWeaponSilencer(m.gun, sil);
      m.muzzle.position.set(0, m.info.muzzle[0], m.info.muzzle[1] - (sil ? m.info.silencerLen || 0 : 0));
    }
    ReloadFX.fpActive = true;
    this.optic = optic;
    const S = this._sight(m, optic);
    this.sightKind = S.kind;
    const hip = m.info.hip;

    this.ads += ((ctx.aiming ? 1 : 0) - this.ads) * (1 - Math.exp(-(ctx.aiming ? 11 : 9) * dt));
    const a = this.ads * this.ads * (3 - 2 * this.ads); // smoothstep
    // mouse sway lags the view a little, almost none when aimed
    const lag = 1 - a * 0.85;
    this.swayX += (THREE.MathUtils.clamp(-(ctx.dx || 0) * 0.00035, -0.03, 0.03) * lag - this.swayX) * (1 - Math.exp(-10 * dt));
    this.swayY += (THREE.MathUtils.clamp((ctx.dy || 0) * 0.00035, -0.03, 0.03) * lag - this.swayY) * (1 - Math.exp(-10 * dt));
    const spd = ctx.moveSpeed || 0;
    if (spd > 0.4) this.bobPh += dt * (4 + spd * 0.9);
    const bobAmt = Math.min(1, spd / 6) * (1 - a * 0.85);
    this.kick *= Math.exp(-15 * dt);
    if (ctx.shot) this.kick = Math.min(1.2, this.kick + (ctx.recoil || 0.2) * (1 - a * 0.35));

    const adsY = -S.y, adsZ = -S.eye - S.rear;
    let x = hip[0] * (1 - a);
    let y = hip[1] + (adsY - hip[1]) * a;
    let z = hip[2] + (adsZ - hip[2]) * a;
    x += this.swayX + Math.sin(this.bobPh) * 0.009 * bobAmt;
    y += this.swayY + Math.abs(Math.cos(this.bobPh)) * -0.011 * bobAmt;
    z += this.kick * 0.055;
    let rx = this.kick * 0.16 + this.swayY * 1.5, rz = Math.sin(this.bobPh) * 0.02 * bobAmt + (1 - a) * 0.04;
    const ry = this.swayX * 2.2;
    let ro = null;
    if (ctx.reloadProgress >= 0) {
      ro = evalReload(m.info, ctx.reloadProgress, ctx.reloadMissing || 1);
      // the gun tips toward the camera so the magazine well faces the supporting hand
      const r = Math.sin(Math.min(1, ctx.reloadProgress) * Math.PI);
      const k = Math.min(1, r * 1.6);
      y += k * 0.11; z += k * 0.05; rx += k * 0.62; rz += k * 0.3; x += k * (-0.02 - x * 0.7);
    }
    // gun parts + the supporting hand follow the reload script
    if (ro && ro.has) {
      applyReloadParts(m.gun, m.info, ro);
      m.reloadOn = true;
      const L = m.arms.L;
      if (ro.handW > 0) L.a.position.set(ro.hand[0], ro.hand[1], ro.hand[2]);
      if (ro.drop && !m.dropped) {
        m.dropped = true;
        const mg = m.gun.getObjectByName('mag');
        if (mg && m.info.reload.type === 'mag') dropPart(mg, null, [0.2, -0.6, 0.4]);
        const cyl = m.gun.getObjectByName('cyl');
        if (cyl) { cyl.getWorldPosition(_wp); dropBrass(_wp, 6); }
      }
    } else if (m.reloadOn) {
      resetReloadParts(m.gun);
      m.reloadOn = false;
      m.dropped = false;
      const L = m.arms.L;
      L.a.position.set(L.home[0], L.home[1], L.home[2]);
    }
    if (!ro) m.dropped = false;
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
      // seen from the eye the flash sits right in front of the lens: keep it small so it never blinds the view
      if (ctx.flashScale) f.scale.copy(ctx.flashScale).multiplyScalar(this.ads > 0.5 ? 0.38 : 0.55);
      f.rotation.z = ctx.flashRot || 0;
    }
    this.root.updateMatrixWorld(true);
    if (this.hands) this._placeHands(m, !scoped);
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

  // field of view while aiming in first person: scopes magnify, red dot ~1.25x, irons ~1.4x
  adsFov(weaponId, optic) {
    const def = WEAPON_DEFS[weaponId];
    const m = this.models[weaponId];
    if (!def || !m) return null;
    const k = this._sight(m, optic).kind;
    if (k === "scope") return def.scopeFov || 18;
    if (k === "dot") return 56;
    if (k === "none") return def.zoomFov || 54;
    return m.info.twoHandPistol ? 52 : 50;
  }

  // the HUD "+" is replaced by the real sights once they are up
  sightsUp() {
    return this.active && this.current && this.sightKind !== "none" && this.ads > 0.6;
  }

  dispose() {
    this.overlay?.remove();
    this.root.parent?.remove(this.root);
  }
}
