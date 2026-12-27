import * as THREE from 'three';
import { VehicleFactory } from '../entities/VehicleFactory';
import { getTerrainHeight } from './Terrain';

// At 3+ stars the police throw a roadblock across the road ahead of a speeding player: two patrol cars parked nose to tail
// with flashing lights, solid for the player and for traffic. They are removed once the heat is gone or the player is far past them.
export class RoadblockManager {
  constructor(scene, chunkManager) {
    this.scene = scene;
    this.cm = chunkManager;
    this.blocks = [];
    this.timer = 12;
    this.red = new THREE.MeshBasicMaterial({ color: 0x330000, toneMapped: false });
    this.blue = new THREE.MeshBasicMaterial({ color: 0x001133, toneMapped: false });
    this.t = 0;
  }

  _spawn(px, pz, heading) {
    const fx = -Math.sin(heading), fz = -Math.cos(heading); // forward
    const rx = Math.cos(heading), rz = -Math.sin(heading); // right
    const rn = this.cm.roadNetwork;
    for (const dist of [95, 80, 110, 70]) {
      const cx = px + fx * dist, cz = pz + fz * dist;
      if (!rn.isNearCurvedRoad(cx, cz, 0)) continue;
      const y = (window.__SURFACE_HEIGHT__ || getTerrainHeight)(cx, cz, 0) ?? getTerrainHeight(cx, cz);
      const cars = [], cols = [];
      for (const off of [-2.6, 2.6]) {
        const x = cx + rx * off, z = cz + rz * off;
        const car = VehicleFactory.createVehicle('police', 0x1f2736, { redSirenMat: this.red, blueSirenMat: this.blue, sharedLights: true });
        car.rotation.order = 'YXZ';
        car.position.set(x, y, z);
        car.rotation.y = heading + Math.PI / 2 + (off < 0 ? 0.12 : -0.12); // parked across the lane
        this.scene.add(car);
        cars.push(car);
        if (car.userData.real) car.userData.real.siren = Math.random();
        // AABB around a 4.6 x 2.0 car rotated across the road
        const ca = Math.abs(Math.cos(car.rotation.y)), sa = Math.abs(Math.sin(car.rotation.y));
        const hx = 2.3 * sa + 1.0 * ca, hz = 2.3 * ca + 1.0 * sa;
        const col = { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, minY: y - 0.5, maxY: y + 1.8, top: y + 1.5 };
        cols.push(col);
        this.cm.extraColliders.push(col);
      }
      this.blocks.push({ cars, cols, x: cx, z: cz, age: 0 });
      return true;
    }
    return false;
  }

  _remove(b) {
    for (const c of b.cars) this.scene.remove(c);
    for (const col of b.cols) {
      const i = this.cm.extraColliders.indexOf(col);
      if (i >= 0) this.cm.extraColliders.splice(i, 1);
    }
    this.cm._colVer++; // collision caches rebuild
  }

  update(dt, wanted, pos, heading, speedKmh) {
    this.t += dt;
    const on = Math.floor(this.t * 5) % 2 === 0;
    this.red.color.setHex(on ? 0xff2222 : 0x330000);
    this.blue.color.setHex(on ? 0x001133 : 0x2255ff);

    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i];
      b.age += dt;
      const d = Math.hypot(b.x - pos.x, b.z - pos.z);
      if (wanted < 2 || d > 260 || b.age > 150) { this._remove(b); this.blocks.splice(i, 1); }
    }
    if (wanted < 3 || heading === null || speedKmh < 25) { this.timer = Math.max(this.timer, 6); return; }
    this.timer -= dt;
    if (this.timer <= 0 && this.blocks.length < 2) {
      this.timer = 28 - wanted * 3;
      this._spawn(pos.x, pos.z, heading);
    }
  }
}
