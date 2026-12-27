// =====================================================================================
//  SmashProps — street rubbish (bags, boxes, tyres, crates, bins, dumpsters) as ONE instanced mesh.
//  Every item can be destroyed by a punch / kick swing or by driving a vehicle through it:
//  the instance disappears and coloured debris flies out (via DestructionSystem.spawnDebris).
//  Chunk-built items carry a `key` so they vanish with their chunk and are rebuilt when it streams back in.
// =====================================================================================
import * as THREE from "three";

const CELL = 6;
const cellKey = (x, z) => Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663;

export class SmashProps {
  constructor(scene, capacity = 2400) {
    this.cap = capacity;
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.92, flatShading: true }),
      capacity
    );
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.items = new Array(capacity).fill(null);
    this.free = [];
    for (let i = capacity - 1; i >= 0; i--) this.free.push(i);
    this.grid = new Map();
    this.byKey = new Map();
    this.byGrp = new Map();
    this.dummy = new THREE.Object3D();
    this.dummy.rotation.order = "YXZ";
    this.col = new THREE.Color();
    this.zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < capacity; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.destruction = null;
    scene.add(this.mesh);
  }

  add(key, o) {
    const id = this.free.pop();
    if (id === undefined) return -1;
    const it = { id, key, x: o.x, y: o.y, z: o.z, sy: o.sy, r: o.r ?? Math.max(o.sx, o.sz) * 0.6, hp: o.hp ?? 1, color: o.color, cd: 0, size: o.sx * o.sy * o.sz, core: !!o.core, grp: o.grp != null ? key + ":" + o.grp : null };
    this.items[id] = it;
    const d = this.dummy;
    d.position.set(o.x, o.y + o.sy / 2, o.z);
    d.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    d.scale.set(o.sx, o.sy, o.sz);
    d.updateMatrix();
    this.mesh.setMatrixAt(id, d.matrix);
    this.mesh.setColorAt(id, this.col.setHex(o.color));
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    const ck = cellKey(o.x, o.z);
    let c = this.grid.get(ck);
    if (!c) this.grid.set(ck, (c = []));
    c.push(id);
    if (this.items[id].grp) { let g = this.byGrp.get(this.items[id].grp); if (!g) this.byGrp.set(this.items[id].grp, (g = [])); g.push(id); }
    let k = this.byKey.get(key);
    if (!k) this.byKey.set(key, (k = []));
    k.push(id);
    return id;
  }

  _drop(id) {
    const it = this.items[id];
    if (!it) return;
    this.items[id] = null;
    if (it.grp) { const g = this.byGrp.get(it.grp); if (g) { const gi = g.indexOf(id); if (gi >= 0) g.splice(gi, 1); if (!g.length) this.byGrp.delete(it.grp); } }
    const c = this.grid.get(cellKey(it.x, it.z));
    if (c) { const i = c.indexOf(id); if (i >= 0) c.splice(i, 1); }
    this.mesh.setMatrixAt(id, this.zero);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.free.push(id);
  }

  removeKey(key) {
    const k = this.byKey.get(key);
    if (!k) return;
    for (const id of k) this._drop(id);
    this.byKey.delete(key);
  }

  _break(it, dx, dz, power) {
    const rgb = this.col.setHex(it.color).toArray();
    const n = Math.min(12, 3 + Math.round(it.size * 6));
    this.destruction?.spawnDebris(it.x, it.y + it.sy * 0.5, it.z, n, rgb, 5 + power * 1.5, dx, dz, Math.min(0.32, 0.12 + it.size * 0.2));
    const mates = it.core && it.grp ? (this.byGrp.get(it.grp) || []).slice() : null;
    this._drop(it.id);
    if (mates) for (const id of mates) { const m = this.items[id]; if (m) this._break(Object.assign(m, { core: false }), dx, dz, power); } // the whole stall comes down
  }

  // dmg to everything within r of (x,z). returns how many items were destroyed (power: 1 fist, 3 vehicle)
  hit(x, z, r, dx, dz, power = 1, now = performance.now()) {
    let n = 0;
    const c0x = Math.floor((x - r) / CELL), c1x = Math.floor((x + r) / CELL);
    const c0z = Math.floor((z - r) / CELL), c1z = Math.floor((z + r) / CELL);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const c = this.grid.get(cx * 73856093 ^ cz * 19349663);
        if (!c) continue;
        for (let i = c.length - 1; i >= 0; i--) {
          const it = this.items[c[i]];
          if (!it) continue;
          const ddx = it.x - x, ddz = it.z - z;
          if (ddx * ddx + ddz * ddz > (r + it.r) * (r + it.r)) continue;
          if (now - it.cd < 280) continue;
          it.cd = now;
          it.hp -= power;
          if (it.hp <= 0) { this._break(it, dx, dz, power); n++; }
          else this.destruction?.spawnDebris(it.x, it.y + it.sy * 0.6, it.z, 2, this.col.setHex(it.color).toArray(), 3, dx, dz, 0.1);
        }
      }
    }
    return n;
  }
}
