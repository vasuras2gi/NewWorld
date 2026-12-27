// =====================================================================================
//  MonsterBrain — combat AI, attack set, procedural animation and death physics for the
//  hell creatures built by MonsterFactory.
//
//  State machine:  idle -> chase -> windup -> active -> recover -> chase ...
//                  (stagger interrupts anything; dead = physical tumble)
//  Every attack is telegraphed (wind-up pose + ground ring) and can be dodged:
//  roll (X / Alt), jump over ground shockwaves, or simply step out of the arc.
// =====================================================================================
import * as THREE from "three";
import { getTerrainHeight } from "./Terrain";

const surfaceY = (x, z, refY = 0) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, refY) : getTerrainHeight(x, z));
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const rnd = (a, b) => a + Math.random() * (b - a);
const easeOut = (t) => 1 - (1 - t) * (1 - t);
const easeIn = (t) => t * t;

export const MONSTER_TYPES = {
  imp: { hp: 120, speed: 7.2, height: 1.5, radius: 0.45, mass: 0.6, poise: 30, agile: true, label: "IMP" },
  brute: { hp: 950, speed: 4.3, height: 3.4, radius: 1.0, mass: 2.2, poise: 220, label: "HELL BRUTE" },
  demon: { hp: 450, speed: 6.2, height: 2.8, radius: 0.7, mass: 1.0, poise: 110, flies: true, agile: true, label: "WINGED DEMON" },
  titan: { hp: 5200, speed: 3.5, height: 8, radius: 2.2, mass: 7, poise: 900, boss: true, label: "HELL TITAN" },
  reaper: { hp: 400, speed: 8.8, height: 2.0, radius: 0.5, mass: 0.8, poise: 100, agile: true, label: "SHADOW REAPER" },
  warlord: { hp: 1250, speed: 4.9, height: 3.0, radius: 0.85, mass: 2.0, poise: 280, guards: true, label: "HELLKNIGHT" },
  warlock: { hp: 480, speed: 5.4, height: 2.6, radius: 0.6, mass: 0.9, poise: 110, flies: true, label: "HEX WARLOCK" },
};

// swing trails per melee attack
const SW = {
  imp_claw: { r: 2.4, y: 1.0, color: 0xffb347, vertical: true, tilt: 0.7, dur: 0.16 },
  brute_swing: { r: 4.6, y: 1.9, color: 0xff7a1f, dur: 0.24 },
  brute_backhand: { r: 4.6, y: 1.7, color: 0xff7a1f, flip: -1, dur: 0.24 },
  demon_slash: { r: 3.6, y: 1.7, color: 0x9ae9ff, vertical: true, tilt: -0.6, dur: 0.2 },
  reaper_slash: { r: 3.0, y: 1.3, color: 0x5dffb0, vertical: true, tilt: 0.55, dur: 0.17 },
  reaper_slash2: { r: 3.0, y: 1.3, color: 0x5dffb0, vertical: true, tilt: -0.55, flip: -1, dur: 0.17 },
  reaper_spin: { r: 3.8, y: 1.1, color: 0x5dffb0, full: true },
  warlord_slash: { r: 4.4, y: 2.0, color: 0xffa040, vertical: true, tilt: 0.9, dur: 0.24 },
  warlord_slash2: { r: 4.4, y: 1.6, color: 0xffa040, vertical: true, tilt: -0.5, flip: -1, dur: 0.24 },
  warlord_bash: { r: 3.2, y: 1.5, color: 0xffffff, vertical: true, tilt: 0, dur: 0.18 },
  titan_sweep: { r: 12, y: 3.5, color: 0xff5a1f, dur: 0.35 },
};

const ATK = {
  imp_claw: { wind: 0.26, act: 0.14, rec: 0.32, reach: 2.1, arc: 1.6, dmg: 8, next: "imp_claw", nextP: 0.62, lunge: 1.1 },
  imp_pounce: { wind: 0.4, act: 0.5, rec: 0.55, reach: 2.4, dmg: 14 },
  brute_smash: { wind: 0.85, act: 0.16, rec: 1.0, reach: 3.1, radius: 4.8, dmg: 30, ring: true },
  brute_swing: { wind: 0.55, act: 0.22, rec: 0.75, reach: 4.6, arc: 2.0, dmg: 24, next: "brute_backhand", nextP: 0.6, lunge: 1.0 },
  brute_backhand: { wind: 0.42, act: 0.22, rec: 0.8, reach: 4.6, arc: 2.0, dmg: 22, next: "brute_smash", nextP: 0.55, lunge: 1.0 },
  brute_charge: { wind: 0.95, act: 1.5, rec: 1.2, dmg: 36, speed: 17 },
  demon_slash: { wind: 0.32, act: 0.34, rec: 0.35, reach: 3.7, arc: 1.7, dmg: 17, next: "demon_slash", nextP: 0.5, lunge: 1.3 },
  demon_volley: { wind: 0.6, act: 0.9, rec: 0.5 },
  demon_dive: { wind: 0.75, act: 0.62, rec: 0.9, reach: 3.0, dmg: 26 },
  titan_stomp: { wind: 1.05, act: 0.18, rec: 1.1, radius: 20, dmg: 40, ring: true },
  titan_sweep: { wind: 1.0, act: 0.32, rec: 1.0, reach: 12, arc: 2.4, dmg: 42, next: "titan_stomp", nextP: 0.35 },
  titan_boulder: { wind: 0.95, act: 0.22, rec: 0.9 },
  titan_roar: { wind: 1.3, act: 0.5, rec: 0.7 },
  // shadow reaper: blink behind you, then a blade flurry
  reaper_slash: { wind: 0.2, act: 0.2, rec: 0.3, reach: 3.0, arc: 2.2, dmg: 9, next: "reaper_slash2", nextP: 0.9, lunge: 1.7 },
  reaper_slash2: { wind: 0.12, act: 0.2, rec: 0.35, reach: 3.0, arc: 2.2, dmg: 9, next: "reaper_spin", nextP: 0.65, lunge: 1.4 },
  reaper_spin: { wind: 0.2, act: 0.5, rec: 0.8, reach: 3.7, dmg: 15 },
  reaper_blink: { wind: 0.28, act: 0.14, rec: 0.2, next: "reaper_slash", nextP: 1 },
  // hellknight: sword combo, shield bash, leaping slam. Guards (shield up) from the front.
  warlord_slash: { wind: 0.6, act: 0.26, rec: 0.5, reach: 4.4, arc: 2.0, dmg: 22, next: "warlord_slash2", nextP: 0.6, lunge: 1.7 },
  warlord_slash2: { wind: 0.38, act: 0.26, rec: 0.55, reach: 4.4, arc: 2.0, dmg: 22, next: "warlord_bash", nextP: 0.5, lunge: 1.4 },
  warlord_bash: { wind: 0.42, act: 0.22, rec: 0.9, reach: 3.5, arc: 1.7, dmg: 14, lunge: 1.3 },
  warlord_leap: { wind: 0.8, act: 0.7, rec: 1.0, radius: 5.2, dmg: 30, ring: true },
  // hex warlock: orb fans, ground eruptions, blink, summon
  warlock_orbs: { wind: 0.65, act: 1.1, rec: 0.6 },
  warlock_pillars: { wind: 1.0, act: 0.3, rec: 0.9, radius: 4.2, dmg: 28, ring: true },
  warlock_blink: { wind: 0.28, act: 0.12, rec: 0.25 },
  warlock_summon: { wind: 1.0, act: 0.4, rec: 0.9 },
};

// ------------------------------------------------------------------------------------
export function initMonsterBrain(m) {
  const def = MONSTER_TYPES[m.type];
  m.def = def;
  m.state = "chase";
  m.stateT = 0;
  m.atk = null;
  m.cd = { pounce: rnd(1, 3), charge: rnd(3, 6), volley: rnd(1, 3), dive: rnd(4, 7), stomp: 2, boulder: 3, roar: 12, special: 3, blink: rnd(1, 3), leap: rnd(3, 6), bash: rnd(1, 3), orbs: rnd(1, 3), pillars: rnd(4, 7), summon: rnd(8, 14) };
  m.chainN = 0;
  m.freeze = 0;
  m.sv = {};
  m.windMul = 1;
  m.guard = false;
  m.guardPhase = rnd(0.5, 1.5);
  m.guardHits = 0;
  m.atkCd = rnd(0.6, 1.4);
  m.poise = 0;
  m.alert = false;
  m.hitFlash = 0;
  m.phase = rnd(0, 10);
  m.vx = m.vz = m.vy = 0;
  m.kx = m.kz = 0;
  m.fy = 0; // hover height (flyers)
  m.speedNow = 0;
  m.flank = Math.random() < 0.5 ? 0.55 : -0.55;
  m.alt = false;
  m.deadT = 0;
  m.enraged = false;
  m.dodgeT = 0;
  m.spawnT = 0;
  m.wander = rnd(0, 6.28);
  m.limp = null;
  m.jt = null;
  m.jPrev = null;
  m.tailV = null;
  m.hit2 = false;
  m.fired = 0;
  m.did = false;
  m.pitch = 0;
  m.ring = null;
  m.hdgLock = false;
  m.airborneJump = false;
  m.mats.body.emissive.setRGB(0, 0, 0);
}

// ------------------------------------------------------------------------------------
export function hitMonster(mgr, m, dmg, dir, zone, melee, opts = {}) {
  if (m.dead) return;
  const def = m.def;
  const hx0 = dir?.x || 0, hz0 = dir?.z || 0, hl0 = Math.hypot(hx0, hz0) || 1;
  const frontal = -Math.sin(m.mesh.rotation.y) * (hx0 / hl0) + -Math.cos(m.mesh.rotation.y) * (hz0 / hl0) < -0.25;
  let guarded = false;
  if (def.guards && m.guard && m.state === "chase" && frontal) {
    if (opts.heavy || opts.up || dmg >= 40) { // a heavy blow breaks the guard open
      m.guard = false; m.guardPhase = 1.6; m.guardHits = 0;
      enterState(mgr, m, "stagger"); m.stateT = 0; m.recoverFor = 1.1;
      mgr.hooks.toast("GUARD BROKEN!");
      mgr.hooks.shake(0.3);
    } else {
      guarded = true;
      dmg *= 0.1;
      m.guardHits++;
      mgr.hooks.burst(m.pos.x - Math.sin(m.mesh.rotation.y) * 1.2, m.pos.y + 1.6, m.pos.z - Math.cos(m.mesh.rotation.y) * 1.2, 5);
      if (m.guardHits >= 5) {
        m.guard = false; m.guardPhase = 1.8; m.guardHits = 0;
        enterState(mgr, m, "stagger"); m.stateT = 0; m.recoverFor = 0.9;
        mgr.hooks.toast("GUARD BROKEN!");
      }
    }
  }
  m.hp -= dmg * (zone === "head" ? 1.8 : 1);
  m.alert = true;
  m.hitFlash = 0.16;
  // pack alert
  for (let i = 0; i < mgr.monsters.length; i++) {
    const o = mgr.monsters[i];
    if (o !== m && o.active && !o.dead && Math.hypot(o.pos.x - m.pos.x, o.pos.z - m.pos.z) < 45) o.alert = true;
  }
  const d = Math.hypot(dir?.x || 0, dir?.z || 0) || 1;
  const dx = (dir?.x || 0) / d;
  const dz = (dir?.z || 0) / d;
  const power = melee ? opts.kb ?? 10 : Math.min(8, dmg * 0.16);
  const speed = (power * 1.15) / Math.pow(def.mass, 0.85) * (def.boss ? 0.2 : 1);

  // ---- impact feedback: ichor spray, chips, shock puff, flinch ----
  const hy = m.pos.y + def.height * 0.6;
  mgr.hooks.burst(m.pos.x, hy, m.pos.z, 5 + Math.round(power * 0.5));
  mgr.hooks.blood(m.pos.x, hy, m.pos.z, { x: dx, z: dz }, 6 + Math.round(power * 0.4));
  const cm = mgr.chunkManager;
  if (cm?.destruction && melee) {
    const stone = m.type === "brute" || m.type === "titan" || m.type === "warlord";
    cm.destruction.spawnDebris(m.pos.x, hy, m.pos.z, stone ? 4 + Math.round(power * 0.3) : 2, stone ? [0.45, 0.42, 0.4] : [0.5, 0.1, 0.08], 4 + power * 0.25, dx, dz, 0.12);
  }
  m.flinch = Math.max(m.flinch || 0, clamp(power / 13, 0.25, 1));
  if (melee) m.freeze = Math.max(m.freeze || 0, 0.05);
  m.flinchSide = Math.random() < 0.5 ? 1 : -1;

  if (m.hp <= 0) {
    killMonster(mgr, m, dx, dz, dmg, power, opts.up);
    return;
  }
  if (!m.enraged && def.mass >= 2 && m.hp < m.maxHp * 0.4) {
    m.enraged = true;
    mgr.hooks.toast(`${def.label} IS ENRAGED!`);
  }

  const heavyState = m.state === "active" && (m.atk === "brute_charge" || m.atk === "titan_stomp");
  m.poise += dmg * (melee ? 1.4 : 1);
  const heavy = !!opts.heavy;

  if (guarded) { m.kx += dx * 0.8; m.kz += dz * 0.8; m.flinch = 0; return; }
  if (!heavyState && melee) {
    if (opts.up && !def.boss) {
      // launcher: juggle the monster into the air
      launchMonster(mgr, m, dx, dz, speed * 0.35, 9 + power * 0.25);
    } else if (speed >= 9 && !def.boss) {
      launchMonster(mgr, m, dx, dz, speed, 3.5 + speed * 0.32);
    } else if (heavy && def.mass >= 2 && !def.boss && power >= 18) {
      knockDown(mgr, m, dx, dz, 1.7);
    } else {
      m.kx += dx * speed * 0.6;
      m.kz += dz * speed * 0.6;
    }
  } else if (!heavyState) {
    m.kx += dx * Math.min(3, speed * 0.3);
    m.kz += dz * Math.min(3, speed * 0.3);
  }

  const armoredAttack = def.mass >= 2 && (m.state === "windup" || m.state === "active");
  if (m.poise >= def.poise * (armoredAttack ? 2.5 : 1) && !heavyState && m.state !== "stagger" && m.state !== "launched" && m.state !== "down") {
    m.poise = 0;
    if (def.mass >= 2 && !def.boss) knockDown(mgr, m, dx, dz, 2.4); // big monsters get stunned & can be executed
    else {
      enterState(mgr, m, "stagger");
      m.stateT = def.boss ? 0.5 : 0.4;
      m.recoverFor = def.boss ? 0.5 : 0.45;
    }
    if (m.ring) mgr.releaseRing(m);
  }
  // nimble monsters sometimes hop out of the line of fire
  if (def.agile && m.dodgeT <= 0 && Math.random() < (melee ? 0.2 : 0.26) && m.state !== "windup" && m.state !== "active" && m.state !== "stagger") {
    m.dodgeT = 0.34;
    m.dodgeSide = Math.random() < 0.5 ? 1 : -1;
    m.atkCd = 0.05; // counter-attack the moment it lands
  }
}

export function launchMonster(mgr, m, dx, dz, speed, up) {
  if (m.ring) mgr.releaseRing(m);
  enterState(mgr, m, "launched");
  m.vx = dx * speed;
  m.vz = dz * speed;
  m.vy = up;
  m.spinX = rnd(-5, 5) * Math.min(1, speed / 12);
  m.spinZ = rnd(-4, 4) * Math.min(1, speed / 12);
  m.airborneJump = false;
  m.launchT = 0;
  mgr.hooks.shake(Math.min(0.4, speed / 40));
}

export function knockDown(mgr, m, dx, dz, dur) {
  if (m.ring) mgr.releaseRing(m);
  enterState(mgr, m, "down");
  m.downFor = dur;
  m.fallX = clamp(-(dx * -Math.sin(m.mesh.rotation.y) + dz * -Math.cos(m.mesh.rotation.y)) * 1.45, -1.5, 1.5);
  m.fallZ = 0;
  if (Math.abs(m.fallX) < 0.4) m.fallX = 1.4;
  m.limp = m.limp || { aL: 0.4, aR: 0.3, zL: -0.6, zR: 0.6, jaw: 0.6 };
  m.kx += dx * 3;
  m.kz += dz * 3;
  mgr.hooks.shake(0.3);
}

// "God of War" execution: anything stunned / downed / nearly dead gets finished with a huge launch
export function executeMonster(mgr, m, dx, dz) {
  if (m.dead) return;
  m.hp = 0;
  killMonster(mgr, m, dx, dz, 400, 46, true);
}

export function canExecute(m) {
  return !m.dead && m.active && (m.state === "down" || m.state === "stagger" || m.hp < m.maxHp * 0.22) && !m.def.boss;
}

function killMonster(mgr, m, dx, dz, dmg, power = 10, up = false) {
  const def = m.def;
  m.dead = true;
  m.deadT = 0;
  m.state = "dead";
  if (m.ring) mgr.releaseRing(m);
  mgr.stats.killed++;
  const spd = clamp(power * 1.5 + dmg * 0.08, 7, 38) / Math.pow(Math.max(0.5, def.mass), 0.7) * (def.boss ? 0.25 : 1);
  m.vx = dx * spd;
  m.vz = dz * spd;
  m.vy = def.flies ? 3 + spd * 0.15 : (up ? 12 : 5.5) + spd * 0.3;
  m.spinX = rnd(-6, 6);
  m.spinZ = rnd(-5, 5);
  m.spin = rnd(-2, 2);
  m.launchT = 0;
  const yaw = m.mesh.rotation.y;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  const rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  m.fallX = clamp(-(dx * fx + dz * fz) * 1.5, -1.5, 1.5);
  m.fallZ = clamp(-(dx * rx + dz * rz) * 1.5, -1.5, 1.5);
  if (Math.abs(m.fallX) + Math.abs(m.fallZ) < 0.5) m.fallX = 1.4;
  m.limp = { aL: rnd(-0.8, 1.2), aR: rnd(-0.8, 1.2), zL: rnd(-0.9, -0.2), zR: rnd(0.2, 0.9), jaw: 0.6 };
  jointKick(m, def.boss ? 4 : 10);
  mgr.hooks.burst(m.pos.x, m.pos.y + def.height * 0.5, m.pos.z, def.boss ? 40 : 26);
  mgr.hooks.blood(m.pos.x, m.pos.y + def.height * 0.6, m.pos.z, { x: dx, z: dz }, 14);
  mgr.hooks.shake(def.boss ? 0.8 : 0.35);
  if (def.boss) {
    mgr.hooks.explosionFX(m.pos);
    mgr.hooks.toast("HELL TITAN SLAIN!");
  }
}

// ------------------------------------------------------------------------------------
function enterState(mgr, m, st, atk = null) {
  if (st !== "active") m.airborneJump = false;
  if (st === "chase" || st === "stagger" || st === "down" || st === "launched") { m.windMul = 1; m.chainN = 0; }
  if (st === "chase") m.sv = {};
  m.state = st;
  m.stateT = 0;
  if (atk) {
    m.atk = atk;
    m.did = false;
    m.contacted = false;
    m.hit2 = false;
    m.fired = 0;
    m.hdgLock = false;
  }
}

function pickAttack(m, dist, dy) {
  const cd = m.cd;
  const t = m.type;
  if (t === "imp") {
    if (dist < 2.1) return "imp_claw";
    if (dist > 3 && dist < 10 && cd.pounce <= 0) return "imp_pounce";
  } else if (t === "brute") {
    if (dist > 7 && dist < 30 && cd.charge <= 0) return "brute_charge";
    if (dist < 4.6) return Math.random() < 0.6 ? "brute_swing" : "brute_smash";
    if (dist < 7) return "brute_smash";
  } else if (t === "demon") {
    if (dist < 3.7 && Math.abs(dy) < 3.5) return "demon_slash";
    if (dist > 7 && dist < 42 && cd.volley <= 0) return "demon_volley";
    if (dist > 6 && dist < 36 && cd.dive <= 0) return "demon_dive";
  } else if (t === "reaper") {
    if (dist > 6 && dist < 28 && cd.blink <= 0) return "reaper_blink";
    if (dist < 3.4) return Math.random() < 0.22 ? "reaper_spin" : "reaper_slash";
  } else if (t === "warlord") {
    if (dist > 8 && dist < 26 && cd.leap <= 0) return "warlord_leap";
    if (dist < 3.5 && cd.bash <= 0 && Math.random() < 0.3) return "warlord_bash";
    if (dist < 4.4) return "warlord_slash";
  } else if (t === "warlock") {
    if (dist < 6.5 && cd.blink <= 0) return "warlock_blink";
    if (cd.summon <= 0 && dist < 45 && m.summoned !== true) return "warlock_summon";
    if (dist < 38 && cd.pillars <= 0) return "warlock_pillars";
    if (dist > 5 && dist < 45 && cd.orbs <= 0) return "warlock_orbs";
  } else if (t === "titan") {
    if (m.hp < m.maxHp * 0.65 && cd.roar <= 0) return "titan_roar";
    if (dist < 12.5) return Math.random() < 0.5 ? "titan_sweep" : cd.stomp <= 0 ? "titan_stomp" : "titan_sweep";
    if (dist < 26 && cd.stomp <= 0) return "titan_stomp";
    if (dist < 60 && cd.boulder <= 0) return "titan_boulder";
  }
  return null;
}

function inFront(m, px, pz, arc) {
  const yaw = m.mesh.rotation.y;
  const want = Math.atan2(-(px - m.pos.x), -(pz - m.pos.z));
  return Math.abs(wrap(want - yaw)) <= arc / 2;
}

// ------------------------------------------------------------------------------------
export function updateMonster(mgr, m, dt, playerPos, chunkManager) {
  if (m.freeze > 0) { m.freeze -= dt; dt *= 0.06; } // hit-stop: the whole body freezes for a beat on impact
  const def = m.def;
  const p = m.pos;
  const R = m.parts;

  m.phase += dt * (m.type === "imp" ? 10 : 6);
  m.hitFlash = Math.max(0, m.hitFlash - dt);
  m.atkCd = Math.max(0, m.atkCd - dt);
  m.dodgeT = Math.max(0, m.dodgeT - dt);
  for (const k in m.cd) m.cd[k] -= dt;
  m.poise = Math.max(0, m.poise - dt * def.poise * 0.1);
  if (def.guards && m.alert && m.state === "chase") {
    m.guardPhase -= dt;
    if (m.guardPhase <= 0) {
      m.guard = !m.guard;
      m.guardPhase = m.guard ? rnd(1.6, 2.8) : rnd(0.9, 1.8);
      if (!m.guard) m.guardHits = 0;
    }
  } else if (m.state !== "chase") m.guard = false;

  // spawn grow-in
  if (m.spawnT < 0.5) {
    m.spawnT += dt;
    const e = easeOut(Math.min(1, m.spawnT / 0.5));
    m.model.scale.setScalar(m.scale * (0.35 + 0.65 * e));
  }

  if (m.dead) {
    updateDead(mgr, m, dt, chunkManager);
    animateDead(m, dt, 1);
    applyFlash(m);
    return;
  }

  const dx = playerPos.x - p.x;
  const dz = playerPos.z - p.z;
  const dist = Math.hypot(dx, dz) || 0.001;
  const gy = surfaceY(p.x, p.z, p.y);
  const dy = playerPos.y - gy;

  if (m.state === "launched") {
    stepLaunched(mgr, m, dt, chunkManager);
    animateDead(m, dt, 0.35);
    applyFlash(m);
    return;
  }
  if (m.state === "down") {
    m.stateT += dt;
    stepDown(mgr, m, dt, chunkManager);
    animateDead(m, dt, 0.6);
    applyFlash(m);
    if (m.stateT >= m.downFor) enterState(mgr, m, "chase");
    return;
  }
  const aggroR = def.boss ? 140 : 60;
  if (dist < aggroR) m.alert = true;
  else if (dist > 140 && !def.boss) m.alert = false;

  const prevX = p.x,
    prevZ = p.z;
  m.stateT += dt;
  const yaw = m.mesh.rotation.y;
  const wantYaw = Math.atan2(-dx, -dz);
  const Acur = m.atk ? ATK[m.atk] : null;
  const turnRate =
    m.state === "chase" ? 7
    : m.state === "windup" && !m.hdgLock ? (Acur?.reach ? 10 : 5)
    : m.state === "active" && Acur?.lunge && m.stateT < Acur.act * 0.5 ? 8
    : m.state === "recover" ? 1.5
    : 0;
  if (m.alert && turnRate > 0) m.mesh.rotation.y = yaw + wrap(wantYaw - yaw) * Math.min(1, dt * turnRate);

  const speedMul = (m.enraged ? 1.3 : 1) * (m.state === "stagger" ? 0 : 1);

  if (!m.alert) {
    // wander
    m.wander += rnd(-1, 1) * dt * 0.8;
    const wy = m.mesh.rotation.y;
    m.mesh.rotation.y = wy + wrap(m.wander - wy) * Math.min(1, dt * 1.5);
    const sp = def.speed * 0.18;
    moveGround(m, -Math.sin(m.mesh.rotation.y) * sp, -Math.cos(m.mesh.rotation.y) * sp, dt, chunkManager, true);
    m.state = "idle";
  } else {
    if (m.state === "idle") enterState(mgr, m, "chase");
    switch (m.state) {
      case "chase": {
        let tx = dx / dist,
          tz = dz / dist;
        let stopAt = m.type === "brute" ? 2.8 : m.type === "titan" ? 7.5 : m.type === "imp" ? 1.5 : 3.2;
        let sp = def.speed * speedMul;
        if (m.type === "imp") {
          // flank: approach on an offset arc, circle while waiting for the pounce
          const a = Math.atan2(tz, tx) + (dist > 5 ? m.flank * Math.min(1, dist / 12) : m.flank * 1.6);
          tx = Math.cos(a);
          tz = Math.sin(a);
        }
        if (def.flies) {
          // demons keep a firing distance and strafe
          const want = 11;
          const side = Math.sin(m.phase * 0.25) > 0 ? 1 : -1;
          if (dist < want - 2) {
            tx = -tx;
            tz = -tz;
            sp *= 0.6;
          } else if (dist < want + 4) {
            const ox = -tz * side,
              oz = tx * side;
            tx = ox * 0.9;
            tz = oz * 0.9;
            sp *= 0.55;
          }
          stopAt = 0.5;
        }
        if (def.guards && m.guard) sp *= 0.55;
        if (m.type === "reaper") stopAt = 2.2;
        if (m.dodgeT > 0) {
          // sidestep hop
          const side = m.dodgeSide || 1;
          moveGround(m, -dz / dist * side * 9, (dx / dist) * side * 9, dt, chunkManager, def.flies || m.type === "titan");
        } else if (dist > stopAt) {
          moveGround(m, tx * sp, tz * sp, dt, chunkManager, def.flies || m.type === "titan");
        }
        // pick an attack
        if (m.atkCd <= 0 && m.dodgeT <= 0 && !(def.guards && m.guard && dist > 3.6)) {
          const a = pickAttack(m, dist, dy);
          const meleeA = a && ATK[a].reach && ATK[a].arc;
          if (a && (!meleeA || Math.abs(wrap(wantYaw - yaw)) < 0.5 || dist > 9)) {
            m.guard = false;
            m.guardPhase = rnd(0.7, 1.4);
            enterState(mgr, m, "windup", a);
            beginWindup(mgr, m, a, playerPos);
          }
        }
        break;
      }
      case "windup": {
        const A = ATK[m.atk];
        const wnd = A.wind * m.windMul;
        const trackLock = m.atk === "warlord_leap" || m.atk === "warlock_pillars";
        if (trackLock && !m.hdgLock) { m.lockX = playerPos.x; m.lockZ = playerPos.z; }
        if (!m.hdgLock && m.stateT > wnd * (A.reach ? 0.92 : 0.7)) {
          m.hdgLock = true;
          m.lockX = playerPos.x;
          m.lockZ = playerPos.z;
        }
        // chained attacks: keep pressing the player so a combo actually connects
        if (m.windMul < 1 && A.reach && dist > A.reach * 0.65) moveGround(m, (dx / dist) * def.speed * 1.7, (dz / dist) * def.speed * 1.7, dt, chunkManager, def.flies);
        if (m.atk === "demon_dive") {
          m.fy = lerp(m.fy, 7.5, Math.min(1, dt * 5));
        }
        if (m.atk === "brute_charge") {
          // paw the ground, then lock direction
          m.mesh.rotation.y += wrap(wantYaw - m.mesh.rotation.y) * Math.min(1, dt * (m.hdgLock ? 0 : 6));
        }
        if (A.lunge && m.windMul >= 1 && m.stateT < wnd * 0.75) { // anticipation: rock back before the strike
          const yw = m.mesh.rotation.y;
          const v = (A.lunge * 0.4) / (wnd * 0.75);
          moveGround(m, Math.sin(yw) * v, Math.cos(yw) * v, dt, chunkManager, def.flies);
        }
        updateRing(mgr, m, A);
        if (m.stateT >= wnd) {
          enterState(mgr, m, "active");
          onActiveStart(mgr, m, A, playerPos, dist, dy);
        }
        break;
      }
      case "active": {
        const A = ATK[m.atk];
        onActiveTick(mgr, m, A, dt, playerPos, dist, dy, chunkManager);
        if (m.stateT >= A.act) {
          if (m.ring) mgr.releaseRing(m);
          const prev = m.atk;
          const nx = A.next && ATK[A.next];
          if (nx && m.chainN < 3 && dist < (nx.reach || 5) + 1.8 && Math.random() < A.nextP + (m.enraged ? 0.2 : 0)) {
            const n = m.chainN + 1;
            enterState(mgr, m, "windup", A.next);
            m.chainN = n;
            m.windMul = 0.6;
            beginWindup(mgr, m, A.next, playerPos);
            break;
          }
          m.chainN = 0;
          m.windMul = 1;
          enterState(mgr, m, "recover");
          m.recoverFor = ATK[prev].rec * (m.enraged ? 0.7 : 1);
          if (prev === "demon_dive") m.fy = 0.2;
        }
        break;
      }
      case "recover": {
        if (m.atk === "demon_dive") m.fy = lerp(m.fy, 2.5, Math.min(1, dt * 1.2));
        if (m.stateT >= (m.recoverFor || 0.4)) {
          enterState(mgr, m, "chase");
          m.atkCd = (m.type === "imp" ? rnd(0.3, 0.8) : m.type === "titan" ? rnd(0.5, 1.2) : rnd(0.6, 1.4)) * (m.enraged ? 0.6 : 1);
          if (m.pitch) m.pitch = 0;
        }
        break;
      }
      case "stagger": {
        if (m.stateT >= (m.recoverFor || 0.5) && m.stateT >= 0.35) enterState(mgr, m, "chase");
        break;
      }
      default:
        enterState(mgr, m, "chase");
    }
  }

  // residual knockback
  if (m.kx || m.kz) {
    p.x += m.kx * dt;
    p.z += m.kz * dt;
    const d = Math.exp(-7 * dt);
    m.kx *= d;
    m.kz *= d;
    if (Math.abs(m.kx) + Math.abs(m.kz) < 0.05) m.kx = m.kz = 0;
    if (!def.flies && m.type !== "titan") {
      const c = chunkManager.resolveCollision(p.x, p.z, def.radius, p.y);
      if (c.hit) {
        p.x = c.x;
        p.z = c.z;
      }
    }
  }

  separate(mgr, m);

  // giants flatten whatever they walk into
  if (m.type === "titan" && chunkManager?.destruction && m.state !== "stagger") {
    m.crushT = (m.crushT || 0) - dt;
    if (m.crushT <= 0 && (m.state === "chase" || m.state === "windup" || m.state === "active")) {
      m.crushT = 0.25;
      const yw = m.mesh.rotation.y;
      chunkManager.destruction.damageBuildings(p.x - Math.sin(yw) * 3.5, p.z - Math.cos(yw) * 3.5, p.y + 2, 6.5, 1600, -Math.sin(yw), -Math.cos(yw));
    }
  }

  // vertical: ground units follow terrain smoothly, flyers hover
  const g2 = surfaceY(p.x, p.z, p.y);
  if (m.airborneJump) {
    // pounce arc handled in onActiveTick
  } else if (def.flies) {
    if (m.state !== "windup" || m.atk !== "demon_dive") {
      const hov = m.state === "recover" && m.atk === "demon_dive" ? m.fy : m.alert ? (dist > 14 ? 4.2 : 2.4 + Math.sin(m.phase * 0.35) * 0.9) : 2.2;
      if (m.atk !== "demon_dive" || m.state === "chase") m.fy = lerp(m.fy, hov, Math.min(1, dt * 2.2));
    }
    p.y = g2 + m.fy;
  } else {
    p.y = Math.abs(g2 - p.y) > 1.2 ? g2 : lerp(p.y, g2, Math.min(1, dt * 14));
  }

  m.speedNow = Math.hypot(p.x - prevX, p.z - prevZ) / Math.max(dt, 1e-4);
  animateLive(mgr, m, dt, playerPos, dist);
  applyFlash(m);
  void R;
}

function moveGround(m, vx, vz, dt, chunkManager, skipCollision) {
  const p = m.pos;
  p.x += vx * dt;
  p.z += vz * dt;
  if (!skipCollision) {
    const c = chunkManager.resolveCollision(p.x, p.z, m.def.radius, p.y);
    if (c.hit) {
      p.x = c.x;
      p.z = c.z;
      m.blocked = true;
    }
  }
}

function separate(mgr, m) {
  for (let i = 0; i < mgr.monsters.length; i++) {
    const o = mgr.monsters[i];
    if (o === m || !o.active || o.dead) continue;
    const dx = m.pos.x - o.pos.x;
    const dz = m.pos.z - o.pos.z;
    const d = Math.hypot(dx, dz);
    const min = (m.def.radius + o.def.radius) * 0.85;
    if (d < min && d > 0.001) {
      const push = (min - d) * (m.def.mass >= o.def.mass ? 0.25 : 0.6);
      m.pos.x += (dx / d) * push;
      m.pos.z += (dz / d) * push;
    }
  }
}

function applyFlash(m) {
  const f = m.hitFlash > 0 ? m.hitFlash / 0.14 : 0;
  const rage = m.enraged ? 0.18 + Math.sin(m.phase * 1.5) * 0.08 : 0;
  let wg = 0;
  if (m.state === "windup" && m.atk && ATK[m.atk]) {
    const wp = clamp(m.stateT / (ATK[m.atk].wind * (m.windMul || 1)), 0, 1);
    wg = wp * wp * (0.45 + 0.15 * Math.sin(m.phase * 9));
  }
  const k = Math.max(f * 0.85, rage, wg);
  m.mats.body.emissive.setRGB(k, k * 0.28, k * 0.06);
}

// ------------------------------------------------------------------------------------
//  attack beats
// ------------------------------------------------------------------------------------
function beginWindup(mgr, m, a, playerPos) {
  const A = ATK[a];
  m.lockX = playerPos.x;
  m.lockZ = playerPos.z;
  if (A.ring) {
    mgr.claimRing(m, a === "titan_stomp" ? 0xff3b1f : a === "warlock_pillars" ? 0xb04bff : 0xff7a1f);
  }
  if (a === "imp_claw") m.alt = !m.alt;
  if (a === "brute_charge") mgr.hooks.shake(0.1);
  if (a === "titan_roar") mgr.hooks.toast("THE TITAN ROARS!");
  if (a === "demon_dive") m.diveFrom = { x: m.pos.x, z: m.pos.z };
  if (a === "warlord_leap") m.cd.leap = rnd(7, 11);
  if (a === "reaper_blink") m.cd.blink = rnd(3.5, 6);
  // nearby sound-less warning: little ember burst on the weapon
  mgr.hooks.burst(m.pos.x, m.pos.y + m.def.height * 0.7, m.pos.z, 3);
}

function ringCenter(m, A) {
  const yaw = m.mesh.rotation.y;
  if (A === ATK.titan_stomp) return [m.pos.x - Math.sin(yaw) * 3, m.pos.z - Math.cos(yaw) * 3];
  if (A === ATK.warlord_leap || A === ATK.warlock_pillars) return [m.lockX, m.lockZ];
  return [m.pos.x - Math.sin(yaw) * A.reach, m.pos.z - Math.cos(yaw) * A.reach];
}

function updateRing(mgr, m, A) {
  if (!m.ring) return;
  const [cx, cz] = ringCenter(m, A);
  mgr.setRing(m, cx, cz, A.radius, Math.min(1, m.stateT / (A.wind * (m.windMul || 1))));
}

function hitPlayerIfIn(mgr, m, playerPos, dmg, maxD, arc, dy, centerX, centerZ) {
  const cx = centerX ?? m.pos.x;
  const cz = centerZ ?? m.pos.z;
  const d = Math.hypot(playerPos.x - cx, playerPos.z - cz);
  if (d > maxD) return false;
  if (arc && !inFront(m, playerPos.x, playerPos.z, arc)) return false;
  if (Math.abs(dy) > m.def.height + 1.2) return false;
  mgr.hooks.damagePlayer(dmg);
  m.freeze = 0.09;
  return true;
}

// melee damage lands when the weapon actually arrives (a fraction of the active window), tracking the player's current position
const CONTACT = { imp_claw: 0.4, brute_swing: 0.45, brute_backhand: 0.45, demon_slash: 0.25, reaper_slash: 0.4, reaper_slash2: 0.4, warlord_slash: 0.45, warlord_slash2: 0.45, warlord_bash: 0.5, titan_sweep: 0.5 };
const CONTACT_SHAKE = { imp_claw: 0.1, brute_swing: 0.3, brute_backhand: 0.3, demon_slash: 0.12, reaper_slash: 0.12, reaper_slash2: 0.12, warlord_slash: 0.35, warlord_slash2: 0.35, warlord_bash: 0.45, titan_sweep: 0.5 };

function meleeContact(mgr, m, A, playerPos, dy) {
  const id = m.atk;
  const hooks = mgr.hooks;
  const yw = m.mesh.rotation.y;
  const fx = -Math.sin(yw), fz = -Math.cos(yw);
  const reach = A.reach + (id === "imp_claw" ? 0.9 : 1.0);
  if (hitPlayerIfIn(mgr, m, playerPos, A.dmg, reach, (A.arc || 2) * 1.2, dy)) hooks.shake(CONTACT_SHAKE[id] || 0.2);
  const cm = mgr.chunkManager?.destruction;
  const tipX = m.pos.x + fx * Math.min(A.reach, 4) * 0.8, tipZ = m.pos.z + fz * Math.min(A.reach, 4) * 0.8;
  if (id === "titan_sweep") cm?.damageBuildings(m.pos.x + fx * 8, m.pos.z + fz * 8, m.pos.y + 3, 8, 1800, fx, fz);
  else if (id.startsWith("warlord_slash")) { cm?.damageBuildings(tipX, tipZ, m.pos.y + 1.5, 3, 260, fx, fz); hooks.burst(tipX, m.pos.y + 1.2, tipZ, 8); }
  else if (id === "warlord_bash") hooks.burst(tipX, m.pos.y + 1.4, tipZ, 10);
  else if (id.startsWith("reaper_slash")) hooks.burst(tipX, m.pos.y + 1.2, tipZ, 4);
  else if (id.startsWith("brute_")) { hooks.burst(tipX, m.pos.y + 1.0, tipZ, 8); cm?.spawnDust(tipX, m.pos.y + 0.3, tipZ, 3, 3, 1); }
}

function onActiveStart(mgr, m, A, playerPos, dist, dy) {
  const id = m.atk;
  const hooks = mgr.hooks;
  if (SW[id]) mgr.swoosh?.(m, SW[id]);
  if (id === "imp_claw") {
  } else if (id === "imp_pounce") {
    m.cd.pounce = rnd(4, 7);
    m.jump0 = { x: m.pos.x, y: m.pos.y, z: m.pos.z };
    m.jump1 = { x: m.lockX, z: m.lockZ };
    m.airborneJump = true;
  } else if (id === "brute_smash") {
    const [cx, cz] = ringCenter(m, A);
    hooks.burst(cx, surfaceY(cx, cz, m.pos.y) + 0.3, cz, 22);
    hooks.shake(0.45);
    const grounded = dy < 1.3;
    const d = Math.hypot(playerPos.x - cx, playerPos.z - cz);
    if (grounded && d < A.radius) hooks.damagePlayer(Math.round(A.dmg * (1 - (d / A.radius) * 0.5)));
    mgr.chunkManager?.destruction?.damageBuildings(cx, cz, m.pos.y + 1, 5.5, 420);
    mgr.chunkManager?.destruction?.spawnDust(cx, m.pos.y + 0.3, cz, 5, 4, 1.5);
  } else if (id === "brute_swing") {
  } else if (id === "brute_charge") {
    m.cd.charge = rnd(8, 13);
    m.chargeHit = false;
    m.chargeDir = m.mesh.rotation.y;
    hooks.shake(0.15);
  } else if (id === "demon_slash") {
  } else if (id === "demon_volley") {
    m.cd.volley = rnd(4, 6.5);
  } else if (id === "demon_dive") {
    m.cd.dive = rnd(7, 11);
    m.dive0 = { x: m.pos.x, y: m.pos.y, z: m.pos.z };
    m.dive1 = { x: m.lockX, z: m.lockZ };
  } else if (id === "titan_stomp") {
    m.cd.stomp = rnd(5, 8) * (m.enraged ? 0.6 : 1);
    const [cx, cz] = ringCenter(m, A);
    hooks.explosionFX({ x: cx, y: surfaceY(cx, cz, m.pos.y), z: cz });
    hooks.shake(0.8);
    mgr.chunkManager?.destruction?.damageBuildings(m.pos.x, m.pos.z, m.pos.y + 1, 17, 900);
    mgr.chunkManager?.destruction?.spawnDust(cx, m.pos.y + 0.3, cz, 10, 9, 2);
    const d = Math.hypot(playerPos.x - m.pos.x, playerPos.z - m.pos.z);
    // the shockwave rolls along the ground: jump over it to avoid it
    if (dy < 1.3 && d < A.radius) hooks.damagePlayer(Math.round(A.dmg * (1 - d / A.radius) + 8));
    if (m.enraged) m.atkCd = 0.1;
  } else if (id === "titan_sweep") {
    hooks.shake(0.5);
    {
      const yw = m.mesh.rotation.y;
      mgr.chunkManager?.destruction?.damageBuildings(m.pos.x - Math.sin(yw) * 8, m.pos.z - Math.cos(yw) * 8, m.pos.y + 3, 8, 1800, -Math.sin(yw), -Math.cos(yw));
    }
  } else if (id === "titan_boulder") {
    m.cd.boulder = rnd(4, 7);
    mgr.launchFireball(m.pos.x - Math.sin(m.mesh.rotation.y) * 3, m.pos.y + 6.5, m.pos.z - Math.cos(m.mesh.rotation.y) * 3, playerPos, { speed: 26, dmg: 30, size: 2.4, pitchComp: true });
    hooks.shake(0.3);
  } else if (id === "reaper_slash" || id === "reaper_slash2") {
    hooks.burst(m.pos.x - Math.sin(m.mesh.rotation.y) * 1.8, m.pos.y + 1.2, m.pos.z - Math.cos(m.mesh.rotation.y) * 1.8, 4);
  } else if (id === "reaper_spin") {
    m.spinHit = 0;
  } else if (id === "reaper_blink") {
    // vanish and reappear behind the target
    const ux = (playerPos.x - m.pos.x) / (dist || 1), uz = (playerPos.z - m.pos.z) / (dist || 1);
    hooks.burst(m.pos.x, m.pos.y + 1, m.pos.z, 18);
    let nx = playerPos.x + ux * 2.4, nz = playerPos.z + uz * 2.4;
    if (mgr.chunkManager?.resolveCollision(nx, nz, m.def.radius, m.pos.y).hit) { nx = playerPos.x - ux * 2.4; nz = playerPos.z - uz * 2.4; }
    m.pos.x = nx; m.pos.z = nz; m.pos.y = surfaceY(nx, nz, m.pos.y);
    m.mesh.rotation.y = Math.atan2(-(playerPos.x - nx), -(playerPos.z - nz));
    hooks.burst(nx, m.pos.y + 1, nz, 18);
  } else if (id === "warlord_slash" || id === "warlord_slash2") {
    mgr.chunkManager?.destruction?.damageBuildings(m.pos.x - Math.sin(m.mesh.rotation.y) * 3, m.pos.z - Math.cos(m.mesh.rotation.y) * 3, m.pos.y + 1.5, 3, 260, -Math.sin(m.mesh.rotation.y), -Math.cos(m.mesh.rotation.y));
  } else if (id === "warlord_bash") {
    m.cd.bash = rnd(5, 8);
    hooks.burst(m.pos.x - Math.sin(m.mesh.rotation.y) * 2.4, m.pos.y + 1.4, m.pos.z - Math.cos(m.mesh.rotation.y) * 2.4, 10);
  } else if (id === "warlord_leap") {
    m.jump0 = { x: m.pos.x, y: m.pos.y, z: m.pos.z };
    m.jump1 = { x: m.lockX, z: m.lockZ };
    m.airborneJump = true;
  } else if (id === "warlock_orbs") {
    m.cd.orbs = rnd(3.5, 5.5);
  } else if (id === "warlock_pillars") {
    m.cd.pillars = rnd(6, 9);
    const cx = m.lockX, cz = m.lockZ;
    const gy = surfaceY(cx, cz, m.pos.y);
    hooks.explosionFX({ x: cx, y: gy, z: cz });
    hooks.shake(0.5);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.28; hooks.burst(cx + Math.cos(a) * 3, gy + 0.5, cz + Math.sin(a) * 3, 10); }
    mgr.chunkManager?.destruction?.spawnDust(cx, gy + 0.3, cz, 6, 5, 1.5);
    mgr.chunkManager?.destruction?.damageBuildings(cx, cz, gy + 1, 4, 500);
    const d = Math.hypot(playerPos.x - cx, playerPos.z - cz);
    if (d < A.radius && dy < 2.5) hooks.damagePlayer(Math.round(A.dmg * (1 - (d / A.radius) * 0.4)));
  } else if (id === "warlock_blink") {
    m.cd.blink = rnd(5, 8);
    hooks.burst(m.pos.x, m.pos.y + 1.2, m.pos.z, 20);
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * 6.28, r = 13 + Math.random() * 6;
      const nx = playerPos.x + Math.cos(a) * r, nz = playerPos.z + Math.sin(a) * r;
      if (mgr.chunkManager?.resolveCollision(nx, nz, 1.5, m.pos.y).hit) continue;
      m.pos.x = nx; m.pos.z = nz; m.pos.y = surfaceY(nx, nz, m.pos.y) + m.fy;
      break;
    }
    hooks.burst(m.pos.x, m.pos.y + 1.2, m.pos.z, 20);
  } else if (id === "warlock_summon") {
    m.cd.summon = rnd(18, 26);
    hooks.shake(0.3);
    const near = mgr.monsters.filter((q) => q.active && !q.dead && q.type === "imp").length;
    if (near < 6) for (let i = 0; i < 2; i++) { const a = m.mesh.rotation.y + Math.PI * (0.6 + i * 0.8); mgr.spawnMonster("imp", m.pos.x + Math.cos(a) * 6, m.pos.z + Math.sin(a) * 6, null); }
  } else if (id === "titan_roar") {
    m.cd.roar = 22;
    hooks.shake(0.6);
    for (let i = 0; i < 3; i++) {
      const a = m.mesh.rotation.y + Math.PI * 0.7 + i * 1.2;
      mgr.spawnMonster("imp", m.pos.x + Math.cos(a) * 9, m.pos.z + Math.sin(a) * 9, null);
    }
  }
  void dist;
}

function onActiveTick(mgr, m, A, dt, playerPos, dist, dy, chunkManager) {
  const id = m.atk;
  const p = m.pos;
  const t = clamp(m.stateT / A.act, 0, 1);
  const CT = CONTACT[id];
  if (CT !== undefined && !m.contacted && t >= CT) {
    m.contacted = true;
    meleeContact(mgr, m, A, playerPos, dy);
  }
  if (A.lunge && dist > 1.5) { // the whole body drives into the strike
    const yw = m.mesh.rotation.y;
    const v = 2 * (A.lunge / A.act) * (1 - t);
    moveGround(m, -Math.sin(yw) * v, -Math.cos(yw) * v, dt, chunkManager, m.def.flies);
  }
  if (id === "imp_pounce") {
    const a = m.jump0,
      b = m.jump1;
    p.x = lerp(a.x, b.x, t);
    p.z = lerp(a.z, b.z, t);
    const gy = surfaceY(p.x, p.z, a.y);
    p.y = lerp(a.y, gy, t) + Math.sin(t * Math.PI) * 2.3;
    m.mesh.rotation.y += wrap(Math.atan2(-(b.x - a.x), -(b.z - a.z)) - m.mesh.rotation.y) * Math.min(1, dt * 12);
    if (t >= 1 && !m.did) {
      m.did = true;
      m.airborneJump = false;
      hitPlayerIfIn(mgr, m, playerPos, ATK.imp_pounce.dmg, ATK.imp_pounce.reach, 0, dy);
    }
  } else if (id === "brute_charge") {
    const sp = A.speed * (m.enraged ? 1.2 : 1);
    const vx = -Math.sin(m.chargeDir) * sp,
      vz = -Math.cos(m.chargeDir) * sp;
    p.x += vx * dt;
    p.z += vz * dt;
    m.mesh.rotation.y = m.chargeDir;
    if (Math.random() < dt * 14) mgr.hooks.burst(p.x, p.y + 0.2, p.z, 2);
    if (!m.chargeHit && Math.hypot(playerPos.x - p.x, playerPos.z - p.z) < m.def.radius + 1.3 && dy < m.def.height) {
      m.chargeHit = true;
      mgr.hooks.damagePlayer(A.dmg);
      mgr.hooks.shake(0.5);
    }
    const c = chunkManager.resolveCollision(p.x, p.z, m.def.radius, p.y);
    if (c.hit) {
      // crashed into a building: stunned
      p.x = c.x;
      p.z = c.z;
      mgr.hooks.shake(0.6);
      mgr.hooks.burst(p.x, p.y + 1.5, p.z, 24);
      mgr.chunkManager?.destruction?.damageBuildings(p.x - Math.sin(m.chargeDir) * 2, p.z - Math.cos(m.chargeDir) * 2, p.y + 1, 3.5, 1500, -Math.sin(m.chargeDir), -Math.cos(m.chargeDir));
      enterState(mgr, m, "stagger");
      m.recoverFor = 1.8;
      m.stateT = 0;
      m.poise = 0;
    }
  } else if (id === "demon_volley") {
    const shots = [0, 0.3, 0.6];
    while (m.fired < 3 && m.stateT >= shots[m.fired]) {
      const spread = (m.fired - 1) * 0.16;
      const yaw = m.mesh.rotation.y;
      const tgt = { x: playerPos.x + Math.cos(yaw) * spread * dist, y: playerPos.y, z: playerPos.z - Math.sin(yaw) * spread * dist };
      mgr.launchFireball(p.x - Math.sin(yaw) * 1.2, p.y + 2.2, p.z - Math.cos(yaw) * 1.2, tgt, { speed: 22, dmg: 14, size: 1 });
      m.fired++;
    }
  } else if (id === "demon_dive") {
    const a = m.dive0,
      b = m.dive1;
    const e = easeIn(t);
    p.x = lerp(a.x, b.x, e);
    p.z = lerp(a.z, b.z, e);
    const gy = surfaceY(p.x, p.z, p.y);
    p.y = lerp(a.y, gy + 0.6, e);
    m.fy = p.y - gy;
    m.mesh.rotation.y += wrap(Math.atan2(-(b.x - a.x), -(b.z - a.z)) - m.mesh.rotation.y) * Math.min(1, dt * 14);
    m.pitch = 1.0;
    if (!m.did && Math.hypot(playerPos.x - p.x, playerPos.z - p.z) < A.reach && Math.abs(playerPos.y - p.y) < 3) {
      m.did = true;
      mgr.hooks.damagePlayer(A.dmg);
      mgr.hooks.shake(0.35);
    }
    if (t >= 1 && !m.did) {
      m.did = true;
      mgr.hooks.burst(p.x, p.y, p.z, 14);
    }
  } else if (id === "reaper_spin") {
    m.mesh.rotation.y += dt * 26;
    p.x -= Math.sin(m.mesh.rotation.y) * 0; // spin on the spot
    if (m.spinHit < 2 && m.stateT > 0.12 + m.spinHit * 0.22) {
      m.spinHit++;
      hitPlayerIfIn(mgr, m, playerPos, A.dmg * 0.6, A.reach, 0, dy);
      mgr.hooks.burst(p.x, p.y + 1, p.z, 6);
    }
  } else if (id === "warlock_orbs") {
    const times = [0, 0.2, 0.4, 0.6, 0.8];
    while (m.fired < 5 && m.stateT >= times[m.fired]) {
      const yaw = m.mesh.rotation.y;
      const sp = (m.fired - 2) * 0.2;
      const tgt = { x: playerPos.x + Math.cos(yaw) * sp * dist, y: playerPos.y, z: playerPos.z - Math.sin(yaw) * sp * dist };
      mgr.launchFireball(p.x - Math.sin(yaw) * 1.1, p.y + 2.5, p.z - Math.cos(yaw) * 1.1, tgt, { speed: 17, dmg: 10, size: 0.95 });
      m.fired++;
    }
  } else if (id === "warlord_leap") {
    const a = m.jump0, b = m.jump1;
    p.x = lerp(a.x, b.x, t);
    p.z = lerp(a.z, b.z, t);
    const gy = surfaceY(p.x, p.z, a.y);
    p.y = lerp(a.y, gy, t) + Math.sin(t * Math.PI) * 5.2;
    m.mesh.rotation.y += wrap(Math.atan2(-(b.x - a.x), -(b.z - a.z)) - m.mesh.rotation.y) * Math.min(1, dt * 12);
    if (t >= 1 && !m.did) {
      m.did = true;
      m.airborneJump = false;
      const hooks = mgr.hooks;
      hooks.explosionFX({ x: p.x, y: gy, z: p.z });
      hooks.shake(0.7);
      mgr.chunkManager?.destruction?.damageBuildings(p.x, p.z, gy + 1, 7, 900);
      mgr.chunkManager?.destruction?.spawnDust(p.x, gy + 0.3, p.z, 8, 7, 2);
      const d = Math.hypot(playerPos.x - p.x, playerPos.z - p.z);
      if (dy < 1.4 && d < A.radius) hooks.damagePlayer(Math.round(A.dmg * (1 - (d / A.radius) * 0.5)));
    }
  } else if (id === "demon_slash") {
    if (!m.hit2 && m.stateT > 0.17) {
      m.hit2 = true;
      hitPlayerIfIn(mgr, m, playerPos, A.dmg - 3, A.reach, A.arc, dy);
    }
  }
}

// ------------------------------------------------------------------------------------
//  death physics
// ------------------------------------------------------------------------------------
function bodyCollide(mgr, m, dt, chunkManager, dmgSelf) {
  const p = m.pos;
  const def = m.def;
  if (def.boss) return;
  const c = chunkManager.resolveCollision(p.x, p.z, def.radius, p.y);
  if (!c.hit) return;
  let nx = c.x - p.x;
  let nz = c.z - p.z;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  const speed = Math.hypot(m.vx, m.vz);
  const vn = m.vx * nx + m.vz * nz;
  p.x = c.x;
  p.z = c.z;
  if (vn < 0 && speed > 3) {
    // bounce off the wall, hurting the wall (and the monster)
    m.vx -= (1 + 0.35) * vn * nx;
    m.vz -= (1 + 0.35) * vn * nz;
    const energy = def.mass * speed * speed * 1.3;
    chunkManager.destruction?.damageBuildings(p.x - nx * (def.radius + 0.3), p.z - nz * (def.radius + 0.3), p.y + 1, def.radius + 1.6, energy, -nx, -nz);
    mgr.hooks.burst(p.x, p.y + 1, p.z, 10);
    mgr.hooks.shake(Math.min(0.55, speed / 35));
    if (dmgSelf) {
      m.hp -= Math.max(0, speed - 7) * def.mass * 1.6;
      m.hitFlash = 0.12;
      if (m.hp <= 0 && !m.dead) killMonster(mgr, m, -nx, -nz, 60, 8);
    }
    m.vy = Math.max(m.vy, 2 + speed * 0.12);
    m.spinX = rnd(-6, 6);
  }
}

function stepLaunched(mgr, m, dt, chunkManager) {
  const p = m.pos;
  const def = m.def;
  m.launchT += dt;
  m.vy -= 24 * dt;
  p.x += m.vx * dt;
  p.z += m.vz * dt;
  p.y += m.vy * dt;
  m.mesh.rotation.x += (m.spinX || 0) * dt;
  m.mesh.rotation.z += (m.spinZ || 0) * dt;
  bodyCollide(mgr, m, dt, chunkManager, true);
  if (m.dead) return;
  const gy = surfaceY(p.x, p.z, p.y);
  const rest = def.flies ? 0.3 : def.height * 0.18;
  if (p.y <= gy + rest && m.vy < 0) {
    p.y = gy + rest;
    if (m.vy < -7) {
      m.vy = -m.vy * 0.3;
      m.vx *= 0.6;
      m.vz *= 0.6;
      mgr.hooks.burst(p.x, p.y, p.z, 8);
      mgr.chunkManager?.destruction?.spawnDust(p.x, p.y, p.z, 2, 2.5, 1);
      m.hp -= Math.abs(m.vy) * 1.2;
      if (m.hp <= 0) {
        killMonster(mgr, m, m.vx * 0.1, m.vz * 0.1, 30, 4);
        return;
      }
    } else {
      m.vy = 0;
      knockDown(mgr, m, m.vx * 0.05, m.vz * 0.05, def.mass >= 2 ? 1.6 : 1.0);
      m.kx = m.vx * 0.5;
      m.kz = m.vz * 0.5;
    }
  }
}

function stepDown(mgr, m, dt, chunkManager) {
  const p = m.pos;
  const def = m.def;
  if (m.kx || m.kz) {
    p.x += m.kx * dt;
    p.z += m.kz * dt;
    const f = Math.exp(-5 * dt);
    m.kx *= f;
    m.kz *= f;
    if (!def.flies) bodyCollide(mgr, m, dt, chunkManager, false);
  }
  const gy = surfaceY(p.x, p.z, p.y);
  const rest = def.flies ? 0.3 : def.height * 0.12;
  p.y = lerp(p.y, gy + rest, Math.min(1, dt * 12));
  m.mesh.rotation.x = lerp(wrap(m.mesh.rotation.x), m.fallX, Math.min(1, dt * 9));
  m.mesh.rotation.z = lerp(wrap(m.mesh.rotation.z), m.fallZ || 0, Math.min(1, dt * 9));
  // last 0.4s: push back up
  if (m.stateT > m.downFor - 0.4) {
    const e = (m.stateT - (m.downFor - 0.4)) / 0.4;
    m.mesh.rotation.x = lerp(m.mesh.rotation.x, 0, e);
    m.mesh.rotation.z = lerp(m.mesh.rotation.z, 0, e);
  }
}

function updateDead(mgr, m, dt, chunkManager) {
  m.deadT += dt;
  const p = m.pos;
  const gy = surfaceY(p.x, p.z, p.y);
  const rest = m.def.flies ? 0.35 : m.def.height * 0.12;
  m.vy -= 24 * dt;
  p.x += m.vx * dt;
  p.z += m.vz * dt;
  p.y += m.vy * dt;
  const airborne = p.y > gy + rest + 0.25;
  if (airborne && !m.def.boss) {
    // tumbling flight
    m.mesh.rotation.x += (m.spinX || 0) * dt;
    m.mesh.rotation.z += (m.spinZ || 0) * dt;
  } else {
    const k = 1 - Math.exp(-(m.def.mass >= 2 ? 3 : 7) * dt);
    m.mesh.rotation.x = lerp(wrap(m.mesh.rotation.x), m.fallX, k);
    m.mesh.rotation.z = lerp(wrap(m.mesh.rotation.z), m.fallZ, k);
  }
  m.mesh.rotation.y += (m.spin || 0) * dt * Math.max(0, 1 - m.deadT * 0.6);
  if (chunkManager) bodyCollide(mgr, m, dt, chunkManager, false);
  if (p.y <= gy + rest) {
    p.y = gy + rest;
    if (m.vy < -4) {
      m.vy = -m.vy * 0.32;
      m.vx *= 0.7;
      m.vz *= 0.7;
      m.spinX *= 0.5;
      m.spinZ *= 0.5;
      jointKick(m, Math.min(9, -m.vy * 0.5 + 2));
      mgr.hooks.burst(p.x, p.y + 0.3, p.z, m.def.boss ? 14 : 6);
      chunkManager?.destruction?.spawnDust(p.x, p.y, p.z, m.def.mass >= 2 ? 4 : 2, m.def.mass >= 2 ? 4 : 2, 1);
      if (m.def.mass >= 2) mgr.hooks.shake(m.def.boss ? 0.5 : 0.3);
    } else {
      m.vy = 0;
      const f = Math.exp(-3.2 * dt); // long slide
      m.vx *= f;
      m.vz *= f;
    }
  }
  if (m.deadT < 0.9 && Math.random() < dt * 18) mgr.hooks.burst(p.x, p.y + m.def.height * 0.5, p.z, 2);
  // fade out
  if (m.deadT > 7) {
    const s = Math.max(0, 1 - (m.deadT - 7) / 1.2);
    m.model.scale.setScalar(Math.max(0.01, m.scale * s));
    if (s <= 0.02) {
      m.mesh.rotation.set(0, m.mesh.rotation.y, 0);
      mgr.freeMonster(m);
    }
  }
}

// ---- Jointed ragdoll: every bone is a damped spring with its own angular velocity.
// Limbs hang along local gravity, lag behind body acceleration (inertia), respect
// joint limits (elbows/knees only bend one way) and get kicked on every impact.
const _q = new THREE.Quaternion();
const _g = new THREE.Vector3();
const JOINTS = {
  //            parent-hang, looseness, K,  limits [minX,maxX,minZ,maxZ]
  armL: { hang: 1, loose: 1.0, k: 34, lim: [-2.2, 2.2, -2.0, 0.5], rest: [0.3, 0, -0.4] },
  armR: { hang: 1, loose: 1.0, k: 34, lim: [-2.2, 2.2, -0.5, 2.0], rest: [0.3, 0, 0.4] },
  foreL: { hang: 0, loose: 1.5, k: 22, lim: [0.05, 2.5, -0.2, 0.2], rest: [0.5, 0, 0] },
  foreR: { hang: 0, loose: 1.5, k: 22, lim: [0.05, 2.5, -0.2, 0.2], rest: [0.4, 0, 0] },
  legL: { hang: 1, loose: 0.7, k: 40, lim: [-1.5, 1.1, -0.9, 0.3], rest: [-0.3, 0, -0.2] },
  legR: { hang: 1, loose: 0.7, k: 40, lim: [-1.5, 1.1, -0.3, 0.9], rest: [0.2, 0, 0.2] },
  shinL: { hang: 0, loose: 1.4, k: 24, lim: [-2.5, -0.05, -0.1, 0.1], rest: [-0.5, 0, 0] },
  shinR: { hang: 0, loose: 1.4, k: 24, lim: [-2.5, -0.05, -0.1, 0.1], rest: [-0.7, 0, 0] },
  head: { hang: 0.5, loose: 1.2, k: 30, lim: [-0.9, 1.0, -0.8, 0.8], rest: [0.3, 0, 0.2] },
  jaw: { hang: 0, loose: 2.0, k: 26, lim: [0, 0.95, 0, 0], rest: [0.5, 0, 0] },
  handL: { hang: 0, loose: 2.2, k: 16, lim: [-1.3, 1.3, -0.7, 0.7], rest: [0.25, 0, 0] },
  handR: { hang: 0, loose: 2.2, k: 16, lim: [-1.3, 1.3, -0.7, 0.7], rest: [0.25, 0, 0] },
  footL: { hang: 0, loose: 1.6, k: 22, lim: [-1.0, 1.0, -0.25, 0.25], rest: [0.2, 0, 0] },
  footR: { hang: 0, loose: 1.6, k: 22, lim: [-1.0, 1.0, -0.25, 0.25], rest: [0.2, 0, 0] },
  wingL: { hang: 0.4, loose: 1.2, k: 16, lim: [-0.8, 0.8, 0.1, 1.6], rest: [0, 0, 0.6] },
  wingR: { hang: 0.4, loose: 1.2, k: 16, lim: [-0.8, 0.8, -1.6, -0.1], rest: [0, 0, -0.6] },
};

function jointState(m, name) {
  m.jt = m.jt || {};
  return (m.jt[name] = m.jt[name] || { vx: 0, vz: 0 });
}

// angular kick to the whole skeleton (impact, bounce, landing)
export function jointKick(m, power) {
  const R = m.parts;
  if (!R) return;
  const names = Object.keys(JOINTS);
  for (const n of names) {
    if (!R[n]) continue;
    const j = jointState(m, n);
    j.vx += rnd(-1, 1) * power * JOINTS[n].loose;
    j.vz += rnd(-1, 1) * power * JOINTS[n].loose;
  }
  if (R.tail) {
    m.tailV = m.tailV || R.tail.map(() => 0);
    for (let i = 0; i < m.tailV.length; i++) m.tailV[i] += rnd(-1, 1) * power * 0.8;
  }
}

function animateDead(m, dt, w = 1) {
  const R = m.parts;
  dt = Math.min(dt, 0.033);
  // body acceleration in model-local space (drives limb inertia)
  const p = m.pos;
  if (!m.jPrev) m.jPrev = { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0 };
  const J = m.jPrev;
  const vx = (p.x - J.x) / dt, vy = (p.y - J.y) / dt, vz = (p.z - J.z) / dt;
  let ax = (vx - J.vx) / dt, ay = (vy - J.vy) / dt, az = (vz - J.vz) / dt;
  J.x = p.x; J.y = p.y; J.z = p.z; J.vx = vx; J.vy = vy; J.vz = vz;
  const lim = 90;
  ax = clamp(ax, -lim, lim); ay = clamp(ay, -lim, lim); az = clamp(az, -lim, lim);
  _q.copy(m.mesh.quaternion).invert();
  _g.set(ax, ay, az).applyQuaternion(_q); // accel in local space
  const lax = _g.x, lay = _g.y, laz = _g.z;
  _g.set(0, -1, 0).applyQuaternion(_q); // gravity direction in local space
  const hx = Math.atan2(-_g.z, -_g.y);
  const hz = Math.atan2(_g.x, Math.hypot(_g.y, _g.z));
  const stiff = 0.45 + w * 1.4; // alive-but-down (w<1) holds its limbs more firmly
  const damp = 3.2 + w * 1.5;
  const L = m.limp;

  for (const name in JOINTS) {
    const b = R[name];
    if (!b) continue;
    const d = JOINTS[name];
    const j = jointState(m, name);
    const tx = d.rest[0] + (d.hang ? (hx * d.hang * (L ? 1 : 0.9)) : 0) * 0.85;
    const tz = d.rest[2] + (d.hang ? hz * d.hang * 0.85 : 0);
    // spring toward hanging pose + inertial lag
    j.vx += ((tx - b.rotation.x) * d.k * stiff + laz * 0.09 * d.loose - lay * 0.0) * dt;
    j.vz += ((tz - b.rotation.z) * d.k * stiff - lax * 0.09 * d.loose) * dt;
    const f = Math.exp(-damp * dt);
    j.vx *= f; j.vz *= f;
    b.rotation.x += j.vx * dt;
    b.rotation.z += j.vz * dt;
    // joint limits with a little bounce
    if (b.rotation.x < d.lim[0]) { b.rotation.x = d.lim[0]; if (j.vx < 0) j.vx *= -0.35; }
    else if (b.rotation.x > d.lim[1]) { b.rotation.x = d.lim[1]; if (j.vx > 0) j.vx *= -0.35; }
    if (d.lim[2] !== d.lim[3]) {
      if (b.rotation.z < d.lim[2]) { b.rotation.z = d.lim[2]; if (j.vz < 0) j.vz *= -0.35; }
      else if (b.rotation.z > d.lim[3]) { b.rotation.z = d.lim[3]; if (j.vz > 0) j.vz *= -0.35; }
    }
    b.rotation.y = lerp(b.rotation.y, 0, Math.min(1, dt * 4));
  }
  // spine / torso droops under gravity
  if (R.torso) R.torso.rotation.x = lerp(R.torso.rotation.x, 0.2 + clamp(laz * 0.004, -0.4, 0.4), Math.min(1, dt * 5));
  m.model.rotation.x = lerp(m.model.rotation.x, 0, Math.min(1, dt * 7) * w);
  // tail: chain of lagging segments (each follows the one before)
  if (R.tail) {
    m.tailV = m.tailV || R.tail.map(() => 0);
    for (let i = 0; i < R.tail.length; i++) {
      const t = R.tail[i];
      const prev = i === 0 ? 0 : R.tail[i - 1].rotation.z;
      m.tailV[i] += ((prev * 0.6 - t.rotation.z) * 30 - lax * 0.06 * (1 + i * 0.3)) * dt;
      m.tailV[i] *= Math.exp(-3 * dt);
      t.rotation.z = clamp(t.rotation.z + m.tailV[i] * dt, -0.7, 0.7);
      t.rotation.x = lerp(t.rotation.x, 0.1 + hx * 0.2, Math.min(1, dt * 4));
    }
  }
}

// ------------------------------------------------------------------------------------
//  procedural animation for living monsters
// ------------------------------------------------------------------------------------
function animateLive(mgr, m, dt, playerPos, dist) {
  const R = m.parts;
  const type = m.type;
  const def = m.def;
  const v = clamp(m.speedNow / (def.speed || 5), 0, 1.4);
  const ph = m.phase;
  const k = Math.min(1, dt * 14);
  const rage = m.enraged ? 1.25 : 1;
  const st = m.state;
  const A = m.atk ? ATK[m.atk] : null;
  const wt = st === "windup" && A ? clamp(m.stateT / (A.wind * (m.windMul || 1)), 0, 1) : st === "active" || st === "recover" ? 1 : 0;
  const at = st === "active" && A ? clamp(m.stateT / A.act, 0, 1) : st === "recover" ? 1 : 0;

  const sw = Math.sin(ph * rage);
  const hunch = type === "imp" ? 0.4 : type === "brute" ? 0.25 : type === "titan" ? 0.18 : 0.08;

  // base locomotion targets
  const T = {
    legL: sw * 0.75 * v,
    legR: -sw * 0.75 * v,
    shinL: -Math.max(0, Math.cos(ph * rage)) * 0.95 * v - 0.08,
    shinR: -Math.max(0, -Math.cos(ph * rage)) * 0.95 * v - 0.08,
    armL: -sw * 0.7 * v + 0.05,
    armR: sw * 0.7 * v + 0.05,
    foreL: 0.3 + 0.2 * v,
    foreR: 0.3 + 0.2 * v,
    armLz: type === "titan" || type === "brute" ? -0.12 : -0.05,
    armRz: type === "titan" || type === "brute" ? 0.12 : 0.05,
    torsoX: hunch + v * 0.14,
    torsoY: sw * 0.1 * v,
    headX: 0,
    headY: 0,
    jaw: 0.04 + Math.sin(ph * 0.7) * 0.03,
    hipsY: 0,
    modelX: 0,
  };
  const idleBreath = Math.sin(ph * 0.3) * 0.03;
  T.torsoX += idleBreath;

  if (def.flies) {
    // hovering legs dangle, arms relaxed
    T.legL = 0.25 + Math.sin(ph * 0.4) * 0.1;
    T.legR = 0.1 + Math.sin(ph * 0.4 + 1) * 0.1;
    T.shinL = -0.5;
    T.shinR = -0.4;
    T.torsoX = 0.12 + v * 0.35;
  }

  // ---------------- attack overlays ----------------
  if (A && (st === "windup" || st === "active" || st === "recover")) {
    const w = easeOut(wt);
    const s = st === "windup" ? 0 : easeOut(at);
    const rec = st === "recover" ? clamp(m.stateT / (m.recoverFor || 0.5), 0, 1) : 0;
    const settle = (a, b) => lerp(a, b, rec); // ease back to locomotion during recover
    switch (m.atk) {
      case "imp_claw": {
        const hand = m.alt ? "L" : "R";
        const back = -1.0,
          fwd = 1.7;
        const val = st === "windup" ? lerp(0.1, back, w) : lerp(back, fwd, s);
        const bend = st === "windup" ? lerp(0.3, 1.4, w) : lerp(1.4, 0.2, s);
        T["arm" + hand] = settle(val, T["arm" + hand]);
        T["fore" + hand] = settle(bend, T["fore" + hand]);
        T.torsoY = settle((hand === "R" ? 1 : -1) * (st === "windup" ? lerp(0, 0.6, w) : lerp(0.6, -0.5, s)), T.torsoY);
        T.torsoX = settle(0.7, T.torsoX);
        T.jaw = 0.5;
        break;
      }
      case "imp_pounce": {
        if (st === "windup") {
          T.hipsY = -0.3 * w;
          T.torsoX = lerp(T.torsoX, 0.95, w);
          T.armL = T.armR = lerp(T.armL, -0.9, w);
          T.legL = T.legR = lerp(T.legL, 1.1, w);
          T.shinL = T.shinR = lerp(T.shinL, -1.9, w);
        } else {
          T.armL = T.armR = settle(2.4, 0);
          T.foreL = T.foreR = 0.1;
          T.legL = T.legR = settle(-0.7, 0);
          T.shinL = T.shinR = -0.2;
          T.torsoX = settle(0.5, T.torsoX);
          T.jaw = 0.6;
        }
        break;
      }
      case "brute_smash": {
        if (st === "windup") {
          T.armL = lerp(T.armL, 2.85, w);
          T.armR = lerp(T.armR, 2.65, w);
          T.foreL = 0.3;
          T.foreR = lerp(T.foreR, 0.4, w);
          T.torsoX = lerp(T.torsoX, -0.4, w);
          T.headX = -0.3 * w;
          T.jaw = 0.5 * w;
          T.armLz = lerp(T.armLz, -0.25, w);
        } else {
          T.armL = settle(lerp(2.85, 0.4, s), T.armL);
          T.armR = settle(lerp(2.65, 0.3, s), T.armR);
          T.foreR = settle(lerp(0.4, 0.8, s), T.foreR);
          T.torsoX = settle(lerp(-0.4, 0.85, s), T.torsoX);
          T.headX = 0.2 * s;
          T.jaw = 0.4;
        }
        break;
      }
      case "brute_swing": {
        if (st === "windup") {
          T.torsoY = lerp(0, -1.0, w);
          T.armR = lerp(T.armR, 1.5, w);
          T.foreR = lerp(T.foreR, 0.2, w);
          T.armRz = lerp(T.armRz, 1.1, w);
          T.armL = lerp(T.armL, 0.6, w);
        } else {
          T.torsoY = settle(lerp(-1.0, 1.0, s), T.torsoY);
          T.armR = settle(1.5, T.armR);
          T.foreR = settle(0.2, T.foreR);
          T.armRz = settle(lerp(1.1, 0.5, s), T.armRz);
        }
        T.jaw = 0.4;
        break;
      }
      case "brute_charge": {
        T.torsoX = lerp(T.torsoX, 0.75, st === "windup" ? w : 1);
        T.headX = 0.4;
        T.jaw = 0.5;
        if (st === "windup") {
          // pawing the ground
          T.legR = Math.sin(m.stateT * 18) > 0 ? 0.9 : 0;
          T.shinR = -0.6;
          T.armL = T.armR = lerp(T.armL, 0.7, w);
        } else {
          T.legL = Math.sin(ph * 2.4) * 0.9;
          T.legR = -T.legL;
          T.shinL = -Math.max(0, Math.cos(ph * 2.4)) * 1.1;
          T.shinR = -Math.max(0, -Math.cos(ph * 2.4)) * 1.1;
          T.armL = -0.9;
          T.armR = -0.6;
        }
        break;
      }
      case "demon_slash": {
        const hit2 = m.stateT > 0.17;
        if (st === "windup") {
          T.armR = lerp(T.armR, 2.5, w);
          T.foreR = lerp(T.foreR, 0.5, w);
          T.torsoY = lerp(0, -0.4, w);
        } else if (!hit2) {
          T.armR = lerp(2.5, 0.5, easeOut(clamp(m.stateT / 0.17, 0, 1)));
          T.foreR = 0.6;
          T.torsoY = lerp(-0.4, 0.5, easeOut(clamp(m.stateT / 0.17, 0, 1)));
        } else {
          T.armR = settle(1.3, T.armR);
          T.foreR = 0.9;
          T.torsoY = settle(lerp(0.5, -0.7, easeOut(clamp((m.stateT - 0.17) / 0.17, 0, 1))), T.torsoY);
        }
        break;
      }
      case "demon_volley": {
        T.armL = T.armR = lerp(T.armL, 1.9, w);
        T.foreL = T.foreR = 0.5;
        T.torsoX = lerp(T.torsoX, -0.15, w) - (st === "active" ? 0.2 * Math.max(0, Math.sin(m.stateT * 20)) : 0);
        T.jaw = 0.5;
        T.headX = -0.15;
        break;
      }
      case "demon_dive": {
        if (st === "windup") {
          T.armL = lerp(T.armL, 2.6, w);
          T.armR = lerp(T.armR, 2.6, w);
          T.torsoX = lerp(T.torsoX, -0.3, w);
          T.jaw = 0.6;
        } else {
          T.armL = T.armR = 2.4;
          T.legL = T.legR = -0.5;
          T.shinL = T.shinR = -0.3;
          T.torsoX = 0.4;
          T.jaw = 0.7;
        }
        break;
      }
      case "titan_stomp": {
        if (st === "windup") {
          T.legR = lerp(T.legR, 1.35, w);
          T.shinR = lerp(T.shinR, -1.2, w);
          T.armL = lerp(T.armL, 2.3, w);
          T.armR = lerp(T.armR, 2.3, w);
          T.torsoX = lerp(T.torsoX, -0.3, w);
          T.jaw = 0.5 * w;
        } else {
          T.legR = settle(lerp(1.35, 0.0, s), T.legR);
          T.shinR = settle(lerp(-1.2, -0.05, s), T.shinR);
          T.armL = T.armR = settle(lerp(2.3, 0.3, s), T.armL);
          T.torsoX = settle(lerp(-0.3, 0.7, s), T.torsoX);
          T.hipsY = -0.12 * s;
        }
        break;
      }
      case "titan_sweep": {
        if (st === "windup") {
          T.torsoY = lerp(0, -1.25, w);
          T.armR = lerp(T.armR, 1.45, w);
          T.armRz = lerp(T.armRz, 1.3, w);
          T.armL = lerp(T.armL, 0.7, w);
          T.foreR = 0.1;
        } else {
          T.torsoY = settle(lerp(-1.25, 1.25, easeOut(s)), T.torsoY);
          T.armR = settle(1.45, T.armR);
          T.armRz = settle(1.0, T.armRz);
          T.foreR = 0.1;
        }
        T.jaw = 0.5;
        break;
      }
      case "titan_boulder": {
        if (st === "windup") {
          T.armL = lerp(T.armL, 2.9, w);
          T.armR = lerp(T.armR, 2.9, w);
          T.torsoX = lerp(T.torsoX, -0.4, w);
        } else {
          T.armL = T.armR = settle(lerp(2.9, 0.5, s), T.armL);
          T.torsoX = settle(lerp(-0.4, 0.6, s), T.torsoX);
        }
        break;
      }
      case "brute_backhand": {
        if (st === "windup") {
          T.torsoY = lerp(0, 1.0, w);
          T.armL = lerp(T.armL, 1.5, w);
          T.foreL = lerp(T.foreL, 0.2, w);
          T.armLz = lerp(T.armLz, -1.1, w);
          T.armR = lerp(T.armR, 0.6, w);
        } else {
          T.torsoY = settle(lerp(1.0, -1.1, s), T.torsoY);
          T.armL = settle(1.5, T.armL);
          T.armLz = settle(lerp(-1.1, -0.5, s), T.armLz);
        }
        T.jaw = 0.4;
        break;
      }
      case "reaper_slash":
      case "reaper_slash2": {
        const R2 = m.atk === "reaper_slash";
        const sgn = R2 ? 1 : -1;
        const arm = R2 ? "R" : "L";
        T["arm" + arm] = st === "windup" ? lerp(T["arm" + arm], 2.3, w) : settle(lerp(2.3, 0.2, s), T["arm" + arm]);
        T["fore" + arm] = st === "windup" ? 0.7 : 0.3;
        T.torsoY = st === "windup" ? lerp(0, -0.7 * sgn, w) : settle(lerp(-0.7 * sgn, 0.8 * sgn, s), T.torsoY);
        T.torsoX = lerp(T.torsoX, 0.5, 1);
        T.jaw = 0.5;
        break;
      }
      case "reaper_spin": {
        T.armL = T.armR = st === "windup" ? lerp(T.armL, 1.3, w) : 1.3;
        T.armLz = st === "windup" ? lerp(T.armLz, -1.4, w) : -1.5;
        T.armRz = st === "windup" ? lerp(T.armRz, 1.4, w) : 1.5;
        T.foreL = T.foreR = 0.1;
        T.torsoX = 0.3;
        break;
      }
      case "reaper_blink": {
        T.armL = T.armR = lerp(T.armL, 1.3, w);
        T.foreL = T.foreR = lerp(T.foreL, 1.8, w);
        T.torsoX = lerp(T.torsoX, 0.7, w);
        T.hipsY = -0.25 * w;
        break;
      }
      case "warlord_slash": {
        if (st === "windup") {
          T.torsoY = lerp(0, -1.0, w);
          T.armR = lerp(T.armR, 2.7, w);
          T.armRz = lerp(T.armRz, 0.6, w);
          T.foreR = lerp(T.foreR, 0.5, w);
        } else {
          T.torsoY = settle(lerp(-1.0, 1.1, s), T.torsoY);
          T.armR = settle(lerp(2.7, 1.3, s), T.armR);
          T.armRz = settle(lerp(0.6, 0.2, s), T.armRz);
          T.foreR = 0.15;
        }
        T.armL = 1.3; T.foreL = 1.3;
        T.jaw = 0.4;
        break;
      }
      case "warlord_slash2": {
        if (st === "windup") {
          T.torsoY = lerp(0, 1.1, w);
          T.armR = lerp(T.armR, 1.4, w);
          T.armRz = lerp(T.armRz, -0.3, w);
          T.foreR = 0.2;
        } else {
          T.torsoY = settle(lerp(1.1, -1.2, s), T.torsoY);
          T.armR = settle(lerp(1.4, 1.8, s), T.armR);
          T.armRz = settle(lerp(-0.3, 0.9, s), T.armRz);
        }
        T.armL = 1.3; T.foreL = 1.3;
        T.jaw = 0.4;
        break;
      }
      case "warlord_bash": {
        if (st === "windup") {
          T.armL = lerp(T.armL, 0.9, w);
          T.foreL = lerp(T.foreL, 1.5, w);
          T.torsoX = lerp(T.torsoX, -0.25, w);
        } else {
          T.armL = settle(lerp(0.9, 1.75, s), T.armL);
          T.foreL = settle(lerp(1.5, 0.2, s), T.foreL);
          T.torsoX = settle(lerp(-0.25, 0.55, s), T.torsoX);
        }
        T.armR = 0.6;
        T.jaw = 0.5;
        break;
      }
      case "warlord_leap": {
        if (st === "windup") {
          T.hipsY = -0.4 * w;
          T.legL = T.legR = lerp(T.legL, 1.0, w);
          T.shinL = T.shinR = lerp(T.shinL, -1.7, w);
          T.armR = lerp(T.armR, 2.9, w);
          T.armL = lerp(T.armL, 1.6, w);
          T.torsoX = lerp(T.torsoX, 0.5, w);
        } else {
          T.legL = settle(-0.5, 0); T.legR = settle(0.3, 0);
          T.shinL = T.shinR = -0.4;
          T.armR = settle(lerp(2.9, 0.4, easeIn(at)), T.armR);
          T.armL = 1.4;
          T.torsoX = settle(lerp(-0.2, 0.7, at), T.torsoX);
        }
        T.jaw = 0.6;
        break;
      }
      case "warlock_orbs": {
        T.armL = lerp(T.armL, 2.3, wt);
        T.armR = lerp(T.armR, 2.0, wt);
        T.foreL = T.foreR = 0.5;
        T.headX = -0.3 * wt;
        T.torsoX = lerp(T.torsoX, -0.2, wt) + (st === "active" ? 0.15 * Math.max(0, Math.sin(m.stateT * 22)) : 0);
        T.jaw = 0.5;
        break;
      }
      case "warlock_pillars": {
        if (st === "windup") { T.armR = lerp(T.armR, 2.9, w); T.armL = lerp(T.armL, 2.2, w); T.torsoX = lerp(T.torsoX, -0.35, w); }
        else { T.armR = settle(lerp(2.9, 0.5, s), T.armR); T.armL = settle(lerp(2.2, 0.4, s), T.armL); T.torsoX = settle(lerp(-0.35, 0.7, s), T.torsoX); }
        T.jaw = 0.7;
        break;
      }
      case "warlock_blink": {
        T.armL = T.armR = 1.3; T.foreL = T.foreR = 1.8; T.torsoX = 0.5;
        break;
      }
      case "warlock_summon": {
        T.armL = T.armR = lerp(T.armL, 1.4, w);
        T.armLz = lerp(T.armLz, -1.6, w);
        T.armRz = lerp(T.armRz, 1.6, w);
        T.headX = -0.5 * w;
        T.jaw = 0.9;
        break;
      }
      case "titan_roar": {
        T.headX = -0.55 * (st === "windup" ? w : 1);
        T.jaw = 0.9;
        T.armL = T.armR = 0.4;
        T.armLz = -1.1 * w;
        T.armRz = 1.1 * w;
        T.torsoX = -0.25 * w;
        break;
      }
    }
  } else if (st === "stagger") {
    const e = clamp(m.stateT / 0.35, 0, 1);
    T.torsoX = lerp(-0.5, T.torsoX, e);
    T.headX = lerp(-0.5, 0, e);
    T.armL = lerp(1.1, T.armL, e);
    T.armR = lerp(1.1, T.armR, e);
    T.jaw = 0.5;
  }

  if (!def.flies && A && (st === "windup" || st === "active")) {
    T.hipsY += st === "windup" ? -0.14 * easeOut(wt) : -0.14 * (1 - easeOut(at));
  }
  if (def.guards && m.guard && st === "chase") { // shield up
    T.armL = 1.25; T.foreL = 1.45; T.armLz = 0.15; T.torsoX = Math.max(T.torsoX, 0.28);
    T.armR = 0.55; T.foreR = 0.9;
  }
  if (type === "warlock") T.hipsY += Math.sin(ph * 0.5) * 0.12;

  // head: look at the player within limits
  if (m.alert && st !== "stagger") {
    const want = Math.atan2(-(playerPos.x - m.pos.x), -(playerPos.z - m.pos.z));
    T.headY = clamp(wrap(want - m.mesh.rotation.y), -0.6, 0.6);
  } else {
    T.headY = Math.sin(ph * 0.2) * 0.5;
  }

  // hit flinch spring (decays quickly): torso whips back, head snaps, arms fly up
  if (m.flinch > 0.01) {
    const f = m.flinch;
    T.torsoX -= f * 0.7;
    T.headX -= f * 0.55;
    T.armL += f * 0.9;
    T.armR += f * 0.9;
    T.torsoY += (m.flinchSide || 1) * f * 0.45;
    T.headY += (m.flinchSide || 1) * f * 0.3;
    m.flinch *= Math.exp(-8 * dt);
  }

  // apply
  // damped springs instead of lerps: limbs snap into poses, overshoot and settle (follow-through)
  const sv = m.sv || (m.sv = {});
  const hh = Math.min(dt, 0.033);
  const hot = st === "windup" || st === "active";
  const KK = hot ? 640 : 300;
  const CC = 2 * (hot ? 0.5 : 0.72) * Math.sqrt(KK);
  const AXN = ["x", "y", "z"];
  const spr = (bone, ax, target) => {
    const key = bone.id * 3 + ax;
    const cur = bone.rotation[AXN[ax]];
    let v = sv[key] || 0;
    v += ((target - cur) * KK - v * CC) * hh;
    sv[key] = v;
    bone.rotation[AXN[ax]] = cur + v * hh;
  };
  const set = (bone, x, y, z) => {
    if (!bone) return;
    if (x !== undefined) spr(bone, 0, x);
    if (y !== undefined) spr(bone, 1, y);
    if (z !== undefined) spr(bone, 2, z);
  };
  set(R.legL, T.legL);
  set(R.legR, T.legR);
  set(R.shinL, T.shinL);
  set(R.shinR, T.shinR);
  set(R.armL, T.armL, 0, T.armLz);
  set(R.armR, T.armR, 0, T.armRz);
  set(R.foreL, T.foreL);
  set(R.foreR, T.foreR);
  set(R.torso, T.torsoX + (type === "imp" ? 0 : 0), T.torsoY);
  set(R.head, T.headX, T.headY);
  set(R.jaw, T.jaw);
  // wrists whip against the arm's motion, ankles stay flat, head lags the torso -> real joint feel
  const vel = (b) => (b ? sv[b.id * 3] || 0 : 0);
  if (R.handL) set(R.handL, clamp(0.25 - vel(R.armL) * 0.07 - vel(R.foreL) * 0.05, -1.1, 1.1));
  if (R.handR) set(R.handR, clamp(0.25 - vel(R.armR) * 0.07 - vel(R.foreR) * 0.05, -1.1, 1.1));
  if (R.footL) set(R.footL, clamp(-(R.legL.rotation.x + R.shinL.rotation.x) * 0.75 + 0.1, -0.9, 0.9));
  if (R.footR) set(R.footR, clamp(-(R.legR.rotation.x + R.shinR.rotation.x) * 0.75 + 0.1, -0.9, 0.9));
  if (R.head) R.head.rotation.x += clamp(-vel(R.torso) * 0.03, -0.25, 0.25);
  if (R.hips) R.hips.position.y = lerp(R.hips.position.y, R.hips.userData.baseY + T.hipsY + Math.abs(Math.sin(ph * rage)) * 0.05 * v, k);
  if (R.weapon && (type === "brute" || type === "warlord" || type === "warlock")) {
    // keep the club pointing forward-down while the arm hangs; follows the forearm in attacks
    R.weapon.rotation.x = 0;
  }
  if (R.tail) {
    for (let i = 0; i < R.tail.length; i++) {
      R.tail[i].rotation.y = Math.sin(ph * 0.8 - i * 0.9) * (0.25 + v * 0.2);
      R.tail[i].rotation.x = -0.12 + Math.sin(ph * 0.5 - i) * 0.07;
    }
  }
  if (R.wingL) {
    const fly = def.flies && (m.alert || m.fy > 1);
    const flap = Math.sin(ph * (fly ? 2.4 : 0.8)) * (fly ? 0.55 : 0.15);
    const spread = st === "windup" && m.atk === "demon_dive" ? 0.2 : st === "active" && m.atk === "demon_dive" ? 1.2 : 0.55;
    R.wingL.rotation.y = lerp(R.wingL.rotation.y, spread + flap * 0.8, k);
    R.wingR.rotation.y = lerp(R.wingR.rotation.y, -spread - flap * 0.8, k);
    R.wingL.rotation.z = lerp(R.wingL.rotation.z, -flap * 0.5, k);
    R.wingR.rotation.z = lerp(R.wingR.rotation.z, flap * 0.5, k);
    if (R.wingTipL) { // the outer half trails the beat
      const lag = Math.sin(ph * (fly ? 2.4 : 0.8) - 0.9) * (fly ? 0.6 : 0.12) + (fly ? 0.05 : 0.45);
      R.wingTipL.rotation.y = lerp(R.wingTipL.rotation.y, lag, k);
      R.wingTipR.rotation.y = lerp(R.wingTipR.rotation.y, -lag, k);
    }
  }
  // body pitch (dive)
  m.model.rotation.x = lerp(m.model.rotation.x, m.pitch || 0, k);
  if (m.state !== "active" && m.pitch) m.pitch = Math.max(0, m.pitch - dt * 3);
  // reset roll from corpse tilt if re-pooled
  m.mesh.rotation.x = lerp(m.mesh.rotation.x, 0, k);
  m.mesh.rotation.z = lerp(m.mesh.rotation.z, 0, k);
  void mgr;
  void dist;
}
