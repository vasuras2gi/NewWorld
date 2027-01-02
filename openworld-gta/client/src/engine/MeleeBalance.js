// Sync evasion with the dip in the 0.46 s dodge_duck clip. Being low only
// clears horizontal high attacks. Rising and descending strikes still reach.
export function isDucking(anim) {
  const layer = anim.layers.action;
  return layer.playing && layer.id === "dodge_duck";
}

export function duckDepth(anim) {
  if (!isDucking(anim)) return 0;
  const t = anim.layers.action.time;
  const k = Math.max(0, Math.min(1, t / 0.14, (0.46 - t) / 0.16));
  return k * k * (3 - 2 * k);
}

export function highStrike(zone, move = "") {
  return zone === "head" && !/upper|rise|rising|knee|axe|slam|overhand|sweep|stomp|downward/.test(move);
}

export function duckAvoids(anim, zone, move) {
  return duckDepth(anim) > 0.68 && highStrike(zone, move);
}

export function incomingHigh(strike) {
  const next = strike?.blows?.[strike.hi + 1];
  if (!next || next.limb === "BL") return false;
  const lead = next.a - strike.elapsed;
  return lead >= 0.095 && lead <= 0.30 &&
    highStrike(next.hitZone || (strike.isHeavy ? "torso" : "head"), strike.clip.id);
}

// Attack vectors point from the striker to the victim. Characters face local -Z.
export function canGuard(yaw, x, z) {
  return Math.sin(yaw) * x + Math.cos(yaw) * z > 0.25 * Math.hypot(x, z);
}

export function meleeContact(from, to, moveId, clip = {}, index = 0) {
  const x = to.x - from.x, z = to.z - from.z;
  const distance = Math.hypot(x, z) || 1;
  const blow = clip.hits?.[index] || clip;
  const count = clip.hits?.length || 1;
  return {
    dirX: x / distance, dirZ: z / distance, moveId,
    hitZone: blow.hitZone || clip.hitZone || "torso",
    knockback: blow.knockback ?? clip.knockback ?? 8,
    knockdown: !!clip.knockdown && index >= count - 1,
    followThrough: index < count - 1,
  };
}

// Game time freezes during pauses. A short flurry builds instability even if
// each hit deals very little HP damage. Individual beats of one move weigh less.
// A blow that would floor him has two outcomes: he goes straight down, or he reels away
// the way he was pushed and then catches himself or collapses. hit.weak: nearly beaten.
export function receiveBlow(actor, now, yaw, hit, recovery, roll = Math.random) {
  const { dirX, dirZ, moveId = "", hitZone, heavy, knockdown, followThrough, weak } = hit;
  const back = Math.sin(yaw) * dirX + Math.cos(yaw) * dirZ < -0.3;
  const side = Math.cos(yaw) * dirX - Math.sin(yaw) * dirZ;
  const sweep = moveId === "kick_sweep";
  const rising = moveId.includes("uppercut");
  const power = Math.max(0, Math.min(18, hit.knockback ?? 8));
  const last = actor.balance;
  const residual = last ? Math.max(0, last.load - Math.max(0, now - last.at - 1.5) * 15) : 0;
  const weight = 25 + power * 0.65 + (heavy || rising ? 11 : 0) +
    (hitZone === "head" ? 5 : 0) + (back ? 16 : 0);
  const load = residual + weight * (followThrough ? 0.45 : 1);
  const ready = now >= (last?.recoverAt ?? 0);
  const reeling = Math.max(0, (last?.dizzyUntil ?? 0) - now);
  const falls = weak || (ready && !followThrough && (sweep || knockdown || reeling > 0 || load >= 100));
  const dizzy = falls && !sweep && !reeling && roll() < (rising ? 0.35 : 0.58);
  const drop = falls && !dizzy;
  const collapse = dizzy ? !!weak || roll() < 0.45 : !drop && reeling > 0 && !!last.collapse;
  const dazed = dizzy || drop || reeling > 0 || (ready && load >= 60);
  const duration = dizzy ? 1.5 + roll() * 0.7 : Math.max(reeling, dazed ? 0.9 : back || heavy ? 0.42 : 0.3);
  actor.balance = { at: now, load: drop ? 0 : Math.min(dizzy ? 70 : 100, load),
    recoverAt: drop ? now + recovery : last?.recoverAt ?? 0,
    dizzyUntil: drop ? 0 : dizzy ? now + duration : last?.dizzyUntil ?? 0, collapse };
  return {
    drop, dizzy, collapse, dazed, back, reeling: reeling > 0, duration,
    speed: drop ? (sweep ? 3.2 : 3.8 + power * 0.17) : 1.4 + power * 0.09 + (back ? 1 : 0),
    lift: sweep ? 0.8 : rising ? 4.1 : knockdown ? 2.9 : 1.8,
    clip: Math.abs(side) > 0.6 ? (side > 0 ? "impact_stagger_right" : "impact_stagger_left")
      : !back && hitZone === "torso" ? "impact_gut_fold" : "impact_head_snap",
  };
}

// ---- the player only: a crowd must not keep him on the floor. While protected, blows still hurt
// but do not stagger him, knock him down or cut off his own move, so he can answer.
export const shrugsOff = (actor, now) => now < (actor.armourUntil ?? 0);

export function giveArmour(actor, now, seconds) {
  actor.armourUntil = Math.max(actor.armourUntil ?? 0, now + seconds);
  actor.balance = actor.lastStagger = null;
}

/** Call for every blow that did stagger him. Two close together buy him time to hit back. */
export function countStagger(actor, now, duration) {
  if (actor.lastStagger != null && now - actor.lastStagger < 2.5) giveArmour(actor, now, duration + 2);
  else actor.lastStagger = now;
}

// ---- reeling: one state on the AnimationController, used by the player, NPCs, police and gangs
export function startDizzy(anim, { dirX, dirZ }, { duration, collapse }) {
  const d = Math.hypot(dirX, dirZ) || 1;
  anim.dizzy = { t: 0, dur: duration, x: dirX / d, z: dirZ / d, fall: !!collapse, side: Math.random() < 0.5 ? 1 : -1 };
}

/** Starts, keeps or clears the reeling after a blow. */
export function reelFrom(anim, hit, reaction) {
  if (reaction.drop) anim.dizzy = null;
  else if (reaction.dazed && !(reaction.reeling && anim.dizzy)) startDizzy(anim, hit, reaction);
}

const strength = (d) => {
  const k = Math.max(0, Math.min(1, d.t / 0.2, d.fall ? 1 : (d.dur - d.t) / 0.35));
  return k * k * (3 - 2 * k) * Math.min(1, 0.55 + d.dur * 0.25);
};

/** Ground velocity of the stumbling feet: away from the blow, in lurches, weaving from side to side. */
export function stumble(anim) {
  const d = anim.dizzy;
  if (!d) return null;
  const v = (1.15 + 0.5 * Math.sin(d.t * 6.2)) * Math.min(1, (d.dur - d.t) / 0.35 + (d.fall ? 1 : 0));
  const w = d.side * 0.75 * Math.sin(d.t * 3.6), c = Math.cos(w), s = Math.sin(w);
  return { x: (d.x * c - d.z * s) * v, z: (d.x * s + d.z * c) * v };
}

/** Adds the reeling to a sampled pose. (fx, fz) is the way he faces. */
export function dizzyLayer(p, anim, dt, fx, fz) {
  const d = anim.dizzy;
  if (!d) return;
  d.t += dt;
  if (d.t >= d.dur) { anim.dizzy = null; return; }
  const k = strength(d), a = d.t * 5.2, sway = Math.sin(a) * d.side, roll = Math.cos(a) * d.side;
  const f = d.x * fx + d.z * fz, r = -d.x * fz + d.z * fx; // the push, seen from his body
  const sink = d.fall ? Math.max(0, 1 - (d.dur - d.t) / 0.5) : 0; // he tips over before he drops
  const add = (b, x, y, z) => { p[b][0] += x * k; p[b][1] += y * k; p[b][2] += z * k; };
  const pitch = -f * (0.17 + 0.12 * sink), bank = -r * (0.17 + 0.12 * sink) + sway * 0.09;
  add("pelvis", pitch, 0, bank);
  add("spine", -0.3 - f * 0.12 + roll * 0.1, sway * 0.22, -r * 0.12 + sway * 0.24);
  add("head", -0.3 + roll * 0.34, sway * 0.2, -sway * 0.36);
  add("leftArm", 0.25 + roll * 0.4, 0, -0.34 - sway * 0.22);
  add("rightArm", 0.25 - roll * 0.4, 0, 0.34 - sway * 0.22);
  add("lElbow", 0.4, 0, 0); add("rElbow", 0.4, 0, 0);
  const bend = 0.2 + 0.1 * roll + 0.12 * sink;
  add("leftLeg", bend - pitch, 0, -0.1 - bank); add("rightLeg", bend - pitch, 0, 0.1 - bank);
  add("lKnee", -bend * 1.9, 0, 0); add("rKnee", -bend * 1.9, 0, 0);
  p.pelvisY -= (0.05 + 0.02 * roll + 0.04 * sink) * k;
}
