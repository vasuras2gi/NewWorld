import * as THREE from "three";
import { CharacterFactory } from "../entities/CharacterFactory";
import { VehicleFactory } from "../entities/VehicleFactory";
import { buildWeaponMesh } from "../entities/WeaponDefs";
import { AnimationController } from "../animation/AnimationController";
import { getDistrict, getTerrainHeight, ROAD_CONFIG } from "./Terrain";
import { GFX } from "../engine/GfxShared";
import { buildMonster, warmMonsterMesh, prepareMonsterBodies, MONSTER_BODIES } from "./MonsterFactory";
import { MONSTER_TYPES, initMonsterBrain, updateMonster as brainUpdate, hitMonster as brainHit } from "./MonsterBrain";
import { initFighter, fightStep, shadowStep, applyFightPose, fighterReceiveMelee, fighterStagger, pickFighterStyle } from "./FighterAI";

// =====================================================================================
//  WorldLifeManager
//   1) GANGS + live CRIME SCENES (drug deals, car theft, kidnapping, mugging, murder, bullying)
//   2) MONSTERS & DEMONS (imps, brutes, winged fire-demons, hell-titan boss)
//  Everything is pooled + distance-culled so it stays cheap in a browser.
//  Entities expose the shared "shootable" interface:
//     { pos: Vector3, height, radius, dead, onHit(dmg, dir, zone) }
// =====================================================================================

const surfaceY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, refY) : getTerrainHeight(x, z);

export const GANGS = {
  crimson: { name: "CRIMSON KINGS", shirt: 0xb91c1c, pants: 0x1f2937, hp: 0xef4444 },
  azure: { name: "AZURE WOLVES", shirt: 0x1d4ed8, pants: 0x111827, hp: 0x3b82f6 },
  viper: { name: "VERDANT VIPERS", shirt: 0x15803d, pants: 0x1c1917, hp: 0x22c55e },
  violet: { name: "VIOLET SYNDICATE", shirt: 0x7e22ce, pants: 0x0f172a, hp: 0xa855f7 },
  gold: { name: "GOLD CARTEL", shirt: 0xca8a04, pants: 0x292524, hp: 0xfacc15 },
};

const DISTRICT_GANG = {
  downtown: "crimson",
  civic: "crimson",
  mall: "azure",
  cyberpunk: "violet",
  slums: "viper",
  industrial: "azure",
  desert: "gold",
  jungle: "viper",
  grove: "viper",
  frost: "azure",
  alptown: "azure",
  meerut: "gold",
  hills: "gold",
};

// weights: drug, theft, kidnap, mug, murder, bully, brawl, dojo(sparring/shadow-boxing)
const DISTRICT_CRIME = {
  downtown: [2, 3, 1, 3, 1, 2, 3, 2],
  civic: [1, 2, 1, 2, 1, 2, 1, 3],
  mall: [1, 3, 1, 3, 0, 3, 2, 2],
  cyberpunk: [4, 2, 3, 2, 2, 1, 3, 2],
  slums: [4, 2, 2, 3, 3, 3, 5, 1],
  industrial: [3, 3, 3, 1, 3, 1, 4, 1],
  desert: [3, 2, 4, 1, 2, 1, 3, 2],
  grove: [2, 2, 1, 2, 1, 4, 2, 2],
  frost: [1, 1, 2, 1, 2, 2, 2, 3],
  alptown: [1, 1, 2, 1, 2, 2, 2, 3],
  meerut: [2, 4, 1, 3, 1, 3, 3, 2],
  hills: [1, 2, 1, 1, 1, 1, 1, 2],
  jungle: [3, 1, 3, 1, 3, 1, 4, 2],
  forest: [1, 1, 2, 1, 2, 1, 1, 3],
  mountains: [1, 0, 2, 0, 2, 0, 1, 3],
};
const CRIME_NAMES = ["DRUG DEAL", "CAR THEFT", "KIDNAPPING", "MUGGING", "MURDER", "BULLYING", "STREET BRAWL", "MARTIAL ARTS", "SAMURAI DUEL"];

const CIVILIAN_SHIRTS = [0x64748b, 0xe2e8f0, 0xf59e0b, 0x0ea5e9, 0xf472b6, 0x84cc91];
const SKINS = [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524, 0xffd5b8];

const STILL = { setBase() {}, playAction() {}, playImpact() {}, update() {}, guard() {}, hold() {}, stopOverlays() {}, yawFrom() {}, isFree: () => false, isActionPlaying: () => false, reachOf: () => 0, layers: { action: {} } };

export class WorldLifeManager {
  constructor(scene, hooks = {}) {
    this.scene = scene;
    this.hooks = {
      damagePlayer: () => {},
      burst: () => {},
      playerAttacking: () => false,
      blood: () => {},
      explosionFX: () => {},
      toast: () => {},
      shake: () => {},
      ...hooks,
    };
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.humans = []; // pooled actors
    this.vehicles = []; // pooled prop cars
    this.scenes = [];
    this.monsters = [];
    this.fireballs = [];
    this.spawnTimer = 6;
    this.monsterTimer = 10;
    this.ambientMonsters = localStorage.getItem("monsters") === "1"; // they only walk in by themselves if asked for (F1); cheats always work
    window.__LIFE__ = this;
    this.maxScenes = 3;
    this.maxMonsters = 7;
    this.enabled = true;
    this.time = 0;

    // a comet of fire: white-hot core, ragged flames streaming back (+z)
    const fbGeo = new THREE.IcosahedronGeometry(0.45, 5);
    const fireMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: GFX.u.uGTime },
      vertexShader: `uniform float t; varying float vF, vB; varying vec3 vP;
        void main() { vec3 p = position / 0.45; vP = p; float b = max(0.0, p.z), w = sin(p.x * 7.0 + t * 19.0) * sin(p.y * 8.0 - t * 23.0);
          vec3 q = position; q.z += b * b * (1.5 + 0.7 * w) * 0.9; q.xy *= (1.0 - 0.6 * b * b) * (1.0 + 0.12 * w * (0.4 + b)); vB = b;
          vec4 m = modelViewMatrix * vec4(q, 1.0); vF = abs(dot(normalize(normalMatrix * p), normalize(-m.xyz))); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `uniform float t; varying float vF, vB; varying vec3 vP;
        void main() { float n = 0.5 + 0.5 * sin(vP.x * 9.0 + sin(vP.y * 7.0 + t * 9.0) * 1.7 + vP.z * 5.0 - t * 26.0), h = clamp(vF * vF * 1.5 - vB * 0.75 + n * 0.25, 0.0, 1.0);
          vec3 c = mix(vec3(1.3, 0.12, 0.01), mix(vec3(2.4, 0.75, 0.08), vec3(3.2, 2.3, 1.2), smoothstep(0.55, 1.0, h)), smoothstep(0.1, 0.6, h)); gl_FragColor = vec4(c, smoothstep(0.0, 0.45, vF * (1.1 - vB * 0.75) - n * 0.12)); }`,
    });
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(fbGeo, fireMat);
      m.visible = false;
      this.group.add(m);
      this.fireballs.push({ mesh: m, vel: new THREE.Vector3(), life: 0, active: false });
    }
    // slash / swing trails (pooled additive crescents)
    this.swooshes = [];
    this._swGeo = new THREE.RingGeometry(0.5, 1, 30, 5, -1.05, 2.1);
    this._swFull = new THREE.RingGeometry(0.55, 1, 36, 5);
    for (const [g, arc] of [[this._swGeo, true], [this._swFull, false]]) { // bright at the edge of the blade, fading inwards and towards the ends
      const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)), a = Math.atan2(p.getY(i), p.getX(i)), k = Math.max(0, (r - 0.5) / 0.5) ** 2.6 * (arc ? Math.max(0, Math.cos((a / 1.05) * 1.5708)) ** 0.7 : 1); c.fill(k, i * 3, i * 3 + 3); } g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    }
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      g.rotation.order = "YXZ";
      const mesh = new THREE.Mesh(this._swGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      mesh.renderOrder = 6;
      g.add(mesh);
      g.visible = false;
      this.group.add(g);
      this.swooshes.push({ g, mesh, t: 0, dur: 0.2, active: false, o: null, yaw: 0, tilt: 0, flip: 1 });
    }
    // attack telegraph rings
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.5, 1, 56, 8);
    { const p = ringGeo.attributes.position, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const r = Math.hypot(p.getX(i), p.getY(i)), a = Math.atan2(p.getY(i), p.getX(i)), k = Math.exp(-(((r - 0.92) / 0.055) ** 2)) * (r > 0.99 ? 0 : 1) + 0.1 * Math.max(0, (r - 0.5) * 2) * (r > 0.99 ? 0 : 1) * (0.7 + 0.3 * Math.sin(a * 9)); c.fill(k, i * 3, i * 3 + 3); } ringGeo.setAttribute("color", new THREE.BufferAttribute(c, 3)); }
    ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xff4422, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      this.rings.push({ mesh, owner: null });
    }
    this._targets = [];
    this.stats = { busted: 0, killed: 0 };
  }

  // ===================================================================================
  //  PUBLIC API
  // ===================================================================================
  getTargets() {
    const t = this._targets;
    t.length = 0;
    for (let i = 0; i < this.humans.length; i++) {
      const h = this.humans[i];
      if (h.active && !h.dead && h.mesh.visible) t.push(h);
    }
    for (let i = 0; i < this.monsters.length; i++) {
      const m = this.monsters[i];
      if (m.active && !m.dead) t.push(m);
    }
    return t;
  }

  applyExplosion(center, radius) {
    const all = this.getTargets();
    for (let i = 0; i < all.length; i++) {
      const e = all[i];
      const dx = e.pos.x - center.x;
      const dz = e.pos.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d < radius + e.radius && Math.abs(e.pos.y - center.y) < 8) {
        const f = 1 - Math.min(1, d / (radius + e.radius));
        e.onHit(260 * f + 30, { x: dx / (d || 1), z: dz / (d || 1) }, "torso");
      }
    }
  }

  update(delta, playerPos, chunkManager, nightFactor = 0) {
    if (!this.enabled) return;
    const dt = Math.min(delta, 0.05);
    this.time += dt;

    // ----- scene spawning -----
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = 9 + Math.random() * 12;
      if (this.scenes.length < this.maxScenes) this.spawnCrimeScene(playerPos, chunkManager);
    }
    for (let i = this.scenes.length - 1; i >= 0; i--) {
      const sc = this.scenes[i];
      sc.t += dt;
      const dist = Math.hypot(sc.x - playerPos.x, sc.z - playerPos.z);
      this.updateScene(sc, dt, playerPos, chunkManager);
      if (dist > 150 || sc.t > 150) this.removeScene(sc, i);
    }

    // ----- actors -----
    for (let i = 0; i < this.humans.length; i++) {
      const h = this.humans[i];
      if (h.active) this.updateHuman(h, dt, playerPos, chunkManager);
    }

    // ----- monsters -----
    this.monsterTimer -= dt;
    if (this.ambientMonsters && this.monsterTimer <= 0) {
      this.monsterTimer = 7 + Math.random() * 9;
      this.maybeSpawnAmbientMonster(playerPos, chunkManager, nightFactor);
    }
    for (let i = this.monsters.length - 1; i >= 0; i--) {
      const m = this.monsters[i];
      if (!m.active) continue;
      this.updateMonster(m, dt, playerPos, chunkManager);
      m.setFar(Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z) > 13 + 7 * m.height);
      if (!m.dead && Math.hypot(m.pos.x - playerPos.x, m.pos.z - playerPos.z) > 170 && !m.boss) this.freeMonster(m);
    }
    this.updateFireballs(dt, playerPos);
    this.updateSwooshes(dt);
  }

  // ===================================================================================
  //  HUMAN ACTORS
  // ===================================================================================
  acquireHuman({ gang = null, armed = false, shirt = null, gender = "male" } = {}) {
    const key = gang || "civ";
    let h = this.humans.find((x) => !x.active && x.key === key && x.armedModel === armed);
    if (!h) {
      const g = gang ? GANGS[gang] : null;
      const idx = this.humans.length;
      const look = {
        gender: gang ? "male" : idx % 2 ? "female" : "male",
        shirt: g ? g.shirt : shirt ?? CIVILIAN_SHIRTS[idx % CIVILIAN_SHIRTS.length],
        pants: g ? g.pants : 0x334155,
        skin: SKINS[idx % SKINS.length],
        hair: 0x1c1614,
        hasGlasses: false,
        isPolice: false,
      };
      const rig = CharacterFactory.createHumanoid({
        role: "npc",
        gender: look.gender,
        age: gang ? "young" : "adult",
        job: gang ? `gang_${gang}` : "citizen",
        shirtColor: look.shirt,
        pantsColor: look.pants,
        skinColor: look.skin,
        hairColor: look.hair,
        hasGlasses: false,
      });
      let gun = null;
      if (armed) {
        gun = buildWeaponMesh("pistol").group;
        gun.rotation.x = -Math.PI / 2;
        gun.visible = false;
        rig.rHandSocket.add(gun);
      }
      this.group.add(rig.group);
      h = {
        key,
        look,
        ragdoll: null,
        armedModel: armed,
        gang,
        mesh: rig.group,
        rig,
        anim: new AnimationController(rig),
        gun,
        pos: rig.group.position,
        height: 1.8,
        radius: 0.4,
        hp: 100,
        maxHp: 100,
        active: false,
        dead: false,
        kind: "human",
        onHit: null,
      };
      h.onHit = (dmg, dir, zone, melee, hit) => this.hitHuman(h, dmg, dir, zone, !!melee, null, hit);
      this.humans.push(h);
    }
    if (h.ragdoll && this.hooks.ragdolls) this.hooks.ragdolls.release(h.ragdoll);
    h.ragdoll = null;
    h.fs = null;
    h.fighter = false;
    h.held = false;
    h.shadow = false;
    h.duelTarget = null;
    h.knockX = h.knockZ = 0;
    h.phase = Math.random() * 10;
    h.active = true;
    h.dead = false;
    h.hp = h.maxHp = gang ? 110 : 70;
    h.armed = armed;
    h.mode = "idle";
    h.hostile = false;
    h.hostileTimer = 0;
    h.atkCd = 0;
    h.fade = 1;
    h.deadTimer = 0;
    h.target = null;
    h.speed = 0;
    h.scene = null;
    h.mesh.visible = true;
    h.mesh.rotation.set(0, 0, 0);
    h.rig.group.scale.setScalar(1);
    h.rig.group.rotation.set(0, 0, 0);
    h.mesh.rotation.order = "YXZ";
    h.anim.stopOverlays();
    h.anim.setBase("idle", 1);
    if (h.gun) h.gun.visible = armed;
    if (h.sword) h.sword.visible = false;
    return h;
  }

  placeHuman(h, x, z, yaw = 0) {
    h.mesh.position.set(x, surfaceY(x, z, 0), z);
    h.mesh.rotation.y = yaw;
    h.heading = yaw;
  }

  faceTo(h, tx, tz, k = 0.2) {
    const want = Math.atan2(-(tx - h.mesh.position.x), -(tz - h.mesh.position.z));
    const d = Math.atan2(Math.sin(want - h.heading), Math.cos(want - h.heading));
    h.heading += d * Math.min(1, k);
    h.mesh.rotation.y = h.heading;
  }

  moveTo(h, tx, tz, speed, dt, chunkManager) {
    if (h.held) return false; // held up at gunpoint
    const p = h.mesh.position;
    const dx = tx - p.x;
    const dz = tz - p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.25) return true;
    this.faceTo(h, tx, tz, 0.3);
    const step = Math.min(d, speed * dt);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    if (chunkManager) {
      const c = chunkManager.resolveCollision(p.x, p.z, 0.45, p.y);
      if (c.hit) {
        p.x = c.x;
        p.z = c.z;
      }
    }
    p.y = surfaceY(p.x, p.z, p.y);
    h.anim.setBase(speed > 4 ? "run" : "walk", THREE.MathUtils.clamp(speed / 4.2, 0.8, 1.5));
    return false;
  }

  hitHuman(h, dmg, dir, zone, melee = false, attacker = null, hit = null) {
    if (h.dead) return null;
    if (melee && h.fs) {
      const res = fighterReceiveMelee(this, h, dmg, dir || { x: 0, z: -1 }, zone, hit?.moveId);
      if (res) {
        if (!attacker && !res.dodged) this.provoke(h);
        return res;
      }
    }
    if (!attacker) { // the player: from this blow on he is an ordinary NPC, with its falls, reactions and fighting
      const armed = !!(h.armed && h.gun), fights = !!(h.gang || h.fighter || armed), n = this.promote(h);
      if (n) {
        const npcs = this.hooks.getNPCs();
        npcs.markPlayerHit(n);
        npcs.damageNPC(n, dmg * (!melee && zone === "head" ? 2.6 : 1), dir || { x: 0, z: -1 },
          melee ? hit?.kb ?? 8 : 12, this.hooks.getPickups?.(), zone || "torso", null,
          0.12, melee, { ...hit, byPlayer: true });
        if (fights) npcs.enrage(n, { armed });
        return { dodged: false, blocked: false };
      }
    }
    h.lastHitDir = dir || { x: 0, z: -1 };
    h.lastHitZone = zone || "torso";
    h.lastHitDmg = dmg;
    h.hp -= dmg * (zone === "head" ? 2.6 : 1);
    this.hooks.voice?.hurt(h, dmg, zone || "torso", !!melee);
    const p = h.mesh.position;
    this.hooks.blood(p.x, p.y + 1.3, p.z, dir, 8);
    if (attacker) {
      // fighter vs fighter: keep it a private brawl
      h.duelTarget = attacker;
    } else {
      // alert: criminals fight back, civilians panic
      if (h.scene) h.scene.alerted = true;
      this.provoke(h);
    }
    if (h.hp <= 0) {
      this.killHuman(h);
      return { dodged: false, blocked: false };
    }
    if (h.fs) fighterStagger(this, h, dir || { x: 0, z: -1 }, Math.min(2, dmg / 14));
    // hit reaction by zone
    const clip = zone === "head" ? "impact_head_snap" : zone === "torso" ? "impact_gut_fold" : "impact_stagger_left";
    h.anim.playImpact(clip);
    return { dodged: false, blocked: false };
  }

  provoke(h) {
    if (h.gang || h.fighter) {
      h.hostile = true;
      h.hostileTimer = 30;
    }
    if (h.fs) h.fs.spar = false;
  }

  killHuman(h, dir = null, zone = null) {
    h.dead = true;
    h.hp = 0;
    h.deadTimer = 0;
    h.anim.stopOverlays();
    if (h.gun) h.gun.visible = false;
    h.mode = "dead";
    this.stats.killed++;
    this.hooks.voice?.died(h);
    this.hooks.voice?.witnesses(h.mesh.position, this.humans.filter((x) => x.active && !x.dead), 2);
    if (h.scene) h.scene.alerted = true;

    const d = dir || h.lastHitDir || { x: (Math.random() - 0.5) * 2, z: (Math.random() - 0.5) * 2 };
    const dl = Math.hypot(d.x || 0, d.z || 0) || 1;
    const hz = zone || h.lastHitZone || "torso";
    const kb = Math.min(13, 5.5 + (h.lastHitDmg || 20) * 0.06);
    const rs = this.hooks.ragdolls;
    if (rs) {
      h.mesh.rotation.y = h.heading ?? h.mesh.rotation.y;
      h.ragdoll = rs.spawn(
        h.mesh.position,
        h.mesh.rotation.y,
        { x: (d.x / dl) * kb, y: hz === "head" ? 2.6 : 3.4, z: (d.z / dl) * kb },
        h.look,
        hz,
        h.rig,
        { sourceType: "pistol", drive: { rig: h.rig, anim: h.anim, mesh: h.mesh, alive: () => h.dead } }
      );
    }
    if (h.ragdoll) {
      // the ragdoll poses this human's own model
    } else {
      h.anim.setBase("downed_sit", 1);
    }
  }

  // the script keeps a motionless stand-in (so its bookkeeping still works); the body walks off as an ordinary NPC
  promote(h) {
    const npcs = this.hooks.getNPCs?.();
    const i = this.humans.indexOf(h);
    if (!npcs || i < 0 || h.dead || !h.active) return null;
    const rig = h.rig, p = h.mesh.position;
    if (h.sword) h.sword.visible = false;
    const n = npcs.spawnCast({
      rig, anim: h.anim, gun: h.armed ? h.gun : null, armed: !!(h.armed && h.gun), gang: h.gang, job: h.gang ? `gang_${h.gang}` : "citizen",
      hp: Math.max(20, h.hp), fighter: !!(h.gang || h.fighter || h.armed), x: p.x, y: p.y, z: p.z, heading: h.heading ?? h.mesh.rotation.y,
      look: h.look,
    });
    n.anim.stopOverlays();
    n.state = "walk";
    this.humans.splice(i, 1);
    const ghost = new THREE.Object3D();
    ghost.position.copy(p);
    Object.assign(h, { npc: n, active: false, hostile: false, mesh: ghost, pos: ghost.position, anim: STILL, gun: h.gun ? { visible: false } : null, sword: null, fs: null, onHit: null });
    if (h.scene) h.scene.alerted = true;
    return n;
  }

  updateHuman(h, dt, playerPos, chunkManager) {
    if (h.hostile && !h.dead && Math.hypot(playerPos.x - h.mesh.position.x, playerPos.z - h.mesh.position.z) < 60) {
      const n = this.promote(h);
      if (n) { this.hooks.getNPCs().enrage(n, { armed: n.isArmed }); return; }
    }
    if (h.held && !h.dead) { h.anim.update(dt); return; }
    this._updateHumanCore(h, dt, playerPos, chunkManager);
    if (h.fs && !h.dead) {
      const p = h.mesh.position;
      p.y = surfaceY(p.x, p.z, p.y);
      applyFightPose(this, h);
    }
  }

  fightTargetOf(t) {
    // a fighter (or the player) as an opponent descriptor
    return {
      x: t.mesh.position.x,
      z: t.mesh.position.z,
      y: t.mesh.position.y,
      attacking: !!(t.fs && t.fs.state === "attack" && t.anim.isActionPlaying()),
      isPlayer: false,
      human: t,
    };
  }

  _updateHumanCore(h, dt, playerPos, chunkManager) {
    if (!(h.dead && h.ragdoll)) h.anim.update(dt);
    h.atkCd = Math.max(0, h.atkCd - dt);
    const p = h.mesh.position;

    if (h.dead) {
      h.deadTimer += dt;
      if (h.ragdoll) {
        // physical ragdoll owns the body now; free the actor once it has despawned
        if (!h.ragdoll.active || h.deadTimer > 30) {
          h.ragdoll = null;
          this.releaseHuman(h);
        }
        return;
      }
      // fallback (no ragdoll system): collapse onto the ground with correct euler order
      h.mesh.rotation.order = "YXZ";
      const k = Math.min(1, h.deadTimer * 4);
      h.mesh.rotation.x = THREE.MathUtils.lerp(0, -Math.PI / 2, k);
      p.y = surfaceY(p.x, p.z, p.y) + 0.22 * k;
      if (h.deadTimer > 28) {
        const s = Math.max(0, 1 - (h.deadTimer - 28) / 2);
        h.mesh.scale.setScalar(Math.max(0.01, s));
        if (s <= 0.02) this.releaseHuman(h);
      }
      return;
    }

    // hostile gang members fight the player
    if (h.hostile) {
      h.hostileTimer -= dt;
      const dx = playerPos.x - p.x;
      const dz = playerPos.z - p.z;
      const d = Math.hypot(dx, dz);
      if (h.hostileTimer <= 0 || d > 90) {
        h.hostile = false;
        return;
      }
      h.mode = "attack";
      if (h.armed && d < 40) {
        if (d > 13) this.moveTo(h, playerPos.x, playerPos.z, 4.2, dt, chunkManager);
        else {
          this.faceTo(h, playerPos.x, playerPos.z, 0.4);
          h.anim.setBase("idle_guard", 1);
        }
        if (h.gun) h.gun.visible = true;
        if (h.atkCd <= 0 && d < 36) {
          h.atkCd = 0.9 + Math.random() * 0.5;
          this.hooks.burst(p.x - Math.sin(h.heading) * 0.8, p.y + 1.35, p.z - Math.cos(h.heading) * 0.8, 3);
          if (Math.random() < 0.42) this.hooks.damagePlayer(7 + Math.round(Math.random() * 4));
        }
      } else if (d < 45) {
        if (!h.fs) initFighter(h, pickFighterStyle(!!h.gang));
        h.fs.spar = false;
        fightStep(
          this,
          h,
          {
            x: playerPos.x,
            z: playerPos.z,
            y: playerPos.y,
            attacking: this.hooks.playerAttacking(),
            isPlayer: true,
          },
          dt,
          chunkManager
        );
      }
      return;
    }

    // private duel (brawl / sparring) against another actor
    if (h.fs && h.duelTarget && h.duelTarget.active && !h.duelTarget.dead) {
      fightStep(this, h, this.fightTargetOf(h.duelTarget), dt, chunkManager);
      return;
    }
    // nobody to fight: shadow-box / kata
    if (h.fs && (h.shadow || h.duelTarget)) {
      shadowStep(this, h, dt);
    }
  }

  releaseHuman(h) {
    h.active = false;
    h.mesh.visible = false;
    h.mesh.scale.setScalar(1);
    h.scene = null;
  }

  // ===================================================================================
  //  PROP VEHICLES
  // ===================================================================================
  acquireVehicle(type, color) {
    let v = this.vehicles.find((x) => !x.active && x.type === type);
    if (!v) {
      const mesh = VehicleFactory.createVehicle(type, color, { sharedLights: true });
      mesh.rotation.order = "YXZ";
      this.group.add(mesh);
      v = { type, mesh, active: false, vel: 0, driving: false };
      this.vehicles.push(v);
    }
    v.active = true;
    v.driving = false;
    v.stolen = false;
    v.color = color;
    v.vel = 0;
    v.mesh.visible = true;
    return v;
  }

  placeVehicle(v, x, z, yaw) {
    v.mesh.position.set(x, surfaceY(x, z, 0), z);
    v.mesh.rotation.y = yaw;
    v.heading = yaw;
  }

  driveVehicle(v, dt, accel = 9, maxSpd = 22) {
    v.vel = Math.min(maxSpd, v.vel + accel * dt);
    v.mesh.position.x += -Math.sin(v.heading) * v.vel * dt;
    v.mesh.position.z += -Math.cos(v.heading) * v.vel * dt;
    v.mesh.position.y = surfaceY(v.mesh.position.x, v.mesh.position.z, 0);
  }

  // ===================================================================================
  //  CRIME SCENES
  // ===================================================================================
  pickCrimeType(district) {
    const w = DISTRICT_CRIME[district];
    if (!w) return -1;
    const total = w.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < w.length; i++) {
      r -= w[i];
      if (r <= 0) return i;
    }
    return 0;
  }

  findSpot(playerPos, chunkManager, minR = 38, maxR = 75, anyDistrict = false) {
    for (let tries = 0; tries < 10; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = minR + Math.random() * (maxR - minR);
      const x = playerPos.x + Math.cos(a) * r;
      const z = playerPos.z + Math.sin(a) * r;
      if (Math.max(Math.abs(x), Math.abs(z)) > 1350) continue;
      const cx = Math.floor(x / ROAD_CONFIG.chunkSize);
      const cz = Math.floor(z / ROAD_CONFIG.chunkSize);
      const district = getDistrict(cx, cz);
      if (district === "ocean" || district === "coast") continue;
      if (!anyDistrict && !DISTRICT_CRIME[district]) continue;
      const c = chunkManager.resolveCollision(x, z, 5.0, 0);
      if (c.hit) continue;
      return { x, z, district };
    }
    return null;
  }

  spawnCrimeScene(playerPos, chunkManager, forcedType = -1) {
    const spot = forcedType >= 0 ? this.findSpot(playerPos, chunkManager, 14, 26, true) : this.findSpot(playerPos, chunkManager);
    if (!spot) return null;
    const type = forcedType >= 0 ? forcedType : this.pickCrimeType(spot.district);
    if (type < 0) return null;
    const gangId = DISTRICT_GANG[spot.district] || "crimson";
    const rivalId = Object.keys(GANGS).filter((g) => g !== gangId)[Math.floor(Math.random() * 4)];
    const yaw = Math.random() * Math.PI * 2;
    const sc = {
      type,
      name: CRIME_NAMES[type],
      x: spot.x,
      z: spot.z,
      yaw,
      gangId,
      t: 0,
      phase: 0,
      timer: 0,
      alerted: false,
      resolved: false,
      actors: [],
      vehicle: null,
    };
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    const at = (f, r) => [spot.x + fx * f + rx * r, spot.z + fz * f + rz * r];
    const add = (h, f, r, faceYaw) => {
      const [x, z] = at(f, r);
      this.placeHuman(h, x, z, faceYaw ?? yaw);
      h.scene = sc;
      sc.actors.push(h);
      return h;
    };

    switch (type) {
      case 0: {
        // DRUG DEAL: two gang dealers + buyer + lookout leaning on a car
        const dealer = add(this.acquireHuman({ gang: gangId, armed: true }), 0, 0.8, yaw + Math.PI / 2);
        const buyer = add(this.acquireHuman({ gang: rivalId, armed: true }), 0, -0.8, yaw - Math.PI / 2);
        const look = add(this.acquireHuman({ gang: gangId, armed: true }), 3, 3.2, yaw + 2.3);
        dealer.role = "dealer";
        buyer.role = "buyer";
        look.role = "lookout";
        sc.vehicle = this.acquireVehicle("sedan", GANGS[gangId].shirt);
        const [vx, vz] = at(-1.5, 5.5);
        this.placeVehicle(sc.vehicle, vx, vz, yaw + Math.PI / 2);
        break;
      }
      case 1: {
        // CAR THEFT
        const thief = add(this.acquireHuman({ gang: gangId, armed: false }), 0, 4.6, yaw);
        thief.role = "thief";
        sc.vehicle = this.acquireVehicle(Math.random() < 0.5 ? "sports" : "sedan", [0xe63946, 0xfacc15, 0x38bdf8, 0xf8fafc][Math.floor(Math.random() * 4)]);
        const [vx, vz] = at(0, 0);
        this.placeVehicle(sc.vehicle, vx, vz, yaw);
        sc.dir = yaw;
        break;
      }
      case 2: {
        // KIDNAPPING
        const victim = add(this.acquireHuman({}), 0, 0, yaw);
        const k1 = add(this.acquireHuman({ gang: gangId, armed: true }), -7, 3, yaw);
        const k2 = add(this.acquireHuman({ gang: gangId, armed: false }), -8, -3, yaw);
        victim.role = "victim";
        k1.role = "kidnapper";
        k2.role = "kidnapper";
        sc.vehicle = this.acquireVehicle("suv", 0x111827);
        const [vx, vz] = at(-14, 0);
        this.placeVehicle(sc.vehicle, vx, vz, yaw);
        sc.driveDir = yaw + Math.PI;
        break;
      }
      case 3: {
        // MUGGING
        const victim = add(this.acquireHuman({}), 0, 0, yaw + Math.PI);
        const robber = add(this.acquireHuman({ gang: gangId, armed: true }), 2.4, 0, yaw + Math.PI);
        victim.role = "victim";
        robber.role = "robber";
        robber.gun.visible = true;
        break;
      }
      case 4: {
        // MURDER
        const victim = add(this.acquireHuman({}), 0, 0, yaw);
        const killer = add(this.acquireHuman({ gang: gangId, armed: true }), -9, 4, yaw + Math.PI);
        victim.role = "victim";
        killer.role = "killer";
        killer.gun.visible = true;
        break;
      }
      case 5: {
        // BULLYING
        const victim = add(this.acquireHuman({}), 0, 0, yaw);
        victim.role = "victim";
        for (let i = 0; i < 3; i++) {
          const a = (i / 3) * Math.PI * 2 + 0.6;
          const b = add(this.acquireHuman({ gang: gangId, armed: false }), Math.cos(a) * 1.7, Math.sin(a) * 1.7);
          b.role = "bully";
          this.faceTo(b, spot.x, spot.z, 1);
        }
        break;
      }
      case 8:
      case 6: {
        // STREET BRAWL / SAMURAI DUEL (type 8: katana ronin): two rival fighters going at it while a crowd watches
        const rivalA = add(this.acquireHuman({ gang: gangId, armed: false }), 0, -1.1, yaw + Math.PI / 2);
        const rivalB = add(this.acquireHuman({ gang: rivalId, armed: false }), 0, 1.1, yaw - Math.PI / 2);
        rivalA.role = "fighter";
        rivalB.role = "fighter";
        initFighter(rivalA, type === 8 ? "ronin" : pickFighterStyle(true));
        initFighter(rivalB, type === 8 ? "ronin" : pickFighterStyle(true));
        rivalA.duelTarget = rivalB;
        rivalB.duelTarget = rivalA;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.4;
          const c = add(this.acquireHuman({}), Math.cos(a) * 5, Math.sin(a) * 5);
          c.role = "spectator";
          this.faceTo(c, spot.x, spot.z, 1);
        }
        break;
      }
      case 7: {
        // MARTIAL ARTS: two sparring partners + a lone shadow-boxer practising combos
        const a1 = add(this.acquireHuman({}), 0, -1.3, yaw + Math.PI / 2);
        const a2 = add(this.acquireHuman({}), 0, 1.3, yaw - Math.PI / 2);
        a1.role = "sparrer";
        a2.role = "sparrer";
        const s1 = pickFighterStyle(false);
        let s2 = pickFighterStyle(false);
        if (s2 === s1) s2 = ["kungfu", "muaythai", "boxer", "karate"][Math.floor(Math.random() * 4)];
        initFighter(a1, s1 === "brawler" ? "karate" : s1);
        initFighter(a2, s2 === "brawler" ? "boxer" : s2);
        a1.fs.spar = a2.fs.spar = true;
        a1.duelTarget = a2;
        a2.duelTarget = a1;
        const solo = add(this.acquireHuman({}), 0, 7.5, yaw);
        solo.role = "shadow";
        const s3 = pickFighterStyle(false);
        initFighter(solo, s3 === "brawler" ? "karate" : s3);
        solo.shadow = true;
        break;
      }
      default:
        return null;
    }
    this.scenes.push(sc);
    return sc;
  }

  removeScene(sc, idx) {
    for (let i = 0; i < sc.actors.length; i++) this.releaseHuman(sc.actors[i]);
    if (sc.vehicle) {
      sc.vehicle.active = false;
      sc.vehicle.mesh.visible = false;
    }
    this.scenes.splice(idx, 1);
  }

  aliveByRole(sc, role) {
    return sc.actors.filter((a) => a.role === role && !a.dead);
  }

  finish(sc, msg) {
    if (sc.resolved) return;
    sc.resolved = true;
    this.stats.busted++;
    this.hooks.toast(msg);
  }

  updateScene(sc, dt, playerPos, chunkManager) {
    for (const a of sc.actors) if (a.npc) { // promoted: the script follows what really happens to him
      a.dead = a.npc.state === "dying" || a.npc.state === "respawning" || a.npc.state === "finisher_locked";
      a.mesh.position.copy(a.npc.mesh.position);
    }
    const crooks = sc.actors.filter((a) => a.gang && !a.dead);
    const victims = sc.actors.filter((a) => !a.gang && !a.dead);
    const near = Math.hypot(sc.x - playerPos.x, sc.z - playerPos.z) < 70;

    // alerted bystander behaviour: victims / civilians panic and run from player
    const panic = (a) => {
      const dx = a.mesh.position.x - playerPos.x;
      const dz = a.mesh.position.z - playerPos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.moveTo(a, a.mesh.position.x + (dx / d) * 10, a.mesh.position.z + (dz / d) * 10, 6, dt, chunkManager);
    };

    switch (sc.type) {
      case 0: {
        // ---------- DRUG DEAL ----------
        const dealer = sc.actors.find((a) => a.role === "dealer");
        const buyer = sc.actors.find((a) => a.role === "buyer");
        sc.timer += dt;
        if (!sc.alerted) {
          if (dealer && !dealer.dead) {
            this.faceTo(dealer, buyer.mesh.position.x, buyer.mesh.position.z, 0.1);
            dealer.anim.setBase("idle", 1);
          }
          if (buyer && !buyer.dead) {
            this.faceTo(buyer, dealer.mesh.position.x, dealer.mesh.position.z, 0.1);
            buyer.anim.setBase("idle", 1);
          }
          if (sc.timer > 3.5) {
            sc.timer = 0;
            if (dealer && !dealer.dead) dealer.anim.playAction("pickup_crouch");
            if (buyer && !buyer.dead) buyer.anim.playAction("pickup_crouch");
          }
          const look = sc.actors.find((a) => a.role === "lookout");
          if (look && !look.dead) {
            look.anim.setBase("idle_guard", 1);
            // the lookout notices a player who gets too close
            if (Math.hypot(look.mesh.position.x - playerPos.x, look.mesh.position.z - playerPos.z) < 9) sc.alerted = true;
          }
        } else {
          crooks.forEach((c) => {
            c.hostile = true;
            c.hostileTimer = Math.max(c.hostileTimer, 25);
          });
        }
        if (crooks.length === 0 && sc.actors.some((a) => a.role === "dealer" && a.dead)) this.finish(sc, "DRUG DEAL BUSTED");
        break;
      }
      case 1: {
        // ---------- CAR THEFT ----------
        const thief = sc.actors[0];
        const v = sc.vehicle;
        if (sc.phase === 0) {
          if (!thief.dead) {
            const [dx, dz] = [v.mesh.position.x + Math.cos(sc.dir) * 1.6, v.mesh.position.z - Math.sin(sc.dir) * 1.6];
            if (this.moveTo(thief, dx, dz, 2.6, dt, null)) {
              this.faceTo(thief, v.mesh.position.x, v.mesh.position.z, 0.5);
              sc.phase = 1;
              sc.timer = 0;
            }
          }
        } else if (sc.phase === 1) {
          sc.timer += dt;
          if (!thief.dead) {
            this.faceTo(thief, v.mesh.position.x, v.mesh.position.z, 0.5);
            thief.anim.setBase("crouch", 1);
            if (sc.timer > 3.2) {
              thief.mesh.visible = false; // gets in
              thief.active = true;
              thief.hiddenInCar = true;
              sc.phase = 2;
            }
          }
        } else if (sc.phase === 2) {
          thief.mesh.position.set(v.mesh.position.x, v.mesh.position.y, v.mesh.position.z);
          this.driveVehicle(v, dt, 11, 26);
          if (v.vel > 10 && !sc.siren) {
            sc.siren = true;
            this.hooks.toast("CAR THEFT IN PROGRESS!");
          }
        }
        if (thief.dead && sc.phase < 2) this.finish(sc, "THIEF STOPPED");
        break;
      }
      case 2: {
        // ---------- KIDNAPPING ----------
        const victim = sc.actors.find((a) => a.role === "victim");
        const kids = sc.actors.filter((a) => a.role === "kidnapper" && !a.dead);
        const v = sc.vehicle;
        if (sc.phase === 0) {
          // victim runs, kidnappers chase
          if (!victim.dead) {
            const vp = victim.mesh.position;
            this.moveTo(victim, vp.x + Math.sin(sc.yaw) * 6, vp.z + Math.cos(sc.yaw) * 6, 5.2, dt, chunkManager);
          }
          kids.forEach((k) => {
            this.moveTo(k, victim.mesh.position.x, victim.mesh.position.z, 5.6, dt, chunkManager);
          });
          if (kids.length === 0) {
            sc.phase = 9;
            this.finish(sc, "VICTIM RESCUED");
          } else if (kids.some((k) => Math.hypot(k.mesh.position.x - victim.mesh.position.x, k.mesh.position.z - victim.mesh.position.z) < 1.6)) {
            sc.phase = 1;
            this.hooks.toast("KIDNAPPING IN PROGRESS!");
          }
        } else if (sc.phase === 1) {
          // dragged to the van
          const vx = v.mesh.position.x;
          const vz = v.mesh.position.z;
          let arrived = true;
          if (!victim.dead) {
            victim.anim.setBase("limp_walk", 1);
            arrived = this.moveTo(victim, vx, vz, 2.6, dt, null) && arrived;
          }
          kids.forEach((k) => {
            arrived = this.moveTo(k, vx + 0.8, vz + 0.8, 2.8, dt, null) && arrived;
          });
          if (kids.length === 0) {
            sc.phase = 9;
            this.finish(sc, "VICTIM RESCUED");
          } else if (arrived) {
            sc.actors.forEach((a) => {
              if (!a.dead) a.mesh.visible = false;
            });
            sc.phase = 2;
          }
        } else if (sc.phase === 2) {
          v.heading = sc.driveDir;
          v.mesh.rotation.y = sc.driveDir;
          this.driveVehicle(v, dt, 12, 28);
          sc.actors.forEach((a) => a.mesh.position.copy(v.mesh.position));
        } else if (sc.phase === 9) {
          if (victim && !victim.dead) panic(victim);
        }
        break;
      }
      case 3: {
        // ---------- MUGGING ----------
        const victim = sc.actors.find((a) => a.role === "victim");
        const robber = sc.actors.find((a) => a.role === "robber");
        sc.timer += dt;
        if (robber && !robber.dead && !sc.alerted) {
          if (sc.timer < 9) {
            this.faceTo(robber, victim.mesh.position.x, victim.mesh.position.z, 0.2);
            robber.anim.setBase("idle_guard", 1);
            if (!victim.dead) victim.anim.setBase("tuck", 1);
          } else {
            // robbery done: robber flees
            robber.gun.visible = false;
            this.moveTo(robber, robber.mesh.position.x + Math.sin(sc.yaw) * 30, robber.mesh.position.z + Math.cos(sc.yaw) * 30, 6.4, dt, chunkManager);
            if (!victim.dead) victim.anim.setBase("idle", 1);
          }
        } else if (robber && !robber.dead && sc.alerted) {
          robber.hostile = true;
          robber.hostileTimer = Math.max(robber.hostileTimer, 20);
          if (!victim.dead) panic(victim);
        }
        if (robber && robber.dead) {
          if (!victim.dead) victim.anim.setBase("idle", 1);
          this.finish(sc, "MUGGER TAKEN DOWN");
        }
        break;
      }
      case 4: {
        // ---------- MURDER ----------
        const victim = sc.actors.find((a) => a.role === "victim");
        const killer = sc.actors.find((a) => a.role === "killer");
        if (sc.phase === 0) {
          if (!killer.dead) {
            this.faceTo(killer, victim.mesh.position.x, victim.mesh.position.z, 0.3);
            const d = Math.hypot(killer.mesh.position.x - victim.mesh.position.x, killer.mesh.position.z - victim.mesh.position.z);
            if (d > 5.5) this.moveTo(killer, victim.mesh.position.x, victim.mesh.position.z, 3.4, dt, chunkManager);
            else {
              killer.anim.setBase("idle_guard", 1);
              sc.timer += dt;
              if (sc.timer > 1.8) {
                sc.phase = 1;
                sc.timer = 0;
                const kp = killer.mesh.position;
                this.hooks.burst(kp.x - Math.sin(killer.heading) * 0.8, kp.y + 1.35, kp.z - Math.cos(killer.heading) * 0.8, 4);
                if (!victim.dead) this.killHuman(victim);
                this.hooks.toast("MURDER! Killer is fleeing");
              }
            }
          }
          if (!victim.dead) victim.anim.setBase("tuck", 1);
        } else if (sc.phase === 1 && !killer.dead) {
          killer.gun.visible = false;
          this.moveTo(killer, killer.mesh.position.x + Math.sin(sc.yaw + 1) * 40, killer.mesh.position.z + Math.cos(sc.yaw + 1) * 40, 6.6, dt, chunkManager);
        }
        if (killer && killer.dead && !sc.resolved && sc.phase === 1) this.finish(sc, "MURDERER BROUGHT TO JUSTICE");
        if (killer && killer.dead && sc.phase === 0 && !victim.dead) {
          this.finish(sc, "MURDER PREVENTED");
          victim.anim.setBase("idle", 1);
        }
        break;
      }
      case 8:
      case 6: {
        // ---------- STREET BRAWL ----------
        const fighters = sc.actors.filter((a) => a.role === "fighter" && !a.dead);
        const crowd = sc.actors.filter((a) => a.role === "spectator" && !a.dead);
        if (sc.alerted) {
          crowd.forEach((c) => panic(c));
        } else {
          crowd.forEach((c) => {
            this.faceTo(c, sc.x, sc.z, 0.1);
            c.anim.setBase("idle", 1);
          });
        }
        if (fighters.length <= 1 && sc.actors.some((a) => a.role === "fighter" && a.dead)) this.finish(sc, "BRAWL BROKEN UP");
        break;
      }
      case 7: {
        // ---------- MARTIAL ARTS / SPARRING ----------
        const sp = sc.actors.filter((a) => a.role === "sparrer" && !a.dead);
        if (sc.alerted) {
          sp.forEach((a) => {
            if (a.fs) a.fs.spar = false; // no fighter state yet: it is made when he comes at the player
            a.hostile = true;
            a.hostileTimer = Math.max(a.hostileTimer, 25);
          });
        }
        if (sc.actors.filter((a) => !a.dead).length === 0) this.finish(sc, "DOJO DEFEATED");
        break;
      }
      case 5: {
        // ---------- BULLYING ----------
        const victim = sc.actors.find((a) => a.role === "victim");
        const bullies = sc.actors.filter((a) => a.role === "bully" && !a.dead);
        sc.timer += dt;
        if (!sc.alerted) {
          if (!victim.dead) victim.anim.setBase("tuck", 1);
          bullies.forEach((b, i) => {
            this.faceTo(b, victim.mesh.position.x, victim.mesh.position.z, 0.25);
            b.anim.setBase("idle_guard", 1);
            if (b.atkCd <= 0) {
              b.atkCd = 1.0 + Math.random() * 1.2 + i * 0.2;
              b.anim.playAction(["punch_jab", "kick_front", "punch_cross", "knee_strike"][Math.floor(Math.random() * 4)]);
              if (!victim.dead) victim.anim.playImpact("impact_gut_fold");
            }
          });
          if (sc.timer > 40) {
            bullies.forEach((b) => this.moveTo(b, b.mesh.position.x + 25, b.mesh.position.z + 25, 2.6, dt, chunkManager));
          }
        } else {
          bullies.forEach((b) => {
            b.hostile = true;
            b.hostileTimer = Math.max(b.hostileTimer, 25);
          });
          if (!victim.dead) panic(victim);
        }
        if (bullies.length === 0 && sc.actors.some((a) => a.role === "bully" && a.dead)) this.finish(sc, "BULLIES TAUGHT A LESSON");
        break;
      }
      default:
        break;
    }
    // dead crooks no longer alert; civilians flee if scene went loud (non-scripted fallback)
    if (!near && sc.t > 20) sc.t += dt; // lets distant scenes expire faster
    void victims;
  }

  // ===================================================================================
  //  MONSTERS
  // ===================================================================================
  /** Loading: a speck with the monsters' material, so their shaders are compiled with the rest. */
  warmMonsters() { this.group.add(warmMonsterMesh()); }

  /** Once the game runs: one hidden monster of each kind, so nothing has to be modelled in a fight. */
  async prepareMonsters() { await prepareMonsterBodies(); for (const t of MONSTER_BODIES) if (!this.monsters.some((m) => m.type === t)) this._makeMonster(t); }

  _makeMonster(type) {
    const def = MONSTER_TYPES[type];
    const built = buildMonster(type);
    this.group.add(built.group);
    const m = {
      kind: "monster",
      type,
      mesh: built.group,
      model: built.model,
      parts: built.parts,
      setFar: built.setFar,
      mats: built.mats,
      pos: built.group.position,
      scale: built.scale,
      height: def.height,
      radius: def.radius,
      boss: !!def.boss,
      active: false,
      dead: false,
    };
    m.onHit = (dmg, dir, zone, melee, opts) => this.hitMonster(m, dmg, dir, zone, !!melee, opts);
    this.monsters.push(m);
    m.mesh.visible = false;
    return m;
  }

  spawnMonster(type, x, z, chunkManager) {
    const def = MONSTER_TYPES[type];
    if (!def) return null;
    const m = this.monsters.find((q) => !q.active && q.type === type) || this._makeMonster(type);
    m.active = true;
    m.dead = false;
    m.hp = m.maxHp = def.hp;
    m.mesh.visible = true;
    m.mesh.scale.setScalar(1);
    m.mesh.rotation.set(0, Math.random() * 6.28, 0);
    m.model.rotation.set(0, 0, 0);
    m.model.scale.setScalar(m.scale * 0.35);
    initMonsterBrain(m);
    const R = m.parts;
    // reset every joint (pooled monsters may have been mid-corpse-pose)
    for (const k in R) {
      const b = R[k];
      if (b && b.isObject3D && k !== "hips") b.rotation.set(0, 0, 0);
    }
    if (R.tail) R.tail.forEach((t) => t.rotation.set(0, 0, 0));
    m.pos.set(x, surfaceY(x, z, 0), z);
    this.hooks.burst(x, m.pos.y + 0.8, z, 14);
    void chunkManager;
    return m;
  }

  freeMonster(m) {
    this.releaseRing(m);
    m.active = false;
    m.mesh.visible = false;
  }

  maybeSpawnAmbientMonster(playerPos, chunkManager, nightFactor) {
    const alive = this.monsters.filter((m) => m.active && !m.dead).length;
    if (alive >= this.maxMonsters) return;
    const a = Math.random() * Math.PI * 2;
    const r = 55 + Math.random() * 35;
    const x = playerPos.x + Math.cos(a) * r;
    const z = playerPos.z + Math.sin(a) * r;
    if (Math.max(Math.abs(x), Math.abs(z)) > 1350) return;
    const district = getDistrict(Math.floor(x / ROAD_CONFIG.chunkSize), Math.floor(z / ROAD_CONFIG.chunkSize));
    const wild = district === "forest" || district === "jungle" || district === "mountains" || district === "frost" || district === "alptown" || district === "hills";
    if (!wild && !(nightFactor > 0.75 && Math.random() < 0.35)) return;
    if (district === "ocean" || district === "coast") return;
    if (chunkManager.resolveCollision(x, z, 2.5, 0).hit) return;
    const roll = Math.random();
    const type = roll < 0.3 ? "imp" : roll < 0.48 ? "demon" : roll < 0.62 ? "brute" : roll < 0.76 ? "reaper" : roll < 0.9 ? "warlord" : "warlock";
    this.spawnMonster(type, x, z, chunkManager);
  }

  setAmbientMonsters(on) {
    this.ambientMonsters = on;
    localStorage.setItem("monsters", on ? "1" : "0");
    this.monsterTimer = 5;
    if (!on) for (let i = this.monsters.length - 1; i >= 0; i--) if (this.monsters[i].active) this.freeMonster(this.monsters[i]); // and the ones about go home
  }

  summon(kind, playerPos, heading, chunkManager) {
    const fx = -Math.sin(heading);
    const fz = -Math.cos(heading);
    const at = (f, r) => [playerPos.x + fx * f + Math.cos(heading) * r, playerPos.z + fz * f - Math.sin(heading) * r];
    if (kind === "demon") {
      const [x, z] = at(16, 0);
      this.spawnMonster("demon", x, z, chunkManager);
    } else if (kind === "reaper" || kind === "knight" || kind === "warlock") {
      const [x, z] = at(16, 0);
      this.spawnMonster(kind === "knight" ? "warlord" : kind, x, z, chunkManager);
    } else if (kind === "horde") {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        this.spawnMonster("imp", playerPos.x + Math.cos(a) * 20, playerPos.z + Math.sin(a) * 20, chunkManager);
      }
      this.spawnMonster("brute", ...at(22, 6), chunkManager);
      this.spawnMonster("demon", ...at(18, -8), chunkManager);
      this.spawnMonster("demon", ...at(24, 10), chunkManager);
      this.spawnMonster("reaper", ...at(14, -12), chunkManager);
      this.spawnMonster("warlord", ...at(30, -4), chunkManager);
      this.spawnMonster("warlock", ...at(34, 12), chunkManager);
    } else if (kind === "boss") {
      this.spawnMonster("titan", ...at(40, 0), chunkManager);
      this.hooks.toast("A HELL TITAN RISES!");
    }
  }

  hitMonster(m, dmg, dir, zone, melee = false, opts = {}) {
    brainHit(this, m, dmg, dir, zone, melee, opts);
  }

  updateMonster(m, dt, playerPos, chunkManager) {
    this.chunkManager = chunkManager;
    brainUpdate(this, m, dt, playerPos, chunkManager);
  }

  // ---- ground telegraph rings (attack warnings) ----
  claimRing(m, color = 0xff4422) {
    let r = this.rings.find((x) => !x.owner);
    if (!r) return;
    r.owner = m;
    m.ring = r;
    r.mesh.material.color.setHex(color);
    r.mesh.visible = true;
  }

  setRing(m, x, z, radius, progress) {
    const r = m.ring;
    if (!r) return;
    r.mesh.position.set(x, surfaceY(x, z, m.pos.y) + 0.18, z);
    r.mesh.scale.setScalar(Math.max(0.1, radius));
    r.mesh.material.opacity = 0.25 + 0.5 * progress;
  }

  releaseRing(m) {
    if (!m.ring) return;
    m.ring.owner = null;
    m.ring.mesh.visible = false;
    m.ring = null;
  }

  // a bright crescent that sweeps with a melee attack. o: {r, arc?, y, color, vertical, tilt, flip, full, dur}
  swoosh(m, o) {
    const s = this.swooshes.find((x) => !x.active) || this.swooshes[0];
    s.active = true;
    s.t = 0;
    s.o = o;
    s.dur = o.dur || (o.full ? 0.34 : 0.2);
    s.flip = o.flip || 1;
    s.yaw = o.vertical ? m.mesh.rotation.y : m.mesh.rotation.y + Math.PI / 2; // vertical slashes face the target, flat ones wrap around the body
    s.tilt = o.tilt || 0;
    s.mesh.geometry = o.full ? this._swFull : this._swGeo;
    s.mesh.material.color.setHex(o.color || 0xffffff);
    s.mesh.rotation.set(o.vertical ? 0 : -Math.PI / 2, 0, 0);
    const fw = o.vertical ? (o.r || 3) * 0.4 : 0;
    s.g.position.set(m.pos.x - Math.sin(m.mesh.rotation.y) * fw, m.pos.y + (o.y ?? 1.2) + (o.vertical ? (o.r || 3) * 0.4 : 0), m.pos.z - Math.cos(m.mesh.rotation.y) * fw);
    s.g.visible = true;
    this._swOwner = m;
  }

  updateSwooshes(dt) {
    for (let i = 0; i < this.swooshes.length; i++) {
      const s = this.swooshes[i];
      if (!s.active) continue;
      s.t += dt;
      const p = s.t / s.dur;
      if (p >= 1) { s.active = false; s.g.visible = false; continue; }
      const o = s.o;
      s.mesh.material.opacity = Math.pow(1 - p, 1.6) * 0.95;
      const r = (o.r || 3) * (o.full ? 0.55 + 0.6 * p : 0.88 + 0.22 * p);
      s.g.scale.setScalar(o.vertical ? r * 0.8 : r);
      if (o.vertical) {
        s.g.rotation.set(0, s.yaw, 0);
        s.mesh.rotation.z = -Math.PI / 2 + s.tilt + s.flip * (p - 0.5) * 1.7;
      } else {
        s.g.rotation.set(0, s.yaw + (o.full ? p * 6 : s.flip * (0.5 - p) * 1.3), o.bank || 0);
      }
    }
  }

  launchFireball(x, y, z, target, opts = {}) {
    const fb = this.fireballs.find((f) => !f.active);
    if (!fb) return;
    fb.active = true;
    fb.life = 5;
    fb.dmg = opts.dmg ?? 18;
    fb.size = opts.size ?? 1;
    fb.mesh.visible = true;
    fb.mesh.position.set(x, y, z);
    fb.mesh.scale.setScalar(fb.size);
    const aimY = target.y + 1.0 + (opts.pitchComp ? 0 : 0.2);
    fb.vel.set(target.x - x, aimY - y, target.z - z).normalize().multiplyScalar(opts.speed ?? 24);
  }

  updateFireballs(dt, playerPos) {
    for (let i = 0; i < this.fireballs.length; i++) {
      const f = this.fireballs[i];
      if (!f.active) continue;
      f.life -= dt;
      f.mesh.position.addScaledVector(f.vel, dt);
      f.mesh.scale.setScalar(f.size * (1 + Math.sin(f.life * 30) * 0.15));
      const p = f.mesh.position;
      f.mesh.lookAt((this._fbAt || (this._fbAt = new THREE.Vector3())).copy(p).sub(f.vel)); // tail behind the flight
      const dx = p.x - playerPos.x;
      const dy = p.y - (playerPos.y + 1.0);
      const dz = p.z - playerPos.z;
      const hr = 1.2 + f.size * 0.9;
      const hitPlayer = dx * dx + dy * dy + dz * dz < hr * hr;
      const gy = surfaceY(p.x, p.z, p.y);
      if (hitPlayer || p.y < gy || f.life <= 0) {
        if (hitPlayer) this.hooks.damagePlayer(f.dmg);
        this.hooks.burst(p.x, p.y, p.z, f.size > 1.5 ? 24 : 12);
        if (f.size > 1.5) this.hooks.shake(0.35);
        f.active = false;
        f.mesh.visible = false;
      }
    }
  }
}
