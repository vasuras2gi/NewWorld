// =====================================================================================
//  FighterAI — hand-to-hand combat brain for scene actors (gang members, brawlers,
//  martial artists).  Works on any "human" actor from WorldLifeManager.
//
//  A fighter reads the opponent's wind-up, then slips / ducks / blocks / back-steps,
//  counters with a combo, staggers when hit, and — when nobody is fighting it — shadow
//  boxes / runs kata.  All animation is the existing clip library + a procedural overlay.
// =====================================================================================
import * as THREE from "three";
import { buildWeaponMesh } from "../entities/WeaponDefs";
import { twoHandIK } from "../entities/TwoHandIK";
import { animLibrary } from "../animation/AnimationClips";
import { FIGHT_STYLES as MA_STYLES } from "../animation/FightStyles";

export const FIGHT_STYLES = {
  kungfu: {
    label: "KUNG FU MASTER",
    ma: "kungfu",
    skill: 0.93,
    dodge: 0.55,
    block: 0.34,
    reach: 2.5,
    speed: 5.7,
    dmg: 10,
    combos: [
      ["kf_chain_punch", "kf_tiger_claw"],
      ["kf_tiger_claw", "palm_strike", "kf_crane_kick"],
      ["kf_chain_punch", "kf_dragon_palm"],
      ["kick_sweep", "kf_tiger_claw", "kf_tornado"],
      ["kf_crane_kick", "kf_chain_punch"],
    ],
  },
  muaythai: {
    label: "MUAY THAI FIGHTER",
    ma: "muaythai",
    skill: 0.9,
    dodge: 0.46,
    block: 0.38,
    reach: 2.4,
    speed: 5.6,
    dmg: 10,
    combos: [
      ["punch_jab", "punch_cross", "mt_round_kick"],
      ["mt_teep", "mt_elbow", "mt_clinch_knee"],
      ["mt_elbow", "punch_cross", "mt_round_kick"],
      ["punch_jab", "mt_clinch_knee", "mt_spin_elbow"],
      ["mt_round_kick", "mt_round_kick"],
    ],
  },
  brawler: {
    label: "BRAWLER",
    ma: "freestyle",
    skill: 0.42,
    dodge: 0.22,
    block: 0.30,
    reach: 2.15,
    speed: 5.6,
    dmg: 8,
    combos: [
      ["punch_jab", "punch_cross"],
      ["punch_hook", "punch_cross", "kick_front"],
      ["kick_front", "punch_overhand"],
      ["punch_jab", "kick_axe"],
    ],
  },
  boxer: {
    label: "BOXER",
    ma: "boxing",
    skill: 0.8,
    dodge: 0.5,
    block: 0.3,
    reach: 2.1,
    speed: 5.2,
    dmg: 8,
    combos: [
      ["punch_jab", "punch_jab", "punch_cross"],
      ["punch_jab", "punch_cross", "punch_hook"],
      ["punch_cross", "punch_hook", "punch_uppercut"],
      ["punch_jab", "punch_cross", "punch_hook", "punch_cross"],
      ["punch_jab", "punch_jab", "punch_overhand"],
      ["bx_one_two", "punch_hook", "bx_body_hook"],
      ["punch_jab", "bx_one_two", "punch_uppercut"],
    ],
  },
  karate: {
    label: "MARTIAL ARTIST",
    ma: "karate",
    skill: 0.92,
    dodge: 0.52,
    block: 0.34,
    reach: 2.5,
    speed: 5.8,
    dmg: 10,
    combos: [
      ["kick_front", "punch_cross", "kick_roundhouse"],
      ["punch_jab", "palm_strike", "kick_spin"],
      ["kick_roundhouse", "punch_cross", "punch_uppercut"],
      ["knee_strike", "elbow_smash", "kick_axe"],
      ["palm_strike", "knee_flying"],
      ["kr_gyaku", "kr_shuto", "kr_mawashi"],
      ["punch_jab", "kr_gyaku", "kr_ushiro"],
    ],
  },
  taekwondo: { label: "TAEKWONDO FIGHTER", ma: "taekwondo", skill: 0.9, dodge: 0.55, block: 0.26, reach: 2.55, speed: 6.0, dmg: 10, combos: [] },
  capoeira: { label: "CAPOEIRISTA", ma: "capoeira", skill: 0.88, dodge: 0.66, block: 0.12, reach: 2.55, speed: 6.0, dmg: 10, combos: [] },
  kravmaga: { label: "KRAV MAGA FIGHTER", ma: "kravmaga", skill: 0.86, dodge: 0.36, block: 0.46, reach: 2.2, speed: 5.6, dmg: 11, combos: [] },
  ronin: {
    label: "RONIN",
    skill: 0.9,
    dodge: 0.38,
    block: 0.45,
    reach: 3.3,
    speed: 5.9,
    dmg: 13,
    sword: true,
    combos: [
      ["sword_slash_r", "sword_slash_l", "sword_thrust"],
      ["sword_slash_r", "sword_rising"],
      ["sword_thrust", "sword_slash_l", "sword_spin"],
      ["sword_slash_l", "sword_slash_r", "sword_overhead"],
      ["sword_overhead"],
    ],
  },
};

// every string the style knows, on top of the ones written above
for (const st of Object.values(FIGHT_STYLES)) if (st.ma) st.combos = [...st.combos, ...MA_STYLES[st.ma].npc, ...MA_STYLES[st.ma].light.map((x) => x.slice(0, 3))];

const MOVE_DMG = {
  sword_slash_r: 1.0,
  sword_slash_l: 1.0,
  sword_thrust: 1.25,
  sword_rising: 1.3,
  sword_overhead: 1.8,
  sword_spin: 1.5,
  punch_jab: 0.8,
  punch_cross: 1.0,
  punch_hook: 1.15,
  punch_uppercut: 1.3,
  kick_front: 1.25,
  kick_roundhouse: 1.45,
  knee_strike: 1.2,
  elbow_smash: 1.1,
  punch_overhand: 1.4,
  palm_strike: 1.15,
  kick_axe: 1.5,
  kick_spin: 1.7,
  knee_flying: 1.4,
  kick_sweep: 1.0,
  kf_chain_punch: 1.0, kf_tiger_claw: 1.1, kf_crane_kick: 1.35, kf_dragon_palm: 1.5, kf_tornado: 1.7,
  mt_elbow: 1.2, mt_teep: 0.9, mt_round_kick: 1.5, mt_clinch_knee: 1.3, mt_spin_elbow: 1.6,
  bx_one_two: 1.1, bx_body_hook: 1.2,
  kr_gyaku: 1.1, kr_shuto: 1.0, kr_mawashi: 1.45, kr_ushiro: 1.7,
};

const idleOf = (fs) => (fs.st.ma && MA_STYLES[fs.st.ma] ? MA_STYLES[fs.st.ma].idle : "idle_fight");

// what a street fighter / sparring partner might train in
export function pickFighterStyle(gang = false) {
  const r = Math.random();
  if (gang && r < 0.3) return "brawler";
  const all = ["boxer", "muaythai", "kungfu", "karate", "taekwondo", "capoeira", "kravmaga", "brawler"];
  return all[Math.floor(Math.random() * all.length)];
}

// the style's own rituals: respect (salute) before a bout, taunts between exchanges
function startGesture(h, mgr, slot) {
  const fs = h.fs;
  const set = fs.st.ma && MA_STYLES[fs.st.ma] && MA_STYLES[fs.st.ma].gestures;
  const id = set && set[slot];
  if (!id) return false;
  const clip = animLibrary.getClip(id);
  if (clip.id !== id) return false;
  h.anim.stopOverlays();
  h.anim.playAction(id);
  fs.gestureUntil = mgr.time + clip.duration;
  fs.gestCd = mgr.time + 14 + Math.random() * 12;
  return true;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export function initFighter(h, styleKey = "brawler") {
  const st = FIGHT_STYLES[styleKey] || FIGHT_STYLES.brawler;
  h.fighter = true;
  if (st.sword && !h.sword) {
    h.sword = buildWeaponMesh("katana").group;
    h.sword.rotation.x = -Math.PI / 2 + 0.38;
    h.rig.rHandSocket.add(h.sword);
  }
  if (h.sword) h.sword.visible = !!st.sword;
  h.fs = {
    style: styleKey,
    st,
    state: "guard",
    t: 0,
    combo: null,
    idx: 0,
    strafe: Math.random() < 0.5 ? 1 : -1,
    strafeT: 0.8 + Math.random(),
    atkCd: 0.6 + Math.random() * 0.8,
    reactAt: 0,
    prevTgtAtt: false,
    dodgeUntil: 0,
    blockUntil: 0,
    slipSide: 1,
    slipKind: "slip",
    slipStart: 0,
    counter: false,
    spar: false,
    shadowT: 1 + Math.random() * 1.5,
    wander: 0,
    greeted: false,
    gestureUntil: 0,
    gestCd: 0,
  };
}

// ---------------------------------------------------------------- defence
function evaluateDefence(mgr, h, tgt, dist) {
  const fs = h.fs;
  const now = mgr.time;
  if (fs.state === "stagger" || fs.state === "dodge" || fs.state === "block") return;
  const rising = tgt.attacking && !fs.prevTgtAtt;
  fs.prevTgtAtt = tgt.attacking;
  if (rising && dist < 3.0 && !fs.pending) {
    // reaction time: better fighters read the wind-up faster
    fs.pending = true;
    fs.reactAt = now + 0.05 + (1 - fs.st.skill) * 0.14;
  }
  if (fs.pending && now >= fs.reactAt) {
    fs.pending = false;
    if (!tgt.attacking || dist > 3.2) return;
    const r = Math.random();
    const sparBoost = fs.spar ? 0.4 : 0;
    if (r < fs.st.dodge + sparBoost * 0.5) startDodge(mgr, h, tgt);
    else if (r < fs.st.dodge + fs.st.block + sparBoost) startBlock(h, now);
  }
}

function startDodge(mgr, h, tgt) {
  const fs = h.fs;
  const now = mgr.time;
  const roll = Math.random();
  fs.state = "dodge";
  fs.t = 0.42;
  fs.dodgeUntil = now + 0.36;
  fs.slipStart = now;
  fs.slipSide = Math.random() < 0.5 ? 1 : -1;
  fs.slipKind = roll < 0.45 ? "slip" : roll < 0.75 ? "duck" : "back";
  fs.gestureUntil = 0;
  h.anim.stopOverlays();
  h.anim.playAction(fs.slipKind === "slip" ? (fs.slipSide > 0 ? "dodge_slip_r" : "dodge_slip_l") : fs.slipKind === "duck" ? "dodge_duck" : "dodge_back");
  fs.counter = Math.random() < 0.35 + fs.st.skill * 0.55;
  fs.combo = null;
  h.anim.stopOverlays();
  void tgt;
}

function startBlock(h, now) {
  const fs = h.fs;
  fs.state = "block";
  fs.t = 0.5;
  fs.blockUntil = now + 0.5;
  fs.counter = Math.random() < 0.45;
  fs.gestureUntil = 0;
  h.anim.stopOverlays();
  h.anim.playAction(h.fs.st.sword ? "sword_parry" : "parry");
}

// Called by WorldLifeManager.hitHuman for melee strikes. Returns {dodged, blocked}.
export function fighterReceiveMelee(mgr, h, dmg, dir) {
  const fs = h.fs;
  if (!fs) return null;
  const now = mgr.time;
  if (fs.dodgeUntil > now) return { dodged: true, blocked: false };
  if (fs.blockUntil > now) {
    h.hp = Math.max(1, h.hp - dmg * 0.15);
    const d = Math.hypot(dir.x || 0, dir.z || 0) || 1;
    h.knockX = (dir.x / d) * 2.6;
    h.knockZ = (dir.z / d) * 2.6;
    fs.t = Math.max(fs.t, 0.2);
    h.anim.playImpact("block_hit");
    fs.blockUntil = Math.max(fs.blockUntil, now + 0.2);
    return { dodged: false, blocked: true };
  }
  if (fs.spar && dmg <= 0) {
    // sparring partner took a light touch: just a flinch
    return { dodged: false, blocked: true };
  }
  return null;
}

export function fighterStagger(mgr, h, dir, power = 1) {
  const fs = h.fs;
  if (!fs) return;
  fs.state = "stagger";
  fs.gestureUntil = 0;
  fs.t = 0.3 + 0.15 * power;
  fs.combo = null;
  fs.pending = false;
  const d = Math.hypot(dir.x || 0, dir.z || 0) || 1;
  h.knockX = (dir.x / d) * (3 + power * 2.5);
  h.knockZ = (dir.z / d) * (3 + power * 2.5);
}

// ---------------------------------------------------------------- offence
function startCombo(h) {
  const fs = h.fs;
  const list = fs.st.combos;
  fs.combo = list[Math.floor(Math.random() * list.length)];
  fs.idx = 0;
  fs.state = "attack";
  fs.t = 0;
}

// tgt: { x, z, y, attacking, isPlayer, human }
export function fightStep(mgr, h, tgt, dt, chunkManager) {
  const fs = h.fs;
  const p = h.mesh.position;
  const dx = tgt.x - p.x;
  const dz = tgt.z - p.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const now = mgr.time;
  fs.atkCd -= dt;

  // face the opponent (except while back-stepping out of a hit)
  if (fs.state !== "stagger") mgr.faceTo(h, tgt.x, tgt.z, fs.state === "attack" ? 0.5 : 0.28);

  evaluateDefence(mgr, h, tgt, dist);

  // knock-back residual velocity
  if (h.knockX || h.knockZ) {
    p.x += h.knockX * dt;
    p.z += h.knockZ * dt;
    const decay = Math.exp(-9 * dt);
    h.knockX *= decay;
    h.knockZ *= decay;
    if (Math.abs(h.knockX) + Math.abs(h.knockZ) < 0.05) h.knockX = h.knockZ = 0;
  }

  const nx = dx / dist;
  const nz = dz / dist;
  const sx = -nz; // sideways
  const sz = nx;

  switch (fs.state) {
    case "stagger": {
      fs.t -= dt;
      h.anim.setBase(idleOf(fs), 1);
      if (fs.t <= 0) {
        fs.state = "guard";
        fs.atkCd = 0.15 + Math.random() * 0.35; // angry retaliation
      }
      break;
    }
    case "dodge": {
      fs.t -= dt;
      const e = 1 - fs.t / 0.42;
      const v = Math.sin(Math.min(1, e) * Math.PI) * 4.2;
      if (fs.slipKind === "back") {
        p.x -= nx * v * dt;
        p.z -= nz * v * dt;
      } else if (fs.slipKind === "slip") {
        p.x += sx * fs.slipSide * v * 0.8 * dt;
        p.z += sz * fs.slipSide * v * 0.8 * dt;
      }
      h.anim.setBase(idleOf(fs), 1);
      if (fs.t <= 0) {
        if (fs.counter && dist < 3.4) {
          startCombo(h);
          fs.idx = 0;
        } else fs.state = "guard";
      }
      break;
    }
    case "block": {
      fs.t -= dt;
      h.anim.setBase(idleOf(fs), 1);
      if (fs.t <= 0) {
        if (fs.counter && dist < 3.0) startCombo(h);
        else fs.state = "guard";
      }
      break;
    }
    case "attack": {
      if (dist > fs.st.reach + 1.6) {
        fs.state = "guard";
        break;
      }
      if (!h.anim.isActionPlaying()) {
        if (fs.idx >= fs.combo.length) {
          fs.state = "recover";
          fs.t = 0.45 + Math.random() * 0.5 + (1 - fs.st.skill) * 0.4;
          fs.atkCd = 0.2 + Math.random() * 0.6;
          break;
        }
        const move = fs.combo[fs.idx++];
        // step into the strike
        if (dist > fs.st.reach - 0.5) {
          h.knockX = nx * 3.4;
          h.knockZ = nz * 3.4;
        }
        h.anim.foe = tgt.human ? tgt.human.rig : tgt.isPlayer ? mgr.playerRig || null : null;
        h.anim.playAction(move, {
          onHit: (clip) => landStrike(mgr, h, tgt, move, chunkManager, (clip.hits?.length || 1) > 1 ? 0.6 : 1),
        });
      }
      break;
    }
    case "recover": {
      fs.t -= dt;
      h.anim.setBase(idleOf(fs), 1);
      // retreat a little / weave after the combo
      p.x -= nx * 1.2 * dt;
      p.z -= nz * 1.2 * dt;
      if (fs.t <= 0) fs.state = "guard";
      break;
    }
    default: {
      // a salute / taunt in progress: stand and perform it
      if (fs.gestureUntil > now) {
        h.anim.setBase(idleOf(fs), 1);
        break;
      }
      // bows to a sparring partner / rival before the bout, taunts at range now and then
      if (!fs.st.sword && !h.anim.isActionPlaying() && (tgt.human || fs.spar) && !fs.greeted && dist > 1.8 && dist < 9) {
        fs.greeted = true;
        if (startGesture(h, mgr, "respect")) break;
      }
      if (!fs.st.sword && !h.anim.isActionPlaying() && fs.gestCd <= now && dist > 3.4 && dist < 9 && Math.random() < dt * 0.3) {
        fs.greeted = true;
        if (startGesture(h, mgr, Math.random() < 0.7 ? "taunt" : "flourish")) break;
      }
      // guard: close distance, circle, bob, then commit to a combo
      if (dist > fs.st.reach + 0.5) {
        const spd = fs.st.speed;
        p.x += nx * spd * dt;
        p.z += nz * spd * dt;
        h.anim.setBase("run", 1.0);
      } else {
        fs.strafeT -= dt;
        if (fs.strafeT <= 0) {
          fs.strafeT = 0.7 + Math.random() * 1.1;
          fs.strafe = -fs.strafe;
        }
        p.x += sx * fs.strafe * 1.7 * dt;
        p.z += sz * fs.strafe * 1.7 * dt;
        if (dist < fs.st.reach - 0.55) {
          p.x -= nx * 1.4 * dt;
          p.z -= nz * 1.4 * dt;
        }
        h.anim.setBase(fs.strafe > 0 ? "strafe_right" : "strafe_left", 0.95);
        if (fs.atkCd <= 0 && dist < fs.st.reach + 0.45 && !h.anim.isActionPlaying()) {
          startCombo(h);
        }
      }
    }
  }

  if (chunkManager) {
    const c = chunkManager.resolveCollision(p.x, p.z, 0.45, p.y);
    if (c.hit) {
      p.x = c.x;
      p.z = c.z;
    }
  }
  void now;
}

function landStrike(mgr, h, tgt, move, chunkManager, share = 1) {
  void chunkManager;
  const fs = h.fs;
  const p = h.mesh.position;
  const dist = Math.hypot(tgt.x - p.x, tgt.z - p.z);
  if (dist > fs.st.reach + 0.7) return; // whiffed — opponent moved away
  // opponent must be roughly in front
  const want = Math.atan2(-(tgt.x - p.x), -(tgt.z - p.z));
  if (Math.abs(wrap(want - h.heading)) > 1.0) return;
  // fighters trade lighter blows with each other so a brawl lasts long enough to watch
  const scale = tgt.isPlayer ? 1 : 0.4;
  const dmg = Math.round(fs.st.dmg * (MOVE_DMG[move] || 1.15) * share * scale * (fs.spar ? 0 : 1));
  const dir = { x: (tgt.x - p.x) / (dist || 1), z: (tgt.z - p.z) / (dist || 1) };
  if (fs.st.sword) mgr.hooks.burst?.(tgt.x, p.y + 1.2, tgt.z, 7);
  if (tgt.isPlayer) {
    if (fs.spar) return;
    mgr.hooks.damagePlayer(dmg);
  } else if (tgt.human) {
    mgr.hitHuman(tgt.human, dmg, dir, animLibrary.getClip(move).hitZone || (move.startsWith("kick") ? "torso" : "head"), true, h);
  }
}

// ---------------------------------------------------------------- idle: shadow boxing / kata
export function shadowStep(mgr, h, dt) {
  const fs = h.fs;
  fs.state = "shadow";
  // boxers shadow-box (jab-jab-cross-hook + weaves) and karateka run a kata (authored full-body loops); kung fu, muay
  // thai and the rest hold their own stance and throw their signature strikes, with now and then a ritual / form
  const ma = fs.st.ma && MA_STYLES[fs.st.ma];
  const loopBase = !fs.st.sword && fs.style === "boxer" ? "shadow_box" : !fs.st.sword && fs.style === "karate" ? "kata_flow" : null;
  h.anim.setBase(loopBase || idleOf(fs), 1);
  fs.shadowT -= dt;
  if (fs.shadowT <= 0) {
    if (fs.st.sword) h.anim.playAction(["sword_slash_r", "sword_slash_l", "sword_spin", "sword_thrust"][Math.floor(Math.random() * 4)]);
    else if (!loopBase && ma && ma.npc && !h.anim.isActionPlaying()) h.anim.playAction(ma.npc[Math.floor(Math.random() * ma.npc.length)]);
    fs.shadowT = 2.5 + Math.random() * 2.5;
    fs.wander = h.heading + (Math.random() - 0.5) * 2.2;
  }
  fs.ritualT = (fs.ritualT ?? 5 + Math.random() * 6) - dt;
  if (fs.ritualT <= 0 && !fs.st.sword && !h.anim.isActionPlaying()) {
    fs.ritualT = 11 + Math.random() * 10;
    startGesture(h, mgr, Math.random() < 0.6 ? "flourish" : "respect");
  }
  const d = wrap((fs.wander ?? h.heading) - h.heading);
  h.heading += d * Math.min(1, dt * 2.5);
  h.mesh.rotation.y = h.heading;
}

// ---------------------------------------------------------------- procedural pose overlay
// Applied AFTER anim.update so it layers on top of the clip pose.
export function applyFightPose(mgr, h) {
  applyFightPoseCore(mgr, h);
  if (h.sword && h.sword.visible && h.fs && !h.dead && !h.ragdoll) twoHandIK(h.rig, h.sword, 1);
}

function applyFightPoseCore(mgr, h) {
  const fs = h.fs;
  if (!fs) return;
  const r = h.rig;
  const now = mgr.time;

  const guardArms = () => {
    r.leftArm.rotation.set(1.15, 0.35, -0.05);
    r.lElbow.rotation.x = 1.9;
    r.rightArm.rotation.set(1.15, -0.35, 0.05);
    r.rElbow.rotation.x = 1.9;
  };

  if (fs.state === "block" && !h.anim.isActionPlaying()) {
    guardArms();
    r.spine.rotation.x += 0.18;
    r.head.rotation.x += 0.25;
  }

  if (fs.state === "dodge" && !h.anim.isActionPlaying()) {
    const e = THREE.MathUtils.clamp((now - fs.slipStart) / 0.42, 0, 1);
    const env = Math.sin(e * Math.PI);
    if (fs.slipKind === "slip") {
      r.spine.rotation.z += fs.slipSide * 0.6 * env;
      r.head.rotation.z -= fs.slipSide * 0.4 * env;
      r.spine.rotation.x += 0.2 * env;
      r.pelvis.position.x += fs.slipSide * 0.1 * env;
    } else if (fs.slipKind === "duck") {
      r.pelvis.position.y -= 0.34 * env;
      r.spine.rotation.x += 0.55 * env;
      r.head.rotation.x -= 0.2 * env;
      r.leftLeg.rotation.x -= 0.7 * env;
      r.rightLeg.rotation.x -= 0.7 * env;
      r.lKnee.rotation.x += 1.2 * env;
      r.rKnee.rotation.x += 1.2 * env;
    } else {
      r.spine.rotation.x -= 0.35 * env;
      r.head.rotation.x -= 0.15 * env;
    }
    if (!h.anim.isActionPlaying()) {
      r.leftArm.rotation.x = Math.max(r.leftArm.rotation.x, 0.9);
      r.rightArm.rotation.x = Math.max(r.rightArm.rotation.x, 0.9);
    }
  }

  if (fs.state === "stagger") {
    const k = Math.min(1, fs.t / 0.4);
    r.spine.rotation.x -= 0.4 * k;
    r.head.rotation.x -= 0.35 * k;
    r.leftArm.rotation.x += 0.6 * k;
    r.rightArm.rotation.x += 0.6 * k;
  }

  if ((fs.state === "guard" || fs.state === "recover") && !(fs.gestureUntil > now)) {
    // fighter's bounce & sway (reads as real footwork)
    const t = now * 8 + h.phase;
    r.pelvis.position.y += Math.sin(t) * 0.025;
    r.spine.rotation.z += Math.sin(t * 0.5) * 0.07;
    if (fs.state === "shadow" && (fs.weaveUntil || 0) > now) {
      const e = 1 - (fs.weaveUntil - now) / 0.4;
      const env = Math.sin(THREE.MathUtils.clamp(e, 0, 1) * Math.PI);
      r.spine.rotation.z += 0.55 * env;
      r.head.rotation.z -= 0.3 * env;
      r.pelvis.position.y -= 0.12 * env;
    }
  }
}
