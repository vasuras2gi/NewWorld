// =====================================================================================
//  clipEdit — an animation as the Anim Studio works on it: keys in seconds with whole poses.
//  toEdit() opens any clip of the game (recorded ones are thinned out to a handful of keys),
//  toClip() gives back what the game plays. The editable form travels inside the clip (clip.edit).
// =====================================================================================
import { BONE_LIST, CURVE_PRESETS, POSE_TEMPLATES } from "./AnimationClips";
import { flow } from "./ParkourClips";
import { groundPose } from "./PoseGround";

const ROOT = ["pelvisX", "pelvisY", "pelvisZ"], SIDES = [["leftArm", "rightArm"], ["lElbow", "rElbow"], ["leftLeg", "rightLeg"], ["lKnee", "rKnee"]];
const r3 = (v) => Math.round(v * 1000) / 1000, r2 = (v) => Math.round(v * 100) / 100, near = (a, b) => a - Math.PI * 2 * Math.round((a - b) / (Math.PI * 2));
export const LIMBS = [["", "Apne aap"], ["RW", "Seedha haath"], ["LW", "Ulta haath"], ["RA", "Seedha pair"], ["LA", "Ulta pair"]];

/** Every number a pose needs, copied. With `by`, turns are written the way that is nearest to that pose. */
export function full(p = {}, by = null) {
  const o = {};
  for (const k of ROOT) o[k] = r3(p[k] ?? (k === "pelvisY" ? 0.84 : 0));
  for (const b of BONE_LIST) o[b] = [0, 1, 2].map((i) => r3(by ? near(p[b]?.[i] || 0, by[b][i]) : p[b]?.[i] || 0));
  return o;
}
export function mirrored(p) {
  const o = full(p), flip = (v) => [v[0], -v[1], -v[2]];
  o.pelvisX = -o.pelvisX;
  for (const b of ["pelvis", "spine", "head"]) o[b] = flip(o[b]);
  for (const [a, b] of SIDES) [o[a], o[b]] = [flip(o[b]), flip(o[a])];
  return o;
}
/** Lowest foot on the floor, whether it floated or had sunk in. */
export function onFloor(p) {
  const o = full(p);
  o.pelvisY = 0.5; groundPose(o);
  return o.pelvisY > 0.5 ? o : full(p); // lying, rolling, upside down: as it was
}
const row = (p) => [...ROOT.map((k) => p[k] * 2.5), ...BONE_LIST.flatMap((b) => p[b])];

/** Few keys that still give the same movement: always keeps the frame that is furthest off. */
function thin(frames, limit) {
  const v = frames.map((f) => row(f.pose)), keep = new Set([0, frames.length - 1]);
  const worst = (a, b) => { let at = -1, most = 0; for (let i = a + 1; i < b; i++) { const u = (i - a) / (b - a); let d = 0; for (let k = 0; k < v[i].length; k++) d = Math.max(d, Math.abs(v[i][k] - v[a][k] - (v[b][k] - v[a][k]) * u)); if (d > most) { most = d; at = i; } } return [at, most]; };
  while (keep.size < limit) {
    const s = [...keep].sort((a, b) => a - b); let at = -1, most = 0.13;
    for (let i = 0; i < s.length - 1; i++) { const [k, d] = worst(s[i], s[i + 1]); if (d > most) { most = d; at = k; } }
    if (at < 0) break;
    keep.add(at);
  }
  return [...keep].sort((a, b) => a - b).map((i) => frames[i]);
}

/** sample(clip, 0..1) gives the pose the game would show. */
export function toEdit(c, sample) {
  const D = Math.max(0.1, c.duration || 0.5), meta = {
    id: c.id, name: c.name || c.id, category: c.category === "reaction" ? "impact" : c.category || "scene", mask: c.mask || "full", loop: !!c.loop, addJumpHop: !!c.addJumpHop,
    damage: c.damage || 0, knockback: c.knockback || 0, hitZone: c.hitZone || c.hits?.[0]?.hitZone || "torso", impactClip: c.impactClip || c.hits?.[0]?.impactClip || "impact_gut_fold", limb: c.hits?.[0]?.limb || "",
  };
  if (c.edit?.keys?.length > 1) return { ...meta, ...structuredClone(c.edit) };
  let keys, smooth = false;
  if (c.dense || c.keys.length > 14) {
    const n = Math.max(8, Math.round(D * 30)), frames = [];
    for (let i = 0; i <= n; i++) frames.push({ s: (D * i) / n, pose: full(sample(c, i / n), frames[i - 1]?.pose) });
    keys = thin(frames, Math.min(40, 8 + Math.round(D * 7))); smooth = true;
  } else { keys = c.keys.map((k) => ({ s: k.t * D, pose: full(k.pose), curve: k.curve })); smooth = !!c.loop && !c.keys[0].curve; }
  keys = keys.map((k) => ({ s: r3(k.s), pose: k.pose, curve: k.curve || [...CURVE_PRESETS.smooth.pts] }));
  if (D - keys[keys.length - 1].s > 0.02) keys.push({ ...structuredClone(keys[c.loop ? 0 : keys.length - 1]), s: r3(D) });
  keys[0].s = 0;
  const hits = meta.category === "combat" ? (c.hits?.length ? c.hits.map((h) => h.t) : [c.hitTime ?? 0.42]).map((t) => r2(t * D)) : [];
  return { ...meta, smooth, hits, keys };
}

export const length = (E) => E.keys[E.keys.length - 1].s;

export function toClip(E) {
  const D = length(E), even = E.keys.map((k) => ({ t: k.s / D, pose: k.pose }));
  let keys;
  if (E.loop && E.keys.length > 2 && E.smooth) keys = even; // the game flows through a cycle by itself
  else if (E.smooth && E.keys.length > 2) keys = flow(E.keys.map((k) => [k.s, k.pose]), Math.max(8, Math.round(D * (D < 2 ? 40 : 20)))).map(([t, p]) => ({ t: t / D, curve: CURVE_PRESETS.linear.pts, pose: full(p) }));
  else keys = even.map((k, i) => ({ ...k, curve: E.keys[i].curve }));
  const c = { id: E.id, name: E.name, category: E.category, mask: E.mask, duration: D, loop: E.loop, addJumpHop: E.addJumpHop, keys, edit: { keys: E.keys, smooth: E.smooth, hits: E.hits } };
  if (E.category === "combat") {
    const n = E.hits.length || 1, at = E.hits.length ? E.hits : [D * 0.45];
    Object.assign(c, { damage: E.damage, knockback: E.knockback, hitZone: E.hitZone, impactClip: E.impactClip, hitTime: at[0] / D, ragdollDelay: 0.22 });
    if (n > 1 || E.limb) c.hits = at.map((s, i) => ({ t: s / D, limb: E.limb, hitZone: E.hitZone, impactClip: E.impactClip, damage: Math.round(E.damage / Math.sqrt(n)), knockback: i === n - 1 ? E.knockback : Math.min(5, E.knockback * 0.4) }));
  } else if (E.category === "scene" || E.category === "gesture") Object.assign(c, { damage: 0, fadeIn: Math.min(0.2, D * 0.2), fadeOutDur: Math.min(0.3, D * 0.25) });
  else c.damage = 0;
  return structuredClone(c);
}

/** The key at this moment, made there if there is none yet. */
export function keyAt(E, s, poseNow) {
  let i = E.keys.findIndex((k) => Math.abs(k.s - s) < 0.012);
  if (i < 0) { i = E.keys.findIndex((k) => k.s > s); if (i < 0) i = E.keys.length; E.keys.splice(i, 0, { s: r3(s), pose: full(poseNow), curve: [...CURVE_PRESETS.smooth.pts] }); }
  return i;
}
/** A cycle ends the way it begins. `from` is the key that was just changed. */
export function closeLoop(E, from = 0) {
  if (!E.loop) return;
  const n = E.keys.length - 1;
  if (from === n) E.keys[0].pose = structuredClone(E.keys[n].pose); else E.keys[n].pose = structuredClone(E.keys[0].pose);
}
/** Moves key i to second s. The last one takes the length of the animation with it. */
export function moveKey(E, i, s) {
  if (i === 0) return;
  const lo = E.keys[i - 1].s + 0.03, hi = E.keys[i + 1] ? E.keys[i + 1].s - 0.03 : 12;
  E.keys[i].s = r2(Math.max(lo, Math.min(hi, s)));
  if (E.keys[i].s < lo) E.keys[i].s = r3(lo);
  E.hits = E.hits.map((h) => Math.min(h, r2(length(E) - 0.02)));
}
export function stretch(E, D) { const k = Math.max(0.15, Math.min(12, D)) / length(E); E.keys.forEach((q) => { q.s = r3(q.s * k); }); E.hits = E.hits.map((h) => r2(h * k)); }

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24) || "clip";
export const newId = (name) => `custom_${slug(name)}_${Date.now().toString(36).slice(-5)}`;
export function blank(kind, name) {
  const stand = full(POSE_TEMPLATES[kind === "combat" ? "guard" : "neutral"].pose), key = (s, pose = stand) => ({ s, pose: structuredClone(pose), curve: [...CURVE_PRESETS.smooth.pts] });
  const D = kind === "combat" ? 0.6 : kind === "impact" ? 0.8 : 2;
  return { id: newId(name), name, category: kind, mask: "full", loop: false, addJumpHop: false, smooth: true, damage: kind === "combat" ? 30 : 0, knockback: 6, hitZone: "head", impactClip: "impact_head_snap", limb: kind === "combat" ? "RW" : "", hits: kind === "combat" ? [0.27] : [], keys: [key(0), key(D)] };
}
