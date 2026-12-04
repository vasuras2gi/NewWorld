import * as THREE from "three";
import { CharacterFactory } from "./CharacterFactory";
import { WEAPON_DEFS, WEAPON_SLOTS, buildWeaponMesh } from "./WeaponDefs";
import { CoverSystem } from "../physics/CoverSystem";
import { AnimationController } from "../animation/AnimationController";
import { animLibrary } from "../animation/AnimationClips";
import { getTerrainHeight } from "../world/Terrain";

const getWalkSurfaceY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

export class Player {
  constructor(scene) {
    this.scene = scene;
    this.mesh = new THREE.Group();
    this.mesh.rotation.order = "YXZ";
    this.heading = 0;
    this.walkSpeed = 5.8;
    this.strafeSpeed = 4.6;
    this.sprintSpeed = 11.8;
    this.crouchSpeed = 3.2;

    this.vy = 0;
    this.isGrounded = true;
    this.airTime = 0;
    this.isCrouching = false;
    this.inCover = false;
    this.coverData = null;
    this.isPeeking = false;

    // Momentum Locomotion & Combat Roll
    this.vx = 0;
    this.vz = 0;
    this.rollTimer = 0;
    this.rollCooldown = 0;
    this.rollDirX = 0;
    this.rollDirZ = -1;
    this.bodyLeanX = 0;
    this.bodyBankZ = 0;

    // 8-Weapon Arsenal State
    this.activeWeapon = "fists";
    this.inventory = { fists: Infinity };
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

    // Input-Buffered Arkham Free-Flow Combat
    this.comboCount = 0;
    this.comboResetTimer = 0;
    this.attackTrackTimer = 0;
    this.lockedTarget = null;
    this.activeStrike = null;
    this.queuedAttack = null;
    this.fallbackGetTargets = null;
    this.fallbackOnMeleeImpact = null;
    this.prevKeys = {};

    this.buildMesh();
    this.anim = new AnimationController(this.rig);
    this.equipWeapon("fists");
    this.mesh.visible = false;
    this.scene.add(this.mesh);
  }

  ensureWeaponMesh(weaponId) {
    if (weaponId === "fists" || !WEAPON_DEFS[weaponId]) return null;
    if (this.weaponMeshes[weaponId]) return this.weaponMeshes[weaponId];

    const { group, muzzleZ } = buildWeaponMesh(weaponId);
    group.visible = false;
    group.userData.muzzleZ = muzzleZ;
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

    this.muzzleFlashMat = new THREE.MeshBasicMaterial({
      color: 0xffdd55,
      toneMapped: false,
    });
    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      this.muzzleFlashMat,
    );
    this.muzzleFlash.visible = false;

    this.muzzleLight = new THREE.PointLight(0xffaa33, 0, 11);
    this.gunSocket.add(this.muzzleTip, this.muzzleFlash, this.muzzleLight);
    this.rig.rHandSocket.add(this.gunSocket);
  }

  justPressed(input, code) {
    const down = input.isPressed(code);
    const wasDown = !!this.prevKeys[code];
    this.prevKeys[code] = down;
    return down && !wasDown;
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
    this.rollTimer = 0.54;
    this.rollCooldown = 0.82;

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

    if (weaponId !== "fists") {
      this.ensureWeaponMesh(weaponId);
    }

    this.gunSocket.visible = weaponId !== "fists";
    Object.entries(this.weaponMeshes).forEach(([id, mesh]) => {
      mesh.visible = id === weaponId;
      if (id === weaponId) {
        const yOff = id === "rpg" ? 0.09 : 0.06;
        this.muzzleTip.position.set(0, yOff, mesh.userData.muzzleZ);
        this.muzzleFlash.position.copy(this.muzzleTip.position);
        this.muzzleLight.position.copy(this.muzzleTip.position);
      }
    });
  }

  getActiveWeaponDef() {
    return WEAPON_DEFS[this.activeWeapon] || WEAPON_DEFS.fists;
  }

  getAmmo() {
    return this.infiniteAmmo && this.activeWeapon !== "fists"
      ? "∞"
      : this.inventory[this.activeWeapon] || 0;
  }

  consumeAmmo() {
    if (this.activeWeapon === "fists" || this.infiniteAmmo) return true;
    if ((this.inventory[this.activeWeapon] || 0) <= 0) {
      this.equipWeapon("fists");
      return false;
    }
    this.inventory[this.activeWeapon]--;
    if (this.inventory[this.activeWeapon] <= 0) this.equipWeapon("fists");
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

    const s = (0.75 + recoilAmount * 1.4) * fScale;
    this.muzzleFlash.scale.set(
      s,
      s,
      s * (def.id === "sniper" || def.id === "rpg" ? 1.8 : 1.3),
    );
    this.muzzleLight.intensity = 14 * fScale;

    if (this.activeWeapon === "shotgun") {
      this.pumpTimer = 0.56;
    } else if (this.activeWeapon === "sniper") {
      this.boltTimer = 0.68;
    }
  }

  getMuzzleWorldPosition(targetVec) {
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

  triggerCustomClip(clipId, camYaw, targetsOrFn, onMeleeImpact) {
    if (!clipId || this.rollTimer > 0) return false;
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

  tryFreeFlowAttack(isHeavy, camYaw, targetsOrFn, onMeleeImpact) {
    if (this.rollTimer > 0) return false;

    if (
      this.activeStrike &&
      this.activeStrike.elapsed < this.activeStrike.duration * 0.6
    ) {
      if (this.activeStrike.elapsed > this.activeStrike.duration * 0.22) {
        this.queuedAttack = { isHeavy, camYaw, targetsOrFn, onMeleeImpact };
      }
      return false;
    }

    const b = animLibrary.bindings || animLibrary.combos || {};
    let clipId = "";
    if (!this.isGrounded) {
      clipId = b.air || (b.lmb && b.lmb[0]) || "jump_punch";
    } else if (isHeavy) {
      const list = b.rmb || [];
      clipId = list.length ? list[this.comboCount % list.length] : "kick_front";
    } else {
      const list = b.lmb || [];
      clipId = list.length ? list[this.comboCount % list.length] : "punch_jab";
    }

    return this.executeCombatClip(
      clipId,
      isHeavy,
      camYaw,
      targetsOrFn,
      onMeleeImpact,
    );
  }

  executeCombatClip(clipId, isHeavy, camYaw, targetsOrFn, onMeleeImpact) {
    if (
      this.activeStrike &&
      this.activeStrike.elapsed < this.activeStrike.duration * 0.6
    )
      return false;

    this.inCover = false;
    this.coverData = null;
    this.isCrouching = false;
    this.queuedAttack = null;

    const clipObj = animLibrary.getClip(clipId);
    const targets = this.resolveTargetList(targetsOrFn);
    const fwdX = -Math.sin(camYaw);
    const fwdZ = -Math.cos(camYaw);

    let bestTarget = null;
    let bestScore = Infinity;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const dx = t.pos.x - this.mesh.position.x;
      const dz = t.pos.z - this.mesh.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 8.5 || dist < 0.01) continue;
      const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
      const score = dist - dot * 3.6;
      if (score < bestScore) {
        bestScore = score;
        bestTarget = t;
      }
    }

    this.lockedTarget = bestTarget;
    const duration = Math.max(0.24, clipObj.duration || 0.36);
    const hitRatio = clipObj.hitTime ?? 0.42;
    this.attackTrackTimer = Math.max(0.18, duration * hitRatio + 0.05);

    if (bestTarget) {
      const dx = bestTarget.pos.x - this.mesh.position.x;
      const dz = bestTarget.pos.z - this.mesh.position.z;
      this.heading = Math.atan2(-dx, -dz);
      this.mesh.rotation.y = this.heading;
    } else {
      this.heading = camYaw;
      this.mesh.rotation.y = this.heading;
    }

    this.anim.playAction(clipId);

    this.activeStrike = {
      clip: clipObj,
      elapsed: 0,
      duration,
      hitStart: duration * Math.max(0.18, hitRatio - 0.14),
      hitEnd: duration * Math.min(0.92, hitRatio + 0.32),
      hitRefs: new Set(),
      isHeavy: isHeavy || !this.isGrounded,
      targetsOrFn,
      onMeleeImpact: onMeleeImpact || this.fallbackOnMeleeImpact,
    };

    return true;
  }

  updateActiveStrike(delta) {
    const s = this.activeStrike;
    if (!s) return;

    s.elapsed += delta;

    if (s.elapsed >= s.hitStart && s.elapsed <= s.hitEnd) {
      const liveTargets = this.resolveTargetList(s.targetsOrFn);
      const strikeFwdX = -Math.sin(this.heading);
      const strikeFwdZ = -Math.cos(this.heading);
      const impactCb = s.onMeleeImpact || this.fallbackOnMeleeImpact;

      for (let i = 0; i < liveTargets.length; i++) {
        const t = liveTargets[i];
        if (!t || !t.pos || s.hitRefs.has(t.ref)) continue;

        const dx = t.pos.x - this.mesh.position.x;
        const dz = t.pos.z - this.mesh.position.z;
        const dist = Math.hypot(dx, dz);

        const isLocked = this.lockedTarget && this.lockedTarget.ref === t.ref;
        const dot =
          dist > 0.01 ? (dx / dist) * strikeFwdX + (dz / dist) * strikeFwdZ : 1;

        if (
          (isLocked && dist < 3.6) ||
          (dist < 3.1 && dot > -0.25) ||
          dist < 1.85
        ) {
          s.hitRefs.add(t.ref);
          this.comboCount++;
          this.comboResetTimer = 4.5;

          const dirX = dist > 0.05 ? dx / dist : strikeFwdX;
          const dirZ = dist > 0.05 ? dz / dist : strikeFwdZ;
          const hitDir = new THREE.Vector3(dirX, 0.18, dirZ).normalize();
          const mult = this.superPunch ? 3.5 : 1.0;
          const dmg = (s.clip.damage || (s.isHeavy ? 42 : 30)) * mult;
          const kb =
            (s.clip.knockback || (s.isHeavy ? 16 : 9)) *
            (this.superPunch ? 2.4 : 1.0);
          const hitZone = s.clip.hitZone || (s.isHeavy ? "torso" : "head");
          const impactClip =
            s.clip.impactClip ||
            (s.isHeavy ? "impact_gut_fold" : "impact_head_snap");
          const ragdollDelay = s.clip.ragdollDelay ?? 0.22;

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

    if (this.queuedAttack && s.elapsed >= s.duration * 0.62) {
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

  applyWeaponUpperBodyPose(delta, camPitch, isAiming) {
    const r = this.rig;
    const weapon = this.activeWeapon;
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

    let boltWave = 0;
    if (this.boltTimer > 0) {
      this.boltTimer = Math.max(0, this.boltTimer - delta);
      const elapsed = 0.68 - this.boltTimer;
      if (elapsed > 0.18 && elapsed < 0.6) {
        boltWave = Math.sin(((elapsed - 0.18) / 0.42) * Math.PI);
      }
    }

    if (this.inCover && !this.isPeeking) {
      r.spine.rotation.y = -0.15 - pelvisYaw;
      r.rightArm.rotation.set(0.45, 0.18, 0.05);
      r.rElbow.rotation.x = 1.25;
      r.leftArm.rotation.set(0.55, -0.25, -0.05);
      r.lElbow.rotation.x = 1.35;
      this.gunSocket.rotation.set(-Math.PI / 2, 0, 0);
      this.gunSocket.position.set(0, 0, 0);
      return;
    }

    const pitch = THREE.MathUtils.clamp(camPitch, -0.55, 0.65);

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
  }

  getEyeHeight() {
    const low =
      this.isCrouching ||
      this.rollTimer > 0 ||
      (this.inCover && this.coverData?.type === "low" && !this.isPeeking);
    return low ? 1.05 : 1.65;
  }

  isLowProfile() {
    return (
      this.isCrouching ||
      this.rollTimer > 0 ||
      (this.inCover && this.coverData?.type === "low" && !this.isPeeking)
    );
  }

  // Visible Animated Rider Pose on the Superbike Seat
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
    for (let s = 0; s < WEAPON_SLOTS.length; s++) {
      if (this.justPressed(input, `Digit${s + 1}`)) {
        this.equipWeapon(WEAPON_SLOTS[s]);
      }
    }

    const isGun = this.getActiveWeaponDef().isGun;
    const isAiming = input.isMouseDown(2) && isGun;

    // Guarantee gunSocket & active weapon mesh stay visible on foot (even after riding bike / cheats!)
    this.gunSocket.visible = isGun;
    if (isGun) {
      const activeMesh = this.ensureWeaponMesh(this.activeWeapon);
      if (activeMesh && !activeMesh.visible) activeMesh.visible = true;
    }

    if (
      this.justPressed(input, "KeyC") &&
      this.isGrounded &&
      !this.inCover &&
      this.rollTimer <= 0
    ) {
      this.isCrouching = !this.isCrouching;
    }

    if (
      this.justPressed(input, "KeyQ") &&
      this.isGrounded &&
      this.rollTimer <= 0
    ) {
      if (this.inCover) {
        this.inCover = false;
        this.coverData = null;
      } else {
        const cov = CoverSystem.findNearestCover(
          this.mesh.position,
          chunkManager,
          carMeshes,
        );
        if (cov) {
          this.inCover = true;
          this.coverData = cov;
          this.isCrouching = cov.type === "low";
        }
      }
    }

    if (this.rollCooldown > 0) this.rollCooldown -= delta;
    const spaceJust = this.justPressed(input, "Space");
    const rollKeyJust =
      this.justPressed(input, "KeyX") || this.justPressed(input, "AltLeft");

    if (
      (rollKeyJust || (spaceJust && isAiming)) &&
      this.isGrounded &&
      this.rollCooldown <= 0 &&
      this.rollTimer <= 0
    ) {
      this.startCombatRoll(input, camYaw);
    } else if (spaceJust && this.isGrounded && this.rollTimer <= 0) {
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

    const groundY = getWalkSurfaceY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y,
    );
    if (!this.isGrounded) {
      this.airTime += delta;
      const grav = this.superJump ? 10.5 : 22.5;
      this.vy -= grav * delta;
      this.mesh.position.y += this.vy * delta;
      if (this.mesh.position.y <= groundY) {
        this.mesh.position.y = groundY;
        this.vy = 0;
        this.isGrounded = true;
        if (this.airTime > 0.25 && !this.anim.isActionPlaying()) {
          const landClip = animLibrary.bindings?.events?.onLand || "jump_land";
          this.anim.playAction(landClip);
        }
        this.airTime = 0;
      }
    } else {
      this.mesh.position.y = groundY;
    }

    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= delta;
      if (this.comboResetTimer <= 0) this.comboCount = 0;
    }

    if (this.attackTrackTimer > 0) {
      this.attackTrackTimer -= delta;
      if (this.lockedTarget && this.lockedTarget.pos) {
        const dx = this.lockedTarget.pos.x - this.mesh.position.x;
        const dz = this.lockedTarget.pos.z - this.mesh.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05 && dist < 8.5) {
          this.heading = Math.atan2(-dx, -dz);
          this.mesh.rotation.y = this.heading;
          if (dist > 1.15) {
            const step = Math.min(dist - 1.08, 22 * delta);
            this.mesh.position.x += (dx / dist) * step;
            this.mesh.position.z += (dz / dist) * step;
          }
        }
      }
    }

    this.updateActiveStrike(delta);

    let moveFwd = 0;
    let moveRight = 0;
    if (input.isPressed("KeyW") || input.isPressed("ArrowUp")) moveFwd += 1;
    if (input.isPressed("KeyS") || input.isPressed("ArrowDown")) moveFwd -= 1;
    if (input.isPressed("KeyD") || input.isPressed("ArrowRight"))
      moveRight += 1;
    if (input.isPressed("KeyA") || input.isPressed("ArrowLeft")) moveRight -= 1;

    this.isPeeking = this.inCover && isAiming;

    if (this.inCover && (moveFwd !== 0 || moveRight !== 0)) {
      this.inCover = false;
      this.coverData = null;
      this.isCrouching = false;
    }

    const isHeavyGun =
      this.activeWeapon === "rpg" || this.activeWeapon === "flamethrower";
    const isSprinting =
      !this.isCrouching &&
      !isAiming &&
      !isHeavyGun &&
      (input.isPressed("ShiftLeft") || input.isPressed("ShiftRight")) &&
      (moveFwd !== 0 || moveRight !== 0);
    const hasInput =
      !this.inCover &&
      this.attackTrackTimer <= 0 &&
      this.rollTimer <= 0 &&
      (moveFwd !== 0 || moveRight !== 0);

    let turnRate = 0;
    if (this.rollTimer > 0) {
      this.rollTimer = Math.max(0, this.rollTimer - delta);
      const rollSpd = 10.6 * (0.45 + 0.55 * (this.rollTimer / 0.54));
      this.mesh.position.x += this.rollDirX * rollSpd * delta;
      this.mesh.position.z += this.rollDirZ * rollSpd * delta;
      this.vx = this.rollDirX * 3.0;
      this.vz = this.rollDirZ * 3.0;
    } else if (this.inCover && this.coverData) {
      this.vx = 0;
      this.vz = 0;
      const k = 1 - Math.exp(-14 * delta);
      this.mesh.position.x = THREE.MathUtils.lerp(
        this.mesh.position.x,
        this.coverData.x,
        k,
      );
      this.mesh.position.z = THREE.MathUtils.lerp(
        this.mesh.position.z,
        this.coverData.z,
        k,
      );
      this.heading = this.isPeeking
        ? camYaw
        : Math.atan2(-this.coverData.nx, -this.coverData.nz);
      this.mesh.rotation.y = this.heading;
    } else if (this.attackTrackTimer <= 0) {
      const isPureStrafe =
        isGun && !isSprinting && Math.abs(moveRight) > 0 && moveFwd <= 0;
      const speedMult =
        (this.superSpeed ? 1.85 : 1.0) * (isHeavyGun ? 0.84 : 1.0);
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

      const accelRate = !this.isGrounded
        ? 4.5
        : hasInput
          ? isSprinting
            ? 9.5
            : 14.0
          : 16.5;
      const ak = 1 - Math.exp(-accelRate * delta);
      this.vx = THREE.MathUtils.lerp(this.vx, tvx, ak);
      this.vz = THREE.MathUtils.lerp(this.vz, tvz, ak);

      this.mesh.position.x += this.vx * delta;
      this.mesh.position.z += this.vz * delta;

      const freeOrient = (!isGun || isSprinting) && !isAiming && hasInput;
      const targetYaw = freeOrient ? Math.atan2(-this.vx, -this.vz) : camYaw;
      const angleDiff = Math.atan2(
        Math.sin(targetYaw - this.heading),
        Math.cos(targetYaw - this.heading),
      );
      turnRate = angleDiff;
      this.heading +=
        angleDiff * (1 - Math.exp(-(freeOrient ? 13 : 18) * delta));
      this.mesh.rotation.y = this.heading;
    }

    const horizSpd = Math.hypot(this.vx, this.vz);
    const targetLeanX =
      this.rollTimer > 0
        ? 0
        : !this.isGrounded
          ? -0.08
          : isSprinting
            ? -0.1
            : horizSpd > 0.8
              ? -0.04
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
    this.rigGroup.rotation.z = this.bodyBankZ;

    const isMoving = horizSpd > 0.35;
    if (!this.isGrounded) {
      this.anim.setBase("jump", 1.0);
    } else if (this.isLowProfile()) {
      this.anim.setBase(
        isMoving ? "crouch_walk" : "crouch",
        isMoving ? THREE.MathUtils.clamp(horizSpd / 2.6, 0.75, 1.5) : 1.0,
      );
    } else if (isMoving) {
      const cFwdX = -Math.sin(this.heading);
      const cFwdZ = -Math.cos(this.heading);
      const cRightX = Math.cos(this.heading);
      const cRightZ = -Math.sin(this.heading);
      const localFwd = this.vx * cFwdX + this.vz * cFwdZ;
      const localRight = this.vx * cRightX + this.vz * cRightZ;

      if (Math.abs(localRight) > Math.abs(localFwd) * 0.9 && !isSprinting) {
        this.anim.setBase(
          localRight > 0 ? "strafe_right" : "strafe_left",
          THREE.MathUtils.clamp(horizSpd / 3.3, 0.85, 1.55),
        );
      } else if (localFwd < -0.5) {
        this.anim.setBase(
          "walk_back",
          THREE.MathUtils.clamp(horizSpd / 3.5, 0.8, 1.45),
        );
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
      this.anim.setBase(isGun ? "idle" : "idle_guard", 1.0);
    }

    this.anim.update(delta);

    if (isGun && !this.anim.isActionPlaying() && this.rollTimer <= 0) {
      this.applyWeaponUpperBodyPose(delta, camPitch, isAiming);
    }

    if (this.flashTimer > 0) {
      this.flashTimer -= delta;
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
        this.muzzleLight.intensity = 0;
      }
    }
  }
}
