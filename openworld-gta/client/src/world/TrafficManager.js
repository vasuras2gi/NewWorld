import * as THREE from 'three';
import { VehicleFactory, VEHICLE_SPECS } from '../entities/VehicleFactory';
import { dentFrom, carColor } from '../entities/RealVehicle';
import { getTerrainHeight, ROAD_CONFIG } from './Terrain';
import { setPartHidden } from '../engine/RigidBatcher';

const AUTO_SHAPE = { r: .68, o: [.64, 0, -.64] };
const CAR_SHAPE = { r: 1.05, o: [1.3, 0, -1.3] };
const TRUCK_SHAPE = { r: 1.25, o: [2.6, 1.0, -1.0, -2.6] };
const BIKE_SHAPE = { r: 0.6, o: [0.55, -0.55] };
const TRAFFIC_TYPES = ['sedan', 'bike', 'suv', 'truck', 'taxi', 'auto', 'bike', 'truck', 'sports', 'suv', 'bike', 'auto'];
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
  return THREE.MathUtils.clamp(Math.atan2(hF - hB, step * 2), -0.42, 0.42);
};

export class TrafficManager {
  constructor(scene, chunkSize = ROAD_CONFIG.chunkSize, count = 18) {
    this.scene = scene;
    this.chunkSize = chunkSize;
    this.maxDist = 210;
    this.cars = [];
    this.seededRoutes = false;

    for (let i = 0; i < count; i++) {
      this.spawnCar(i);
    }
  }

  // Right-hand forward lane offsets for 22.4m 6-lane expressways, 9.2m service roads & 8.4m ramps
  getRouteLaneOffset(route, laneSlot = 0) {
    if (route?.isRamp) {
      return laneSlot % 2 === 0 ? 1.5 : -1.5;
    }
    if (route?.isServiceRoad) {
      return laneSlot % 2 === 0 ? -1.8 : 1.8;
    }
    // 3 right-hand forward lanes along the route tangent
    const laneDist = laneSlot === 0 ? -3.2 : laneSlot === 1 ? -6.4 : -9.2;
    return laneDist;
  }

  spawnCar(index) {
    const type = TRAFFIC_TYPES[index % TRAFFIC_TYPES.length];
    const colorHex =
      type === 'auto' ? 0x2c5a35 : type === 'taxi' ? 0xf5b800 : carColor(index * 7 + 3, type);
    const spec = VEHICLE_SPECS[type];
    // bikes come in three real-world styles (sport / cruiser / classic roadster)
    const mesh = VehicleFactory.createVehicle(type, colorHex, {
      sharedLights: false, traffic: true,
      variant: ['sport', 'cruiser', 'classic'][(Math.floor(index / 12) + Math.floor((index % 12) / 4)) % 3],
    });
    if (type === 'bike') VehicleFactory.addBikeRider(mesh);
    this.scene.add(mesh);
    mesh.rotation.order = 'YXZ';
    mesh.userData.traffic = true;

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
      mode: 'route', // 'route' (forward spline flow) | 'grid' (forward city corridor)
      axis: 'z',
      dir: 1,
      roadCenter: 0,
      laneOffset: 4.0,
      laneSlot: index % 3,
      currentLaneOff: -3.2,
      laneChangeCooldown: 0,
      bumpCooldown: 0,
      route: null,
      routeIdx: 0,
      routeDir: 1, // Always +1 forward progression along route stations
      baseSpeed: (12 + Math.random() * 8.5) * (type === 'auto' ? 0.68 : type === 'truck' ? 0.8 : type === 'bike' ? 1.12 : 1),
      currentSpeed: 13,
      driverHostile: index % 3 === 0,
      isHijackFrozen: false,
    };

    car.driverDead = false;
    car.crashT = 0;
    car.veer = 0;
    car.driver = mesh.userData.driver;
    this.placeNearPlayer(car, 0, 35, true, index);
    this.cars.push(car);
  }

  // visible driver behind the glass (low-poly torso + head + hands on the wheel)
  makeDriverFigure(type) {
    const g = new THREE.Group();
    const shirt = [0x2563eb, 0x16a34a, 0xdc2626, 0xf59e0b, 0x7c3aed, 0x0f766e][Math.floor(Math.random() * 6)];
    const skin = [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524][Math.floor(Math.random() * 4)];
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.55, 0.28), new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.8 }));
    torso.position.set(0, 0, 0);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.26), new THREE.MeshStandardMaterial({ color: skin, roughness: 0.8 }));
    head.position.set(0, 0.46, 0);
    const arms = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.4), new THREE.MeshStandardMaterial({ color: shirt, roughness: 0.8 }));
    arms.position.set(0, 0.08, -0.3);
    g.add(torso, head, arms);
    const y = type === 'suv' ? 1.1 : type === 'sports' ? 0.72 : 0.86;
    g.position.set(-0.45, y, 0.2);
    g.userData.head = head;
    return g;
  }

  // a bullet through the driver's window: the car loses control, veers and crashes
  shootDriver(car) {
    if (!car || car.destroyed || car.driverDead || car.fallen) return false;
    if (car.type === 'bike') {
      // shot off the bike: the rider tumbles, the machine drops and skids to a halt
      const f = -Math.sin(car.mesh.rotation.y), g = -Math.cos(car.mesh.rotation.y);
      return this.dropBike(car, f * car.currentSpeed * 0.9, g * car.currentSpeed * 0.9, true);
    }
    car.driverDead = true;
    car.crashT = 0;
    car.veer = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.35);
    car.currentSpeed = Math.max(car.currentSpeed, 7 + Math.random() * 4); // coasts on with momentum, never spins in place
    car.isHijackFrozen = false;
    if (car.driver) {
      car.driver.rotation.z = 0.7 * Math.sign(car.veer);
      car.driver.rotation.x = 0.5;
      car.driver.children.forEach((c) => c.material && c.material.color && c.material.color.offsetHSL(0, -0.2, -0.15));
    }
    return true;
  }

  // punched or kicked off the saddle: he comes off the side away from the blow, the machine goes down with the rest of its speed
  knockOffBike(c, dir, heavy) {
    const y = c.mesh.rotation.y, sx = Math.cos(y), sz = -Math.sin(y), v = (c.currentSpeed || 0) * 0.6, k = heavy ? 4.5 : 3;
    const side = dir.x * sx + dir.z * sz > 0 ? -1 : 1; // the rider is flung out towards -side
    return this.dropBike(c, -Math.sin(y) * v + dir.x * k, -Math.cos(y) * v + dir.z * k, false, side);
  }

  // a traffic bike goes down: rider is handed to the engine as a ragdoll, the bike slides on its side
  dropBike(c, vx, vz, killed = false, side = 0) {
    if (!c || c.fallen || c.destroyed) return false;
    c.fallen = { t: 0, side: side || (Math.random() < 0.5 ? -1 : 1), vx, vz, smoke: 0 };
    c.isHijackFrozen = false;
    c.currentSpeed = 0;
    if (c.driver) c.driver.visible = false;
    if (this.onBikerDown) this.onBikerDown(c, vx, vz, killed);
    return true;
  }

  crashDriverlessCar(car, onExplode) {
    this.damageCar(car, car.maxHp * 0.78, onExplode);
    if (!car.destroyed) {
      car.destroyed = true;
      car.mesh.userData.burnId = (car.mesh.userData.burnId || 0) + 1;
      car.wreckTimer = 12;
    }
    car.currentSpeed = 0;
    car.mesh.rotation.z = (Math.random() - 0.5) * 0.25;
  }

  // nobody else stands within r metres of this spot
  spotFree(x, y, z, self, r = 11) {
    for (const o of this.cars) {
      const p = o.mesh.position;
      if (o !== self && o.mesh.visible && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && Math.abs(p.y - y) < 4) return false;
    }
    if (this.obstacles) for (const m of this.obstacles) {
      const p = m.position;
      if (m !== self.mesh && m.visible && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r && Math.abs(p.y - y) < 4) return false;
    }
    return true;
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

      const step = Math.max(1, Math.floor(st.length / 32));
      for (let i = 2; i < st.length - 4; i += step) {
        const s = st[i];
        const d = Math.hypot(s.x - px, s.z - pz);
        const minD = initial ? 24 : 58;
        const maxD = initial ? 165 : 195;
        if (d < minD || d > maxD) continue;
        const jitter = Math.random() * 34;
        if (d + jitter < bestScore) {
          const lo = this.getRouteLaneOffset(route, car.laneSlot);
          if (!this.spotFree(s.x + s.nx * lo, s.yC ?? 0, s.z + s.nz * lo, car)) continue;
          bestScore = d + jitter;
          bestRoute = route;
          bestIdx = i;
        }
      }
    }

    if (!bestRoute) return false;

    const s = bestRoute.stations[bestIdx];
    const laneOff = this.getRouteLaneOffset(bestRoute, car.laneSlot);
    const sx = s.x + s.nx * laneOff;
    const sz = s.z + s.nz * laneOff;
    const sy =
      bestRoute.elevPeak > 0 && s.elev > 0.12
        ? s.yC
        : getDriveY(sx, sz, s.yC);
    const yaw = Math.atan2(-s.tx, -s.tz);

    car.mode = 'route';
    car.route = bestRoute;
    car.routeIdx = bestIdx;
    car.routeDir = 1;
    car.currentLaneOff = laneOff;
    car.mesh.position.set(sx, sy, sz);
    car.mesh.rotation.set(0, yaw, 0);
    return true;
  }

  placeNearPlayer(car, px, pz, initial = false, slotIdx = 0) {
    car.mesh.position.y = -500; // not in the way of its own new place
    for (let k = 0; k < 4; k++) {
      this._place(car, px, pz, initial, slotIdx);
      const p = car.mesh.position;
      if (this.spotFree(p.x, p.y, p.z, car, 7)) { car.waitT = 0; return; }
    }
    car.mesh.visible = false; // everything is full: try again in a moment
    car.waitT = 1 + Math.random();
  }

  _place(car, px, pz, initial, slotIdx) {
    car.hp = car.maxHp;
    VehicleFactory.resetGlass(car.mesh);
    car.destroyed = false;
    car.driverDead = false;
    car.fallen = null;
    car.lifting = false;
    car.knock = null;
    car.crashT = 0;
    if (car.driver) { car.driver.rotation.set(0, 0, 0); car.driver.visible = true; car.driver.children.forEach((c) => c.material && c.material.color && c.material.color.offsetHSL(0, 0.2, 0.15)); }
    car.mesh.rotation.z = 0;
    car.wreckTimer = 0;
    car.doorTarget = 0;
    car.bumpCooldown = 0;
    car.laneChangeCooldown = 0;
    car.isHijackFrozen = false;
    car.mesh.visible = true;
    car.currentSpeed = car.baseSpeed;
    car.laneSlot = Math.floor(Math.random() * 3);
    VehicleFactory.applyVisualDamage(car.mesh, 1.0);

    // Prioritize planned routes (Coastal Ring, Service Roads, Assisted Ramps, Harbor Flyover & Vinewood Road)
    if (slotIdx % 4 !== 3 && this.pickNearestRouteSpawn(car, px, pz, initial)) {
      return;
    }

    // Fallback: forward-flowing city avenue lane
    car.mode = 'grid';
    car.route = null;
    const laneOffset = 4.2;
    const shift = initial
      ? Math.floor(Math.random() * 3) - 1
      : Math.random() > 0.5
        ? 1
        : -1;

    car.axis = Math.random() > 0.5 ? 'x' : 'z';
    car.dir = Math.random() > 0.5 ? 1 : -1;

    if (car.axis === 'z') {
      const roadX = Math.abs(px) < 120 ? 0 : 280;
      const x = roadX + (car.dir === 1 ? -laneOffset : laneOffset);
      const z = THREE.MathUtils.clamp(
        pz + shift * (initial ? 45 + Math.random() * 45 : 85 + Math.random() * 55),
        -350,
        350
      );
      car.roadCenter = roadX;
      car.laneOffset = laneOffset;
      car.mesh.position.set(x, getDriveY(x, z, 0), z);
      car.mesh.rotation.set(0, car.dir === 1 ? Math.PI : 0, 0);
    } else {
      const roadZ = 60;
      const z = roadZ + (car.dir === 1 ? laneOffset : -laneOffset);
      const x = THREE.MathUtils.clamp(
        px + shift * (initial ? 45 + Math.random() * 45 : 85 + Math.random() * 55),
        -340,
        340
      );
      car.roadCenter = roadZ;
      car.laneOffset = laneOffset;
      car.mesh.position.set(x, getDriveY(x, z, 0), z);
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
      variant: car.mesh.userData.variant || 'sport',
      pos: car.mesh.position.clone(),
      heading: car.mesh.rotation.y,
    };
    this.placeNearPlayer(car, info.pos.x + 140, info.pos.z + 140, false);
    return info;
  }

  damageCar(car, amount, onExplode) {
    if (!car || car.destroyed || amount <= 0) return;
    car.hp = Math.max(0, car.hp - amount);
    VehicleFactory.applyVisualDamage(car.mesh, car.hp / car.maxHp);

    if (car.hp <= 0) {
      car.destroyed = true;
      car.mesh.userData.burnId = (car.mesh.userData.burnId || 0) + 1;
      car.currentSpeed = 0;
      car.wreckTimer = 14;
      if (onExplode) onExplode(car.mesh.position);
    }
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
      if (dSq < 14.0 * 14.0) {
        const dist = Math.sqrt(dSq) || 0.01;
        if (dist < 4.6 && j < idx && Math.abs(dx * fwdZ - dz * fwdX) < 1.8) return { other, dist }; // one inside the other: this one lets it go
        const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
        const lat = Math.abs(dx * fwdZ - dz * fwdX);
        if (dot > 0.80 && lat < 2.25) {
          return { other, dist };
        }
      }
    }
    // police cars, parked cars, the car the player left on the road
    if (this.obstacles) for (const m of this.obstacles) {
      if (!m.visible || m.userData.traffic || Math.abs(m.position.y - pos.y) > 2.4) continue;
      const dx = m.position.x - pos.x, dz = m.position.z - pos.z, dist = Math.hypot(dx, dz);
      if (dist > 14 || dist < 0.01) continue;
      if ((dx * fwdX + dz * fwdZ) / dist > 0.8 && Math.abs(dx * fwdZ - dz * fwdX) < 2.1) return { other: null, dist };
    }
    return null;
  }

  // may this car move over to the lane `slot` of its route?
  laneFree(car, slot) {
    const w = this.getRouteLaneOffset(car.route, slot);
    for (const o of this.cars) {
      if (o === car || !o.mesh.visible || o.route !== car.route || Math.abs(o.currentLaneOff - w) > 1.7) continue;
      if (o.mesh.position.distanceToSquared(car.mesh.position) < 110) return false;
    }
    return true;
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

  // Smoothly transfers a car onto a connecting route (e.g., from service road / ramp onto highway or vice-versa)
  tryHandOffRoute(car, endStation) {
    const net = window.__ROAD_NETWORK__;
    if (!net || !net.routes) return false;

    for (let r = 0; r < net.routes.length; r++) {
      const cand = net.routes[r];
      if (cand === car.route) continue;
      const st = cand.stations;
      for (let i = 0; i < st.length - 4; i++) {
        const s = st[i];
        const d = Math.hypot(s.x - endStation.x, s.z - endStation.z);
        if (d < 22) {
          car.route = cand;
          car.routeIdx = i;
          car.routeDir = 1;
          car.currentLaneOff = this.getRouteLaneOffset(cand, car.laneSlot);
          return true;
        }
      }
    }
    return false;
  }

  // ---------- traffic signals at the planned-city grid junctions ----------
  // 24 s cycle: z-axis green 0-10 / yellow 10-12, x-axis green 12-22 / yellow 22-24 (the other axis is red meanwhile)
  signalState(axis) {
    const t = this.signalClock % 24;
    if (axis === 'z') return t < 10 ? 'g' : t < 12 ? 'y' : 'r';
    return t >= 12 && t < 22 ? 'g' : t >= 22 ? 'y' : 'r';
  }

  buildSignals() {
    const net = window.__ROAD_NETWORK__;
    if (!net?.signalJunctions?.length) return;
    this.signalsBuilt = true;
    this.signalJunctions = net.signalJunctions;
    const J = this.signalJunctions.length;
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 5.2, 7);
    const housingGeo = new THREE.BoxGeometry(0.46, 1.3, 0.3);
    const lampGeo = new THREE.BoxGeometry(0.3, 0.3, 0.1);
    const armGeo = new THREE.BoxGeometry(0.1, 0.1, 1.0);
    const poleMesh = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.6, metalness: 0.3 }), J * 4);
    const housingMesh = new THREE.InstancedMesh(housingGeo, new THREE.MeshStandardMaterial({ color: 0x111418, roughness: 0.5 }), J * 8);
    const armMesh = new THREE.InstancedMesh(armGeo, new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.6 }), J * 8);
    const lampMesh = new THREE.InstancedMesh(lampGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), J * 24);
    lampMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(J * 24 * 3), 3);
    const o = new THREE.Object3D();
    const fallGeo = poleGeo.clone().translate(0, 2.6, 0);
    this.signalHeads = [];
    let pi = 0, hi = 0, li = 0;
    for (const j of this.signalJunctions) {
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const px = j.x + sx * 9.8, pz = j.z + sz * 9.8;
        const y = getTerrainHeight(px, pz);
        o.position.set(px, y + 2.6, pz); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix();
        const myPole = pi;
        poleMesh.setMatrixAt(pi++, o.matrix);
        const col = net.addWallCollider?.(px, pz, 0, 0.2, 0.2, y - 0.2, y + 5);
        const myHeads = [], myLamps = [], headStart = this.signalHeads.length;
        for (const face of [0, 1]) {
          // head faces the traffic arriving from outside the junction along this axis
          const nx = face === 0 ? sx : 0, nz = face === 1 ? sz : 0;
          const yaw = Math.atan2(nx, nz);
          const hx = px + nx * 0.32, hz = pz + nz * 0.32, hy = y + 4.5;
          // arm from the pole out to the head
          o.position.set(px + nx * 0.16, hy, pz + nz * 0.16); o.rotation.set(0, yaw, 0); o.scale.set(1, 1, 0.34); o.updateMatrix();
          armMesh.setMatrixAt(hi, o.matrix);
          o.position.set(hx, hy, hz); o.rotation.set(0, yaw, 0); o.scale.set(1, 1, 1); o.updateMatrix();
          housingMesh.setMatrixAt(hi, o.matrix);
          myHeads.push(hi);
          hi++;
          const base = li;
          for (let k = 0; k < 3; k++) { // red, yellow, green (top to bottom)
            o.position.set(hx + nx * 0.17, hy + 0.42 - k * 0.42, hz + nz * 0.17);
            o.updateMatrix();
            lampMesh.setMatrixAt(li++, o.matrix);
          }
          this.signalHeads.push({ axis: face === 0 ? 'x' : 'z', base });
          myLamps.push(base);
        }
        if (net.registerBreakable) {
          const headObjs = this.signalHeads.slice(headStart);
          const zero = new THREE.Matrix4().makeScale(0, 0, 0);
          net.registerBreakable({
            kind: 'signal', x: px, z: pz, y, col, broken: false, fallGeo: fallGeo, fallMat: poleMesh.material,
            onBreak: () => {
              poleMesh.setMatrixAt(myPole, zero); poleMesh.instanceMatrix.needsUpdate = true;
              for (const h of myHeads) { housingMesh.setMatrixAt(h, zero); armMesh.setMatrixAt(h, zero); }
              housingMesh.instanceMatrix.needsUpdate = true; armMesh.instanceMatrix.needsUpdate = true;
              for (const b of myLamps) for (let k = 0; k < 3; k++) lampMesh.setMatrixAt(b + k, zero);
              lampMesh.instanceMatrix.needsUpdate = true;
              for (const h of headObjs) h.dead = true;
            },
          });
        }
      }
    }
    for (const m of [poleMesh, housingMesh, armMesh, lampMesh]) { m.frustumCulled = false; this.scene.add(m); }
    this.signalLamps = lampMesh;
    this.signalPhaseKey = '';
    this.refreshSignalColors(true);
  }

  refreshSignalColors(force = false) {
    if (!this.signalLamps) return;
    const key = this.signalState('x') + this.signalState('z');
    if (!force && key === this.signalPhaseKey) return;
    this.signalPhaseKey = key;
    const on = [new THREE.Color(0xff2a1f).multiplyScalar(1.8), new THREE.Color(0xffc21a).multiplyScalar(1.8), new THREE.Color(0x22ff6a).multiplyScalar(1.8)];
    const off = new THREE.Color(0x1c1111), offY = new THREE.Color(0x1c1708), offG = new THREE.Color(0x0d1a11);
    for (const h of this.signalHeads) {
      if (h.dead) continue;
      const st = this.signalState(h.axis);
      this.signalLamps.setColorAt(h.base, st === 'r' ? on[0] : off);
      this.signalLamps.setColorAt(h.base + 1, st === 'y' ? on[1] : offY);
      this.signalLamps.setColorAt(h.base + 2, st === 'g' ? on[2] : offG);
    }
    this.signalLamps.instanceColor.needsUpdate = true;
  }

  // true when this car must stop for a red/yellow light just ahead of it
  mustStopForSignal(car, fwdX, fwdZ) {
    if (!this.signalJunctions || car.mesh.position.y > 2.8) return false;
    const p = car.mesh.position;
    const axis = Math.abs(fwdX) > Math.abs(fwdZ) ? 'x' : 'z';
    const st = this.signalState(axis);
    if (st === 'g') return false;
    for (let i = 0; i < this.signalJunctions.length; i++) {
      const j = this.signalJunctions[i];
      const dx = j.x - p.x, dz = j.z - p.z;
      if (dx > 26 || dx < -26 || dz > 26 || dz < -26) continue;
      const along = dx * fwdX + dz * fwdZ;
      const lat = Math.abs(dx * fwdZ - dz * fwdX);
      if (lat < 9 && along > 9.5 && along < (st === 'y' ? 13 : 22)) return true;
    }
    return false;
  }

  // traffic that is knocked about (or driving free of the route splines) must not pass through walls, buildings or
  // lamp posts: push it back out, kill the closing speed, and bounce a knocked car off the obstacle
  collideWorld(c, delta) {
    const shape = c.type === 'auto' ? AUTO_SHAPE : c.type === 'bike' ? BIKE_SHAPE : c.type === 'truck' ? TRUCK_SHAPE : CAR_SHAPE;
    const p = c.mesh.position;
    const sin = Math.sin(c.mesh.rotation.y), cos = Math.cos(c.mesh.rotation.y);
    let sx = 0, sz = 0, hit = false;
    for (let i = 0; i < shape.o.length; i++) {
      const o = shape.o[i];
      const x = p.x + sin * o, z = p.z + cos * o;
      const r = this.world(x, z, shape.r + 0.1, p.y);
      if (r.hit) { hit = true; sx += r.x - x; sz += r.z - z; }
    }
    // knock poles over when moving fast enough
    const spd = Math.max(Math.abs(c.currentSpeed), c.knock ? Math.hypot(c.knock.vx, c.knock.vz) : 0);
    if (spd > 4 && this.poles) {
      const fx = -sin, fz = -cos;
      for (let i = 0; i < shape.o.length; i++) {
        const o = shape.o[i];
        if (this.poles(p.x + sin * o, p.z + cos * o, shape.r + 0.2, fx, fz)) { c.currentSpeed *= 0.55; break; }
      }
    }
    if (!hit) return;
    const n = shape.o.length;
    const cx = sx / n, cz = sz / n;
    p.x += cx; p.z += cz;
    const len = Math.hypot(cx, cz) || 1;
    const nx = cx / len, nz = cz / len;
    if (c.knock) {
      const vn = c.knock.vx * nx + c.knock.vz * nz;
      if (vn < 0) { c.knock.vx -= 1.5 * vn * nx; c.knock.vz -= 1.5 * vn * nz; }
    }
    if (c.mode === 'grid' && !c.knock && (c.worldBump || 0) <= 0) {
      c.mesh.rotation.y += Math.PI; // came to a wall: turn around instead of grinding against it
      c.worldBump = 2.5;
    }
    if (c.worldBump > 0) c.worldBump -= delta;
    c.currentSpeed *= 0.35;
  }

  // distance LOD: far cars drop their small parts (lamps, plates, mirrors, then wheel hubs) and their shadows.
  // Parts are hidden through layers (camera + shadow camera only see layer 0) so game code that toggles .visible is untouched.
  applyLod(c, lvl) {
    if (!c._lodParts) {
      c._lodParts = [];
      c.mesh.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry;
        const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
        c._lodParts.push({ o, tris, cast: o.castShadow });
      });
    }
    c._lod = lvl;
    const cut = lvl === 0 ? 0 : lvl === 1 ? 80 : 200;
    for (const p of c._lodParts) {
      const hide = p.tris < cut;
      setPartHidden(p.o, hide);
      p.o.castShadow = lvl === 0 && p.cast;
    }
  }

  updateLod(delta, playerPos) {
    this._lodT = (this._lodT || 0) - delta;
    if (this._lodT > 0) return;
    this._lodT = 0.25;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      const dx = c.mesh.position.x - playerPos.x, dz = c.mesh.position.z - playerPos.z;
      const d2 = dx * dx + dz * dz;
      const want = d2 < 45 * 45 ? 0 : d2 < 95 * 95 ? 1 : 2;
      // hysteresis: only step down to finer detail once clearly inside the band
      if (c._lod === undefined || want > c._lod || (want < c._lod && d2 < (want === 0 ? 40 * 40 : 90 * 90))) {
        if (c._lod !== want) this.applyLod(c, want);
      }
    }
  }

  update(delta, playerPos, playerCar, vehicleFX, onExplode, onPlayerCrash) {
    const rain = this.rain || 0;
    const cruise = 1 - rain * 0.24;
    this.updateLod(delta, playerPos);
    for (let i = 0; i < this.cars.length; i++) if (this.cars[i].worldBump > 0) this.cars[i].worldBump -= delta;
    this.signalClock = (this.signalClock || 0) + delta;
    if (!this.signalsBuilt && window.__ROAD_NETWORK__?.signalJunctions?.length) this.buildSignals();
    else this.refreshSignalColors();
    if (!this.seededRoutes && window.__ROAD_NETWORK__?.routes?.length) {
      this.seededRoutes = true;
      for (let i = 0; i < this.cars.length; i++) {
        if (i % 4 !== 3) {
          this.pickNearestRouteSpawn(this.cars[i], playerPos.x, playerPos.z, true);
        }
      }
    }

    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i];
      if (c.waitT > 0 && (c.waitT -= delta) <= 0) this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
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
          vehicleFX.emitEngineSmoke(c.mesh, true, false, true);
        }
        if (c.wreckTimer <= 0) {
          this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
        }
        continue;
      }

      if (c.fallen) {
        if (c.lifting) continue; // somebody is heaving it upright
        const f = c.fallen;
        f.t += delta;
        const sp = Math.hypot(f.vx, f.vz);
        const ns = Math.max(0, sp - 8.0 * delta);
        if (sp > 0.01) { f.vx *= ns / sp; f.vz *= ns / sp; }
        const m = c.mesh;
        m.position.x += f.vx * delta;
        m.position.z += f.vz * delta;
        m.rotation.y += f.side * Math.min(1, ns / 6) * 0.9 * delta;
        const kk = 1 - Math.exp(-7 * delta);
        m.rotation.z = THREE.MathUtils.lerp(m.rotation.z, f.side * 1.42, kk);
        m.rotation.x = THREE.MathUtils.lerp(m.rotation.x, 0, kk);
        m.position.y = THREE.MathUtils.lerp(m.position.y, getDriveY(m.position.x, m.position.z, m.position.y) + 0.3, 1 - Math.exp(-12 * delta));
        if (ud?.wheels) for (let w = 0; w < ud.wheels.length; w++) ud.wheels[w].rotation.x -= ns * delta * 2.8;
        f.smoke -= delta;
        if (f.smoke <= 0 && ns > 2.5 && vehicleFX) { f.smoke = 0.09; vehicleFX.emitEngineSmoke(m, false, false); }
        if (f.t > 24 && Math.hypot(playerPos.x - m.position.x, playerPos.z - m.position.z) > 40) {
          this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
        }
        continue;
      }

      if (c.driverDead) {
        // dead hands on the wheel: the car veers and ploughs on until it hits something
        c.crashT += delta;
        const k = Math.min(1, c.crashT * 1.2);
        // slow drift toward the kerb, steering angle only turns the car while it is actually rolling
        c.currentSpeed = Math.max(0, c.currentSpeed - 1.6 * delta);
        c.mesh.rotation.y += c.veer * k * Math.min(1, c.currentSpeed / 8) * delta;
        const fx = -Math.sin(c.mesh.rotation.y), fz = -Math.cos(c.mesh.rotation.y);
        c.mesh.position.x += fx * c.currentSpeed * delta;
        c.mesh.position.z += fz * c.currentSpeed * delta;
        c.mesh.position.y = THREE.MathUtils.lerp(c.mesh.position.y, getDriveY(c.mesh.position.x, c.mesh.position.z, c.mesh.position.y), 1 - Math.exp(-16 * delta));
        if (ud?.wheels) for (let w = 0; w < ud.wheels.length; w++) ud.wheels[w].rotation.x -= c.currentSpeed * delta * 2.8;
        c.smokeTimer -= delta;
        if (c.smokeTimer <= 0 && vehicleFX) { c.smokeTimer = 0.2; vehicleFX.emitEngineSmoke(c.mesh, false, false); }
        if (c.currentSpeed < 0.6 || c.crashT > 6) {
          this.crashDriverlessCar(c, onExplode);
          if (onPlayerCrash && Math.hypot(playerPos.x - c.mesh.position.x, playerPos.z - c.mesh.position.z) < 30) onPlayerCrash(0, c.mesh.position);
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

      // how far ahead a driver reacts: the nose of the vehicle, thinking distance and what the brakes need
      const brakeAt = (c.type === 'truck' ? 5.3 : c.type === 'bike' ? 2.4 : 3.7) + c.currentSpeed * (0.25 + rain * 0.24) + (c.currentSpeed * c.currentSpeed) / (22 * cruise);
      const inPath = (x, z) => {
        const dx = x - c.mesh.position.x, dz = z - c.mesh.position.z, ahead = dx * fwdX + dz * fwdZ;
        return ahead > 0 && ahead < brakeAt && Math.abs(dz * fwdX - dx * fwdZ) < 1.6;
      };
      // someone who steps out too close, or runs into its side, is hit
      const blockedByPlayer =
        sameLevelAsPlayer &&
        !playerCar &&
        (inPath(playerPos.x, playerPos.z) || (distP < 4.4 && (c.currentSpeed < 3 || aheadDot > 0.35)));
      let blockedByPeople = false;
      if (this.people) for (let p = 0; p < this.people.length; p++) {
        const q = this.people[p];
        if (Math.abs(q.y - c.mesh.position.y) < 2.1 && inPath(q.x, q.z)) { blockedByPeople = true; break; }
      }
      c.personT = blockedByPeople ? (c.personT || 0) + delta : 0;
      const creep = c.personT > 5; // they will not move: edge past at walking pace

      if (c.ghostT > 0) c.ghostT -= delta;
      const aheadInfo = c.ghostT > 0 ? null : this.findCarAhead(c, i, fwdX, fwdZ);
      let blockedByCar = false;

      if (aheadInfo) {
        if (
          c.mode === 'route' &&
          c.route &&
          !c.route.isServiceRoad &&
          !c.route.isRamp &&
          c.laneChangeCooldown <= 0 &&
          aheadInfo.dist > 5.5 &&
          this.laneFree(c, (c.laneSlot + 1) % 3)
        ) {
          c.laneSlot = (c.laneSlot + 1) % 3;
          c.laneChangeCooldown = 3.5;
        } else if (aheadInfo.dist < 9.5 + rain * 3) {
          blockedByCar = true;
        }
      }

      const signalStop = this.signalsBuilt && this.mustStopForSignal(c, fwdX, fwdZ);
      const shouldStop = c.isHijackFrozen || blockedByPlayer || (blockedByPeople && !creep) || blockedByCar || signalStop;

      // anti-jam: a car that has been stuck bumper-to-bumper for a while phases through the car ahead,
      // and one that stays stuck for long is simply re-spawned somewhere free
      if (c.currentSpeed < 0.5 && !c.isHijackFrozen && !blockedByPlayer && !blockedByPeople && !signalStop) {
        c.stuckT = (c.stuckT || 0) + delta;
        if (c.stuckT > 3.2 && !(c.ghostT > 0) && distP > 70) c.ghostT = 4.5;
        if (c.stuckT > 11 && distP > 45) {
          c.stuckT = 0;
          this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
          continue;
        }
      } else c.stuckT = 0;

      const targetSpd = shouldStop
        ? 0
        : creep
          ? 1.8
          : c.route?.isServiceRoad
            ? c.baseSpeed * 0.76 * cruise
            : c.baseSpeed * cruise;
      if (shouldStop && !c.isHijackFrozen && !blockedByCar && !signalStop) {
        c.currentSpeed = Math.max(0, c.currentSpeed - 11 * delta); // braking for a person takes road
      } else {
        c.currentSpeed = THREE.MathUtils.lerp(
          c.currentSpeed,
          targetSpd,
          1 - Math.exp(-(shouldStop ? 9 : 3) * delta)
        );
      }

      if (ud?.brakeLightMat && ud.brakeLightMat.emissiveIntensity !== undefined) {
        ud.brakeLightMat.emissiveIntensity = shouldStop ? 2.4 : 0.35;
      }

      if (c.currentSpeed > 0.05) {
        if (c.mode === 'route' && c.route) {
          const st = c.route.stations;
          const nextIdx = c.routeIdx + 1;

          if (nextIdx >= st.length) {
            if (c.route.closed) {
              c.routeIdx = 0;
            } else {
              // Forward merge onto connecting highway/service route or respawn cleanly
              if (!this.tryHandOffRoute(c, st[st.length - 1])) {
                this.placeNearPlayer(c, playerPos.x, playerPos.z, false, i);
                continue;
              }
            }
          }

          if (c.mode === 'route' && c.route) {
            const curSt = c.route.stations;
            const targetIdx = c.route.closed
              ? (c.routeIdx + 1) % curSt.length
              : Math.min(c.routeIdx + 1, curSt.length - 1);
            const s = curSt[targetIdx];
            const desiredLaneOff = this.getRouteLaneOffset(c.route, c.laneSlot);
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
            if (dStep < 2.8) {
              c.routeIdx = targetIdx;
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

              // the road under the wheels; the station ahead (s.yC) only if the deck is lost: on a ramp it is higher already
              let targetY = getDriveY(c.mesh.position.x, c.mesh.position.z, c.mesh.position.y + 0.4);
              if (c.route.elevPeak > 0 && s.elev > 0.12 && Math.abs(targetY - s.yC) > 1.6) targetY = s.yC;
              c.mesh.position.y = THREE.MathUtils.lerp(
                c.mesh.position.y,
                targetY,
                1 - Math.exp(-16 * delta)
              );
            }
          }
        } else {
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
          const spin = c.currentSpeed * delta * (ud.wheelRadius ? 1 / ud.wheelRadius : 2.8);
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

      if (c.knock) {
        const k = c.knock;
        k.t -= delta;
        c.mesh.position.x += k.vx * delta;
        c.mesh.position.z += k.vz * delta;
        const dec = Math.exp(-2.6 * delta);
        k.vx *= dec; k.vz *= dec;
        c.mesh.rotation.y += k.spin * Math.min(1, k.t * 2) * delta;
        if (k.t <= 0) c.knock = null;
      }

      if (this.world && (c.knock || c.mode === 'grid') && !c.destroyed && !c.fallen) {
        const wdx = c.mesh.position.x - playerPos.x, wdz = c.mesh.position.z - playerPos.z;
        if (wdx * wdx + wdz * wdz < 3600) this.collideWorld(c, delta);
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

      if (
        playerCar &&
        !playerCar.isDestroyed &&
        Math.abs(playerCar.mesh.position.y - c.mesh.position.y) < 2.4 &&
        !(playerCar.isAirVehicle && playerCar.isAirVehicle())
      ) {
        const cdx0 = playerCar.mesh.position.x - c.mesh.position.x;
        const cdz0 = playerCar.mesh.position.z - c.mesh.position.z;
        if (cdx0 * cdx0 + cdz0 * cdz0 < 64) {
          // body shapes: rows of circles along each vehicle's length -> noses / tails / sides touch for real
          const ps = playerCar.getCollisionShape();
          const cs = c.type === 'auto' ? AUTO_SHAPE : c.type === 'bike' ? BIKE_SHAPE : c.type === 'truck' ? TRUCK_SHAPE : CAR_SHAPE;
          const pfx = -Math.sin(playerCar.heading), pfz = -Math.cos(playerCar.heading);
          const cfx = -Math.sin(c.mesh.rotation.y), cfz = -Math.cos(c.mesh.rotation.y);
          let best = 0, bnx = 0, bnz = 0;
          for (let a = 0; a < ps.offsets.length; a++) {
            const ax = playerCar.mesh.position.x + pfx * ps.offsets[a];
            const az = playerCar.mesh.position.z + pfz * ps.offsets[a];
            for (let b = 0; b < cs.o.length; b++) {
              const bx = c.mesh.position.x + cfx * cs.o[b];
              const bz = c.mesh.position.z + cfz * cs.o[b];
              const ddx = ax - bx, ddz = az - bz;
              const d = Math.hypot(ddx, ddz) || 0.01;
              const pen = ps.r + cs.r - d;
              if (pen > best) { best = pen; bnx = ddx / d; bnz = ddz / d; }
            }
          }
          if (best > 0) {
            const nx = bnx, nz = bnz; // from the traffic vehicle towards the player
            const overlap = best + 0.04;
            const wp = playerCar.isBike() ? 0.7 : 0.3;
            playerCar.mesh.position.x += nx * overlap * wp;
            playerCar.mesh.position.z += nz * overlap * wp;
            c.mesh.position.x -= nx * overlap * (1 - wp);
            c.mesh.position.z -= nz * overlap * (1 - wp);

            const pvx = playerCar.vx || pfx * playerCar.speed, pvz = playerCar.vz || pfz * playerCar.speed;
            const cvx = cfx * c.currentSpeed, cvz = cfz * c.currentSpeed;
            const closing = Math.max(0, (cvx - pvx) * nx + (cvz - pvz) * nz);

            if (closing > 1.2) {
              const headOnDot = Math.abs(pfx * nx + pfz * nz);
              playerCar.speed *= headOnDot > 0.65 ? 0.58 : 0.88;
              c.currentSpeed *= 0.35;
              const heavy = c.type === 'truck' ? 0.4 : c.type === 'bike' ? 1.3 : 0.85;
              const push = closing * 0.62 * heavy;
              c.knock = { vx: -nx * push, vz: -nz * push, spin: (Math.random() < 0.5 ? -1 : 1) * closing * 0.07, t: 0.9 };

              if (c.type === 'bike' && closing > 4.5 && !c.fallen) {
                this.dropBike(c, -nx * closing * 0.8 + pvx * 0.35, -nz * closing * 0.8 + pvz * 0.35, false);
              }
              if (playerCar.isBike() && closing > 8 && this.onPlayerBikeHit) this.onPlayerBikeHit(closing, -nx, -nz);

              if (c.bumpCooldown <= 0 && closing > 6.5) {
                c.bumpCooldown = 0.38;
                const dmg = closing * 1.15;
                dentFrom(c.mesh.userData.real, -nx, -nz, closing);
                dentFrom(playerCar.real, nx, nz, closing);
                this.damageCar(c, dmg, onExplode);
                if (onPlayerCrash) onPlayerCrash(dmg * 0.55, c.mesh.position);
              }
            }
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
