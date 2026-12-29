// Elevated firing positions (rooftops, balconies, shack roofs, terraces) for hostile gunmen.
// Looks through the streamed collider boxes: any box with a walkable `top` that is 2.4-16 m above the ground
// and big enough to stand on is a candidate; the shooter stands on the edge nearest to the target.
import * as THREE from "three";
import { getTerrainHeight } from "./Terrain";

const _rc = new THREE.Raycaster();
_rc.firstHitOnly = true;
const _o = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
const _up = new THREE.Vector3(0, 1, 0);

// The collider `top` is a gameplay box, not the visible roof: stepped towers, pitched roofs, upper
// floors and open frames all disagree with it. Read the real geometry instead: a flat, solid surface
// under the feet (within 2.6 m of the box top) and nothing over the head. Returns the real height or null.
// Height grid of a chunk's flat-ish triangles (roofs, floors, awnings; walls skipped), built once per
// chunk on first use: a vertical probe then only tests the few triangles in its 3 m cell.
const CELL = 3;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
function roofGrid(g) {
  if (g.userData._roofGrid) return g.userData._roofGrid;
  const cells = new Map();
  const inst = [];
  g.updateMatrixWorld(true);
  g.traverse((o) => {
    if (!o.isMesh || !o.visible || o.userData.noStand) return;
    if (o.isInstancedMesh) { if (o.count > 0) inst.push(o); return; }
    const pos = o.geometry.attributes.position;
    if (!pos) return;
    const idx = o.geometry.index;
    const n = idx ? idx.count : pos.count;
    const m = o.matrixWorld;
    for (let t = 0; t + 2 < n; t += 3) {
      _a.fromBufferAttribute(pos, idx ? idx.getX(t) : t).applyMatrix4(m);
      _b.fromBufferAttribute(pos, idx ? idx.getX(t + 1) : t + 1).applyMatrix4(m);
      _c.fromBufferAttribute(pos, idx ? idx.getX(t + 2) : t + 2).applyMatrix4(m);
      // normal.y of the face: skip walls / steep faces
      const ux = _b.x - _a.x, uy = _b.y - _a.y, uz = _b.z - _a.z, vx = _c.x - _a.x, vy = _c.y - _a.y, vz = _c.z - _a.z;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz);
      if (nl < 1e-9 || Math.abs(ny) / nl < 0.6) continue;
      const tri = [_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z];
      const x0 = Math.floor(Math.min(_a.x, _b.x, _c.x) / CELL), x1 = Math.floor(Math.max(_a.x, _b.x, _c.x) / CELL);
      const z0 = Math.floor(Math.min(_a.z, _b.z, _c.z) / CELL), z1 = Math.floor(Math.max(_a.z, _b.z, _c.z) / CELL);
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) continue; // terrain-sized sheet: never a roof
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const k = cx * 100003 + cz;
        let arr = cells.get(k);
        if (!arr) cells.set(k, (arr = []));
        arr.push(tri);
      }
    }
  });
  return (g.userData._roofGrid = { cells, inst });
}

// every surface height at (x,z), unsorted
function surfacesAt(grid, x, z, out) {
  out.length = 0;
  const arr = grid.cells.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (arr) for (let i = 0; i < arr.length; i++) {
    const t = arr[i];
    const d = (t[5] - t[8]) * (t[0] - t[6]) + (t[6] - t[3]) * (t[2] - t[8]);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((t[5] - t[8]) * (x - t[6]) + (t[6] - t[3]) * (z - t[8])) / d;
    const l2 = ((t[8] - t[2]) * (x - t[6]) + (t[0] - t[6]) * (z - t[8])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    out.push(l1 * t[1] + l2 * t[4] + l3 * t[7]);
  }
  if (grid.inst.length) {
    _rc.far = 60;
    _rc.set(_o.set(x, 200, z), _down);
    const hits = _rc.intersectObjects(grid.inst, false);
    for (let i = 0; i < hits.length; i++) out.push(hits[i].point.y);
  }
  return out;
}

const _s = [];
// highest surface at or below yMax
function floorBelow(grid, x, z, yMax) {
  surfacesAt(grid, x, z, _s);
  let best = -Infinity;
  for (let i = 0; i < _s.length; i++) if (_s[i] <= yMax && _s[i] > best) best = _s[i];
  return best;
}

function realRoofY(g, x, y, z) {
  const grid = roofGrid(g);
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < 5; k++) {
    const ox = k === 1 ? 0.35 : k === 2 ? -0.35 : 0, oz = k === 3 ? 0.35 : k === 4 ? -0.35 : 0;
    const h = floorBelow(grid, x + ox, z + oz, y + 3);
    if (h === -Infinity) return null;
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  if (hi - lo > 0.22 || Math.abs(hi - y) > 2.6) return null; // a slope, a gap, or nothing like the box
  surfacesAt(grid, x, z, _s);
  for (let i = 0; i < _s.length; i++) if (_s[i] > hi + 0.2 && _s[i] < hi + 2.2) return null; // awning / storey overhead
  return hi;
}

// cm: ChunkManager (chunkColliders map), (cx,cz): where to search around, (tx,tz): the target to look at,
// minD/maxD: allowed distance from the target. Returns {x,y,z,box} or null.
export function findPerch(cm, chunkSize, cx, cz, tx, tz, minD = 14, maxD = 36) {
  if (!cm || !cm.chunkColliders) return null;
  const ccx = Math.floor(cx / chunkSize), ccz = Math.floor(cz / chunkSize);
  const cands = [];
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const boxes = cm.chunkColliders.get(`${ccx + dx},${ccz + dz}`);
    if (!boxes) continue;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.top === undefined || b.collapsed || b.roof) continue; // not on top of a stair head or tank
      const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
      if (w < 2.2 || d < 2.2 || w > 60 || d > 60) continue;
      const mx = (b.minX + b.maxX) / 2, mz = (b.minZ + b.maxZ) / 2;
      const dist = Math.hypot(mx - tx, mz - tz);
      if (dist < minD - 6 || dist > maxD + 6) continue;
      const rise = b.top - getTerrainHeight(mx, mz);
      if (rise < 2.4 || rise > 16) continue;
      cands.push(b);
    }
  }
  // random roofs (not always the nearest); on each, try the edge facing the target, a step in, the middle.
  // Raycasts are cached per box+spot and capped at ~6 ms per call so a gang war never hitches.
  const t0 = performance.now();
  for (let tries = 0; tries < 16 && cands.length && performance.now() - t0 < 6; tries++) {
    const b = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
    const g = cm.activeChunks && cm.activeChunks.get(`${Math.floor((b.minX + b.maxX) / 2 / chunkSize)},${Math.floor((b.minZ + b.maxZ) / 2 / chunkSize)}`);
    if (!g) continue;
    for (const inset of [0.9, 2.0, -1]) {
      const x = inset < 0 ? (b.minX + b.maxX) / 2 : Math.max(b.minX + inset, Math.min(tx, b.maxX - inset));
      const z = inset < 0 ? (b.minZ + b.maxZ) / 2 : Math.max(b.minZ + inset, Math.min(tz, b.maxZ - inset));
      const dist = Math.hypot(x - tx, z - tz);
      if (dist < minD || dist > maxD) continue;
      const key = `${Math.round(x * 2)},${Math.round(z * 2)}`;
      const cache = b._roofY || (b._roofY = new Map());
      let y = cache.get(key);
      if (y === undefined) { y = realRoofY(g, x, b.top, z); cache.set(key, y); }
      if (y === null || y - getTerrainHeight(x, z) < 2.4) continue;
      return { x, y, z, box: b };
    }
  }
  return null;
}

// still a valid perch? (building not collapsed, shooter not shoved off the edge)
export function perchHolds(n, x, z) {
  const b = n.perchBox;
  if (!b) return true;
  return !b.collapsed && x > b.minX - 0.2 && x < b.maxX + 0.2 && z > b.minZ - 0.2 && z < b.maxZ + 0.2;
}
