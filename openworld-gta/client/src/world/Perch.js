// Elevated firing positions (rooftops, balconies, shack roofs, terraces) for hostile gunmen.
// Looks through the streamed collider boxes: any box with a walkable `top` that is 2.4-16 m above the ground
// and big enough to stand on is a candidate; the shooter stands on the edge nearest to the target.
import { getTerrainHeight } from "./Terrain";



// cm: ChunkManager (chunkColliders map), (cx,cz): where to search around, (tx,tz): the target to look at,
// minD/maxD: allowed distance from the target. Returns {x,y,z} or null.
export function findPerch(cm, chunkSize, cx, cz, tx, tz, minD = 14, maxD = 36) {
  if (!cm || !cm.chunkColliders) return null;
  const ccx = Math.floor(cx / chunkSize), ccz = Math.floor(cz / chunkSize);
  let pick = null, seen = 0;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const boxes = cm.chunkColliders.get(`${ccx + dx},${ccz + dz}`);
    if (!boxes) continue;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.top === undefined) continue;
      const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
      if (w < 2.2 || d < 2.2 || w > 60 || d > 60) continue;
      const x = Math.max(b.minX + 0.9, Math.min(tx, b.maxX - 0.9));
      const z = Math.max(b.minZ + 0.9, Math.min(tz, b.maxZ - 0.9));
      const dist = Math.hypot(x - tx, z - tz);
      if (dist < minD || dist > maxD) continue;
      const rise = b.top - getTerrainHeight(x, z);
      if (rise < 2.4 || rise > 16) continue;
      // reservoir sampling: a random valid roof, not always the nearest
      if (Math.random() * ++seen < 1) pick = { x, y: b.top, z };
    }
  }
  return pick;
}
