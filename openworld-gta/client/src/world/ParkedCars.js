// =====================================================================================
//  ParkedCars — real, drivable cars standing in car parks and along kerbs.
//  Chunks register parking spots (position + heading + a collider); this manager keeps a small pool of REAL vehicle meshes
//  (VehicleFactory, the same models traffic and the player use) on the spots near the player. A parked car can be
//  carjacked like any other: it leaves its spot for good (the spot is remembered as stolen) and takes its collider with it.
// =====================================================================================
import * as THREE from "three";
import { VehicleFactory, VEHICLE_SPECS } from "../entities/VehicleFactory";
import { carColor } from "../entities/RealVehicle";

const TYPES = ["sedan", "sedan", "suv", "sports", "taxi", "sedan", "suv", "sports"];
const SHOW = 85, HIDE = 25, MAX_PER_TYPE = 9; // HIDE: metres beyond the show distance

export class ParkedCars {
  constructor(scene, chunkManager) {
    this.scene = scene;
    this.cm = chunkManager;
    this.pool = new Map(); // type -> [car]
    this.active = new Map(); // spot id -> car
    this.t = 0;
    this.show = SHOW; // LoadGovernor brings it down when the frame rate suffers
  }

  _acquire(type, color) {
    let list = this.pool.get(type);
    if (!list) this.pool.set(type, (list = []));
    let c = list.find((x) => !x.spot);
    if (!c && list.length < MAX_PER_TYPE) {
      const spec = VEHICLE_SPECS[type];
      const mesh = VehicleFactory.createVehicle(type, color, { sharedLights: true });
      mesh.rotation.order = "YXZ";
      if (mesh.userData.driver) mesh.userData.driver.visible = false;
      this.scene.add(mesh);
      c = { mesh, type, name: spec.name, colorHex: color, maxHp: spec.maxHp, hp: spec.maxHp, doorTarget: 0, parked: true, spot: null, destroyed: false };
      list.push(c);
    }
    return c || null;
  }

  update(delta, playerPos) {
    this.t -= delta;
    for (const c of this.active.values()) {
      const d = c.mesh.userData?.driverDoorPivot;
      if (d) d.rotation.y = THREE.MathUtils.lerp(d.rotation.y, c.doorTarget, 1 - Math.exp(-10 * delta));
    }
    if (this.t > 0) return;
    this.t = 0.45;
    let made = 0;
    // release far spots
    for (const [id, c] of this.active) {
      const s = c.spot;
      if (!s || s.stolen || Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > this.show + HIDE || !this.cm.parkingSpots.get(s.key)?.includes(s)) {
        c.mesh.visible = false; c.spot = null; this.active.delete(id);
      }
    }
    for (const list of this.cm.parkingSpots.values()) {
      for (const s of list) {
        if (s.stolen || this.active.has(s.id)) continue;
        if (Math.hypot(s.x - playerPos.x, s.z - playerPos.z) > this.show) continue;
        if (made >= 2) return;
        if (s.ok === undefined && !(s.ok = this._roomy(s))) { this._drop(s); continue; }
        const type = TYPES[s.h % TYPES.length];
        const c = this._acquire(type, carColor(s.h >> 3, type));
        if (!c) continue;
        made++;
        c.spot = s; c.hp = c.maxHp; c.doorTarget = 0;
        const gy = window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(s.x, s.z, s.y) : s.y;
        c.mesh.position.set(s.x, gy, s.z);
        c.mesh.rotation.set(0, s.yaw + (s.h & 1 ? Math.PI : 0), 0);
        c.mesh.visible = true;
        this.active.set(s.id, c);
      }
    }
  }

  // nothing else (wall, stall, another parked car) stands where this car would
  _roomy(s) {
    const c = s.collider, m = 0.12, x0 = c.minX + m, x1 = c.maxX - m, z0 = c.minZ + m, z1 = c.maxZ - m;
    for (const list of this.cm._neighborBoxes(Math.floor(s.x / this.cm.chunkSize), Math.floor(s.z / this.cm.chunkSize)))
      for (const b of list)
        if (b !== c && b.minX < x1 && b.maxX > x0 && b.minZ < z1 && b.maxZ > z0 && (b.top ?? b.maxY ?? 9e9) > s.y + 0.3 && (b.minY ?? -9e9) < s.y + 1.4) return false;
    return true;
  }

  _drop(s) {
    s.stolen = true;
    const cols = this.cm.chunkColliders.get(s.chunk), i = cols ? cols.indexOf(s.collider) : -1;
    if (i >= 0) { cols.splice(i, 1); this.cm._cbCache?.clear(); }
  }

  meshes(out) {
    for (const c of this.active.values()) if (c.mesh.visible) out.push(c.mesh);
  }

  findNearestHijackable(pos, maxDist = 4.6) {
    let best = null, bd = maxDist * maxDist;
    for (const c of this.active.values()) {
      if (!c.mesh.visible || Math.abs(c.mesh.position.y - pos.y) > 2.6) continue;
      const dx = c.mesh.position.x - pos.x, dz = c.mesh.position.z - pos.z, d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // the player drove off in it
  take(c) {
    const info = { type: c.type, colorHex: c.colorHex, hp: c.hp, pos: c.mesh.position.clone(), heading: c.mesh.rotation.y };
    const s = c.spot;
    if (s) {
      s.stolen = true;
      this.cm.stolenSpots.add(s.id);
      const cols = this.cm.chunkColliders.get(s.chunk);
      if (cols && s.collider) { const i = cols.indexOf(s.collider); if (i >= 0) { cols.splice(i, 1); this.cm._cbCache?.clear(); } }
      this.active.delete(s.id);
    }
    c.mesh.visible = false; c.spot = null; c.doorTarget = 0;
    return info;
  }
}
