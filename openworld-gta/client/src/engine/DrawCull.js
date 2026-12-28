// =====================================================================================
//  DrawCull: what does not need a draw call at all.
//
//  A draw call costs the processor the same whether it paints a tower or the magazine of a pistol 40 m away. While the
//  main picture is drawn, anything smaller than a few pixels is skipped (three's own visibility test is replaced by one
//  that also knows the size on screen), and whole chunks behind the camera are not even walked through.
// =====================================================================================
import * as THREE from "three";

const S = { on: false, eye: new THREE.Vector3(), k: 0 };
const _s = new THREE.Sphere(), _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _b = new THREE.Box3(), _t = new THREE.Box3();

/** World bounds of an object that never moves again: the visibility test does not have to work them out every frame. */
export function freezeBounds(o) {
  const own = o.isInstancedMesh, src = own ? o : o.geometry;
  if (!src.boundingSphere) src.computeBoundingSphere();
  if (src.boundingSphere.radius >= 0) o._ws = src.boundingSphere.clone().applyMatrix4(o.matrixWorld);
}

THREE.Frustum.prototype.intersectsObject = function (o) {
  if (o.isInstancedMesh && o.count === 0) return false; // three would still set up the whole draw
  let s = o._ws;
  if (!s) {
    s = _s;
    if (o.boundingSphere !== undefined) {
      if (o.boundingSphere === null) o.computeBoundingSphere();
      s.copy(o.boundingSphere);
    } else {
      const g = o.geometry;
      if (g.boundingSphere === null) g.computeBoundingSphere();
      s.copy(g.boundingSphere);
    }
    s.applyMatrix4(o.matrixWorld);
  }
  if (S.on && s.radius * s.radius < S.k * s.center.distanceToSquared(S.eye)) return false;
  return this.intersectsSphere(s);
};

/** px: the radius on screen (in pixels of the picture) below which an object is left out. */
export function beginCull(camera, height, px) {
  const l = (px * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5)) / ((camera.zoom || 1) * Math.max(1, height));
  S.k = l * l;
  S.eye.setFromMatrixPosition(camera.matrixWorld);
  S.on = true;
}
export function endCull() { S.on = false; }

/** Bounds of a finished chunk, for cullGroups. */
export function groupBounds(group) {
  _b.makeEmpty();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.isInstancedMesh ? o : o.geometry;
    if (!src.boundingSphere) src.computeBoundingSphere();
    const r = src.boundingSphere;
    if (r.radius >= 0) _b.union(r.clone().applyMatrix4(o.matrixWorld).getBoundingBox(_t));
  });
  group.userData.bounds = _b.isEmpty() ? null : _b.getBoundingSphere(new THREE.Sphere());
}

const hidden = [];
/** Hides the chunks that are neither in view nor able to throw a shadow into it (light: the frustum of the shadow map). showGroups() undoes it. */
export function cullGroups(groups, camera, at, keep, light) {
  _f.setFromProjectionMatrix(_m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const g of groups) {
    const s = g.userData.bounds;
    if (!s || !g.visible) continue;
    if (s.center.distanceTo(at) - s.radius < keep || _f.intersectsSphere(s) || light.intersectsSphere(s)) continue;
    g.visible = false;
    hidden.push(g);
  }
}
export function showGroups() {
  for (const g of hidden) g.visible = true;
  hidden.length = 0;
}

/** A pool of particles draws only up to its last living one, and nothing at all when none is alive. */
export function drawLive(mesh, list) {
  let n = list.length;
  while (n > 0 && !list[n - 1].active) n--;
  mesh.count = Math.max(1, Math.min(n, mesh.instanceMatrix.count));
  mesh.visible = n > 0;
}
