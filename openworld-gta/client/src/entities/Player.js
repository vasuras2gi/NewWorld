import { duckAvoids, duckDepth, isDucking, stumble } from "../engine/MeleeBalance";
import { feetOn } from "../animation/Locomotion";
import { makeFlashMaterial, getFlashGeometry } from "./MuzzleFX";
import { seatSpec, applySeatPose, applyBikePose, REAL_RIDE } from './SeatPose';
import * as THREE from "three";
import { CharacterFactory } from "./CharacterFactory";
import { WEAPON_DEFS, WEAPON_SLOTS, buildWeaponMesh, setWeaponOptic, setWeaponSilencer, weaponFamily, weaponInfo } from "./WeaponDefs";
import { evalReload, applyReloadParts, resetReloadParts, dropPart, dropBrass, updateDrops, setDropScene, ReloadFX } from "./ReloadAnim";
import { solveArm, IKOut } from "./ArmIK";

const _flyPivot = new THREE.Vector3();
const _flyPivotRot = new THREE.Vector3();
const WEAPON_KEYS = ["Digit1","Digit2","Digit3","Digit4","Digit5","Digit6","Digit7","Digit8","Digit9","Digit0","Minus","Equal"];
import { SwordTrail } from "./SwordTrail";
import { twoHandIK, bladeOffGround } from "./TwoHandIK";
import { CoverSystem } from "../physics/CoverSystem";
import { AnimationController } from "../animation/AnimationController";
import { rootAt } from "../animation/Mocap";
import { FIGHT_STYLES, SWORD_STYLES } from "../animation/FightStyles";
import { animLibrary } from "../animation/AnimationClips";
import { getTerrainHeight } from "../world/Terrain";
import { Parkour } from "./Parkour";
import { CoverMove } from "./Cover";

const ONE_HAND = new Set(["pistol", "smg", ...(weaponFamily("pistol") || [])]);

const getWalkSurfaceY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

const _rhT = new THREE.Vector3(), _lt = new THREE.Vector3();
const _qs = new THREE.Quaternion(), _qg = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _eg = new THREE.Euler();

// [magazine size, reload seconds]
const MAG_SPECS = {
  pistol: [12, 2.1], glock: [17, 2.0], smg: [30, 2.5], rifle: [30, 2.9], shotgun: [6, 2.6], sniper: [5, 3.5],
  rpg: [1, 3.3], flamethrower: [120, 2.6], minigun: [150, 3.6], grenade: [1, 1.3], plasma: [25, 2.7], railgun: [4, 3.0],
  mauser: [10, 2.5], revolver: [6, 3.6], ak47: [30, 3.1], scar: [30, 2.9], tommy: [50, 3.5],
};

const _root = [0, 0];
const ROLL_T = 0.8; // seconds a dive roll carries the body

export class Player {
  constructor(scene) {
    this.scene = scene;
    this.mesh = new THREE.Group();
    this.mesh.rotation.order = "YXZ";
    this.heading = 0;
    this.walkSpeed = 5.8;
    this.strafeSpeed = 4.6;
    this.sprintSpeed = 10.8;
    this.turnV = 0; // how fast the body is turning (rad/s)
    this.crouchSpeed = 3.2;

    this.vy = 0;
    this.parkour = new Parkour(this);
    this.cover = new CoverMove(this);
    this.isGrounded = true;
    this.airTime = 0;
    this.isCrouching = false;
    this.inCover = false;
    this.coverData = null;
    this.mag = {};
    this.reloadT = 0;
    this.reloadDur = 1;
    this.isPeeking = false;
    this.coverApproach = false; // running up to the wall
    this.coverSlamT = 0; // shoulders hit the wall
    this.coverPeekBlend = 0;
    this.blindT = 0; // blind fire over / around the cover

    // Momentum Locomotion & Combat Roll
    this.vx = 0;
    this.vz = 0;
    this.rollTimer = 0;
    this.rollCooldown = 0;
    this.rollDirX = 0;
    this.rollDirZ = -1;
    this.bodyLeanX = 0;
    this.bodyBankZ = 0;
    this.peekLean = 0; // -1 (left) .. +1 (right): Q / E peek, set by the engine

    // 8-Weapon Arsenal State
    this.activeWeapon = "fists";
    this.inventory = { fists: Infinity, katana: Infinity, broadsword: Infinity };
    this.weaponMeshes = {};
    this.recoil = 0;
    this.pumpTimer = 0;
    this.boltTimer = 0;
    this.aimBlend = 0;
    this.flashTimer = 0;

    // Cheat Power Flags
    this.infiniteAmmo = false;
    this.superJump = false;
    this.superSpeed = false;
    this.superPunch = false;
    // martial-art style for bare hands (cheat codes KUNGFU / MUAYTHAI / BOXING / KARATE / FREESTYLE)
    this.fightStyle = "freestyle";
    try {
      const fs = localStorage.getItem("ow_fight_style");
      if (fs && FIGHT_STYLES[fs]) this.fightStyle = fs;
    } catch { /* ignore */ }
    this.gesture = null; // { id, t, dur } while a respect / taunt / flourish plays
    this.gestureFace = null;
    this.flyMode = false;
    this.flyUnlocked = false;
    this.flyState = "none"; // charge | climb | cruise
    this.flyTimer = 0;
    this.flyBlend = 0;
    this.flySpeedRatio = 0;
    this.flyVel = new THREE.Vector3();
    this.flyPitch = 0;
    this.flyBank = 0;
    this.flyYawPrev = 0;
    this.lastSpaceTap = -10;
    this._prevSpaceFly = false;
    this._prevCFly = false;
    this.onFlightEvent = null; // (type, pos, power) => void  (set by GameEngine for VFX)

    // Input-Buffered Arkham Free-Flow Combat
    this.comboCount = 0;
    this.comboResetTimer = 0;
    this.attackTrackTimer = 0;
    this.lockedTarget = null;
    this.intentX = 0;
    this.intentZ = 0;
    this.intentT = 0;
    this.parryT = 0;
    this.hitStun = 0;
    this.duckCooldown = 0;
    this.critNext = false;
    this.lungeBurst = 0;
    this.chainStep = 0;
    this.lastMove = "";
    this.chainTimer = 0;
    this.comboSeed = 0;
    this.sinceFin = 0; // blows landed since the last finisher
    this.combo = null; // string being played: { kind, style, s, i }
    this.lastStr = { L: -1, H: -1 };
    this.lastOf = {};
    this.blowInfo = { hold: false, launch: false };
    this.sprintingNow = false;
    this.guardT = 0; // blade up: a fight is on, or was a moment ago
    this.demo = null; // the new style shows itself: { list, i, t }
    this.moveName = "";
    this.lungeGap = 1.08;
    this.rush = null; // running up to an enemy before the blow
    this.rushed = false;
    this.activeStrike = null;
    this.queuedAttack = null;
    this.fallbackGetTargets = null;
    this.fallbackOnMeleeImpact = null;
    this.prevKeys = {};

    this.buildMesh();
    setDropScene(scene);
    this.silenced = {};
    this.onReloadSound = null;
    this.anim = new AnimationController(this.rig);
    this.trail = new SwordTrail(this.scene);
    this._tb = new THREE.Vector3();
    this._tt = new THREE.Vector3();
    this.equipWeapon("fists");
    this.mesh.visible = false;
    this.scene.add(this.mesh);
  }

  ensureWeaponMesh(weaponId) {
    if (weaponId === "fists" || !WEAPON_DEFS[weaponId]) return null;
    if (this.weaponMeshes[weaponId]) return this.weaponMeshes[weaponId];

    const { group, muzzleZ, muzzleY } = buildWeaponMesh(weaponId);
    group.visible = false;
    group.userData.muzzleZ = muzzleZ;
    group.userData.muzzleY = muzzleY;
    setWeaponOptic(group, this.getOptic(weaponId));
    // the grip sits in the palm (info.R is where the firing hand wraps the gun), not the model origin
    const inf = weaponInfo(weaponId);
    if (inf?.R) group.position.set(-inf.R[0], -inf.R[1], -inf.R[2]);
    group.userData.hold = inf?.R ? [inf.R[0], inf.R[1], inf.R[2]] : [0, 0, 0];
    this.gunSocket.add(group);
    this.weaponMeshes[weaponId] = group;
    return group;
  }

  buildMesh() {
    this.rig = CharacterFactory.createHumanoid({
      role: "player",
      shirtColor: 0x1f7a8c,
      pantsColor: 0x1b2028,
      skinColor: 0xf1c29b,
      hairColor: 0x1a1412,
      hasGlasses: true,
    });

    this.rigGroup = this.rig.group;
    this.mesh.add(this.rigGroup);

    this.gunSocket = new THREE.Group();
    this.gunSocket.rotation.x = -Math.PI / 2;

    WEAPON_SLOTS.forEach((id) => {
      if (id !== "fists") this.ensureWeaponMesh(id);
    });

    this.muzzleTip = new THREE.Object3D();
    this.muzzleTip.position.set(0, 0.06, -0.5);

    this.muzzleFlashMat = makeFlashMaterial(0xffdd88);
    this.muzzleFlash = new THREE.Mesh(getFlashGeometry(), this.muzzleFlashMat);
    this.muzzleFlash.renderOrder = 6;
    this.muzzleFlash.visible = false;

    this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 11);
    this.gunSocket.add(this.muzzleTip, this.muzzleFlash);
    // the light lives in the scene root, always "visible" (intensity 0 when idle): if it sat under the gun it would
    // vanish whenever the gun is holstered / the player gets in a car, changing the scene's point-light count and
    // forcing every material in the game to recompile (a multi-frame freeze on the next shot)
    this.muzzleLight.position.set(0, -60, 0);
    if (this.scene) this.scene.add(this.muzzleLight);
    else this.gunSocket.add(this.muzzleLight);
    this.rig.rHandSocket.add(this.gunSocket);
  }

  justPressed(input, code) {
    const down = input.isPressed(code);
    const wasDown = !!this.prevKeys[code];
    this.prevKeys[code] = down;
    return down && !wasDown;
  }

  // a punch / kick only reaches someone roughly at your own level: feet within ~1.25 m
  // (no more hitting a man on the street from three metres up in a jump)
  meleeHeightOk(t, up = 1.25, down = 1.3) {
    if (!t || !t.pos || t.pos.y === undefined) return true;
    const dy = this.mesh.position.y - t.pos.y;
    return dy <= up && dy >= -down;
  }

  // ---------------------------------------------------------------- GESTURES
  // , respect (salute / bow)   . taunt   ' flourish - bare hands only, standing still. Each style has its own
  // set (FIGHT_STYLES[style].gestures); walking, jumping, attacking or being hit ends it with a short fade.
  startGesture(slot) {
    const wd = this.getActiveWeaponDef();
    if (wd.isGun || wd.isSword || !this.isGrounded || this.rollTimer > 0 || this.inCover || this.activeStrike || this.flyBlend > 0.1 || this.isCrouching) return false;
    if (this.anim.isActionPlaying() || this.anim.isImpactPlaying() || Math.hypot(this.vx, this.vz) > 1.6) return false;
    const st = FIGHT_STYLES[this.fightStyle] || FIGHT_STYLES.freestyle;
    const id = st.gestures && st.gestures[slot];
    const clip = id && animLibrary.getClip(id);
    if (!clip || clip.id !== id) return false;
    this.anim.playAction(id);
    this.gesture = { id, t: 0, dur: clip.duration, slot };
    // square up to the nearest opponent within 12 m
    this.gestureFace = null;
    const list = this.fallbackGetTargets ? this.resolveTargetList(this.fallbackGetTargets) : [];
    let bd = 12, bx = 0, bz = 0;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!t || !t.pos || t.type === "corpse" || t.type === "driven") continue;
      if (t.ref && (t.ref.dead || (t.ref.hp !== undefined && t.ref.hp <= 0))) continue;
      const dx = t.pos.x - this.mesh.position.x, dz = t.pos.z - this.mesh.position.z, d = Math.hypot(dx, dz);
      if (d < bd) { bd = d; bx = dx; bz = dz; }
    }
    if (bd < 12) this.gestureFace = Math.atan2(-bx, -bz);
    return true;
  }

  cancelGesture(fast = false) {
    if (!this.gesture) return;
    if (this.anim.layers.action.playing && this.anim.layers.action.id === this.gesture.id) this.anim.cancelAction(fast ? 0.08 : 0.22);
    this.gesture = null;
    this.gestureFace = null;
  }

  updateGesture(delta, input) {
    const g = this.gesture;
    if (!g) return;
    g.t += delta;
    const walk = input.isPressed("KeyW") || input.isPressed("KeyA") || input.isPressed("KeyS") || input.isPressed("KeyD") ||
      input.isPressed("ArrowUp") || input.isPressed("ArrowDown") || input.isPressed("ArrowLeft") || input.isPressed("ArrowRight");
    if (g.t >= g.dur || !this.anim.layers.action.playing || this.anim.layers.action.id !== g.id) { this.gesture = null; this.gestureFace = null; return; }
    if (walk || input.isPressed("Space") || !this.isGrounded || this.activeStrike || this.rollTimer > 0 || this.inCover || this.flyBlend > 0.1) this.cancelGesture(false);
  }

  /** fists: the martial art; sword in hand: the blade's own set of moves */
  moveSet() {
    const wd = this.getActiveWeaponDef();
    if (wd.isSword) return SWORD_STYLES[this.activeWeapon] || SWORD_STYLES.katana;
    return FIGHT_STYLES[this.fightStyle] || FIGHT_STYLES.freestyle;
  }

  /** a new martial art: bare hands, its stance, and its signature moves thrown into the air (any key or click cuts them short) */
  setFightStyle(id, show = true) {
    const st = FIGHT_STYLES[id];
    if (!st) return false;
    this.fightStyle = id;
    try { localStorage.setItem("ow_fight_style", id); } catch { /* ignore */ }
    this.chainStep = 0;
    this.lastMove = "";
    this.combo = null;
    this.queuedAttack = null;
    this.lastStr = { L: -1, H: -1 };
    this.cancelGesture(true);
    if (this.activeWeapon !== "fists") this.equipWeapon("fists");
    this.demo = show ? { list: st.demo, i: 0, t: 0.12 } : null;
    this.guardT = 6; // the new stance is there to be seen for a while
    return true;
  }

  updateDemo(delta, input) {
    const d = this.demo;
    if (!d) return;
    const busy = input.isPressed("KeyW") || input.isPressed("KeyA") || input.isPressed("KeyS") || input.isPressed("KeyD") || input.isPressed("Space") ||
      input.isMouseDown(0) || input.isMouseDown(2);
    if (busy || !this.isGrounded || this.rollTimer > 0 || this.inCover || this.isCrouching || this.flyBlend > 0.1 || this.activeWeapon !== "fists" || this.anim.isImpactPlaying()) { this.demo = null; return; }
    if ((d.t -= delta) > 0) return;
    const clip = d.i < d.list.length && animLibrary.getClip(d.list[d.i++]);
    if (!clip) { this.demo = null; return; }
    this.anim.foe = null;
    this.anim.playAction(clip.id);
    this.moveName = clip.name;
    this.chainTimer = 1.9;
    const h = clip.hits;
    d.t = d.i < d.list.length ? (clip.free ? clip.free * clip.duration : Math.max(clip.duration * 0.62, h ? clip.duration * h[h.length - 1].t + 0.2 : 0)) : clip.duration;
  }

  // ---------------------------------------------------------------- AIR MOVES
  // flying kick: pick the enemy ahead (can be well below you), then home in on his chest
  startFlyingKick(camYaw, targetsOrFn, onMeleeImpact) {
    const wd = this.getActiveWeaponDef();
    if (wd.isGun || wd.isSword || this.flyBlend > 0.1) return false;
    const targets = this.resolveTargetList(targetsOrFn);
    const p = this.mesh.position;
    const hasI = this.intentT > 0;
    const fx = hasI ? this.intentX : -Math.sin(camYaw), fz = hasI ? this.intentZ : -Math.cos(camYaw);
    let best = null, bs = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!t || !t.pos || t.type === "corpse" || t.type === "driven") continue;
      if (t.ref && (t.ref.dead || (t.ref.hp !== undefined && t.ref.hp <= 0))) continue;
      const dx = t.pos.x - p.x, dz = t.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d < 1.2 || d > 10.5) continue;
      const dy = t.pos.y - p.y;
      if (dy > 1.5 || dy < -7.5) continue;
      const dot = (dx * fx + dz * fz) / d;
      if (dot < 0.3) continue;
      const sc = d - dot * 4;
      if (sc < bs) { bs = sc; best = t; }
    }
    if (!best) return false;
    const d3 = Math.hypot(best.pos.x - p.x, best.pos.y - p.y, best.pos.z - p.z);
    const T = THREE.MathUtils.clamp(d3 / 14, 0.26, 0.75);
    const id = this.moveSet().fly || "kick_flying", clip = animLibrary.getClip(id);
    // target slots come from a reused pool: keep our own copy (pos is the live position vector)
    const tgt = { ...best };
    const hitT = clip.hits ? clip.hits[clip.hits.length - 1].t : 0.6;
    if (clip.dense) this.anim.sampleClip(clip, hitT, this.anim.layerPose);
    this.airMove = { type: "kick", t: 0, T, hip: clip.dense ? this.anim.layerPose.pelvisY : 0.85, gap: clip.hits?.[clip.hits.length - 1].gap || 0.95, target: tgt, cb: onMeleeImpact || this.fallbackOnMeleeImpact };
    this.activeStrike = null;
    this.queuedAttack = null;
    this.lockedTarget = tgt;
    // the foot (or knee) is out when he gets there
    const reachT = clip.duration * hitT;
    this.anim.foe = clip.dense ? best.ref?.rig || null : null;
    this.anim.playAction(clip.id, { speed: THREE.MathUtils.clamp(reachT / T, 0.5, 2) });
    this.lastMove = clip.id;
    this.moveName = clip.name;
    return true;
  }

  updateAirMove(delta, input, camYaw, cJust, shiftJust) {
    const m = this.airMove;
    const p = this.mesh.position;
    if (!m) {
      if (this.isGrounded || this.flyBlend > 0.1 || this.rollTimer > 0) return;
      // C in the air: ground slam (dive and shockwave on landing)
      if (cJust && this.airTime > 0.12) {
        this.airMove = { type: "slam", y0: p.y };
        this.vy = Math.min(this.vy, -15);
        this.vx *= 0.25;
        this.vz *= 0.25;
        this.activeStrike = null;
        this.anim.playAction("slam_dive");
        return;
      }
      // Shift in the air: one dash per jump, toward the stick / camera
      if (shiftJust && !this.airDashUsed && this.airTime > 0.06) {
        const hasI = this.intentT > 0;
        let dx = hasI ? this.intentX : -Math.sin(camYaw), dz = hasI ? this.intentZ : -Math.cos(camYaw);
        const l = Math.hypot(dx, dz) || 1;
        dx /= l; dz /= l;
        this.airDashUsed = true;
        this.airMove = { type: "dash", t: 0 };
        this.vx = dx * 17;
        this.vz = dz * 17;
        this.vy = 0.6;
        this.heading = Math.atan2(-dx, -dz);
        this.activeStrike = null;
        this.anim.playAction("air_dash");
      }
      return;
    }
    m.t += delta;
    if (m.type === "dash") {
      if (m.t > 0.26) {
        this.vx *= 0.5;
        this.vz *= 0.5;
        this.airMove = null;
      }
      return;
    }
    if (m.type !== "kick") return;
    const t = m.target;
    const gone = !t || !t.pos || (t.ref && (t.ref.dead || (t.ref.hp !== undefined && t.ref.hp <= 0)));
    if (gone || m.t > m.T + 0.35) {
      // whiffed: carry a little momentum and fall
      this.vx *= 0.4;
      this.vz *= 0.4;
      this.airMove = null;
      return;
    }
    // the foot (as high as his own hips at that moment) meets the chest exactly when the leg is out
    const dx = t.pos.x - p.x, dz = t.pos.z - p.z, h = Math.hypot(dx, dz) || 0.01;
    const left = Math.max(0, h - m.gap), dy = t.pos.y + Math.max(0.08, 1.1 - m.hip) - p.y, tl = Math.max(0.03, m.T - m.t);
    const k = Math.min(1, 22 / Math.max(0.01, Math.hypot(left, dy) / tl)) / tl;
    this.vx = (dx / h) * left * k;
    this.vz = (dz / h) * left * k;
    this.vy = dy * k;
    this.heading = Math.atan2(-dx, -dz);
    if ((m.t > m.T - 0.03 && left < 0.3) || (m.t >= m.T && left < 0.8)) {
      this.blowInfo.hold = false;
      this.blowInfo.launch = true;
      const dir = new THREE.Vector3(dx / h, 0.28, dz / h).normalize();
      this.comboCount++;
      this.comboResetTimer = 3.2;
      const dmg = 72 * (this.superPunch ? 3.5 : 1) * (1 + Math.min(this.comboCount, 20) * 0.035);
      if (m.cb) m.cb(t, dmg, dir, 28 * (this.superPunch ? 2.4 : 1), "torso", "impact_heavy_launch", true, 0.12);
      // bounce off him
      this.vx = (-dx / h) * 3;
      this.vz = (-dz / h) * 3;
      this.vy = 3.4;
      this.airMove = null;
    }
  }

  isRolling() {
    return this.rollTimer > 0.08;
  }

  startCombatRoll(input, camYaw) {
    this.inCover = false;
    this.coverData = null;
    this.isCrouching = false;
    this.activeStrike = null;
    this.queuedAttack = null;
    this.rush = null;
    this.rollTimer = ROLL_T;
    this.rollCooldown = 1.0;

    let mf =
      (input.isPressed("KeyW") || input.isPressed("ArrowUp") ? 1 : 0) -
      (input.isPressed("KeyS") || input.isPressed("ArrowDown") ? 1 : 0);
    let mr =
      (input.isPressed("KeyD") || input.isPressed("ArrowRight") ? 1 : 0) -
      (input.isPressed("KeyA") || input.isPressed("ArrowLeft") ? 1 : 0);
    if (mf === 0 && mr === 0) mf = 1;
    const len = Math.hypot(mf, mr) || 1;
    const fwdX = -Math.sin(camYaw);
    const fwdZ = -Math.cos(camYaw);
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);
    this.rollDirX = fwdX * (mf / len) + rightX * (mr / len);
    this.rollDirZ = fwdZ * (mf / len) + rightZ * (mr / len);
    this.heading = Math.atan2(-this.rollDirX, -this.rollDirZ);
    this.mesh.rotation.y = this.heading;
    this.anim.playAction("combat_roll");
  }

  addWeapon(weaponId, ammo) {
    const def = WEAPON_DEFS[weaponId];
    if (!def) return;
    const grant =
      Number.isFinite(ammo) && ammo > 0 ? ammo : def.ammoPerPickup || 30;
    if (!Number.isFinite(this.inventory[weaponId]))
      this.inventory[weaponId] = 0;
    this.inventory[weaponId] += grant;
    this.equipWeapon(weaponId);
  }

  addAllWeapons() {
    WEAPON_SLOTS.forEach((id) => {
      if (id === "fists") return;
      const def = WEAPON_DEFS[id];
      const grant = (def?.ammoPerPickup || 40) * 3;
      const cur = Number.isFinite(this.inventory[id]) ? this.inventory[id] : 0;
      this.inventory[id] = Math.max(cur, grant);
      this.ensureWeaponMesh(id);
    });
    const nextWeapon =
      this.activeWeapon === "fists" ? "rifle" : this.activeWeapon;
    this.equipWeapon(nextWeapon);
  }

  equipWeapon(weaponId) {
    if (!WEAPON_DEFS[weaponId]) return;
    if (
      weaponId !== "fists" &&
      (!this.inventory[weaponId] || this.inventory[weaponId] <= 0)
    )
      return;

    this.activeWeapon = weaponId;
    this.pumpTimer = 0;
    this.boltTimer = 0;
    this.reloadT = 0;

    if (weaponId !== "fists") {
      this.ensureWeaponMesh(weaponId);
    }

    this.gunSocket.visible = weaponId !== "fists";
    const wd = WEAPON_DEFS[weaponId];
    if (wd.isSword) {
      this.trail.setColor(wd.trail);
      this.gunSocket.rotation.set(-Math.PI / 2 + 0.38, 0, 0);
      if (this.anim) this.anim.blade.on = false; // a new blade starts in its own grip
    } else {
      this.gunSocket.rotation.set(-Math.PI / 2, 0, 0);
    }
    Object.entries(this.weaponMeshes).forEach(([id, mesh]) => {
      mesh.visible = id === weaponId;
      if (id === weaponId) {
        this.placeMuzzle(mesh, id);
      }
    });
  }

  // muzzle point (flash / tracer origin) in gun-socket space: model muzzle - palm offset, pushed out by the suppressor
  placeMuzzle(mesh, id = this.activeWeapon) {
    const h = mesh.userData.hold || [0, 0, 0];
    const inf = weaponInfo(id);
    const sil = this.silenced?.[id] ? inf?.silencerLen || 0 : 0;
    const yOff = (mesh.userData.muzzleY ?? 0.06) - h[1];
    this.muzzleTip.position.set(-h[0], yOff, mesh.userData.muzzleZ - h[2] - sil);
    this.muzzleFlash.position.copy(this.muzzleTip.position);
  }

  isSilenced(id = this.activeWeapon) { return !!this.silenced?.[id]; }

  // J: screw the suppressor on / off. Returns { changed, on, reason }
  toggleSilencer() {
    const id = this.activeWeapon;
    const def = WEAPON_DEFS[id];
    const mesh = this.weaponMeshes[id];
    if (!def?.isGun || !def.silencer || !mesh) return { changed: false, on: false, reason: "unsupported" };
    if (this.reloadT > 0) return { changed: false, on: this.isSilenced(id), reason: "busy" };
    const on = !this.silenced[id];
    this.silenced[id] = on;
    setWeaponSilencer(mesh, on);
    this.placeMuzzle(mesh, id);
    return { changed: true, on };
  }

  // sights: K cycles through the optics this gun can carry (iron / red dot / scope)
  getOptic(id = this.activeWeapon) {
    if (!this.optics) this.optics = {};
    const list = WEAPON_DEFS[id]?.optics;
    if (!list || !list.length) return "iron";
    const o = this.optics[id];
    return list.includes(o) ? o : list[0];
  }

  // attach / remove one kind of sight. Returns { optic, changed, reason }
  toggleOptic(kind) {
    const id = this.activeWeapon;
    const list = WEAPON_DEFS[id]?.optics;
    if (!list || !list.includes(kind)) return { optic: this.getOptic(id), changed: false, reason: "unsupported" };
    const cur = this.getOptic(id);
    const next = cur === kind ? "iron" : kind;
    if (next === "iron" && !list.includes("iron")) return { optic: cur, changed: false, reason: "builtin" };
    this.optics[id] = next;
    setWeaponOptic(this.weaponMeshes[id], next);
    return { optic: next, changed: true, attached: next === kind };
  }

  sightLabel() {
    const def = this.getActiveWeaponDef();
    if (!def.isGun || !def.optics || def.optics.length < 2) return "";
    return { iron: "IRON", dot: "RED DOT", scope: "SCOPE" }[this.getOptic()] || "";
  }

  cycleOptic() {
    const id = this.activeWeapon;
    const list = WEAPON_DEFS[id]?.optics;
    if (!list || list.length < 2) return null;
    const next = list[(list.indexOf(this.getOptic(id)) + 1) % list.length];
    this.optics[id] = next;
    setWeaponOptic(this.weaponMeshes[id], next);
    return next;
  }

  getActiveWeaponDef() {
    return WEAPON_DEFS[this.activeWeapon] || WEAPON_DEFS.fists;
  }

  getMagSpec(id = this.activeWeapon) {
    return MAG_SPECS[id] || [20, 2.0];
  }

  getMagLoaded(id = this.activeWeapon) {
    const total = this.inventory[id] || 0;
    if (this.mag[id] === undefined) this.mag[id] = Math.min(this.getMagSpec(id)[0], total);
    return Math.min(this.mag[id], total);
  }

  getAmmo() {
    const id = this.activeWeapon;
    if (id === "fists") return "∞";
    if (this.infiniteAmmo) return `${this.mag[id] ?? this.getMagSpec(id)[0]} / ∞`;
    const total = this.inventory[id];
    if (!Number.isFinite(total)) return "∞";
    const loaded = this.getMagLoaded(id);
    return `${loaded} / ${Math.max(0, total - loaded)}`;
  }

  startReload(force = false) {
    const id = this.activeWeapon;
    const def = WEAPON_DEFS[id];
    if (!def || !def.isGun || this.reloadT > 0 || this.rollTimer > 0) return false;
    const [size, dur] = this.getMagSpec(id);
    const total = this.inventory[id] || 0;
    const loaded = this.infiniteAmmo ? (this.mag[id] ?? size) : this.getMagLoaded(id);
    if (!this.infiniteAmmo && total - loaded <= 0) return false;
    if (loaded >= size && !force) return false;
    const missing = size - loaded;
    this.reloadMissing = missing;
    this.reloadDur = id === "shotgun" ? 1.2 + 0.52 * Math.min(missing, 6) : dur;
    this.reloadT = this.reloadDur;
    this._dropped = false; this._brassed = false; this._rlSnd = 0;
    this.pumpTimer = 0;
    this.boltTimer = 0;
    return true;
  }

  finishReload() {
    const id = this.activeWeapon;
    const [size] = this.getMagSpec(id);
    this.mag[id] = this.infiniteAmmo ? size : Math.min(size, this.inventory[id] || 0);
  }

  consumeAmmo() {
    const id = this.activeWeapon;
    if (id === "fists") return true;
    if (this.reloadT > 0) return false;
    const [size] = this.getMagSpec(id);
    if (this.infiniteAmmo) {
      if (this.mag[id] === undefined) this.mag[id] = size;
      if (this.mag[id] <= 0) { this.startReload(true); return false; }
      this.mag[id]--;
      if (this.mag[id] <= 0) this.startReload(true);
      return true;
    }
    if ((this.inventory[id] || 0) <= 0) {
      this.equipWeapon("fists");
      return false;
    }
    if (this.getMagLoaded(id) <= 0) {
      this.startReload(true);
      return false;
    }
    this.mag[id]--;
    this.inventory[id]--;
    if (this.inventory[id] <= 0) { this.equipWeapon("fists"); return true; }
    if (this.mag[id] <= 0) this.startReload(true);
    return true;
  }

  triggerShootAnim(recoilAmount = 0.25) {
    const def = this.getActiveWeaponDef();
    const fx = def.muzzleFX;
    const fScale = fx?.flashScale || 1.0;

    this.recoil = recoilAmount;
    this.flashTimer = def.id === "flamethrower" ? 0.07 : 0.055;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.z = Math.random() * Math.PI;
    this.muzzleFlashMat.color.setHex(fx?.color || 0xffdd55);
    this.muzzleLight.color.setHex(fx?.color || 0xffaa33);

    // small, sharp flash: size varies a little shot to shot so full-auto fire flickers instead of pulsing
    const sil = this.isSilenced(def.id);
    const s = (0.62 + recoilAmount * 0.9) * fScale * (0.85 + Math.random() * 0.3) * (sil ? 0.28 : 1);
    this.muzzleFlash.scale.set(
      s,
      s,
      s * (def.id === "sniper" || def.id === "rpg" ? 1.5 : 1.1),
    );
    this.muzzleLight.intensity = 9 * fScale * (this.fpView && this.fpView.active ? 0.3 : 1) * (sil ? 0.15 : 1);
    if (this.muzzleLight.parent !== this.gunSocket) this.getMuzzleWorldPosition(this.muzzleLight.position);

    if (this.activeWeapon === "shotgun") {
      this.pumpTimer = 0.56;
    } else if (this.activeWeapon === "sniper") {
      this.boltTimer = 0.68;
    }
  }

  /** is a fight on? somebody near who means it, or blows a moment ago: then the guard is up */
  watchFoes(delta) {
    this.guardT = Math.max(0, this.guardT - delta);
    if ((this.foeScan = (this.foeScan || 0) - delta) <= 0) {
      this.foeScan = 0.3;
      const list = this.fallbackGetTargets ? this.resolveTargetList(this.fallbackGetTargets) : [], p = this.mesh.position;
      for (let i = 0; i < list.length; i++) {
        const t = list[i], r = t && t.ref;
        if (!r || !t.pos || t.type === "corpse" || t.type === "driven" || r.dead || (r.kind === "animal" && r.calm)) continue;
        if (t.type !== "extra" && r.state !== "aggro" && r.state !== "blocking" && r.state !== "stagger") continue;
        if (Math.hypot(t.pos.x - p.x, t.pos.z - p.z) < 7.5) { this.guardT = Math.max(this.guardT, 1.2); break; }
      }
    }
  }

  /** a drawn sword on the move: guard up when somebody is about to fight, otherwise low at the side, on the shoulder, or trailing in a sprint */
  carryBlade(delta, moving, sprinting) {
    const great = this.activeWeapon === "broadsword", set = this.moveSet(), run = great ? "run_gsword" : "run_sword";
    if (!moving && this.isGrounded && !this.isLowProfile()) this.anim.hold(null);
    else if (sprinting || this.isLowProfile() || !this.isGrounded || this.rollTimer > 0) this.anim.hold(run, "rightArm", 0.9);
    else if (this.guardT > 0) this.anim.hold(set.idle, "upper", 0.88);
    else this.anim.hold(great ? set.relaxed : "carry_sword", "rightArm", 0.86);
  }

  getMuzzleWorldPosition(targetVec) {
    // first person: shots, tracers and muzzle smoke come out of the view model's barrel
    if (this.fpView && this.fpView.getMuzzleWorldPosition(targetVec)) return targetVec;
    this.mesh.updateMatrixWorld(true);
    return this.muzzleTip.getWorldPosition(targetVec);
  }

  resolveTargetList(targetsOrFn) {
    if (typeof targetsOrFn === "function") return targetsOrFn();
    if (Array.isArray(targetsOrFn)) return targetsOrFn;
    if (typeof this.fallbackGetTargets === "function")
      return this.fallbackGetTargets();
    return [];
  }

  interruptAttack() {
    this.anim.stopOverlays();
    this.activeStrike = this.queuedAttack = this.rush = this.combo = null;
    this.attackTrackTimer = this.comboCount = this.comboResetTimer = this.parryT = 0;
    this.chainStep = this.chainTimer = this.sinceFin = this.lungeBurst = 0;
    this.demo = null;
    this.blocking = this.critNext = false;
    this.collapse = null;
    this.hitStun = 0;
    if (this.airMove?.type === "kick") this.airMove = null;
  }

  isDucking() {
    return isDucking(this.anim);
  }

  tryDuck() {
    if (this.duckCooldown > 0 || this.hitStun || !this.isGrounded || this.rollTimer > 0 ||
        this.inCover || this.flyBlend > 0.1 || this.activeStrike || this.rush ||
        this.parkour.state !== "none" || this.getActiveWeaponDef().isGun ||
        (this.anim.isActionPlaying() && !["parry", "sword_parry"].includes(this.anim.layers.action.id))) return false;
    this.isCrouching = this.blocking = false;
    this.parryT = this.attackTrackTimer = 0;
    this.duckCooldown = 0.82;
    this.guardT = Math.max(this.guardT, 1.5);
    this.anim.playAction("dodge_duck");
    return true;
  }

  triggerCustomClip(clipId, camYaw, targetsOrFn, onMeleeImpact) {
    if (this.hitStun > 0 || this.isDucking()) return false;
    if (clipId === "dodge_duck") return this.tryDuck();
    if (!clipId || this.rollTimer > 0) return false;
    if (clipId === "backflip") return this.parkour.startBackflip();
    const clip = animLibrary.getClip(clipId);
    if (!clip) return false;

    if (clip.category === "combat" || (clip.damage && clip.damage > 0)) {
      return this.executeCombatClip(
        clipId,
        false,
        camYaw,
        targetsOrFn,
        onMeleeImpact,
      );
    }

    if (clip.addJumpHop && this.isGrounded) {
      this.inCover = false;
      this.coverData = null;
      this.isCrouching = false;
      this.vy = this.superJump ? 13.5 : 7.8;
      this.isGrounded = false;
    }
    this.activeStrike = null;
    this.queuedAttack = null;
    this.anim.playAction(clipId);
    return true;
  }

  // Combo tree: next move depends on the last move, the stick direction, air/sprint state and a
  // per-chain seed, so no two combos play out the same way.
  chooseMove(isHeavy, camYaw = this.heading) {
    const wd = this.getActiveWeaponDef();
    const step = this.chainStep;
    const last = this.lastMove;
    const hasI = this.intentT > 0;
    // seen from behind his back, as the keys are: he turns into the stick within a few frames, so his own heading says nothing
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rel = hasI ? this.intentX * fx + this.intentZ * fz : 0;
    const side = hasI ? this.intentX * Math.cos(camYaw) - this.intentZ * Math.sin(camYaw) : 0;
    const fwd = rel > 0.5, back = rel < -0.5, lateral = Math.abs(side) > 0.6 && Math.abs(rel) < 0.6;

    const style = this.moveSet(), kind = isHeavy ? "H" : "L";
    if (!this.isGrounded) return { id: this.fresh(style.air[kind], "air" + kind), heavy: isHeavy };
    if (this.sprintingNow) { this.combo = null; return { id: this.fresh(style.sprint[kind], "run" + kind), heavy: isHeavy }; }
    if (step >= 3 && this.sinceFin >= (wd.isSword ? 5 : 7)) {
      // a run of landed blows ends in a finisher
      this.sinceFin = 0;
      this.combo = null;
      return { id: this.fresh(style.finishers, "fin"), heavy: true, fin: true };
    }
    // the stick asks for a certain blow: forward the straight one, sideways the hook / side kick, back the uppercut / spinning one.
    // Pushed anew it comes at once; held down, every other blow (forward: only once, he just walks at his man)
    const dir = back ? "back" : lateral ? "side" : fwd ? "fwd" : null;
    let c = this.combo;
    const fresh = !c || c.kind !== kind || c.style !== style || c.i >= c.s.length || step === 0;
    const anew = dir !== this.stickDir || (dir !== "fwd" && !this.stickMove);
    this.stickDir = dir;
    this.stickMove = !!dir && anew && (dir !== "fwd" || step > 0);
    if (this.stickMove) return { id: this.fresh(style.open[kind][dir], kind + dir), heavy: isHeavy };
    if (fresh) {
      // a new string: never the one just played, never opening with the move just thrown
      const sets = isHeavy ? style.heavy : style.light, prev = this.lastStr[kind];
      let k = 0;
      for (let n = 0; n < 8; n++) { k = Math.floor(Math.random() * sets.length); if (k !== prev && sets[k][0] !== last) break; }
      this.lastStr[kind] = k;
      c = this.combo = { kind, style, s: sets[k], i: 0 };
    }
    return { id: c.s[c.i++], heavy: isHeavy };
  }

  /** one of a list, not the same twice running */
  fresh(list, key) {
    let k = Math.floor(Math.random() * list.length);
    if (list.length > 1 && list[k] === this.lastOf[key]) k = (k + 1) % list.length;
    return (this.lastOf[key] = list[k]);
  }

  // when the next move may cut in: after the last blow has landed, or once a miss has swung through
  strikeFree(s) {
    if (s.clip.free) return Math.max(s.clip.free * s.duration, s.blows[s.blows.length - 1].a + 0.1); // the fist is on its way back / the foot is down again
    return s.landed && s.hi >= s.blows.length - 1 ? Math.max(s.duration * 0.4, s.blows[s.hi].a + 0.13) : Math.max(s.duration * 0.6, s.blows[s.blows.length - 1].a + 0.16);
  }

  strikeLocked() {
    const s = this.activeStrike;
    return !!s && s.elapsed < this.strikeFree(s);
  }

  tryFreeFlowAttack(isHeavy, camYaw, targetsOrFn, onMeleeImpact) {
    if (this.hitStun > 0 || this.isDucking()) return false;
    if (this.rollTimer > 0 || this.rush) return false;

    if (
      this.activeStrike &&
      this.strikeLocked()
    ) {
      if (this.activeStrike.elapsed > this.activeStrike.duration * 0.15) {
        this.queuedAttack = { isHeavy, camYaw, targetsOrFn, onMeleeImpact };
      }
      return false;
    }

    // airborne + heavy + empty hands: launch a flying kick at the nearest enemy in front, even one below you
    if (!this.isGrounded && isHeavy && !this.airMove && this.startFlyingKick(camYaw, targetsOrFn, onMeleeImpact)) return true;

    const clipId0 = this.chooseMove(isHeavy, camYaw);
    if (clipId0.heavy) isHeavy = true;
    return this.executeCombatClip(clipId0.id, isHeavy, camYaw, targetsOrFn, onMeleeImpact, !!clipId0.fin);
  }

  executeCombatClip(clipId, isHeavy, camYaw, targetsOrFn, onMeleeImpact, finisher = false) {
    if (this.hitStun > 0 || this.isDucking()) return false;
    if (
      this.activeStrike &&
      this.strikeLocked()
    )
      return false;

    this.inCover = false;
    this.coverData = null;
    this.isCrouching = false;
    this.queuedAttack = null;
    this.cancelGesture(true); // an attack interrupts any ritual at once

    const pick = (id) => animLibrary.getClip(this.anim.side(id)); // with the right foot in front the move comes from the other side
    let clipObj = pick(clipId);
    const targets = this.resolveTargetList(targetsOrFn);
    // Arkham-style: aim at the enemy in the direction the stick/WASD points; else camera forward
    const hasIntent = this.intentT > 0;
    const fwdX = hasIntent ? this.intentX : -Math.sin(camYaw);
    const fwdZ = hasIntent ? this.intentZ : -Math.cos(camYaw);
    const dirW = hasIntent ? 5.5 : 3.6;

    // nobody where the stick points: then the one the camera looks at (back + click is an uppercut, not a turn away from him)
    const seek = (fwdX, fwdZ, min) => {
      let best = null, bestScore = Infinity;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        const dx = t.pos.x - this.mesh.position.x;
        const dz = t.pos.z - this.mesh.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 8.5 || dist < 0.01) continue;
        if (!this.meleeHeightOk(t, 1.8, 1.8)) continue;
        if (t.type === "corpse" || t.type === "driven") continue;
        if (t.ref && (t.ref.dead || (t.ref.hp !== undefined && t.ref.hp <= 0))) continue;
        const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
        if (dot < min) continue;
        let score = dist - dot * dirW;
        // the fight flows to whoever is still standing and coming at him, not to the one already on the floor
        const ts = t.ref?.state;
        if (ts === "knockdown" || ts === "getup") score += 3;
        else if (ts === "flee") score += 1.2;
        else if (ts === "aggro" || ts === "blocking" || ts === "stagger") score -= 0.8;
        if (score < bestScore) {
          bestScore = score;
          best = t;
        }
      }
      return best;
    };
    let bestTarget = seek(fwdX, fwdZ, hasIntent ? 0.25 : -2);
    if (!bestTarget && hasIntent) bestTarget = seek(-Math.sin(camYaw), -Math.cos(camYaw), -2);

    // the slots of the target list are filled anew every frame: keep a copy (its pos is the living position)
    this.lockedTarget = bestTarget ? { ...bestTarget } : null;
    // a living man on the floor right at his feet: the heavy button stamps on him, the light one goes on with the string
    const wDef = this.getActiveWeaponDef();
    if (bestTarget && isHeavy && this.isGrounded && !wDef.isSword && !wDef.isGun) {
      const ls = bestTarget.ref?.state;
      if ((ls === "knockdown" || ls === "downed") && Math.hypot(bestTarget.pos.x - this.mesh.position.x, bestTarget.pos.z - this.mesh.position.z) < 2) {
        clipId = this.fresh(["downed_kick", "km_stomp"], "floor");
        clipObj = pick(clipId);
        finisher = false;
      }
    }
    // gap-closer: far target -> dash attack instead of whiffing
    if (bestTarget && this.isGrounded && !wDef.isGun) {
      const bd = Math.hypot(bestTarget.pos.x - this.mesh.position.x, bestTarget.pos.z - this.mesh.position.z);
      if (bd > 4.4 && !this.moveSet().sprint.H.includes(clipObj.id)) {
        const dashId = this.fresh(this.moveSet().dash, "dash");
        const dc = pick(dashId);
        if (dc) {
          clipId = dashId;
          clipObj = dc;
        }
      }
      if (bd > 3.2) this.lungeBurst = 1;
    }
    // too far for the steps of the move itself: run up to him first, then strike (nobody slides along the ground)
    if (bestTarget && this.isGrounded && clipObj.root && !this.rushed) {
      const bd = Math.hypot(bestTarget.pos.x - this.mesh.position.x, bestTarget.pos.z - this.mesh.position.z), h0 = clipObj.hits[0];
      if (bd - this.gapOf(h0, false) - Math.max(0, rootAt(clipObj, h0.t, _root)[0]) > (clipObj.hop ? 1.5 : 0.5)) {
        this.rush = { t: 0, v: Math.min(7, Math.max(3.4, Math.hypot(this.vx, this.vz))), clipId, isHeavy, camYaw, targetsOrFn, onMeleeImpact, finisher, target: { ...bestTarget }, reach: this.gapOf(h0, false) + Math.max(0, rootAt(clipObj, h0.t, _root)[0]) + (clipObj.hop ? 1.2 : 0.34) };
        this.anim.foe = null;
        return true;
      }
    }
    const duration = Math.max(0.24, clipObj.duration || 0.36);
    const hitRatio = clipObj.hitTime ?? 0.42;
    // every blow of the move: when it can land (a..b) and what it does
    const blows = clipObj.hits
      ? clipObj.hits.map((h) => ({ ...h, a: Math.max(0.05, duration * h.t - 0.035), b: duration * h.t + (clipObj.hits.length > 1 ? 0.11 : 0.2) }))
      : [{ t: hitRatio, limb: "", a: duration * Math.max(0.18, hitRatio - 0.14), b: duration * Math.min(0.92, hitRatio + 0.32), damage: clipObj.damage, knockback: clipObj.knockback, hitZone: clipObj.hitZone, impactClip: clipObj.impactClip }];
    this.lungeGap = this.gapOf(blows[0], wDef.isSword);
    this.attackTrackTimer = Math.max(0.18, duration * blows[blows.length - 1].t + 0.05);
    this.anim.foe = bestTarget && !wDef.isSword && !wDef.isGun ? bestTarget.ref?.rig || null : null;

    const yaw0 = this.mesh.rotation.y;
    if (bestTarget) {
      const dx = bestTarget.pos.x - this.mesh.position.x;
      const dz = bestTarget.pos.z - this.mesh.position.z;
      this.heading = Math.atan2(-dx, -dz);
      this.mesh.rotation.y = this.heading;
    } else {
      this.heading = hasIntent ? Math.atan2(-this.intentX, -this.intentZ) : camYaw;
      this.mesh.rotation.y = this.heading;
    }

    this.demo = null;
    this.guardT = 3.2;
    this.moveName = clipObj.name;
    this.anim.playAction(clipId);
    this.anim.yawFrom(yaw0 - this.heading); // the body whips round into the blow instead of snapping
    if (clipObj.root) this.vx = this.vz = 0; // from here on his own steps move him

    this.lastMove = clipObj.id;
    this.chainStep++;
    this.chainTimer = 1.9;
    this.activeStrike = {
      clip: clipObj,
      elapsed: 0,
      duration,
      hitStart: blows[0].a,
      hitEnd: blows[blows.length - 1].b,
      blows,
      hi: -1, // blow in progress
      landed: false,
      finisher,
      hitRefs: new Set(),
      isHeavy: isHeavy || !this.isGrounded,
      targetsOrFn,
      onMeleeImpact: onMeleeImpact || this.fallbackOnMeleeImpact,
    };

    return true;
  }

  /** running up to an enemy who is out of reach; the blow follows as soon as he is close enough */
  updateRush(delta, input) {
    const r = this.rush;
    if (!r) return;
    r.t += delta;
    const t = r.target, ref = t.ref, dx = t.pos.x - this.mesh.position.x, dz = t.pos.z - this.mesh.position.z, d = Math.hypot(dx, dz) || 0.01;
    if (!this.isGrounded || this.rollTimer > 0 || this.inCover || this.isCrouching || this.flyBlend > 0.1 || this.anim.isImpactPlaying() || (ref && (ref.dead || (ref.hp !== undefined && ref.hp <= 0)))) { this.rush = null; return; }
    if (d <= r.reach || r.t > 0.7 || d > 9) { // there, or he got away: the click still throws the blow
      this.rush = null;
      this.rushed = true;
      this.executeCombatClip(r.clipId, r.isHeavy, r.camYaw, r.targetsOrFn, r.onMeleeImpact, r.finisher);
      this.rushed = false;
      return;
    }
    const v = r.v = Math.min(this.superSpeed ? 14 : 8, r.v + 17 * delta), step = Math.min(v, (d - r.reach) / Math.max(delta, 1e-3) + 0.5);
    this.vx = (dx / d) * v; this.vz = (dz / d) * v;
    this.mesh.position.x += (dx / d) * step * delta; this.mesh.position.z += (dz / d) * step * delta;
    const a = Math.atan2(-dx, -dz) - this.heading;
    this.heading += Math.atan2(Math.sin(a), Math.cos(a)) * (1 - Math.exp(-17 * delta));
    this.mesh.rotation.y = this.heading;
    this.guardT = 3.2;
  }

  /** a recorded move brings its own steps: they are only stretched or shortened so the blow lands at the right distance */
  strikeSteps(delta) {
    const s = this.activeStrike, k = this.mesh.scale.y || 1, D = s.duration, t0 = s.elapsed, t1 = Math.min(D, t0 + delta);
    rootAt(s.clip, t0 / D, _root); const z0 = _root[0], x0 = _root[1];
    rootAt(s.clip, t1 / D, _root); let z = (_root[0] - z0) * k; const x = (_root[1] - x0) * k;
    const T = this.lockedTarget, p = this.mesh.position;
    let dx = 0, dz = 0, d = 0;
    if (T && T.pos) { dx = T.pos.x - p.x; dz = T.pos.z - p.z; d = Math.hypot(dx, dz); }
    if (d > 0.05 && d < 8.5) {
      const nb = s.blows[s.hi + 1];
      if (nb) {
        // turn with him until the last blow is out
        const a = Math.atan2(-dx, -dz) - this.heading;
        this.heading += Math.atan2(Math.sin(a), Math.cos(a)) * (1 - Math.exp(-22 * delta));
        this.mesh.rotation.y = this.heading;
        const hit = nb.t * D, left = hit - t0, err = d - this.gapOf(nb, false) - (rootAt(s.clip, nb.t, _root)[0] - z0) * k;
        z += Math.max(-1.7 * delta, Math.min((s.clip.hop ? 9 : 5.5) * delta, (err * delta) / Math.max(delta, left * 0.62)));
      }
      if (z > 0) z = Math.min(z, Math.max(0, d - 0.56)); // never into him
    }
    const sn = Math.sin(this.heading), c = Math.cos(this.heading);
    p.x += -sn * z + c * x;
    p.z += -c * z - sn * x;
  }

  // how close the feet go for a punch, an elbow or knee, a kick (body centre to body centre)
  gapOf(blow, blade) {
    if (blow.gap) return blow.gap; // measured on the motion itself
    if (blade) return 1.5;
    const limb = blow.limb, k = limb ? limb[1] : "";
    return k === "W" ? 0.84 : k === "A" ? 1.02 : k === "K" || k === "E" ? 0.68 : 0.98;
  }

  updateActiveStrike(delta) {
    const s = this.activeStrike;
    if (!s) return;

    s.elapsed += delta;

    while (s.hi + 1 < s.blows.length && s.elapsed >= s.blows[s.hi + 1].a) {
      s.hi++;
      s.hitRefs.clear(); // each blow of a string can land again
      const nx = s.blows[s.hi];
      if (nx.limb) this.lungeGap = this.gapOf(nx, nx.limb === "BL");
    }
    const blow = s.blows[Math.max(0, s.hi)];
    if (s.hi >= 0 && s.elapsed <= blow.b) {
      const liveTargets = this.resolveTargetList(s.targetsOrFn);
      const strikeFwdX = -Math.sin(this.heading);
      const strikeFwdZ = -Math.cos(this.heading);
      const impactCb = s.onMeleeImpact || this.fallbackOnMeleeImpact;

      // a punch / kick connects with ONE person; only blades (and super-punch) sweep through a crowd
      const multi = !!this.superPunch || blow.limb === "BL" || String(s.clip.id || "").startsWith("sword") || !!s.clip.multi;
      let soleIdx = -1;
      if (!multi) {
        if (s.hitRefs.size > 0) soleIdx = -2; // this swing already landed
        else {
          let best = -1e9;
          const reach0 = s.clip.reach || 3.1;
          const arc0 = s.clip.arc ?? -0.25;
          for (let i = 0; i < liveTargets.length; i++) {
            const t = liveTargets[i];
            if (!t || !t.pos || !this.meleeHeightOk(t)) continue;
            const dx = t.pos.x - this.mesh.position.x, dz = t.pos.z - this.mesh.position.z;
            const dist = Math.hypot(dx, dz);
            const dot = dist > 0.01 ? (dx / dist) * strikeFwdX + (dz / dist) * strikeFwdZ : 1;
            const locked = this.lockedTarget && this.lockedTarget.ref === t.ref;
            if (!((locked && dist < reach0 + 0.5) || (dist < reach0 && dot > arc0) || dist < 1.85)) continue;
            const score = dot * 2 - dist * 0.5 + (locked ? 6 : 0) - ((t.type === "corpse" || t.type === "driven") ? 4 : 0);
            if (score > best) { best = score; soleIdx = i; }
          }
        }
      }
      for (let i = 0; i < liveTargets.length; i++) {
        if (!multi && i !== soleIdx) continue;
        const t = liveTargets[i];
        if (!t || !t.pos || s.hitRefs.has(t.ref) || !this.meleeHeightOk(t)) continue;

        const dx = t.pos.x - this.mesh.position.x;
        const dz = t.pos.z - this.mesh.position.z;
        const dist = Math.hypot(dx, dz);

        const isLocked = this.lockedTarget && this.lockedTarget.ref === t.ref;
        const dot =
          dist > 0.01 ? (dx / dist) * strikeFwdX + (dz / dist) * strikeFwdZ : 1;

        const reach = s.clip.reach || 3.1;
        const arc = s.clip.arc ?? -0.25;
        if (
          (isLocked && dist < reach + 0.5) ||
          (dist < reach && dot > arc) ||
          dist < 1.85
        ) {
          s.hitRefs.add(t.ref);
          const hitZone = blow.hitZone || (s.isHeavy ? "torso" : "head");
          if (t.ref?.anim?.layers && duckAvoids(t.ref.anim, hitZone, s.clip.id)) continue;
          s.landed = true;
          this.comboCount++;
          this.sinceFin++;
          this.comboResetTimer = 3.2;

          const dirX = dist > 0.05 ? dx / dist : strikeFwdX;
          const dirZ = dist > 0.05 ? dz / dist : strikeFwdZ;
          const hitDir = new THREE.Vector3(dirX, 0.18, dirZ).normalize();
          const comboBonus = 1 + Math.min(this.comboCount, 20) * 0.035; // longer combos hit harder
          const mult = (this.superPunch ? 3.5 : 1.0) * (this.critNext ? 2.4 : 1.0) * comboBonus;
          this.critNext = false;
          const dmg = (blow.damage || (s.isHeavy ? 42 : 30)) * mult;
          const kb =
            (blow.knockback || (s.isHeavy ? 16 : 9)) *
            (this.superPunch ? 2.4 : 1.0);
          const impactClip =
            blow.impactClip ||
            (s.isHeavy ? "impact_gut_fold" : "impact_head_snap");
          const ragdollDelay = s.clip.ragdollDelay ?? 0.22;

          // bare hands: an enemy keeps his feet through a string until his guard breaks or a finisher lands
          this.blowInfo.hold = blow.limb !== "BL" && !String(s.clip.id).startsWith("sword") && !this.superPunch;
          this.blowInfo.moveId = s.clip.id;
          this.blowInfo.followThrough = s.hi < s.blows.length - 1;
          this.blowInfo.launch = s.finisher || !!s.clip.knockdown || !this.isGrounded || s.clip.id === "kick_sweep";
          if (impactCb) {
            impactCb(
              t,
              dmg,
              hitDir,
              kb,
              hitZone,
              impactClip,
              s.isHeavy || this.superPunch,
              ragdollDelay,
            );
          }
        }
      }
    }

    // hit-confirm cancel: once a blow has landed the next one may follow early, for fluid combos
    if (this.queuedAttack && s.elapsed >= this.strikeFree(s)) {
      const q = this.queuedAttack;
      this.queuedAttack = null;
      this.activeStrike = null;
      this.tryFreeFlowAttack(
        q.isHeavy,
        q.camYaw,
        q.targetsOrFn,
        q.onMeleeImpact,
      );
      return;
    }

    if (s.elapsed >= s.duration) this.activeStrike = null;
  }

  startFlight(instant = false) {
    if (this.flyMode) return;
    this.flyMode = true;
    this.inCover = false;
    this.coverData = null;
    this.isCrouching = false;
    this.rollTimer = 0;
    this.flyVel.set(0, 0, 0);
    this.flyPitch = 0;
    this.flyBank = 0;
    if (instant || !this.isGrounded) {
      this.flyState = "climb";
      this.flyTimer = 0;
      this.flyVel.set(this.vx, Math.max(this.vy, 6), this.vz);
      this.isGrounded = false;
      this.onFlightEvent?.("launch", this.mesh.position, 0.5);
    } else {
      this.flyState = "charge"; // brief power-up crouch, then blast off
      this.flyTimer = 0;
    }
  }

  stopFlight() {
    if (!this.flyMode) return;
    this.flyMode = false;
    this.flyState = "none";
    this.vy = 0;
    this.vx = this.flyVel.x * 0.25;
    this.vz = this.flyVel.z * 0.25;
    this.isGrounded = false;
    this.airTime = 0;
  }

  // Direction-follows-camera flight: W = thrust, S = brake, A/D = strafe, Space/C = rise/descend, Shift = boost
  updateFlight(delta, input, camYaw, camPitch, chunkManager) {
    const pos = this.mesh.position;
    const getFloor = () => {
      const g = getWalkSurfaceY(pos.x, pos.z, pos.y);
      const roof = chunkManager?.getRoofY ? chunkManager.getRoofY(pos.x, pos.z, pos.y) : -Infinity;
      return Math.max(g, roof);
    };
    const kW = input.isPressed("KeyW") || input.isPressed("ArrowUp");
    const kS = input.isPressed("KeyS") || input.isPressed("ArrowDown");
    const kD = input.isPressed("KeyD") || input.isPressed("ArrowRight");
    const kA = input.isPressed("KeyA") || input.isPressed("ArrowLeft");
    const kUp = input.isPressed("Space");
    const kDn = input.isPressed("KeyC");
    const boost = input.isPressed("ShiftLeft") || input.isPressed("ShiftRight");

    this.flyTimer += delta;
    const v = this.flyVel;
    const floorY = getFloor();

    // ---- Phase 1: power-up crouch ----
    if (this.flyState === "charge") {
      this.heading = camYaw;
      this.mesh.rotation.y = camYaw;
      this.anim.setBase("crouch", 1.0);
      this.anim.update(delta);
      this.rigGroup.rotation.set(0.18 * Math.min(1, this.flyTimer / 0.3), 0, 0);
      this.rigGroup.position.set(0, 0, 0);
      pos.y = floorY;
      if (this.flyTimer > 0.1 && this.flyTimer - delta <= 0.1) {
        this.onFlightEvent?.("charge", pos, 0.6);
      }
      if (this.flyTimer >= 0.34) {
        this.flyState = "climb";
        this.flyTimer = 0;
        v.set(-Math.sin(camYaw) * 6, 24, -Math.cos(camYaw) * 6);
        this.isGrounded = false;
        this.onFlightEvent?.("launch", pos, 1.0);
      }
      return;
    }

    // ---- Phase 2: free flight ----
    const cp = THREE.MathUtils.clamp(camPitch - 0.3, -1.25, 1.25); // default chase-cam angle = level flight
    const cosP = Math.cos(cp);
    const dirX = -Math.sin(camYaw) * cosP;
    const dirY = -Math.sin(cp);
    const dirZ = -Math.cos(camYaw) * cosP;
    const rightX = Math.cos(camYaw);
    const rightZ = -Math.sin(camYaw);

    const cruise = boost ? 58 : 30;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    if (kW) { tx += dirX * cruise; ty += dirY * cruise; tz += dirZ * cruise; }
    if (kS) { tx -= dirX * cruise * 0.35; ty -= dirY * cruise * 0.2; tz -= dirZ * cruise * 0.35; }
    if (kD) { tx += rightX * 16; tz += rightZ * 16; }
    if (kA) { tx -= rightX * 16; tz -= rightZ * 16; }
    if (kUp) ty += boost ? 30 : 17;
    if (kDn) ty -= boost ? 34 : 19;

    const hasInput = kW || kS || kA || kD || kUp || kDn;
    const accel = hasInput ? (kW ? 1.9 : 3.2) : 1.5; // gentle build-up, quick-ish brake, floaty glide
    const k = 1 - Math.exp(-accel * delta);
    v.x += (tx - v.x) * k;
    v.y += (ty - v.y) * k;
    v.z += (tz - v.z) * k;

    // idle hover bob
    const hoverBob = !hasInput ? Math.sin(performance.now() * 0.0032) * 0.35 : 0;

    if (this.flyState === "climb" && this.flyTimer < 0.5) {
      v.y = Math.max(v.y, 12 * (1 - this.flyTimer / 0.5));
    } else if (this.flyState === "climb") {
      this.flyState = "cruise";
    }

    pos.x += v.x * delta;
    pos.z += v.z * delta;
    pos.y += (v.y + hoverBob) * delta;
    pos.y = Math.min(pos.y, 420);

    const hSpeed = Math.hypot(v.x, v.z);
    const speed = Math.hypot(hSpeed, v.y);
    this.flySpeedRatio += (Math.min(1.4, speed / 58) - this.flySpeedRatio) * Math.min(1, delta * 5);

    // ---- Landing / floor handling ----
    const floor2 = getFloor();
    const nearGround = pos.y - floor2;
    if (nearGround <= 0.05) {
      const impact = Math.max(0, -v.y);
      if ((kDn || impact > 9 || speed < 7) && hSpeed < 20) {
        pos.y = floor2;
        this.stopFlight();
        this.isGrounded = true;
        this.rigGroup.rotation.set(0, 0, 0);
        this.rigGroup.position.set(0, 0, 0);
        this.flyBlend = Math.min(this.flyBlend, 0.55);
        this.anim.playAction(animLibrary.bindings?.events?.onLand || "jump_land");
        this.onFlightEvent?.("land", pos, Math.min(1, impact / 24 + 0.35));
        return;
      }
      pos.y = floor2 + 0.05;
      if (v.y < 0) v.y *= 0.2; // skim along the ground instead of sticking
    }

    // ---- Facing / body attitude (Superman horizontal <-> Iron Man upright) ----
    const wantYaw = hSpeed > 3.5 ? Math.atan2(-v.x, -v.z) : camYaw;
    let dYaw = Math.atan2(Math.sin(wantYaw - this.heading), Math.cos(wantYaw - this.heading));
    const turn = THREE.MathUtils.clamp(dYaw * Math.min(1, delta * 7), -0.35, 0.35);
    this.heading += turn;
    this.mesh.rotation.y = this.heading;
    const turnRate = delta > 0 ? turn / delta : 0;

    const speedF = THREE.MathUtils.smoothstep(speed, 4, 24);
    const elev = Math.atan2(v.y, Math.max(0.001, hSpeed)); // + climbing / - diving
    const wantPitch = -speedF * (Math.PI / 2 - THREE.MathUtils.clamp(elev, -1.2, 1.5) * 0.92);
    this.flyPitch += (wantPitch - this.flyPitch) * (1 - Math.exp(-5 * delta));
    const strafeBank = (kD ? 1 : 0) - (kA ? 1 : 0);
    const wantBank = THREE.MathUtils.clamp(-turnRate * 0.12 - strafeBank * 0.22, -0.9, 0.9) * (0.35 + 0.65 * speedF);
    this.flyBank += (wantBank - this.flyBank) * (1 - Math.exp(-6 * delta));

    this.rigGroup.rotation.set(this.flyPitch, 0, this.flyBank);
    // rotate about the pelvis (not the feet) so the body stays centred on the flight path
    const pv = _flyPivot.set(0, 0.95, 0);
    pv.sub(_flyPivotRot.set(0, 0.95, 0).applyEuler(this.rigGroup.rotation));
    this.rigGroup.position.copy(pv);

    this.anim.setBase("jump", 1.0);
    this.anim.update(delta);
    this.applyFlightPose(delta, speedF);
    this.isGrounded = false;
    this.vy = v.y;
    this.vx = v.x;
    this.vz = v.z;
  }

  // Overrides limbs after the animation pass: arms forward (Superman) when fast, fists-at-sides when hovering
  applyFlightPose(delta, speedF = 0) {
    const r = this.rig;
    const w = Math.max(this.flyBlend, 0);
    if (w < 0.01) return;
    const k = 1 - Math.exp(-14 * delta);
    const t = performance.now() * 0.004;
    const flutter = Math.sin(t) * 0.04 * speedF;
    const L = (j, x, y, z) => {
      j.rotation.x += (THREE.MathUtils.lerp(j.rotation.x, x, w) - j.rotation.x) * k;
      j.rotation.y += (THREE.MathUtils.lerp(j.rotation.y, y, w) - j.rotation.y) * k;
      j.rotation.z += (THREE.MathUtils.lerp(j.rotation.z, z, w) - j.rotation.z) * k;
    };
    // fast: right fist stretched overhead-forward, left arm back along the body; slow: Iron-Man palms-down thrusters
    const rX = THREE.MathUtils.lerp(0.55, Math.PI - 0.12, speedF);
    const rZ = THREE.MathUtils.lerp(0.55, 0.06, speedF);
    const lX = THREE.MathUtils.lerp(0.4, 0.12, speedF);
    const lZ = THREE.MathUtils.lerp(-0.6, -0.08, speedF);
    L(r.rightArm, rX + flutter, 0, rZ);
    L(r.leftArm, lX - flutter, 0, lZ);
    L(r.rElbow, THREE.MathUtils.lerp(0.25, 0.04, speedF), 0, 0);
    L(r.lElbow, THREE.MathUtils.lerp(0.25, 0.1, speedF), 0, 0);
    L(r.leftLeg, THREE.MathUtils.lerp(0.12, -0.12, speedF) + flutter, 0, -0.04);
    L(r.rightLeg, THREE.MathUtils.lerp(0.06, -0.22, speedF) - flutter, 0, 0.04);
    L(r.lKnee, THREE.MathUtils.lerp(0.25, 0.08, speedF), 0, 0);
    L(r.rKnee, THREE.MathUtils.lerp(0.45, 0.14, speedF), 0, 0);
    L(r.head, THREE.MathUtils.lerp(0, -this.flyPitch * 0.85, speedF), 0, 0);
    L(r.spine, THREE.MathUtils.lerp(0, 0.08, speedF), 0, 0);
    this.gunSocket.visible = false;
  }

  applyWeaponUpperBodyPose(delta, camPitch, isAiming) {
    const r = this.rig;
    const weapon = WEAPON_DEFS[this.activeWeapon]?.pose || this.activeWeapon; // mauser/revolver hold like a pistol, AK/SCAR/tommy like a rifle
    const pelvisYaw = r.pelvis.rotation.y || 0;

    // 'YXZ' order lifts arm forward (X) first, then aims horizontally (Y) -> ZERO sideways elbow flare!
    r.rightArm.rotation.order = "YXZ";
    r.leftArm.rotation.order = "YXZ";

    this.gunSocket.visible = weapon !== "fists";
    this.aimBlend = THREE.MathUtils.lerp(
      this.aimBlend,
      isAiming ? 1 : 0,
      1 - Math.exp(-12 * delta),
    );
    const recoilDecay =
      weapon === "rpg" || weapon === "sniper"
        ? 6.5
        : weapon === "shotgun"
          ? 8
          : weapon === "pistol"
            ? 14
            : 18;
    this.recoil = THREE.MathUtils.lerp(
      this.recoil,
      0,
      1 - Math.exp(-recoilDecay * delta),
    );

    let pumpWave = 0;
    if (this.pumpTimer > 0) {
      this.pumpTimer = Math.max(0, this.pumpTimer - delta);
      const elapsed = 0.56 - this.pumpTimer;
      if (elapsed > 0.14 && elapsed < 0.5) {
        pumpWave = Math.sin(((elapsed - 0.14) / 0.36) * Math.PI);
      }
    }

    this._pumpWave = pumpWave;
    let boltWave = 0;
    if (this.boltTimer > 0) {
      this.boltTimer = Math.max(0, this.boltTimer - delta);
      const elapsed = 0.68 - this.boltTimer;
      if (elapsed > 0.18 && elapsed < 0.6) {
        boltWave = Math.sin(((elapsed - 0.18) / 0.42) * Math.PI);
      }
    }

    if (this.reloadT > 0) {
      this.reloadT = Math.max(0, this.reloadT - delta);
      if (this.reloadT <= 0) this.finishReload();
    }

    if (this.inCover && !this.isPeeking && !this.coverApproach) {
      r.spine.rotation.y = -0.15 - pelvisYaw;
      r.rightArm.rotation.set(0.45, 0.18, 0.05);
      r.rElbow.rotation.x = 1.25;
      r.leftArm.rotation.set(0.55, -0.25, -0.05);
      r.lElbow.rotation.x = 1.35;
      this.gunSocket.rotation.set(-Math.PI / 2, 0, 0);
      this.gunSocket.position.set(0, 0, 0);
      if (this.reloadT > 0) this.applyReloadPose(weapon, 1 - this.reloadT / this.reloadDur, r);
      return;
    }

    const pitch = THREE.MathUtils.clamp(camPitch, -0.55, 0.65);
    // the arms hang on the chest: a deep crouch or a running lean must not tip the gun into the ground
    const lean = r.pelvis.rotation.x + r.spine.rotation.x, keep = THREE.MathUtils.clamp(lean, this.isCrouching ? -0.3 : -0.14, 0.06) - lean;
    r.spine.rotation.x += keep;
    r.spine.rotation.z = -r.pelvis.rotation.z * 0.85;
    if (weapon !== "pistol" && weapon !== "smg") r.head.rotation.x -= keep * 0.5;

    if (weapon === "pistol" || weapon === "smg") {
      const worldSpineY = -0.14 - this.aimBlend * 0.06;
      const rElbowX =
        (weapon === "smg" ? 0.34 : 0.24) -
        this.aimBlend * 0.08 +
        this.recoil * 0.45;
      const rArmX = Math.PI / 2 - rElbowX - pitch + this.recoil * 0.65;

      r.spine.rotation.y = worldSpineY - pelvisYaw;
      r.spine.rotation.x += this.recoil * 0.12;
      r.head.rotation.y = -worldSpineY * 0.92;
      r.head.rotation.x = -pitch * 0.38;

      // Exact -worldSpineY cancels torso twist so gun aims dead-center straight!
      r.rightArm.rotation.set(rArmX, -worldSpineY + 0.08, 0.04);
      r.rElbow.rotation.x = rElbowX;
      r.leftArm.rotation.set(rArmX - 0.02, -worldSpineY - 0.44, -0.04);
      r.lElbow.rotation.x = rElbowX + 0.14;

      this.gunSocket.position.set(0, this.recoil * 0.06, 0);
      this.gunSocket.rotation.set(
        -(rArmX + rElbowX) - pitch + this.recoil * 0.35,
        -0.06,
        0,
      );
    } else if (weapon === "shotgun") {
      const worldSpineY = -0.26 - this.aimBlend * 0.06;
      const rElbowX = 0.52 - this.aimBlend * 0.08 + this.recoil * 0.38;
      const rArmX =
        Math.PI / 2 - rElbowX - pitch + this.recoil * 0.72 - pumpWave * 0.1;

      r.spine.rotation.y = worldSpineY - pelvisYaw;
      r.spine.rotation.x += this.recoil * 0.32;
      r.head.rotation.y = -worldSpineY * 0.94;
      r.head.rotation.x = -pitch * 0.4 + 0.06 * this.aimBlend;

      r.rightArm.rotation.set(rArmX, -worldSpineY + 0.1, 0.06);
      r.rElbow.rotation.x = rElbowX;

      const lArmX = rArmX + 0.16 - pumpWave * 0.28;
      const lElbowX = 0.42 + pumpWave * 0.62;
      r.leftArm.rotation.set(lArmX, -worldSpineY - 0.48, -0.06);
      r.lElbow.rotation.x = lElbowX;

      this.gunSocket.position.set(0, this.recoil * 0.14, 0);
      this.gunSocket.rotation.set(
        -(rArmX + rElbowX) - pitch + this.recoil * 0.3,
        -0.08,
        pumpWave * 0.16,
      );
    } else if (weapon === "rpg") {
      const worldSpineY = -0.26;
      const rArmX = 0.74 - pitch * 0.35 + this.recoil * 0.22;
      const rElbowX = 1.44;

      r.spine.rotation.y = worldSpineY - pelvisYaw;
      r.spine.rotation.x += 0.05 + this.recoil * 0.24;
      r.head.rotation.y = -worldSpineY * 0.92;
      r.head.rotation.x = -pitch * 0.45;

      r.rightArm.rotation.set(rArmX, -worldSpineY + 0.06, 0.08);
      r.rElbow.rotation.x = rElbowX;
      r.leftArm.rotation.set(0.86 - pitch * 0.35, -worldSpineY - 0.56, -0.06);
      r.lElbow.rotation.x = 1.28;

      this.gunSocket.position.set(0, 0.04, 0);
      this.gunSocket.rotation.set(
        -(rArmX + rElbowX) - pitch + this.recoil * 0.28,
        -0.04,
        0,
      );
    } else if (weapon === "flamethrower") {
      const worldSpineY = -0.22;
      const rArmX = 0.76 - pitch * 0.4;
      const rElbowX = 0.8;

      r.spine.rotation.y = worldSpineY - pelvisYaw;
      r.spine.rotation.x -= 0.05;
      r.head.rotation.y = -worldSpineY * 0.92;
      r.head.rotation.x = -pitch * 0.35;

      r.rightArm.rotation.set(rArmX, -worldSpineY + 0.08, 0.08);
      r.rElbow.rotation.x = rElbowX;
      r.leftArm.rotation.set(0.92 - pitch * 0.4, -worldSpineY - 0.46, -0.06);
      r.lElbow.rotation.x = 0.68;

      this.gunSocket.position.set(0, 0, 0);
      this.gunSocket.rotation.set(
        -(rArmX + rElbowX) - pitch + this.recoil * 0.14,
        -0.05,
        0,
      );
    } else {
      // Assault Rifle & .50 Cal Sniper (Clean Two-Handed Shoulder Hold!)
      const isSniper = weapon === "sniper";
      const worldSpineY = (isSniper ? -0.3 : -0.24) - this.aimBlend * 0.06;
      const rElbowX =
        0.48 - this.aimBlend * 0.06 + this.recoil * 0.28 + boltWave * 0.42;
      const rArmX =
        Math.PI / 2 - rElbowX - pitch + this.recoil * (isSniper ? 0.62 : 0.36);

      r.spine.rotation.y = worldSpineY - pelvisYaw;
      r.spine.rotation.x += this.recoil * (isSniper ? 0.26 : 0.14);
      r.head.rotation.y = -worldSpineY * 0.95;
      r.head.rotation.x =
        -pitch * 0.42 + (isSniper ? 0.1 : 0.06) * this.aimBlend;

      r.rightArm.rotation.set(
        rArmX,
        -worldSpineY + 0.08,
        0.05 + boltWave * 0.14,
      );
      r.rElbow.rotation.x = rElbowX;
      r.leftArm.rotation.set(rArmX + 0.14, -worldSpineY - 0.46, -0.06);
      r.lElbow.rotation.x = 0.44 + this.recoil * 0.14;

      this.gunSocket.position.set(0, this.recoil * 0.1, 0);
      this.gunSocket.rotation.set(
        -(rArmX + rElbowX) - pitch + this.recoil * (isSniper ? 0.26 : 0.15),
        -0.06,
        boltWave * 0.12,
      );
    }
    this._boltWaveNow = boltWave;
    this.applyGunIK(weapon, r);
  }

  // Both hands on the gun: the firing hand holds the grip (the model is offset by its palm point), the supporting hand is
  // solved with 2-bone IK onto the gun's forend / support grip. While reloading, both arms bring the gun in toward the chest and
  // the supporting hand pulls the magazine, fetches a spare from the belt, seats it and racks the action (see ReloadAnim.js).
  applyGunIK(weapon, r) {
    const id = this.activeWeapon;
    const def = WEAPON_DEFS[id];
    const inf = def?.isGun ? weaponInfo(id) : null, info = inf?.tp || inf;
    const mesh = this.weaponMeshes[id];
    if (!info || !mesh || !info.L) {
      if (this.reloadT > 0) this.applyReloadPose(weapon, 1 - this.reloadT / this.reloadDur, r);
      return;
    }
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const reloading = this.reloadT > 0;
    const p = reloading ? 1 - this.reloadT / this.reloadDur : -1;
    const o = reloading ? evalReload(info, p, this.reloadMissing || 1) : null;
    const ik = !!(o && o.has && o.handW > 0);
    if (reloading && !ik) { this.applyReloadPose(weapon, p, r); }
    if (reloading && o && o.has) applyReloadParts(mesh, info, o);
    else {
      resetReloadParts(mesh);
      if (id === "shotgun") { const pm = mesh.getObjectByName("pump"); if (pm) pm.position.z = (this._pumpWave || 0) * 0.07; }
      if (id === "sniper") { const bm = mesh.getObjectByName("bolt"); if (bm) bm.position.z = (this._boltWaveNow || 0) * 0.07; }
    }
    if (!reloading) { this._dropped = false; this._brassed = false; }

    const wB = ik ? sm(0.0, 0.1, p) * (1 - sm(0.93, 1.0, p)) : 0; // how far the reload stance replaces the aiming stance
    this.mesh.updateMatrixWorld(true);
    const sp = r.spine;
    if (wB > 0.001) {
      // right hand pulls the gun in toward the chest, gun rolled / raised so the mag well faces the other hand
      _rhT.set(0.14, 0.2, -0.36);
      solveArm(r, 1, _rhT);
      r.rightArm.quaternion.slerp(IKOut.q, wB);
      r.rElbow.rotation.x = THREE.MathUtils.lerp(r.rElbow.rotation.x, IKOut.flex, wB);
      this.mesh.updateMatrixWorld(true);
      sp.getWorldQuaternion(_qs);
      _qg.setFromEuler(_eg.set(0.5, 0, -0.38)).premultiply(_qs);
      this.gunSocket.parent.getWorldQuaternion(_qp);
      _qt.copy(_qp).invert().multiply(_qg);
      this.gunSocket.quaternion.slerp(_qt, wB);
      this.gunSocket.updateMatrixWorld(true);
    }
    // supporting hand target (gun space -> spine space)
    let hx, hy, hz;
    if (ik) { hx = o.hand[0]; hy = o.hand[1]; hz = o.hand[2]; }
    else {
      hx = info.L[0]; hy = info.L[1]; hz = info.L[2];
      if (id === "shotgun") hz += (this._pumpWave || 0) * 0.07;
    }
    mesh.updateMatrixWorld(true);
    _lt.set(hx, hy, hz);
    mesh.localToWorld(_lt);
    sp.worldToLocal(_lt);
    solveArm(r, -1, _lt);
    r.leftArm.quaternion.copy(IKOut.q);
    r.lElbow.rotation.x = IKOut.flex;

    // things falling out of the gun, and their sounds
    if (reloading && o && o.has) {
      if (o.drop && !this._dropped) {
        this._dropped = true;
        const cyl = mesh.getObjectByName("cyl");
        if (!ReloadFX.fpActive) {
          const mg = mesh.getObjectByName("mag");
          if (mg && info.reload.type === "mag") dropPart(mg, this.scene);
          if (cyl) { cyl.getWorldPosition(_lt); dropBrass(_lt, 6); }
        }
      }
      const marks = info.reload.type === "mag" ? [0.3, 0.75, 0.92] : info.reload.type === "revolver" ? [0.26, 0.38, 0.76, 0.9] : info.reload.type === "shell" ? [] : [];
      const names = info.reload.type === "mag" ? ["magout", "magin", "rack"] : ["cylopen", "brass", "speedin", "cylclose"];
      while (this._rlSnd < marks.length && p >= marks[this._rlSnd]) { this.onReloadSound?.(names[this._rlSnd], id); this._rlSnd++; }
      if (info.reload.type === "shell") {
        const n = Math.max(1, Math.min(6, this.reloadMissing || 1)), w = 0.8 / n;
        const k = Math.floor((p - 0.06) / w + 0.0001);
        if (k >= 0 && k < n && (p - 0.06 - k * w) / w > 0.8 && (this._shellK ?? -1) < k) { this._shellK = k; this.onReloadSound?.("shell", id); }
        if (p > 0.93 && !this._pumped) { this._pumped = true; this.onReloadSound?.("pump", id); }
        if (p < 0.05) { this._shellK = -1; this._pumped = false; }
      }
    }
  }

  // Per-weapon reload choreography (p = 0..1). Layers on top of the held pose.
  applyReloadPose(weapon, p, r) {
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lerp = THREE.MathUtils.lerp;
    const gs = this.gunSocket;
    const out = sm(0.08, 0.3, p) * (1 - sm(0.62, 0.88, p)); // hand away from the gun / at the pouch
    const slap = sm(0.6, 0.72, p) * (1 - sm(0.72, 0.84, p)); // seat the magazine
    if (weapon === "pistol" || weapon === "smg") {
      // tilt the gun up, drop the mag with the left hand, pull a fresh one, slap it in, rack the slide
      gs.rotation.x += -0.5 * sm(0.05, 0.25, p) * (1 - sm(0.8, 0.95, p));
      gs.rotation.z += 0.35 * sm(0.05, 0.25, p) * (1 - sm(0.8, 0.95, p));
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, 0.25, out);
      r.leftArm.rotation.y = lerp(r.leftArm.rotation.y, 0.2, out);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 1.7, out) - slap * 0.5;
      const rack = sm(0.84, 0.9, p) * (1 - sm(0.9, 0.97, p));
      r.leftArm.rotation.x += rack * 0.45;
      gs.position.z += -rack * 0.05;
    } else if (weapon === "shotgun") {
      const missing = Math.max(1, Math.round(this.reloadDur / 0.4));
      const cyc = Math.sin(p * Math.PI * 2 * Math.min(6, missing));
      const w = sm(0.04, 0.15, p) * (1 - sm(0.88, 0.98, p));
      gs.rotation.x += -0.55 * w; // belly-up gun
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, 0.45 + 0.35 * cyc, w);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 1.2 + 0.4 * cyc, w);
      const pump = sm(0.9, 0.95, p) * (1 - sm(0.95, 1.0, p));
      r.leftArm.rotation.x += pump * 0.25;
    } else if (weapon === "sniper") {
      gs.rotation.x += -0.25 * sm(0.05, 0.2, p) * (1 - sm(0.85, 0.95, p));
      const bolt = sm(0.1, 0.25, p) * (1 - sm(0.3, 0.4, p)) + sm(0.78, 0.84, p) * (1 - sm(0.84, 0.9, p));
      r.rightArm.rotation.z += bolt * 0.35;
      r.rElbow.rotation.x += bolt * 0.4;
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, 0.3, out);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 1.6, out);
    } else if (weapon === "rpg") {
      // pull the next rocket over the shoulder and slide it in the front
      const back = sm(0.1, 0.38, p) * (1 - sm(0.45, 0.62, p));
      const ins = sm(0.55, 0.8, p) * (1 - sm(0.82, 0.95, p));
      gs.rotation.x += -0.35 * sm(0.05, 0.2, p) * (1 - sm(0.85, 0.95, p));
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, -0.9, back);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 1.9, back);
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, 1.1, ins);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 0.4, ins);
    } else if (weapon === "flamethrower") {
      const pumpC = Math.sin(p * Math.PI * 6) * sm(0.1, 0.2, p) * (1 - sm(0.85, 0.95, p));
      r.leftArm.rotation.x += pumpC * 0.3;
      r.lElbow.rotation.x += 0.4 * Math.abs(pumpC);
      gs.rotation.x += -0.2 * sm(0.05, 0.2, p) * (1 - sm(0.85, 0.95, p));
    } else {
      // rifle / minigun / plasma / railgun: mag swap with a tilted gun and a charging-handle pull
      gs.rotation.x += -0.4 * sm(0.05, 0.25, p) * (1 - sm(0.8, 0.95, p));
      gs.rotation.z += 0.25 * sm(0.05, 0.25, p) * (1 - sm(0.8, 0.95, p));
      r.leftArm.rotation.x = lerp(r.leftArm.rotation.x, 0.2, out);
      r.leftArm.rotation.y = lerp(r.leftArm.rotation.y, 0.1, out);
      r.lElbow.rotation.x = lerp(r.lElbow.rotation.x, 1.75, out) - slap * 0.5;
      const charge = sm(0.86, 0.92, p) * (1 - sm(0.92, 0.98, p));
      r.leftArm.rotation.x += charge * 0.3;
    }
    r.spine.rotation.x += 0.05 * sm(0.05, 0.3, p) * (1 - sm(0.8, 0.95, p));
  }

  getEyeHeight() {
    const low =
      this.isCrouching ||
      this.rollTimer > 0 ||
      (this.inCover && this.coverData?.type === "low" && !this.isPeeking);
    return low ? 1.05 : 1.65 - 0.64 * duckDepth(this.anim);
  }

  // gun brought up, tucked in or held out blind: the arms travel there instead of jumping
  armHandoff(delta) {
    const r = this.rig, g = this.gunSocket, key = !this.inCover || this.coverApproach || this.isPeeking ? 1 : this.blindT > 0 ? 2 : 3;
    const S = this._armS || (this._armS = { t: 0, on: { a: new THREE.Quaternion(), b: new THREE.Quaternion(), g: new THREE.Quaternion(), p: new THREE.Vector3(), x: 0, y: 0 }, from: { a: new THREE.Quaternion(), b: new THREE.Quaternion(), g: new THREE.Quaternion(), p: new THREE.Vector3(), x: 0, y: 0 } });
    if (this._armKey && this._armKey !== key) {
      const o = S.on, f = S.from;
      f.a.copy(o.a); f.b.copy(o.b); f.g.copy(o.g); f.p.copy(o.p); f.x = o.x; f.y = o.y; S.t = 1;
    } else if (!this._armKey) S.t = 0;
    this._armKey = key;
    if (S.t > 0) {
      S.t = Math.max(0, S.t - delta / 0.26);
      const w = S.t * S.t * (3 - 2 * S.t), f = S.from;
      r.rightArm.quaternion.slerp(f.a, w); r.leftArm.quaternion.slerp(f.b, w); g.quaternion.slerp(f.g, w); g.position.lerp(f.p, w);
      r.rElbow.rotation.x += (f.x - r.rElbow.rotation.x) * w; r.lElbow.rotation.x += (f.y - r.lElbow.rotation.x) * w;
    }
    const o = S.on;
    o.a.copy(r.rightArm.quaternion); o.b.copy(r.leftArm.quaternion); o.g.copy(g.quaternion); o.p.copy(g.position); o.x = r.rElbow.rotation.x; o.y = r.lElbow.rotation.x;
  }

  isLowProfile() {
    return (
      duckDepth(this.anim) > 0.68 ||
      this.isCrouching ||
      this.rollTimer > 0 ||
      (this.inCover && this.coverData?.type === "low" && !this.isPeeking)
    );
  }

  // Visible Animated Rider Pose on the Superbike Seat
  // the real player rig sits in the driver's seat of cars / SUVs / sports cars
  syncToCar(car, delta) {
    this.mesh.visible = true;
    this.gunSocket.visible = false;
    this.muzzleFlash.visible = false;
    this.muzzleLight.intensity = 0;
    this.rigGroup.rotation.set(0, 0, 0);
    const spec = seatSpec(car.vehicleType, car.vehicleType === 'monster' ? 0.56 : 0);
    const off = this._seatV || (this._seatV = new THREE.Vector3());
    const body = spec.cab && car.modelRoot?.userData.real ? car.modelRoot.userData.bodyGroup : null; // rides on the springs with the cabin
    if (body) {
      body.updateWorldMatrix(true, false);
      this.mesh.position.set(spec.x, spec.y - 0.46 * spec.s, spec.z).applyMatrix4(body.matrixWorld);
      body.getWorldQuaternion(this.mesh.quaternion);
    } else {
      off.set(spec.x, spec.y - 0.46 * spec.s, spec.z).applyQuaternion(car.mesh.quaternion).add(car.mesh.position);
      this.mesh.position.copy(off);
      this.mesh.quaternion.copy(car.mesh.quaternion);
    }
    this.mesh.scale.setScalar(spec.s);
    this.heading = car.heading;
    applySeatPose(this.rig, THREE.MathUtils.clamp(car.steerAngle || 0, -1, 1), 0, spec);
  }

  syncToBike(car, delta) {
    this.mesh.visible = true;
    this.gunSocket.visible = false;
    this.muzzleFlash.visible = false;
    this.muzzleLight.intensity = 0;
    this.rigGroup.rotation.set(0, 0, 0);

    this.mesh.position.copy(car.mesh.position);
    this.mesh.rotation.set(car.pitch, car.heading, car.roll);
    this.heading = car.heading;

    const r = this.rig;
    const spdRatio = THREE.MathUtils.clamp(Math.abs(car.speed) / 48, 0, 1);
    const steerVis = car.steerAngle || 0;
    const k = 1 - Math.exp(-14 * Math.min(delta, 0.05));
    r.ride = REAL_RIDE[car.bikeVariant] || REAL_RIDE.sport;
    if (r.ride) {
      const slow = Math.abs(car.speed) < 0.9 && !car.gasInput ? 1 : 0;
      this._foot = (this._foot || 0) + (slow - (this._foot || 0)) * (1 - Math.exp(-(slow ? 5 : 11) * Math.min(delta, 0.05)));
      applyBikePose(r, spdRatio, steerVis, this._foot);
      return;
    }

    r.pelvis.position.x = THREE.MathUtils.lerp(r.pelvis.position.x, 0, k);
    r.pelvis.position.y = THREE.MathUtils.lerp(
      r.pelvis.position.y,
      0.98 - spdRatio * 0.05,
      k,
    );
    r.pelvis.position.z = THREE.MathUtils.lerp(r.pelvis.position.z, 0.28, k);
    r.pelvis.rotation.set(-0.2 - spdRatio * 0.14, 0, 0);

    r.spine.rotation.set(-0.42 - spdRatio * 0.26, steerVis * 0.15, 0);
    r.head.rotation.set(0.46 + spdRatio * 0.24, steerVis * 0.45, 0);

    r.leftLeg.rotation.set(1.06, 0.24, -0.34);
    r.lKnee.rotation.set(-1.68, 0, 0);
    r.rightLeg.rotation.set(1.06, -0.24, 0.34);
    r.rKnee.rotation.set(-1.68, 0, 0);

    r.leftArm.rotation.set(1.24 - steerVis * 0.32, -0.14, -0.22);
    r.lElbow.rotation.set(0.56 + steerVis * 0.18, 0, 0);
    r.rightArm.rotation.set(1.24 + steerVis * 0.32, 0.14, 0.22);
    r.rElbow.rotation.set(0.56 - steerVis * 0.18, 0, 0);
  }

  update(
    delta,
    input,
    camYaw,
    camPitch,
    {
      chunkManager,
      carMeshes,
      studioOpen = false,
      getMeleeTargets = null,
      onMeleeImpact = null,
    } = {},
  ) {
    updateDrops(delta);
    this.hitStun = Math.max(0, this.hitStun - delta);
    this.duckCooldown = Math.max(0, this.duckCooldown - delta);
    if (getMeleeTargets) this.fallbackGetTargets = getMeleeTargets;
    if (onMeleeImpact) this.fallbackOnMeleeImpact = onMeleeImpact;

    if (studioOpen) {
      this.activeStrike = null;
      this.queuedAttack = null;
      this.rollTimer = 0;
      this.rigGroup.rotation.set(0, 0, 0);
      this.anim.update(delta);
      return;
    }

    // Keys 1-8 Equip All 8 Weapons
    for (let s = 0; s < WEAPON_KEYS.length; s++) {
      if (this.justPressed(input, WEAPON_KEYS[s])) {
        // pressing the key of a family you already hold cycles to the next owned gun of that family
        // (2: pistol > mauser > revolver, 4: M4 > AK-47 > SCAR-L, 5: micro SMG > tommy gun)
        const base = WEAPON_SLOTS[s];
        const fam = weaponFamily(base);
        const owned = (id) => this.infiniteAmmo || (this.inventory[id] || 0) > 0;
        if (fam && fam.includes(this.activeWeapon)) {
          for (let k = 1; k <= fam.length; k++) {
            const id = fam[(fam.indexOf(this.activeWeapon) + k) % fam.length];
            if (owned(id)) { this.equipWeapon(id); break; }
          }
        } else if (fam && !owned(base)) {
          const id = fam.find(owned);
          if (id) this.equipWeapon(id);
        } else this.equipWeapon(base);
      }
    }

    // H: cycle sword stance  fists -> katana -> blade of the gods -> fists (pressed in the middle of a blow: right after it)
    if (this.justPressed(input, "KeyH")) this.swapT = 0.9;
    if (this.swapT > 0) {
      this.swapT -= delta;
      if (this.isGrounded && (this.activeStrike ? !this.strikeLocked() : !this.anim.isActionPlaying())) {
        this.swapT = 0;
        this.demo = null;
        const order = ["fists", "katana", "broadsword"];
        const i = order.indexOf(this.activeWeapon);
        this.equipWeapon(order[i < 0 ? 1 : (i + 1) % order.length]);
      }
    }

    // ==================== SUPERHERO FLIGHT ====================
    {
      const spaceDown = input.isPressed("Space");
      const spaceEdge = spaceDown && !this._prevSpaceFly;
      this._prevSpaceFly = spaceDown;
      const nowS = performance.now() / 1000;
      if (spaceEdge && this.flyUnlocked && !this.flyMode) {
        if (nowS - this.lastSpaceTap < 0.34) this.startFlight(false);
        this.lastSpaceTap = nowS;
      }
      const tgtBlend = this.flyMode ? 1 : 0;
      this.flyBlend += (tgtBlend - this.flyBlend) * Math.min(1, delta * (this.flyMode ? 6 : 9));
      if (this.flyBlend < 0.01 && !this.flyMode) {
        this.flyBlend = 0;
        if (this.rigGroup.position.y !== 0) this.rigGroup.position.set(0, 0, 0);
      }
      if (this.flyMode) {
        this.updateFlight(delta, input, camYaw, camPitch, chunkManager);
        return;
      }
      this.flySpeedRatio += (0 - this.flySpeedRatio) * Math.min(1, delta * 4);
    }

    const isGun = this.getActiveWeaponDef().isGun;
    const isAiming = input.isMouseDown(2) && isGun;

    // Guarantee gunSocket & active weapon mesh stay visible on foot (even after riding bike / cheats!)
    const isSword = !!this.getActiveWeaponDef().isSword;
    this.gunSocket.visible = isGun || isSword;
    if (isGun || isSword) {
      const activeMesh = this.ensureWeaponMesh(this.activeWeapon);
      if (activeMesh && !activeMesh.visible) activeMesh.visible = true;
    }

    const cJust = this.justPressed(input, "KeyC");
    const duckKey = this.justPressed(input, "CombatDuck") || (cJust && input.isPressed("KeyZ") && !isGun);
    if (duckKey) this.tryDuck();
    else if (cJust && !this.hitStun && !this.isDucking() && this.isGrounded && !this.inCover && this.rollTimer <= 0) {
      this.isCrouching = !this.isCrouching;
    }
    const shiftDown = input.isPressed("ShiftLeft") || input.isPressed("ShiftRight");
    const shiftJust = shiftDown && !this._shiftWas;
    this._shiftWas = shiftDown;

    if (
      this.justPressed(input, "KeyQ") && !this.hitStun && !this.isDucking() &&
      this.isGrounded &&
      this.rollTimer <= 0
    ) {
      if (this.inCover) this.cover.leave();
      else {
        const cov = CoverSystem.findNearestCover(this.mesh.position, chunkManager, carMeshes);
        if (cov) this.cover.enter(cov);
      }
    }

    if (this.justPressed(input, "KeyR") && this.getActiveWeaponDef().isGun) this.startReload(false);
    {
      const gRespect = this.justPressed(input, "Comma"), gTaunt = this.justPressed(input, "Period"), gFlourish = this.justPressed(input, "Quote");
      if (gRespect) this.startGesture("respect");
      else if (gTaunt) this.startGesture("taunt");
      else if (gFlourish) this.startGesture("flourish");
      this.updateGesture(delta, input);
    }
    if (this.rollCooldown > 0) this.rollCooldown -= delta;
    const spaceJust = this.justPressed(input, "Space") && !this.hitStun && !this.isDucking();
    const rollKeyJust =
      this.justPressed(input, "KeyX") || this.justPressed(input, "AltLeft");

    if (
      !this.hitStun && !this.isDucking() && (rollKeyJust || (spaceJust && isAiming)) &&
      this.isGrounded &&
      this.rollCooldown <= 0 &&
      this.rollTimer <= 0
    ) {
      this.startCombatRoll(input, camYaw);
    } else if (spaceJust && this.isGrounded && this.inCover && this.cover.vault(chunkManager)) {
      // over the low wall
    } else if (spaceJust && this.isGrounded && this.rollTimer <= 0) {
      if (this.inCover) this.cover.leave();
      this.inCover = false;
      this.coverData = null;
      this.isCrouching = false;
      this.vy = this.superJump ? 15.8 : 9.0;
      this.isGrounded = false;
      this.airTime = 0;
      this.vx *= 1.14;
      this.vz *= 1.14;
      this.anim.setBase("jump", 1.0);
      this.anim.layers.base.time = 0;
      if (animLibrary.bindings?.events?.onJump) {
        this.anim.playAction(animLibrary.bindings.events.onJump);
      }
    }

    // ---- parkour: vault / ledge mantle / wall climb / wall run (takes over the frame while active) ----
    if (this.parkour.update(delta, input, camYaw, chunkManager, spaceJust)) { this.airMove = null; return; }
    this.updateAirMove(delta, input, camYaw, cJust, shiftJust);

    let groundY = getWalkSurfaceY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y,
    );
    if (chunkManager) {
      // stand on roofs, crates, walls and platforms (anything with a walkable top)
      const sup = chunkManager.getSupportY(
        this.mesh.position.x,
        this.mesh.position.z,
        this.mesh.position.y,
        0.7 + Math.max(0, -this.vy * delta),
      );
      if (sup > groundY) groundY = sup;
    }
    if (this.isGrounded && this.mesh.position.y - groundY > 0.6 && this.rollTimer <= 0) {
      // walked off an edge: start falling instead of snapping down
      this.isGrounded = false;
      this.vy = 0;
      this.airTime = 0.05;
    }
    if (!this.isGrounded) {
      this.airTime += delta;
      const am = this.airMove && this.airMove.type;
      const grav = am === "kick" || am === "dash" ? 0 : (this.superJump ? 10.5 : 22.5) * (this.activeStrike ? 0.3 : 1) * (am === "slam" ? 1.6 : 1); // hang in the air through air strikes
      this.vy -= grav * delta;
      if (this.activeStrike && !am && this.vy < -2.5) this.vy = -2.5;
      this.mesh.position.y += this.vy * delta;
      const tins = chunkManager?.tins, at = this.mesh.position;
      if (tins && this.vy > 1) { // head against the underside of a tin sheet
        const t = tins.over(at.x, at.z, at.y + 1.5 - this.vy * delta, at.y + 1.78);
        if (t) { if (this.vy > 11) tins._break(t, at.x, at.z, 12); else tins.onSound?.(0.35, at); this.vy = Math.min(this.vy * 0.3, -0.5); }
      }
      if (at.y <= groundY && this.vy < -3 && tins && tins.land(at.x, at.z, groundY, -this.vy) === 2) { // straight through it
        this.vy *= 0.35;
        groundY = -Infinity;
        this.fellThrough = 0.9;
      }
      if (this.mesh.position.y <= groundY) {
        this.mesh.position.y = groundY;
        this.lastLandImpact = Math.max(0, -this.vy);
        this.vy = 0;
        this.isGrounded = true;
        this.airDashUsed = false;
        this.parkour.onLand(true);
        if (this.airMove && this.airMove.type === "slam") {
          // the engine turns this into a shockwave (GameEngine reads slamImpact)
          const p = this.mesh.position;
          this.slamImpact = { x: p.x, y: p.y, z: p.z, h: Math.max(0, this.airMove.y0 - p.y) };
          this.airMove = null;
          this.vx = this.vz = 0;
          this.lastLandImpact = 0; // no parkour roll out of a slam
          this.activeStrike = null;
          this.anim.playAction("slam_land");
          this.attackTrackTimer = 0.5; // planted in the crater for a beat
          this.lockedTarget = null;
          this.airTime = 0;
        } else if (this.airMove) this.airMove = null;
        // parkour roll: soak up a hard landing when moving
        if (this.lastLandImpact > 9.5 && this.lastLandImpact < 26 && Math.hypot(this.vx, this.vz) > 2.5 && !this.superJump && this.rollTimer <= 0) {
          const sp = Math.hypot(this.vx, this.vz);
          this.rollDirX = this.vx / sp;
          this.rollDirZ = this.vz / sp;
          this.heading = Math.atan2(-this.rollDirX, -this.rollDirZ);
          this.mesh.rotation.y = this.heading;
          this.rollTimer = ROLL_T;
          this.rollCooldown = 0.3;
          this.anim.playAction("combat_roll");
          this.lastLandImpact = 0;
        }
        this.anim.land(this.lastLandImpact);
        if (this.airTime > 0.25 && !this.anim.isActionPlaying() && Math.hypot(this.vx, this.vz) < 2.2) {
          const landClip = animLibrary.bindings?.events?.onLand || "jump_land";
          this.anim.playAction(landClip);
        }
        this.airTime = 0;
      }
    } else {
      this.mesh.position.y = groundY;
    }

    if (this.chainTimer > 0) {
      this.chainTimer -= delta;
      if (this.chainTimer <= 0) {
        this.chainStep = 0;
        this.lastMove = "";
        this.comboSeed = Math.floor(Math.random() * 8);
      }
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= delta;
      if (this.comboResetTimer <= 0) { this.comboCount = 0; this.sinceFin = 0; }
    }

    this.updateRush(delta, input);
    if (this.activeStrike && this.activeStrike.clip.root && this.isGrounded) {
      this.attackTrackTimer = Math.max(0, this.attackTrackTimer - delta);
      if (this.attackTrackTimer <= 0 && this.strikeLocked()) this.attackTrackTimer = 0.001; // his legs are busy until the move lets go
      this.strikeSteps(delta);
    } else if (this.attackTrackTimer > 0) {
      this.attackTrackTimer -= delta;
      if (this.lockedTarget && this.lockedTarget.pos) {
        const dx = this.lockedTarget.pos.x - this.mesh.position.x;
        const dz = this.lockedTarget.pos.z - this.mesh.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05 && dist < 8.5) {
          this.heading = Math.atan2(-dx, -dz);
          this.mesh.rotation.y = this.heading;
          const gap = this.lungeGap;
          if (dist > gap + 0.07) {
            // eased approach: fast launch, soft landing in front of the enemy
            const left = dist - gap;
            // be there when the blow lands, whatever the last one did to him
            const as = this.activeStrike, nb = as ? as.blows[Math.min(as.blows.length - 1, as.hi + 1)] : null;
            const due = nb && nb.a > as.elapsed ? (1.5 * left) / Math.max(0.05, nb.a - as.elapsed) : 0;
            const step = Math.min(left, Math.min(15, Math.max(3.2, left * 9.5, due)) * delta * (as?.clip?.id === "sword_dash" || as?.clip?.id === "gs_dash" ? 1.5 : 1));
            this.mesh.position.x += (dx / dist) * step;
            this.mesh.position.z += (dz / dist) * step;
          }
        }
      } else if (this.activeStrike && this.attackTrackTimer > 0.05) {
        // no target: still step into the swing for momentum
        const sp = 3.4 * Math.min(1, this.attackTrackTimer * 4);
        this.mesh.position.x += -Math.sin(this.heading) * sp * delta;
        this.mesh.position.z += -Math.cos(this.heading) * sp * delta;
      }
    }

    this.updateActiveStrike(delta);
    this.updateDemo(delta, input);
    if (this.justPressed(input, "KeyY") && !isGun) this.onStyleKey?.();

    let moveFwd = 0;
    let moveRight = 0;
    if (input.isPressed("KeyW") || input.isPressed("ArrowUp")) moveFwd += 1;
    if (input.isPressed("KeyS") || input.isPressed("ArrowDown")) moveFwd -= 1;
    if (input.isPressed("KeyD") || input.isPressed("ArrowRight"))
      moveRight += 1;
    if (input.isPressed("KeyA") || input.isPressed("ArrowLeft")) moveRight -= 1;

    if (this.hitStun || this.isDucking()) moveFwd = moveRight = 0;
    if (moveFwd !== 0 || moveRight !== 0) {
      const ix = -Math.sin(camYaw) * moveFwd + Math.cos(camYaw) * moveRight;
      const iz = -Math.cos(camYaw) * moveFwd - Math.sin(camYaw) * moveRight;
      const il = Math.hypot(ix, iz) || 1;
      this.intentX = ix / il;
      this.intentZ = iz / il;
      this.intentT = 0.3;
    } else if (this.intentT > 0) {
      this.intentT -= delta;
    }
    if (this.parryT > 0) this.parryT -= delta;
    if (
      this.justPressed(input, "KeyZ") && !this.hitStun && !this.isDucking() &&
      this.isGrounded &&
      this.rollTimer <= 0 &&
      this.flyBlend < 0.1 &&
      !isGun &&
      !this.isCrouching
    ) {
      this.parryT = 0.32;
      this.activeStrike = null;
      this.anim.playAction(this.getActiveWeaponDef().isSword ? "sword_parry" : "parry");
    }

    this.isPeeking = this.inCover && isAiming && !this.coverApproach;
    this.blindT = Math.max(0, this.blindT - delta);
    this.cover.outT = Math.max(0, this.cover.outT - delta);
    this.coverPeekBlend += ((this.isPeeking ? 1 : 0) - this.coverPeekBlend) * (1 - Math.exp(-9 * delta));
    if (!this.inCover) { this.coverApproach = false; this.coverPeekBlend = 0; this.blindT = 0; }
    if (!this.inCover && this.cover.outT > 0) { // clear of the wall in a step, not in a jump
      this.mesh.position.x += this.cover.ox * 1.15 * delta;
      this.mesh.position.z += this.cover.oz * 1.15 * delta;
    }
    if (this.inCover && this.coverData && this.rollTimer <= 0)
      this.cover.update(delta, moveFwd, moveRight, camYaw, isAiming, input.isPressed("ShiftLeft") || input.isPressed("ShiftRight"), chunkManager, carMeshes);

    const isHeavyGun =
      this.activeWeapon === "rpg" || this.activeWeapon === "flamethrower";
    const isSprinting =
      !this.isCrouching &&
      !isAiming &&
      !isHeavyGun &&
      (input.isPressed("ShiftLeft") || input.isPressed("ShiftRight")) &&
      (moveFwd !== 0 || moveRight !== 0);
    this.sprintingNow = isSprinting;
    const hasInput =
      !this.inCover &&
      this.attackTrackTimer <= 0 &&
      this.rollTimer <= 0 &&
      (moveFwd !== 0 || moveRight !== 0);

    let turnRate = 0;
    if (this.rollTimer > 0) {
      this.rollTimer = Math.max(0, this.rollTimer - delta);
      const rollSpd = 7.4 * (0.5 + 0.5 * (this.rollTimer / ROLL_T));
      this.mesh.position.x += this.rollDirX * rollSpd * delta;
      this.mesh.position.z += this.rollDirZ * rollSpd * delta;
      this.vx = this.rollDirX * 3.0;
      this.vz = this.rollDirZ * 3.0;
    } else if (this.inCover && this.coverData) {
      // Cover.js has moved him already
    } else if (this.airMove && this.airMove.type !== "slam") {
      // flying kick / air dash carry their own velocity
      this.mesh.position.x += this.vx * delta;
      this.mesh.position.z += this.vz * delta;
      this.mesh.rotation.y = this.heading;
    } else if (this.rush) {
      // updateRush has moved him already
    } else if (this.attackTrackTimer <= 0) {
      const isPureStrafe =
        isGun && !isSprinting && Math.abs(moveRight) > 0 && moveFwd <= 0;
      const speedMult =
        (this.superSpeed ? 1.85 : 1.0) * (isHeavyGun ? 0.84 : 1.0) * (this.carrying ? 0.6 : 1); // a body over the shoulder
      const maxSpd =
        (this.isCrouching
          ? this.crouchSpeed
          : isSprinting
            ? this.sprintSpeed
            : isAiming
              ? 3.8
              : isPureStrafe
                ? this.strafeSpeed
                : this.walkSpeed) * speedMult;

      let tvx = 0;
      let tvz = 0;
      if (hasInput) {
        const len = Math.hypot(moveFwd, moveRight);
        const nf = moveFwd / len;
        const nr = moveRight / len;
        const fwdX = -Math.sin(camYaw);
        const fwdZ = -Math.cos(camYaw);
        const rightX = Math.cos(camYaw);
        const rightZ = -Math.sin(camYaw);
        tvx = (fwdX * nf + rightX * nr) * maxSpd;
        tvz = (fwdZ * nf + rightZ * nr) * maxSpd;
      }

      const reel = this.hitStun && this.isGrounded ? stumble(this.anim) : null;
      if (reel) { tvx = reel.x; tvz = reel.z; }
      const accelRate = this.hitStun ? 6 : !this.isGrounded
        ? 4.5
        : hasInput
          ? isSprinting
            ? 9.5
            : 14.0
          : 16.5;
      const ak = 1 - Math.exp(-accelRate * delta);
      // legs can only push so hard: speed builds and dies over a few steps instead of within two frames
      let dvx = (tvx - this.vx) * ak, dvz = (tvz - this.vz) * ak;
      const dv = Math.hypot(dvx, dvz), v0 = Math.hypot(this.vx, this.vz);
      const push = (hasInput ? (isSprinting ? 25 : 32) : Math.max(27, v0 * 3.6)) * (this.superSpeed ? 2 : 1) * delta;
      if (dv > push) { dvx *= push / dv; dvz *= push / dv; }
      this.vx += dvx;
      this.vz += dvz;

      this.mesh.position.x += this.vx * delta;
      this.mesh.position.z += this.vz * delta;

      const freeOrient = (!isGun || isSprinting) && !isAiming && hasInput;
      // between two blows he keeps his eyes on the man he is fighting
      const foe = !isGun && !hasInput && this.guardT > 0.6 && this.lockedTarget, fr = foe && foe.ref;
      const fdx = foe && foe.pos ? foe.pos.x - this.mesh.position.x : 9, fdz = foe && foe.pos ? foe.pos.z - this.mesh.position.z : 9;
      const onFoe = fdx * fdx + fdz * fdz < 16 && !(fr && (fr.dead || (fr.hp !== undefined && fr.hp <= 0)));
      const targetYaw = reel ? this.heading : this.gestureFace != null ? this.gestureFace : freeOrient ? Math.atan2(-this.vx, -this.vz) : onFoe ? Math.atan2(-fdx, -fdz) : camYaw;
      const angleDiff = Math.atan2(
        Math.sin(targetYaw - this.heading),
        Math.cos(targetYaw - this.heading),
      );
      turnRate = angleDiff;
      if (freeOrient) { // the turn itself starts and ends softly
        const w = 19, h = Math.min(delta, 0.033);
        this.turnV = THREE.MathUtils.clamp(this.turnV + (w * w * angleDiff - 2 * w * this.turnV) * h, -13, 13);
        this.heading += this.turnV * delta;
      } else {
        const st = angleDiff * (1 - Math.exp(-18 * delta));
        this.heading += st;
        this.turnV = THREE.MathUtils.clamp(st / Math.max(delta, 1e-3), -8, 8);
      }
      this.mesh.rotation.y = this.heading;
    }

    const horizSpd = Math.hypot(this.vx, this.vz);
    const targetLeanX =
      this.rollTimer > 0
        ? 0
        : !this.isGrounded
          ? -0.08
          : isSprinting
            ? -0.05
            : horizSpd > 0.8
              ? -0.015
              : 0;
    const targetBankZ =
      this.rollTimer > 0
        ? 0
        : THREE.MathUtils.clamp(
            -turnRate * 0.22 * Math.min(1, horizSpd / 5),
            -0.18,
            0.18,
          );
    this.bodyLeanX = THREE.MathUtils.lerp(
      this.bodyLeanX,
      targetLeanX,
      1 - Math.exp(-10 * delta),
    );
    this.bodyBankZ = THREE.MathUtils.lerp(
      this.bodyBankZ,
      targetBankZ,
      1 - Math.exp(-10 * delta),
    );
    this.rigGroup.rotation.x = this.bodyLeanX;
    const lean = this.inCover ? this.cover.lean : this.peekLean;
    this.rigGroup.rotation.z = this.bodyBankZ - lean * 0.3;
    this.rigGroup.position.x = lean * 0.14;

    const isMoving = horizSpd > 0.35;
    if (!this.isGrounded) {
      this.anim.setBase("jump", 1.0);
    } else if (this.inCover && this.coverData) {
      this.anim.setBase(this.cover.base(), 1);
    } else if (this.isDucking()) {
      this.anim.setBase(this.moveSet().idle, 1);
    } else if (isMoving || this.isLowProfile()) {
      const cFwdX = -Math.sin(this.heading);
      const cFwdZ = -Math.cos(this.heading);
      const cRightX = Math.cos(this.heading);
      const cRightZ = -Math.sin(this.heading);
      const localFwd = this.vx * cFwdX + this.vz * cFwdZ;
      const localRight = this.vx * cRightX + this.vz * cRightZ;

      // 8-way direction sector with hysteresis: 0 F, 1 FR, 2 R, 3 BR, 4 B, 5 BL, 6 L, 7 FL
      if (isMoving) {
        const ang = Math.atan2(localRight, localFwd);
        const cur = this.locoDir ?? 0;
        const curAng = cur * (Math.PI / 4);
        const dA = Math.abs(Math.atan2(Math.sin(ang - curAng), Math.cos(ang - curAng)));
        if (this.locoDir === undefined || dA > Math.PI / 8 + 0.14) {
          this.locoDir = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
        }
      }
      const DIR = ["f", "fr", "r", "br", "b", "bl", "l", "fl"];
      const dir = DIR[this.locoDir ?? 0];
      const STAND = { f: "walk", fr: "walk_fr", r: "strafe_right", br: "walk_br", b: "walk_back", bl: "walk_bl", l: "strafe_left", fl: "walk_fl" };
      const CROUCH = { f: "crouch_walk", fr: "crouch_walk_fr", r: "crouch_walk_r", br: "crouch_walk_br", b: "crouch_walk_b", bl: "crouch_walk_bl", l: "crouch_walk_l", fl: "crouch_walk_fl" };

      if (this.isLowProfile()) {
        this.anim.setBase(
          isMoving ? CROUCH[dir] : "crouch",
          isMoving ? THREE.MathUtils.clamp(horizSpd / 2.6, 0.75, 1.5) : 1.0,
        );
      } else if (!isSprinting && dir !== "f" && horizSpd <= 8.0) {
        this.anim.setBase(STAND[dir], THREE.MathUtils.clamp(horizSpd / 3.4, 0.85, 1.55));
      } else if (isSprinting || horizSpd > 8.0) {
        this.anim.setBase(
          "run",
          THREE.MathUtils.clamp(horizSpd / 9.4, 0.85, 1.55),
        );
      } else {
        this.anim.setBase(
          "walk",
          THREE.MathUtils.clamp(horizSpd / 4.6, 0.8, 1.4),
        );
      }
    } else {
      const set = this.moveSet(), calm = this.guardT <= 0 && !this.demo;
      this.anim.setBase(isGun ? "idle" : calm && !isSword ? "idle" : calm && set.relaxed ? set.relaxed : set.idle, 1.0);
    }
    this.watchFoes(delta);
    if (isSword) this.carryBlade(delta, isMoving, isSprinting);
    // fists stay up while he circles and steps in; running and everything else has its own arms
    else this.anim.hold(!isGun && this.guardT > 0 && isMoving && horizSpd < 5.6 && !this.rush && !this.isLowProfile() && this.isGrounded && this.rollTimer <= 0 && !this.inCover ? this.moveSet().idle : null, "upper", 0.86);

    feetOn(this.anim, this.mesh, chunkManager, this.isGrounded && this.rollTimer <= 0);
    this.anim.update(delta);
    this.parkour.applyAirPose(delta);
    if (this.flyBlend > 0.01) this.applyFlightPose(delta, 0);

    // Guard (hold Z): hands up, chin tucked. GameEngine.damagePlayer reduces incoming damage.
    this.blocking =
      !this.hitStun && input.isPressed("KeyZ") &&
      this.isGrounded &&
      this.rollTimer <= 0 &&
      this.flyBlend < 0.1 &&
      !this.anim.isActionPlaying() &&
      !isGun;
    if (this.blocking) {
      const r = this.rig;
      r.leftArm.rotation.set(1.15, 0.35, -0.05);
      r.lElbow.rotation.x = 1.9;
      r.rightArm.rotation.set(1.15, -0.35, 0.05);
      r.rElbow.rotation.x = 1.9;
      r.spine.rotation.x += 0.16;
      r.head.rotation.x += 0.22;
      if (isSword) {
        // blade held vertically across the body
        r.rightArm.rotation.set(1.7, 0.25, 0.7);
        r.rElbow.rotation.x = 1.1;
        r.leftArm.rotation.set(1.45, -0.1, -0.2);
        r.lElbow.rotation.x = 1.3;
      }
    }

    // blade trail: sample base/tip while a sword cut is live
    if (isSword) {
      const s = this.activeStrike;
      const live = !!s && s.elapsed > s.hitStart - 0.16 && s.elapsed < s.hitEnd + 0.12;
      this.mesh.updateMatrixWorld(true);
      const wm = this.weaponMeshes[this.activeWeapon];
      const grip = this.blocking ? -1 : this.anim.applyBlade(this.gunSocket, delta);
      if (grip < 0) this.gunSocket.rotation.set(-Math.PI / 2 + 0.38, 0, 0);
      if (wm) bladeOffGround(this.gunSocket, -wm.userData.muzzleZ, this.mesh.position.y, this.heading);
      this.gunSocket.updateMatrixWorld(true);
      if (wm && this.rollTimer <= 0 && this.flyBlend < 0.1 && (grip >= 0 || this.isGrounded)) {
        twoHandIK(this.rig, wm, grip < 0 ? 1 : grip);
        this.mesh.updateMatrixWorld(true);
      }
      this._tb.set(0, 0, -0.2);
      this._tt.set(0, 0, wm ? wm.userData.muzzleZ : -1);
      this.gunSocket.localToWorld(this._tb);
      this.gunSocket.localToWorld(this._tt);
      this.trail.update(delta, this._tb, this._tt, live);
    } else if (this.trail.mesh.visible) {
      this.trail.update(delta, null, null, false);
    }

    const gunPose = isGun && !this.anim.isActionPlaying() && this.rollTimer <= 0 && this.flyBlend < 0.2;
    if (gunPose) this.applyWeaponUpperBodyPose(delta, camPitch, isAiming);
    this.cover.pose(delta, camYaw, camPitch, ONE_HAND.has(this.activeWeapon), isGun);
    if (gunPose) this.armHandoff(delta);
    else this._armKey = null;

    if (this.flashTimer > 0) {
      this.flashTimer -= delta;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
  }
}
