import { canGuard, duckAvoids, isDucking, meleeContact, receiveBlow, reelFrom, stumble } from "../engine/MeleeBalance";
import { feetOn } from "../animation/Locomotion";
import { routineWeight } from "./StreetRoutine";
import { RainUmbrellas } from "./RainUmbrellas";
import { worldFlash } from "../entities/MuzzleFX";
import * as THREE from "three";
import { CharacterFactory } from "../entities/CharacterFactory";
import { buildWeaponMesh } from "../entities/WeaponDefs";
import {
  AnimationController,
  createEmptyPose,
} from "../animation/AnimationController";
import { getTerrainHeight, getTown, ROAD_CONFIG } from "./Terrain";
import { BloodFX } from "../entities/BloodFX";
import { findPerch, perchHolds } from "./Perch";
import { FIGHT_STYLES, NPC_STYLES } from "../animation/FightStyles";
import { animLibrary } from "../animation/AnimationClips";
import { probeVault, startVault, stepVault } from "./Vault";
import { canClimb, climbFloor, stepClimber } from "./Climbers";
import { setPartHidden } from "../engine/RigidBatcher";

const ENEMY_MELEE_MOVES = [
  "punch_jab",
  "punch_cross",
  "punch_hook",
  "kick_front",
  "punch_uppercut",
  "kick_roundhouse",
  "knee_strike",
  "punch_overhand",
  "palm_strike",
  "kick_axe",
  "knee_flying",
];
const SHOOT_DOWNED_POSES = [
  "downed_back_shoot",
  "downed_side_shoot",
  "downed_kneel_shoot",
];

const getWalkY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

// an activity spot's height is the bare ground's: a road, footpath or plinth drawn a little over it must lift the person too
const onPaving = (p) => {
  const y = getWalkY(p.x, p.z, p.y + 0.6);
  return y > p.y && y - p.y <= 0.45 ? y : p.y;
};

const JOB_PROFILES = [
  {
    job: "gang_red",
    gang: "red",
    shirts: [0x991b1b, 0x7f1d1d],
    pants: [0x111827, 0x1f2937],
    armed: true,
    fighter: true,
    skill: 0.9,
    hp: 105,
  },
  {
    job: "gang_green",
    gang: "green",
    shirts: [0x15803d, 0x166534],
    pants: [0x1e293b, 0x171717],
    armed: true,
    fighter: true,
    skill: 0.9,
    hp: 105,
  },
  {
    job: "office",
    gang: null,
    shirts: [0x1e293b, 0x334155],
    pants: [0x0f172a, 0x1e293b],
    armed: false,
    fighter: false,
    skill: 0.2,
    hp: 75,
  },
  {
    job: "worker",
    gang: null,
    shirts: [0xea580c, 0xd97706],
    pants: [0x1e3a5f, 0x292524],
    armed: false,
    fighter: true,
    skill: 0.65,
    hp: 100,
  },
  {
    job: "doctor",
    gang: null,
    shirts: [0xf1f5f9],
    pants: [0x334155, 0x1e293b],
    armed: false,
    fighter: false,
    skill: 0.15,
    hp: 75,
  },
  {
    job: "jogger",
    gang: null,
    shirts: [0x0284c7, 0x9333ea],
    pants: [0x18181b],
    armed: false,
    fighter: true,
    skill: 0.75,
    hp: 90,
  },
  {
    job: "citizen",
    gang: null,
    shirts: [0x457b9d, 0xf4a261, 0x2a9d8f, 0xe9c46a, 0x9b5de5],
    pants: [0x222831, 0x2d3a4b, 0x3b3530],
    armed: false,
    fighter: true,
    skill: 0.45,
    hp: 85,
  },
];

// Matches each NPC's job/personality to meaningful indoor & outdoor city activities!
const JOB_PREF_ACTIVITIES = {
  gang_red: ["gang_gather", "gang_spar", "crowd_gather"],
  gang_green: ["gang_gather", "gang_spar", "crowd_gather"],
  office: ["work_desk", "police_duty", "cafe_sit", "shop_browse", "market_buy", "bus_wait"],
  worker: ["work_desk", "market_sell", "park_workout", "crowd_gather", "cafe_sit", "street_phone", "bus_wait"],
  doctor: ["work_desk", "cafe_sit", "shop_browse", "market_buy", "social_chat", "home_chill"],
  jogger: ["park_workout", "crowd_gather", "market_buy", "cafe_sit", "shop_browse"],
  citizen: ["wash_clothes", "bathe", "market_sell", "market_buy", "shop_browse", "street_sweep", "cafe_sit", "street_phone", "home_chill", "crowd_gather", "social_chat", "bus_wait", "work_desk"],
};

function createHitSpring() {
  return {
    sX: 0, sY: 0, sZ: 0, vsX: 0, vsY: 0, vsZ: 0,
    hX: 0, hY: 0, vhX: 0, vhY: 0,
    laX: 0, raX: 0, vlaX: 0, vraX: 0,
  };
}

export class NPCManager {
  constructor(
    scene,
    chunkSize = ROAD_CONFIG.chunkSize,
    count = 20,
    ragdollSystem = null
  ) {
    this.scene = scene;
    this.chunkSize = chunkSize;
    this.ragdollSystem = ragdollSystem;
    this.sidewalkOffset = ROAD_CONFIG.sidewalkCenter;
    this.maxDist = 105;
    this.umbrellas = new RainUmbrellas(scene);
    this.hour = 12;
    this.rain = 0;
    this.npcs = [];
    this.tempMuzzle = new THREE.Vector3();
    this.turfScanTimer = 1.2;
    // vendetta system: gang wars + family revenge
    this.gangHeat = { red: 0, green: 0 };
    this.familyHeat = new Map();
    this.onEvent = null; // (kind, payload) => void   (toast / world hooks)
    this.onGangAlert = null; // (gang) => void
    this._pp = { x: 0, z: 0 };
    this.activityScanTimer = 0.6;
    this.seededActivities = false;
    this.frameIdx = 0;
    this._criminalsBuf = [];
    this._ragdollPoseBuf = createEmptyPose();

    this.hpBgGeo = new THREE.PlaneGeometry(0.68, 0.09);
    this.hpFillGeo = new THREE.PlaneGeometry(0.64, 0.06);
    this.hpFillGeo.translate(0.32, 0, 0);
    this.hpBgMat = new THREE.MeshBasicMaterial({
      color: 0x090d16,
      side: THREE.DoubleSide,
    });

    for (let i = 0; i < count; i++) {
      this.spawnNPC(i);
    }
    // pre-built reinforcement pool: no mesh creation (hitch) in the middle of a gunfight
    for (let k = 0; k < 8; k++) {
      this.spawnNPC(k < 4 ? 0 : 4);
      const r = this.npcs[this.npcs.length - 1];
      r.reinf = true;
      r.mesh.visible = false;
      r.hpBar.group.visible = false;
      r.state = "respawning";
      r.respawnTimer = 9999;
    }
  }

  // Engagement ring: only the closest few hostile NPCs actually fight at once; the rest circle at a distance
  // and step in as soon as one of the fighters goes down (keeps fights readable and the frame rate steady).
  rankEngaged(delta, pp) {
    this._rankT = (this._rankT || 0) - delta;
    if (this._rankT > 0) return;
    this._rankT = 0.25;
    const buf = this._rankBuf || (this._rankBuf = []);
    buf.length = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      n._wait = false;
      if (n.state !== "aggro" || !n.mesh.visible) continue;
      const dx = n.mesh.position.x - pp.x, dz = n.mesh.position.z - pp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 48 * 48) continue;
      n._rd = d2;
      buf.push(n);
    }
    const q = window.__GAME_STATE__?.gfx ?? 2;
    const cap = q === 0 ? 3 : q === 1 ? 5 : 6;
    if (buf.length <= cap) return;
    buf.sort((a, b) => a._rd - b._rd);
    for (let i = cap; i < buf.length; i++) buf[i]._wait = true;
  }

  // cinematic gunfights: only a few shooters fire at once, the rest hold cover / reposition
  tryShotToken(n) {
    const now = performance.now() / 1000;
    if (n.tokUntil > now) { n.tokUntil = now + 1.6; return true; }
    let active = 0;
    for (let i = 0; i < this.npcs.length; i++) if (this.npcs[i].tokUntil > now) active++;
    if (active >= 3) return false;
    n.tokUntil = now + 1.6;
    return true;
  }

  createHealthBar(barColor = 0x22c55e) {
    const group = new THREE.Group();
    group.position.y = 2.08;
    group.visible = false;

    const bg = new THREE.Mesh(this.hpBgGeo, this.hpBgMat);
    const fillMat = new THREE.MeshBasicMaterial({
      color: barColor,
      side: THREE.DoubleSide,
    });
    const fill = new THREE.Mesh(this.hpFillGeo, fillMat);
    fill.position.set(-0.32, 0, 0.005);

    group.add(bg, fill);
    return { group, fill, fillMat };
  }

  // cast: { x, y, z, heading, look, job, gang, hp, armed, fighter, lawful, rig?, anim?, gun? } - see spawnCast
  spawnNPC(index, cast = null) {
    const profileIdx =
      index < 4
        ? 0
        : index < 8
          ? 1
          : 2 + ((index - 8) % (JOB_PROFILES.length - 2));
    const prof = cast
      ? { job: cast.job || "citizen", gang: cast.gang || null, hp: cast.hp || 100, skill: 0.6, fighter: cast.fighter !== false, armed: !!cast.armed, shirts: [cast.look.shirt], pants: [cast.look.pants] }
      : JOB_PROFILES[profileIdx];

    const gender =
      cast ? cast.look.gender || "male" : prof.job === "worker" ? "male" : index % 2 === 0 ? "male" : "female";
    const age = cast ? "adult" : prof.gang
      ? "young"
      : index % 5 === 0
        ? "elder"
        : index % 3 === 0
          ? "young"
          : "adult";
    const skinTones = [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524, 0xffd5b8];
    const hairColors = [0x1c1614, 0x4a3222, 0x7c5030, 0x222222, 0xb88b4a];

    const shirtColor = prof.shirts[index % prof.shirts.length];
    const pantsColor = prof.pants[index % prof.pants.length];
    const skinColor = cast?.look.skin ?? skinTones[index % skinTones.length];
    const hairColor = cast?.look.hair ?? hairColors[index % hairColors.length];
    const hasGlasses = cast ? !!cast.look.hasGlasses : index % 4 === 0;

    const rig = cast?.rig || CharacterFactory.createHumanoid({
      role: "npc",
      gender,
      age,
      job: prof.job,
      shirtColor,
      pantsColor,
      skinColor,
      hairColor,
      hasGlasses,
    });

    const baseArmed = cast ? !!cast.armed : prof.armed || index % 9 === 0;
    const isFighter = age === "elder" ? false : prof.fighter;
    // ~40% of all NPCs are trained fighters with a real style (fighter jobs make up ~70% of the crowd)
    const fightStyle = isFighter && Math.random() < (prof.gang ? 0.75 : 0.62) ? NPC_STYLES[Math.floor(Math.random() * NPC_STYLES.length)] : null;
    const weaponId = prof.gang && index % 2 === 0 ? "shotgun" : "pistol";
    let gunMesh = null;
    let muzzleFlash = null;

    if (cast?.gun) { // already holds one
      gunMesh = cast.gun;
      gunMesh.visible = false;
      muzzleFlash = worldFlash();
      muzzleFlash.position.set(0, 0.05, -0.25);
      muzzleFlash.visible = false;
      gunMesh.add(muzzleFlash);
    } else if (baseArmed) {
      const built = buildWeaponMesh(weaponId);
      gunMesh = built.group;
      gunMesh.rotation.x = -Math.PI / 2;
      gunMesh.visible = false;

      muzzleFlash = worldFlash();
      muzzleFlash.position.set(0, 0.05, built.muzzleZ);
      muzzleFlash.visible = false;
      gunMesh.add(muzzleFlash);
      rig.rHandSocket.add(gunMesh);
    }

    const hpBar = this.createHealthBar(
      prof.gang === "red"
        ? 0xef4444
        : prof.gang === "green"
          ? 0x22c55e
          : 0xfacc15
    );
    rig.group.add(hpBar.group);
    this.scene.add(rig.group);

    const npc = {
      mesh: rig.group,
      rig,
      anim: cast?.anim || new AnimationController(rig),
      hpBar,
      job: prof.job,
      gang: prof.gang,
      gender,
      age,
      skill: age === "elder" ? 0.1 : fightStyle ? Math.max(prof.skill, 0.8) : prof.skill,
      fightStyle,
      shirtColor,
      pantsColor,
      skinColor,
      hairColor,
      hasGlasses,
      gunMesh,
      muzzleFlash,
      flashTimer: 0,
      baseArmed,
      isArmed: baseArmed,
      isFighter,
      weaponId,
      maxHp: prof.hp,
      hp: prof.hp,
      state: "walk", // 'walk' | 'go_activity' | 'do_activity' | 'aggro' | 'flee' | ...
      rivalTarget: null,
      isCriminal: false,
      crimeTimer: 0,

      // Living Indoor/Outdoor Work, Social & Gathering Routine State
      activitySpot: null,
      activityTimer: 0,
      activityPhase: Math.random() * 10,
      activityTravelTimer: 0,
      activityCooldown: 1 + Math.random() * 4,
      sparCooldown: 1.5,

      // Locational Limb Disability & Cumulative Trauma
      zoneTrauma: { head: 0, torso: 0, lArm: 0, rArm: 0, lLeg: 0, rLeg: 0 },
      legInjured: null,
      lLegDisabled: false,
      rLegDisabled: false,
      lArmDisabled: false,
      rArmDisabled: false,

      // Live Rig-Driven Ragdoll + Unconscious KO State
      liveRagdoll: null,
      ragdollRootYaw: 0,
      isUnconscious: false,
      koTimer: 0,
      knockdownElapsed: 0,
      settleTimer: 0,
      downedAfterKnockdown: false,

      // Procedural 2nd-Order Spring-Damper Hit Physics
      hitSpring: createHitSpring(),

      downedPose: "downed_writhe",
      aimYaw: 0,
      groundRecoil: 0,
      axis: "z",
      dir: 1,
      baseSpeed:
        age === "elder"
          ? 1.05
          : prof.job === "jogger"
            ? 4.4
            : 1.3 + Math.random() * 0.55, // real pedestrian pace (was 2.3-3.3, a jog)
      vx: 0,
      vz: 0,
      staggerTimer: 0,
      knockdownTimer: 0,
      getupTimer: 0,
      blockTimer: 0,
      rollTimer: 0,
      rollCooldown: 0,
      rollDirX: 0,
      rollDirZ: 0,
      pendingRoll: false,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5,
      comboQueue: 0,
      attackCooldown: 0.7,
      downedTimer: 0,
      dyingTimer: 0,
      deathData: null,
      shootCooldown: 1.0,
      respawnTimer: 0,
      // vendetta + tactical combat state
      familyId: prof.gang ? -1 : Math.floor((index - 8) / 3),
      war: false,
      revenge: false,
      reinf: false,
      killedByPlayer: false,
      _ph: false,
      magSize: weaponId === "shotgun" ? 6 : 12,
      ammo: weaponId === "shotgun" ? 6 : 12,
      tacState: "engage",
      tacTimer: 0,
      cover: null,
      coverCd: 0,
      seekCover: false,
      peekShots: 0,
      peekSide: 1,
    };

    // everybody walks in their own way
    const wr = Math.random();
    npc.anim.loco.style = age === "elder" ? "wk_old" : prof.gang ? (wr < 0.6 ? "wk_strutting" : "wk_proud")
      : wr < 0.16 ? "wk_handsinpockets" : wr < 0.26 ? "wk_proud" : wr < 0.34 && gender === "male" ? "wk_heavyset" : wr < 0.4 ? "wk_depressed" : null;
    if (cast) {
      Object.assign(npc, { cast: true, lawful: !!cast.lawful, state: "cast", familyId: -1, activityCooldown: 1e9 });
      npc.mesh.position.set(cast.x, cast.y, cast.z);
      npc.mesh.rotation.set(0, cast.heading || 0, 0);
      npc.mesh.visible = true;
      npc.hpBar.group.visible = false;
    } else this.placeNearPlayer(npc, 0, 35, true);
    this.npcs.push(npc);
    return npc;
  }

  // ==================== DIRECTED PEDESTRIANS (shop staff, customers, people in a scene) ====================
  // While state is "cast" the director moves and poses him. The moment he is hit, or told to fight or run,
  // he is an ordinary NPC with every ability the others have.
  spawnCast(cast) {
    this._castN = (this._castN || 0) + 1;
    return this.spawnNPC(8 + (this._castN % 200), cast);
  }

  enrage(n, { armed = false } = {}) {
    if (n.gone || n.state === "respawning" || n.state === "dying" || n.state === "finisher_locked") return;
    this.releaseActivity(n);
    if (armed) {
      this.ensureGun(n, "pistol");
      n.isArmed = true; n.quickDraw = true;
      n.gunMesh.visible = true;
    }
    n.isFighter = true;
    if (!n.fightStyle && Math.random() < 0.7) n.fightStyle = NPC_STYLES[Math.floor(Math.random() * NPC_STYLES.length)];
    if (n.cast && n.fightStyle === "capoeira") n.fightStyle = "kravmaga"; // no cartwheels behind a shop counter
    n.attackCooldown = 0.5; n.shootCooldown = 0.8; n.tacState = "engage";
    if (n.state !== "knockdown" && n.state !== "getup" && n.state !== "downed" && n.state !== "stagger") n.state = "aggro";
  }

  // taken out of the world; the list itself is tidied at the start of the next update
  removeCast(n) {
    if (!n || n.gone) return;
    n.gone = true;
    if (n.corpse) this._endCorpse(n);
    this.releaseLiveRagdoll(n);
    this.releaseActivity(n);
    this.scene.remove(n.mesh);
    n.mesh.visible = false;
    n.state = "respawning";
    n.respawnTimer = 1e9;
  }

  // ==================== LIVING CITY WORK / SHOP / GATHERING SYSTEM ====================
  releaseActivity(npc) {
    if (npc.activitySpot) {
      if (npc.activitySpot.occupiedBy === npc) {
        npc.activitySpot.occupiedBy = null;
      }
      npc.activitySpot = null;
    }
    npc.activityTimer = 0;
    npc.activityTravelTimer = 0;
  }

  findBestActivitySpot(npc, chunkManager, refPos, maxRadius = 85) {
    if (!chunkManager || typeof chunkManager.getActivitySpots !== "function") {
      return null;
    }
    const spots = chunkManager.getActivitySpots();
    if (!spots || spots.length === 0) return null;

    const prefs = JOB_PREF_ACTIVITIES[npc.job] || JOB_PREF_ACTIVITIES.citizen;
    let best = null;
    let bestScore = Infinity;

    for (let i = 0; i < spots.length; i++) {
      const s = spots[i];
      if (s.occupiedBy && s.occupiedBy !== npc) continue;
      if (s.dayOnly && this.nightFactor > 0.3) continue; // washing / bathing happen in daylight only
      const dx = s.x - refPos.x;
      const dz = s.z - refPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRadius) continue;
      if (s.street && npc.gang) continue;
      const priority = routineWeight(s.street, this.hour, this.rain);
      if (priority === -Infinity) continue;

      const prefIdx = prefs.indexOf(s.type);
      const rolePenalty = prefIdx === -1 ? 42 : prefIdx * 6;
      const indoorBonus = s.buildingType !== "outdoor" ? -10 : 0;
      const score = dist + rolePenalty + indoorBonus + Math.random() * 14 - priority;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  // Populates nearby open Mall, Offices, Police Station, Houses, Gang Colony & Parks right away!
  seedInitialActivities(chunkManager, playerPos) {
    const spots = chunkManager?.getActivitySpots?.();
    if (!spots || spots.length === 0) return;
    this.seededActivities = true;

    let assigned = 0;
    const targetCount = Math.min(13, Math.floor(this.npcs.length * 0.65));

    for (let i = 0; i < this.npcs.length && assigned < targetCount; i++) {
      const n = this.npcs[i];
      if (n.state !== "walk") continue;
      const spot = this.findBestActivitySpot(n, chunkManager, playerPos, 115);
      if (!spot) continue;

      spot.occupiedBy = n;
      n.activitySpot = spot;
      n.state = "do_activity";
      n.activityTimer = 18 + Math.random() * 24;
      n.mesh.position.set(spot.x, onPaving(spot), spot.z);
      n.mesh.rotation.set(0, spot.yaw, 0);
      n.mesh.visible = true;
      n.anim.setBase("idle", 1.0);
      assigned++;
    }
  }

  assignNearbyActivities(chunkManager, playerPos) {
    if (!chunkManager?.getActivitySpots) return;
    let activeCount = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const st = this.npcs[i].state;
      if (st === "do_activity" || st === "go_activity") activeCount++;
    }
    if (activeCount >= Math.floor(this.npcs.length * 0.65)) return;

    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.state !== "walk" || n.activityCooldown > 0) continue;
      const spot = this.findBestActivitySpot(n, chunkManager, n.mesh.position, 44);
      if (!spot) continue;

      spot.occupiedBy = n;
      n.activitySpot = spot;
      n.state = "go_activity";
      n.activityTravelTimer = 14;
      n.activityTimer = 16 + Math.random() * 22;
      break;
    }
  }

  // Expressive Procedural Living Animations (Typing, Shopping, Conversing, Campfire Hyping, Workouts, Sparring!)
  applyActivityPose(n, delta, playerPos) {
    const spot = n.activitySpot;
    if (!spot) return;
    n.activityPhase += delta;
    const t = n.activityPhase;
    const r = n.rig;
    const mode = spot.anim || "social_talk";

    if (mode === "work_type") {
      // Typing at Office PC / Police Desk / Mall Cashier / House Kitchen Counter!
      const fastL = Math.sin(t * 11.5) * 0.08;
      const fastR = Math.cos(t * 12.2) * 0.08;
      r.spine.rotation.x += -0.10 + Math.sin(t * 1.4) * 0.03;
      r.head.rotation.x += 0.16 + Math.sin(t * 1.1) * 0.04;
      r.head.rotation.y += Math.sin(t * 0.75) * 0.24;
      r.leftArm.rotation.set(0.76 + fastL, -0.22, -0.08);
      r.lElbow.rotation.x = 1.12 + fastL * 0.7;
      r.rightArm.rotation.set(0.76 + fastR, 0.22, 0.08);
      r.rElbow.rotation.x = 1.12 - fastR * 0.7;
    } else if (mode === "gang_hype") {
      // Energetic Gang Colony Campfire / Boombox Music Bounce & Fist-Pumping!
      const beat = Math.sin(t * 5.6);
      const bob = Math.abs(beat);
      r.pelvis.position.y = 0.84 - bob * 0.055;
      r.spine.rotation.x += -0.06 + beat * 0.08;
      r.spine.rotation.y += Math.sin(t * 2.8) * 0.14;
      r.head.rotation.x += beat * 0.18;
      r.rightArm.rotation.set(1.18 + beat * 0.42, 0.18, 0.16);
      r.rElbow.rotation.x = 1.05 - beat * 0.35;
      r.leftArm.rotation.set(0.68 - beat * 0.25, -0.22, -0.14);
      r.lElbow.rotation.x = 0.92 + beat * 0.25;
    } else if (mode === "workout") {
      // Park Fitness & Basketball Court: Rhythmic Overhead Presses / Arm Jacks & Dynamic Squats!
      const cycle = Math.sin(t * 3.4);
      const lift = (cycle + 1) * 0.5; // 0..1
      r.pelvis.position.y = 0.84 - (1 - lift) * 0.16;
      r.spine.rotation.x += -0.14 * (1 - lift);
      r.leftLeg.rotation.x += (1 - lift) * 0.42;
      r.rightLeg.rotation.x += (1 - lift) * 0.42;
      r.lKnee.rotation.x -= (1 - lift) * 0.78;
      r.rKnee.rotation.x -= (1 - lift) * 0.78;
      r.leftArm.rotation.set(0.4 + lift * 2.1, -0.12, -0.25 - lift * 0.35);
      r.lElbow.rotation.x = 0.55 - lift * 0.35;
      r.rightArm.rotation.set(0.4 + lift * 2.1, 0.12, 0.25 + lift * 0.35);
      r.rElbow.rotation.x = 0.55 - lift * 0.35;
    } else if (mode === "vend_sell") {
      // street vendor: arranges the goods, weighs them, and every few seconds calls out to the passers-by
      const call = (t % 6.5) > 4.9 ? Math.min(1, ((t % 6.5) - 4.9) * 4, (6.5 - (t % 6.5)) * 4) : 0;
      r.spine.rotation.x += -0.08 + Math.sin(t * 1.3) * 0.04;
      r.head.rotation.y += Math.sin(t * 0.7) * 0.3;
      r.head.rotation.x += -0.1 * call;
      const sw = Math.sin(t * 2.1) * 0.12;
      r.leftArm.rotation.set(0.95 + sw, -0.15, -0.1);
      r.lElbow.rotation.x = 0.9 + sw;
      r.rightArm.rotation.set(0.95 + (2.5 - 0.95) * call - sw, 0.12, 0.1 + 0.35 * call);
      r.rElbow.rotation.x = 0.9 - 0.35 * call + sw * (1 - call);
    } else if (mode === "vend_buy") {
      // customer: leans over the stall, picks something up, inspects it, nods / haggles
      const ph = (t % 7) / 7;
      const reach = ph < 0.35 ? Math.sin(ph / 0.35 * Math.PI) : 0;
      const inspect = ph >= 0.35 && ph < 0.7 ? Math.sin((ph - 0.35) / 0.35 * Math.PI) : 0;
      r.spine.rotation.x += -0.16 - 0.1 * reach;
      r.head.rotation.x += 0.18 + 0.12 * inspect;
      r.head.rotation.y += Math.sin(t * 1.5) * 0.12 * (1 - reach);
      r.rightArm.rotation.set(0.6 + reach * 0.9 + inspect * 0.9, 0.1, 0.12);
      r.rElbow.rotation.x = 0.9 + inspect * 0.6 - reach * 0.4;
      r.leftArm.rotation.set(0.25 + Math.sin(t * 2.2) * 0.05, -0.1, -0.08);
      r.lElbow.rotation.x = 0.5;
    } else if (mode === "bus_wait") {
      const check = Math.max(0, Math.sin(t * 0.88)) ** 3;
      r.head.rotation.y += Math.sin(t * 0.74) * 0.68 * (1 - check);
      r.head.rotation.x -= check * 0.45;
      r.leftArm.rotation.set(0.12 + check * 0.7, -check * 0.6, -0.08);
      r.lElbow.rotation.x = 0.13 + check * 1.02;
    } else if (mode === "phone") {
      // talking on the phone: one hand at the ear, other on the hip, slow pacing sway
      r.pelvis.rotation.y += Math.sin(t * 0.8) * 0.12;
      r.spine.rotation.y += Math.sin(t * 0.8) * 0.1;
      r.head.rotation.z += 0.12;
      r.head.rotation.y += Math.sin(t * 1.4) * 0.12;
      r.rightArm.rotation.set(2.05, 0.35, 0.5);
      r.rElbow.rotation.x = 2.1;
      r.leftArm.rotation.set(0.15, -0.3, -0.45);
      r.lElbow.rotation.x = 1.4;
    } else if (mode === "wash_clothes") {
      // squatting over a basin, scrubbing a garment against the washboard, wringing it out now and then
      const ph = t % 9, wring = ph > 7 ? Math.min(1, (ph - 7) * 3, (9 - ph) * 3) : 0;
      const sc = Math.sin(t * 7.5) * (1 - wring);
      r.pelvis.position.y = 0.84 - 0.36;
      r.leftLeg.rotation.x += 1.25; r.rightLeg.rotation.x += 1.25;
      r.lKnee.rotation.x -= 2.1; r.rKnee.rotation.x -= 2.1;
      r.spine.rotation.x += -0.42 - wring * 0.1;
      r.head.rotation.x += 0.35;
      r.leftArm.rotation.set(1.15 + sc * 0.16, 0.12, -0.12);
      r.lElbow.rotation.x = 0.7 + sc * 0.3 + wring * 0.5;
      r.rightArm.rotation.set(1.2 - sc * 0.16, -0.1, 0.12);
      r.rElbow.rotation.x = 0.7 - sc * 0.3 + wring * 0.5;
    } else if (mode === "bathe") {
      // behind the tin screen: pours a mug of water over the head, then scrubs the arms and neck
      const ph = t % 7, pour = ph < 2.2 ? Math.sin(ph / 2.2 * Math.PI) : 0, sc = Math.sin(t * 6) * (1 - pour);
      r.head.rotation.x += -0.45 * pour + 0.08;
      r.spine.rotation.x += 0.05;
      r.rightArm.rotation.set(0.6 + 1.9 * pour + sc * 0.1 * (1 - pour), 0.1, 0.3 + 0.2 * pour);
      r.rElbow.rotation.x = 1.9 * pour + 0.9 * (1 - pour);
      r.leftArm.rotation.set(0.8 + sc * 0.25 * (1 - pour), -0.25, -0.15);
      r.lElbow.rotation.x = 1.3 + sc * 0.3 * (1 - pour);
    } else if (mode === "sweep") {
      // sweeping the shop front with a broom
      const sw = Math.sin(t * 3.0);
      r.spine.rotation.x += -0.2;
      r.spine.rotation.y += sw * 0.18;
      r.head.rotation.x += 0.22;
      r.leftArm.rotation.set(0.85 + sw * 0.18, 0.1, -0.1);
      r.lElbow.rotation.x = 0.7;
      r.rightArm.rotation.set(0.8 - sw * 0.18, -0.1, 0.1);
      r.rElbow.rotation.x = 0.7;
    } else if (mode === "idle_guard" && spot.type === "gang_spar") {
      // Gang Colony Courtyard Shadowboxing Training!
      n.sparCooldown -= delta;
      if (n.sparCooldown <= 0 && !n.anim.isActionPlaying()) {
        n.sparCooldown = 1.6 + Math.random() * 1.4;
        const move = ENEMY_MELEE_MOVES[Math.floor(Math.random() * ENEMY_MELEE_MOVES.length)];
        n.anim.playAction(move);
      }
    } else {
      // Expressive Social Chatting, Mall Browsing, Cafe Hangout & Crowd Gathering!
      const gesture = Math.sin(t * 2.8);
      const g2 = Math.cos(t * 1.9);
      r.spine.rotation.y += Math.sin(t * 0.9) * 0.12;
      r.head.rotation.x += Math.sin(t * 2.4) * 0.11;
      r.head.rotation.y += Math.sin(t * 1.1) * 0.22;

      // Subtle curious head turn if player walks right up to chat!
      const dxP = playerPos.x - n.mesh.position.x;
      const dzP = playerPos.z - n.mesh.position.z;
      if (dxP * dxP + dzP * dzP < 36) {
        const toPYaw = Math.atan2(-dxP, -dzP);
        const rel = Math.atan2(
          Math.sin(toPYaw - n.mesh.rotation.y),
          Math.cos(toPYaw - n.mesh.rotation.y)
        );
        r.head.rotation.y = THREE.MathUtils.clamp(rel, -0.65, 0.65);
      }

      if (gesture > 0) {
        r.rightArm.rotation.set(0.55 + gesture * 0.45, 0.18, 0.12);
        r.rElbow.rotation.x = 0.95 + g2 * 0.25;
        r.leftArm.rotation.set(0.22, -0.10, -0.06);
        r.lElbow.rotation.x = 0.52;
      } else {
        r.leftArm.rotation.set(0.55 - gesture * 0.40, -0.18, -0.12);
        r.lElbow.rotation.x = 0.90 + g2 * 0.25;
        r.rightArm.rotation.set(0.22, 0.10, 0.06);
        r.rElbow.rotation.x = 0.48;
      }
    }
  }

  getAppearance(npc) {
    return {
      shirt: npc.shirtColor,
      pants: npc.pantsColor,
      skin: npc.skinColor,
      hair: npc.hairColor,
      gender: npc.gender,
      hasGlasses: npc.hasGlasses,
      isPolice: false,
    };
  }

  releaseLiveRagdoll(npc) {
    if (npc.liveRagdoll && this.ragdollSystem) {
      this.ragdollSystem.release(npc.liveRagdoll);
    }
    npc.liveRagdoll = null;
  }

  resetHealthAndLimbs(npc) {
    npc.balance = null;
    npc.dazed = false;
    npc.collapse = npc.anim.dizzy = null;
    npc.dodgeUntil = npc.slipUntil = npc.slipCd = 0;
    npc.slipCounter = false;
    BloodFX.clear(npc.rig);
    this.releaseLiveRagdoll(npc);
    this.releaseActivity(npc);
    npc.hp = npc.maxHp;
    npc.isArmed = npc.baseArmed;
    npc.war = false; npc.revenge = false; npc.killedByPlayer = false; npc._ph = false;
    npc.tacState = "engage"; npc.cover = null; npc.seekCover = false; npc.ammo = npc.magSize;
    npc.legInjured = null;
    npc.lLegDisabled = false;
    npc.rLegDisabled = false;
    npc.lArmDisabled = false;
    npc.rArmDisabled = false;
    npc.isUnconscious = false;
    npc.koTimer = 0;
    npc.downedAfterKnockdown = false;
    npc.knockdownElapsed = 0;
    npc.settleTimer = 0;
    npc.anim.ragdollBlend = 0;
    const zt = npc.zoneTrauma;
    zt.head = zt.torso = zt.lArm = zt.rArm = zt.lLeg = zt.rLeg = 0;
    const sp = npc.hitSpring;
    sp.sX = sp.sY = sp.sZ = sp.vsX = sp.vsY = sp.vsZ = 0;
    sp.hX = sp.hY = sp.vhX = sp.vhY = 0;
    sp.laX = sp.raX = sp.vlaX = sp.vraX = 0;
  }

  injectHitSpring(npc, hitZone, hitDir, knockback) {
    const sp = npc.hitSpring;
    const power = THREE.MathUtils.clamp(knockback * 0.55, 2.5, 9.5);
    const yaw = npc.mesh.rotation.y;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const localFwd = (hitDir.x || 0) * fwdX + (hitDir.z || 0) * fwdZ;
    const localRight = (hitDir.x || 0) * rightX + (hitDir.z || 0) * rightZ;

    if (hitZone === "head") {
      sp.vhX += -localFwd * power * 1.45;
      sp.vhY += localRight * power * 1.6;
      sp.vsX += -localFwd * power * 0.55;
    } else if (hitZone === "lArm") {
      sp.vlaX -= power * 1.8;
      sp.vsY += power * 1.3;
      sp.vsZ -= power * 0.45;
    } else if (hitZone === "rArm") {
      sp.vraX -= power * 1.8;
      sp.vsY -= power * 1.3;
      sp.vsZ += power * 0.45;
    } else {
      sp.vsX += -localFwd * power * 1.1;
      sp.vsZ += -localRight * power * 0.65;
      sp.vhX += localFwd * power * 0.5;
    }
  }

  applyProceduralJointPhysics(npc, delta) {
    const dt = Math.min(delta, 0.033);
    const sp = npc.hitSpring;
    const k = 95;
    const c = 14;

    const step = (val, vel) => {
      const acc = -k * val - c * vel;
      const nv = vel + acc * dt;
      return [THREE.MathUtils.clamp(val + nv * dt, -0.85, 0.85), nv];
    };

    [sp.sX, sp.vsX] = step(sp.sX, sp.vsX);
    [sp.sY, sp.vsY] = step(sp.sY, sp.vsY);
    [sp.sZ, sp.vsZ] = step(sp.sZ, sp.vsZ);
    [sp.hX, sp.vhX] = step(sp.hX, sp.vhX);
    [sp.hY, sp.vhY] = step(sp.hY, sp.vhY);
    [sp.laX, sp.vlaX] = step(sp.laX, sp.vlaX);
    [sp.raX, sp.vraX] = step(sp.raX, sp.vraX);

    const r = npc.rig;
    r.spine.rotation.x += sp.sX;
    r.spine.rotation.y += sp.sY;
    r.spine.rotation.z += sp.sZ;
    r.head.rotation.x += sp.hX;
    r.head.rotation.y += sp.hY;
    r.leftArm.rotation.x += sp.laX;
    r.rightArm.rotation.x += sp.raX;

    // visible slip / weave: body leans out of the punch line, head tucks, then snaps back
    if ((npc.slipUntil || 0) > (this.clock || 0)) {
      const t = 1 - (npc.slipUntil - this.clock) / 0.4;
      const env = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI);
      const side = npc.slipSide || 1;
      r.spine.rotation.z += side * 0.55 * env;
      r.spine.rotation.x += 0.22 * env;
      r.head.rotation.z -= side * 0.35 * env;
      r.pelvis.position.x += side * 0.12 * env;
      r.leftArm.rotation.x += 0.5 * env;
      r.rightArm.rotation.x += 0.5 * env;
    }

    if (npc.rArmDisabled && npc.state !== "downed") {
      r.rightArm.rotation.set(-0.08 + sp.raX * 0.5, 0.14, 0.24);
      r.rElbow.rotation.x = 0.26;
    }
    if (npc.lArmDisabled && npc.state !== "downed") {
      r.leftArm.rotation.set(-0.08 + sp.laX * 0.5, -0.14, -0.24);
      r.lElbow.rotation.x = 0.26;
    }
  }

  enterLiveKnockdown(
    npc,
    hitDir,
    knockback,
    hitZone,
    goDownedAfter = false,
    unconscious = false,
    reaction = null
  ) {
    this.releaseActivity(npc);
    npc.collapse = npc.anim.dizzy = null;
    npc.state = "knockdown";
    npc.downedAfterKnockdown = goDownedAfter;
    npc.isUnconscious = unconscious;
    npc.koTimer = unconscious ? 3.5 + Math.random() * 1.7 : 0;
    npc.knockdownElapsed = 0;
    npc.settleTimer = 0;
    npc.vx = 0;
    npc.vz = 0;
    npc.hpBar.group.visible = false;
    npc.anim.stopOverlays();

    if (this.ragdollSystem) {
      this.releaseLiveRagdoll(npc);
      npc.ragdollRootYaw = npc.mesh.rotation.y;
      const kb = reaction?.speed ?? Math.min(13.5, Math.max(5.5, knockback * 0.72));
      npc.liveRagdoll = this.ragdollSystem.spawn(
        npc.mesh.position,
        npc.mesh.rotation.y,
        {
          x: (hitDir.x || 0) * kb,
          y: reaction?.lift ?? (hitZone === "lLeg" || hitZone === "rLeg" ? 2.8 : 2.2),
          z: (hitDir.z || 0) * kb,
        },
        this.getAppearance(npc),
        hitZone,
        npc.rig,
        { isLiveKnockdown: true, isUnconscious: unconscious }
      );
      if (npc.liveRagdoll) {
        npc.mesh.visible = true;
        return;
      }
    }

    npc.knockdownTimer = 0.9;
    npc.downedPose = "downed_writhe";
    npc.anim.setBase("downed_writhe", 1.0);
    npc.anim.playImpact("collapse_back");
  }

  // chasing or fleeing and a median / low wall / fence stands in the way: hop over it instead of stopping
  _tryVault(npc, cm) {
    if (npc.vault || (npc.vaultCd || 0) > this.clock) return false;
    if (npc.state !== "aggro" && npc.state !== "flee") return false;
    if (npc.legInjured || npc.perch || npc.dead || npc.liveRagdoll) return false;
    const pp = this._pp, p = npc.mesh.position;
    let dx = pp.x - p.x, dz = pp.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 2.8) return false; // already on top of the target
    dx /= d; dz /= d;
    if (npc.state === "flee") { dx = -dx; dz = -dz; }
    const pr = probeVault(cm, p.x, p.y, p.z, dx, dz);
    npc.vaultCd = this.clock + 1.2;
    if (!pr) return false;
    startVault(npc, p, pr, getWalkY(pr.ex, pr.ez, p.y), npc.anim);
    return true;
  }

  snapToGround(npc, chunkManager = null) {
    // wall collision every other tick per NPC (walkers move < 0.1 m per tick): halves the broad-phase cost with 100+ pedestrians
    if (chunkManager && ((npc._snapTick = (npc._snapTick | 0) + 1) & 1) === 0) {
      const col = chunkManager.resolveCollision(
        npc.mesh.position.x,
        npc.mesh.position.z,
        0.52,
        npc.mesh.position.y
      );
      if (col.hit) {
        if (!this._tryVault(npc, chunkManager)) {
          npc.mesh.position.x = col.x;
          npc.mesh.position.z = col.z;
          npc.strafeDir = -npc.strafeDir;
        }
      }
    }
    npc.mesh.position.y = climbFloor(npc, npc.mesh.position, chunkManager, getWalkY(
      npc.mesh.position.x,
      npc.mesh.position.z,
      npc.mesh.position.y
    ));
    const fy = npc.high ? null : npc.floorAt?.(npc.mesh.position.x, npc.mesh.position.z);
    if (fy != null) npc.mesh.position.y = fy; // a shop floor sits a little above the ground the road code knows
    if (npc.perch && npc.war) {
      // rooftop gunmen stay on their roof, unless it collapsed or they were knocked off the edge
      if (perchHolds(npc, npc.mesh.position.x, npc.mesh.position.z)) npc.mesh.position.y = npc.perchY;
      else npc.perch = false;
    }
  }

  setShadow(npc, enabled) {
    if (npc.rig.shadowMeshes) {
      npc.rig.shadowMeshes[0].castShadow = enabled;
      npc.rig.shadowMeshes[1].castShadow = enabled;
    }
  }

  startCombatRoll(npc, targetPos) {
    const dx = targetPos.x - npc.mesh.position.x;
    const dz = targetPos.z - npc.mesh.position.z;
    const dist = Math.hypot(dx, dz) || 1;
    const sideX = -dz / dist;
    const sideZ = dx / dist;
    npc.strafeDir = Math.random() > 0.5 ? 1 : -1;
    npc.rollDirX = sideX * npc.strafeDir;
    npc.rollDirZ = sideZ * npc.strafeDir;
    npc.rollTimer = 0.8;
    npc.rollCooldown = 3.6 + Math.random() * 2.0;
    npc.pendingRoll = false;
    npc.state = "evade_roll";
    npc.mesh.rotation.y = Math.atan2(-npc.rollDirX, -npc.rollDirZ);
    npc.anim.stopOverlays();
    npc.anim.playAction("combat_roll");
  }

  executeFinisherKill(
    npc,
    hitDir,
    knockback,
    hitZone,
    pickupManager,
    goreOpts = {}
  ) {
    this.releaseLiveRagdoll(npc);
    this.releaseActivity(npc);
    npc.hp = 0;
    this.finalizeRagdollDeath(
      npc,
      hitDir,
      knockback,
      hitZone,
      pickupManager,
      goreOpts
    );
  }

  // Real carjack: the driver starts SEATED inside the car and is driven by the engine until thrown out
  beginDriverPull(seatPos, carHeading) {
    let candidate = null, maxDistSq = -1;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.cast || (n.state !== "walk" && n.state !== "respawning")) continue;
      if (n.corpse) continue;
      if (n.reinf) continue;
      const dSq = (n.mesh.position.x - seatPos.x) ** 2 + (n.mesh.position.z - seatPos.z) ** 2;
      if (dSq > maxDistSq) { maxDistSq = dSq; candidate = n; }
    }
    if (!candidate) return null;
    this.resetHealthAndLimbs(candidate);
    candidate.mesh.visible = true;
    candidate.mesh.position.copy(seatPos);
    candidate.mesh.rotation.set(0, carHeading + Math.PI / 2, 0);
    candidate.state = "finisher_locked"; // frozen & externally animated
    candidate.hpBar.group.visible = false;
    candidate.anim.stopOverlays();
    candidate.anim.setBase("downed_sit", 1);
    return candidate;
  }

  releaseDriver(n, outDir, angry) {
    if (!n) return;
    n.state = "walk";
    n.isFighter = angry;
    this.enterLiveKnockdown(n, outDir, 12, "torso", false, false);
  }

  spawnEjectedDriver(doorPos, carHeading, isAngry) {
    let candidate = null;
    let maxDistSq = -1;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.cast || (n.state !== "walk" && n.state !== "respawning")) continue;
      if (n.corpse) continue;
      const dx = n.mesh.position.x - doorPos.x;
      const dz = n.mesh.position.z - doorPos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > maxDistSq) {
        maxDistSq = dSq;
        candidate = n;
      }
    }
    if (!candidate) return null;

    this.resetHealthAndLimbs(candidate);
    candidate.mesh.visible = true;
    candidate.mesh.position.set(
      doorPos.x,
      getWalkY(doorPos.x, doorPos.z, doorPos.y),
      doorPos.z
    );
    candidate.mesh.rotation.set(0, carHeading + Math.PI / 2, 0);
    candidate.isFighter = isAngry;

    const outX = -Math.cos(carHeading);
    const outZ = Math.sin(carHeading);
    this.enterLiveKnockdown(
      candidate,
      { x: outX, z: outZ },
      11,
      "torso",
      false,
      false
    );
    return candidate;
  }

  getCriminalNPCs() {
    this._criminalsBuf.length = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (
        n.isCriminal &&
        (n.mesh.visible || n.liveRagdoll) &&
        n.state !== "respawning" &&
        n.state !== "dying" &&
        n.state !== "downed" &&
        n.state !== "finisher_locked"
      ) {
        this._criminalsBuf.push(n);
      }
    }
    return this._criminalsBuf;
  }

  applyExplosion(center, radius, pickupManager) {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (
        (!n.mesh.visible && !n.liveRagdoll) ||
        n.state === "respawning" ||
        n.state === "dying" ||
        n.state === "finisher_locked"
      )
        continue;
      const dx = n.mesh.position.x - center.x;
      const dz = n.mesh.position.z - center.z;
      const dist = Math.hypot(dx, dz);
      if (dist < radius && Math.abs(n.mesh.position.y - center.y) < 6) {
        const dir = {
          x: dist > 0.1 ? dx / dist : 1,
          z: dist > 0.1 ? dz / dist : 0,
        };
        const falloff = 1 - dist / radius;
        n._ph = true;
        this.damageNPC(
          n,
          160 * falloff,
          dir,
          22 * falloff + 8,
          pickupManager,
          "torso",
          null,
          0,
          false,
          { sourceType: "explosion", explosive: true }
        );
      }
    }
  }

  pickDownedPose(npc, hitZone) {
    if (!npc.isArmed || npc.rArmDisabled) return "downed_writhe";
    if (hitZone === "lLeg" || hitZone === "rLeg") {
      return Math.random() < 0.62 ? "downed_kneel_shoot" : "downed_side_shoot";
    }
    return SHOOT_DOWNED_POSES[
      Math.floor(Math.random() * SHOOT_DOWNED_POSES.length)
    ];
  }

  updateHealthBar(npc, playerPos) {
    const show =
      npc.mesh.visible &&
      npc.hp < npc.maxHp &&
      npc.hp > 0 &&
      npc.state !== "respawning" &&
      npc.state !== "dying" &&
      npc.state !== "finisher_locked";
    npc.hpBar.group.visible = show;
    if (!show) return;

    const ratio = THREE.MathUtils.clamp(npc.hp / npc.maxHp, 0.01, 1);
    npc.hpBar.fill.scale.x = ratio;
    npc.hpBar.fillMat.color.setHex(
      npc.isUnconscious
        ? 0xa855f7
        : ratio > 0.5
          ? 0x22c55e
          : ratio > 0.28
            ? 0xf59e0b
            : 0xef4444
    );
    const isLow = npc.state === "downed" || npc.state === "knockdown";
    npc.hpBar.group.position.y = isLow
      ? npc.downedPose === "downed_kneel_shoot"
        ? 1.48
        : 0.95
      : 2.08;
    npc.hpBar.group.rotation.y =
      Math.atan2(
        playerPos.x - npc.mesh.position.x,
        playerPos.z - npc.mesh.position.z
      ) - npc.mesh.rotation.y;
  }

  placeNearPlayer(npc, px, pz, initial = false, chunkManager = null) {
    if (npc.cast && !initial) { this.removeCast(npc); return; } // a shopkeeper is not recycled into a passer-by
    npc.perch = false; // a rooftop spot never survives being moved somewhere else
    this.resetHealthAndLimbs(npc);
    npc.rivalTarget = null;
    npc.isCriminal = false;
    npc.crimeTimer = 0;
    npc.vx = 0;
    npc.vz = 0;
    npc.aimYaw = 0;
    npc.groundRecoil = 0;
    npc.staggerTimer = 0;
    npc.knockdownTimer = 0;
    npc.getupTimer = 0;
    npc.blockTimer = 0;
    npc.rollTimer = 0;
    npc.rollCooldown = 0;
    npc.pendingRoll = false;
    npc.dyingTimer = 0;
    npc.activityCooldown = 2 + Math.random() * 5;
    npc.mesh.visible = true;
    npc.mesh.rotation.set(0, 0, 0);
    npc.hpBar.group.visible = false;
    npc.anim.stopOverlays();
    if (npc.gunMesh) npc.gunMesh.visible = false;
    if (npc.muzzleFlash) npc.muzzleFlash.visible = false;

    // 55% chance to respawn directly into a nearby open building or gathering spot!
    if (chunkManager && Math.random() < 0.55) {
      const spot = this.findBestActivitySpot(
        npc,
        chunkManager,
        { x: px, z: pz },
        110
      );
      if (spot && Math.hypot(spot.x - px, spot.z - pz) > 18) {
        spot.occupiedBy = npc;
        npc.activitySpot = spot;
        npc.state = "do_activity";
        npc.activityTimer = 18 + Math.random() * 24;
        npc.mesh.position.set(spot.x, onPaving(spot), spot.z);
        npc.mesh.rotation.set(0, spot.yaw, 0);
        npc.anim.setBase("idle", 1.0);
        return;
      }
    }

    const cx = Math.floor(px / this.chunkSize);
    const cz = Math.floor(pz / this.chunkSize);
    const side =
      Math.random() > 0.5 ? this.sidewalkOffset : -this.sidewalkOffset;
    const chunkOffset = initial
      ? Math.floor(Math.random() * 3) - 1
      : Math.random() > 0.5
        ? 1
        : -1;

    npc.state = "walk";
    npc.anim.setBase(
      npc.job === "jogger" ? "run" : "walk",
      npc.job === "jogger" ? 0.8 : 0.85
    );

    npc.axis = Math.random() > 0.5 ? "x" : "z";
    npc.dir = Math.random() > 0.5 ? 1 : -1;

    if (!initial) {
      // balanced density: re-seed pedestrians on the nearest sidewalk lines in a 22-65 m ring around the player
      // (they used to land 70-110 m away, so the street next to you felt empty while far streets were crowded)
      const cs = this.chunkSize;
      const ang = Math.random() * Math.PI * 2;
      const rr = 28 + Math.random() * 40;
      const tx = px + Math.cos(ang) * rr, tz = pz + Math.sin(ang) * rr;
      if (npc.axis === "z") {
        const x = Math.round(tx / cs) * cs + side;
        npc.mesh.position.set(x, getWalkY(x, tz, 0), tz);
        npc.mesh.rotation.y = npc.dir === 1 ? Math.PI : 0;
      } else {
        const z = Math.round(tz / cs) * cs + side;
        npc.mesh.position.set(tx, getWalkY(tx, z, 0), z);
        npc.mesh.rotation.y = npc.dir === 1 ? -Math.PI / 2 : Math.PI / 2;
      }
      const q = npc.mesh.position;
      if (Math.hypot(q.x - px, q.z - pz) < 14) { // snapped onto the player's own spot: push it along its walking axis
        if (npc.axis === "z") q.z += (npc.dir || 1) * 30; else q.x += (npc.dir || 1) * 30;
        q.y = getWalkY(q.x, q.z, 0);
      }
    } else if (npc.axis === "z") {
      const x =
        (cx + (Math.floor(Math.random() * 3) - 1)) * this.chunkSize + side;
      const z =
        (cz + chunkOffset) * this.chunkSize + (Math.random() - 0.5) * 50;
      npc.mesh.position.set(x, getWalkY(x, z, 0), z);
      npc.mesh.rotation.y = npc.dir === 1 ? Math.PI : 0;
    } else {
      const z =
        (cz + (Math.floor(Math.random() * 3) - 1)) * this.chunkSize + side;
      const x =
        (cx + chunkOffset) * this.chunkSize + (Math.random() - 0.5) * 50;
      npc.mesh.position.set(x, getWalkY(x, z, 0), z);
      npc.mesh.rotation.y = npc.dir === 1 ? -Math.PI / 2 : Math.PI / 2;
    }
    // themed towns have their streets through the chunk centres: put pedestrians on those instead of the chunk edge
    const pp = npc.mesh.position;
    if (getTown(pp.x, pp.z, 0)) {
      const cs = this.chunkSize;
      const off = (Math.random() > 0.5 ? 1 : -1) * 3.2;
      if (npc.axis === "z") pp.x = (Math.floor(pp.x / cs) + 0.5) * cs + off;
      else pp.z = (Math.floor(pp.z / cs) + 0.5) * cs + off;
      pp.y = getWalkY(pp.x, pp.z, 0);
    }
  }

  damageNPC(
    npc,
    amount,
    hitDir,
    knockback = 12,
    pickupManager = null,
    hitZone = "torso",
    impactClip = null,
    ragdollDelay = 0.24,
    isMelee = false,
    goreOpts = null
  ) {
    if (
      npc.state === "respawning" ||
      npc.state === "dying" ||
      npc.state === "finisher_locked"
    )
      return { blocked: false, dodged: false };

    // Interrupt any indoor/outdoor activity immediately when attacked!
    this.releaseActivity(npc);
    if (npc._ph) {
      npc._ph = false;
      npc.killedByPlayer = true;
      if (npc.gang) this.startGangWar(npc.gang);
      if (npc.isArmed && npc.state === "aggro") npc.seekCover = true;
    }

    // only melee can be rolled away from: bullets are too fast to dodge (they used to pass straight through rolling NPCs)
    if (isMelee && npc.state === "evade_roll" && npc.rollTimer > 0.14 && hitZone !== "car") {
      return { blocked: false, dodged: true };
    }
    const facing = isMelee && canGuard(npc.mesh.rotation.y, hitDir.x, hitDir.z);
    if (isMelee && duckAvoids(npc.anim, hitZone, goreOpts?.moveId)) {
      return { blocked: false, dodged: true };
    }
    if (facing && (npc.dodgeUntil || 0) > (this.clock || 0)) {
      return { blocked: false, dodged: true };
    }

    const canBlock = !npc.lArmDisabled && !npc.rArmDisabled;
    if (facing && npc.state === "blocking" && canBlock && npc.hp > 32) {
      npc.hp = Math.max(15, npc.hp - amount * 0.22);
      npc.vx = hitDir.x * 2.8;
      npc.vz = hitDir.z * 2.8;
      npc.blockTimer = 0.14;
      npc.attackCooldown = 0.22;
      npc.comboQueue = 2;
      return { blocked: true, dodged: false };
    }

    if (
      facing &&
      npc.state === "aggro" &&
      !npc.anim.isActionPlaying() &&
      npc.hp > 34
    ) {
      const roll = Math.random();
      if (!npc.legInjured && npc.rollCooldown <= 0 && roll < npc.skill * 0.18) {
        const sideX = -hitDir.z;
        const sideZ = hitDir.x;
        npc.strafeDir = Math.random() > 0.5 ? 1 : -1;
        npc.rollDirX = sideX * npc.strafeDir;
        npc.rollDirZ = sideZ * npc.strafeDir;
        npc.rollTimer = 0.8;
        npc.rollCooldown = 3.8;
        npc.state = "evade_roll";
        npc.mesh.rotation.y = Math.atan2(-npc.rollDirX, -npc.rollDirZ);
        npc.anim.playAction("combat_roll");
        return { blocked: false, dodged: true };
      }
      if (!npc.legInjured && roll < npc.skill * 0.30) {
        npc.slipUntil = (this.clock || 0) + 0.4;
        npc.slipSide = Math.random() < 0.5 ? 1 : -1;
        npc.vx = hitDir.x * 7.8;
        npc.vz = hitDir.z * 7.8;
        npc.attackCooldown = 0.28;
        npc.comboQueue = 2;
        npc.anim.setBase("walk_back", 1.4);
        return { blocked: false, dodged: true };
      }
      if (canBlock && roll < npc.skill * 0.54) {
        npc.state = "blocking";
        npc.blockTimer = 0.42;
        npc.hp = Math.max(15, npc.hp - amount * 0.25);
        npc.vx = hitDir.x * 3.2;
        npc.vz = hitDir.z * 3.2;
        npc.attackCooldown = 0.24;
        npc.comboQueue = 2;
        return { blocked: true, dodged: false };
      }
    }

    if (npc._woundHandled) npc._woundHandled = false;
    else if (amount > 2 && hitZone !== "car") BloodFX.wound(npc.rig, hitZone, amount);
    const zoneKey = npc.zoneTrauma[hitZone] !== undefined ? hitZone : "torso";
    npc.zoneTrauma[zoneKey] += amount;
    const zTrauma = npc.zoneTrauma[zoneKey];

    let limbSwept = false;
    if (hitZone === "lLeg" && zTrauma >= 22) {
      npc.legInjured = "left";
      if (!npc.lLegDisabled) {
        npc.lLegDisabled = true;
        limbSwept = true;
      }
    }
    if (hitZone === "rLeg" && zTrauma >= 22) {
      npc.legInjured = "right";
      if (!npc.rLegDisabled) {
        npc.rLegDisabled = true;
        limbSwept = true;
      }
    }
    if (hitZone === "rArm" && zTrauma >= 24 && !npc.rArmDisabled) {
      npc.rArmDisabled = true;
      if (npc.isArmed) {
        npc.isArmed = false;
        if (npc.gunMesh) npc.gunMesh.visible = false;
        if (npc.muzzleFlash) npc.muzzleFlash.visible = false;
        if (pickupManager) pickupManager.spawn(npc.mesh.position, npc.weaponId);
      }
    }
    if (hitZone === "lArm" && zTrauma >= 24 && !npc.lArmDisabled) {
      npc.lArmDisabled = true;
    }

    const mergedGore = {
      ...(goreOpts || {}),
      sourceType:
        goreOpts?.sourceType ||
        (hitZone === "car" ? "car" : isMelee ? "melee" : "pistol"),
      zoneTrauma: zTrauma,
    };

    npc.hp -= amount;
    npc.rollTimer = 0;
    this.voice?.hurt(npc, amount, hitZone, isMelee);

    if (npc.liveRagdoll && this.ragdollSystem) {
      if (npc.hp <= 0) {
        this.onKilled(npc);
        const liveR = npc.liveRagdoll;
        npc.liveRagdoll = null;
        npc.state = "respawning";
        npc.respawnTimer = 6;
        npc.isCriminal = false;
        npc.rivalTarget = null;
        npc.mesh.visible = false;
        npc.hpBar.group.visible = false;
        if (npc.isArmed && pickupManager) {
          pickupManager.spawn(npc.mesh.position, npc.weaponId);
        }
        liveR.rigDriven = true;
        liveR.severed = liveR.severed || {};
        this.ragdollSystem.convertToDead(
          liveR,
          hitDir,
          knockback,
          hitZone,
          mergedGore
        );
        this._beginCorpse(npc, liveR);
      } else {
        this.ragdollSystem.applyImpulse(
          npc.liveRagdoll,
          hitDir,
          knockback,
          hitZone
        );
        npc.settleTimer = 0;
        if (hitZone === "head" && amount >= 28) {
          npc.isUnconscious = true;
          npc.liveRagdoll.isUnconscious = true;
          npc.koTimer = Math.max(npc.koTimer, 3.8);
        }
        if (npc.hp <= 32 || (npc.lLegDisabled && npc.rLegDisabled)) {
          npc.downedAfterKnockdown = true;
        }
      }
      return { blocked: false, dodged: false };
    }

    this.injectHitSpring(npc, hitZone, hitDir, knockback);

    const wasDowned = npc.state === "downed";
    const hold = isMelee && !!goreOpts?.hold;
    const reaction = hold && !wasDowned && npc.hp > 0 ? receiveBlow(npc, this.clock || 0,
      npc.mesh.rotation.y, { ...goreOpts, knockdown: goreOpts.launch, hitZone,
        weak: npc.hp <= 32 || (npc.lLegDisabled && npc.rLegDisabled),
        knockback, dirX: hitDir.x, dirZ: hitDir.z }, 2.8) : null;
    const drop = reaction?.drop;
    npc.pendingRoll = false;
    npc.comboQueue = 0;
    npc.dodgeUntil = npc.slipUntil = 0;
    npc.slipCounter = false;
    if (!wasDowned && !reaction) { // fists push him the way he stands: back, forward or sideways
      const y0 = npc.mesh.rotation.y;
      npc.mesh.rotation.y =
        Math.atan2(hitDir.x, hitDir.z) + (Math.random() - 0.5) * 0.38;
      npc.anim.yawFrom(y0 - npc.mesh.rotation.y); // the blow turns him, he does not snap round
    }

    const slideSpeed = wasDowned
      ? Math.min(4.5, knockback * 0.3)
      : hold && !drop
        ? Math.min(3.6, 1.2 + knockback * 0.13)
        : Math.min(11, Math.max(4.5, knockback * 0.65));
    npc.vx = hitDir.x * slideSpeed;
    npc.vz = hitDir.z * slideSpeed;

    const bothLegsBroken = npc.lLegDisabled && npc.rLegDisabled;
    const isKnockoutHit =
      hitZone === "head" && (hold ? drop && (zTrauma >= 70 || knockback >= 22) : amount >= 36 || knockback >= 13.5 || zTrauma >= 58);

    if (npc.hp <= 0) {
      npc.hpBar.group.visible = false;
      npc.anim.stopOverlays();
      const delay =
        hitZone === "car" || wasDowned ? 0 : Math.min(0.12, ragdollDelay);
      if (delay <= 0.02) {
        this.finalizeRagdollDeath(
          npc,
          hitDir,
          knockback,
          hitZone,
          pickupManager,
          mergedGore
        );
      } else {
        const reactClip =
          impactClip ||
          (hitZone === "head"
            ? "impact_head_snap"
            : hitZone === "torso"
              ? "impact_gut_fold"
              : "impact_stagger_left");
        npc.anim.playImpact(reactClip);
        npc.state = "dying";
        npc.dyingTimer = delay;
        npc.deathData = {
          hitDir: { x: hitDir.x, z: hitDir.z },
          knockback,
          hitZone,
          pickupManager,
          goreOpts: mergedGore,
        };
      }
    } else if (isKnockoutHit && !wasDowned) {
      this.enterLiveKnockdown(
        npc,
        hitDir,
        Math.max(9, knockback),
        hitZone,
        npc.hp <= 22 || bothLegsBroken,
        true
      );
    } else if ((npc.hp <= 32 || bothLegsBroken) && !wasDowned && !reaction?.dizzy) {
      npc.downedPose = this.pickDownedPose(npc, hitZone);
      this.enterLiveKnockdown(
        npc,
        hitDir,
        Math.max(8, knockback),
        hitZone,
        true,
        false
      );
    } else if (
      npc.hp > 32 &&
      !wasDowned &&
      (hold ? drop : knockback >= 11.5 ||
        limbSwept ||
        hitZone === "car" ||
        (isMelee && amount >= 34))
    ) {
      this.enterLiveKnockdown(npc, hitDir, knockback, hitZone, false, false, reaction);
    } else if (wasDowned) {
      npc.groundRecoil = 0.45;
      npc.shootCooldown = Math.max(npc.shootCooldown, 0.6);
    } else {
      npc.anim.stopOverlays();
      const reactClip =
        impactClip ||
        (hitZone === "head"
          ? "impact_head_snap"
          : hitZone === "torso"
            ? "impact_gut_fold"
            : "impact_stagger_left");
      npc.dazed = !!reaction?.dazed;
      npc.collapse = reaction?.collapse ? { x: hitDir.x, z: hitDir.z } : null;
      if (reaction) reelFrom(npc.anim, { dirX: hitDir.x, dirZ: hitDir.z }, reaction);
      npc.anim.playImpact(reaction?.clip || reactClip, npc.dazed ? 0.8 : 1);
      npc.state = "stagger";
      npc.staggerTimer = hold ? Math.max(0.42, reaction?.duration || 0) : 0.34;
      npc.anim.setBase("idle", 1.0);
      if (
        !npc.dazed && !npc.legInjured &&
        npc.rollCooldown <= 0 &&
        (npc.isArmed || npc.isFighter) &&
        Math.random() < npc.skill * 0.48
      ) {
        npc.pendingRoll = true;
      }
    }

    return { blocked: false, dodged: false };
  }

  finalizeRagdollDeath(
    npc,
    hitDir,
    knockback,
    hitZone,
    pickupManager,
    goreOpts = {}
  ) {
    this.onKilled(npc);
    this.releaseLiveRagdoll(npc);
    this.releaseActivity(npc);
    npc.state = "respawning";
    npc.respawnTimer = 6;
    npc.isCriminal = false;
    npc.rivalTarget = null;
    npc.mesh.visible = false;
    npc.hpBar.group.visible = false;

    if (npc.isArmed && pickupManager) {
      pickupManager.spawn(npc.mesh.position, npc.weaponId);
    }
    if (this.ragdollSystem) {
      const deadR = this.ragdollSystem.spawn(
        npc.mesh.position,
        npc.mesh.rotation.y,
        {
          x: hitDir.x * knockback,
          y: goreOpts.lift ?? (hitZone === "head" ? 2.4 : 3.2),
          z: hitDir.z * knockback,
        },
        this.getAppearance(npc),
        hitZone,
        npc.rig,
        { ...goreOpts, rigDriven: true }
      );
      if (deadR) this._beginCorpse(npc, deadR);
    }
  }

  // ===== CORPSES: the dead NPC keeps its own character model (face, hair, clothes) and is posed every frame from
  // the physics ragdoll, exactly like a live knockdown. Severed limbs / crushed heads are hidden on the rig and the
  // flying piece + gore (intestines, brain, bones, veins) come from the ragdoll. State stays "respawning" so every
  // system already treats the NPC as dead; it respawns when the body expires.
  _beginCorpse(n, r) {
    r.owner = n;
    r.rigDriven = true;
    n.corpse = r;
    n._corpseRest = false;
    n._corpseSev = "";
    n.mesh.visible = true;
    n.hpBar.group.visible = false;
    if (n.gunMesh) n.gunMesh.visible = false;
    n.anim.stopOverlays();
    n.ragdollRootYaw = n.mesh.rotation.y;
    n._corpseY = undefined;
    r.life = 10; // left alone, a body lies for 10 s; every new hit keeps it around a bit longer
    r.group.position.y = 0;
    n.respawnTimer = r.life;
    this.ragdollSystem.syncMeshes(r);
  }

  // shooting / punching / kicking / running over a dead body: physical impulse, blood, and enough damage tears it apart
  hitCorpse(n, dir, kb = 10, zone = "torso", goreOpts = {}, dmg = 20) {
    const r = n.corpse;
    if (!r || !r.active || r.owner !== n || !this.ragdollSystem) return false;
    const RS = this.ragdollSystem;
    RS.shootBody(r, dir, kb, zone, goreOpts, dmg);
    r.muscleTimer = 0;
    r.life = Math.min(20, Math.max(r.life, 8));
    n.respawnTimer = r.life;
    r.group.position.y = 0;
    n._corpseRest = false;
    RS.syncMeshes(r);
    return true;
  }

  // ray vs the body lying on the ground (physics nodes), for bullets
  rayTestCorpse(origin, dir, maxDist, n) {
    const r = n.corpse;
    if (!r || !r.active || r.owner !== n) return null;
    return this.ragdollSystem.rayTestBody(r, origin, dir, maxDist, null);
  }

  _updateCorpse(n, delta) {
    const r = n.corpse;
    if (!r || !r.active || r.owner !== n || r.isLive) return false;
    const sv = r.severed || {};
    const key = (sv.head || r.headCrushed ? "h" : "") + (sv.lArm ? "a" : "") + (sv.rArm ? "b" : "") + (sv.lLeg ? "c" : "") + (sv.rLeg ? "d" : "");
    if (key !== n._corpseSev) {
      n._corpseSev = key;
      const rig = n.rig;
      if (rig.head) rig.head.visible = !(sv.head || r.headCrushed);
      if (rig.leftArm) rig.leftArm.visible = !sv.lArm;
      if (rig.rightArm) rig.rightArm.visible = !sv.rArm;
      if (rig.leftLeg) rig.leftLeg.visible = !sv.lLeg;
      if (rig.rightLeg) rig.rightLeg.visible = !sv.rLeg;
    }
    // fade out: the last second the body sinks into the ground instead of popping away
    if (r.life < 1.1) {
      const sink = Math.min(0.9, (1.1 - r.life) * 0.85);
      r.group.position.y = -sink;
      n.mesh.position.y = (n._corpseY ?? n.mesh.position.y) - sink;
      return true;
    }
    if (r.sleeping && n._corpseRest) return true; // body at rest: pose is final, nothing to do
    const info = this.ragdollSystem.getRagdollPoseInfo(r);
    if (!info) return false;
    const gy = (window.__BODY_FLOOR__ || getWalkY)(info.x, info.z, info.y);
    n.mesh.position.set(info.x, gy, info.z);
    n.mesh.rotation.set(0, n.ragdollRootYaw, 0);
    this.ragdollSystem.extractRigPose(r, info.x, gy, info.z, n.ragdollRootYaw, this._ragdollPoseBuf);
    n.anim.applyRagdollPose(this._ragdollPoseBuf, delta);
    n._corpseRest = !!r.sleeping;
    n._corpseY = gy;
    return true;
  }

  _endCorpse(n) {
    const rig = n.rig;
    if (rig.head) rig.head.visible = true;
    if (rig.leftArm) rig.leftArm.visible = true;
    if (rig.rightArm) rig.rightArm.visible = true;
    if (rig.leftLeg) rig.leftLeg.visible = true;
    if (rig.rightLeg) rig.rightLeg.visible = true;
    if (rig.human) rig.human.dead = false;
    const r = n.corpse;
    if (r && r.owner === n) { r.owner = null; r.group.position.y = 0; this.ragdollSystem.release(r); }
    n.corpse = null;
    n._corpseSev = "";
    n.mesh.visible = false;
    BloodFX.clear(rig);
  }

  // ======================= VENDETTA: gang wars + family revenge =======================
  markPlayerHit(npc) {
    npc._ph = true;
  }

  isUsable(n) {
    return !(
      n.state === "respawning" || n.state === "dying" || n.state === "finisher_locked" ||
      n.state === "knockdown" || n.state === "downed"
    );
  }

  startGangWar(gang) {
    const first = !(this.gangHeat[gang] > 0);
    this.gangHeat[gang] = 110;
    if (first && this.onEvent) this.onEvent("gang_war", gang);
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.gang === gang && this.isUsable(n)) this.joinWar(n);
    }
    if (first) this.callReinforcements(gang);
    if (this.onGangAlert) this.onGangAlert(gang);
  }

  joinWar(n) {
    if (!this.isUsable(n)) return;
    this.releaseActivity(n);
    n.war = true;
    n.isCriminal = true;
    n.crimeTimer = 30;
    if (n.isArmed && !n.rArmDisabled && n.gunMesh) n.gunMesh.visible = true;
    const busy = ["aggro", "stagger", "getup", "evade_roll", "blocking", "held", "cast"];
    if (!busy.includes(n.state)) {
      n.state = "aggro";
      n.mesh.visible = true;
      n.shootCooldown = 0.5 + Math.random() * 0.9;
      n.tacState = "engage";
    }
  }

  endWar(gang) {
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.gang !== gang) continue;
      n.war = false;
      n.perch = false;
      if (n.reinf && n.state !== "respawning") {
        this.releaseLiveRagdoll(n);
        this.releaseActivity(n);
        n.mesh.visible = false;
        n.hpBar.group.visible = false;
        n.state = "respawning";
        n.respawnTimer = 9999;
      }
    }
    if (this.onEvent) this.onEvent("gang_peace", gang);
  }

  callReinforcements(gang) {
    const want = 3;
    let have = 0;
    for (const n of this.npcs) if (n.reinf && n.gang === gang && n.state !== "respawning") have++;
    for (let k = have; k < want; k++) {
      let r = this.npcs.find((n) => n.reinf && n.gang === gang && n.state === "respawning" && n.respawnTimer > 900);
      if (!r) {
        if (this.npcs.filter((n) => n.reinf).length >= 8) break;
        this.spawnNPC(gang === "red" ? 0 : 4);
        r = this.npcs[this.npcs.length - 1];
        r.reinf = true;
        r.mesh.visible = false;
        r.hpBar.group.visible = false;
      }
      r.state = "respawning";
      r.respawnTimer = 2.5 + k * 2.2; // trickle in like a real gang response
    }
  }

  isPerched(n) {
    return !!n.perch && !!n.war;
  }

  placeReinforcement(n, playerPos, chunkManager) {
    n.perch = false;
    this.placeNearPlayer(n, playerPos.x, playerPos.z, false, null);
    // about half of the gunmen take a firing position on a roof / balcony / shack top and shoot from above
    if (chunkManager && Math.random() < 0.55) {
      const sp = findPerch(chunkManager, this.chunkSize, playerPos.x, playerPos.z, playerPos.x, playerPos.z, 14, 36);
      if (sp) {
        n.mesh.position.set(sp.x, sp.y, sp.z);
        n.perch = true;
        n.perchY = sp.y;
        n.perchBox = sp.box;
        n.cover = null; // reused NPC object: forget the last life's cover spot
        n.tacState = "engage";
        n.baseArmed = true;
        n.isArmed = true;
        this.joinWar(n);
        n.state = "aggro";
        n.mesh.visible = true;
        return;
      }
    }
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = 34 + Math.random() * 14;
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      n.mesh.position.set(x, getWalkY(x, z, playerPos.y || 0), z);
      if (!chunkManager || !chunkManager.resolveCollision(x, z, 0.6, n.mesh.position.y).hit) break;
    }
    n.baseArmed = true;
    n.isArmed = true;
    this.joinWar(n);
    n.state = "aggro";
    n.mesh.visible = true;
  }

  // killing avengers makes their friends/acquaintances show up too - bounded so it never lags
  escalate(npc) {
    const now = performance.now() / 1000;
    if (now - (this._lastEsc || 0) < 5) return;
    this._lastEsc = now;
    this.vendetta = Math.min(4, (this.vendetta || 0) + 1);
    const gang = npc.gang || "red";
    this.gangHeat[gang] = Math.max(this.gangHeat[gang], 70);
    let called = 0;
    const cap = Math.min(3, 1 + Math.floor(this.vendetta / 2));
    for (const r of this.npcs) {
      if (called >= cap) break;
      if (r.reinf && r.state === "respawning" && r.respawnTimer > 900) {
        r.state = "respawning";
        r.respawnTimer = 3 + called * 2.5;
        called++;
      }
    }
    if (called && this.onEvent) this.onEvent("friends_coming", called);
  }

  onKilled(npc) {
    this.voice?.died(npc, !!npc.killedByPlayer);
    if (npc.killedByPlayer) this.voice?.witnesses(npc.mesh.position, this.npcs);
    if (!npc.killedByPlayer) return;
    if (npc.revenge || npc.war || npc.reinf) this.escalate(npc);
    npc.war = false;
    if (npc.gang) {
      this.gangHeat[npc.gang] = Math.max(this.gangHeat[npc.gang], 110);
      return;
    }
    if (npc.familyId >= 0) this.startRevenge(npc);
  }

  ensureGun(n, weaponId = "pistol") {
    if (n.gunMesh) return;
    const built = buildWeaponMesh(weaponId);
    const g = built.group;
    g.rotation.x = -Math.PI / 2;
    g.visible = false;
    const mf = worldFlash();
    mf.position.set(0, 0.05, built.muzzleZ);
    mf.visible = false;
    g.add(mf);
    n.rig.rHandSocket.add(g);
    n.gunMesh = g;
    n.muzzleFlash = mf;
    n.weaponId = weaponId;
    n.magSize = n.ammo = weaponId === "shotgun" ? 6 : 12;
  }

  startRevenge(victim) {
    const id = victim.familyId;
    const had = this.familyHeat.has(id);
    this.familyHeat.set(id, 100);
    let joined = 0;
    for (let i = 0; i < this.npcs.length; i++) {
      const m = this.npcs[i];
      if (m === victim || m.familyId !== id || !this.isUsable(m)) continue;
      m.revenge = true;
      m.isFighter = true;
      if (!m.isArmed && Math.random() < 0.55) {
        this.ensureGun(m, "pistol");
        m.baseArmed = true;
        m.isArmed = true;
      }
      this.joinWar(m);
      m.isCriminal = false;
      joined++;
    }
    if (!had && this.onEvent) this.onEvent("family_revenge", joined);
  }

  // Cover-based gunfight AI. Returns true when it handled the whole frame (caller `continue`s).
  findCover(n, pp, cm) {
    if (!cm || !cm.chunkColliders) return null;
    const p = n.mesh.position;
    const cs = this.chunkSize;
    const cx = Math.floor(p.x / cs), cz = Math.floor(p.z / cs);
    let best = null, bs = 1e9;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const boxes = cm.chunkColliders.get(`${cx + dx},${cz + dz}`);
        if (!boxes) continue;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          const sx = b.maxX - b.minX, sz = b.maxZ - b.minZ;
          const big = Math.max(sx, sz);
          if (big < 1.1 || big > 14) continue;
          if (b.maxY !== undefined && b.maxY - p.y < 1.2) continue;
          if (b.minY !== undefined && b.minY > p.y + 1.8) continue; // up on a roof: no cover from here
          const bx = (b.minX + b.maxX) / 2, bz = (b.minZ + b.maxZ) / 2;
          let ux = bx - pp.x, uz = bz - pp.z;
          const ul = Math.hypot(ux, uz) || 1;
          if (ul < 5 || ul > 40) continue;
          ux /= ul; uz /= ul;
          const hx = sx / 2, hz = sz / 2;
          const t = Math.min(hx / (Math.abs(ux) || 1e-4), hz / (Math.abs(uz) || 1e-4));
          const gx = bx + ux * (t + 0.9), gz = bz + uz * (t + 0.9);
          const dn = Math.hypot(gx - p.x, gz - p.z);
          if (dn > 18) continue;
          const score = dn + Math.random() * 3;
          if (score >= bs) continue;
          if (cm.resolveCollision(gx, gz, 0.45, p.y).hit) continue;
          const px = -uz, pz = ux;
          const hperp = Math.abs(px) * hx + Math.abs(pz) * hz;
          best = { x: gx, z: gz, ux, uz, px, pz, peek: Math.min(5, hperp + 0.7) };
          bs = score;
        }
      }
    }
    return best;
  }

  armedTactics(n, delta, d, toPx, toPz, playerPos, policeManager, onPlayerHit, chunkManager) {
    const p = n.mesh.position;
    const reloadDur = n.weaponId === "shotgun" ? 2.4 : 1.8;
    n.coverCd -= delta;

    if (n.tacState === "engage") {
      const hurt = n.hp < n.maxHp * 0.55;
      if ((n.ammo <= 0 || n.seekCover || (hurt && Math.random() < delta * 0.6)) && n.coverCd <= 0) {
        n.coverCd = 3;
        n.seekCover = false;
        const c = this.isPerched(n) ? null : this.findCover(n, playerPos, chunkManager);
        if (c) {
          n.cover = c;
          n.tacState = "moveCover";
          n.tacTimer = 4.5;
        } else if (n.ammo <= 0) {
          n.tacState = "reload";
          n.tacTimer = reloadDur;
        }
      }
    }
    if (n.tacState === "engage") return this.tacEngage(n, delta, d, toPx, toPz, playerPos, policeManager, onPlayerHit, chunkManager);

    const c = n.cover;
    const face = Math.atan2(-toPx, -toPz);
    const shootAt = () => {
      if (!this.tryShotToken(n)) { n.ammo = n.ammo; return; }
      n.isCriminal = !n.lawful;
      n.crimeTimer = 20;
      if (n.muzzleFlash) {
        n.muzzleFlash.visible = true; this.onGunshot?.(n.mesh.position, n.weaponId);
        n.flashTimer = 0.06;
        n.mesh.updateMatrixWorld(true);
        n.muzzleFlash.getWorldPosition(this.tempMuzzle);
        policeManager.spawnEnemyBullet(p, false, playerPos, 1.1, onPlayerHit, 0.7, this.tempMuzzle);
      } else policeManager.spawnEnemyBullet(p, false, playerPos, 1.1, onPlayerHit, 0.9);
      n.ammo--;
    };
    const aimPose = () => {
      n.rig.spine.rotation.y = -0.22 - (n.rig.pelvis.rotation.y || 0);
      n.rig.head.rotation.y = 0.22;
      n.rig.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05);
      n.rig.rElbow.rotation.x = 0.2;
      n.rig.leftArm.rotation.set(Math.PI / 2, -0.38, -0.05);
      n.rig.lElbow.rotation.x = 0.35;
    };
    const lowPose = (reload, t) => {
      n.rig.rightArm.rotation.set(0.75, 0.15, 0.05);
      n.rig.rElbow.rotation.x = 1.25;
      const k = reload ? Math.sin(t * 9) * 0.25 : 0;
      n.rig.leftArm.rotation.set(0.95 + k, -0.35, -0.1);
      n.rig.lElbow.rotation.x = 1.1 + k;
    };
    const stepTo = (tx, tz, spd) => {
      const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
      if (dist < 0.05) return true;
      const st = Math.min(dist, spd * delta);
      p.x += (dx / dist) * st;
      p.z += (dz / dist) * st;
      return dist - st < 0.2;
    };

    n.tacTimer -= delta;
    if (n.tacState === "moveCover") {
      if (!c) { n.tacState = "engage"; return false; }
      const dx = c.x - p.x, dz = c.z - p.z;
      n.mesh.rotation.y = Math.atan2(-dx, -dz);
      const arrived = stepTo(c.x, c.z, n.legInjured ? 2.2 : 6.4);
      n.anim.setBase(n.legInjured ? "limp_walk" : "run", 1.05);
      if (arrived || n.tacTimer <= 0) {
        n.tacState = n.ammo <= 0 ? "reload" : "hide";
        n.tacTimer = n.ammo <= 0 ? reloadDur : 0.8 + Math.random() * 1.2;
      }
    } else if (n.tacState === "hide" || n.tacState === "reload") {
      n.mesh.rotation.y = face;
      n.anim.setBase("crouch", 1.0);
      if (n.tacState === "reload") {
        if (n.tacTimer <= 0) {
          n.ammo = n.magSize;
          n.tacState = c ? "hide" : "engage";
          n.tacTimer = 0.5 + Math.random() * 0.8;
        }
      } else if (n.tacTimer <= 0) {
        if (n.ammo <= 0) { n.tacState = "reload"; n.tacTimer = reloadDur; }
        else {
          n.tacState = "peek";
          n.peekShots = 2 + Math.floor(Math.random() * 3);
          n.peekSide = Math.random() < 0.5 ? 1 : -1;
          n.shootCooldown = 0.3;
          n.tacTimer = 3.2;
        }
      }
    } else if (n.tacState === "peek") {
      n.mesh.rotation.y = face;
      const tx = c ? c.x + c.px * n.peekSide * c.peek : p.x;
      const tz = c ? c.z + c.pz * n.peekSide * c.peek : p.z;
      const there = stepTo(tx, tz, 3.4);
      n.anim.setBase("idle_guard", 1.0);
      n.shootCooldown -= delta;
      if (there && n.shootCooldown <= 0 && n.peekShots > 0 && n.ammo > 0) {
        n.shootCooldown = 0.34 + Math.random() * 0.12;
        n.peekShots--;
        shootAt();
      }
      if (n.peekShots <= 0 || n.ammo <= 0 || n.tacTimer <= 0) {
        n.tacState = n.ammo <= 0 ? "reload" : "hide";
        n.tacTimer = n.ammo <= 0 ? reloadDur : 1.0 + Math.random() * 1.6;
        if (n.ammo <= 0) n.peekSide = -n.peekSide;
      }
    }
    if (this.isPerched(n) && perchHolds(n, p.x, p.z)) {
      p.y = n.perchY; // reloading on the roof: stay up there (this used to drop him to the street)
    } else {
      if (chunkManager) {
        const col = chunkManager.resolveCollision(p.x, p.z, 0.4, p.y);
        if (col.hit) { p.x = col.x; p.z = col.z; }
      }
      p.y = n.floorAt?.(p.x, p.z) ?? getWalkY(p.x, p.z, p.y);
    }
    n.anim.update(delta);
    if (n.tacState === "peek") aimPose();
    else if (n.tacState === "hide" || n.tacState === "reload") lowPose(n.tacState === "reload", this.clock);
    this.applyProceduralJointPhysics(n, delta);
    return true;
  }

  tacEngage(n, delta, distToPlayer, toPx, toPz, playerPos, policeManager, onPlayerHit, chunkManager) {
    n.strafeTimer -= delta;
    if (n.strafeTimer <= 0) {
      n.strafeTimer = 1.4 + Math.random() * 1.4;
      n.strafeDir = -n.strafeDir;
      if (!n.legInjured && !this.isPerched(n) && n.rollCooldown <= 0 && distToPlayer < 22 && Math.random() < n.skill * 0.3) {
        this.startCombatRoll(n, playerPos);
        return true;
      }
    }
    const sideX = -toPz / distToPlayer;
    const sideZ = toPx / distToPlayer;
    if (this.isPerched(n)) {
      n.anim.setBase("idle_guard", 1.0); // holds the rooftop and fires down
    } else if (distToPlayer > 17) {
      const spd = n.legInjured ? 2.0 : 4.8;
      n.mesh.position.x += ((toPx / distToPlayer) * 0.8 + sideX * n.strafeDir * 0.5) * spd * delta;
      n.mesh.position.z += ((toPz / distToPlayer) * 0.8 + sideZ * n.strafeDir * 0.5) * spd * delta;
      n.anim.setBase(n.legInjured ? "limp_walk" : "run", 0.92);
    } else if (distToPlayer < 7.5) {
      const spd = n.legInjured ? 1.8 : 3.1;
      n.mesh.position.x -= (toPx / distToPlayer) * spd * delta;
      n.mesh.position.z -= (toPz / distToPlayer) * spd * delta;
      n.anim.setBase("walk_back", 1.05);
    } else {
      const spd = n.legInjured ? 1.8 : 3.2;
      n.mesh.position.x += sideX * n.strafeDir * spd * delta;
      n.mesh.position.z += sideZ * n.strafeDir * spd * delta;
      n.anim.setBase(n.strafeDir > 0 ? "strafe_right" : "strafe_left", 1.05);
    }
    this.snapToGround(n, chunkManager);
    // (snapToGround keeps a perched gunman on his roof)
    n.anim.update(delta);
    n.rig.spine.rotation.y = -0.22 - (n.rig.pelvis.rotation.y || 0);
    n.rig.head.rotation.y = 0.22;
    n.rig.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05);
    n.rig.rElbow.rotation.x = 0.2;
    if (!n.lArmDisabled) {
      n.rig.leftArm.rotation.set(Math.PI / 2, -0.38, -0.05);
      n.rig.lElbow.rotation.x = 0.35;
    }
    this.applyProceduralJointPhysics(n, delta);

    n.shootCooldown -= delta;
    if (n.shootCooldown <= 0 && distToPlayer < (this.isPerched(n) ? 46 : 28) && n.ammo > 0) {
      if (!this.tryShotToken(n)) { n.shootCooldown = 0.4 + Math.random() * 0.4; return false; }
      n.shootCooldown = 0.75 + Math.random() * 0.55;
      n.isCriminal = !n.lawful;
      n.crimeTimer = 20;
      n.ammo--;
      const spread = n.lArmDisabled ? 2.4 : 1.2;
      if (n.muzzleFlash) {
        n.muzzleFlash.visible = true; this.onGunshot?.(n.mesh.position, n.weaponId);
        n.flashTimer = 0.06;
        n.mesh.updateMatrixWorld(true);
        n.muzzleFlash.getWorldPosition(this.tempMuzzle);
        policeManager.spawnEnemyBullet(n.mesh.position, false, playerPos, 1.1, onPlayerHit, spread, this.tempMuzzle);
      } else {
        policeManager.spawnEnemyBullet(n.mesh.position, false, playerPos, 1.1, onPlayerHit, spread);
      }
    }
    return false;
  }

  scanGangTurfWars() {
    for (let i = 0; i < this.npcs.length; i++) {
      const a = this.npcs[i];
      if (!a.gang || a.state !== "walk") continue;

      for (let j = 0; j < this.npcs.length; j++) {
        if (i === j) continue;
        const b = this.npcs[j];
        if (
          !b.mesh.visible ||
          b.state === "respawning" ||
          b.state === "dying" ||
          b.state === "downed" ||
          b.state === "knockdown" ||
          b.state === "held" ||
          b.state === "cast" ||
          b.state === "finisher_locked"
        )
          continue;

        const isRival = b.gang && b.gang !== a.gang;
        const isMugVictim = !b.gang && b.state === "walk" && Math.random() < 0.03;
        if (!isRival && !isMugVictim) continue;

        const dx = b.mesh.position.x - a.mesh.position.x;
        const dz = b.mesh.position.z - a.mesh.position.z;
        if (dx * dx + dz * dz < 26 * 26) {
          this.releaseActivity(a);
          a.state = "gang_fight";
          a.rivalTarget = b;
          a.isCriminal = true;
          a.crimeTimer = 28;
          if (a.isArmed && a.gunMesh) a.gunMesh.visible = true;

          if (isRival && (b.state === "walk" || b.state === "do_activity")) {
            this.releaseActivity(b);
            b.state = "gang_fight";
            b.rivalTarget = a;
            b.isCriminal = true;
            b.crimeTimer = 28;
            if (b.isArmed && b.gunMesh) b.gunMesh.visible = true;
          }
          break;
        }
      }
    }
  }

  update(
    delta,
    playerPos,
    playerCar,
    policeManager,
    pickupManager,
    onCrime,
    onPlayerHit,
    chunkManager = null
  ) {
    for (let i = this.npcs.length - 1; i >= 0; i--) if (this.npcs[i].gone) { this.npcs[i].hpBar.fillMat.dispose(); this.npcs.splice(i, 1); }
    const playerOnFoot = !playerCar;
    this.frameIdx++;
    this.clock = (this.clock || 0) + delta;
    this._pp.x = playerPos.x;
    this._pp.z = playerPos.z;
    this.rankEngaged(delta, playerPos);
    for (const g of ["red", "green"]) {
      if (this.gangHeat[g] > 0) {
        this.gangHeat[g] -= delta;
        if (this.gangHeat[g] <= 0) this.endWar(g);
      }
    }
    if (this.familyHeat.size) {
      for (const [id, v] of this.familyHeat) {
        if (v - delta <= 0) {
          this.familyHeat.delete(id);
          for (const m of this.npcs) if (m.familyId === id) { m.war = false; m.revenge = false; }
        } else this.familyHeat.set(id, v - delta);
      }
    }

    // Populate nearby open buildings & gathering spots once chunks finish initial load!
    if (!this.seededActivities && chunkManager) {
      this.seedInitialActivities(chunkManager, playerPos);
    }

    this.turfScanTimer -= delta;
    if (this.turfScanTimer <= 0) {
      this.turfScanTimer = 1.6;
      this.scanGangTurfWars();
    }

    this.activityScanTimer -= delta;
    if (this.activityScanTimer <= 0 && chunkManager) {
      this.activityScanTimer = 1.4;
      this.assignNearbyActivities(chunkManager, playerPos);
    }

    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      // animation LOD: far pedestrians re-pose every 2nd / 3rd frame (accumulated time, so the motion speed is unchanged)
      if (n.anim && n.mesh) {
        const ax = n.mesh.position.x - playerPos.x, az = n.mesh.position.z - playerPos.z;
        const ad = ax * ax + az * az;
        feetOn(n.anim, n.mesh, chunkManager, ad < 16 * 16 && n.state !== "knockdown" && n.state !== "downed" && n.state !== "held" && !n.perch);
        n.anim.stride = n.state === "walk" ? 1 : ad > 55 * 55 ? 3 : ad > 30 * 30 ? 2 : 1;
        // mesh LOD: a pedestrian is ~19 meshes (hands, boots, belt, hair bits...). Beyond 42 m the tiny ones are dropped,
        // beyond 80 m the thin limb parts too (layer 1 is never rendered, also not by the shadow camera).
        const lod = ad > 80 * 80 ? 2 : ad > 42 * 42 ? 1 : 0;
        if (n._lod !== lod && n.state !== "knockdown") {
          if (!n._lodParts) {
            n._lodParts = [];
            n.mesh.traverse((o) => {
              if (!o.isMesh) return;
              const g = o.geometry;
              n._lodParts.push({ o, tris: (g.index ? g.index.count : g.attributes.position.count) / 3 });
            });
          }
          const cut = lod === 0 ? 0 : lod === 1 ? 41 : 131;
          for (const p of n._lodParts) setPartHidden(p.o, p.tris < cut);
          n._lod = lod;
        }
      }

      if (n.vault) {
        if ((n.state === "aggro" || n.state === "flee") && stepVault(n, n.mesh.position, delta, n.mesh)) {
          n.anim.update(delta);
          continue;
        }
        n.vault = null;
      }

      if (n.state === "finisher_locked") {
        n.hpBar.group.visible = false;
        n.anim.update(delta);
        continue;
      }

      if (n.rollCooldown > 0) n.rollCooldown -= delta;
      if (n.rig.human && !n.mission) n.rig.human.base = n.state === "aggro" ? "gussa" : n.state === "flee" ? "dar" : n.state === "stagger" || n.state === "knockdown" || n.state === "downed" ? "dard" : "";
      if (n.activityCooldown > 0) n.activityCooldown -= delta;

      if (n.crimeTimer > 0) {
        n.crimeTimer -= delta;
        if (n.crimeTimer <= 0) n.isCriminal = false;
      }

      if (n.flashTimer > 0) {
        n.flashTimer -= delta;
        if (n.flashTimer <= 0 && n.muzzleFlash) n.muzzleFlash.visible = false;
      }

      if (n.state === "respawning") {
        if (n.corpse && playerCar && Math.abs(playerCar.speed) > 4 && this.clock - (n._carHitT || -9) > 0.35) {
          const cp = playerCar.mesh.position, pp = n.mesh.position;
          if ((cp.x - pp.x) ** 2 + (cp.z - pp.z) ** 2 < 5 && Math.abs(cp.y - pp.y) < 2.4) {
            n._carHitT = this.clock;
            const sg = Math.sign(playerCar.speed) || 1;
            this.hitCorpse(n, { x: -Math.sin(playerCar.heading) * sg, z: -Math.cos(playerCar.heading) * sg }, Math.min(16, Math.abs(playerCar.speed) * 0.6), "torso", { sourceType: "car" }, 10);
          }
        }
        if (n.corpse && (n.respawnTimer - delta <= 0 || !this._updateCorpse(n, delta))) this._endCorpse(n);
        n.respawnTimer -= delta;
        if (n.respawnTimer <= 0) {
          if (n.reinf) {
            if (this.gangHeat[n.gang] > 0) this.placeReinforcement(n, playerPos, chunkManager);
            else n.respawnTimer = 9999;
          } else this.placeNearPlayer(n, playerPos.x, playerPos.z, false, chunkManager);
        }
        continue;
      }

      // LIVE RIG-DRIVEN PHYSICS RAGDOLL -> SEAMLESS BLEND TO GET-UP
      if (n.state === "knockdown") {
        if (n.liveRagdoll && this.ragdollSystem) {
          n.knockdownElapsed += delta;
          const info = this.ragdollSystem.getRagdollPoseInfo(n.liveRagdoll);

          if (info) {
            const gy = (window.__BODY_FLOOR__ || getWalkY)(info.x, info.z, info.y);
            n.mesh.position.set(info.x, gy, info.z);
            chunkManager.destruction.fallDust(n.liveRagdoll, n.knockdownElapsed, info.y, n.mesh.position, playerPos);
            n.mesh.rotation.set(0, n.ragdollRootYaw, 0);
            n.mesh.visible = true;

            this.ragdollSystem.extractRigPose(
              n.liveRagdoll,
              info.x,
              gy,
              info.z,
              n.ragdollRootYaw,
              this._ragdollPoseBuf
            );
            n.anim.applyRagdollPose(this._ragdollPoseBuf, delta);
            this.updateHealthBar(n, playerPos);

            if (n.knockdownElapsed > 0.45 && info.speed < 0.78) {
              n.settleTimer += delta;
            } else {
              n.settleTimer = Math.max(0, n.settleTimer - delta * 0.5);
            }
          }

          const settled = n.settleTimer >= 0.34 || n.knockdownElapsed >= 2.2;
          if (settled && n.isUnconscious && n.koTimer > 0) {
            n.koTimer -= delta;
            continue;
          }

          if (settled && info) {
            const gy = (window.__BODY_FLOOR__ || getWalkY)(info.x, info.z, info.y);
            const finalYaw = info.yaw;
            const isFaceDown = info.isFaceDown;

            this.ragdollSystem.extractRigPose(
              n.liveRagdoll,
              info.x,
              gy,
              info.z,
              finalYaw,
              this._ragdollPoseBuf
            );

            this.releaseLiveRagdoll(n);
            n.mesh.visible = true;
            n.mesh.position.set(info.x, gy, info.z);
            n.mesh.rotation.set(0, finalYaw, 0);

            const wasKO = n.isUnconscious;
            n.isUnconscious = false;

            n.anim.beginRagdollBlendOut(
              this._ragdollPoseBuf,
              wasKO ? 0.52 : 0.42
            );

            const stayDown =
              n.downedAfterKnockdown ||
              n.hp <= 32 ||
              (n.lLegDisabled && n.rLegDisabled);

            if (stayDown) {
              n.state = "downed";
              n.downedTimer = n.isArmed ? 14 : 11;
              n.downedPose = this.pickDownedPose(n, "torso");
              n.aimYaw = 0;
              n.groundRecoil = 0;
              n.shootCooldown = 0.75;
              n.attackCooldown = 0.75;
              if (n.isArmed && !n.rArmDisabled && n.gunMesh)
                n.gunMesh.visible = true;
              n.anim.stopOverlays();
              n.anim.setBase(n.downedPose, 1.0);
            } else {
              const getupClip = isFaceDown ? "getup_front" : "getup_back";
              const getupSpd = wasKO ? 0.85 : 1.0;
              n.state = "getup";
              n.getupTimer = (animLibrary.getClip(getupClip).duration + 0.03) / getupSpd;
              n.anim.stopOverlays();
              n.anim.setBase("idle_guard", 1.0);
              n.anim.playAction(getupClip, { speed: getupSpd });
            }
          }
          continue;
        }

        n.knockdownTimer -= delta;
        this.snapToGround(n, chunkManager);
        n.anim.update(delta);
        if (n.knockdownTimer <= 0) {
          n.state = "getup";
          n.getupTimer = animLibrary.getClip("getup_back").duration;
          n.anim.stopOverlays();
          n.anim.setBase("idle_guard", 1.0);
          n.anim.playAction("getup_back");
        }
        continue;
      }

      if (Math.abs(n.vx) > 0.05 || Math.abs(n.vz) > 0.05) {
        n.mesh.position.x += n.vx * delta;
        n.mesh.position.z += n.vz * delta;
        const drag = Math.pow(0.008, delta);
        n.vx *= drag;
        n.vz *= drag;
      }

      const toPx = playerPos.x - n.mesh.position.x;
      const toPz = playerPos.z - n.mesh.position.z;
      const distToPlayer = Math.hypot(toPx, toPz) || 0.01;

      if (n.state === "dying") {
        n.dyingTimer -= delta;
        this.snapToGround(n, chunkManager);
        n.anim.update(delta);
        this.applyProceduralJointPhysics(n, delta);
        if (n.dyingTimer <= 0) {
          this.finalizeRagdollDeath(
            n,
            n.deathData.hitDir,
            n.deathData.knockback,
            n.deathData.hitZone,
            n.deathData.pickupManager,
            n.deathData.goreOpts
          );
        }
        continue;
      }

      this.updateHealthBar(n, playerPos);

      if (n.state === "cast") { // directed by a shop or a scene, which moves and poses him
        n.mesh.visible = distToPlayer < 105;
        this.setShadow(n, distToPlayer < 34);
        continue;
      }

      // held up at gunpoint: StickUp poses them
      if (n.state === "held") {
        this.snapToGround(n, chunkManager);
        n.mesh.visible = distToPlayer < 105;
        this.setShadow(n, distToPlayer < 34);
        n.anim.setBase("idle", 1);
        n.anim.update(delta);
        continue;
      }

      if (n.state === "getup") {
        n.getupTimer -= delta;
        this.snapToGround(n, chunkManager);
        this.setShadow(n, distToPlayer < 34);
        n.anim.update(delta);
        this.applyProceduralJointPhysics(n, delta);
        if (n.getupTimer <= 0) {
          n.state = n.isFighter || n.isArmed ? "aggro" : "flee";
          n.attackCooldown = 0.45;
          n.shootCooldown = 0.55;
          if (n.isArmed && !n.rArmDisabled && n.gunMesh)
            n.gunMesh.visible = true;
        }
        continue;
      }

      if (n.state === "stagger") {
        n.staggerTimer -= delta;
        const reel = stumble(n.anim);
        if (reel) {
          const k = Math.min(1, 9 * delta);
          n.vx += (reel.x - n.vx) * k;
          n.vz += (reel.z - n.vz) * k;
          n.anim.setBase("loco", 1.0);
        }
        this.snapToGround(n, chunkManager);
        this.setShadow(n, distToPlayer < 34);
        n.anim.update(delta);
        this.applyProceduralJointPhysics(n, delta);
        if (n.staggerTimer <= 0 && n.collapse) {
          const c = n.collapse, beaten = n.hp <= 32 || (n.lLegDisabled && n.rLegDisabled);
          n.collapse = n.anim.dizzy = null;
          if (n.balance) Object.assign(n.balance, { load: 0, dizzyUntil: 0, recoverAt: this.clock + 2.8 });
          if (beaten) n.downedPose = this.pickDownedPose(n, "torso");
          this.enterLiveKnockdown(n, c, 0, "torso", beaten, false, { speed: 2, lift: 0.5 });
          continue;
        }
        if (n.staggerTimer <= 0) {
          if (n.isArmed && !n.rArmDisabled && n.gunMesh)
            n.gunMesh.visible = true;
          if (n.pendingRoll && !n.legInjured) {
            this.startCombatRoll(n, playerPos);
          } else {
            n.state = n.isFighter || n.isArmed ? "aggro" : "flee";
            n.attackCooldown = 0.38 + Math.random() * 0.3;
          }
        }
        continue;
      }

      if (n.state === "evade_roll") {
        n.rollTimer -= delta;
        const spd = 5.4 * (0.5 + 0.5 * Math.max(0, n.rollTimer / 0.8));
        n.mesh.position.x += n.rollDirX * spd * delta;
        n.mesh.position.z += n.rollDirZ * spd * delta;
        this.snapToGround(n, chunkManager);
        this.setShadow(n, distToPlayer < 34);
        n.anim.update(delta);
        if (n.rollTimer <= 0) {
          n.state = "aggro";
          n.attackCooldown = 0.25;
          n.shootCooldown = 0.28;
        }
        continue;
      }

      if (n.state === "blocking") {
        n.blockTimer -= delta;
        n.mesh.rotation.y = Math.atan2(-toPx, -toPz);
        this.snapToGround(n, chunkManager);
        this.setShadow(n, distToPlayer < 34);
        n.anim.setBase("idle_guard", 1.0);
        n.anim.update(delta);
        n.rig.leftArm.rotation.set(1.15, 0.35, -0.05);
        n.rig.lElbow.rotation.x = 1.9;
        n.rig.rightArm.rotation.set(1.15, -0.35, 0.05);
        n.rig.rElbow.rotation.x = 1.9;
        this.applyProceduralJointPhysics(n, delta);

        if (n.blockTimer <= 0 || n.lArmDisabled || n.rArmDisabled)
          n.state = "aggro";
        continue;
      }

      if (n.state === "downed") {
        n.downedTimer -= delta;
        if (n.downedTimer <= 0) {
          this.damageNPC(
            n,
            999,
            { x: 0, z: 0 },
            2,
            pickupManager,
            "torso",
            null,
            0
          );
          continue;
        }

        this.snapToGround(n);
        n.anim.setBase(n.downedPose, 1.0);
        n.anim.update(delta);
        this.applyProceduralJointPhysics(n, delta);

        n.attackCooldown -= delta;
        if (
          playerOnFoot &&
          distToPlayer < 2.35 &&
          n.attackCooldown <= 0 &&
          !n.anim.isActionPlaying() &&
          !n.anim.isImpactPlaying()
        ) {
          n.attackCooldown = 1.35 + Math.random() * 0.4;
          n.mesh.rotation.y = Math.atan2(-toPx, -toPz);
          n.anim.playAction("downed_kick", {
            onHit: () => {
              const dNow = Math.hypot(
                playerPos.x - n.mesh.position.x,
                playerPos.z - n.mesh.position.z
              );
              if (dNow < 2.55 && onPlayerHit) onPlayerHit(11, meleeContact(n.mesh.position, playerPos, "downed_kick"));
            },
          });
        } else if (n.isArmed && !n.rArmDisabled && policeManager) {
          const targetYaw = Math.atan2(-toPx, -toPz);
          const relYaw = Math.atan2(
            Math.sin(targetYaw - n.mesh.rotation.y),
            Math.cos(targetYaw - n.mesh.rotation.y)
          );

          let canFire = true;
          if (Math.abs(relYaw) > 1.25) {
            n.mesh.rotation.y +=
              Math.sign(relYaw) * Math.min(Math.abs(relYaw) - 1.0, 1.3 * delta);
            canFire = Math.abs(relYaw) < 1.65;
          }

          const clampedTwist = THREE.MathUtils.clamp(relYaw, -1.05, 1.05);
          n.aimYaw = THREE.MathUtils.lerp(
            n.aimYaw,
            clampedTwist,
            1 - Math.exp(-9 * delta)
          );
          n.groundRecoil = THREE.MathUtils.lerp(
            n.groundRecoil,
            0,
            1 - Math.exp(-14 * delta)
          );

          if (
            !n.anim.isImpactPlaying() &&
            !n.anim.isActionPlaying() &&
            n.anim.ragdollBlend <= 0.05
          ) {
            const fp = n.anim.finalPose;
            n.rig.spine.rotation.y = (fp.spine[1] || 0) + n.aimYaw * 0.55;
            n.rig.head.rotation.y = (fp.head[1] || 0) + n.aimYaw * 0.45;
            n.rig.rightArm.rotation.y = (fp.rightArm[1] || 0) + n.aimYaw * 0.35;
            n.rig.rightArm.rotation.x = (fp.rightArm[0] || 0) + n.groundRecoil;
          }

          n.shootCooldown -= delta;
          if (
            n.shootCooldown <= 0 &&
            distToPlayer < 28 &&
            distToPlayer >= 2.35 &&
            canFire &&
            !n.anim.isImpactPlaying() &&
            !n.anim.isActionPlaying()
          ) {
            n.shootCooldown = 1.35 + Math.random() * 0.45;
            n.groundRecoil = 0.34;
            const spreadPenalty = n.lArmDisabled ? 1.8 : 0.8;
            if (n.muzzleFlash) {
              n.muzzleFlash.visible = true; this.onGunshot?.(n.mesh.position, n.weaponId);
              n.flashTimer = 0.06;
              n.mesh.updateMatrixWorld(true);
              n.muzzleFlash.getWorldPosition(this.tempMuzzle);
              policeManager.spawnEnemyBullet(
                n.mesh.position,
                true,
                playerPos,
                1.0,
                onPlayerHit,
                spreadPenalty,
                this.tempMuzzle
              );
            } else {
              policeManager.spawnEnemyBullet(
                n.mesh.position,
                true,
                playerPos,
                1.0,
                onPlayerHit,
                spreadPenalty
              );
            }
          }
        }
        continue;
      }

      if (n.state === "gang_fight") {
        const t = n.rivalTarget;
        if (
          !t ||
          (!t.mesh.visible && !t.liveRagdoll) ||
          t.state === "respawning" ||
          t.state === "dying" ||
          t.state === "downed" ||
          t.state === "finisher_locked"
        ) {
          n.rivalTarget = null;
          n.state = "walk";
          if (n.gunMesh) n.gunMesh.visible = false;
          continue;
        }
        const dx = t.mesh.position.x - n.mesh.position.x;
        const dz = t.mesh.position.z - n.mesh.position.z;
        const dist = Math.hypot(dx, dz) || 0.01;
        if (dist > 45) {
          n.rivalTarget = null;
          n.state = "walk";
          continue;
        }

        n.mesh.visible = distToPlayer < 105;
        this.setShadow(n, distToPlayer < 34);
        n.mesh.rotation.y = Math.atan2(-dx, -dz);
        n.isCriminal = true;
        n.crimeTimer = Math.max(n.crimeTimer, 18);

        if (n.isArmed && !n.rArmDisabled && dist > 3.5) {
          n.strafeTimer -= delta;
          if (n.strafeTimer <= 0) {
            n.strafeTimer = 1.4 + Math.random() * 1.2;
            n.strafeDir = -n.strafeDir;
          }
          const sideX = -dz / dist;
          const sideZ = dx / dist;
          if (dist > 14) {
            const spd = n.legInjured ? 2.1 : 4.5;
            n.mesh.position.x +=
              ((dx / dist) * 0.8 + sideX * n.strafeDir * 0.4) * spd * delta;
            n.mesh.position.z +=
              ((dz / dist) * 0.8 + sideZ * n.strafeDir * 0.4) * spd * delta;
            n.anim.setBase(n.legInjured ? "limp_walk" : "run", 0.9);
          } else {
            const spd = n.legInjured ? 1.8 : 3.1;
            n.mesh.position.x += sideX * n.strafeDir * spd * delta;
            n.mesh.position.z += sideZ * n.strafeDir * spd * delta;
            n.anim.setBase(
              n.strafeDir > 0 ? "strafe_right" : "strafe_left",
              1.02
            );
          }
          this.snapToGround(n, chunkManager);
          n.anim.update(delta);
          const pYaw = n.rig.pelvis.rotation.y || 0;
          n.rig.spine.rotation.y = -0.22 - pYaw;
          n.rig.head.rotation.y = 0.22;
          n.rig.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05);
          n.rig.rElbow.rotation.x = 0.2;
          if (!n.lArmDisabled) {
            n.rig.leftArm.rotation.set(Math.PI / 2, -0.35, -0.05);
            n.rig.lElbow.rotation.x = 0.35;
          }
          this.applyProceduralJointPhysics(n, delta);

          n.shootCooldown -= delta;
          if (n.shootCooldown <= 0 && dist < 24) {
            n.shootCooldown = 1.1 + Math.random() * 0.6;
            if (n.muzzleFlash) {
              n.muzzleFlash.visible = true; this.onGunshot?.(n.mesh.position, n.weaponId);
              n.flashTimer = 0.06;
            }
            if (Math.random() < (n.lArmDisabled ? 0.35 : 0.62)) {
              this.damageNPC(
                t,
                22,
                { x: dx / dist, z: dz / dist },
                10,
                pickupManager,
                "torso"
              );
            }
          }
        } else {
          const spd = n.legInjured ? 2.1 : 4.8;
          if (dist > 1.75 && !n.anim.isActionPlaying()) {
            n.mesh.position.x += (dx / dist) * spd * delta;
            n.mesh.position.z += (dz / dist) * spd * delta;
            n.anim.setBase(n.legInjured ? "limp_walk" : "run", 0.92);
          } else {
            n.anim.setBase("idle_guard", 1.0);
          }
          this.snapToGround(n, chunkManager);
          n.attackCooldown -= delta;
          if (
            dist <= 2.3 &&
            n.attackCooldown <= 0 &&
            !n.anim.isActionPlaying()
          ) {
            n.attackCooldown = 0.95 + Math.random() * 0.45;
            const moveId = n.rArmDisabled
              ? "kick_front"
              : ENEMY_MELEE_MOVES[
                  Math.floor(Math.random() * ENEMY_MELEE_MOVES.length)
                ];
            n.anim.playAction(moveId, {
              mesh: n.mesh, foe: t.mesh.position,
              onHit: () => {
                if (
                  Math.hypot(
                    t.mesh.position.x - n.mesh.position.x,
                    t.mesh.position.z - n.mesh.position.z
                  ) < 2.6
                ) {
                  this.damageNPC(
                    t,
                    20,
                    { x: dx / dist, z: dz / dist },
                    8,
                    pickupManager,
                    "head",
                    null,
                    0.22,
                    true,
                    { sourceType: "melee", hold: true, moveId, launch: animLibrary.getClip(moveId).knockdown }
                  );
                }
              },
            });
          }
          n.anim.update(delta);
          this.applyProceduralJointPhysics(n, delta);
        }
        continue;
      }

      if (n.state === "aggro") {
        if (distToPlayer > 48) {
          const heat = n.revenge ? this.familyHeat.get(n.familyId) || 0 : this.gangHeat[n.gang] || 0;
          if (n.war && heat > 0 && distToPlayer < 300) {
            n.mesh.visible = distToPlayer < 130;
            n.mesh.rotation.y = Math.atan2(-toPx, -toPz);
            n.mesh.position.x += (toPx / distToPlayer) * 6.2 * delta;
            n.mesh.position.z += (toPz / distToPlayer) * 6.2 * delta;
            this.snapToGround(n, chunkManager);
            n.anim.setBase("run", 1.05);
            n.anim.update(delta);
            this.applyProceduralJointPhysics(n, delta);
            continue;
          }
          n.war = false;
          n.state = "walk";
          if (n.gunMesh) n.gunMesh.visible = false;
          continue;
        }

        n.mesh.visible = true;
        this.setShadow(n, distToPlayer < 34);
        n.mesh.rotation.y = Math.atan2(-toPx, -toPz);

        // some of them can come up after him: over walls and roofs
        if (playerOnFoot && !n.perch && !n.legInjured && !n.lArmDisabled && !n.rArmDisabled && canClimb(n) && stepClimber(n, n.mesh.position, n.mesh, playerPos, chunkManager, delta, n.anim, n.gunMesh)) {
          n.anim.update(delta);
          continue;
        }

        const gunUp = n.isArmed && !n.rArmDisabled && distToPlayer > (n.quickDraw ? 1.5 : 3.6) && !!policeManager;
        if (n.gunMesh) n.gunMesh.visible = gunUp; // holstered for a fist fight: punches with a pistol in hand pointed it anywhere
        if (gunUp) {
          if (this.armedTactics(n, delta, distToPlayer, toPx, toPz, playerPos, policeManager, onPlayerHit, chunkManager)) continue;
        } else {
          if (n.lArmDisabled && n.rArmDisabled) {
            n.state = "flee";
            continue;
          }

          // a trained stylist squares up with a salute or a taunt before closing in (about once every 20-30 s)
          if (
            n.fightStyle &&
            playerOnFoot &&
            !n.anim.isActionPlaying() &&
            !n.legInjured &&
            distToPlayer > 3.4 &&
            distToPlayer < 10 &&
            (n.gestureCd || 0) <= this.clock &&
            Math.random() < delta * 1.2
          ) {
            const gs = FIGHT_STYLES[n.fightStyle].gestures;
            const gid = Math.random() < 0.4 ? gs.respect : gs.taunt;
            n.gestureCd = this.clock + 20 + Math.random() * 12;
            n.anim.playAction(gid);
          }

          n.strafeTimer -= delta;
          if (n.strafeTimer <= 0) {
            n.strafeTimer = 1.1 + Math.random() * 1.2;
            n.strafeDir = -n.strafeDir;
            if (
              !n.lArmDisabled &&
              !n.rArmDisabled &&
              distToPlayer < 3.4 &&
              Math.random() < n.skill * 0.35 &&
              !n.anim.isActionPlaying()
            ) {
              n.state = "blocking";
              n.blockTimer = 0.55;
              this.snapToGround(n, chunkManager);
              continue;
            }
          }

          const chaseSpd = n.legInjured ? 2.1 : 5.2;
          if (distToPlayer < 4.2 && !n.lArmDisabled && !n.rArmDisabled) n.anim.guard(n.fightStyle ? FIGHT_STYLES[n.fightStyle].idle : "idle_guard");
          if (n._wait && distToPlayer < 11) {
            // waiting for a free slot: keep a ring distance, back off if too close, drift sideways
            const sideX = -toPz / distToPlayer, sideZ = toPx / distToPlayer;
            const away = distToPlayer < 8 ? -2.6 : 0;
            n.mesh.position.x += (sideX * n.strafeDir * 1.5 + (toPx / distToPlayer) * away) * delta;
            n.mesh.position.z += (sideZ * n.strafeDir * 1.5 + (toPz / distToPlayer) * away) * delta;
            if (!n.anim.isActionPlaying()) n.anim.setBase(n.strafeDir > 0 ? "strafe_right" : "strafe_left", 0.7);
          } else if (distToPlayer > (n.attackCooldown <= 0.25 ? 1.8 : 2.35) && !n.anim.isActionPlaying()) { // steps in when he is ready to strike
            n.mesh.position.x += (toPx / distToPlayer) * chaseSpd * delta;
            n.mesh.position.z += (toPz / distToPlayer) * chaseSpd * delta;
            n.anim.setBase(n.legInjured ? "limp_walk" : "run", 0.94);
          } else if (distToPlayer > 1.45 && !n.anim.isActionPlaying()) {
            const sideX = -toPz / distToPlayer;
            const sideZ = toPx / distToPlayer;
            const sSpd = n.legInjured ? 1.6 : 2.8;
            n.mesh.position.x += sideX * n.strafeDir * sSpd * delta;
            n.mesh.position.z += sideZ * n.strafeDir * sSpd * delta;
            n.anim.setBase(
              n.strafeDir > 0 ? "strafe_right" : "strafe_left",
              0.96
            );
          } else {
            n.anim.setBase(n.fightStyle ? FIGHT_STYLES[n.fightStyle].idle : "idle_guard", 1.0);
          }
          this.snapToGround(n, chunkManager);

          // proactive slip: read the player's wind-up and weave out of the punch line, then counter
          if (
            playerOnFoot &&
            this.playerAttacking &&
            distToPlayer < 2.8 &&
            (n.dodgeUntil || 0) <= this.clock &&
            (n.slipCd || 0) <= this.clock &&
            !n.anim.isActionPlaying() &&
            !n.legInjured &&
            canGuard(n.mesh.rotation.y, -toPx, -toPz) &&
            Math.random() < 1 - Math.exp(-delta * n.skill * (n.fightStyle ? 4.6 : 1.9))
          ) {
            // A duck stays planted. Only a sideways slip grants the usual dodge window.
            if (this.highIncoming) {
              n.anim.playAction("dodge_duck");
              n.dodgeUntil = n.slipUntil = 0;
            } else {
              if (n.fightStyle) n.anim.playAction(["dodge_slip_l", "dodge_slip_r", "dodge_back"][Math.floor(Math.random() * 3)], { speed: 1.15 });
              n.dodgeUntil = n.slipUntil = this.clock + 0.4;
            }
            n.slipCd = this.clock + 1.3;
            n.slipSide = Math.random() < 0.5 ? 1 : -1;
            n.slipCounter = true;
          }
          if (isDucking(n.anim)) {
            n.attackCooldown = Math.max(n.attackCooldown, 0.1);
          } else if ((n.dodgeUntil || 0) > this.clock) {
            const sx = -toPz / distToPlayer;
            const sz = toPx / distToPlayer;
            n.mesh.position.x += sx * (n.slipSide || 1) * 3.4 * delta;
            n.mesh.position.z += sz * (n.slipSide || 1) * 3.4 * delta;
            n.attackCooldown = Math.max(n.attackCooldown, 0.1);
          } else if (n.slipCounter) {
            n.slipCounter = false;
            n.attackCooldown = 0;
            n.comboQueue = 2;
          }

          n.attackCooldown -= delta;
          if (
            playerOnFoot &&
            !n._wait &&
            distToPlayer <= 1.95 &&
            n.attackCooldown <= 0 &&
            n.anim.isFree()
          ) {
            const isFollowUp = n.comboQueue > 0;
            const sty = n.fightStyle && !n.rArmDisabled && !n.lArmDisabled ? FIGHT_STYLES[n.fightStyle] : n.fightStyle ? null : !n.rArmDisabled && !n.lArmDisabled && n.isFighter ? FIGHT_STYLES.freestyle : null;
            let moveId;
            if (sty) {
              // a trained fighter plays one of his strings through
              if (!isFollowUp || !n.str || n.strI >= n.str.length) {
                n.str = sty.npc[Math.floor(Math.random() * sty.npc.length)];
                n.strI = 0;
              }
              moveId = n.str[n.strI++];
              n.comboQueue = Math.random() < 0.55 + n.skill * 0.4 ? n.str.length - n.strI : 0;
            } else {
              n.comboQueue = isFollowUp ? n.comboQueue - 1 : Math.random() < n.skill * 0.65 ? 1 : 0;
              if (n.rArmDisabled) moveId = Math.random() > 0.5 ? "punch_jab" : "kick_front";
              else if (n.lArmDisabled) moveId = Math.random() > 0.5 ? "punch_cross" : "kick_front";
              else if (isFollowUp) moveId = Math.random() > 0.5 ? "punch_cross" : "kick_front";
              else moveId = ENEMY_MELEE_MOVES[Math.floor(Math.random() * ENEMY_MELEE_MOVES.length)];
            }
            n.attackCooldown =
              n.comboQueue > 0 ? 0.16 : (sty ? 1.25 : 0.95) + Math.random() * 0.6;
            n.anim.foe = this.playerRig || null;

            n.anim.playAction(moveId, {
              mesh: n.mesh, foe: playerPos,
              onHit: (_c, blowN = 0) => {
                const dNow = Math.hypot(
                  playerPos.x - n.mesh.position.x,
                  playerPos.z - n.mesh.position.z
                );
                const clip = animLibrary.getClip(moveId);
                const many = (clip.hits?.length || 1) > 1;
                const reach = Math.min(3.2, (clip.reach || 2.4) + 0.25);
                if (dNow < reach && onPlayerHit) {
                  const dmg = sty
                    ? Math.max(6, Math.min(13, Math.round((clip.damage || 30) * 0.2)))
                    : moveId === "kick_front" || moveId === "kick_roundhouse" ? 13 : moveId === "punch_uppercut" || moveId === "knee_strike" || moveId === "knee_flying" || moveId === "palm_strike" ? 11 : moveId === "punch_overhand" || moveId === "kick_axe" ? 12 : 9;
                  onPlayerHit(many ? Math.max(2, Math.round(dmg * 0.4)) : dmg,
                    meleeContact(n.mesh.position, playerPos, moveId, clip, blowN));
                }
              },
            });
          }
          n.anim.update(delta);
          this.applyProceduralJointPhysics(n, delta);
        }

        continue;
      }

      if (n.state === "flee") {
        const fleeSpd = n.legInjured ? 2.0 : n.age === "elder" ? 2.8 : 5.4;
        n.mesh.position.x -= (toPx / distToPlayer) * fleeSpd * delta;
        n.mesh.position.z -= (toPz / distToPlayer) * fleeSpd * delta;
        this.snapToGround(n, chunkManager);
        n.mesh.rotation.y = Math.atan2(toPx, toPz);
        n.mesh.visible = distToPlayer < 105;
        this.setShadow(n, distToPlayer < 34);
        n.anim.setBase(
          n.legInjured ? "limp_walk" : "run",
          n.age === "elder" ? 0.75 : 1.05
        );
        n.anim.update(delta);
        this.applyProceduralJointPhysics(n, delta);

        if (distToPlayer > 75) n.state = "walk";
        continue;
      }

      // WALKING TOWARD AN INDOOR / OUTDOOR ACTIVITY SPOT
      if (n.state === "go_activity") {
        const spot = n.activitySpot;
        n.activityTravelTimer -= delta;
        if (!spot || spot.removed || n.activityTravelTimer <= 0 || distToPlayer > this.maxDist ||
            routineWeight(spot.street, this.hour, this.rain) === -Infinity) {
          this.releaseActivity(n);
          n.state = "walk";
          n.activityCooldown = 5 + Math.random() * 5;
          continue;
        }

        const dx = spot.x - n.mesh.position.x;
        const dz = spot.z - n.mesh.position.z;
        const dSpot = Math.hypot(dx, dz);

        if (dSpot < 0.75) {
          n.mesh.position.set(spot.x, onPaving(spot), spot.z);
          n.mesh.rotation.y = spot.yaw;
          n.state = "do_activity";
          n.anim.setBase(
            spot.anim === "idle_guard" ? "idle_guard" : "idle",
            1.0
          );
          continue;
        }

        const spd = n.legInjured ? 1.5 : n.baseSpeed;
        n.mesh.position.x += (dx / dSpot) * spd * delta;
        n.mesh.position.z += (dz / dSpot) * spd * delta;
        n.mesh.rotation.y = Math.atan2(-dx, -dz);
        this.snapToGround(n, chunkManager);

        n.mesh.visible = distToPlayer < 105;
        if (n.mesh.visible) {
          this.setShadow(n, distToPlayer < 34);
          n.anim.setBase(n.legInjured ? "limp_walk" : "walk", 0.9);
          n.anim.update(delta);
          this.applyProceduralJointPhysics(n, delta);
        }
        continue;
      }

      // ACTIVELY WORKING / SHOPPING / CHATTING / EXERCISING / GANG GATHERING!
      if (n.state === "do_activity") {
        const spot = n.activitySpot;
        n.activityTimer -= delta;
        if (!spot || spot.removed || n.activityTimer <= 0 || distToPlayer > this.maxDist || (spot.dayOnly && this.nightFactor > 0.45) ||
            routineWeight(spot.street, this.hour, this.rain) === -Infinity) {
          this.releaseActivity(n);
          if (distToPlayer > this.maxDist) {
            this.placeNearPlayer(n, playerPos.x, playerPos.z, false, chunkManager);
          } else {
            n.state = "walk";
            n.activityCooldown = 6 + Math.random() * 8;
          }
          continue;
        }

        n.mesh.position.set(spot.x, onPaving(spot), spot.z);
        const yawDiff = Math.atan2(
          Math.sin(spot.yaw - n.mesh.rotation.y),
          Math.cos(spot.yaw - n.mesh.rotation.y)
        );
        n.mesh.rotation.y += yawDiff * (1 - Math.exp(-8 * delta));

        n.mesh.visible = distToPlayer < 105;
        if (n.mesh.visible) {
          this.setShadow(n, distToPlayer < 34);
          const stride = distToPlayer < 36 ? 1 : distToPlayer < 70 ? 2 : 4;
          if ((this.frameIdx + i) % stride === 0) {
            n.anim.setBase(
              spot.anim === "idle_guard" ? "idle_guard" : "idle",
              1.0
            );
            n.anim.update(delta * stride);
            this.applyActivityPose(n, delta * stride, playerPos);
            this.applyProceduralJointPhysics(n, delta * stride);
          }
        }

        continue;
      }

      // NORMAL SIDEWALK WALK / JOG
      const activeSpeed = n.baseSpeed * (n.legInjured ? 0.4 : 1 + this.rain * 0.18);
      n.mesh.rotation.y = n.axis === "z" ? (n.dir === 1 ? Math.PI : 0) : -n.dir * Math.PI / 2;
      if (n.axis === "z") n.mesh.position.z += n.dir * activeSpeed * delta;
      else n.mesh.position.x += n.dir * activeSpeed * delta;

      if (distToPlayer > this.maxDist) {
        this.placeNearPlayer(n, playerPos.x, playerPos.z, false, chunkManager);
        continue;
      }

      n.mesh.visible = distToPlayer < 95;
      if (n.mesh.visible) {
        this.snapToGround(n, chunkManager);
        this.setShadow(n, distToPlayer < 34);
        const stride = distToPlayer < 32 ? 1 : distToPlayer < 65 ? 2 : 4;
        if ((this.frameIdx + i) % stride === 0) {
          n.anim.setBase(
            n.legInjured ? "limp_walk" : n.job === "jogger" ? "run" : "walk",
            n.legInjured ? 0.9 : 0.85 * (1 + this.rain * 0.18)
          );
          n.anim.update(delta * stride);
        }
      }
    }
    this.umbrellas.update(this.npcs, playerPos, chunkManager, this.rain, this.clock);
  }

  destroy() {
    this.umbrellas.dispose();
    this.npcs.forEach((n) => {
      this.releaseLiveRagdoll(n);
      this.releaseActivity(n);
      this.scene.remove(n.mesh);
      n.hpBar.fillMat.dispose();
    });
    this.npcs = [];
    this.hpBgGeo.dispose();
    this.hpFillGeo.dispose();
    this.hpBgMat.dispose();
  }
}
