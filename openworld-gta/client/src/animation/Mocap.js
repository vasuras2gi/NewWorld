// =====================================================================================
//  Mocap: recorded human motion retargeted to this rig (public/anims/mocap.bin, sources in
//  public/anims/CREDITS.txt). One Int16 track per frame, 34 channels:
//    0-2 pelvis position, 3-5 pelvis, 6-8 spine, 9-11 head, 12-14 left arm, 15 left elbow,
//    16-18 right arm, 19 right elbow, 20-22 left leg, 23 left knee, 24-26 right leg,
//    27 right knee, 28-30 left ankle, 31-33 right ankle (radians / metres x 3400)
//  A recorded clip takes the place of the hand-keyed one with the same id and keeps its damage,
//  reach and hit data; until the file has arrived the keyed clips play.
// =====================================================================================
const CH = 34, K = 1 / 3400;
export const mocap = { ready: false, clips: {} };

const set3 = (d, a, i, j, u) => {
  d[0] = (a[i] + (a[j] - a[i]) * u) * K;
  d[1] = (a[i + 1] + (a[j + 1] - a[i + 1]) * u) * K;
  d[2] = (a[i + 2] + (a[j + 2] - a[i + 2]) * u) * K;
};

/** Pose of a recorded clip at normalised time p. */
export function sampleDense(m, p, o) {
  const a = m.data;
  let f, i, j;
  if (m.loop) {
    f = (((p % 1) + 1) % 1) * m.n;
    i = Math.floor(f) % m.n; j = (i + 1) % m.n;
  } else {
    f = Math.min(1, Math.max(0, p)) * (m.n - 1);
    i = Math.min(m.n - 2, Math.floor(f)); j = i + 1;
  }
  const u = m.loop ? f - Math.floor(f) : f - i;
  i = m.off + i * CH; j = m.off + j * CH;
  o.pelvisX = (a[i] + (a[j] - a[i]) * u) * K;
  o.pelvisY = (a[i + 1] + (a[j + 1] - a[i + 1]) * u) * K;
  o.pelvisZ = (a[i + 2] + (a[j + 2] - a[i + 2]) * u) * K;
  set3(o.pelvis, a, i + 3, j + 3, u); set3(o.spine, a, i + 6, j + 6, u); set3(o.head, a, i + 9, j + 9, u);
  set3(o.leftArm, a, i + 12, j + 12, u); set3(o.rightArm, a, i + 16, j + 16, u);
  set3(o.leftLeg, a, i + 20, j + 20, u); set3(o.rightLeg, a, i + 24, j + 24, u);
  set3(o.lAnkle, a, i + 28, j + 28, u); set3(o.rAnkle, a, i + 31, j + 31, u);
  const h = (d, c) => { d[0] = (a[i + c] + (a[j + c] - a[i + c]) * u) * K; d[1] = 0; d[2] = 0; };
  h(o.lElbow, 15); h(o.rElbow, 19); h(o.lKnee, 23); h(o.rKnee, 27);
  o.footW = 1;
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
      const d = (mocap.clips[id] = { id, data, off: m.o, n: m.n, loop: !!m.l, duration: m.d, stride: m.s || 0 });
      if (edited[id]) continue; // the player's own edit from the animation studio wins
      const old = lib.clips[id];
      const c = { category: "action", mask: "full", name: id, keys: lib.clips.idle.keys, ...old, id, duration: m.d, loop: !!m.l };
      if (m.h) c.hitTime = m.h;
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
