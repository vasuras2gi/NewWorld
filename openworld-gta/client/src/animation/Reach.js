// =====================================================================================
//  Reach: pulls a hand or foot onto a point in the world without losing the pose it is in.
//  The elbow / knee opens or closes to the right length, then the whole limb swings the
//  shortest way at the shoulder / hip, so the recorded shape of the blow stays.
// =====================================================================================
import * as THREE from "three";
import { highStrike } from "../engine/MeleeBalance";
const _t = new THREE.Vector3(), _e = new THREE.Vector3(), _v = new THREE.Vector3();
const _q = new THREE.Quaternion(), _i = new THREE.Quaternion();
const cl = (v, a, b) => (v < a ? a : v > b ? b : v);

/** where the limb's end is now, in the frame of the joint's parent, relative to the joint */
function tip(root, mid, l1, l2, o) {
  _v.set(0, -l2, 0).applyQuaternion(mid.quaternion); _v.y -= l1;
  return o.copy(_v).applyQuaternion(root.quaternion);
}

/** target in world space; l1 / l2 bone lengths; dir +1 elbow, -1 knee; w 0..1 */
export function reachTo(root, mid, target, l1, l2, dir, w) {
  if (w <= 0.01) return;
  root.parent.updateWorldMatrix(true, false);
  _t.copy(target); root.parent.worldToLocal(_t).sub(root.position);
  const len = _t.length();
  if (len < 0.05) return;
  const D = cl(len, Math.abs(l1 - l2) + 0.05, (l1 + l2) * 0.992);
  const flex = Math.PI - Math.acos(cl((l1 * l1 + l2 * l2 - D * D) / (2 * l1 * l2), -1, 1));
  mid.rotation.x += (dir * flex - mid.rotation.x) * w;
  tip(root, mid, l1, l2, _e).normalize(); _t.multiplyScalar(1 / len);
  _q.setFromUnitVectors(_e, _t);
  root.quaternion.premultiply(_i.identity().slerp(_q, w));
}

export const ARM = [0.285, 0.29], LEG = [0.39, 0.335];
const _p = new THREE.Vector3(), _o = new THREE.Vector3();
const sm = (u) => { u = cl(u, 0, 1); return u * u * (3 - 2 * u); };

/** a knee is thrown out of a clinch: both hands hold him behind the neck */
function clinch(r, foe, w) {
  foe.head.updateWorldMatrix(true, false);
  for (const s of [-1, 1]) {
    _p.set(-s * 0.09, 0.02, 0.05).applyMatrix4(foe.head.matrixWorld); // he faces us: his left is on our right
    const root = s < 0 ? r.leftArm : r.rightArm;
    root.updateWorldMatrix(true, false);
    const far = _o.setFromMatrixPosition(root.matrixWorld).distanceTo(_p) / (ARM[0] + ARM[1]);
    reachTo(root, s < 0 ? r.lElbow : r.rElbow, _p, ARM[0], ARM[1], 1, 0.85 * w * cl((1.5 - far) / 0.35, 0, 1));
  }
}

/** around the moment of a blow the striking hand / foot goes to the enemy's face, chest or shin */
export function strikeContact(r, foe, clip, t) {
  if (!foe || !foe.head || !clip.hits) return;
  for (let i = 0; i < clip.hits.length; i++) {
    const h = clip.hits[i], d = t - h.t * clip.duration;
    if (d < -0.15 || d > 0.14 || !h.limb) continue;
    // Let a missed swing carry on at head height instead of steering the fist down.
    if (foe.ducking && highStrike(h.hitZone, clip.id)) return;
    const left = h.limb[0] === "L", hand = h.limb[1] === "W";
    if (h.limb[1] === "K") { clinch(r, foe, sm(1 - Math.abs(d) / 0.15)); return; }
    if (!hand && h.limb[1] !== "A") return; // elbows land by distance alone
    const root = hand ? (left ? r.leftArm : r.rightArm) : left ? r.leftLeg : r.rightLeg;
    const mid = hand ? (left ? r.lElbow : r.rElbow) : left ? r.lKnee : r.rKnee;
    const j = clip.legs ? (left ? foe.rKnee : foe.lKnee) || foe.pelvis : h.hitZone === "head" ? foe.head : foe.spine;
    if (!j) return;
    j.updateWorldMatrix(true, false);
    _p.set(0, clip.legs ? 0.05 : h.hitZone === "head" ? 0.11 : 0.24, 0).applyMatrix4(j.matrixWorld);
    root.updateWorldMatrix(true, false);
    _o.setFromMatrixPosition(root.matrixWorld).sub(_p);
    const L = hand ? ARM : LEG, len = L[0] + L[1], dist = _o.length();
    _p.addScaledVector(_o, (hand ? 0.1 : 0.17) / Math.max(0.1, dist)); // stop at the skin
    const far = (dist - 0.1) / len;
    const w = (hand ? 0.85 : 0.6) * (d < 0 ? sm(1 + d / 0.15) : sm(1 - d / 0.14)) * cl((1.45 - far) / 0.3, 0, 1) * cl((far - 0.25) / 0.2, 0, 1);
    reachTo(root, mid, _p, L[0], L[1], hand ? 1 : -1, w);
    return;
  }
}
