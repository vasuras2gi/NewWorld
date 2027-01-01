import { canGuard, duckAvoids, isDucking, meleeContact, receiveBlow, reelFrom, stumble } from "../engine/MeleeBalance";
import { worldFlash } from "../entities/MuzzleFX";
import * as THREE from 'three';
import { animLibrary } from '../animation/AnimationClips';
import { COP_UNIFORM } from '../entities/HumanLooks';
import { CharacterFactory } from '../entities/CharacterFactory';
import { VehicleFactory, VEHICLE_SPECS } from '../entities/VehicleFactory';
import { buildWeaponMesh } from '../entities/WeaponDefs';
import { CoverSystem } from '../physics/CoverSystem';
import { BloodFX } from '../entities/BloodFX';
import {
  AnimationController,
  createEmptyPose,
} from '../animation/AnimationController';
import { getTerrainHeight, getTerrainSlope, ROAD_CONFIG } from './Terrain';
const groundAt = (x, z, refY = 0) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, refY) : getTerrainHeight(x, z)); // the road, kerb or floor, not the bare soil
import { probeVault, startVault, stepVault } from './Vault';
import { canClimb, climbFloor, stepClimber } from './Climbers';

const COP_MELEE_MOVES = ['punch_cross', 'kick_front', 'punch_hook'];
const SHOOT_DOWNED_POSES = ['downed_back_shoot', 'downed_side_shoot', 'downed_kneel_shoot'];

const nearestRoadCenter = (v, size) => Math.floor(v / size) * size + size * 0.5;

const COP_APPEARANCE = {
  shirt: COP_UNIFORM.shirt,
  pants: COP_UNIFORM.pants,
  skin: 0xf1c29b,
  hair: 0x1c1614,
  gender: 'male',
  hasGlasses: false,
  isPolice: true,
};

function createHitSpring() {
  return {
    sX: 0, sY: 0, sZ: 0, vsX: 0, vsY: 0, vsZ: 0,
    hX: 0, hY: 0, vhX: 0, vhY: 0,
    laX: 0, raX: 0, vlaX: 0, vraX: 0,
  };
}

export class PoliceManager {
  constructor(scene, ragdollSystem = null, maxCops = 5) {
    this.scene = scene;
    this.ragdollSystem = ragdollSystem;
    this.wantedLevel = 0;
    this.crimeHeat = 0;
    this.neverWanted = false;
    this.lastCrimeTime = 0;
    this.cooldownTimer = 0;
    this.sirenTime = 0;
    this.units = [];
    // real headlight beams for parked police cars (pooled, constant count so shaders never recompile)
    this.headSpots = [];
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.SpotLight(0xfff1c8, 0, 52, Math.PI / 4.4, 0.6, 1.3);
      sp.castShadow = false;
      sp.target = new THREE.Object3D();
      scene.add(sp, sp.target);
      this.headSpots.push(sp);
    }

    this._activeCarsBuf = [];
    this._shootableBuf = [];
    this._ragdollPoseBuf = createEmptyPose();

    this.dummy = new THREE.Object3D();
    this.tempDir = new THREE.Vector3();
    this.tempMuzzle = new THREE.Vector3();
    this.prevBulletPos = new THREE.Vector3();
    this.losStart = new THREE.Vector3();
    this.losEnd = new THREE.Vector3();

    this.hpBgGeo = new THREE.PlaneGeometry(0.68, 0.09);
    this.hpFillGeo = new THREE.PlaneGeometry(0.64, 0.06);
    this.hpFillGeo.translate(0.32, 0, 0);
    this.hpBgMat = new THREE.MeshBasicMaterial({ color: 0x090d16, side: THREE.DoubleSide });

    this.redSirenMat = new THREE.MeshBasicMaterial({ color: 0x330000, toneMapped: false });
    this.blueSirenMat = new THREE.MeshBasicMaterial({ color: 0x001133, toneMapped: false });


    this.maxBullets = 24;
    this.bulletMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.045, 0.045, 1.5),
      new THREE.MeshBasicMaterial({ color: 0xffd45a, toneMapped: false }), // warm tracer
      this.maxBullets
    );
    this.bulletMesh.frustumCulled = false;
    this.bullets = [];
    for (let i = 0; i < this.maxBullets; i++) {
      this.bullets.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        life: 0,
        age: 0,
        onPlayerHit: null,
      });
      this.hideBullet(i);
    }
    this.bulletMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.bulletMesh);

    const weaponLoadouts = ['pistol', 'pistol', 'shotgun', 'rifle', 'rifle'];

    for (let i = 0; i < maxCops; i++) {
      const car = VehicleFactory.createVehicle('police', 0x1f2736, {
        redSirenMat: this.redSirenMat,
        blueSirenMat: this.blueSirenMat,
        sharedLights: true,
      });
      car.rotation.order = 'YXZ';

      const isPatrol = i < 2;
      car.visible = isPatrol;
      this.scene.add(car);

      const weaponId = weaponLoadouts[i];
      const rig = CharacterFactory.createHumanoid({
        role: 'police',
        shirtColor: COP_UNIFORM.shirt,
        pantsColor: COP_UNIFORM.pants,
        skinColor: 0xf1c29b,
      });
      const officer = rig.group;

      const weaponSocket = new THREE.Group();
      weaponSocket.rotation.x = -Math.PI / 2;
      const { group: gunMesh, muzzleZ } = buildWeaponMesh(weaponId);
      const flash = worldFlash();
      flash.position.set(0, 0.05, muzzleZ);
      flash.visible = false;
      weaponSocket.add(gunMesh, flash);
      rig.rHandSocket.add(weaponSocket);

      const hpGroup = new THREE.Group();
      hpGroup.position.y = 2.08;
      hpGroup.visible = false;
      const hpBg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
      const hpFillMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide });
      const hpFill = new THREE.Mesh(this.hpFillGeo, hpFillMat);
      hpFill.position.set(-0.32, 0, 0.005);
      hpGroup.add(hpBg, hpFill);
      officer.add(hpGroup);

      officer.visible = false;
      this.scene.add(officer);

      const unit = {
        car,
        carMaxHp: VEHICLE_SPECS.police.maxHp,
        carHp: VEHICLE_SPECS.police.maxHp,
        carDestroyed: false,
        carSpeed: 0,
        parkTargetYaw: 0,
        doorCloseTimer: 0,
        smokeTimer: 0,
        doorTarget: 0,
        isHijackFrozen: false,
        officer,
        rig,
        anim: new AnimationController(rig),
        hpBar: { group: hpGroup, fill: hpFill, fillMat: hpFillMat },
        weaponSocket,
        flash,
        weaponId,
        hasWeapon: true,
        maxHp: 100,
        hp: 100,

        // Locational Limb Disability & Cumulative Trauma
        zoneTrauma: { head: 0, torso: 0, lArm: 0, rArm: 0, lLeg: 0, rLeg: 0 },
        legInjured: null,
        lLegDisabled: false,
        rLegDisabled: false,
        lArmDisabled: false,
        rArmDisabled: false,
        armInjured: false,

        // Live Rig-Driven Ragdoll + Unconscious KO State
        liveRagdoll: null,
        ragdollRootYaw: 0,
        isUnconscious: false,
        koTimer: 0,
        knockdownElapsed: 0,
        settleTimer: 0,
        downedAfterKnockdown: false,

        // Procedural 2nd-Order Spring-Damper Hit Physics
        hitSpring: createHitSpring(),

        vx: 0,
        vz: 0,
        staggerTimer: 0,
        knockdownTimer: 0,
        getupTimer: 0,
        meleeCooldown: 0.7,
        downedPose: 'downed_back_shoot',
        aimYaw: 0,
        groundRecoil: 0,
        tactic: 'flank',
        tacticTimer: 1.6,
        coverTravelTimer: 0,
        coverCooldown: 0,
        lockedCoverX: 0,
        lockedCoverZ: 0,
        burstLeft: 3,
        flankSide: i % 2 === 0 ? 1 : -1,
        rollTimer: 0,
        rollDirX: 0,
        rollDirZ: 0,
        npcTarget: null,
        active: isPatrol,
        isPatrolUnit: isPatrol,
        carState: isPatrol ? 'patrol' : 'chase',
        officerState: 'in_car',
        gunMesh: weaponSocket, // put away while he climbs
        pk: i % 5 === 1 || i % 5 === 3, // two in five can follow up walls and over roofs
        patrolAxis: i === 0 ? 'z' : 'x',
        patrolDir: i === 0 ? 1 : -1,
        speed: 22 + i * 1.6,
        shootCooldown: 0.9,
        flashTimer: 0,
        downedTimer: 0,
        dyingTimer: 0,
        deathData: null,
        respawnTimer: 0,
      };

      if (isPatrol) {
        this.placePatrolOnAvenue(unit, 0, 35, i === 0 ? -45 : 65);
      }
      this.units.push(unit);
    }
  }

  releaseLiveRagdoll(u) {
    if (u.liveRagdoll && this.ragdollSystem) {
      this.ragdollSystem.release(u.liveRagdoll);
    }
    u.liveRagdoll = null;
  }

  resetOfficerHealthAndLimbs(u) {
    this.releaseLiveRagdoll(u);
    u.hp = u.maxHp;
    u.hasWeapon = true;
    if (u.weaponSocket) u.weaponSocket.visible = true;
    u.legInjured = null;
    u.lLegDisabled = false;
    u.rLegDisabled = false;
    u.lArmDisabled = false;
    u.rArmDisabled = false;
    u.armInjured = false;
    u.isUnconscious = false;
    u.balance = null;
    u.collapse = u.anim.dizzy = null;
    u.duckUntil = 0;
    u.koTimer = 0;
    u.downedAfterKnockdown = false;
    u.knockdownElapsed = 0;
    u.settleTimer = 0;
    u.anim.ragdollBlend = 0;
    BloodFX.clear(u.rig);
    const zt = u.zoneTrauma;
    zt.head = zt.torso = zt.lArm = zt.rArm = zt.lLeg = zt.rLeg = 0;
    const sp = u.hitSpring;
    sp.sX = sp.sY = sp.sZ = sp.vsX = sp.vsY = sp.vsZ = 0;
    sp.hX = sp.hY = sp.vhX = sp.vhY = 0;
    sp.laX = sp.raX = sp.vlaX = sp.vraX = 0;
  }

  injectHitSpring(u, hitZone, hitDir, knockback) {
    const sp = u.hitSpring;
    const power = THREE.MathUtils.clamp(knockback * 0.55, 2.5, 9.5);
    const yaw = u.officer.rotation.y;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const localFwd = (hitDir.x || 0) * fwdX + (hitDir.z || 0) * fwdZ;
    const localRight = (hitDir.x || 0) * rightX + (hitDir.z || 0) * rightZ;

    if (hitZone === 'head') {
      sp.vhX += -localFwd * power * 1.45;
      sp.vhY += localRight * power * 1.6;
      sp.vsX += -localFwd * power * 0.55;
    } else if (hitZone === 'lArm') {
      sp.vlaX -= power * 1.8;
      sp.vsY += power * 1.3;
      sp.vsZ -= power * 0.45;
    } else if (hitZone === 'rArm') {
      sp.vraX -= power * 1.8;
      sp.vsY -= power * 1.3;
      sp.vsZ += power * 0.45;
    } else {
      sp.vsX += -localFwd * power * 1.1;
      sp.vsZ += -localRight * power * 0.65;
      sp.vhX += localFwd * power * 0.5;
    }
  }

  applyProceduralJointPhysics(u, delta) {
    const dt = Math.min(delta, 0.033);
    const sp = u.hitSpring;
    const k = 95;
    const c = 14;

    const step = (val, vel) => {
      const acc = -k * val - c * vel;
      const nv = vel + acc * dt;
      return [THREE.MathUtils.clamp(val + nv * dt, -0.85, 0.85), nv];
    };

    [sp.sX, sp.vsX] = step(sp.sX, sp.vsX);
    [sp.sY, sp.vsY] = step(sp.sY, sp.vsY);
    [sp.sZ, sp.vsZ] = step(sp.sZ, sp.vsZ);
    [sp.hX, sp.vhX] = step(sp.hX, sp.vhX);
    [sp.hY, sp.vhY] = step(sp.hY, sp.vhY);
    [sp.laX, sp.vlaX] = step(sp.laX, sp.vlaX);
    [sp.raX, sp.vraX] = step(sp.raX, sp.vraX);

    const r = u.rig;
    r.spine.rotation.x += sp.sX;
    r.spine.rotation.y += sp.sY;
    r.spine.rotation.z += sp.sZ;
    r.head.rotation.x += sp.hX;
    r.head.rotation.y += sp.hY;
    r.leftArm.rotation.x += sp.laX;
    r.rightArm.rotation.x += sp.raX;

    if (u.rArmDisabled && u.officerState !== 'downed') {
      r.rightArm.rotation.set(-0.08 + sp.raX * 0.5, 0.14, 0.24);
      r.rElbow.rotation.x = 0.26;
    }
    if (u.lArmDisabled && u.officerState !== 'downed') {
      r.leftArm.rotation.set(-0.08 + sp.laX * 0.5, -0.14, -0.24);
      r.lElbow.rotation.x = 0.26;
    }
  }

  // Live Rig-Driven Ragdoll (Officer keeps Police Cap, Uniform & Badge intact during entire fall!)
  enterLiveKnockdown(u, hitDir, knockback, hitZone, goDownedAfter = false, unconscious = false, reaction = null) {
    u.collapse = u.anim.dizzy = null;
    u.officerState = 'knockdown';
    u.downedAfterKnockdown = goDownedAfter;
    u.isUnconscious = unconscious;
    u.koTimer = unconscious ? 3.5 + Math.random() * 1.7 : 0;
    u.knockdownElapsed = 0;
    u.settleTimer = 0;
    u.vx = 0;
    u.vz = 0;
    u.hpBar.group.visible = false;
    u.anim.stopOverlays();

    if (this.ragdollSystem) {
      this.releaseLiveRagdoll(u);
      u.ragdollRootYaw = u.officer.rotation.y;
      const kb = reaction?.speed ?? Math.min(13.5, Math.max(5.5, knockback * 0.72));
      u.liveRagdoll = this.ragdollSystem.spawn(
        u.officer.position,
        u.officer.rotation.y,
        {
          x: (hitDir.x || 0) * kb,
          y: reaction?.lift ?? (hitZone === 'lLeg' || hitZone === 'rLeg' ? 2.8 : 2.2),
          z: (hitDir.z || 0) * kb,
        },
        COP_APPEARANCE,
        hitZone,
        u.rig,
        { isLiveKnockdown: true, isUnconscious: unconscious, drive: this._corpseDrive(u) }
      );
      if (u.liveRagdoll) {
        u.officer.visible = true;
        return;
      }
    }

    u.knockdownTimer = 0.9;
    u.downedPose = 'downed_back_shoot';
    u.anim.setBase('downed_back_shoot', 1.0);
    u.anim.playImpact('collapse_back');
  }

  executeFinisherKill(unit, hitDir, knockback, hitZone, pickupManager, goreOpts = {}) {
    this.releaseLiveRagdoll(unit);
    unit.hp = 0;
    this.finalizeOfficerDeath(unit, hitDir, knockback, hitZone, pickupManager, goreOpts);
  }

  enterLockedCover(u, targetPos) {
    const carToTgtX = targetPos.x - u.car.position.x;
    const carToTgtZ = targetPos.z - u.car.position.z;
    const len = Math.hypot(carToTgtX, carToTgtZ) || 1;
    u.lockedCoverX = u.car.position.x - (carToTgtX / len) * 2.65;
    u.lockedCoverZ = u.car.position.z - (carToTgtZ / len) * 2.65;
    u.tactic = 'cover_hide';
    u.tacticTimer = 1.0 + Math.random() * 0.7;
    u.coverTravelTimer = 0;
  }

  placePatrolOnAvenue(unit, refX, refZ, alongOffset = null) {
    const S = ROAD_CONFIG.chunkSize;
    const lane = ROAD_CONFIG.laneOffset;
    const roadX = nearestRoadCenter(refX, S);
    const roadZ = nearestRoadCenter(refZ, S);
    const offset = alongOffset !== null ? alongOffset : (Math.random() > 0.5 ? 72 : -72);

    let x, z, yaw;
    if (unit.patrolAxis === 'z') {
      x = roadX + (unit.patrolDir === 1 ? -lane : lane);
      z = refZ + offset;
      yaw = unit.patrolDir === 1 ? Math.PI : 0;
    } else {
      z = roadZ + (unit.patrolDir === 1 ? lane : -lane);
      x = refX + offset;
      yaw = unit.patrolDir === 1 ? -Math.PI / 2 : Math.PI / 2;
    }

    const y = groundAt(x, z);
    const sl = getTerrainSlope(x, z, yaw);
    unit.car.position.set(x, y, z);
    unit.car.rotation.set(sl.pitch, yaw, sl.roll);
  }

  // a police car is a 4.6 m box, not a circle: test three circles along its axis so a corner never ends up inside a wall
  carWorldCollide(car, cm) {
    const sin = Math.sin(car.rotation.y), cos = Math.cos(car.rotation.y);
    let sx = 0, sz = 0, n = 0;
    for (let pass = 0; pass < 2; pass++) {
      sx = 0; sz = 0; n = 0;
      for (const o of [-1.9, 0, 1.9]) {
        const x = car.position.x + sin * o, z = car.position.z + cos * o;
        const r = cm.resolveCollision(x, z, 1.3, car.position.y);
        if (r.hit) { sx += r.x - x; sz += r.z - z; n++; }
      }
      if (!n) break;
      car.position.x += sx / n; car.position.z += sz / n;
    }
  }

  // two patrol cars never stand inside each other: they slide apart along the line between them
  keepCarsApart(delta, cm) {
    const U = this.units;
    for (let i = 0; i < U.length; i++) {
      if (!U[i].active || !U[i].car.visible) continue;
      for (let j = i + 1; j < U.length; j++) {
        if (!U[j].active || !U[j].car.visible) continue;
        const a = U[i].car, b = U[j].car, dx = b.position.x - a.position.x, dz = b.position.z - a.position.z, d = Math.hypot(dx, dz);
        if (d > 5 || Math.abs(a.position.y - b.position.y) > 2.5) continue;
        // seen along a: clear when 2.3 m beside it or 4.9 m in front / behind
        const s = Math.sin(a.rotation.y), k = Math.cos(a.rotation.y), lx = dx * k - dz * s, lz = dx * s + dz * k;
        const px = 2.3 - Math.abs(lx), pz = 4.9 - Math.abs(lz);
        if (px <= 0 || pz <= 0) continue;
        const m = Math.min(Math.min(px, pz), Math.max(5 * delta, px * 0.2)), sx = px < pz ? (lx < 0 ? -m : m) : 0, sz = px < pz ? 0 : lz < 0 ? -m : m;
        b.position.x += sx * k + sz * s; b.position.z += -sx * s + sz * k;
        if (cm) this.carWorldCollide(b, cm);
      }
    }
  }

  snapCarToTerrain(car, delta, moveDist = 0) {
    const gy = groundAt(car.position.x, car.position.z, car.position.y);
    car.position.y = THREE.MathUtils.lerp(car.position.y, gy, 1 - Math.exp(-16 * delta));
    const slope = getTerrainSlope(car.position.x, car.position.z, car.rotation.y);
    car.rotation.x = THREE.MathUtils.lerp(car.rotation.x, slope.pitch, 1 - Math.exp(-10 * delta));
    car.rotation.z = THREE.MathUtils.lerp(car.rotation.z, slope.roll, 1 - Math.exp(-10 * delta));

    const ud = car.userData;
    if (moveDist > 0.001 && ud?.wheels) {
      const spin = moveDist * 2.8;
      ud.wheels[0].rotation.x -= spin;
      ud.wheels[1].rotation.x -= spin;
      ud.wheels[2].rotation.x -= spin;
      ud.wheels[3].rotation.x -= spin;
    }
  }

  pushOfficerOutOfCar(officerPos, car) {
    const dx = officerPos.x - car.position.x;
    const dz = officerPos.z - car.position.z;
    if (dx * dx + dz * dz > 14) return;

    const rot = car.rotation.y;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;

    const halfW = 1.15;
    const halfL = 2.28;
    const r = 0.48;
    const cx = Math.max(-halfW, Math.min(lx, halfW));
    const cz = Math.max(-halfL, Math.min(lz, halfL));
    const dlx = lx - cx;
    const dlz = lz - cz;
    const dSq = dlx * dlx + dlz * dlz;

    if (dSq < r * r) {
      let pushX = 0;
      let pushZ = 0;
      if (dSq < 1e-6) {
        const penX = halfW - Math.abs(lx);
        const penZ = halfL - Math.abs(lz);
        if (penX < penZ) pushX = (lx >= 0 ? 1 : -1) * (penX + r);
        else pushZ = (lz >= 0 ? 1 : -1) * (penZ + r);
      } else {
        const dist = Math.sqrt(dSq);
        const overlap = r - dist;
        pushX = (dlx / dist) * overlap;
        pushZ = (dlz / dist) * overlap;
      }
      officerPos.x += pushX * cos + pushZ * sin;
      officerPos.z += -pushX * sin + pushZ * cos;
    }
  }

  findUnitByCarMesh(mesh) {
    return this.units.find((u) => u.car === mesh) || null;
  }

  findNearestHijackable(playerPos, maxDist = 4.6) {
    let best = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.active || !u.car.visible || u.carDestroyed) continue;
      const dx = u.car.position.x - playerPos.x;
      const dz = u.car.position.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = u;
      }
    }
    return best;
  }

  completeHijack(unit) {
    const info = {
      type: 'police',
      colorHex: 0x1f2736,
      hp: unit.carHp,
      pos: unit.car.position.clone(),
      heading: unit.car.rotation.y,
    };
    unit.carHp = unit.carMaxHp;
    unit.carDestroyed = false;
    unit.doorTarget = 0;
    unit.isHijackFrozen = false;
    VehicleFactory.applyVisualDamage(unit.car, 1.0);
    if (unit.isPatrolUnit) {
      this.placePatrolOnAvenue(unit, info.pos.x + 95, info.pos.z + 95);
      unit.carState = 'patrol';
    } else {
      const rx = info.pos.x + 110;
      const rz = info.pos.z + 110;
      unit.car.position.set(rx, groundAt(rx, rz), rz);
      unit.car.rotation.set(0, 0, 0);
    }
    return info;
  }

  damagePoliceCar(unit, amount, onExplode) {
    if (!unit || unit.carDestroyed || amount <= 0) return;
    unit.carHp = Math.max(0, unit.carHp - amount);
    VehicleFactory.applyVisualDamage(unit.car, unit.carHp / unit.carMaxHp);
    if (unit.carHp <= 0) {
      unit.carDestroyed = true;
      unit.car.userData.burnId = (unit.car.userData.burnId || 0) + 1;
      unit.carState = 'parked';
      unit.carSpeed = 0;
      if (unit.officerState === 'in_car') {
        unit.officerState = 'dead';
        unit.respawnTimer = 11;
      }
      if (onExplode) onExplode(unit.car.position);
    }
  }

  applyExplosion(center, radius, pickupManager) {
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (
        !u.active ||
        (!u.officer.visible && !u.liveRagdoll) ||
        u.officerState === 'dead' ||
        u.officerState === 'dying' ||
        u.officerState === 'finisher_locked'
      )
        continue;
      const dx = u.officer.position.x - center.x;
      const dz = u.officer.position.z - center.z;
      const dist = Math.hypot(dx, dz);
      if (dist < radius) {
        const dir = { x: dist > 0.1 ? dx / dist : 1, z: dist > 0.1 ? dz / dist : 0 };
        const falloff = 1 - dist / radius;
        this.damageOfficer(
          u,
          160 * falloff,
          dir,
          22 * falloff + 8,
          pickupManager,
          'torso',
          null,
          0,
          { sourceType: 'explosion', explosive: true }
        );
      }
    }
  }

  pickDownedPose(u, hitZone) {
    if (!u.hasWeapon || u.rArmDisabled) return 'downed_writhe';
    if (hitZone === 'lLeg' || hitZone === 'rLeg') {
      return Math.random() < 0.62 ? 'downed_kneel_shoot' : 'downed_side_shoot';
    }
    return SHOOT_DOWNED_POSES[Math.floor(Math.random() * SHOOT_DOWNED_POSES.length)];
  }

  hideBullet(i) {
    this.dummy.position.set(0, -50, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    this.bulletMesh.setMatrixAt(i, this.dummy.matrix);
  }

  updateHealthBar(u, playerPos) {
    const show =
      u.officer.visible &&
      u.hp < u.maxHp &&
      u.hp > 0 &&
      u.officerState !== 'dying' &&
      u.officerState !== 'finisher_locked';
    u.hpBar.group.visible = show;
    if (!show) return;
    const ratio = THREE.MathUtils.clamp(u.hp / u.maxHp, 0.01, 1);
    u.hpBar.fill.scale.x = ratio;
    u.hpBar.fillMat.color.setHex(
      u.isUnconscious
        ? 0xa855f7
        : ratio > 0.5
          ? 0x38bdf8
          : ratio > 0.28
            ? 0xf59e0b
            : 0xef4444
    );
    const isLow = u.officerState === 'downed' || u.officerState === 'knockdown';
    u.hpBar.group.position.y = isLow
      ? (u.downedPose === 'downed_kneel_shoot' ? 1.48 : 0.95)
      : 2.08;
    u.hpBar.group.rotation.y =
      Math.atan2(playerPos.x - u.officer.position.x, playerPos.z - u.officer.position.z) - u.officer.rotation.y;
  }

  reportCrime(playerPos, severity = 10, type = 'minor') {
    if (this.neverWanted) return;

    const now = performance.now();
    const burstScale = now - this.lastCrimeTime < 800 ? 0.55 : 1.0;
    this.lastCrimeTime = now;

    let copNearby = false;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.active) continue;
      const refPos = u.officerState === 'combat' ? u.officer.position : u.car.position;
      if (Math.hypot(refPos.x - playerPos.x, refPos.z - playerPos.z) < 85) {
        copNearby = true;
        break;
      }
    }

    const witnessMult = copNearby ? 2.0 : 1.15; // the city reports crimes fast
    const gain = severity * witnessMult * burstScale;
    const maxHeatForType = type === 'cop' ? 700 : type === 'kill' ? 420 : 240;
    if (this.crimeHeat < maxHeatForType) {
      this.crimeHeat = Math.min(maxHeatForType, this.crimeHeat + gain);
    }
    this.cooldownTimer = 36;

    let targetStars = 0;
    if (this.crimeHeat >= 330) targetStars = 5;
    else if (this.crimeHeat >= 215) targetStars = 4;
    else if (this.crimeHeat >= 130) targetStars = 3;
    else if (this.crimeHeat >= 70) targetStars = 2;
    else if (this.crimeHeat >= 22) targetStars = 1;

    if (targetStars > this.wantedLevel) {
      this.wantedLevel = targetStars;
      this.activateChaseUnits(playerPos);
    }
  }

  addWantedStar(playerPos) {
    this.wantedLevel = Math.min(5, this.wantedLevel + 1);
    const thresholds = [0, 25, 72, 132, 218, 335];
    this.crimeHeat = Math.max(this.crimeHeat, thresholds[this.wantedLevel]);
    this.cooldownTimer = 28;
    this.activateChaseUnits(playerPos);
  }

  activateChaseUnits(playerPos) {
    for (let i = 0; i < this.wantedLevel; i++) {
      const u = this.units[i];
      u.npcTarget = null;
      if (!u.active || u.carState === 'patrol' || u.carDestroyed) {
        const wasPatrol = u.active && u.carState === 'patrol' && !u.carDestroyed;
        u.active = true;
        this.resetOfficerHealthAndLimbs(u);
        u.carHp = u.carMaxHp;
        u.carDestroyed = false;
        u.vx = 0;
        u.vz = 0;
        u.aimYaw = 0;
        u.groundRecoil = 0;
        u.rollTimer = 0;
        u.knockdownTimer = 0;
        u.getupTimer = 0;
        u.tactic = 'flank';
        u.tacticTimer = 1.6;
        u.coverTravelTimer = 0;
        u.coverCooldown = 0;
        u.burstLeft = 3;
        u.carState = 'chase';
        u.officerState = 'in_car';
        u.car.visible = true;
        u.officer.visible = false;
        u.hpBar.group.visible = false;
        VehicleFactory.applyVisualDamage(u.car, 1.0);
        if (!wasPatrol) {
          const angle = (i / 5) * Math.PI * 2 + Math.random();
          const sx = playerPos.x + Math.cos(angle) * 42;
          const sz = playerPos.z + Math.sin(angle) * 42;
          u.car.position.set(sx, groundAt(sx, sz), sz);
          u.car.rotation.set(0, Math.atan2(-(playerPos.x - sx), -(playerPos.z - sz)), 0);
        }
      }
    }
  }

  getActiveCarMeshes() {
    this._activeCarsBuf.length = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if ((u.active || u.linger) && u.car.visible) this._activeCarsBuf.push(u.car);
    }
    return this._activeCarsBuf;
  }

  // parked / left-behind police cars keep their headlights beaming (cinematic) and cars next to the player never pop out
  updateParkedFX(playerPos) {
    const cand = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.linger) {
        if (u.active) u.linger = false;
        else if (Math.hypot(u.car.position.x - playerPos.x, u.car.position.z - playerPos.z) > 95) { u.car.visible = false; u.linger = false; }
      }
      if (!u.car.visible || u.carDestroyed) continue;
      if ((u.active && u.carState === 'parked') || u.linger) cand.push(u);
    }
    cand.sort((a, b) => Math.hypot(a.car.position.x - playerPos.x, a.car.position.z - playerPos.z) - Math.hypot(b.car.position.x - playerPos.x, b.car.position.z - playerPos.z));
    for (let i = 0; i < this.headSpots.length; i++) {
      const sp = this.headSpots[i];
      const u = cand[i];
      if (!u) { sp.intensity = 0; continue; }
      const yaw = u.car.rotation.y;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      sp.position.set(u.car.position.x + fx * 2.0, u.car.position.y + 0.95, u.car.position.z + fz * 2.0);
      sp.target.position.set(u.car.position.x + fx * 22, u.car.position.y + 0.2, u.car.position.z + fz * 22);
      sp.target.updateMatrixWorld();
      sp.intensity = 34;
    }
    return cand.length;
  }

  getShootableOfficers() {
    this._shootableBuf.length = 0;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (
        u.active &&
        Number.isFinite(u.officer.position.x + u.officer.position.z) &&
        (u.officer.visible || u.liveRagdoll) &&
        (u.officerState === 'combat' ||
          u.officerState === 'stagger' ||
          u.officerState === 'knockdown' ||
          u.officerState === 'getup' ||
          u.officerState === 'downed')
      ) {
        this._shootableBuf.push(u);
      }
    }
    return this._shootableBuf;
  }

  damageOfficer(
    unit,
    amount,
    hitDir,
    knockback = 14,
    pickupManager = null,
    hitZone = 'torso',
    impactClip = null,
    ragdollDelay = 0.24,
    goreOpts = null
  ) {
    if (
      unit.officerState === 'dead' ||
      unit.officerState === 'dying' ||
      unit.officerState === 'in_car' ||
      unit.officerState === 'finisher_locked'
    )
      return;

    if (goreOpts?.sourceType === 'melee' && duckAvoids(unit.anim, hitZone, goreOpts.moveId))
      return { dodged: true };
    const zoneKey = unit.zoneTrauma[hitZone] !== undefined ? hitZone : 'torso';
    unit.zoneTrauma[zoneKey] += amount;
    const zTrauma = unit.zoneTrauma[zoneKey];

    let limbSwept = false;
    if (hitZone === 'lLeg' && zTrauma >= 22) {
      unit.legInjured = 'left';
      if (!unit.lLegDisabled) {
        unit.lLegDisabled = true;
        limbSwept = true;
      }
    }
    if (hitZone === 'rLeg' && zTrauma >= 22) {
      unit.legInjured = 'right';
      if (!unit.rLegDisabled) {
        unit.rLegDisabled = true;
        limbSwept = true;
      }
    }
    if (hitZone === 'rArm' && zTrauma >= 26 && !unit.rArmDisabled) {
      unit.rArmDisabled = true;
      unit.armInjured = true;
      if (unit.hasWeapon) {
        unit.hasWeapon = false;
        if (unit.weaponSocket) unit.weaponSocket.visible = false;
        if (unit.flash) unit.flash.visible = false;
        if (pickupManager) pickupManager.spawn(unit.officer.position, unit.weaponId);
      }
    }
    if (hitZone === 'lArm' && zTrauma >= 26 && !unit.lArmDisabled) {
      unit.lArmDisabled = true;
      unit.armInjured = true;
    }

    const mergedGore = {
      ...(goreOpts || {}),
      sourceType:
        goreOpts?.sourceType || (hitZone === 'car' ? 'car' : 'pistol'),
      zoneTrauma: zTrauma,
    };

    unit.hp -= amount;
    unit.rollTimer = 0;

    // HIT WHILE ALREADY IN LIVE RIG-DRIVEN RAGDOLL / UNCONSCIOUS KO!
    if (unit.liveRagdoll && this.ragdollSystem) {
      if (unit.hp <= 0) {
        const liveR = unit.liveRagdoll;
        unit.liveRagdoll = null;
        unit.officerState = 'dead';
        unit.officer.visible = false;
        unit.hpBar.group.visible = false;
        unit.respawnTimer = 9;
        if (unit.weaponSocket) unit.weaponSocket.visible = false;
        if (unit.hasWeapon && pickupManager) {
          pickupManager.spawn(unit.officer.position, unit.weaponId);
        }
        if (!liveR.drive) liveR.drive = this._corpseDrive(unit);
        this.ragdollSystem.convertToDead(liveR, hitDir, knockback, hitZone, mergedGore);
      } else {
        this.ragdollSystem.applyImpulse(unit.liveRagdoll, hitDir, knockback, hitZone);
        unit.settleTimer = 0;
        if (hitZone === 'head' && amount >= 28) {
          unit.isUnconscious = true;
          unit.liveRagdoll.isUnconscious = true;
          unit.koTimer = Math.max(unit.koTimer, 3.8);
        }
        if (unit.hp <= 36 || (unit.lLegDisabled && unit.rLegDisabled)) {
          unit.downedAfterKnockdown = true;
        }
      }
      return;
    }

    this.injectHitSpring(unit, hitZone, hitDir, knockback);

    const wasDowned = unit.officerState === 'downed';
    const reaction = goreOpts?.hold && !wasDowned && unit.hp > 0 ? receiveBlow(unit,
      this.clock || 0, unit.officer.rotation.y, { ...goreOpts, knockdown: goreOpts.launch,
        weak: unit.hp <= 36 || (unit.lLegDisabled && unit.rLegDisabled),
        hitZone, knockback, dirX: hitDir.x, dirZ: hitDir.z }, 2.8) : null;
    if (!wasDowned && !reaction) {
      unit.officer.rotation.y = Math.atan2(hitDir.x, hitDir.z) + (Math.random() - 0.5) * 0.45;
    }

    const slideSpeed = wasDowned ? Math.min(4.5, knockback * 0.3)
      : reaction && !reaction.drop ? Math.min(3.6, 1.2 + knockback * 0.13) : Math.min(11, Math.max(4.5, knockback * 0.65));
    unit.vx = hitDir.x * slideSpeed;
    unit.vz = hitDir.z * slideSpeed;

    const bothLegsBroken = unit.lLegDisabled && unit.rLegDisabled;
    const isKnockoutHit =
      hitZone === 'head' && (reaction ? reaction.drop && (zTrauma >= 70 || knockback >= 22)
        : amount >= 36 || knockback >= 13.5 || zTrauma >= 58);

    if (unit.hp <= 0) {
      unit.hpBar.group.visible = false;
      unit.anim.stopOverlays();
      const delay = hitZone === 'car' || wasDowned ? 0 : Math.min(0.12, ragdollDelay);
      if (delay <= 0.02) {
        this.finalizeOfficerDeath(unit, hitDir, knockback, hitZone, pickupManager, mergedGore);
      } else {
        const reactClip = impactClip || (hitZone === 'head' ? 'impact_head_snap' : hitZone === 'torso' ? 'impact_gut_fold' : 'impact_stagger_left');
        unit.anim.playImpact(reactClip);
        unit.officerState = 'dying';
        unit.dyingTimer = delay;
        unit.deathData = { hitDir: { x: hitDir.x, z: hitDir.z }, knockback, hitZone, pickupManager, goreOpts: mergedGore };
      }
    } else if (isKnockoutHit && !wasDowned) {
      // UNCONSCIOUS KO -> Completely limp live physics ragdoll for 3.5-5.2s, then groggily recovers!
      this.enterLiveKnockdown(unit, hitDir, Math.max(9, knockback), hitZone, unit.hp <= 24 || bothLegsBroken, true);
    } else if ((unit.hp <= 36 || bothLegsBroken) && !wasDowned && !reaction?.dizzy) {
      // CRITICAL LOW HP OR BOTH LEGS SHOT -> Conscious Euphoria Ragdoll -> Settles into Downed Last-Stand!
      unit.downedPose = this.pickDownedPose(unit, hitZone);
      this.enterLiveKnockdown(unit, hitDir, Math.max(8, knockback), hitZone, true, false);
    } else if (
      unit.hp > 36 &&
      !wasDowned &&
      (reaction ? reaction.drop : knockback >= 11.5 || limbSwept || hitZone === 'car' || amount >= 36)
    ) {
      // HEAVY HIT WITH HEALTH LEFT -> Conscious Euphoria Ragdoll -> Smooth Get-Up!
      this.enterLiveKnockdown(unit, hitDir, knockback, hitZone, false, false, reaction);
    } else if (wasDowned) {
      unit.groundRecoil = 0.45;
      unit.shootCooldown = Math.max(unit.shootCooldown, 0.55);
    } else {
      unit.anim.stopOverlays();
      const reactClip = impactClip || (hitZone === 'head' ? 'impact_head_snap' : hitZone === 'torso' ? 'impact_gut_fold' : 'impact_stagger_left');
      unit.collapse = reaction?.collapse ? { x: hitDir.x, z: hitDir.z } : null;
      if (reaction) reelFrom(unit.anim, { dirX: hitDir.x, dirZ: hitDir.z }, reaction);
      unit.anim.playImpact(reaction?.clip || reactClip, reaction?.dazed ? 0.8 : 1);
      unit.officerState = 'stagger';
      unit.staggerTimer = Math.max(0.34, reaction?.duration || 0);
      unit.anim.setBase('idle', 1.0);
      if (!unit.legInjured && Math.random() < 0.55) {
        unit.tactic = 'evade_roll';
        unit.flankSide = Math.random() > 0.5 ? 1 : -1;
      } else {
        unit.tactic = 'flank';
        unit.tacticTimer = 2.4;
      }
    }
  }

  // the dead officer keeps his own model (cap, face, uniform) and is posed by the physics ragdoll
  _corpseDrive(u) {
    return { rig: u.rig, anim: u.anim, mesh: u.officer, alive: () => u.officerState === 'dead' };
  }

  finalizeOfficerDeath(unit, hitDir, knockback, hitZone, pickupManager, goreOpts = {}) {
    this.releaseLiveRagdoll(unit);
    unit.officerState = 'dead';
    unit.officer.visible = false;
    unit.hpBar.group.visible = false;
    unit.respawnTimer = 9;

    if (unit.weaponSocket) unit.weaponSocket.visible = false;
    if (unit.hasWeapon && pickupManager) pickupManager.spawn(unit.officer.position, unit.weaponId);
    if (this.ragdollSystem) {
      this.ragdollSystem.spawn(
        unit.officer.position,
        unit.officer.rotation.y,
        { x: hitDir.x * knockback, y: hitZone === 'head' ? 2.4 : 3.4, z: hitDir.z * knockback },
        COP_APPEARANCE,
        hitZone,
        unit.rig,
        { ...goreOpts, drive: this._corpseDrive(unit) }
      );
    }
  }

  spawnEnemyBullet(fromPos, isDowned, targetPos, targetHeight, onPlayerHit, spreadBonus = 0, exactOrigin = null) {
    const b = this.bullets.find((item) => !item.active) || this.bullets[0];
    b.active = true;
    b.age = 0;
    if (exactOrigin) {
      b.pos.copy(exactOrigin);
    } else {
      const baseY = fromPos.y || getTerrainHeight(fromPos.x, fromPos.z);
      b.pos.set(fromPos.x, baseY + (isDowned ? 0.58 : 1.36), fromPos.z);
    }

    const spread = (isDowned ? 2.4 : 1.8) + spreadBonus;
    const tx = targetPos.x + (Math.random() - 0.5) * spread;
    const ty = targetPos.y + targetHeight + (Math.random() - 0.5) * 0.45;
    const tz = targetPos.z + (Math.random() - 0.5) * spread;

    this.tempDir.set(tx - b.pos.x, ty - b.pos.y, tz - b.pos.z).normalize();
    b.vel.copy(this.tempDir).multiplyScalar(78);
    b.life = 0.95;
    b.onPlayerHit = onPlayerHit;

    this.dummy.position.copy(b.pos);
    this.dummy.lookAt(tx, ty, tz);
    b.quat.copy(this.dummy.quaternion);
  }

  resetWanted() {
    this.wantedLevel = 0;
    this.crimeHeat = 0;
    this.cooldownTimer = 0;
    this.units.forEach((u, idx) => {
      this.resetOfficerHealthAndLimbs(u);
      u.vx = 0;
      u.vz = 0;
      u.aimYaw = 0;
      u.groundRecoil = 0;
      u.rollTimer = 0;
      u.knockdownTimer = 0;
      u.getupTimer = 0;
      u.doorTarget = 0;
      u.coverCooldown = 0;
      u.tactic = 'flank';
      u.npcTarget = null;
      u.officer.visible = false;
      u.hpBar.group.visible = false;
      u.officerState = 'in_car';
      if (u.isPatrolUnit) {
        u.active = true;
        u.carState = 'patrol';
        u.car.visible = true;
        this.placePatrolOnAvenue(u, 0, 35, idx === 0 ? -45 : 65);
      } else {
        u.active = false;
        u.car.visible = false;
      }
    });
  }

  update(
    delta,
    playerPos,
    playerCar,
    playerMode,
    playerIsLow,
    chunkManager,
    allCarMeshes,
    weaponSystem,
    pickupManager,
    onPlayerHit,
    npcManager = null,
    vehicleFX = null,
    onExplode = null
  ) {
    this.clock = (this.clock || 0) + delta;
    let bulletsDirty = false;
    const playerHitY = playerIsLow ? 0.65 : 1.1;

    for (let i = 0; i < this.maxBullets; i++) {
      const b = this.bullets[i];
      if (!b.active) continue;
      bulletsDirty = true;

      b.life -= delta;
      b.age += delta;
      this.prevBulletPos.copy(b.pos);
      b.pos.addScaledVector(b.vel, delta);

      if (b.age > 0.032) {
        const blocked = CoverSystem.segmentBlocked(this.prevBulletPos, b.pos, chunkManager, allCarMeshes);
        if (blocked) {
          b.active = false;
          this.hideBullet(i);
          if (weaponSystem) weaponSystem.spawnBurst(blocked.point.x, blocked.point.y, blocked.point.z, 5);
          if (weaponSystem && weaponSystem.onBulletHole) {
            if (blocked.type === 'car' && blocked.hitCar) {
              const dd = b.pos.clone().sub(this.prevBulletPos); const dl = dd.length() || 1; dd.divideScalar(dl);
              const ex = weaponSystem.exactCarHit(blocked.hitCar, this.prevBulletPos, dd, dl + 1);
              if (ex) weaponSystem.onBulletHole(ex.point, ex.normal, ex.glass ? 'glass' : 'metal', blocked.hitCar);
            } else if (blocked.normal) weaponSystem.onBulletHole(blocked.point, blocked.normal, blocked.type === 'building' ? 'concrete' : 'ground', null);
          }
          continue;
        }
      }

      const dx = b.pos.x - playerPos.x;
      const dy = b.pos.y - (playerPos.y + playerHitY);
      const dz = b.pos.z - playerPos.z;
      const hitRadSq = playerMode === 'car' ? 3.2 : (playerIsLow ? 0.45 : 0.78);

      if (dx * dx + dy * dy + dz * dz < hitRadSq) {
        b.active = false;
        this.hideBullet(i);
        if (b.onPlayerHit) b.onPlayerHit(playerMode === 'car' ? 4 : 9, undefined, playerMode === 'car' ? undefined : { point: b.pos.clone(), dir: b.vel.clone().normalize() });
        continue;
      }

      if (b.life <= 0) {
        b.active = false;
        this.hideBullet(i);
        continue;
      }

      this.dummy.position.copy(b.pos);
      this.dummy.quaternion.copy(b.quat);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      this.bulletMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (bulletsDirty) this.bulletMesh.instanceMatrix.needsUpdate = true;

    if (this.wantedLevel === 0 && this.crimeHeat > 0) {
      this.crimeHeat = Math.max(0, this.crimeHeat - delta * 3.5);
    }

    const anyChasingNPC = this.units.some((u) => u.active && u.npcTarget);
    const parkedCount = this.updateParkedFX(playerPos);
    this.keepCarsApart(delta, chunkManager);

    if (this.wantedLevel > 0 || anyChasingNPC || parkedCount > 0) {
      this.sirenTime += delta * 10;
      const flash = Math.sin(this.sirenTime) > 0;
      if (flash) {
        this.redSirenMat.color.setRGB(2.6, 0.12, 0.12);
        this.blueSirenMat.color.setRGB(0.02, 0.06, 0.2);
      } else {
        this.redSirenMat.color.setRGB(0.2, 0.02, 0.02);
        this.blueSirenMat.color.setRGB(0.15, 0.65, 2.8);
      }
    } else {
      this.redSirenMat.color.setHex(0x330000);
      this.blueSirenMat.color.setHex(0x001133);
    }
    const flashing = this.wantedLevel > 0 || anyChasingNPC || parkedCount > 0;
    for (let i = 0; i < this.units.length; i++) {
      const rv = this.units[i].car.userData.real;
      if (rv) rv.siren = flashing && this.units[i].carHp > 0 ? (i * 0.37) % 1 : -1;
    }

    if (this.wantedLevel > 0) {
      this.cooldownTimer -= delta;
      if (this.cooldownTimer <= 0) {
        this.wantedLevel--;
        const thresholds = [0, 25, 70, 130, 215, 330];
        this.crimeHeat = thresholds[this.wantedLevel] || 0;
        this.cooldownTimer = 20;
        const u = this.units[this.wantedLevel];
        if (u && !u.isPatrolUnit && u.officerState !== 'finisher_locked') {
          this.releaseLiveRagdoll(u);
          u.active = false;
          // never vanish in front of the player: a nearby car stays (solid, headlights on) until you walk away
          const nearP = Math.hypot(u.car.position.x - playerPos.x, u.car.position.z - playerPos.z) < 70;
          u.car.visible = nearP;
          u.linger = nearP;
          u.officer.visible = false;
          u.hpBar.group.visible = false;
        } else if (u && u.isPatrolUnit && this.wantedLevel === 0 && u.officerState !== 'finisher_locked') {
          this.releaseLiveRagdoll(u);
          u.carState = 'patrol';
          u.officerState = 'in_car';
          u.officer.visible = false;
          u.hpBar.group.visible = false;
          this.placePatrolOnAvenue(u, playerPos.x, playerPos.z);
        }
      }
    }

    const criminalNPCs = npcManager ? npcManager.getCriminalNPCs() : [];

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u.active) continue;

      if (u.officerState === 'finisher_locked') {
        u.hpBar.group.visible = false;
        u.anim.update(delta);
        continue;
      }

      if (u.coverCooldown > 0) u.coverCooldown -= delta;

      if (u.doorCloseTimer > 0) {
        u.doorCloseTimer -= delta;
        if (u.doorCloseTimer <= 0) u.doorTarget = 0;
      }

      const ud = u.car.userData;
      if (ud?.driverDoorPivot) {
        ud.driverDoorPivot.rotation.y = THREE.MathUtils.lerp(
          ud.driverDoorPivot.rotation.y, u.doorTarget, 1 - Math.exp(-10 * delta)
        );
      }

      if (u.isHijackFrozen) continue;

      const pdx = u.car.position.x - playerPos.x;
      const pdz = u.car.position.z - playerPos.z;
      const carToPlayerDistSq = pdx * pdx + pdz * pdz;
      if (ud?.bodyMesh) {
        ud.bodyMesh.castShadow = carToPlayerDistSq < 42 * 42;
      }

      if (playerCar && !playerCar.isDestroyed && u.car.visible && carToPlayerDistSq < 10.5) {
        const dist = Math.sqrt(carToPlayerDistSq) || 0.01;
        const nx = (playerCar.mesh.position.x - u.car.position.x) / dist;
        const nz = (playerCar.mesh.position.z - u.car.position.z) / dist;
        const push = (3.3 - dist) * 0.5;
        playerCar.mesh.position.x += nx * push;
        playerCar.mesh.position.z += nz * push;
        u.car.position.x -= nx * push;
        u.car.position.z -= nz * push;

        const impactSpd = Math.abs(playerCar.speed);
        if (impactSpd > 7) {
          const dmg = impactSpd * 1.2;
          this.damagePoliceCar(u, dmg, onExplode);
          playerCar.damage(dmg * 0.65, onExplode);
          if (weaponSystem) weaponSystem.spawnBurst(u.car.position.x, u.car.position.y + 0.9, u.car.position.z, 10);
          this.reportCrime(playerPos, 18, 'cop');
        }
        playerCar.speed *= 0.38;
      }

      const carRatio = u.carHp / u.carMaxHp;
      if (u.carDestroyed || carRatio < 0.65) {
        if (!u.carDestroyed && carRatio < 0.18) this.damagePoliceCar(u, delta * 8, onExplode);
        u.smokeTimer -= delta;
        if (u.smokeTimer <= 0 && vehicleFX && carToPlayerDistSq < 75 * 75) {
          u.smokeTimer = carRatio < 0.18 ? 0.05 : 0.14;
          vehicleFX.emitEngineSmoke(u.car, carRatio < 0.38 || u.carDestroyed, !u.carDestroyed && carRatio < 0.18, u.carDestroyed);
        }
      }

      if (u.carState === 'parked' && !u.carDestroyed) {
        const yawDiff = Math.atan2(
          Math.sin(u.parkTargetYaw - u.car.rotation.y),
          Math.cos(u.parkTargetYaw - u.car.rotation.y)
        );
        if (Math.abs(yawDiff) > 0.01) {
          u.car.rotation.y += yawDiff * (1 - Math.exp(-7 * delta));
        }
        this.snapCarToTerrain(u.car, delta, 0);
      }

      // LIVE RIG-DRIVEN PHYSICS RAGDOLL (Conscious Brace / Unconscious KO) -> SEAMLESS BLEND TO GET-UP!
      if (u.officerState === 'knockdown') {
        if (u.liveRagdoll && this.ragdollSystem) {
          u.knockdownElapsed += delta;
          const info = this.ragdollSystem.getRagdollPoseInfo(u.liveRagdoll);

          if (info) {
            const gy = (window.__BODY_FLOOR__ || groundAt)(info.x, info.z, info.y || 0);
            u.officer.position.set(info.x, gy, info.z);
            chunkManager.destruction.fallDust(u.liveRagdoll, u.knockdownElapsed, info.y, u.officer.position, playerPos);
            u.officer.rotation.set(0, u.ragdollRootYaw, 0);
            u.officer.visible = true;

            this.ragdollSystem.extractRigPose(
              u.liveRagdoll,
              info.x,
              gy,
              info.z,
              u.ragdollRootYaw,
              this._ragdollPoseBuf
            );
            u.anim.applyRagdollPose(this._ragdollPoseBuf, delta);
            this.updateHealthBar(u, playerPos);

            if (u.knockdownElapsed > 0.45 && info.speed < 0.78) {
              u.settleTimer += delta;
            } else {
              u.settleTimer = Math.max(0, u.settleTimer - delta * 0.5);
            }
          }

          const settled = u.settleTimer >= 0.34 || u.knockdownElapsed >= 2.2;
          if (settled && u.isUnconscious && u.koTimer > 0) {
            u.koTimer -= delta;
            continue;
          }

          if (settled && info) {
            const gy = (window.__BODY_FLOOR__ || groundAt)(info.x, info.z, info.y || 0);
            const finalYaw = info.yaw;
            const isFaceDown = info.isFaceDown;

            this.ragdollSystem.extractRigPose(
              u.liveRagdoll,
              info.x,
              gy,
              info.z,
              finalYaw,
              this._ragdollPoseBuf
            );

            this.releaseLiveRagdoll(u);
            u.officer.visible = true;
            u.officer.position.set(info.x, gy, info.z);
            u.officer.rotation.set(0, finalYaw, 0);

            const wasKO = u.isUnconscious;
            u.isUnconscious = false;

            u.anim.beginRagdollBlendOut(this._ragdollPoseBuf, wasKO ? 0.52 : 0.42);

            const stayDown =
              u.downedAfterKnockdown ||
              u.hp <= 36 ||
              (u.lLegDisabled && u.rLegDisabled);

            if (stayDown) {
              u.officerState = 'downed';
              u.downedTimer = 15;
              u.downedPose = this.pickDownedPose(u, 'torso');
              u.aimYaw = 0;
              u.groundRecoil = 0;
              u.shootCooldown = 0.75;
              u.meleeCooldown = 0.75;
              u.anim.stopOverlays();
              u.anim.setBase(u.downedPose, 1.0);
            } else {
              const getupClip = isFaceDown ? 'getup_front' : 'getup_back';
              const getupSpd = wasKO ? 0.85 : 1.0;
              u.officerState = 'getup';
              u.getupTimer = (animLibrary.getClip(getupClip).duration + 0.03) / getupSpd;
              u.anim.stopOverlays();
              u.anim.setBase('idle', 1.0);
              u.anim.playAction(getupClip, { speed: getupSpd });
            }
          }
          continue;
        }

        u.knockdownTimer -= delta;
        u.anim.update(delta);
        if (u.knockdownTimer <= 0) {
          u.officerState = 'getup';
          u.getupTimer = animLibrary.getClip('getup_back').duration;
          u.anim.stopOverlays();
          u.anim.setBase('idle', 1.0);
          u.anim.playAction('getup_back');
        }
        continue;
      }

      if (u.officer.visible) {
        if (Math.abs(u.vx) > 0.05 || Math.abs(u.vz) > 0.05) {
          u.officer.position.x += u.vx * delta;
          u.officer.position.z += u.vz * delta;
          const drag = Math.pow(0.008, delta);
          u.vx *= drag;
          u.vz *= drag;
        }
        u.officer.position.y = climbFloor(u, u.officer.position, chunkManager, groundAt(u.officer.position.x, u.officer.position.z, u.officer.position.y));

        if (u.rig.shadowMeshes) {
          const odxP = u.officer.position.x - playerPos.x;
          const odzP = u.officer.position.z - playerPos.z;
          const castShad = odxP * odxP + odzP * odzP < 34 * 34;
          u.rig.shadowMeshes[0].castShadow = castShad;
          u.rig.shadowMeshes[1].castShadow = castShad;
        }
      }

      if (u.carState === 'patrol' && !u.carDestroyed) {
        if (this.wantedLevel === 0 && criminalNPCs.length > 0) {
          for (let c = 0; c < criminalNPCs.length; c++) {
            const crim = criminalNPCs[c];
            const dist = Math.hypot(crim.mesh.position.x - u.car.position.x, crim.mesh.position.z - u.car.position.z);
            if (dist < 95) {
              u.npcTarget = crim;
              u.carState = 'chase';
              break;
            }
          }
        }

        const patrolStep = 12 * delta;
        if (u.patrolAxis === 'z') {
          u.car.position.z += u.patrolDir * patrolStep;
          u.car.rotation.y = u.patrolDir === 1 ? Math.PI : 0;
        } else {
          u.car.position.x += u.patrolDir * patrolStep;
          u.car.rotation.y = u.patrolDir === 1 ? -Math.PI / 2 : Math.PI / 2;
        }
        if (chunkManager) {
          this.carWorldCollide(u.car, chunkManager);
        }
        this.snapCarToTerrain(u.car, delta, patrolStep);

        if (carToPlayerDistSq > 150 * 150) {
          this.placePatrolOnAvenue(u, playerPos.x, playerPos.z);
        }
        continue;
      }

      if (u.officerState === 'dying') {
        u.dyingTimer -= delta;
        u.anim.update(delta);
        this.applyProceduralJointPhysics(u, delta);
        if (u.dyingTimer <= 0) {
          this.finalizeOfficerDeath(
            u,
            u.deathData.hitDir,
            u.deathData.knockback,
            u.deathData.hitZone,
            u.deathData.pickupManager,
            u.deathData.goreOpts
          );
        }
        continue;
      }

      if (u.officerState === 'dead') {
        // the body stays (and can be shot / kicked again) until its ragdoll is gone, then the slot may respawn
        if (!(this.ragdollSystem && this.ragdollSystem.hasDriveFor(u.rig))) u.respawnTimer -= delta;
        if (u.respawnTimer <= 0 && (i < this.wantedLevel || u.isPatrolUnit)) {
          this.resetOfficerHealthAndLimbs(u);
          u.carHp = u.carMaxHp;
          u.carDestroyed = false;
          u.rollTimer = 0;
          u.knockdownTimer = 0;
          u.getupTimer = 0;
          u.doorTarget = 0;
          u.coverCooldown = 0;
          u.tactic = 'flank';
          u.npcTarget = null;
          u.carState = this.wantedLevel > 0 ? 'chase' : 'patrol';
          u.officerState = 'in_car';
          VehicleFactory.applyVisualDamage(u.car, 1.0);
          if (u.carState === 'patrol') {
            this.placePatrolOnAvenue(u, playerPos.x, playerPos.z);
          } else {
            const angle = Math.random() * Math.PI * 2;
            const rx = playerPos.x + Math.cos(angle) * 72;
            const rz = playerPos.z + Math.sin(angle) * 72;
            u.car.position.set(rx, groundAt(rx, rz), rz);
          }
        }
        continue;
      }

      this.updateHealthBar(u, playerPos);

      if (u.officerState === 'getup') {
        u.getupTimer -= delta;
        u.anim.update(delta);
        this.applyProceduralJointPhysics(u, delta);
        if (u.getupTimer <= 0) {
          u.officerState = 'combat';
          u.tactic = 'flank';
          u.tacticTimer = 2.0;
          u.shootCooldown = 0.45;
        }
        continue;
      }

      if (u.officerState === 'stagger') {
        u.staggerTimer -= delta;
        const reel = stumble(u.anim);
        if (reel) {
          const k = Math.min(1, 9 * delta);
          u.vx += (reel.x - u.vx) * k;
          u.vz += (reel.z - u.vz) * k;
          u.anim.setBase('loco', 1.0);
        }
        u.anim.update(delta);
        this.applyProceduralJointPhysics(u, delta);
        if (u.staggerTimer <= 0 && u.collapse) {
          const c = u.collapse, beaten = u.hp <= 36 || (u.lLegDisabled && u.rLegDisabled);
          u.collapse = u.anim.dizzy = null;
          if (u.balance) Object.assign(u.balance, { load: 0, dizzyUntil: 0, recoverAt: this.clock + 2.8 });
          if (beaten) u.downedPose = this.pickDownedPose(u, 'torso');
          this.enterLiveKnockdown(u, c, 0, 'torso', beaten, false, { speed: 2, lift: 0.5 });
          continue;
        }
        if (u.staggerTimer <= 0) u.officerState = 'combat';
        continue;
      }

      const chasingNpc = this.wantedLevel === 0 && u.npcTarget;
      if (chasingNpc) {
        const t = u.npcTarget;
        if (
          (!t.mesh.visible && !t.liveRagdoll) ||
          t.state === 'respawning' ||
          t.state === 'dying' ||
          t.state === 'downed' ||
          t.state === 'finisher_locked'
        ) {
          u.npcTarget = null;
          u.officerState = 'in_car';
          u.officer.visible = false;
          u.hpBar.group.visible = false;
          u.carState = 'patrol';
          this.placePatrolOnAvenue(u, playerPos.x, playerPos.z);
          continue;
        }
      }
      const targetPos = chasingNpc ? u.npcTarget.mesh.position : playerPos;

      const cdx = targetPos.x - u.car.position.x;
      const cdz = targetPos.z - u.car.position.z;
      const carDist = Math.hypot(cdx, cdz) || 0.01;

      if (carDist > 135 && u.officerState !== 'downed' && !chasingNpc) {
        this.releaseLiveRagdoll(u);
        u.carState = 'chase';
        u.officerState = 'in_car';
        u.officer.visible = false;
        u.hpBar.group.visible = false;
        const angle = Math.random() * Math.PI * 2;
        const rx = playerPos.x + Math.cos(angle) * 68;
        const rz = playerPos.z + Math.sin(angle) * 68;
        u.car.position.set(rx, groundAt(rx, rz), rz);
        continue;
      }

      if (u.carState === 'chase' && !u.carDestroyed) {
        const stopDist = chasingNpc || playerMode === 'foot' ? 16 : 12;
        // a car that cannot get through (narrow lanes), or a man up on a roof: the officer gets out and runs
        const onFoot = playerMode === 'foot' && !chasingNpc;
        if (carDist < (u.carBest ?? 1e9) - 1) { u.carBest = carDist; u.stallT = 0; } else u.stallT = (u.stallT || 0) + delta;
        const bail = onFoot && carDist < 90 && (u.stallT > 2 || (targetPos.y - u.car.position.y > 2 && carDist < 40));
        if (carDist > stopDist && !bail) {
          const desiredYaw = Math.atan2(-cdx, -cdz);
          const yawDiff = Math.atan2(Math.sin(desiredYaw - u.car.rotation.y), Math.cos(desiredYaw - u.car.rotation.y));
          u.car.rotation.y += yawDiff * (1 - Math.exp(-8 * delta));
          const step = u.speed * delta;
          u.car.position.x += (cdx / carDist) * step;
          u.car.position.z += (cdz / carDist) * step;
          if (chunkManager) {
            this.carWorldCollide(u.car, chunkManager);
          }
          this.snapCarToTerrain(u.car, delta, step);
        } else {
          u.carBest = undefined; u.stallT = 0;
          u.carState = 'parked';
          u.parkTargetYaw = u.car.rotation.y + (i % 2 === 0 ? 0.82 : -0.82);
          u.doorTarget = -1.18;
          u.doorCloseTimer = 0.85;
          u.officerState = 'combat';
          u.officer.visible = true;
          u.officer.rotation.set(0, 0, 0);
          const ox = u.car.position.x - Math.cos(u.car.rotation.y) * 2.3;
          const oz = u.car.position.z + Math.sin(u.car.rotation.y) * 2.3;
          const door = chunkManager?.resolveCollision(ox, oz, 0.5, u.car.position.y).hit ? chunkManager.freeNear(ox, oz, 0.5, u.car.position.y) : null;
          u.officer.position.set(door?.x ?? ox, groundAt(door?.x ?? ox, door?.z ?? oz, u.car.position.y), door?.z ?? oz);
          u.high = false; u.pkm = null;
          u.shootCooldown = 0.55;

          if (i % 3 === 0 && carDist > 11 && !bail) {
            this.enterLockedCover(u, targetPos);
          } else {
            u.tactic = 'flank';
            u.tacticTimer = 2.2;
          }
        }
      }

      if (u.vault) {
        if (u.officerState === 'combat' && stepVault(u, u.officer.position, delta, u.officer)) {
          u.anim.update(delta);
          continue;
        }
        u.vault = null;
      }

      if (u.officerState === 'combat' && playerMode === 'foot' && !chasingNpc && !u.legInjured && !u.lArmDisabled && !u.rArmDisabled && canClimb(u) && stepClimber(u, u.officer.position, u.officer, targetPos, chunkManager, delta, u.anim, u.gunMesh)) {
        u.anim.update(delta);
        continue;
      }

      if (u.officerState === 'combat' || u.officerState === 'downed') {
        const isDowned = u.officerState === 'downed';
        const odx = targetPos.x - u.officer.position.x;
        const odz = targetPos.z - u.officer.position.z;
        const oDist = Math.hypot(odx, odz) || 0.01;
        const targetYaw = Math.atan2(-odx, -odz);
        const canUseGun = u.hasWeapon && !u.rArmDisabled;
        let canFireDowned = canUseGun;
        let allowStandingShoot = canUseGun;

        if (isDowned) {
          u.downedTimer -= delta;
          if (u.downedTimer <= 0) {
            this.damageOfficer(u, 999, { x: 0, z: 0 }, 2, pickupManager, 'torso', null, 0);
            continue;
          }

          u.meleeCooldown -= delta;
          if (
            !chasingNpc &&
            playerMode === 'foot' &&
            oDist < 2.35 &&
            u.meleeCooldown <= 0 &&
            !u.anim.isActionPlaying() &&
            !u.anim.isImpactPlaying()
          ) {
            u.meleeCooldown = 1.35;
            u.officer.rotation.y = targetYaw;
            canFireDowned = false;
            u.anim.playAction('downed_kick', {
              onHit: () => {
                if (Math.hypot(playerPos.x - u.officer.position.x, playerPos.z - u.officer.position.z) < 2.55 && onPlayerHit) {
                  onPlayerHit(11, meleeContact(u.officer.position, playerPos, 'downed_kick'));
                }
              },
            });
          } else if (canUseGun) {
            const relYaw = Math.atan2(Math.sin(targetYaw - u.officer.rotation.y), Math.cos(targetYaw - u.officer.rotation.y));
            if (Math.abs(relYaw) > 1.25) {
              u.officer.rotation.y += Math.sign(relYaw) * Math.min(Math.abs(relYaw) - 1.0, 1.35 * delta);
              canFireDowned = Math.abs(relYaw) < 1.65;
            }

            const clampedTwist = THREE.MathUtils.clamp(relYaw, -1.05, 1.05);
            u.aimYaw = THREE.MathUtils.lerp(u.aimYaw, clampedTwist, 1 - Math.exp(-9 * delta));
            u.groundRecoil = THREE.MathUtils.lerp(u.groundRecoil, 0, 1 - Math.exp(-14 * delta));
          }

          u.anim.setBase(u.downedPose, 1.0);
          u.anim.update(delta);
          this.applyProceduralJointPhysics(u, delta);

          if (canUseGun && !u.anim.isImpactPlaying() && !u.anim.isActionPlaying() && u.anim.ragdollBlend <= 0.05) {
            const fp = u.anim.finalPose;
            u.rig.spine.rotation.y = (fp.spine[1] || 0) + u.aimYaw * 0.55;
            u.rig.head.rotation.y = (fp.head[1] || 0) + u.aimYaw * 0.45;
            u.rig.rightArm.rotation.y = (fp.rightArm[1] || 0) + u.aimYaw * 0.35;
            u.rig.rightArm.rotation.x = (fp.rightArm[0] || 0) + u.groundRecoil;
          }
        } else {
          if (oDist > (playerMode === 'foot' && !chasingNpc ? 95 : 46)) { // after a man on foot they stay on foot
            u.officerState = 'in_car';
            u.officer.visible = false;
            u.hpBar.group.visible = false;
            u.carState = 'chase';
            continue;
          }

          u.meleeCooldown -= delta;
          u.groundRecoil = THREE.MathUtils.lerp(u.groundRecoil, 0, 1 - Math.exp(-14 * delta));

          if (u.tactic === 'cover_hide' || u.tactic === 'cover_peek') {
            const cToPX = targetPos.x - u.car.position.x;
            const cToPZ = targetPos.z - u.car.position.z;
            const cToPLen = Math.hypot(cToPX, cToPZ) || 1;
            const cToOX = u.officer.position.x - u.car.position.x;
            const cToOZ = u.officer.position.z - u.car.position.z;
            const cToOLen = Math.hypot(cToOX, cToOZ) || 1;
            const sameSideDot = (cToPX / cToPLen) * (cToOX / cToOLen) + (cToPZ / cToPLen) * (cToOZ / cToOLen);

            if (u.carDestroyed || !canUseGun || oDist < 9.0 || sameSideDot > -0.15) {
              u.coverCooldown = 5.5;
              if (!u.legInjured && canUseGun && Math.random() < 0.45) {
                u.tactic = 'evade_roll';
                u.flankSide = Math.random() > 0.5 ? 1 : -1;
              } else {
                u.tactic = 'flank';
                u.tacticTimer = 2.6 + Math.random() * 1.4;
              }
            }
          }

          const distToLockedCover = Math.hypot(
            u.lockedCoverX - u.officer.position.x,
            u.lockedCoverZ - u.officer.position.z
          );

          let moveBaseClip = 'idle';
          let moveSpeedAnim = 1.0;

          if (isDucking(u.anim)) {
            allowStandingShoot = false;
          } else if (!chasingNpc && this.highIncoming && !u.legInjured && oDist < 2.8 &&
              canGuard(u.officer.rotation.y, -odx, -odz) && !u.anim.isActionPlaying() &&
              (u.duckUntil || 0) <= this.clock && Math.random() < 1 - Math.exp(-delta * 2.5)) {
            u.anim.playAction('dodge_duck');
            u.duckUntil = this.clock + 1.5;
            allowStandingShoot = false;
          } else if (u.tactic === 'evade_roll' && !u.legInjured) {
            if (u.rollTimer <= 0) {
              u.rollTimer = 0.8;
              const sideX = -odz / oDist;
              const sideZ = odx / oDist;
              u.rollDirX = sideX * u.flankSide;
              u.rollDirZ = sideZ * u.flankSide;
              u.officer.rotation.y = Math.atan2(-u.rollDirX, -u.rollDirZ);
              u.anim.playAction('combat_roll');
            }
            u.rollTimer -= delta;
            u.officer.position.x += u.rollDirX * 4.6 * delta;
            u.officer.position.z += u.rollDirZ * 4.6 * delta;
            allowStandingShoot = false;
            if (u.rollTimer <= 0) {
              u.tactic = 'flank';
              u.tacticTimer = 2.2 + Math.random() * 1.2;
            }
          } else if (!chasingNpc && playerMode === 'foot' && oDist < 2 && u.meleeCooldown <= 0 && !u.anim.isActionPlaying()) {
            u.officer.rotation.y = targetYaw;
            u.meleeCooldown = 1.1;
            const moveId = u.rArmDisabled
              ? 'kick_front'
              : COP_MELEE_MOVES[Math.floor(Math.random() * COP_MELEE_MOVES.length)];
            u.anim.playAction(moveId, {
              mesh: u.officer, foe: playerPos,
              onHit: (_clip, index = 0) => {
                if (Math.hypot(playerPos.x - u.officer.position.x, playerPos.z - u.officer.position.z) < 2.8 && onPlayerHit) {
                  onPlayerHit(11, meleeContact(u.officer.position, playerPos, moveId, animLibrary.getClip(moveId), index));
                }
              },
            });
            allowStandingShoot = false;
          } else if (!canUseGun) {
            u.officer.rotation.y = targetYaw;
            const spd = u.legInjured ? 2.1 : 5.0;
            if (oDist > 1.75 && !u.anim.isActionPlaying()) {
              u.officer.position.x += (odx / oDist) * spd * delta;
              u.officer.position.z += (odz / oDist) * spd * delta;
              moveBaseClip = u.legInjured ? 'limp_walk' : 'run';
            } else {
              moveBaseClip = 'idle_guard';
            }
            allowStandingShoot = false;
          } else if (u.tactic === 'cover_hide' && distToLockedCover < 15) {
            if (distToLockedCover > 0.85) {
              u.coverTravelTimer += delta;
              const cx = u.lockedCoverX - u.officer.position.x;
              const cz = u.lockedCoverZ - u.officer.position.z;
              const spd = u.legInjured ? 2.4 : 6.0;
              u.officer.position.x += (cx / distToLockedCover) * spd * delta;
              u.officer.position.z += (cz / distToLockedCover) * spd * delta;
              u.officer.rotation.y = Math.atan2(-cx, -cz);
              moveBaseClip = u.legInjured ? 'limp_walk' : 'run';
              moveSpeedAnim = 1.05;
              allowStandingShoot = false;
              if (u.coverTravelTimer > 1.5) {
                u.tactic = 'flank';
                u.coverCooldown = 5.0;
                u.tacticTimer = 2.4;
              }
            } else {
              u.tacticTimer -= delta;
              u.officer.rotation.y = targetYaw;
              moveBaseClip = 'crouch';
              allowStandingShoot = false;
              if (u.tacticTimer <= 0) {
                u.tactic = 'cover_peek';
                u.tacticTimer = 1.7 + Math.random() * 1.0;
                u.burstLeft = u.weaponId === 'rifle' ? 4 : 2;
              }
            }
          } else if (u.tactic === 'cover_peek') {
            u.tacticTimer -= delta;
            u.officer.rotation.y = targetYaw;
            const sideX = -odz / oDist;
            const sideZ = odx / oDist;
            const peekX = u.lockedCoverX + sideX * u.flankSide * 1.45;
            const peekZ = u.lockedCoverZ + sideZ * u.flankSide * 1.45;
            const pdxC = peekX - u.officer.position.x;
            const pdzC = peekZ - u.officer.position.z;
            if (pdxC * pdxC + pdzC * pdzC > 0.08) {
              const pLen = Math.hypot(pdxC, pdzC) || 1;
              u.officer.position.x += (pdxC / pLen) * 3.2 * delta;
              u.officer.position.z += (pdzC / pLen) * 3.2 * delta;
              moveBaseClip = u.flankSide > 0 ? 'strafe_right' : 'strafe_left';
              moveSpeedAnim = 1.05;
            } else {
              moveBaseClip = 'idle';
            }
            allowStandingShoot = true;
            if (u.tacticTimer <= 0 || u.burstLeft <= 0) {
              u.tactic = 'flank';
              u.coverCooldown = 5.5;
              u.tacticTimer = 2.4 + Math.random() * 1.2;
              u.flankSide = -u.flankSide;
            }
          } else {
            u.tacticTimer -= delta;
            u.officer.rotation.y = targetYaw;
            const sideX = -odz / oDist;
            const sideZ = odx / oDist;
            const fwdX = odx / oDist;
            const fwdZ = odz / oDist;

            if (oDist > 20) {
              const spd = u.legInjured ? 2.2 : 5.4;
              const mx = fwdX * 0.8 + sideX * u.flankSide * 0.55;
              const mz = fwdZ * 0.8 + sideZ * u.flankSide * 0.55;
              const mLen = Math.hypot(mx, mz) || 1;
              u.officer.position.x += (mx / mLen) * spd * delta;
              u.officer.position.z += (mz / mLen) * spd * delta;
              moveBaseClip = u.legInjured ? 'limp_walk' : 'run';
              moveSpeedAnim = 0.95;
              allowStandingShoot = oDist < 26;
            } else if (oDist < 6.0) {
              const spd = u.legInjured ? 1.8 : 3.2;
              const mx = -fwdX * 0.72 + sideX * u.flankSide * 0.68;
              const mz = -fwdZ * 0.72 + sideZ * u.flankSide * 0.68;
              const mLen = Math.hypot(mx, mz) || 1;
              u.officer.position.x += (mx / mLen) * spd * delta;
              u.officer.position.z += (mz / mLen) * spd * delta;
              moveBaseClip = 'walk_back';
              moveSpeedAnim = 1.05;
            } else {
              const strafeSpd = u.legInjured ? 1.8 : 3.3;
              u.officer.position.x += sideX * u.flankSide * strafeSpd * delta;
              u.officer.position.z += sideZ * u.flankSide * strafeSpd * delta;
              moveBaseClip = u.flankSide > 0 ? 'strafe_right' : 'strafe_left';
              moveSpeedAnim = 1.05;
            }

            if (u.tacticTimer <= 0) {
              u.flankSide = -u.flankSide;
              const distCar = Math.hypot(u.car.position.x - u.officer.position.x, u.car.position.z - u.officer.position.z);
              if (!u.legInjured && Math.random() < 0.28) {
                u.tactic = 'evade_roll';
              } else if (!u.carDestroyed && u.coverCooldown <= 0 && oDist > 11.5 && distCar < 12 && Math.random() < 0.30) {
                this.enterLockedCover(u, targetPos);
              } else {
                u.tactic = 'flank';
                u.tacticTimer = 2.0 + Math.random() * 1.5;
              }
            }
          }

          this.pushOfficerOutOfCar(u.officer.position, u.car);
          if (chunkManager) {
            const col = chunkManager.resolveCollision(u.officer.position.x, u.officer.position.z, 0.55, u.officer.position.y);
            if (col.hit) {
              // blocked by a median / low wall while closing in: vault it (the clip plays on the next frame)
              let vaulted = false;
              if (!u.vault && !u.legInjured && oDist > 3.2 && (u.vaultCd || 0) <= performance.now() / 1000) {
                u.vaultCd = performance.now() / 1000 + 1.2;
                const pr = probeVault(chunkManager, u.officer.position.x, u.officer.position.y, u.officer.position.z, odx / oDist, odz / oDist);
                if (pr) { startVault(u, u.officer.position, pr, groundAt(pr.ex, pr.ez, u.officer.position.y), u.anim); vaulted = true; }
              }
              if (!vaulted) {
                u.officer.position.x = col.x;
                u.officer.position.z = col.z;
                u.flankSide = -u.flankSide;
              }
            }
          }
          u.officer.position.y = climbFloor(u, u.officer.position, chunkManager, groundAt(u.officer.position.x, u.officer.position.z, u.officer.position.y));

          u.anim.setBase(moveBaseClip, moveSpeedAnim);
          u.anim.update(delta);

          if (allowStandingShoot && !u.anim.isImpactPlaying() && !u.anim.isActionPlaying()) {
            const pYaw = u.rig.pelvis.rotation.y || 0;
            const worldSpineY = -0.25;
            u.rig.spine.rotation.y = worldSpineY - pYaw;
            u.rig.head.rotation.y = -worldSpineY;
            u.rig.rightArm.rotation.set(Math.PI / 2 - 0.12 + u.groundRecoil, 0.32, 0.06);
            u.rig.rElbow.rotation.x = 0.22 + u.groundRecoil * 0.4;
            if (!u.lArmDisabled) {
              u.rig.leftArm.rotation.set(Math.PI / 2 + u.groundRecoil * 0.6, -0.35, -0.06);
              u.rig.lElbow.rotation.x = 0.35;
            }
          }

          this.applyProceduralJointPhysics(u, delta);

          if (!allowStandingShoot) {
            u.shootCooldown = Math.max(u.shootCooldown, 0.22);
          }
        }

        if (playerCar && Math.abs(playerCar.speed) > 4) {
          const hitDx = playerCar.mesh.position.x - u.officer.position.x;
          const hitDz = playerCar.mesh.position.z - u.officer.position.z;
          if (hitDx * hitDx + hitDz * hitDz < 4.5) {
            this.damageOfficer(
              u, 100,
              { x: -Math.sin(playerCar.heading) * Math.sign(playerCar.speed), z: -Math.cos(playerCar.heading) * Math.sign(playerCar.speed) },
              Math.max(14, Math.abs(playerCar.speed)),
              pickupManager, 'car', null, 0,
              { sourceType: 'car' }
            );
            continue;
          }
        }

        u.shootCooldown -= delta;
        const canShootNow = isDowned
          ? (canFireDowned && !u.anim.isImpactPlaying() && !u.anim.isActionPlaying())
          : (allowStandingShoot && oDist >= 2.8 && !u.anim.isActionPlaying());

        if (u.shootCooldown <= 0 && oDist < 36 && canShootNow) {
          u.shootCooldown = isDowned ? 1.15 + Math.random() * 0.45 : (u.weaponId === 'rifle' ? 0.52 : 0.90);
          if (!isDowned && u.tactic === 'cover_peek') u.burstLeft--;
          u.flash.visible = true; this.onGunshot?.(u.officer.position, 'pistol');
          u.flashTimer = 0.06;
          u.groundRecoil = isDowned ? 0.34 : 0.24;
          u.officer.updateMatrixWorld(true);
          u.flash.getWorldPosition(this.tempMuzzle);

          const spreadPenalty = u.lArmDisabled ? 2.2 : u.armInjured ? 1.6 : 0;
          if (chasingNpc && npcManager) {
            this.losStart.copy(this.tempMuzzle);
            this.losEnd.set(targetPos.x, targetPos.y + 1.1, targetPos.z);
            const blocked = CoverSystem.segmentBlocked(this.losStart, this.losEnd, chunkManager, []);
            this.spawnEnemyBullet(u.officer.position, isDowned, targetPos, 1.1, null, 0.4 + spreadPenalty, this.tempMuzzle);
            if (!blocked) {
              npcManager.damageNPC(u.npcTarget, 26, { x: odx / oDist, z: odz / oDist }, 12, pickupManager, 'torso');
            }
          } else {
            this.spawnEnemyBullet(u.officer.position, isDowned, playerPos, playerHitY, onPlayerHit, spreadPenalty, this.tempMuzzle);
          }
        }

        if (u.flashTimer > 0) {
          u.flashTimer -= delta;
          if (u.flashTimer <= 0) u.flash.visible = false;
        }
      }
    }
  }

  destroy() {
    this.units.forEach((u) => {
      this.releaseLiveRagdoll(u);
      this.scene.remove(u.car);
      this.scene.remove(u.officer);
      u.hpBar.fillMat.dispose();
    });
    this.scene.remove(this.bulletMesh);
    this.bulletMesh.geometry.dispose();
    this.bulletMesh.material.dispose();
    this.hpBgGeo.dispose();
    this.hpFillGeo.dispose();
    this.hpBgMat.dispose();
    this.redSirenMat.dispose();
    this.blueSirenMat.dispose();
  }
}
