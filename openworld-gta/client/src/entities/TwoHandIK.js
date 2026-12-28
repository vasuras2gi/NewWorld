import * as THREE from "three";

// Analytic two-bone IK: plants the LEFT hand on the sword grip (behind the right hand)
// so blade work reads as a proper two-handed hold. Call after animation, before render.
const _T = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _down = new THREE.Vector3(0, -1, 0);
const _ax = new THREE.Vector3(1, 0, 0);
const L1 = 0.285;
const L2 = 0.29;

export function twoHandIK(rig, weaponObj, weight = 1, gripZ = 0.14) {
  const arm = rig.leftArm;
  const elbow = rig.lElbow;
  if (!arm || !elbow || !weaponObj || weight <= 0.01) return;
  arm.parent.updateWorldMatrix(true, false);
  weaponObj.updateWorldMatrix(true, false);
  _T.set(0, 0, gripZ);
  weaponObj.localToWorld(_T);
  arm.parent.worldToLocal(_T);
  _d.copy(_T).sub(arm.position);
  let dist = _d.length();
  if (dist < 0.05) return;
  const maxReach = (L1 + L2) * 0.985;
  const minReach = Math.abs(L1 - L2) + 0.04;
  dist = Math.min(maxReach, Math.max(minReach, dist));
  _d.normalize();
  const cosA = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist);
  const alpha = Math.acos(THREE.MathUtils.clamp(cosA, -1, 1));
  const cosB = (L1 * L1 + L2 * L2 - dist * dist) / (2 * L1 * L2);
  const beta = Math.acos(THREE.MathUtils.clamp(cosB, -1, 1));
  // aim the upper arm at the target, then swing it back by alpha so the elbow bulges rearward
  _q1.setFromUnitVectors(_down, _d);
  _q2.setFromAxisAngle(_ax, -alpha);
  _qs.copy(_q1).multiply(_q2);
  const ex = Math.PI - beta;
  if (weight >= 0.99) {
    arm.quaternion.copy(_qs);
    elbow.rotation.set(ex, 0, 0);
  } else {
    arm.quaternion.slerp(_qs, weight);
    elbow.rotation.x += (ex - elbow.rotation.x) * weight;
  }
}

const _h = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _pq = new THREE.Quaternion();

/** The point of a blade `len` long never goes into the ground: it is turned up, and out to the side (right) when it hangs straight down. */
export function bladeOffGround(socket, len, groundY, heading) {
  socket.updateWorldMatrix(true, false);
  const m = socket.matrixWorld.elements;
  _h.set(m[12], m[13], m[14]);
  _b.set(-m[8], -m[9], -m[10]).normalize();
  const low = Math.max(-0.98, -(_h.y - groundY - 0.05) / len);
  if (_b.y >= low || low > 0.6) return;
  const out = Math.min(1, (low - _b.y) * 2.5);
  _n.set(_b.x + Math.cos(heading) * out, 0, _b.z - Math.sin(heading) * out).normalize().multiplyScalar(Math.sqrt(1 - low * low));
  _n.y = low;
  _q1.setFromUnitVectors(_b, _n);
  socket.parent.getWorldQuaternion(_pq);
  _q2.copy(_pq).multiply(socket.quaternion).premultiply(_q1);
  socket.quaternion.copy(_pq.invert()).multiply(_q2);
}
