// =====================================================================================
//  RigidBatcher + updateSceneMatrices — the two big CPU savers.
//
//  A pedestrian is 13 body-part meshes sharing one material, a car has 4 wheels: a busy street was 300+ draw calls
//  of a few hundred triangles each. The batcher mirrors those meshes into ONE THREE.BatchedMesh per material (a single
//  multi-draw call, culled per part). The original meshes stay in the scene graph and keep being animated, hidden and
//  re-parented by the game exactly as before; they are only taken off the camera's layers.
//
//  updateSceneMatrices replaces scene.updateMatrixWorld(): it does not walk hidden subtrees (stowed weapons, pooled
//  cars, idle police) or frozen chunks. Every batched mesh it reaches is, by definition, visible this frame.
// =====================================================================================
import * as THREE from "three";

let frame = 0;
const batches = [];
/** Objects with begin() and finish(camera) called around every scene walk (HumanBatch). */
export const sceneHooks = [];

// Weld identical vertices (position + normal + colour) of a non-indexed geometry. Characters are built non-indexed, so
// this cuts their vertex memory and vertex-shader work to roughly a fifth. Integer hashing: far cheaper than mergeVertices.
function weld(geo) {
  const P = geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
  const n = P.count;
  let size = 16;
  while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const q = new Int32Array(n * 9);
  const index = new Uint32Array(n);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const o = m * 9;
    q[o] = Math.round(P.getX(i) * 8192); q[o + 1] = Math.round(P.getY(i) * 8192); q[o + 2] = Math.round(P.getZ(i) * 8192);
    q[o + 3] = Math.round(N.getX(i) * 64); q[o + 4] = Math.round(N.getY(i) * 64); q[o + 5] = Math.round(N.getZ(i) * 64);
    q[o + 6] = Math.round(C.getX(i) * 255); q[o + 7] = Math.round(C.getY(i) * 255); q[o + 8] = Math.round(C.getZ(i) * 255);
    let h = 17;
    for (let k = 0; k < 9; k++) h = Math.imul(h ^ q[o + k], 0x9e3779b1) ^ (h >>> 15);
    let s = (h >>> 0) & (size - 1), hit = -1;
    while (table[s] >= 0) {
      const e = table[s] * 9;
      let same = true;
      for (let k = 0; k < 9; k++) if (q[e + k] !== q[o + k]) { same = false; break; }
      if (same) { hit = table[s]; break; }
      s = (s + 1) & (size - 1);
    }
    if (hit < 0) {
      table[s] = hit = m;
      const j = m * 3;
      pos[j] = P.getX(i); pos[j + 1] = P.getY(i); pos[j + 2] = P.getZ(i);
      nor[j] = N.getX(i); nor[j + 1] = N.getY(i); nor[j + 2] = N.getZ(i);
      col[j] = C.getX(i); col[j + 1] = C.getY(i); col[j + 2] = C.getZ(i);
      m++;
    }
    index[i] = hit;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos.slice(0, m * 3), 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor.slice(0, m * 3), 3));
  out.setAttribute("color", new THREE.BufferAttribute(col.slice(0, m * 3), 3));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

export class RigidBatcher {
  constructor(scene, material, { instances = 1024, vertices = 200000, indices = vertices * 4, cast = true, receive = true, name = "batch" } = {}) {
    this.maxInst = instances;
    this.maxVerts = vertices;
    this.maxIdx = indices;
    this.verts = 0;
    this.idx = 0;
    this.count = 0;
    this.geoIds = new Map(); // geometry -> { id, users }
    this.items = new Set();
    const b = (this.mesh = new THREE.BatchedMesh(instances, vertices, indices, material));
    b.name = name;
    b.sortObjects = false;
    b.perObjectFrustumCulled = true;
    b.frustumCulled = false; // parts are culled one by one
    b.castShadow = cast;
    b.receiveShadow = receive;
    b.matrixAutoUpdate = false;
    scene.add(b);
    batches.push(this);
  }

  // false when there is no room: the mesh then simply keeps drawing itself
  add(mesh) {
    if (mesh._batch) return true;
    const geo = mesh.geometry;
    let g = this.geoIds.get(geo);
    if (this.count >= this.maxInst) return false;
    if (!g) {
      const src = geo.index ? geo.toNonIndexed() : geo;
      if (!src.attributes.normal || !src.attributes.color) return false;
      const clean = weld(src); // position / normal / colour only: BatchedMesh wants the same attributes for everything
      const n = clean.attributes.position.count, k = clean.index.count;
      if (this.verts + n > this.maxVerts || this.idx + k > this.maxIdx) return false;
      g = { id: this.mesh.addGeometry(clean), users: 0 };
      this.geoIds.set(geo, g);
      this.verts += n;
      this.idx += k;
    }
    g.users++;
    this.count++;
    const id = this.mesh.addInstance(g.id);
    this.mesh.setVisibleAt(id, false);
    mesh._batch = this;
    mesh._batchId = id;
    mesh._batchF = -1;
    mesh._lodHide = false;
    mesh.layers.mask = 0; // never drawn on its own again
    this.items.add(mesh);
    return true;
  }

  // every mesh below `root` that uses this batch's material
  addTree(root) {
    root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.material === this.mesh.material) this.add(o); });
  }

  remove(mesh) {
    if (mesh._batch !== this) return;
    this.mesh.deleteInstance(mesh._batchId);
    this.count--;
    const g = this.geoIds.get(mesh.geometry);
    if (g && --g.users === 0) {
      this.mesh.deleteGeometry(g.id); // the vertex range is not reused until optimize(); capacity is sized for that
      this.geoIds.delete(mesh.geometry);
    }
    mesh._batch = null;
    mesh.layers.set(0);
    this.items.delete(mesh);
  }

  _finish() {
    const b = this.mesh;
    for (const m of this.items) b.setVisibleAt(m._batchId, m._batchF === frame);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    const i = batches.indexOf(this);
    if (i >= 0) batches.splice(i, 1);
  }
}

// distance LOD for a part, batched or not (layer 1 is never rendered)
export function setPartHidden(mesh, hide) {
  if (mesh._batch) mesh._lodHide = hide;
  else mesh.layers.set(hide ? 1 : 0);
}

const baseUpdate = THREE.Object3D.prototype.updateMatrixWorld;

function walk(o, parentWorld, force) {
  if (!o.visible) { o._mStale = true; return; }
  if (o.matrixWorldAutoUpdate === false) return; // frozen chunk: baked once by ChunkManager._freezeStatic
  if (o._mStale) { o._mStale = false; force = true; }
  if (o.updateMatrixWorld !== baseUpdate) { o.updateMatrixWorld(force); return; } // cameras, helpers...
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (parentWorld) o.matrixWorld.multiplyMatrices(parentWorld, o.matrix);
    else o.matrixWorld.copy(o.matrix);
    o.matrixWorldNeedsUpdate = false;
    force = true;
  }
  if (o._human) o._human.batch.list.push(o._human); // a skinned person hangs on its pelvis joint
  const v = o._veh;
  if (v) { // a vehicle (VehicleBatch): from far away nobody sees its doors, wheels and passengers move
    v.batch.list.push(v);
    if (v.far) { v.stale = true; return; }
    if (v.stale) { v.stale = false; force = true; }
  }
  if (o._batch && !o._lodHide) {
    o._batchF = frame;
    o._batch.mesh.setMatrixAt(o._batchId, o.matrixWorld);
  }
  const ch = o.children;
  for (let i = 0, n = ch.length; i < n; i++) walk(ch[i], o.matrixWorld, force);
}

/** Call once per frame before the first render; scene.matrixWorldAutoUpdate must be false. */
export function updateSceneMatrices(scene, camera = null) {
  frame++;
  for (const h of sceneHooks) h.begin();
  const ch = scene.children;
  for (let i = 0; i < ch.length; i++) walk(ch[i], null, false);
  for (const b of batches) b._finish();
  for (const h of sceneHooks) h.finish(camera);
}
