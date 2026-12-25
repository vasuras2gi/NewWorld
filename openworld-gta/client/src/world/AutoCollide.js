// =====================================================================================
//  AutoCollide — nothing standing in the world may be walked through.
//  The chunk builders add colliders for some props and forget others (palm trunks, benches, bins, kiosks, planters,
//  fences...). After a chunk is built this pass looks at every upright box / cylinder part and gives the ones that no
//  collider covers a solid footprint. Skipped on purpose:
//    * things off the ground (roof tanks, awnings, signs high up: their bottom is above head height)
//    * low trim (< 0.55 m high), tilted parts (roofs, fronds), foliage balls
//    * anything within 1.6 m of a walk-in building's footprint (door frames and porch bits must stay passable)
// =====================================================================================

export function autoSolidify(partLists, colliders, worldX, worldZ, prims, groundAt, cap = 700) {
  const CELL = 8;
  const idx = new Map();
  const add = (b) => {
    const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL), z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
    for (let gx = x0; gx <= x1; gx++) for (let gz = z0; gz <= z1; gz++) {
      const k = gx * 7919 + gz;
      let l = idx.get(k);
      if (!l) idx.set(k, (l = []));
      l.push(b);
    }
  };
  const enter = []; // footprints of walk-in buildings
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    add(b);
    if (b.minY !== undefined) enter.push(b);
  }
  const covered = (x, z, pad) => {
    const l = idx.get(Math.floor(x / CELL) * 7919 + Math.floor(z / CELL));
    if (!l) return false;
    for (let i = 0; i < l.length; i++) {
      const b = l[i];
      if (x >= b.minX - pad && x <= b.maxX + pad && z >= b.minZ - pad && z <= b.maxZ + pad) return true;
    }
    return false;
  };
  const nearEnterable = (x, z) => {
    for (let i = 0; i < enter.length; i++) {
      const b = enter[i];
      if (x >= b.minX - 1.6 && x <= b.maxX + 1.6 && z >= b.minZ - 1.6 && z <= b.maxZ + 1.6) return true;
    }
    return false;
  };
  const { box, cyl, trunk, pole } = prims;
  let added = 0;
  for (let li = 0; li < partLists.length && added < cap; li++) {
    const parts = partLists[li];
    for (let i = 0; i < parts.length && added < cap; i++) {
      const pt = parts[i];
      const g = pt.geo;
      if (g !== box && g !== cyl && g !== trunk && g !== pole) continue;
      const sc = pt.scale || [1, 1, 1];
      if (pt.rot && (Math.abs(pt.rot[0]) > 0.3 || Math.abs(pt.rot[2]) > 0.3)) continue;
      let w, d, h;
      if (g === box) { w = sc[0]; h = sc[1]; d = sc[2]; }
      else if (g === cyl) { w = sc[0]; h = sc[1]; d = sc[2]; }
      else if (g === trunk) { w = 0.44 * sc[0]; h = 2.6 * sc[1]; d = 0.44 * sc[2]; }
      else { w = 0.2 * sc[0]; h = 6.8 * sc[1]; d = 0.2 * sc[2]; }
      if (h < 0.55 || Math.max(w, d) > 22 || Math.min(w, d) < 0.06) continue;
      const wx = worldX + pt.pos[0], wz = worldZ + pt.pos[2], y = pt.pos[1];
      const gy = groundAt(wx, wz);
      const bottom = y - h / 2, top = y + h / 2;
      if (bottom > gy + 0.9 || top < gy + 0.55) continue;
      if (covered(wx, wz, 0.12)) continue;
      if (nearEnterable(wx, wz)) continue;
      let hx, hz;
      if (g === box) {
        const yaw = pt.rot ? pt.rot[1] : 0;
        const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
        hx = (c * w + s * d) / 2; hz = (s * w + c * d) / 2;
      } else { hx = w / 2; hz = d / 2; }
      hx = Math.max(hx, 0.14); hz = Math.max(hz, 0.14);
      const b = { minX: wx - hx, maxX: wx + hx, minZ: wz - hz, maxZ: wz + hz, maxY: top + 0.1, auto: true };
      if (bottom > gy + 0.35) b.minY = bottom - 0.05; // a table top, not a wall: you can still crouch / walk under it
      colliders.push(b);
      add(b);
      added++;
    }
  }
  return added;
}

// Nothing but traffic belongs on the carriageway: any prop a district builder dropped on a road (stone blocks, crates, planters,
// container stacks, fences...) is removed together with its collider. Sidewalk furniture is smaller than the size gate and
// sits outside the tight carriageway test, so lamps, hydrants and benches stay.
export function clearRoadProps(partLists, colliders, worldX, worldZ, prims, groundAt, rn, edgePad = -3.9) {
  if (!rn || !rn.isNearCurvedRoad) return 0;
  const { box, cyl } = prims;
  let removed = 0;
  for (let li = 0; li < partLists.length; li++) {
    const parts = partLists[li];
    let w = 0;
    for (let i = 0; i < parts.length; i++) {
      const pt = parts[i];
      if (pt.keep) { parts[w++] = pt; continue; }
      let drop = false;
      if (pt.geo === box || pt.geo === cyl) {
        const sc = pt.scale || [1, 1, 1];
        const big = Math.max(sc[0], sc[2]) >= 0.9 && sc[1] >= 0.35;
        if (big && !(pt.rot && (Math.abs(pt.rot[0]) > 0.3 || Math.abs(pt.rot[2]) > 0.3))) {
          const wx = worldX + pt.pos[0], wz = worldZ + pt.pos[2];
          const gy = groundAt(wx, wz);
          if (pt.pos[1] - sc[1] / 2 < gy + 0.6 && rn.isNearCurvedRoad(wx, wz, edgePad)) drop = true;
        }
      }
      if (drop) removed++; else parts[w++] = pt;
    }
    parts.length = w;
  }
  let cw = 0;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    if (b.keep) { colliders[cw++] = b; continue; }
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    if (b.minY === undefined && b.maxX - b.minX < 12 && b.maxZ - b.minZ < 12 && rn.isNearCurvedRoad(cx, cz, edgePad)) { removed++; continue; }
    colliders[cw++] = b;
  }
  colliders.length = cw;
  return removed;
}
