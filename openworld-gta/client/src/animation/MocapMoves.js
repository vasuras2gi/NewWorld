// =====================================================================================
//  MocapMoves: strikes and strings that exist only as recorded motion (public/anims/mocap.bin).
//  Each one starts as a copy of a similar keyed strike, so it works until the file has arrived;
//  the recording then brings its own length, hit times (`hits`) and striking limbs.
//  hits: one entry per blow -> [damage, knockback, zone, reaction]. Early blows of a string only
//  rock the enemy, the last one carries the weight.
// =====================================================================================
const HD = "impact_head_snap", SL = "impact_stagger_left", SR = "impact_stagger_right", GUT = "impact_gut_fold", BIG = "impact_heavy_launch";
const H = "head", T = "torso";
const jab = [18, 5, H, HD], cross = [24, 7, H, SL], hook = [26, 8, H, SR], body = [22, 6, T, GUT], last = [32, 13, H, SL], up = [34, 15, H, BIG];

const MOVES = {
  // ---- boxing strings
  bx_one_two: ["punch_cross", "One-Two", [jab, cross]],
  bx_cross_hook: ["punch_cross", "Cross-Hook", [cross, last]],
  bx_hook_cross: ["punch_hook", "Hook-Cross", [hook, last]],
  bx_jab_cross_hook: ["punch_hook", "Jab-Cross-Hook", [jab, cross, last]],
  bx_triple: ["punch_cross", "Triple Punch", [jab, cross, last]],
  bx_lrl: ["punch_hook", "Left-Right-Left", [jab, cross, last]],
  bx_body_flurry: ["bx_body_hook", "Body Flurry", [body, body, [34, 14, T, GUT]]],
  bx_power: ["punch_overhand", "Power Two", [cross, up]],
  bx_flurry: ["punch_overhand", "Four-Punch Flurry", [jab, jab, cross, up]],
  // ---- kung fu / street / karate strings
  kf_chain_punch: ["punch_jab", "Chain Punches", [jab, jab, last]],
  kf_chain_long: ["kf_tiger_claw", "Trap and Strike", [cross, last]],
  st_trio: ["punch_cross", "Street Trio", [jab, cross, last]],
  st_double_kick: ["kick_front", "Double Kick", [body, [36, 17, T, BIG]]],
  st_kick_lr: ["kick_roundhouse", "Left-Right Kicks", [body, [38, 18, H, BIG]]],
  kr_kick_punch: ["kick_front", "Kick and Punch", [body, last]],
  kr_kata_a: ["kr_gyaku", "Kata Strikes I", [cross, last]],
  kr_kata_b: ["kr_shuto", "Kata Strikes II", [cross, last]],
  // ---- single strikes
  mt_body_kick: ["mt_round_kick", "Body Kick", null, { damage: 46, knockback: 17, hitZone: T, impactClip: GUT, knockdown: false }],
  mt_knee_r: ["mt_clinch_knee", "Rear Knee", null, { damage: 46, knockback: 15 }],
  kick_lean_l: ["kick_side", "Leaning Side Kick", null, { damage: 50, knockback: 20 }],
  kick_low: ["kick_sweep", "Low Kick", null, { damage: 24, knockback: 7, hitZone: T, impactClip: SL, legs: true }],
  kick_low_l: ["kick_sweep", "Low Kick (left)", null, { damage: 24, knockback: 7, hitZone: T, impactClip: SR, legs: true }],
  kick_crescent: ["kr_mawashi", "Crescent Kick", null, { damage: 44, knockback: 16, impactClip: SL }],
  kick_front_l: ["kick_front", "Front Kick (left)", null, {}],
  kick_side_l: ["kick_side", "Side Kick (left)", null, {}],
  kick_round_l: ["kick_roundhouse", "Roundhouse (left)", null, {}],
  kick_high: ["kr_mawashi", "High Kick", null, {}],
  kick_high_l: ["kr_mawashi", "High Kick (left)", null, { impactClip: SR }],
  kick_jump_front: ["kick_jump", "Jumping Front Kick", null, { damage: 60, knockback: 25, knockdown: true }],
  // ---- acrobatics
  cap_au: ["kick_axe", "Cartwheel Kick", [[48, 20, H, BIG]], { knockdown: true }],
  cap_aerial: ["kick_axe", "Aerial", [[56, 24, H, BIG]], { knockdown: true }],
  cap_kick_au: ["kick_front", "Kick into Cartwheel", [body, [52, 24, H, BIG]], { knockdown: true }],
};

const SWAP = { leftArm: "rightArm", lElbow: "rElbow", leftLeg: "rightLeg", lKnee: "rKnee" };
for (const k of Object.keys(SWAP)) SWAP[SWAP[k]] = k;
function mirrored(src, id, name) {
  const flip = (p) => {
    const o = {};
    for (const [k, v] of Object.entries(p)) o[SWAP[k] || k] = Array.isArray(v) ? [v[0], -(v[1] || 0), -(v[2] || 0)] : k === "pelvisX" ? -v : v;
    return o;
  };
  return { ...src, id, name, keys: src.keys.map((k) => ({ ...k, pose: flip(k.pose) })) };
}

/** adds the moves to the clip table (before the recording is there: a renamed copy of the look-alike) */
export function addMocapMoves(clips) {
  if (!clips.impact_stagger_right && clips.impact_stagger_left) clips.impact_stagger_right = mirrored(clips.impact_stagger_left, "impact_stagger_right", "Stagger Right");
  for (const [id, [like, name, hits, more]] of Object.entries(MOVES)) {
    const src = clips[id] || clips[like];
    if (!src) continue;
    const c = { ...src, ...(more || {}), id, name, category: "combat", mask: "full" };
    if (hits) {
      const z = hits[hits.length - 1];
      c.blows = hits; c.damage = Math.max(...hits.map((h) => h[0])) * 1.1; c.knockback = z[1]; c.hitZone = z[2]; c.impactClip = z[3];
      if (!more?.knockdown) delete c.knockdown;
    }
    clips[id] = c;
  }
}

/** hit list of a recorded clip: when each blow lands, with which limb, and what it does */
export function blowsOf(clip, times, limbs) {
  return times.map((t, i) => {
    const b = clip.blows?.[Math.min(i, clip.blows.length - 1)];
    return b
      ? { t, limb: limbs?.[i], damage: b[0], knockback: b[1], hitZone: b[2], impactClip: b[3] }
      : { t, limb: limbs?.[i], damage: clip.damage, knockback: clip.knockback, hitZone: clip.hitZone, impactClip: clip.impactClip };
  });
}
