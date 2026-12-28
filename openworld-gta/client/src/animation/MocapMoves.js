// =====================================================================================
//  MocapMoves: every strike that comes from public/anims/mocap.bin and what it does.
//  Each one starts as a copy of a similar keyed strike, so it works until the file has arrived;
//  the file then brings its own length, hit times (`hits`), striking limbs and reach.
//  hits: one entry per blow -> [damage, knockback, zone, reaction]. Early blows of a string only
//  rock the enemy, the last one carries the weight. KO: it takes him off his feet.
// =====================================================================================
const HD = "impact_head_snap", SL = "impact_stagger_left", SR = "impact_stagger_right", GUT = "impact_gut_fold", BIG = "impact_heavy_launch";
const H = "head", T = "torso";
const jab = [18, 5, H, HD], cross = [24, 7, H, SL], hook = [26, 8, H, SR], body = [22, 6, T, GUT], last = [32, 13, H, SL], up = [34, 15, H, BIG];
const crossR = [24, 7, H, SR], thud = [34, 14, T, GUT], elbow = [32, 9, H, SL], elbowR = [32, 9, H, SR], knee = [30, 7, T, GUT], kickT = [40, 17, T, GUT], kickH = [44, 18, H, BIG];
const KO = { knockdown: true }, LEGS = { legs: true };
// blade
const cutR = [44, 11, T, SL], cutL = [44, 11, T, SR], stab = [52, 13, T, GUT], quick = [30, 6, T, HD], split = [84, 28, H, BIG], lift = [58, 24, T, BIG], wide = [60, 22, T, BIG];
const hewR = [74, 22, T, SL], hewL = [74, 22, T, SR], crush = [110, 36, H, BIG];
const BLADE = { reach: 3.4, arc: -0.1, ragdollDelay: 0.14 }, GREAT = { reach: 3.7, arc: -0.2, ragdollDelay: 0.12 }, ROUND = { arc: -1 };

const MOVES = {
  // ---- boxing
  bx_one_two: ["punch_cross", "One-Two", [jab, cross]],
  bx_cross_hook: ["punch_cross", "Cross-Hook", [cross, last]],
  bx_hook_cross: ["punch_hook", "Hook-Cross", [hook, last]],
  bx_jab_cross_hook: ["punch_hook", "Jab-Cross-Hook", [jab, cross, last]],
  bx_triple: ["punch_cross", "Triple Punch", [jab, cross, last]],
  bx_lrl: ["punch_hook", "Left-Right-Left", [jab, cross, last]],
  bx_body_flurry: ["bx_body_hook", "Body Flurry", [body, body, thud]],
  bx_power: ["punch_overhand", "Power Two", [cross, up]],
  bx_flurry: ["punch_overhand", "Four-Punch Flurry", [jab, jab, cross, up]],
  bx_dempsey: ["punch_hook", "Dempsey Roll", [crossR, hook, crossR, up]],
  bx_upper2: ["punch_uppercut", "Double Uppercut", [body, up]],
  bx_slip: ["punch_overhand", "Slip Counter", [[42, 15, H, SL]]],
  bx_gazelle: ["punch_hook", "Gazelle Punch", [[50, 20, H, BIG]], KO],
  bx_shovel: ["bx_body_hook", "Body-Head Hooks", [body, last]],
  bx_bolo: ["punch_uppercut", "Bolo Punch", [[52, 20, H, BIG]], KO],
  // ---- kung fu
  kf_jab: ["punch_jab", "Straight Lead", [[22, 7, H, HD]]],
  kf_chain: ["punch_jab", "Chain Punches", [jab, jab, jab, last]],
  kf_bow: ["punch_cross", "Bow Stance Punch", [[36, 13, T, GUT]]],
  kf_palm2: ["kf_dragon_palm", "Dragon Palms", [[52, 30, T, BIG]]],
  kf_tiger: ["kf_tiger_claw", "Tiger Claws", [cross, [32, 11, H, SR]]],
  kf_snake: ["punch_jab", "Snake Strikes", [jab, jab, thud]],
  kf_windmill: ["punch_hammer", "Windmill Fists", [cross, up]],
  kf_spinfist: ["punch_backfist", "Spinning Backfist", [[44, 16, H, SR]], ROUND],
  kf_crane: ["kick_front", "Crane Kick", [[48, 20, H, BIG]]],
  kf_front: ["kick_front", "Snap Kick", [kickT]],
  kf_side: ["kick_side", "Side Kick", [[46, 22, T, GUT]]],
  kf_iron: ["elbow_smash", "Iron Elbow", [[42, 18, T, GUT]]],
  kf_rise: ["punch_uppercut", "Rising Dragon", [[48, 18, H, BIG]]],
  kf_sweep: ["kick_sweep", "Iron Broom Sweep", [[32, 14, T, BIG]], { ...KO, ...LEGS }],
  kf_fly: ["kick_jump", "Flying Side Kick", [[64, 28, T, BIG]], KO],
  // ---- muay thai
  mt_12: ["punch_cross", "Jab-Cross", [jab, cross]],
  mt_elbow_h: ["mt_elbow", "Horizontal Elbow", [[38, 11, H, SL]]],
  mt_elbow_lr: ["mt_elbow", "Double Elbow", [elbowR, elbow]],
  mt_elbow_up: ["mt_elbow", "Uppercut Elbow", [[42, 14, H, BIG]]],
  mt_elbow_12: ["mt_elbow", "Diving Elbow", [[56, 18, H, BIG]], KO],
  mt_elbow_spin: ["mt_spin_elbow", "Spinning Elbow", [[52, 20, H, SR]], ROUND],
  mt_knees: ["mt_clinch_knee", "Clinch Knees", [knee, knee, thud]],
  mt_low: ["kick_sweep", "Low Kick", [[28, 8, T, SL]], LEGS],
  mt_switch: ["mt_round_kick", "Switch Kick", [[48, 19, H, SR]]],
  mt_dutch: ["punch_hook", "Hook + Low Kick", [hook, [30, 9, T, SL]]],
  mt_fly_knee: ["knee_flying", "Flying Knee", [[62, 24, H, BIG]], KO],
  mt_body_kick: ["mt_round_kick", "Body Kick", null, { damage: 46, knockback: 17, hitZone: T, impactClip: GUT, knockdown: false }],
  mt_knee_r: ["mt_clinch_knee", "Rear Knee", null, { damage: 46, knockback: 15 }],
  // ---- karate
  kr_jab: ["punch_jab", "Kizami-zuki", [[24, 8, H, HD]]],
  kr_sanbon: ["punch_cross", "Sanbon-zuki", [jab, cross, thud]],
  kr_ageuke: ["kr_gyaku", "Rising Block, Reverse Punch", [[42, 15, T, GUT]]],
  kr_shuto2: ["kr_shuto", "Double Knife Hand", [cross, last]],
  kr_tetsui: ["punch_hammer", "Hammer Fist", [[48, 15, H, BIG]]],
  kr_gedan: ["kr_gyaku", "Low Block, Low Punch", [[40, 15, T, GUT]]],
  kr_ura: ["punch_uppercut", "Ura-zuki Uppercut", [[42, 15, H, BIG]]],
  kr_nidan: ["kick_front", "Double Flying Kick", [body, [56, 24, H, BIG]], KO],
  kr_yoko: ["kick_side", "Yoko Geri", [[48, 22, T, GUT]]],
  kr_kick_punch: ["kick_front", "Kick and Punch", [body, last]],
  kr_kata_a: ["kr_gyaku", "Kata Strikes I", [cross, last]],
  kr_kata_b: ["kr_shuto", "Kata Strikes II", [cross, last]],
  // ---- taekwondo
  tk_front: ["kick_front", "Ap Chagi", [[40, 14, H, HD]]],
  tk_double: ["kick_roundhouse", "Double Roundhouse", [body, kickH]],
  tk_triple: ["kick_side", "Triple Side Kick", [[20, 5, T, GUT], [24, 6, T, GUT], kickH]],
  tk_side: ["kick_side", "Yeop Chagi", [[48, 23, T, GUT]]],
  tk_axe: ["kick_axe", "Axe Kick", [[50, 15, H, BIG]]],
  tk_spin_hook: ["kr_ushiro", "Spinning Hook Kick", [[58, 24, H, BIG]], { ...KO, ...ROUND }],
  tk_back: ["kr_ushiro", "Back Kick", [[54, 26, T, BIG]], ROUND],
  tk_540: ["kick_spin", "540 Tornado Kick", [[66, 26, H, BIG]], { ...KO, ...ROUND }],
  tk_fly: ["kick_jump", "Flying Side Kick", [[64, 28, H, BIG]], KO],
  tk_punch: ["punch_cross", "Body Punch", [[32, 11, T, GUT]]],
  // ---- capoeira
  cp_armada: ["kr_ushiro", "Armada", [[46, 18, H, SR]], ROUND],
  cp_compasso: ["kr_ushiro", "Meia Lua de Compasso", [[56, 22, H, BIG]], { ...KO, ...ROUND }],
  cp_queixada: ["kr_mawashi", "Queixada", [[40, 14, H, SR]]],
  cp_martelo: ["kick_roundhouse", "Martelo", [[44, 17, H, SL]]],
  cp_bencao: ["kick_push", "Bencao", [kickT]],
  cp_rasteira: ["kick_sweep", "Rasteira", [[30, 13, T, BIG]], { ...KO, ...LEGS }],
  cp_cabecada: ["elbow_smash", "Cabecada", [[38, 17, T, GUT]]],
  cp_galopante: ["palm_strike", "Galopante", [[32, 11, H, SL]]],
  cap_au: ["kick_axe", "Cartwheel Kick", [[48, 20, H, BIG]], KO],
  cap_aerial: ["kick_axe", "Aerial", [[56, 24, H, BIG]], KO],
  cap_kick_au: ["kick_front", "Kick into Cartwheel", [body, [52, 24, H, BIG]], KO],
  // ---- krav maga
  km_burst: ["punch_cross", "Retzev Burst", [jab, cross, jab, last]],
  km_palm: ["palm_strike", "Palm Heel", [[38, 14, H, BIG]]],
  km_hammer: ["punch_hammer", "Hammer Fists", [cross, last]],
  km_elbows: ["elbow_smash", "Elbow Combo", [elbow, [36, 12, H, BIG]]],
  km_grab_knee: ["knee_strike", "Grab and Knee", [knee, [40, 15, T, GUT]]],
  km_groin: ["kick_front", "Groin Kick", [[34, 8, T, GUT]]],
  km_headbutt: ["elbow_smash", "Headbutt", [[42, 15, H, HD]]],
  km_stomp: ["kick_side", "Knee Stomp", [[34, 9, T, SR]], LEGS],
  km_shove: ["kick_push", "Defensive Kick", [[42, 30, T, GUT]]],
  km_throat: ["punch_cross", "Throat Strike + Cross", [jab, last]],
  km_upper_knee: ["punch_uppercut", "Uppercut + Knee", [cross, thud]],
  // ---- street
  st_trio: ["punch_cross", "Street Trio", [jab, cross, last]],
  st_double_kick: ["kick_front", "Double Kick", [body, [36, 17, T, BIG]]],
  st_kick_lr: ["kick_roundhouse", "Left-Right Kicks", [body, [38, 18, H, BIG]]],
  fs_dropkick: ["kick_jump", "Dropkick", [[66, 32, T, BIG]], KO],
  fs_spin_back: ["punch_backfist", "Spinning Backfist", [[46, 17, H, SR]], ROUND],
  fs_upper: ["punch_uppercut", "Uppercut", [[44, 16, H, BIG]]],
  fs_front: ["kick_front", "Straight Kick", [kickT]],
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
  // ---- katana
  sword_slash_r: ["sword_slash_r", "Kesa-giri", [cutR], BLADE],
  sword_slash_l: ["sword_slash_l", "Gyaku-kesa", [cutL], BLADE],
  sword_thrust: ["sword_thrust", "Lunging Thrust", [stab], { ...BLADE, reach: 3.6, arc: 0.2 }],
  sword_rising: ["sword_rising", "Rising Cut", [lift], { ...BLADE, ...KO }],
  sword_overhead: ["sword_overhead", "Shomen Cut", [split], { ...BLADE, ...KO }],
  sword_spin: ["sword_spin", "Whirlwind Cut", [cutR, wide], { ...BLADE, ...KO, ...ROUND }],
  sword_dash: ["sword_dash", "Dash Draw Cut", [[58, 18, T, SR]], { ...BLADE, reach: 4.2 }],
  sword_cross: ["sword_slash_r", "Cross Cut", [cutR, cutL], BLADE],
  sword_flurry: ["sword_slash_r", "Four-Cut Flurry", [quick, quick, quick, split], { ...BLADE, ...KO }],
  sword_low: ["sword_slash_r", "Kneeling Leg Cut", [[46, 12, T, SL]], BLADE],
  sword_thrust2: ["sword_thrust", "Double Thrust", [quick, stab], { ...BLADE, reach: 3.6, arc: 0.2 }],
  sword_leap: ["sword_overhead", "Leaping Cut", [[100, 32, H, BIG]], { ...BLADE, ...KO }],
  sword_cyclone: ["sword_spin", "Cyclone", [cutR, lift], { ...BLADE, ...KO, ...ROUND }],
  sword_pommel: ["sword_slash_r", "Pommel Strike + Cut", [cross, cutR], BLADE],
  sword_kick: ["sword_slash_r", "Kick + Cut", [body, cutR], BLADE],
  sword_wheel: ["sword_slash_r", "Water Wheel", [quick, quick, split], { ...BLADE, ...KO }],
  sword_kaeshi: ["sword_slash_r", "Deflect + Cut", [[54, 14, T, SL]], BLADE],
  sword_iai: ["sword_dash", "Iai Draw", [[96, 30, T, BIG]], { ...BLADE, ...KO, reach: 4 }],
  sword_air: ["sword_overhead", "Falling Cut", [split], { ...BLADE, ...KO }],
  // ---- great sword
  gs_cleave: ["sword_slash_r", "Cleave", [hewR], GREAT],
  gs_back: ["sword_slash_l", "Back Swing", [hewL], GREAT],
  gs_drag: ["sword_rising", "Dragging Upswing", [[82, 32, T, BIG]], { ...GREAT, ...KO }],
  gs_hew: ["sword_overhead", "Double Hew", [hewR, crush], { ...GREAT, ...KO }],
  gs_whirl: ["sword_spin", "Great Whirl", [hewR, hewR, [96, 34, T, BIG]], { ...GREAT, ...KO, ...ROUND }],
  gs_slam: ["sword_overhead", "Earthbreaker", [[130, 40, H, BIG]], { ...GREAT, ...KO }],
  gs_thrust: ["sword_thrust", "Impaler", [[88, 26, T, GUT]], { ...GREAT, reach: 4, arc: 0.2 }],
  gs_bash: ["sword_slash_r", "Shoulder Bash + Cleave", [body, [90, 30, T, BIG]], { ...GREAT, ...KO }],
  gs_air: ["sword_overhead", "Falling Hew", [crush], { ...GREAT, ...KO }],
  gs_dash: ["sword_dash", "Charging Sweep", [[86, 30, T, BIG]], { ...GREAT, ...KO, reach: 4.4 }],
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
    const c = { ...src, id, name, category: "combat", mask: "full" };
    if (hits) delete c.legs;
    Object.assign(c, more);
    if (hits) {
      const z = hits[hits.length - 1];
      c.blows = hits; c.damage = Math.max(...hits.map((h) => h[0])) * 1.1; c.knockback = z[1]; c.hitZone = z[2]; c.impactClip = z[3];
      if (!more?.knockdown) delete c.knockdown;
    }
    clips[id] = c;
  }
}

/** hit list of a clip from the file: when each blow lands, with which limb, how far from him we stand, and what it does */
export function blowsOf(clip, times, limbs, gaps) {
  return times.map((t, i) => {
    const b = clip.blows?.[Math.min(i, clip.blows.length - 1)];
    return b
      ? { t, limb: limbs?.[i], gap: gaps?.[i], damage: b[0], knockback: b[1], hitZone: b[2], impactClip: b[3] }
      : { t, limb: limbs?.[i], gap: gaps?.[i], damage: clip.damage, knockback: clip.knockback, hitZone: clip.hitZone, impactClip: clip.impactClip };
  });
}
