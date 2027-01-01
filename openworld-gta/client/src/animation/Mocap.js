// =====================================================================================
//  Mocap: recorded human motion retargeted to this rig (public/anims/mocap.bin, sources in
//  public/anims/CREDITS.txt). One Int16 track per frame, 34 channels:
//    0-2 pelvis position, 3-5 pelvis, 6-8 spine, 9-11 head, 12-14 left arm, 15 left elbow,
//    16-18 right arm, 19 right elbow, 20-22 left leg, 23 left knee, 24-26 right leg,
//    27 right knee, 28-30 left ankle, 31-33 right ankle (radians / metres x 3400)
//  sword clips have 39: 34-37 the blade in the right hand (quaternion), 38 left hand on the grip (0..1)
//  recorded fights (k: 1) have 48: 34-39 how far the collar bones carry the shoulders (metres, left xyz, right xyz),
//    40-42 left wrist (roll of the forearm, bend toward the palm, sideways), 43-45 right wrist, 46 / 47 fists (0 open .. 1)
//    and with a sword 53: the five blade channels after those
//    their manifest also tells: r = the way the hips travel (cm forward / to the right, at even steps of the clip; the game
//    moves the body by it so planted feet stay planted), f = when the next move may begin, e: 1 = it ends with the other foot
//    in front, hop: 1 = he is off the ground when it lands. Each has a mirror twin "id~m" for a man who stands the other way round.
//  A recorded clip takes the place of the hand-keyed one with the same id and keeps its damage,
//  reach and hit data; until the file has arrived the keyed clips play.
// =====================================================================================
import { blowsOf, mirrored } from "./MocapMoves";

const CH = 34, HX = 14, K = 1 / 3400;
export const mocap = { ready: false, clips: {} };

// four-frame Catmull-Rom weights: speed carries through every recorded frame, no corner at 30-40 Hz
let w0 = 0, w1 = 0, w2 = 0, w3 = 0, h = 0, i = 0, j = 0, l = 0;
const ch = (a, n) => (a[h + n] * w0 + a[i + n] * w1 + a[j + n] * w2 + a[l + n] * w3) * K;
const set3 = (d, a, n) => { d[0] = ch(a, n); d[1] = ch(a, n + 1); d[2] = ch(a, n + 2); };
const set1 = (d, a, n) => { d[0] = ch(a, n); d[1] = 0; d[2] = 0; };

/** Pose of a recorded clip at normalised time p. */
export function sampleDense(m, p, o) {
  const a = m.data, n = m.n, C = m.ch, B = m.hands ? CH + HX : CH;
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
  if (m.hands) { for (let c = 0; c < HX; c++) o.hx[c] = ch(a, CH + c); o.hw = 1; } else o.hw = 0;
  if (C > B) {
    const x = ch(a, B), y = ch(a, B + 1), z = ch(a, B + 2), w = ch(a, B + 3), s = 1 / (Math.sqrt(x * x + y * y + z * z + w * w) || 1);
    o.bq[0] = x * s; o.bq[1] = y * s; o.bq[2] = z * s; o.bq[3] = w * s; o.bw = 1; o.g2 = ch(a, B + 4);
  } else o.bw = 0;
  if (m.mir) flip(o);
  return o;
}

/** the same pose seen in a mirror: left and right change places */
const MID = ["pelvis", "spine", "head"], PAIR = [["leftArm", "rightArm"], ["lElbow", "rElbow"], ["leftLeg", "rightLeg"], ["lKnee", "rKnee"], ["lAnkle", "rAnkle"]];
function flip(o) {
  o.pelvisX = -o.pelvisX;
  for (const k of MID) { const r = o[k]; r[1] = -r[1]; r[2] = -r[2]; }
  for (const [a, b] of PAIR) {
    const l = o[a], r = o[b], x = l[0], y = l[1], z = l[2];
    l[0] = r[0]; l[1] = -r[1]; l[2] = -r[2]; r[0] = x; r[1] = -y; r[2] = -z;
  }
  if (!o.hw) return;
  const v = o.hx;
  for (const [a, b, sg] of HAND) { const x = v[a]; v[a] = sg * v[b]; v[b] = sg * x; }
}
const HAND = [[0, 3, -1], [1, 4, 1], [2, 5, 1], [6, 9, -1], [7, 10, -1], [8, 11, 1], [12, 13, 1]];

/** how far a recorded move has carried the body at time p (0..1): out[0] metres forward, out[1] to the right */
export function rootAt(clip, p, out) {
  const r = clip.root;
  if (!r) { out[0] = out[1] = 0; return out; }
  const n = r.z.length - 1, f = Math.min(1, Math.max(0, p)) * n, q = Math.min(n - 1, Math.floor(f)), u = f - q;
  out[0] = r.z[q] + (r.z[q + 1] - r.z[q]) * u; out[1] = r.x[q] + (r.x[q + 1] - r.x[q]) * u;
  return out;
}

const OTHER = { L: "R", R: "L" }, TURN = { impact_stagger_left: "impact_stagger_right", impact_stagger_right: "impact_stagger_left" };
function twinOf(c, d) {
  const t = { ...c, twin: true };
  if (c.hits) t.hits = c.hits.map((h) => ({ ...h, limb: h.limb && h.limb !== "BL" ? (OTHER[h.limb[0]] || h.limb[0]) + h.limb.slice(1) : h.limb, impactClip: TURN[h.impactClip] || h.impactClip }));
  if (c.root) t.root = { z: c.root.z, x: c.root.x.map((v) => -v) };
  Object.defineProperty(t, "dense", { value: { ...d, mir: true }, enumerable: false });
  return t;
}

const ALIAS = {
  kick_sweep: "kf_sweep", mt_elbow: "mt_elbow_h", mt_spin_elbow: "mt_elbow_spin", kf_chain_punch: "kf_chain", kf_chain_long: "kf_chain", kf_tiger_claw: "kf_tiger", kf_dragon_palm: "kf_palm2",
  st_kick_lr: "st_double_kick", kick_lean_l: "kick_side", kick_low_l: "kick_low", kick_side_l: "tk_side", cap_kick_au: "cap_au", cp_cabecada: "cp_galopante", ginga: "idle_capoeira",
};

export async function loadMocap(lib, edited = {}) {
  try {
    const res = await fetch(`${import.meta.env?.BASE_URL || "/"}anims/mocap.bin`);
    if (!res.ok) return;
    const buf = await res.arrayBuffer();
    const len = new DataView(buf).getUint32(0, true);
    const man = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
    const data = new Int16Array(buf, 4 + len);
    for (const [id, m] of Object.entries(man)) {
      const d = (mocap.clips[id] = { id, data, off: m.o, n: m.n, ch: m.c || CH, hands: !!m.k, loop: !!m.l, duration: m.d, stride: m.s || 0 });
      if (edited[id]) continue; // the player's own edit from the animation studio wins
      const old = lib.clips[id];
      if (old?.authored) { // drawn on purpose: stays, with a mirror twin for the other stance
        Object.defineProperty(lib.clips, id + "~m", { value: mirrored(old, id, old.name), enumerable: false, configurable: true });
        continue;
      }
      const c = { category: "action", mask: "full", name: id, keys: lib.clips.idle.keys, ...old, id, duration: m.d, loop: !!m.l };
      if (m.h) { c.hitTime = m.h; c.hits = blowsOf(c, m.hs || [m.h], m.lb, m.g); }
      if (m.s) c.stride = m.s; else delete c.stride;
      delete c.gait;
      c._spin = !!m.spin;
      if (m.k) { c.mask = "full"; delete c.fadeIn; delete c.fadeOutDur; }
      if (m.r) c.root = { z: m.r[0].map((v) => v / 100), x: m.r[1].map((v) => v / 100) };
      if (m.f) c.free = m.f;
      if (m.e) c.swap = true;
      if (m.hop) c.hop = true;
      // not enumerable: a clip copied by the studio falls back to its editable keys
      Object.defineProperty(c, "dense", { value: d, enumerable: false });
      lib.clips[id] = c;
      if (m.k && !(m.c > CH + HX)) Object.defineProperty(lib.clips, id + "~m", { value: twinOf(c, d), enumerable: false, configurable: true });
    }
    // drawn moves that have a recorded brother: everything that still asks for them gets the recording
    for (const [a, b] of Object.entries(ALIAS)) {
      if (edited[a] || !lib.clips[b]?.dense) continue;
      lib.clips[a] = lib.clips[b];
      Object.defineProperty(lib.clips, a + "~m", { value: lib.clips[b + "~m"], enumerable: false, configurable: true });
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
