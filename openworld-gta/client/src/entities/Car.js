import * as THREE from 'three';
import { stepTyres, regrip, tuneOf } from "./DrivePhysics";
import { VehicleFactory, VEHICLE_SPECS } from './VehicleFactory';
import { CarCabin, dentFrom } from './RealVehicle';
import { REAL_SEAT, REAL_RIDE, WHEEL_TURN, bikeEye } from './SeatPose';
import { CockpitInterior } from './CockpitInterior';
import { getTerrainHeight } from '../world/Terrain';

const getDriveY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

// Wheel-contact plane fit: samples the 4 wheel patches, so the body follows the real surface
// (pitch positive = nose up, roll positive = right side up, matching three.js YXZ euler).
const getDriveSlope = (x, z, heading, refY = 0, halfL = 1.7, halfW = 0.9) => {
  const sn = Math.sin(heading);
  const cs = Math.cos(heading);
  const fx = -sn * halfL;
  const fz = -cs * halfL;
  const rx = cs * halfW;
  const rz = -sn * halfW;
  const hFL = getDriveY(x + fx - rx, z + fz - rz, refY);
  const hFR = getDriveY(x + fx + rx, z + fz + rz, refY);
  const hBL = getDriveY(x - fx - rx, z - fz - rz, refY);
  const hBR = getDriveY(x - fx + rx, z - fz + rz, refY);
  const front = (hFL + hFR) * 0.5;
  const back = (hBL + hBR) * 0.5;
  const left = (hFL + hBL) * 0.5;
  const right = (hFR + hBR) * 0.5;
  return {
    pitch: THREE.MathUtils.clamp(Math.atan2(front - back, halfL * 2), -0.8, 0.8),
    roll: THREE.MathUtils.clamp(Math.atan2(right - left, halfW * 2), -0.6, 0.6),
  };
};

const GEAR_ORDER = ['R', 'N', '1', '2', '3', '4', '5'];
const GEAR_SPECS = {
  R: { minRatio: -0.34, maxRatio: 0.0,  torque: 0.78 },
  N: { minRatio: 0.0,   maxRatio: 0.0,  torque: 0.0  },
  1: { minRatio: 0.0,   maxRatio: 0.24, torque: 1.38 },
  2: { minRatio: 0.16,  maxRatio: 0.44, torque: 1.15 },
  3: { minRatio: 0.34,  maxRatio: 0.65, torque: 0.96 },
  4: { minRatio: 0.54,  maxRatio: 0.84, torque: 0.82 },
  5: { minRatio: 0.72,  maxRatio: 1.06, torque: 0.70 },
};

export class Car {
  constructor(scene) {
    this.scene = scene;
    this.mesh = new THREE.Group();
    this.mesh.rotation.order = 'YXZ';

    this.vehicleType = 'sports';
    this.colorHex = 0xe63946;
    this.specs = VEHICLE_SPECS.sports;
    this.maxHp = this.specs.maxHp;
    this.hp = this.maxHp;
    this.isDestroyed = false;

    this.heading = 0;
    this.speed = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.pitch = 0;
    this.roll = 0;
    this.angVelX = 0;
    this.angVelY = 0;
    this.angVelZ = 0;

    // Critically Damped Shock-Absorber Suspension (eliminates landing freeze & bounce jitter)
    this.suspensionDip = 0;
    this.suspensionVel = 0;
    this.airTime = 0;

    this.isAirborne = false;
    this.isFlipped = false;
    this.isDrifting = false;
    this.slip = 0;
    this.drifting = 0;
    this.yawR = 0;
    this.steerAngle = 0;
    this.bikeLean = 0;
    this.bikeDown = 0; // >0 while the bike lies on its side after a crash
    this.bikeSide = 1;
    this.lastVn = 0;
    this.wheeliePitch = 0;
    this.rotorSpeed = 0;
    this.flipDamageTimer = 0;
    this.crashInvuln = 0;
    this.autoRightTimer = 0;
    this.rockHoldTimer = 0;

    // 5-Speed + Neutral + Reverse Transmission
    this.gear = '1';
    this.manualMode = false;
    this.rpm = 850;
    this.shiftKick = 0;
    this.gasInput = false;
    this.brakeInput = false;
    this.headlightsOn = false;
    this.prevGearKeys = {};

    // First-Person Cockpit Interior
    this.firstPersonActive = false;
    this._mirrorTexture = null;
    this.cockpit = new CockpitInterior();
    this.mesh.add(this.cockpit.group);
    this.cabin = new CarCabin(); // live instruments and mirror of the modelled cars
    this.clockText = '';

    this.doorTarget = 0;
    this.smokeTimer = 0;
    this.modelRoot = null;
    this.headLights = [];

    const startY = getTerrainHeight(0, 35);
    this.mesh.position.set(0, startY, 35);

    this.initHeadlightSpots();
    this.swapVehicle('sports', 0xe63946, VEHICLE_SPECS.sports.maxHp);
    this.scene.add(this.mesh);
  }

  initHeadlightSpots() {
    const leftLight = new THREE.SpotLight(0xfff4cc, 0, 58, Math.PI / 4.2, 0.55, 1.4);
    leftLight.position.set(-0.7, 0.72, -2.1);
    leftLight.target.position.set(-1.0, -0.3, -18);
    const rightLight = new THREE.SpotLight(0xfff4cc, 0, 58, Math.PI / 4.2, 0.55, 1.4);
    rightLight.position.set(0.7, 0.72, -2.1);
    rightLight.target.position.set(1.0, -0.3, -18);
    this.mesh.add(leftLight, leftLight.target, rightLight, rightLight.target);
    this.headLights.push(leftLight, rightLight);
  }

  justPressed(input, code) {
    const down = input.isPressed(code);
    const was = !!this.prevGearKeys[code];
    this.prevGearKeys[code] = down;
    return down && !was;
  }

  isAirVehicle() {
    return this.vehicleType === 'plane' || this.vehicleType === 'heli';
  }

  isBike() {
    return this.vehicleType === 'bike';
  }

  getCollisionRadius() {
    return this.isBike() ? 0.85 : this.vehicleType === 'monster' ? 1.85 : 1.55;
  }

  // Capsule-like collision shape: several circles along the car's forward axis,
  // so the nose/tail stop at walls and the sides slide instead of snagging.
  getCollisionShape() {
    if (this.isAirVehicle()) return { r: 1.55, offsets: [0] };
    if (this.vehicleType === 'auto') return { r: .67, offsets: [.65, 0, -.65] };
    if (this.isBike()) return { r: 0.6, offsets: [0.55, -0.55] };
    if (this.vehicleType === 'monster') return { r: 1.7, offsets: [1.0, 0, -1.0] };
    if (this.vehicleType === 'truck') return { r: 1.2, offsets: [2.6, 1.0, -1.0, -2.6] };
    return { r: 1.08, offsets: [1.3, 0, -1.3] };
  }

  getCockpitBaseY() {
    if (this.vehicleType === 'monster') return 1.24;
    if (this.vehicleType === 'truck') return 1.35;
    if (this.vehicleType === 'suv') return 0.78;
    if (this.vehicleType === 'sports') return 0.58;
    if (this.vehicleType === 'plane') return 1.18;
    if (this.vehicleType === 'heli') return 1.15;
    return 0.68;
  }

  /** The modelled vehicle (engine/VehicleBatch) being driven, or null for the simple built-in ones. */
  get real() {
    return this.modelRoot?.userData.real || null;
  }

  getDriverEyeLocalOffset() {
    const seat = this.real && REAL_SEAT[this.vehicleType];
    if (seat) { // the driver's own eyes, in the cabin that rides on the springs
      const back = (seat.cab.lean ?? 0.36) * 0.72;
      return {
        x: seat.x,
        y: seat.y + seat.s * (0.08 + 0.49 * Math.cos(back) + 0.115),
        z: seat.z + seat.s * (0.49 * Math.sin(back) - 0.10),
        node: this.modelRoot.userData.bodyGroup,
      };
    }
    if (this.vehicleType === 'auto') return { x: 0, y: 1.34, z: -.31 };
    if (this.isBike()) return bikeEye(REAL_RIDE[this.bikeVariant], this) || { x: 0, y: 1.50, z: -0.02 };
    if (this.vehicleType === 'plane') return { x: 0, y: 1.94, z: -0.25 };
    if (this.vehicleType === 'heli') return { x: 0, y: 1.76, z: -0.92 };
    return {
      x: -0.34,
      y: this.getCockpitBaseY() + 0.66 - this.suspensionDip * 0.45,
      z: 0.16,
    };
  }

  setFirstPersonView(enabled, mirrorTexture = null) {
    this.firstPersonActive = enabled;
    if (mirrorTexture) this._mirrorTexture = mirrorTexture;
    const activeTex = mirrorTexture || this._mirrorTexture || null;

    const inside = enabled && !!this.real && !!REAL_SEAT[this.vehicleType];
    this.cabin.enter(this.modelRoot, inside, activeTex);
    if (inside || this.vehicleType === "auto") { // the car itself is modelled inside: nothing to swap
      this.cockpit.group.visible = false;
      this.modelRoot.visible = true;
      return;
    }

    const showCockpit = enabled && !this.isBike();
    this.cockpit.group.visible = showCockpit;
    this.cockpit.group.position.set(
      0,
      this.getCockpitBaseY() - this.suspensionDip * 0.45,
      this.vehicleType === 'heli' ? -0.95 : 0
    );
    if (activeTex) this.cockpit.setMirrorTexture(activeTex);

    const hoodColor = this.isDestroyed
      ? 0x1b1b1d
      : this.vehicleType === 'taxi'
        ? 0xf5b800
        : this.vehicleType === 'police'
          ? 0xf1f5f9
          : this.colorHex;
    this.cockpit.setPaintColor(hoodColor, !this.isAirVehicle());

    const hideExteriorModel = enabled && !this.isBike() && !this.isAirVehicle();
    if (this.modelRoot) {
      this.modelRoot.visible = !hideExteriorModel;
      if (!hideExteriorModel && !this.real && VehicleFactory.mats?.glass) {
        this.modelRoot.traverse((child) => {
          if (child.isMesh && child.material === VehicleFactory.mats.glass) {
            child.visible = !enabled || this.isBike();
          }
        });
      }
    }
  }

  swapVehicle(type = 'sports', colorHex = 0xe63946, hp = null, variant = 'sport') {
    this.bikeDown = 0;
    if (this.modelRoot) {
      this.cabin.mirror.removeFromParent();
      this.mesh.remove(this.modelRoot);
    }

    if (type === 'scooter') { type = 'bike'; variant = 'scooter'; }
    this.vehicleType = VEHICLE_SPECS[type] ? type : 'sports';
    this.colorHex = colorHex;
    this.specs = this.vehicleType === 'bike' && variant === 'scooter' ? VEHICLE_SPECS.scooter : VEHICLE_SPECS[this.vehicleType];
    this.maxHp = this.specs.maxHp;
    this.hp = hp !== null ? Math.min(this.maxHp, hp) : this.maxHp;
    this.isDestroyed = this.hp <= 0;

    this.speed = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.pitch = 0;
    this.roll = 0;
    this.angVelX = 0;
    this.angVelY = 0;
    this.angVelZ = 0;
    this.suspensionDip = 0;
    this.suspensionVel = 0;
    this.airTime = 0;
    this.isAirborne = false;
    this.isFlipped = false;
    this.isDrifting = false;
    this.bikeLean = 0;
    this.wheeliePitch = 0;
    this.gear = '1';
    this.rpm = 850;
    this.autoRightTimer = 0;

    this.bikeVariant = variant;
    this.modelRoot = VehicleFactory.createVehicle(this.vehicleType, colorHex, {
      sharedLights: false,
      variant,
    });
    VehicleFactory.applyVisualDamage(this.modelRoot, this.hp / this.maxHp);
    this.mesh.add(this.modelRoot);
    this.setFirstPersonView(this.firstPersonActive);

    const gy = getDriveY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y
    );
    if (this.mesh.position.y < gy) this.mesh.position.y = gy;
  }

  setDoorOpen(open) {
    this.doorTarget = open ? -1.18 : 0;
  }

  setHeadlights(on) {
    this.headlightsOn = on && !this.isDestroyed;
    const intensity = this.headlightsOn ? 42 : 0;
    this.headLights.forEach((l) => {
      l.intensity = intensity;
    });
    const ud = this.modelRoot?.userData;
    if (
      ud?.headLightMat &&
      !ud.sharedLights &&
      ud.headLightMat.emissiveIntensity !== undefined
    ) {
      ud.headLightMat.emissiveIntensity = this.headlightsOn ? 2.4 : 0.4;
    }
  }

  damage(amount, onExplode) {
    if (this.isDestroyed || amount <= 0) return;
    this.hp = Math.max(0, this.hp - amount);
    VehicleFactory.applyVisualDamage(this.modelRoot, this.hp / this.maxHp);
    if (this.hp <= 0) {
      this.isDestroyed = true;
      this.mesh.userData.burnId = (this.mesh.userData.burnId || 0) + 1;
      this.setHeadlights(false);
      this.cockpit.setPaintColor(0x1b1b1d, !this.isAirVehicle());
      this.applyCrashImpulse(
        { x: (Math.random() - 0.5) * 9, z: (Math.random() - 0.5) * 9 },
        6.5,
        7.5
      );
      if (onExplode) onExplode(this.mesh.position.clone());
    }
  }

  repair() {
    this.hp = this.maxHp;
    this.isDestroyed = false;
    this.isFlipped = false;
    this.isAirborne = false;
    this.autoRightTimer = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.pitch = 0;
    this.roll = 0;
    this.angVelX = 0;
    this.angVelY = 0;
    this.angVelZ = 0;
    this.suspensionDip = 0;
    this.suspensionVel = 0;
    this.airTime = 0;
    this.speed = 0;
    this.gear = '1';
    this.mesh.position.y = getDriveY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y
    );
    VehicleFactory.applyVisualDamage(this.modelRoot, 1.0);
    this.setFirstPersonView(this.firstPersonActive);
  }

  // bike crash: the machine drops onto its side and slides to a stop (the rider is thrown off by the caller)
  crashBike(side = 1) {
    this.drifting = this.yawR = this.slip = 0; // nobody is riding it: no more slide, screech or skid
    this.isDrifting = false;
    this.bikeDown = 0.001;
    this.bikeSide = side;
    this.angVelX = this.angVelY = this.angVelZ = 0;
    this.isAirborne = false;
  }

  standBike() {
    this.bikeDown = 0;
    this.startAutoRight();
  }

  updateBikeDown(dt) {
    if (this.lifting) return; // the player is heaving it upright
    this.bikeDown += dt;
    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const sp = Math.abs(this.speed);
    const ns = Math.max(0, sp - 8.5 * dt) * Math.sign(this.speed || 1);
    this.speed = ns;
    this.vx = fwdX * ns;
    this.vz = fwdZ * ns;
    this.mesh.position.x += this.vx * dt;
    this.mesh.position.z += this.vz * dt;
    this.heading += this.bikeSide * Math.min(1, Math.abs(ns) / 7) * 0.9 * dt; // swings round as it scrapes along
    const k = 1 - Math.exp(-7 * dt);
    this.roll = THREE.MathUtils.lerp(this.roll, this.bikeSide * 1.42, k);
    this.pitch = THREE.MathUtils.lerp(this.pitch, 0, k);
    const gy = getDriveY(this.mesh.position.x, this.mesh.position.z, this.mesh.position.y);
    this.mesh.position.y = THREE.MathUtils.lerp(this.mesh.position.y, gy + 0.3, 1 - Math.exp(-12 * dt));
    this.mesh.rotation.set(this.pitch, this.heading, this.roll);
    const wheels = this.mesh.userData?.wheels;
    if (wheels) for (let i = 0; i < wheels.length; i++) wheels[i].rotation.x -= ns * dt * 2.8;
  }

  startAutoRight() {
    if (this.isDestroyed) return;
    this.autoRightTimer = 0.55;
    this.angVelX = 0;
    this.angVelY = 0;
    this.angVelZ = 0;
    this.vy = Math.max(this.vy, 3.0);
  }

  // Clean surface query: no sinkDepth wobble during normal driving; roof clearance only when tilted/flipped
  getMinGroundY(x, z, pitch, roll) {
    const refY = this.mesh.position.y;
    const c = getDriveY(x, z, refY);
    const cosH = Math.cos(this.heading);
    const sinH = Math.sin(this.heading);
    const threeWheeler = this.vehicleType === 'auto';
    const halfW = this.isBike() ? 0.08 : threeWheeler ? .52 : .88; // a bike leans over on one narrow line of tyre
    const halfL = this.isBike() ? (this.bikeVariant === 'scooter' ? .58 : .90) : threeWheeler ? .87 : 1.70;
    const frontW = threeWheeler ? 0 : halfW;

    const hFL = getDriveY(
      x - sinH * halfL - cosH * frontW,
      z - cosH * halfL + sinH * frontW,
      refY
    );
    const hFR = getDriveY(
      x - sinH * halfL + cosH * frontW,
      z - cosH * halfL - sinH * frontW,
      refY
    );
    const hRL = getDriveY(
      x + sinH * halfL - cosH * halfW,
      z + cosH * halfL + sinH * halfW,
      refY
    );
    const hRR = getDriveY(
      x + sinH * halfL + cosH * halfW,
      z + cosH * halfL - sinH * halfW,
      refY
    );
    if (Math.max(Math.abs(roll), Math.abs(pitch)) < 0.95) {
      // every wheel must rest on / above the surface for the CURRENT body tilt -> never half-buried
      const sP = Math.sin(pitch);
      const sR = Math.sin(roll) * Math.cos(pitch);
      const need = (h, side, fwd) => h - (side * halfW * sR + fwd * halfL * sP);
      return Math.max(
        c,
        need(hFL, -1, 1),
        need(hFR, 1, 1),
        need(hRL, -1, -1),
        need(hRR, 1, -1)
      );
    }
    const baseTerrain = Math.max(c, (hFL + hFR + hRL + hRR) * 0.25);

    const roofH =
      this.vehicleType === 'monster'
        ? 2.0
        : this.vehicleType === 'suv'
          ? 1.55
          : this.isBike()
            ? 1.0
            : 1.32;
    const upCos = Math.cos(roll) * Math.cos(pitch);
    const sR = Math.abs(Math.sin(roll));
    const sP = Math.abs(Math.sin(pitch));

    const sinkDepth =
      upCos < 0
        ? -upCos * roofH + sR * halfW * 0.5 + sP * halfL * 0.3
        : sR * halfW * 0.65 + sP * halfL * 0.35;

    return baseTerrain + Math.max(0, sinkDepth);
  }

  // Smooth Tangential Wall / Divider / Barrier Sliding (ZERO sticking, vibration, or control lockout)
  handleWallCollision(resolvedX, resolvedZ, onHardCrash, spawnSparks) {
    const pos = this.mesh.position;
    const dx = resolvedX - pos.x;
    const dz = resolvedZ - pos.z;
    const pen = Math.hypot(dx, dz);
    this.lastVn = 0;
    if (pen < 0.0001) return { camShake: 0 };

    const nx = dx / pen;
    const nz = dz / pen;

    // Push cleanly outside barrier with 0.03m anti-jitter margin
    pos.x = resolvedX + nx * 0.03;
    pos.z = resolvedZ + nz * 0.03;

    const vn = -(this.vx * nx + this.vz * nz);
    this.lastVn = vn;
    const tx = -nz;
    const tz = nx;
    const vt = this.vx * tx + this.vz * tz;

    if (vn <= 0.15) return { camShake: 0 };

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);

    // 1. Light & Medium Scrapes / Glancing Barrier Hits -> Smooth Tangential Wall-Slide
    if (vn < 33) {
      const slideRetention = vn < 12 ? 0.90 : 0.72;
      const bounceOut = vn > 14 ? Math.min(3.5, vn * 0.14) : 0.25;
      this.vx = tx * (vt * slideRetention) + nx * bounceOut;
      this.vz = tz * (vt * slideRetention) + nz * bounceOut;

      const newForwardSpd = this.vx * fwdX + this.vz * fwdZ;
      this.speed = THREE.MathUtils.lerp(this.speed * 0.55, newForwardSpd, 0.75);

      // Gently guide car nose parallel to curved walls/barriers when scraping
      if (Math.abs(vt) > 3.5) {
        const alignSign = vt >= 0 ? 1 : -1;
        const targetYaw = Math.atan2(-(tx * alignSign), -(tz * alignSign));
        const yawDiff = Math.atan2(
          Math.sin(targetYaw - this.heading),
          Math.cos(targetYaw - this.heading)
        );
        if (Math.abs(yawDiff) < 0.95) {
          this.heading += yawDiff * Math.min(0.18, pen * 0.35 + 0.04);
        }
      }

      regrip(this, 0.4);
      this.suspensionVel += Math.min(2.2, vn * 0.09);

      if (vn > 6 && this.crashInvuln <= 0) {
        if (spawnSparks) {
          spawnSparks(
            pos.x - nx * 0.9,
            pos.y + 0.75,
            pos.z - nz * 0.9,
            vn > 15 ? 10 : 5
          );
        }
        dentFrom(this.real, nx, nz, vn);
        if (vn > 10) {
          this.damage(vn * (this.isAirVehicle() ? 1.9 : 0.65), onHardCrash);
        }
        this.crashInvuln = 0.26;
        return { camShake: Math.min(0.24, vn * 0.009) };
      }
      return { camShake: 0 };
    }

    // 2. Extreme 120+ km/h Head-On Slam -> Cinematic Flip
    if (this.crashInvuln <= 0) {
      dentFrom(this.real, nx, nz, vn);
      this.damage(vn * (this.isAirVehicle() ? 2.6 : 1.15), onHardCrash);
      this.applyCrashImpulse(
        {
          x: nx * vn * 0.26 + tx * vt * 0.35,
          z: nz * vn * 0.26 + tz * vt * 0.35,
        },
        Math.min(6.8, (vn - 26) * 0.30),
        Math.min(6.2, (vn - 26) * 0.25)
      );
      if (spawnSparks) {
        spawnSparks(pos.x - nx * 1.1, pos.y + 0.9, pos.z - nz * 1.1, 16);
      }
      return { camShake: 0.38 };
    }
    return { camShake: 0.10 };
  }

  applyCrashImpulse(dirXZ = { x: 0, z: 0 }, spinPower = 5.0, launchY = 6.0) {
    const massMult =
      this.vehicleType === 'bike'
        ? 1.25
        : this.vehicleType === 'monster'
          ? 0.65
          : 1.0;
    this.vx = (dirXZ.x || 0) * massMult;
    this.vz = (dirXZ.z || 0) * massMult;
    this.vy = Math.max(this.vy, Math.min(10, launchY * massMult));
    this.isAirborne = true;

    const signZ = Math.random() > 0.5 ? 1 : -1;
    const signX = Math.random() > 0.5 ? 1 : -1;
    this.angVelZ = THREE.MathUtils.clamp(
      this.angVelZ + signZ * spinPower * 0.80 * massMult,
      -8,
      8
    );
    this.angVelX = THREE.MathUtils.clamp(
      this.angVelX + signX * spinPower * 0.45 * massMult,
      -6,
      6
    );
    this.angVelY = THREE.MathUtils.clamp(
      (Math.random() - 0.5) * spinPower * 0.6,
      -4,
      4
    );
    this.crashInvuln = 0.35;
  }

  getSpeedKmh() {
    const totalSpd = this.isAirVehicle()
      ? Math.hypot(this.vx, this.vy, this.vz)
      : Math.max(Math.abs(this.speed), Math.hypot(this.vx, this.vz));
    return Math.round(totalSpd * 3.6);
  }

  shiftGear(deltaStep) {
    const idx = GEAR_ORDER.indexOf(this.gear);
    const nextIdx = THREE.MathUtils.clamp(
      idx + deltaStep,
      0,
      GEAR_ORDER.length - 1
    );
    if (nextIdx !== idx) {
      this.gear = GEAR_ORDER[nextIdx];
      this.shiftKick = 0.045;
    }
  }

  updateTransmission(delta, input, fwd) {
    if (this.justPressed(input, 'KeyN')) {
      this.manualMode = !this.manualMode;
    }
    if (this.justPressed(input, 'KeyE')) {
      this.manualMode = true;
      this.shiftGear(1);
    }
    if (this.justPressed(input, 'KeyQ')) {
      this.manualMode = true;
      this.shiftGear(-1);
    }

    const maxSpd = this.specs.maxSpeed;
    const spdRatio = this.speed / maxSpd;

    if (!this.manualMode) {
      if (this.speed < -0.5 || (fwd < 0 && this.speed <= 0.6)) {
        this.gear = 'R';
      } else if (Math.abs(this.speed) < 0.25 && fwd === 0) {
        this.gear = 'N';
      } else {
        let targetGear = '1';
        if (spdRatio > 0.78) targetGear = '5';
        else if (spdRatio > 0.58) targetGear = '4';
        else if (spdRatio > 0.38) targetGear = '3';
        else if (spdRatio > 0.20) targetGear = '2';
        if (targetGear !== this.gear) {
          if (targetGear > this.gear) this.shiftCut = 0.13; // the clutch is in for a moment
          this.gear = targetGear;
          this.shiftKick = 0.032;
        }
      }
    }

    const gSpec = GEAR_SPECS[this.gear] || GEAR_SPECS[1];
    let targetRpm = 880;
    if (this.gear === 'N') {
      targetRpm = fwd > 0 ? 5400 : 880;
    } else if (this.gear === 'R') {
      targetRpm = 950 + Math.min(1, Math.abs(spdRatio) / 0.34) * 5600;
    } else {
      const span = Math.max(0.12, gSpec.maxRatio - gSpec.minRatio * 0.7);
      const bandProgress = THREE.MathUtils.clamp(
        (Math.max(0, spdRatio) - gSpec.minRatio * 0.7) / span,
        0,
        1.08
      );
      targetRpm = 1100 + bandProgress * 6200 + (fwd > 0 ? 350 : 0);
    }
    if (this.burning) targetRpm = 6900 + Math.random() * 500;
    this.rpm = THREE.MathUtils.lerp(
      this.rpm,
      THREE.MathUtils.clamp(targetRpm, 820, 7850),
      1 - Math.exp(-10 * delta)
    );
    this.shiftKick = THREE.MathUtils.lerp(
      this.shiftKick,
      0,
      1 - Math.exp(-12 * delta)
    );
  }

  updateSuspension(dt) {
    const acc = -95 * this.suspensionDip - 15 * this.suspensionVel;
    this.suspensionVel += acc * dt;
    this.suspensionDip = THREE.MathUtils.clamp(
      this.suspensionDip + this.suspensionVel * dt,
      -0.18,
      0.34
    );
    if (this.real && !this.isBike()) this.modelRoot.userData.bodyGroup.position.y = -this.suspensionDip * 0.7; // the wheels stay on the road
    else if (this.modelRoot) {
      this.modelRoot.position.y = -this.suspensionDip;
    }
    if (this.cockpit.group.visible) {
      this.cockpit.group.position.y =
        this.getCockpitBaseY() - this.suspensionDip * 0.45;
    }
  }

  updatePlane(delta, input, onHardCrash) {
    const accel = input.isPressed('KeyW') ? 1 : 0;
    const brake = input.isPressed('KeyS') ? 1 : 0;
    const turnL = input.isPressed('KeyA') ? 1 : 0;
    const turnR = input.isPressed('KeyD') ? 1 : 0;
    const boost = input.isPressed('ShiftLeft') || input.isPressed('ShiftRight');
    const pitchUp = input.isPressed('Space') || input.isPressed('ArrowDown');
    const pitchDown =
      input.isPressed('ControlLeft') ||
      input.isPressed('KeyC') ||
      input.isPressed('ArrowUp');

    this.gasInput = accel > 0 || boost;
    this.brakeInput = brake > 0;
    this.gear = boost ? 'B' : 'F';
    this.rpm =
      1200 + Math.min(1, Math.abs(this.speed) / this.specs.maxSpeed) * 6500;

    const maxSpd = boost ? this.specs.maxSpeed * 1.28 : this.specs.maxSpeed;
    if (!this.isDestroyed) {
      if (accel || boost) {
        this.speed = Math.min(
          maxSpd,
          this.speed + (boost ? 44 : this.specs.accel) * delta
        );
      } else if (brake) {
        this.speed = Math.max(-6, this.speed - 24 * delta);
      } else {
        this.speed *= Math.pow(0.86, delta);
      }
    } else {
      this.speed *= Math.pow(0.55, delta);
    }

    const gy = getDriveY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y
    );
    const airborne = this.mesh.position.y > gy + 0.45;
    this.isAirborne = airborne;

    const ud = this.modelRoot?.userData;
    if (ud?.afterburner) {
      ud.afterburner.visible = !this.isDestroyed && boost && this.speed > 18;
    }

    const steer = turnL - turnR;
    this.steerAngle = THREE.MathUtils.lerp(
      this.steerAngle,
      steer * 0.45,
      1 - Math.exp(-10 * delta)
    );

    if (!airborne) {
      if (Math.abs(this.speed) > 0.5) {
        this.heading += steer * 1.35 * delta * Math.sign(this.speed);
      }
      this.roll = THREE.MathUtils.lerp(this.roll, 0, 1 - Math.exp(-8 * delta));
      const slope = getDriveSlope(
        this.mesh.position.x,
        this.mesh.position.z,
        this.heading,
        this.mesh.position.y
      );

      if (pitchUp && this.speed > 20 && !this.isDestroyed) {
        this.pitch = THREE.MathUtils.lerp(
          this.pitch,
          0.32,
          1 - Math.exp(-6 * delta)
        );
        this.vy = Math.max(this.vy, (this.speed - 16) * 0.48);
        this.mesh.position.y += this.vy * delta;
      } else {
        this.pitch = THREE.MathUtils.lerp(
          this.pitch,
          slope.pitch,
          1 - Math.exp(-8 * delta)
        );
        this.vy = 0;
        this.mesh.position.y = gy;
      }
      this.vx = -Math.sin(this.heading) * this.speed;
      this.vz = -Math.cos(this.heading) * this.speed;
      this.mesh.position.x += this.vx * delta;
      this.mesh.position.z += this.vz * delta;
    } else {
      const pitchInput = (pitchUp ? 1 : 0) - (pitchDown ? 1 : 0);
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + pitchInput * 1.45 * delta,
        -0.85,
        0.85
      );
      if (pitchInput === 0) {
        this.pitch = THREE.MathUtils.lerp(
          this.pitch,
          0,
          1 - Math.exp(-1.4 * delta)
        );
      }

      const targetRoll = steer * 0.92;
      this.roll = THREE.MathUtils.lerp(
        this.roll,
        targetRoll,
        1 - Math.exp(-5.5 * delta)
      );
      this.heading += (this.roll * 1.45 + steer * 0.45) * delta;

      const stallDrop =
        this.speed < 20 || this.isDestroyed
          ? (22 - Math.min(22, this.speed)) * 0.72
          : 0;
      const cosP = Math.cos(this.pitch);
      this.vx = -Math.sin(this.heading) * cosP * this.speed;
      this.vz = -Math.cos(this.heading) * cosP * this.speed;
      this.vy = Math.sin(this.pitch) * this.speed - stallDrop;

      this.mesh.position.x += this.vx * delta;
      this.mesh.position.y += this.vy * delta;
      this.mesh.position.z += this.vz * delta;

      if (this.mesh.position.y > 145) {
        this.mesh.position.y = 145;
        this.pitch = Math.min(this.pitch, 0);
      }

      const newGy = getDriveY(
        this.mesh.position.x,
        this.mesh.position.z,
        this.mesh.position.y
      );
      if (this.mesh.position.y <= newGy) {
        this.mesh.position.y = newGy;
        const hardDive =
          this.vy < -15 || Math.abs(this.roll) > 0.75 || this.pitch < -0.45;
        if (hardDive && !this.isDestroyed) {
          this.damage(95, onHardCrash);
          this.applyCrashImpulse(
            { x: this.vx * 0.35, z: this.vz * 0.35 },
            6.0,
            6.0
          );
        } else {
          this.vy = 0;
          this.pitch = 0;
          this.roll = 0;
        }
      }
    }

    this.mesh.rotation.set(this.pitch, this.heading, this.roll);
  }

  updateHelicopter(delta, input, onHardCrash) {
    const fwd =
      (input.isPressed('KeyW') ? 1 : 0) - (input.isPressed('KeyS') ? 1 : 0);
    const yawIn =
      (input.isPressed('KeyA') ? 1 : 0) - (input.isPressed('KeyD') ? 1 : 0);
    const strafe =
      (input.isPressed('KeyE') ? 1 : 0) - (input.isPressed('KeyQ') ? 1 : 0);
    const liftUp = input.isPressed('Space') || input.isPressed('ShiftLeft');
    const liftDown = input.isPressed('ControlLeft') || input.isPressed('KeyC');

    this.gasInput = liftUp || fwd > 0;
    this.brakeInput = liftDown;
    this.gear = liftUp ? 'UP' : 'H';
    this.steerAngle = THREE.MathUtils.lerp(
      this.steerAngle,
      yawIn * 0.45,
      1 - Math.exp(-10 * delta)
    );

    const gy = getDriveY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y
    );
    const airborne = this.mesh.position.y > gy + 0.35;
    this.isAirborne = airborne;

    if (!this.isDestroyed) {
      this.rotorSpeed = THREE.MathUtils.lerp(
        this.rotorSpeed,
        airborne || liftUp ? 26 : 12,
        1 - Math.exp(-3 * delta)
      );
      this.rpm = 1800 + (this.rotorSpeed / 26) * 5800;
      this.heading += yawIn * 2.1 * delta;

      const targetVy = liftUp ? 14 : liftDown ? -12 : 0;
      this.vy = THREE.MathUtils.lerp(
        this.vy,
        targetVy,
        1 - Math.exp(-4.5 * delta)
      );

      if (airborne || liftUp) {
        const fwdX = -Math.sin(this.heading);
        const fwdZ = -Math.cos(this.heading);
        const rightX = Math.cos(this.heading);
        const rightZ = -Math.sin(this.heading);

        const tvx =
          (fwdX * fwd + rightX * strafe * 0.72) * this.specs.maxSpeed * 0.78;
        const tvz =
          (fwdZ * fwd + rightZ * strafe * 0.72) * this.specs.maxSpeed * 0.78;
        this.vx = THREE.MathUtils.lerp(this.vx, tvx, 1 - Math.exp(-2.8 * delta));
        this.vz = THREE.MathUtils.lerp(this.vz, tvz, 1 - Math.exp(-2.8 * delta));

        this.pitch = THREE.MathUtils.lerp(
          this.pitch,
          -fwd * 0.30,
          1 - Math.exp(-5 * delta)
        );
        this.roll = THREE.MathUtils.lerp(
          this.roll,
          -strafe * 0.32 + yawIn * 0.16,
          1 - Math.exp(-5 * delta)
        );
      } else {
        this.vx *= Math.pow(0.05, delta);
        this.vz *= Math.pow(0.05, delta);
        this.pitch = THREE.MathUtils.lerp(
          this.pitch,
          0,
          1 - Math.exp(-8 * delta)
        );
        this.roll = THREE.MathUtils.lerp(
          this.roll,
          0,
          1 - Math.exp(-8 * delta)
        );
      }
    } else {
      this.rotorSpeed *= Math.pow(0.3, delta);
      this.vy -= 18 * delta;
      this.heading += 4.5 * delta;
      this.roll += 2.2 * delta;
      this.pitch += 1.5 * delta;
    }

    this.mesh.position.x += this.vx * delta;
    this.mesh.position.y += this.vy * delta;
    this.mesh.position.z += this.vz * delta;
    this.speed = Math.hypot(this.vx, this.vz);

    if (this.mesh.position.y > 135) {
      this.mesh.position.y = 135;
      this.vy = Math.min(0, this.vy);
    }

    const newGy = getDriveY(
      this.mesh.position.x,
      this.mesh.position.z,
      this.mesh.position.y
    );
    if (this.mesh.position.y <= newGy) {
      this.mesh.position.y = newGy;
      if (this.vy < -14 && !this.isDestroyed) this.damage(95, onHardCrash);
      this.vy = 0;
    }

    this.mesh.rotation.set(this.pitch, this.heading, this.roll);
  }

  update(delta, input, onHardCrash = null) {
    const dt = Math.min(delta, 0.033);
    if (this.crashInvuln > 0) this.crashInvuln -= dt;

    if (this.vehicleType === 'plane') {
      this.updatePlane(dt, input, onHardCrash);
      return;
    }
    if (this.vehicleType === 'heli') {
      this.updateHelicopter(dt, input, onHardCrash);
      return;
    }

    if (this.bikeDown > 0 && this.isBike()) {
      this.updateBikeDown(dt);
      return;
    }

    this.updateSuspension(dt);

    const wrapAng = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    this.pitch = wrapAng(this.pitch);
    this.roll = wrapAng(this.roll);

    const slope = getDriveSlope(
      this.mesh.position.x,
      this.mesh.position.z,
      this.heading,
      this.mesh.position.y
    );
    const steerRaw =
      (input.isPressed('KeyA') || input.isPressed('ArrowLeft') ? 1 : 0) -
      (input.isPressed('KeyD') || input.isPressed('ArrowRight') ? 1 : 0);
    // smoothed steering wheel: eases in (slower at speed) and self-centres quickly -> no twitchy digital steering
    if (this.steerSmooth === undefined) this.steerSmooth = 0;
    {
      const spdN = Math.min(1, Math.abs(this.speed || 0) / 40);
      const rate = this.isBike() ? 40 // a rider flicks it over at once
        : steerRaw === 0 || Math.sign(steerRaw) !== Math.sign(this.steerSmooth) && this.steerSmooth !== 0
        ? 20
        : 18 - 5 * spdN;
      const diff = steerRaw - this.steerSmooth;
      const step = rate * dt;
      this.steerSmooth += Math.abs(diff) <= step ? diff : Math.sign(diff) * step;
    }
    const steerIn = this.steerSmooth;

    if (
      this.justPressed(input, 'KeyR') &&
      (this.isFlipped || Math.abs(this.roll) > 1.15)
    ) {
      this.startAutoRight();
    }

    if (this.autoRightTimer > 0) {
      this.autoRightTimer -= dt;
      this.pitch = THREE.MathUtils.lerp(
        this.pitch,
        slope.pitch,
        1 - Math.exp(-10 * dt)
      );
      this.roll = THREE.MathUtils.lerp(
        this.roll,
        slope.roll,
        1 - Math.exp(-10 * dt)
      );
      this.vy -= 18 * dt;
      this.mesh.position.y += this.vy * dt;
      const minY = this.getMinGroundY(
        this.mesh.position.x,
        this.mesh.position.z,
        this.pitch,
        this.roll
      );
      if (this.mesh.position.y <= minY) {
        this.mesh.position.y = minY;
        this.vy = 0;
      }
      this.isFlipped = Math.abs(this.roll) > 1.35 || Math.abs(this.pitch) > 1.35;
      if (this.autoRightTimer <= 0) {
        this.roll = slope.roll;
        this.pitch = slope.pitch;
        this.isFlipped = false;
        this.isAirborne = false;
      }
      this.mesh.rotation.set(this.pitch, this.heading, this.roll);
      return;
    }

    this.isFlipped = Math.abs(this.roll) > 1.35 || Math.abs(this.pitch) > 1.35;
    const tumbling =
      this.isFlipped ||
      Math.abs(this.angVelZ) > 1.1 ||
      Math.abs(this.angVelX) > 1.1;

    // 1. AIRBORNE / FLIPPED BRANCH (Shock-Absorber Touchdown -> Instant Control Recovery!)
    if (this.isAirborne || tumbling) {
      this.airTime += dt;
      const subDt = dt * 0.5;
      for (let s = 0; s < 2; s++) {
        this.vy -= 23.0 * subDt;
        this.mesh.position.x += this.vx * subDt;
        this.mesh.position.y += this.vy * subDt;
        this.mesh.position.z += this.vz * subDt;

        if (!tumbling) {
          this.pitch = THREE.MathUtils.lerp(
            this.pitch,
            THREE.MathUtils.clamp(this.vy * 0.028, -0.25, 0.25),
            1 - Math.exp(-3.5 * subDt)
          );
          this.roll = THREE.MathUtils.lerp(
            this.roll,
            0,
            1 - Math.exp(-4.0 * subDt)
          );
          this.heading += steerIn * 0.55 * subDt;
        } else {
          this.pitch = wrapAng(this.pitch + this.angVelX * subDt);
          this.roll = wrapAng(this.roll + this.angVelZ * subDt);
          this.heading += this.angVelY * subDt;
        }

        const minY = this.getMinGroundY(
          this.mesh.position.x,
          this.mesh.position.z,
          this.pitch,
          this.roll
        );
        if (this.mesh.position.y <= minY) {
          this.mesh.position.y = minY;
          const landingSpeed = -this.vy;
          const landedUpright =
            Math.abs(this.roll) < 1.1 && Math.abs(this.pitch) < 1.1;

          if (landedUpright) {
            // Smooth upright touchdown: zero bounce-lock, absorb impact in visual suspension!
            this.vy = 0;
            this.isAirborne = false;
            this.airTime = 0;
            this.angVelX = 0;
            this.angVelY = 0;
            this.angVelZ = 0;
            if (landingSpeed > 2.2) {
              this.suspensionVel += Math.min(4.8, landingSpeed * 0.34);
            }
            if (landingSpeed > 15 && this.crashInvuln <= 0) {
              this.damage((landingSpeed - 12) * 1.4, onHardCrash);
              this.crashInvuln = 0.30;
            }
            const fwdX = -Math.sin(this.heading);
            const fwdZ = -Math.cos(this.heading);
            this.speed = this.vx * fwdX + this.vz * fwdZ;
            regrip(this, 0.6);
            break;
          } else {
            if (landingSpeed > 6.0) {
              if (this.crashInvuln <= 0) {
                this.damage(landingSpeed * 1.5, onHardCrash);
                this.crashInvuln = 0.28;
              }
              this.vy = landingSpeed * 0.24;
              this.vx *= 0.72;
              this.vz *= 0.72;
              this.angVelX *= 0.50;
              this.angVelZ *= 0.50;
            } else {
              this.vy = 0;
              this.isAirborne = false;
              const drag = Math.pow(0.08, subDt);
              this.vx *= drag;
              this.vz *= drag;
              this.angVelX *= Math.pow(0.04, subDt);
              this.angVelY *= Math.pow(0.04, subDt);
              this.angVelZ *= Math.pow(0.04, subDt);
            }
          }
        } else {
          this.isAirborne = true;
        }
      }

      this.isFlipped =
        Math.abs(this.roll) > 1.35 || Math.abs(this.pitch) > 1.35;

      if (this.isFlipped && !this.isDestroyed) {
        if (Math.abs(steerIn) > 0) {
          this.rockHoldTimer += dt;
          const dirToUpright = this.roll >= 0 ? -1 : 1;
          this.roll = wrapAng(this.roll + dirToUpright * 4.0 * dt);
          this.pitch = THREE.MathUtils.lerp(
            this.pitch,
            slope.pitch,
            1 - Math.exp(-5 * dt)
          );
          if (this.rockHoldTimer > 0.65 || Math.abs(this.roll) < 1.15) {
            this.startAutoRight();
          }
        } else {
          this.rockHoldTimer = 0;
          if (!this.isAirborne) {
            const roofRoll = this.roll >= 0 ? Math.PI : -Math.PI;
            this.roll = THREE.MathUtils.lerp(
              this.roll,
              roofRoll,
              1 - Math.exp(-4.5 * dt)
            );
            this.pitch = THREE.MathUtils.lerp(
              this.pitch,
              slope.pitch,
              1 - Math.exp(-4.5 * dt)
            );
          }
        }
      }

      if (this.isAirborne || this.isFlipped) {
        const fwdX = -Math.sin(this.heading);
        const fwdZ = -Math.cos(this.heading);
        this.speed = this.vx * fwdX + this.vz * fwdZ;
        this.mesh.rotation.set(this.pitch, this.heading, this.roll);
        return;
      }
    }

    // 2. NORMAL GROUND DRIVING BRANCH
    const fwd =
      (input.isPressed('KeyW') || input.isPressed('ArrowUp') ? 1 : 0) -
      (input.isPressed('KeyS') || input.isPressed('ArrowDown') ? 1 : 0);
    const handbrake = input.isPressed('Space');
    const boost = input.isPressed('ShiftLeft') || input.isPressed('ShiftRight');

    this.gasInput = fwd > 0;
    this.brakeInput = fwd < 0 || handbrake;

    this.updateTransmission(dt, input, fwd);
    const tune = tuneOf(this), grip = this.surfaceGrip ?? 1, speedWas = this.speed;
    this.shiftCut = Math.max(0, (this.shiftCut || 0) - dt);
    // throttle against the handbrake: the rear tyres spin where they stand (steer: donuts)
    const burn = handbrake && fwd > 0 && Math.abs(this.speed) < 7 && !this.isDestroyed && !this.drifting;

    if (burn) {
      const roll = this.isBike() ? 0 : Math.abs(steerIn) * 3.4;
      this.speed += (roll - this.speed) * (1 - Math.exp(-5 * dt));
    } else if (!this.isDestroyed) {
      const gSpec = GEAR_SPECS[this.gear] || GEAR_SPECS[1];
      const bikeBoost = boost && this.isBike() ? 1.18 : 1.0;
      const baseMax = this.specs.maxSpeed * bikeBoost;
      const gearMax = baseMax * gSpec.maxRatio;
      const gearMin = baseMax * gSpec.minRatio;
      const accelPower = this.specs.accel * gSpec.torque * bikeBoost;

      if (this.gear === 'N') {
        if (fwd < 0) {
          this.speed = THREE.MathUtils.lerp(
            this.speed,
            0,
            1 - Math.exp(-6 * dt)
          );
        } else {
          this.speed *= Math.pow(0.45, dt);
        }
      } else if (this.gear === 'R') {
        if (fwd < 0 || (this.manualMode && fwd > 0)) {
          const revThrottle = this.manualMode ? fwd > 0 : fwd < 0;
          if (revThrottle) {
            this.speed = Math.max(gearMin, this.speed - accelPower * dt);
          } else {
            this.speed = Math.min(0, this.speed + 32 * dt);
          }
        } else if (fwd > 0) {
          this.speed = Math.min(0, this.speed + tune.brake * dt); // forwards again: brake first
        } else {
          this.speed *= Math.pow(0.28, dt);
        }
      } else {
        if (fwd > 0) {
          if (this.speed < gearMax) {
            // the engine pulls hardest low down; air pushes back harder the faster it goes; wet tyres spin
            const v = this.speed / baseMax, pull = (1.12 - 0.62 * v * v) * (0.5 + 0.5 * grip) * (this.shiftCut > 0 ? 0.25 : 1) * (this.drifting ? 0.8 : 1 - 0.85 * Math.min(1, (this.speed * (this.yawR || 0)) / tune.grip) ** 2); // tyres busy turning have little left for pushing
            this.speed = Math.min(gearMax, this.speed + accelPower * pull * dt);
          } else {
            this.speed = Math.max(gearMax, this.speed - 14 * dt);
          }
        } else if (fwd < 0) {
          if (this.speed > 0.6) this.speed = Math.max(0, this.speed - tune.brake * (0.4 + 0.6 * grip) * dt);
          else if (!this.manualMode) {
            this.speed = Math.max(-13, this.speed - 16 * dt);
          } else {
            this.speed = 0;
          }
        } else {
          // off the throttle it rolls on: engine braking, rolling resistance and air
          const v = Math.abs(this.speed);
          this.speed -= Math.sign(this.speed) * Math.min(v, (1.8 + v * 0.07 + v * v * 0.0018) * dt);
        }
      }

      if (handbrake && !this.isBike()) {
        this.speed *= Math.pow(this.drifting ? 0.74 : 0.36, dt); // a drift keeps its pace, a parked brake stops
      }
    } else {
      this.speed *= Math.pow(0.12, dt);
    }

    const speedFactor = Math.min(1, Math.abs(this.speed) / 6.5);
    stepTyres(this, dt, { steer: steerIn, throttle: fwd > 0, brake: fwd < 0, handbrake, burn }, grip);
    this.push = THREE.MathUtils.lerp(this.push || 0, THREE.MathUtils.clamp((this.speed - speedWas) / dt, -40, 40), 1 - Math.exp(-14 * dt)); // felt acceleration

    this.steerAngle = THREE.MathUtils.lerp(
      this.steerAngle,
      THREE.MathUtils.clamp(this.wheelDelta * 1.6, -0.55, 0.55),
      1 - Math.exp(-12 * dt)
    );

    const prevY = this.mesh.position.y;
    this.mesh.position.x += this.vx * dt;
    this.mesh.position.z += this.vz * dt;

    const nextGroundY = Math.max(
      this.getMinGroundY(
        this.mesh.position.x,
        this.mesh.position.z,
        slope.pitch,
        slope.roll
      ),
      this.getMinGroundY(
        this.mesh.position.x,
        this.mesh.position.z,
        this.pitch,
        this.roll
      )
    );
    const groundDrop = prevY - nextGroundY;

    // Natural Uphill->Downhill Cresting: only airborne on genuine steep ledges, never fake rocket jumps!
    if (groundDrop > 0.65 && Math.abs(this.speed) > 26) {
      this.isAirborne = true;
      this.airTime = 0;
      this.vy = THREE.MathUtils.clamp(
        Math.sin(this.pitch) * Math.abs(this.speed) * 0.45,
        -1.5,
        2.2
      );
      this.angVelX = 0;
      this.angVelZ = 0;
    } else {
      const stepDelta = nextGroundY - prevY;
      if (stepDelta > 0.12 && Math.abs(this.speed) > 12) {
        this.suspensionVel += Math.min(1.8, stepDelta * 3.2);
      }
      const followRate = groundDrop > 0 ? 18 : 26;
      this.mesh.position.y = Math.max(
        nextGroundY,
        THREE.MathUtils.lerp(
          this.mesh.position.y,
          nextGroundY,
          1 - Math.exp(-followRate * dt)
        )
      );
      this.vy = 0;
    }

    if (this.isBike()) {
      // the rider throws it over first and the turn follows; hard on the front brake the back wheel comes up
      const sp = Math.abs(this.speed), into = steerIn * Math.min(1, sp / 12) * 0.08;
      const targetLean = THREE.MathUtils.clamp(Math.atan((this.speed * (this.yawR || 0)) / 34) * (this.drifting ? 0.3 : 0.42) + into, -0.42, 0.42);
      this.wheelieT = boost && !handbrake && this.speed > 8 && fwd > 0 ? (this.wheelieT || 0) + dt : 0;
      const targetWheelie = this.wheelieT ? 0.46 + Math.sin(this.wheelieT * 2.6) * 0.07
        : fwd > 0 && !burn && this.speed > 2 && this.speed < 13 && Math.abs(steerIn) < 0.3 ? 0.075
        : fwd < 0 && this.speed > 13 && Math.abs(steerIn) < 0.4 ? -0.17 : 0;
      this.bikeLean = THREE.MathUtils.lerp(
        this.bikeLean,
        targetLean,
        1 - Math.exp(-14 * dt)
      );
      this.wheeliePitch = THREE.MathUtils.lerp(
        this.wheeliePitch,
        targetWheelie,
        1 - Math.exp(-8 * dt)
      );
      this.pitch = THREE.MathUtils.lerp(
        this.pitch,
        slope.pitch + this.wheeliePitch,
        1 - Math.exp(-12 * dt)
      );
      this.roll = THREE.MathUtils.lerp(
        this.roll,
        slope.roll + this.bikeLean,
        1 - Math.exp(-18 * dt)
      );
    } else {
      // the body leans out by how hard the tyres are pushing
      const bodyRoll = -THREE.MathUtils.clamp((this.speed * (this.yawR || 0)) / 40, -1, 1) * 0.075 * tune.soft * speedFactor * (this.drifting ? 1.2 : 1.0);
      const accelPitch = THREE.MathUtils.clamp(this.push * 0.0019 * tune.soft, -0.075, 0.05) + this.shiftKick * 0.6 + (burn ? 0.03 : 0);
      const own = !!this.real; // modelled cars lean on their springs, the wheels stay flat (see updateVisuals)
      this.bodyPitch = accelPitch;
      this.bodyRoll = bodyRoll;
      this.pitch = THREE.MathUtils.lerp(
        this.pitch,
        slope.pitch + (own ? 0 : accelPitch),
        1 - Math.exp(-15 * dt)
      );
      this.roll = THREE.MathUtils.lerp(
        this.roll,
        slope.roll + (own ? 0 : bodyRoll),
        1 - Math.exp(-15 * dt)
      );
    }

    this.mesh.rotation.set(this.pitch, this.heading, this.roll);
  }

  // steering wheel, brake and reversing lamps, body lean and the instruments of a modelled car
  updateReal(delta, ud) {
    const v = ud.real;
    if (ud.steerNode) ud.steerNode.rotation.z = this.steerAngle * WHEEL_TURN;
    if (!this.isDestroyed) {
      v.brake = this.brakeInput && this.speed > 0.4 ? 1 : 0;
      v.reverse = this.gear === 'R' || this.speed < -0.6 ? 1 : 0;
    }
    if (!this.isBike() && !this.isAirVehicle()) {
      const free = this.isAirborne || this.isFlipped;
      // weight on real springs: it dives, squats and leans a touch too far, then settles
      const B = ud.bodyGroup.rotation, S = (this._sprung ||= { x: 0, z: 0 }), dt = Math.min(delta, 0.033);
      S.x += (((free ? 0 : this.bodyPitch || 0) - B.x) * 95 - S.x * 10.5) * dt;
      S.z += (((free ? 0 : this.bodyRoll || 0) - B.z) * 80 - S.z * 9.5) * dt;
      B.x += S.x * dt; B.z += S.z * dt;
    }
    if (this.firstPersonActive && v.type.cab) {
      this.cabin.draw(delta, {
        speed: this.getSpeedKmh(), rpm: this.rpm / 8000, gear: this.gear, hp: this.hp / this.maxHp, lights: this.headlightsOn,
        left: false, right: false, clock: this.clockText,
      });
    }
  }

  updateVisuals(delta, vehicleFX, onExplode) {
    const ud = this.modelRoot?.userData;
    if (!ud) return;
    if (ud.real) this.updateReal(delta, ud);

    if (ud.wheels && ud.wheels.length > 0 && !this.isAirborne) {
      const spin =
        this.speed * delta * (ud.wheelRadius ? 1 / ud.wheelRadius : this.vehicleType === 'monster' ? 1.3 : 2.8);
      for (let i = 0; i < ud.wheels.length; i++) {
        const w = ud.wheels[i];
        w.rotation.x -= spin + (this.burning && (w.position.z || w.parent?.position.z || 0) > 0 ? 45 * delta : 0);
      }
    }

    if (ud.frontWheelPivots) {
      for (let i = 0; i < ud.frontWheelPivots.length; i++) {
        ud.frontWheelPivots[i].rotation.y = this.steerAngle;
      }
    }

    if (ud.propeller) {
      const propSpd = this.isDestroyed ? 0 : 12 + Math.abs(this.speed) * 0.9;
      ud.propeller.rotation.z += propSpd * delta;
    }

    if (ud.mainRotor) ud.mainRotor.rotation.y += this.rotorSpeed * delta;
    if (ud.tailRotor) ud.tailRotor.rotation.x += this.rotorSpeed * 1.8 * delta;

    if (ud.driverDoorPivot) {
      ud.driverDoorPivot.rotation.y = THREE.MathUtils.lerp(
        ud.driverDoorPivot.rotation.y,
        this.doorTarget,
        1 - Math.exp(-10 * delta)
      );
    }

    if (this.cockpit.group.visible) {
      this.cockpit.update(delta, {
        speedKmh: this.getSpeedKmh(),
        rpm: this.rpm,
        gear: this.gear,
        manualMode: this.manualMode,
        hpRatio: this.hp / this.maxHp,
        steer: this.steerAngle,
        gas: this.gasInput,
        brake: this.brakeInput,
        headlightsOn: this.headlightsOn,
        isAir: this.isAirVehicle(),
      });
    }

    if (
      this.isFlipped &&
      !this.isDestroyed &&
      !this.isAirVehicle() &&
      this.autoRightTimer <= 0
    ) {
      this.flipDamageTimer += delta;
      if (this.flipDamageTimer > 5.0) {
        this.damage(delta * 14, onExplode);
      }
    } else {
      this.flipDamageTimer = 0;
    }

    const hpRatio = this.hp / this.maxHp;
    if (this.isDestroyed || hpRatio < 0.65) {
      if (!this.isDestroyed && hpRatio < 0.18) {
        this.damage(delta * 8, onExplode);
      }
      this.smokeTimer -= delta;
      if (this.smokeTimer <= 0 && vehicleFX) {
        this.smokeTimer = hpRatio < 0.18 ? 0.05 : 0.14;
        vehicleFX.emitEngineSmoke(
          this.mesh,
          hpRatio < 0.38 || this.isDestroyed,
          !this.isDestroyed && hpRatio < 0.18, this.isDestroyed
        );
      }
    }
  }

  destroy() {
    this.cabin.dispose();
    this.cockpit.destroy();
  }
}