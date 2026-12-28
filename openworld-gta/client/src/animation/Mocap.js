// =====================================================================================
//  Mocap: recorded human motion retargeted to this rig (public/anims/mocap.bin, sources in
//  public/anims/CREDITS.txt). One Int16 track per frame, 34 channels:
//    0-2 pelvis position, 3-5 pelvis, 6-8 spine, 9-11 head, 12-14 left arm, 15 left elbow,
//    16-18 right arm, 19 right elbow, 20-22 left leg, 23 left knee, 24-26 right leg,
//    27 right knee, 28-30 left ankle, 31-33 right ankle (radians / metres x 3400)
//  sword clips have 39: 34-37 the blade in the right hand (quaternion), 38 left hand on the grip (0..1)
//  A recorded clip takes the place of the hand-keyed one with the same id and keeps its damage,
//  reach and hit data; until the file has arrived the keyed clips play.
// =====================================================================================
import { blowsOf } from "./MocapMoves";

const CH = 34, K = 1 / 3400;
export const mocap = { ready: false, clips: {} };

// four-frame Catmull-Rom weights: speed carries through every recorded frame, no corner at 30-40 Hz
let w0 = 0, w1 = 0, w2 = 0, w3 = 0, h = 0, i = 0, j = 0, l = 0;
const ch = (a, n) => (a[h + n] * w0 + a[i + n] * w1 + a[j + n] * w2 + a[l + n] * w3) * K;
const set3 = (d, a, n) => { d[0] = ch(a, n); d[1] = ch(a, n + 1); d[2] = ch(a, n + 2); };
const set1 = (d, a, n) => { d[0] = ch(a, n); d[1] = 0; d[2] = 0; };

/** Pose of a recorded clip at normalised time p. */
export function sampleDense(m, p, o) {
  const a = m.data, n = m.n, C = m.ch;
  let f, q, u;
  if (m.loop) {
    f = (((p % 1) + 1) % 1) * n;
    q = Math.floor(f); u = f - q; q %= n;
    h = (q + n - 1) % n; i = q; j = (q + 1) % n; l = (q + 2) % n;
  } else {
    f = Math.min(1, Math.max(0, p)) * (n - 1);
    q = Math.min(n - 2, Math.floor(f)); u = f - q;
    h = Math.max(0, q - 1); i = q; j = q + 1; l = Math.min(n - 1, q + 2);
  }
  const u2 = u * u, u3 = u2 * u;
  w0 = -0.5 * u3 + u2 - 0.5 * u; w1 = 1.5 * u3 - 2.5 * u2 + 1; w2 = -1.5 * u3 + 2 * u2 + 0.5 * u; w3 = 0.5 * u3 - 0.5 * u2;
  h = m.off + h * C; i = m.off + i * C; j = m.off + j * C; l = m.off + l * C;
  o.pelvisX = ch(a, 0); o.pelvisY = ch(a, 1); o.pelvisZ = ch(a, 2);
  set3(o.pelvis, a, 3); set3(o.spine, a, 6); set3(o.head, a, 9);
  set3(o.leftArm, a, 12); set1(o.lElbow, a, 15); set3(o.rightArm, a, 16); set1(o.rElbow, a, 19);
  set3(o.leftLeg, a, 20); set1(o.lKnee, a, 23); set3(o.rightLeg, a, 24); set1(o.rKnee, a, 27);
  set3(o.lAnkle, a, 28); set3(o.rAnkle, a, 31);
  o.footW = 1;
  if (C > CH) {
    const x = ch(a, 34), y = ch(a, 35), z = ch(a, 36), w = ch(a, 37), s = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
    o.bq[0] = x * s; o.bq[1] = y * s; o.bq[2] = z * s; o.bq[3] = w * s; o.bw = 1; o.g2 = ch(a, 38);
  } else o.bw = 0;
  return o;
}

export async function loadMocap(lib, edited = {}) {
  try {
    const res = await fetch(`${import.meta.env?.BASE_URL || "/"}anims/mocap.bin`);
    if (!res.ok) return;
    const buf = await res.arrayBuffer();
    const len = new DataView(buf).getUint32(0, true);
    const man = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
    const data = new Int16Array(buf, 4 + len);
    for (const [id, m] of Object.entries(man)) {
      const d = (mocap.clips[id] = { id, data, off: m.o, n: m.n, ch: m.c || CH, loop: !!m.l, duration: m.d, stride: m.s || 0 });
      if (edited[id]) continue; // the player's own edit from the animation studio wins
      const old = lib.clips[id];
      const c = { category: "action", mask: "full", name: id, keys: lib.clips.idle.keys, ...old, id, duration: m.d, loop: !!m.l };
      if (m.h) { c.hitTime = m.h; c.hits = blowsOf(c, m.hs || [m.h], m.lb, m.g); }
      if (m.s) c.stride = m.s; else delete c.stride;
      delete c.gait;
      c._spin = !!m.spin;
      // not enumerable: a clip copied by the studio falls back to its editable keys
      Object.defineProperty(c, "dense", { value: d, enumerable: false });
      lib.clips[id] = c;
    }
    const w = lib.clips.walk;
    for (const [id, kind] of [["loco", "stand"], ["loco_crouch", "crouch"]]) {
      lib.clips[id] = { id, name: id, category: "locomotion", mask: "full", duration: 1, loop: true, loco: kind, keys: w.keys };
    }
    mocap.ready = true;
  } catch (e) {
    console.warn("mocap not loaded, keyed animations stay", e);
  }
}
