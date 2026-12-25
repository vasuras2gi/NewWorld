import * as THREE from 'three';

// Analytic two-bone arm IK for the humanoid rig (shoulder -> elbow 0.285 m, elbow -> palm ~0.33 m).
// Targets and the pole are in the spine's local space (the shoulders are children of the spine).
const L1 = 0.285, L2 = 0.33;
const _u = new THREE.Vector3(), _w = new THREE.Vector3(), _e = new THREE.Vector3(), _E = new THREE.Vector3(), _f = new THREE.Vector3();
const _a = new THREE.Vector3(), _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const POLE_L = new THREE.Vector3(-0.45, -1, 0.2), POLE_R = new THREE.Vector3(0.45, -1, 0.2);

// returns { q (shoulder quaternion), flex (elbow rotation.x) } in the shared result objects
export const IKOut = { q: new THREE.Quaternion(), flex: 0, reach: 0 };

export function solveArm(rig, side, targetLocal, pole = null) {
  const arm = side < 0 ? rig.leftArm : rig.rightArm;
  const S = arm.position;
  _u.copy(targetLocal).sub(S);
  const dist = Math.max(0.06, _u.length());
  _u.divideScalar(dist);
  const d = Math.min(dist, L1 + L2 - 0.004);
  IKOut.reach = dist / (L1 + L2);
  const cosA = THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1);
  const A = Math.acos(cosA);
  const P = pole || (side < 0 ? POLE_L : POLE_R);
  _w.copy(P).addScaledVector(_u, -P.dot(_u));
  if (_w.lengthSq() < 1e-6) _w.set(0, -1, 0);
  _w.normalize();
  _e.copy(_u).multiplyScalar(Math.cos(A)).addScaledVector(_w, Math.sin(A)); // upper-arm direction
  _E.copy(S).addScaledVector(_e, L1);
  _f.copy(_u).multiplyScalar(d).add(S).sub(_E);
  _f.normalize();
  _a.crossVectors(_e, _f);
  if (_a.lengthSq() < 1e-8) _a.set(side < 0 ? -1 : 1, 0, 0);
  _a.normalize();
  _X.copy(_a);
  _Y.copy(_e).multiplyScalar(-1);
  _Z.crossVectors(_X, _Y);
  _m.makeBasis(_X, _Y, _Z);
  IKOut.q.setFromRotationMatrix(_m);
  IKOut.flex = Math.acos(THREE.MathUtils.clamp(_e.dot(_f), -1, 1));
  return IKOut;
}
