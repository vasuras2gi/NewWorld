import * as THREE from 'three';
import { VehicleFactory, VEHICLE_SPECS } from '../entities/VehicleFactory';
import { getTerrainHeight, ROAD_CONFIG } from './Terrain';

const TRAFFIC_TYPES = ['sedan', 'sports', 'suv', 'taxi', 'sedan', 'suv'];
const PAINT_COLORS = [
  0x3b82f6, 0x10b981, 0xf97316, 0x8b5cf6,
  0xec4899, 0xe2e8f0, 0x334155, 0xef4444,
];

const getDriveY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

const getDrivePitch = (x, z, heading, refY = 0) => {
  const step = 1.8;
  const fx = -Math.sin(heading) * step;
  const fz = -Math.cos(heading) * step;
  const hF = getDriveY(x + fx, z + fz, refY);
  const hB = getDriveY(x - fx, z - fz, refY);
  return THREE.MathUtils.clamp(Math.atan2(hF - hB, step * 2), -0.45, 0.45);
};

export class TrafficManager {
  constructor(scene, chunkSize = ROAD_CONFIG.chunkSize, count = 16) {
    this.scene = scene;
    this.chunkSize = chunkSize;
    this.maxDist = 185;
    this.cars = [];
    this.seededRoutes = false;
    this.time = 0;
    this.linksBuilt = false;
    this.signalsBuilt = false;
    this.signalPhaseKey = '';
    this.threat = { x: 0, z: 0, t: -99 }; // set by the engine when gunfire / explosions happen

    for (let i = 0; i < count; i++) {
      this.spawnCar(i);
    }
  }

  // Exact lane centerlines for 22.4m 6-lane expressways, 9.2m service roads & 9.4m curved ramps
  getRouteLaneOffset(route, dir, laneSlot = 0) {
    if (route?.isRamp) {
      return (laneSlot % 2 === 0 ? 1.8 : -1.8) * dir;
    }
    if (route?.isServiceRoad) {
      return (laneSlot % 2 === 0 ? 2.15 : -2.15) * dir;
    }
    // 3 overtaking lanes on each side of the center divider (width = 22.4m)
    const laneDist = laneSlot === 0 ? 3.2 : laneSlot === 1 ? 6.6 : 9.4;
    return laneDist * dir;
  }

  spawnCar(index) {
    const type = TRAFFIC_TYPES[index % TRAFFIC_TYPES.length];
    const colorHex =
      type === 'taxi' ? 0xf5b800 : PAINT_COLORS[index % PAINT_COLORS.length];
    const spec = VEHICLE_SPECS[type];
    const mesh = VehicleFactory.createVehicle(type, colorHex, {
      sharedLights: false,
    });
    this.scene.add(mesh);
    mesh.rotation.order = 'YXZ';

    const car = {
      mesh,
      type,
      name: spec.name,
      colorHex,
      maxHp: spec.maxHp,
      hp: spec.maxHp,
      destroyed: false,
      wreckTimer: 0,
      smokeTimer: 0,
      doorTarget: 0,
      mode: 'grid', // 'grid' | 'route'
      axis: 'z',
      dir: 1,
      roadCenter: this.chunkSize * 0.5,
      laneOffset: 4.0,
      laneSlot: index % 3,
      currentLaneOff: 3.2,
      laneChangeCooldown: 0,
      bumpCooldown: 0,
      route: null,
      routeIdx: 0,
      routeDir: 1,
      personality: [0.78, 1.0, 1.0, 1.3][index % 4], // cautious | normal | normal | aggressive
      panic: 0,
      turnCooldown: 4 + Math.random() * 4,
      baseSpeed: 11 + Math.random() * 8.5,
      currentSpeed: 12,
      driverHostile: index % 3 === 0,
      isHijackFrozen: false,
    };

    this.placeNearPlayer(car, 0, 35, true, index);
    this.cars.push(car);
  }

  pickNearestRouteSpawn(car, px, pz, initial = false) {
    const net = window.__ROAD_NETWORK__;
    if (!net || !net.routes || net.routes.length === 0) return false;

    let bestRoute = null;
    let bestIdx = 0;
    let bestScore = Infinity;

    for (let r = 0; r < net.routes.length; r++) {
      const route = net.routes[r];
      const st = route.stations;
      if (!st || st.length < 10) continue;

      const step = Math.max(1, Math.floor(st.length / 28));
      for (let i = 3; i < st.length - 4; i += step) {
        const s = st[i];
        const d = Math.hypot(s.x - px, s.z - pz);
        const minD = initial ? 22 : 52;
        const maxD = initial ? 145 : 165;
        if (d < minD || d > maxD) continue;
        const jitter = Math.random() * 30;
        if (d + jitter < bestScore) {
          bestScore = d + jitter;
          bestRoute = route;
          bestIdx = i;
        }
      }
    }

    if (!bestRoute) return false;

    // One-way elevation flow on interchange ramps; bidirectional on expressways & service roads
    const dir = bestRoute.isRamp ? 1 : Math.random() > 0.5 ? 1 : -1;
    const s = bestRoute.stations[bestIdx];
    const laneOff = this.getRouteLaneOffset(bestRoute, dir, car.laneSlot);
    const sx = s.x + s.nx * laneOff;
    const sz = s.z + s.nz * laneOff;
    const sy =
      bestRoute.elevPeak > 0 && s.elev > 0.12
        ? s.yC
        : getDriveY(sx, sz, s.yC);
    const yaw =
      dir === 1 ? Math.atan2(-s.tx, -s.tz) : Math.atan2(s.tx, s.tz);

    car.mode = 'route';
    car.route = bestRoute;
    car.routeIdx = bestIdx;
    car.routeDir = dir;
    car.currentLaneOff = laneOff;
    car.mesh.position.set(sx, sy, sz);
    car.mesh.rotation.set(0, yaw, 0);
    return true;
  }

  placeNearPlayer(car, px, pz, initial = false, slotIdx = 0) {
    car.hp = car.maxHp;
    car.destroyed = false;
    car.wreckTimer = 0;
    car.doorTarget = 0;
    car.bumpCooldown = 0;
    car.laneChangeCooldown = 0;
    car.isHijackFrozen = false;
    car.mesh.visible = true;
    car.currentSpeed = car.baseSpeed;
    car.laneSlot = Math.floor(Math.random() * 3);
    VehicleFactory.applyVisualDamage(car.mesh, 1.0);

    // Put ~60% of traffic on 6-Lane Flyovers, Curved Interchange Ramps, Ring Road & Service Roads
    const wantRoute = slotIdx % 2 === 0 || Math.random() < 0.60;
    if (wantRoute && this.pickNearestRouteSpawn(car, px, pz, initial)) {
      return;
    }

    // Align cleanly on main 72m city avenue lanes (±36, ±108, ±180 ± 4.0m)
    car.mode = 'grid';
    car.route = null;

    const halfChunk = this.chunkSize * 0.5;
    const laneOffset = 4.0;
    const roadIdxX = Math.round((px - halfChunk) / this.chunkSize);
    const roadIdxZ = Math.round((pz - halfChunk) / this.chunkSize);
    const shift = initial
      ? Math.floor(Math.random() * 3) - 1
      : Math.random() > 0.5
        ? 1
        : -1;

    car.axis = Math.random() > 0.5 ? 'x' : 'z';
    car.dir = Math.random() > 0.5 ? 1 : -1;

    if (car.axis === 'z') {
      const roadX =
        (roadIdxX + (Math.floor(Math.random() * 3) - 1)) * this.chunkSize +
        halfChunk;
      const x = roadX + (car.dir === 1 ? -laneOffset : laneOffset);
      const z =
        pz +
        shift * (initial ? 42 + Math.random() * 45 : 75 + Math.random() * 45);
      const y = getDriveY(x, z, 0);
      car.roadCenter = roadX;
      car.laneOffset = laneOffset;
      car.mesh.position.set(x, y, z);
      car.mesh.rotation.set(0, car.dir === 1 ? Math.PI : 0, 0);
    } else {
      const roadZ =
        (roadIdxZ + (Math.floor(Math.random() * 3) - 1)) * this.chunkSize +
        halfChunk;
      const z = roadZ + (car.dir === 1 ? laneOffset : -laneOffset);
      const x =
        px +
        shift * (initial ? 42 + Math.random() * 45 : 75 + Math.random() * 45);
      const y = getDriveY(x, z, 0);
      car.roadCenter = roadZ;
      car.laneOffset = laneOffset;
      car.mesh.position.set(x, y, z);
      car.mesh.rotation.set(0, car.dir === 1 ? -Math.PI / 2 : Math.PI / 2, 0);
    }
  }

  findByMesh(mesh) {
    return this.cars.find((c) => c.mesh === mesh) || null;
  }

  findNearestHijackable(playerPos, maxDist = 4.6) {
    let best = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.mesh.visible || c.destroyed) continue;
      if (Math.abs(c.mesh.position.y - playerPos.y) > 2.6) continue;
      const dx = c.mesh.position.x - playerPos.x;
      const dz = c.mesh.position.z - playerPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = c;
      }
    }
    return best;
  }

  completeHijack(car) {
    const info = {
      type: car.type,
      colorHex: car.colorHex,
      hp: car.hp,
      pos: car.mesh.position.clone(),
      heading: car.mesh.rotation.y,
    };
    this.placeNearPlayer(car, info.pos.x + 130, info.pos.z + 130, false);
    return info;
  }

  damageCar(car, amount, onExplode) {
    if (!car || car.destroyed || amount <= 0) return;
    car.hp = Math.max(0, car.hp - amount);
    VehicleFactory.applyVisualDamage(car.mesh, car.hp / car.maxHp);

    if (car.hp <= 0) {
      car.destroyed = true;
      car.currentSpeed = 0;
      car.wreckTimer = 14;
      if (onExplode) onExplode(car.mesh.position);
    }
  }

  // Checks if another traffic car is close directly in our lane (narrow cone so adjacent lanes overtake freely!)
  // ---------- ROUTE GRAPH: which routes cross / touch so cars can turn onto other roads ----------
  buildLinks() {
    const net = window.__ROAD_NETWORK__;
    if (!net?.routes?.length) return;
    this.linksBuilt = true;
    const C = 14;
    const grid = new Map();
    for (let r = 0; r < net.routes.length; r++) {
      const st = net.routes[r].stations;
      for (let i = 0; i < st.length; i += 2) {
        const k = `${Math.floor(st[i].x / C)},${Math.floor(st[i].z / C)}`;
        let l = grid.get(k);
        if (!l) grid.set(k, (l = []));
        l.push({ r, i });
      }
    }
    for (let r = 0; r < net.routes.length; r++) {
      const route = net.routes[r];
      route.links = new Map();
      const st = route.stations;
      for (let i = 4; i < st.length - 4; i += 2) {
        const s = st[i];
        const gx = Math.floor(s.x / C);
        const gz = Math.floor(s.z / C);
        for (let ox = -1; ox <= 1; ox++) {
          for (let oz = -1; oz <= 1; oz++) {
            const l = grid.get(`${gx + ox},${gz + oz}`);
            if (!l) continue;
            for (let q = 0; q < l.length; q++) {
              const o = l[q];
              if (o.r === r) continue;
              const os = net.routes[o.r].stations[o.i];
              if (Math.hypot(os.x - s.x, os.z - s.z) < 7.5 && Math.abs(os.yC - s.yC) < 1.6) {
                const arr = route.links.get(i) || [];
                if (arr.length < 3) arr.push({ r: o.r, i: o.i });
                route.links.set(i, arr);
              }
            }
          }
        }
      }
    }
  }

  // ---------- TRAFFIC SIGNALS on the downtown grid ----------
  signalState(axis) {
    // 24s cycle: z-axis green 0-10, yellow 10-12 | x-axis green 12-22, yellow 22-24
    const t = this.time % 24;
    if (axis === 'z') return t < 10 ? 'g' : t < 12 ? 'y' : 'r';
    return t >= 12 && t < 22 ? 'g' : t >= 22 ? 'y' : 'r';
  }

  buildSignals() {
    const net = window.__ROAD_NETWORK__;
    if (!net?.signalJunctions?.length) return;
    this.signalsBuilt = true;
    this.signalJunctions = net.signalJunctions;
    const n = this.signalJunctions.length * 4;
    const poleGeo = new THREE.CylinderGeometry(0.12, 0.16, 5.4, 6);
    const lampGeo = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    this.poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7 }), n);
    this.lampMesh = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n);
    this.lampMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    const m = new THREE.Matrix4();
    this.signalCorners = [];
    let k = 0;
    for (const j of this.signalJunctions) {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const x = j.x + sx * 9.6;
        const z = j.z + sz * 9.6;
        const y = getTerrainHeight(x, z);
        m.makeTranslation(x, y + 2.7, z);
        this.poleMesh.setMatrixAt(k, m);
        m.makeTranslation(x, y + 5.6, z);
        this.lampMesh.setMatrixAt(k, m);
        this.signalCorners.push({ axis: sx * sz > 0 ? 'x' : 'z' });
        k++;
      }
    }
    this.poleMesh.frustumCulled = false;
    this.lampMesh.frustumCulled = false;
    this.scene.add(this.poleMesh, this.lampMesh);
    this.refreshSignalColors(true);
  }

  refreshSignalColors(force = false) {
    if (!this.lampMesh) return;
    const key = this.signalState('x') + this.signalState('z');
    if (!force && key === this.signalPhaseKey) return;
    this.signalPhaseKey = key;
    const col = new THREE.Color();
    for (let k = 0; k < this.signalCorners.length; k++) {
      const st = this.signalState(this.signalCorners[k].axis);
      col.set(st === 'g' ? 0x22ff66 : st === 'y' ? 0xffd21f : 0xff2a2a);
      this.lampMesh.setColorAt(k, col);
    }
    this.lampMesh.instanceColor.needsUpdate = true;
  }

  // returns true if this car must stop for a red light just ahead
  mustStopForSignal(car, fwdX, fwdZ) {
    if (!this.signalJunctions || car.mesh.position.y > 2.8) return false;
    const p = car.mesh.position;
    const axis = Math.abs(fwdX) > Math.abs(fwdZ) ? 'x' : 'z';
    const st = this.signalState(axis);
    if (st === 'g') return false;
    for (let i = 0; i < this.signalJunctions.length; i++) {
      const j = this.signalJunctions[i];
      const dx = j.x - p.x;
      const dz = j.z - p.z;
      if (dx > 24 || dx < -24 || dz > 24 || dz < -24) continue;
      const along = dx * fwdX + dz * fwdZ;
      const lat = Math.abs(dx * fwdZ - dz * fwdX);
      if (lat < 9 && along > 9.5 && along < (st === 'y' ? 13 : 21)) return true;
    }
    return false;
  }

  findCarAhead(car, idx, fwdX, fwdZ) {
    const pos = car.mesh.position;
    for (let j = 0; j < this.cars.length; j++) {
      if (j === idx) continue;
      const other = this.cars[j];
      if (!other.mesh.visible) continue;
      if (Math.abs(other.mesh.position.y - pos.y) > 2.4) continue;

      const dx = other.mesh.position.x - pos.x;
      const dz = other.mesh.position.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < 13.5 * 13.5 && dSq > 0.01) {
        const dist = Math.sqrt(dSq);
        const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
        // Narrow lateral check (cross < 2.2m) -> cars in neighbor lanes glide past smoothly!
        const lat = Math.abs(dx * fwdZ - dz * fwdX);
        if (dot > 0.80 && lat < 2.25) {
          return { other, dist };
        }
      }
    }
    return null;
  }

  applyRoundaboutDeflection(car, delta) {
    const net = window.__ROAD_NETWORK__;
    if (!net || !net.roundabouts || car.mesh.position.y > 2.5) return;

    const pos = car.mesh.position;
    for (let r = 0; r < net.roundabouts.length; r++) {
      const rb = net.roundabouts[r];
      const dx = pos.x - rb.cx;
      const dz = pos.z - rb.cz;
      const dist = Math.hypot(dx, dz);
      const safeR = rb.innerR + 2.8;
      if (dist < safeR && dist > 0.01) {
        const push = safeR - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
        return;
      }
    }

    const k = 1 - Math.exp(-3.5 * delta);
    if (car.axis === 'z') {
      const targetX =
        car.roadCenter + (car.dir === 1 ? -car.laneOffset : car.laneOffset);
      pos.x = THREE.MathUtils.lerp(pos.x, targetX, k);
    } else {
      const targetZ =
        car.roadCenter + (car.dir === 1 ? car.laneOffset : -car.laneOffset);
      pos.z = THREE.MathUtils.lerp(pos.z, targetZ, k);
    }
  }

  update(delta, playerPos, playerCar, vehicleFX, onExplode, onPlayerCrash) {
    if (!this.seededRoutes && window.__ROAD_NETWORK__?.routes?.length) {
      this.seededRoutes = true;
      for (let i = 0; i < this.cars.length; i++) {
        if (i % 3 !== 2) {
          this.pickNearestRouteSpawn(this.cars[i], playerPos.x, playerPos.z, true);
        }
      }
    }

    this.time += delta;
    if (!this.linksBuilt) this.buildLinks();
    if (!this.signalsBuilt) this.buildSignals();
    this.refreshSignalColors();
    const halfChunk = this.chunkSize * 0.5;

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (!c.mesh.visible) continue;

      if (c.bumpCooldown > 0) c.bumpCooldown -= delta;
      if (c.laneChangeCooldown > 0) c.laneChangeCooldown -= delta;

      const ud = c.mesh.userData;
      if (ud?.driverDoorPivot) {
        ud.driverDoorPivot.rotation.y = THREE.MathUtils.lerp(
          ud.driverDoorPivot.rotation.y,
          c.doorTarget,
          1 - Math.exp(-10 * delta)
        );
      }

      if (c.destroyed) {
        c.wreckTimer -= delta;
        c.smokeTimer -= delta;
        if (c.smokeTimer <= 0 && vehicleFX) {
          c.smokeTimer = 0.16;
          vehicleFX.emitEngineSmoke(c.mesh, true, false);
        }
        if (c.wreckTimer <= 0 && Math.hypot(c.mesh.position.x - playerPos.x, c.mesh.position.z - playerPos.z) > 70) {
          this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i); // only recycle wrecks once the player is far away
        }
        continue;
      }

      const hpRatio = c.hp / c.maxHp;
      if (hpRatio < 0.65) {
        if (hpRatio < 0.18) this.damageCar(c, delta * 8, onExplode);
        c.smokeTimer -= delta;
        if (c.smokeTimer <= 0 && vehicleFX) {
          c.smokeTimer = hpRatio < 0.18 ? 0.05 : 0.12;
          vehicleFX.emitEngineSmoke(c.mesh, hpRatio < 0.38, hpRatio < 0.18);
        }
      }

      const dxP = playerPos.x - c.mesh.position.x;
      const dzP = playerPos.z - c.mesh.position.z;
      const distP = Math.hypot(dxP, dzP) || 0.01;
      const sameLevelAsPlayer = Math.abs(playerPos.y - c.mesh.position.y) < 2.6;

      const fwdX = -Math.sin(c.mesh.rotation.y);
      const fwdZ = -Math.cos(c.mesh.rotation.y);
      const aheadDot = (dxP / distP) * fwdX + (dzP / distP) * fwdZ;

      const blockedByPlayer =
        sameLevelAsPlayer &&
        !playerCar &&
        ((distP < 9.5 && aheadDot > 0.35) || distP < 4.4);

      const aheadInfo = this.findCarAhead(c, i, fwdX, fwdZ);
      let blockedByCar = false;

      if (aheadInfo) {
        // Attempt smooth lane-change overtake on wide 6-lane expressways!
        if (
          c.mode === 'route' &&
          c.route &&
          !c.route.isServiceRoad &&
          !c.route.isRamp &&
          c.laneChangeCooldown <= 0 &&
          aheadInfo.dist > 5.5
        ) {
          c.laneSlot = (c.laneSlot + 1) % 3;
          c.laneChangeCooldown = 3.5;
        } else if (aheadInfo.dist < 6.5 + c.currentSpeed * 0.55) {
          blockedByCar = true;
        }
      }

      // ---- smarter driving: panic from gunfire/explosions, red lights, personalities ----
      if (c.panic > 0) c.panic -= delta;
      if (this.time - this.threat.t < 5 && c.panic <= 0) {
        const tdx = c.mesh.position.x - this.threat.x;
        const tdz = c.mesh.position.z - this.threat.z;
        if (tdx * tdx + tdz * tdz < 45 * 45) c.panic = 6;
      }
      const redLight = !c.panic && this.mustStopForSignal(c, fwdX, fwdZ);
      const shouldStop = c.isHijackFrozen || blockedByPlayer || blockedByCar || redLight;

      let routeSpeedMul = 1;
      if (c.route) {
        const v = c.route.variant;
        routeSpeedMul = v === 'highway' ? 1.4 : v === 'dirt' ? 0.55 : c.route.isServiceRoad ? 0.78 : 1;
        // slow down for bends: compare current & upcoming road tangent
        const stR = c.route.stations;
        const a0 = stR[THREE.MathUtils.clamp(c.routeIdx, 0, stR.length - 1)];
        const a1 = stR[THREE.MathUtils.clamp(c.routeIdx + c.routeDir * 4, 0, stR.length - 1)];
        const turn = 1 - (a0.tx * a1.tx + a0.tz * a1.tz);
        routeSpeedMul *= 1 - 0.6 * Math.min(1, turn * 9);
      }
      const targetSpd = shouldStop
        ? 0
        : c.baseSpeed * routeSpeedMul * c.personality * (c.panic > 0 ? 1.7 : 1);
      c.currentSpeed = THREE.MathUtils.lerp(
        c.currentSpeed,
        targetSpd,
        1 - Math.exp(-(shouldStop ? 9 : 3) * delta)
      );

      if (ud?.brakeLightMat && ud.brakeLightMat.emissiveIntensity !== undefined) {
        ud.brakeLightMat.emissiveIntensity = shouldStop ? 2.4 : 0.35;
      }

      if (c.currentSpeed > 0.05) {
        if (c.mode === 'route' && c.route) {
          const st = c.route.stations;
          const nextIdx = c.routeIdx + c.routeDir;

          if (nextIdx < 0 || nextIdx >= st.length) {
            if (c.route.closed) {
              c.routeIdx = (nextIdx + st.length) % st.length;
            } else {
              // dead end / road end: make a U-turn and drive back
              c.routeDir = -c.routeDir;
              c.routeIdx = THREE.MathUtils.clamp(c.routeIdx, 1, st.length - 2);
              c.laneSlot = (c.laneSlot + 1) % 3;
            }
          }

          if (c.mode === 'route' && c.route) {
            const targetIdx = c.route.closed
              ? (c.routeIdx + c.routeDir + st.length) % st.length
              : THREE.MathUtils.clamp(c.routeIdx + c.routeDir, 0, st.length - 1);
            const s = st[targetIdx];
            const desiredLaneOff = this.getRouteLaneOffset(
              c.route,
              c.routeDir,
              c.laneSlot
            );
            c.currentLaneOff = THREE.MathUtils.lerp(
              c.currentLaneOff,
              desiredLaneOff,
              1 - Math.exp(-3.2 * delta)
            );

            const tx = s.x + s.nx * c.currentLaneOff;
            const tz = s.z + s.nz * c.currentLaneOff;

            const toX = tx - c.mesh.position.x;
            const toZ = tz - c.mesh.position.z;
            const dStep = Math.hypot(toX, toZ);
            if (dStep < 2.6) {
              c.routeIdx = targetIdx;
              // ---- at a crossing: sometimes turn onto the other road ----
              c.turnCooldown -= 0.1;
              const links = c.route.links;
              if (links && c.turnCooldown <= 0) {
                const arr = links.get(c.routeIdx) || links.get(c.routeIdx - 1) || links.get(c.routeIdx + 1);
                if (arr && arr.length) {
                  c.turnCooldown = 6 + Math.random() * 8;
                  if (Math.random() < 0.55) {
                    const pick = arr[Math.floor(Math.random() * arr.length)];
                    const net = window.__ROAD_NETWORK__;
                    const o = net.routes[pick.r];
                    const os = o.stations[pick.i];
                    const hx = -Math.sin(c.mesh.rotation.y);
                    const hz = -Math.cos(c.mesh.rotation.y);
                    c.route = o;
                    c.routeIdx = pick.i;
                    c.routeDir = os.tx * hx + os.tz * hz >= 0 ? 1 : -1;
                    c.laneSlot = Math.floor(Math.random() * 2);
                  }
                }
              }
            }
            if (dStep > 0.05) {
              const targetYaw = Math.atan2(-toX, -toZ);
              const diff = Math.atan2(
                Math.sin(targetYaw - c.mesh.rotation.y),
                Math.cos(targetYaw - c.mesh.rotation.y)
              );
              c.mesh.rotation.y += diff * (1 - Math.exp(-8.5 * delta));
              const mx = -Math.sin(c.mesh.rotation.y);
              const mz = -Math.cos(c.mesh.rotation.y);
              c.mesh.position.x += mx * c.currentSpeed * delta;
              c.mesh.position.z += mz * c.currentSpeed * delta;

              const targetY =
                c.route.elevPeak > 0 && s.elev > 0.12
                  ? s.yC
                  : getDriveY(
                      c.mesh.position.x,
                      c.mesh.position.z,
                      c.mesh.position.y
                    );
              c.mesh.position.y = THREE.MathUtils.lerp(
                c.mesh.position.y,
                targetY,
                1 - Math.exp(-16 * delta)
              );
            }
          }
        } else {
          // Grid Avenue Driving (climbs flyover ramps & glides smoothly around roundabouts)
          c.mesh.position.x += fwdX * c.currentSpeed * delta;
          c.mesh.position.z += fwdZ * c.currentSpeed * delta;
          this.applyRoundaboutDeflection(c, delta);
          const targetY = getDriveY(
            c.mesh.position.x,
            c.mesh.position.z,
            c.mesh.position.y
          );
          c.mesh.position.y = THREE.MathUtils.lerp(
            c.mesh.position.y,
            targetY,
            1 - Math.exp(-18 * delta)
          );
        }

        if (ud?.wheels) {
          const spin = c.currentSpeed * delta * 2.8;
          for (let w = 0; w < ud.wheels.length; w++) {
            ud.wheels[w].rotation.x -= spin;
          }
        }
      } else {
        c.mesh.position.y = getDriveY(
          c.mesh.position.x,
          c.mesh.position.z,
          c.mesh.position.y
        );
      }

      const targetPitch = getDrivePitch(
        c.mesh.position.x,
        c.mesh.position.z,
        c.mesh.rotation.y,
        c.mesh.position.y
      );
      c.mesh.rotation.x = THREE.MathUtils.lerp(
        c.mesh.rotation.x,
        targetPitch,
        1 - Math.exp(-12 * delta)
      );

      // Smooth Deflection Player Car <-> Traffic Car Physics (ZERO vibration or sticking!)
      if (
        playerCar &&
        !playerCar.isDestroyed &&
        Math.abs(playerCar.mesh.position.y - c.mesh.position.y) < 2.4
      ) {
        const cdx = playerCar.mesh.position.x - c.mesh.position.x;
        const cdz = playerCar.mesh.position.z - c.mesh.position.z;
        const minDist = playerCar.isBike() ? 2.0 : 2.65;
        const dSq = cdx * cdx + cdz * cdz;

        if (dSq < minDist * minDist) {
          const dist = Math.sqrt(dSq) || 0.01;
          const nx = cdx / dist;
          const nz = cdz / dist;
          const overlap = minDist - dist + 0.06;

          // Push traffic car mostly out of the way so player glides past smoothly
          playerCar.mesh.position.x += nx * overlap * 0.25;
          playerCar.mesh.position.z += nz * overlap * 0.25;
          c.mesh.position.x -= nx * overlap * 0.75;
          c.mesh.position.z -= nz * overlap * 0.75;

          const pFwdX = -Math.sin(playerCar.heading);
          const pFwdZ = -Math.cos(playerCar.heading);
          const headOnDot = Math.abs(pFwdX * nx + pFwdZ * nz);
          const impactSpd =
            Math.abs(playerCar.speed) * (0.35 + 0.65 * headOnDot);

          // Side-swipes keep tangential speed; head-on impacts decelerate smoothly
          playerCar.speed *= headOnDot > 0.65 ? 0.58 : 0.88;
          c.currentSpeed *= 0.35;

          if (c.bumpCooldown <= 0 && impactSpd > 6.5) {
            c.bumpCooldown = 0.38;
            const dmg = impactSpd * 1.15;
            this.damageCar(c, dmg, onExplode);
            if (onPlayerCrash) onPlayerCrash(dmg * 0.55, c.mesh.position);
          }
        }
      }

      if (distP > this.maxDist) {
        this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
      }
    }
  }

  destroy() {
    this.cars.forEach((c) => this.scene.remove(c.mesh));
    this.cars = [];
  }
}