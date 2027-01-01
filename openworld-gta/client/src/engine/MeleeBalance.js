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
export function receiveBlow(actor, now, yaw, hit, recovery) {
  const { dirX, dirZ, moveId = "", hitZone, heavy, knockdown, followThrough } = hit;
  const back = Math.sin(yaw) * dirX + Math.cos(yaw) * dirZ < -0.3;
  const side = Math.cos(yaw) * dirX - Math.sin(yaw) * dirZ;
  const sweep = moveId === "kick_sweep";
  const rising = moveId.includes("uppercut");
  const power = Math.max(0, Math.min(18, hit.knockback ?? 8));
  const last = actor.balance;
  const residual = last ? Math.max(0, last.load - Math.max(0, now - last.at - 0.85) * 50) : 0;
  const weight = 25 + power * 0.65 + (heavy || rising ? 11 : 0) +
    (hitZone === "head" ? 5 : 0) + (back ? 16 : 0);
  const load = residual + weight * (followThrough ? 0.45 : 1);
  const ready = now >= (last?.recoverAt ?? 0);
  const drop = ready && !followThrough && (sweep || knockdown || load >= 100);
  const dazed = ready && (load >= 60 || drop);
  actor.balance = { at: now, load: drop ? 0 : Math.min(100, load),
    recoverAt: drop ? now + recovery : last?.recoverAt ?? 0 };
  return {
    drop, dazed, back,
    duration: dazed ? 0.72 : back || heavy ? 0.34 : 0.18,
    speed: drop ? (sweep ? 3.2 : 3.8 + power * 0.17) : 1.4 + power * 0.09 + (back ? 1 : 0),
    lift: sweep ? 0.8 : rising ? 4.1 : knockdown ? 2.9 : 1.8,
    clip: Math.abs(side) > 0.6 ? (side > 0 ? "impact_stagger_right" : "impact_stagger_left")
      : back || hitZone === "torso" ? "impact_gut_fold" : "impact_head_snap",
  };
}

// Applied after sampling the base pose each frame.
export function dazedPose(rig, remaining) {
  const t = Math.min(1, Math.max(0, remaining / 0.72));
  const amount = Math.sin(Math.PI * t);
  rig.spine.rotation.z += Math.sin(t * 8) * 0.23 * amount;
  rig.head.rotation.x += 0.26 * amount;
  rig.head.rotation.z -= Math.sin(t * 8 + 0.7) * 0.15 * amount;
}
