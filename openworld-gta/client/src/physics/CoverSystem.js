import * as THREE from 'three';

export class CoverSystem {
  // Fast local-space OBB raycast against a car (2.3m x 1.55m x 4.6m)
  static rayHitCar(origin, dir, carMesh) {
    const pos = carMesh.position;
    const rot = carMesh.rotation.y;
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);

    // Transform ray origin & dir into car local space (-rot)
    const dx = origin.x - pos.x;
    const dz = origin.z - pos.z;
    const ox = dx * cos - dz * sin;
    const oy = origin.y - pos.y;
    const oz = dx * sin + dz * cos;

    const rdx = dir.x * cos - dir.z * sin;
    const rdy = dir.y;
    const rdz = dir.x * sin + dir.z * cos;

    const invX = Math.abs(rdx) > 1e-6 ? 1 / rdx : 1e9;
    const invY = Math.abs(rdy) > 1e-6 ? 1 / rdy : 1e9;
    const invZ = Math.abs(rdz) > 1e-6 ? 1 / rdz : 1e9;

    const tx1 = (-1.15 - ox) * invX;
    const tx2 = (1.15 - ox) * invX;
    const ty1 = (0.05 - oy) * invY;
    const ty2 = (1.58 - oy) * invY;
    const tz1 = (-2.3 - oz) * invZ;
    const tz2 = (2.3 - oz) * invZ;

    const tmin = Math.max(Math.min(tx1, tx2), Math.min(ty1, ty2), Math.min(tz1, tz2));
    const tmax = Math.min(Math.max(tx1, tx2), Math.max(ty1, ty2), Math.max(tz1, tz2));

    if (tmax >= 0 && tmin <= tmax && tmin > 0.05) return tmin;
    return Infinity;
  }

  static rayHitBuilding(origin, dir, box) {
    const invX = Math.abs(dir.x) > 1e-6 ? 1 / dir.x : 1e9;
    const invZ = Math.abs(dir.z) > 1e-6 ? 1 / dir.z : 1e9;

    const tx1 = (box.minX - origin.x) * invX;
    const tx2 = (box.maxX - origin.x) * invX;
    const tz1 = (box.minZ - origin.z) * invZ;
    const tz2 = (box.maxZ - origin.z) * invZ;

    const tmin = Math.max(Math.min(tx1, tx2), Math.min(tz1, tz2));
    const tmax = Math.min(Math.max(tx1, tx2), Math.max(tz1, tz2));

    if (tmax >= 0 && tmin <= tmax && tmin > 0.05) {
      // honour the box's real height: a bench / planter / low wall (maxY ~1 m) must not swallow bullets that pass over it,
      // and a deck / awning (minY > 0) must not block shots fired under it
      const lo = box.minY !== undefined ? box.minY : -1;
      const hi = box.maxY !== undefined ? box.maxY : (box.top !== undefined ? box.top : 52);
      const dy = dir.y;
      let enter = tmin;
      if (Math.abs(dy) < 1e-6) {
        const y = origin.y;
        return y >= lo && y <= hi ? tmin : Infinity;
      }
      const ta = (lo - origin.y) / dy, tb = (hi - origin.y) / dy;
      enter = Math.max(tmin, Math.min(ta, tb));
      const exit = Math.min(tmax, Math.max(ta, tb));
      if (enter <= exit && exit > 0.05) return Math.max(enter, 0.05);
    }
    return Infinity;
  }

  // chunk-level broad phase: cached AABB of a chunk's colliders vs the ray segment (skips hundreds of boxes per shot)
  static rayMayHitChunk(origin, dir, maxDist, boxes) {
    let bb = boxes._bb;
    if (!bb || boxes._bbN !== boxes.length) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.minX < x0) x0 = b.minX;
        if (b.maxX > x1) x1 = b.maxX;
        if (b.minZ < z0) z0 = b.minZ;
        if (b.maxZ > z1) z1 = b.maxZ;
      }
      bb = boxes._bb = [x0, x1, z0, z1];
      boxes._bbN = boxes.length;
    }
    if (bb[0] === Infinity) return false;
    let tmin = 0, tmax = maxDist;
    if (Math.abs(dir.x) < 1e-6) {
      if (origin.x < bb[0] || origin.x > bb[1]) return false;
    } else {
      const a = (bb[0] - origin.x) / dir.x, b = (bb[1] - origin.x) / dir.x;
      tmin = Math.max(tmin, Math.min(a, b));
      tmax = Math.min(tmax, Math.max(a, b));
    }
    if (Math.abs(dir.z) < 1e-6) {
      if (origin.z < bb[2] || origin.z > bb[3]) return false;
    } else {
      const a = (bb[2] - origin.z) / dir.z, b = (bb[3] - origin.z) / dir.z;
      tmin = Math.max(tmin, Math.min(a, b));
      tmax = Math.min(tmax, Math.max(a, b));
    }
    return tmin <= tmax;
  }

  // Returns nearest cover hit distance for bullets (Buildings + All Cars + Ground)
  static raycastCover(origin, dir, maxDist, chunkManager, carMeshes = []) {
    let bestDist = maxDist;
    let hitType = 'none';
    let hitCar = null;

    let hitBox = null;
    // 1. Ground: march the real surface (terrain, roads, decks) instead of the y = 0 plane, so shots on hills / flyovers
    //    stop on the surface they hit instead of in the air above or under it
    if (dir.y < -0.001) {
      const sf = typeof window !== 'undefined' ? window.__SURFACE_HEIGHT__ : null;
      if (sf) {
        let t = 0.1, prevT = 0.1;
        const lim = Math.min(bestDist, 420);
        for (let it = 0; it < 90 && t < lim; it++) {
          const y = origin.y + dir.y * t;
          const gy = sf(origin.x + dir.x * t, origin.z + dir.z * t, y + 0.6);
          if (y <= gy + 0.02) {
            let lo = prevT, hi = t;
            for (let k = 0; k < 6; k++) {
              const mid = (lo + hi) / 2, ym = origin.y + dir.y * mid;
              if (ym <= sf(origin.x + dir.x * mid, origin.z + dir.z * mid, ym + 0.6) + 0.02) hi = mid; else lo = mid;
            }
            if (hi < bestDist) { bestDist = hi; hitType = 'ground'; }
            break;
          }
          prevT = t;
          t += Math.max(0.5, Math.min(10, ((y - gy) / -dir.y) * 0.55));
        }
      } else {
        const tGround = -origin.y / dir.y;
        if (tGround > 0.1 && tGround < bestDist) { bestDist = tGround; hitType = 'ground'; }
      }
    }

    // 2. Buildings
    if (chunkManager) {
      const colliders = chunkManager.getActiveColliders();
      for (const boxes of colliders.values()) {
        if (!this.rayMayHitChunk(origin, dir, bestDist, boxes)) continue;
        for (let i = 0; i < boxes.length; i++) {
          const t = this.rayHitBuilding(origin, dir, boxes[i]);
          if (t < bestDist) {
            bestDist = t;
            hitType = 'building';
            hitBox = boxes[i];
          }
        }
      }
    }

    // 3. Cars (Real bullet cover!)
    for (let i = 0; i < carMeshes.length; i++) {
      const car = carMeshes[i];
      if (!car || !car.visible) continue;
      const t = this.rayHitCar(origin, dir, car);
      if (t < bestDist) {
        bestDist = t;
        hitType = 'car';
        hitCar = car;
      }
    }

    let normal = null;
    if (hitType === 'ground') {
      normal = { x: 0, y: 1, z: 0 };
      const sf = typeof window !== 'undefined' ? window.__SURFACE_HEIGHT__ : null;
      if (sf) { // lie on the slope
        const x = origin.x + dir.x * bestDist, y = origin.y + dir.y * bestDist + 0.5, z = origin.z + dir.z * bestDist, r = 0.2;
        const gx = (sf(x + r, z, y) - sf(x - r, z, y)) / (2 * r), gz = (sf(x, z + r, y) - sf(x, z - r, y)) / (2 * r);
        if (Math.abs(gx) < 1.2 && Math.abs(gz) < 1.2) { const l = 1 / Math.hypot(gx, 1, gz); normal = { x: -gx * l, y: l, z: -gz * l }; }
      }
    }
    else if (hitType === 'building' && hitBox) {
      const px = origin.x + dir.x * bestDist, py = origin.y + dir.y * bestDist, pz = origin.z + dir.z * bestDist;
      const top = hitBox.maxY !== undefined ? hitBox.maxY : (hitBox.top !== undefined ? hitBox.top : 52);
      const c = [
        [Math.abs(px - hitBox.minX), -1, 0, 0], [Math.abs(px - hitBox.maxX), 1, 0, 0],
        [Math.abs(pz - hitBox.minZ), 0, 0, -1], [Math.abs(pz - hitBox.maxZ), 0, 0, 1],
        [Math.abs(py - top) * 1.0, 0, 1, 0],
      ];
      let b = c[0];
      for (let i = 1; i < c.length; i++) if (c[i][0] < b[0]) b = c[i];
      normal = { x: b[1], y: b[2], z: b[3] };
    }
    return { hit: hitType !== 'none', dist: bestDist, type: hitType, hitCar, normal };
  }

  // Segment check for flying enemy bullets (blocks bullets behind cars & walls)
  static segmentBlocked(from, to, chunkManager, carMeshes = []) {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    if (len < 0.001) return null;
    dir.divideScalar(len);

    const res = this.raycastCover(from, dir, len, chunkManager, carMeshes);
    if (res.hit) {
      return {
        point: from.clone().addScaledVector(dir, res.dist),
        type: res.type,
        normal: res.normal,
        hitCar: res.hitCar,
      };
    }
    return null;
  }

  // Finds nearest wall or car within 2.3m so Player can snap to Cover (Q key)
  static findNearestCover(playerPos, chunkManager, carMeshes = []) {
    let best = null;
    let bestDist = 2.3;

    // 1. Check nearby Buildings (High Cover)
    if (chunkManager) {
      const colliders = chunkManager.getActiveColliders();
      for (const boxes of colliders.values()) {
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          const cx = Math.max(b.minX, Math.min(playerPos.x, b.maxX));
          const cz = Math.max(b.minZ, Math.min(playerPos.z, b.maxZ));
          const dx = playerPos.x - cx;
          const dz = playerPos.z - cz;
          const dist = Math.hypot(dx, dz);

          if (dist > 0.01 && dist < bestDist) {
            bestDist = dist;
            const nx = dx / dist;
            const nz = dz / dist;
            best = {
              x: cx + nx * 0.52,
              z: cz + nz * 0.52,
              nx,
              nz,
              type: 'high',
            };
          }
        }
      }
    }

    // 2. Check nearby Cars (Low Cover - auto crouch behind car!)
    for (let i = 0; i < carMeshes.length; i++) {
      const car = carMeshes[i];
      if (!car || !car.visible) continue;

      const rot = car.rotation.y;
      const cos = Math.cos(rot);
      const sin = Math.sin(rot);
      const dx = playerPos.x - car.position.x;
      const dz = playerPos.z - car.position.z;

      // Local space relative to car
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;

      const cx = Math.max(-1.15, Math.min(lx, 1.15));
      const cz = Math.max(-2.3, Math.min(lz, 2.3));
      const dlx = lx - cx;
      const dlz = lz - cz;
      const dist = Math.hypot(dlx, dlz);

      if (dist > 0.01 && dist < bestDist) {
        bestDist = dist;
        const lnx = dlx / dist;
        const lnz = dlz / dist;
        const snapLx = cx + lnx * 0.55;
        const snapLz = cz + lnz * 0.55;

        // Rotate snap point & normal back to world space (+rot)
        const wx = car.position.x + snapLx * cos + snapLz * sin;
        const wz = car.position.z - snapLx * sin + snapLz * cos;
        const wnx = lnx * cos + lnz * sin;
        const wnz = -lnx * sin + lnz * cos;

        best = { x: wx, z: wz, nx: wnx, nz: wnz, type: 'low' };
      }
    }

    return best;
  }
}