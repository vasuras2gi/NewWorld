import { Euler, Matrix4, Vector3 } from "three";

// How hands close around a gun, in the gun's own axes (x right, y up, z back), measured from the grip point of the model
// (WeaponDefs info.R / info.L). rot = the hand's frame: -y runs along the fingers, -z to the thumb, the palm faces -x on
// the right hand and +x on the left one. wrist = where the wrist sits from the grip point. curl = how far the fingers close.
const basis = (x, y, z) => new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
const turned = (m, x, y, z) => new Matrix4().makeRotationFromEuler(new Euler(x, y, z)).multiply(m);
const PISTOL = basis([1, 0, 0], [0, -0.2, 0.98], [0, -0.98, -0.2]);
/** Palm up under the fore-end, the fingers cross to the far side by the angle a. */
const under = (a) => basis([0, 1, 0], [-Math.sin(a), 0, Math.cos(a)], [Math.cos(a), 0, Math.sin(a)]);

export const HANDS = {
  R: { rot: PISTOL, wrist: [0.024, -0.040, 0.084], curl: 0.86 },
  L: { rot: turned(under(1.0), 0, 0, -0.35), wrist: [-0.072, -0.018, 0.045], curl: 0.75 }, // under a rifle's fore-end
  V: { rot: PISTOL, wrist: [-0.024, -0.040, 0.084], curl: 0.86 }, // a second pistol grip
  P: { rot: turned(PISTOL, 0, -0.35, 0), wrist: [-0.052, -0.044, 0.070], curl: 0.8 }, // over the other hand on a pistol
};
export const leftKind = (info) => (info.twoHandPistol ? "P" : info.gripL || "L");
export const leftGrip = (info) => HANDS[leftKind(info)];
