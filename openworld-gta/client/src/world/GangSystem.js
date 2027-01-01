import { worldFlash } from "../entities/MuzzleFX";
import { canClimb, climbFloor, stepClimber } from "./Climbers";
import * as THREE from "three";
import { CharacterFactory } from "../entities/CharacterFactory";
import { AnimationController } from "../animation/AnimationController";
import { animLibrary } from "../animation/AnimationClips";
import { FIGHT_STYLES } from "../animation/FightStyles";
import { buildWeaponMesh } from "../entities/WeaponDefs";
import { VehicleFactory } from "../entities/VehicleFactory";
import { applySeatPose, applyPassengerPose, passengerSeat } from "../entities/SeatPose";
import { CoverSystem } from "../physics/CoverSystem";
import { getTerrainHeight } from "./Terrain";
import { GANG_TURFS as BAY_TURFS } from "./maps/BayMap";
import { findPerch, perchHolds } from "./Perch";
import { probeVault, startVault, stepVault } from "./Vault";
import { GANGS } from "./WorldLifeManager";
import { useGang } from "../entities/store/useGang";
import { useBiz } from "../entities/store/useBiz";
import { meleeContact, receiveBlow, reelFrom, stumble } from "../engine/MeleeBalance";

// =====================================================================================
//  GangSystem — build your own crew.
//   * recruit pedestrians (K), arm them, give orders (follow / hold / guard / steal / kill / raid)
//   * crew fights for you: anyone who attacks you or them gets shot
//   * convoy: when you drive, the crew follows in their own cars and gets out when you stop
//   * turf: claim your own area, capture rival gang territory (and the businesses inside it)
//   * rival gangs defend their turf and raid yours; owned turf pays income every minute
//  Rivals + crew are self-contained entities (not part of NPCManager), so they never get recycled.
// =====================================================================================

const surfaceY = (x, z, refY = 0) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, refY) : getTerrainHeight(x, z));
const rr = (a, b) => a + Math.random() * (b - a);
const NAMES = ["RAJU", "KALU", "SHERA", "BABLU", "MUNNA", "JASSI", "TONY", "DEV", "VIKKY", "ROCKY", "SONU", "ZAID", "BILLA", "KARAN", "LAKHAN", "PAPPU", "ROMEO", "BANTA", "GOGI", "NITRO"];
const CREW_SHIRT = 0x0e7490, CREW_PANTS = 0x111827, CREW_COLOR = 0x22d3ee;
const MAX_CREW = 8;

export const GUNS = {
  fists: { name: "FISTS", cost: 0, dmg: 12, rate: 0.7, acc: 0.9, range: 1.9 },
  pistol: { name: "PISTOL", cost: 300, dmg: 15, rate: 0.85, acc: 0.62, range: 34 },
  smg: { name: "SMG", cost: 900, dmg: 9, rate: 0.2, acc: 0.45, range: 30 },
  shotgun: { name: "SHOTGUN", cost: 1100, dmg: 28, rate: 1.4, acc: 0.55, range: 20 },
  rifle: { name: "RIFLE", cost: 1500, dmg: 19, rate: 0.4, acc: 0.68, range: 55 },
};

// rival gang turfs (spread over the map; defenders spawn when you get close)
const RIVAL_TURFS = BAY_TURFS;

const IMMUNITY = { MORTAL: 1, AVERAGE: 0.55, GOOD: 0.25, IMMORTAL: 0 };
const ma = (id, dmg) => ({ strings: FIGHT_STYLES[id].npc, finishers: FIGHT_STYLES[id].finishers, dmg });
const STYLES = {
  BOXING: ma("boxing", 14), KARATE: ma("karate", 16), "MUAY THAI": ma("muaythai", 17), "KUNG FU": ma("kungfu", 15),
  TAEKWONDO: ma("taekwondo", 16), CAPOEIRA: ma("capoeira", 15), "KRAV MAGA": ma("kravmaga", 17),
};
const STYLE_NAMES = Object.keys(STYLES);
const ORDERS = ["FOLLOW", "HOLD", "GUARD", "STEAL", "KILL", "RAID"];

export class GangSystem {
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks;
    this.crew = [];
    this.rivals = [];
    this.raiders = [];
    this.turfs = [];
    this.cars = [];
    this.trail = [];
    this.order = "FOLLOW";
    this.guardPoint = null;
    this.prompt = "";
    this.clock = 0;
    this.snapT = 0;
    this.incomeT = 60;
    this.raidT = 150;
    this.recruitCd = 0;
    this.prevMode = "foot";
    this.rivalShooters = 0;
    this.targets = [];
    this.guns = {};
    this.convoyOn = true;
    this.ride = "PASSENGER"; // PASSENGER = ride in my car (overflow in own cars) | CONVOY = own cars only | STAY = never board
    this.passive = false;
    this.passengers = [];
    this.immunity = useGang.getState().immunity || "AVERAGE";
    this.nameIdx = Math.floor(Math.random() * NAMES.length);

    const st = useGang.getState();
    for (const t of RIVAL_TURFS) {
      const owned = st.captured.includes(t.id);
      this.turfs.push(this.makeTurf({ ...t, owner: owned ? "player" : "rival", rival: true }));
    }
    for (const t of st.ownTurfs) this.turfs.push(this.makeTurf({ ...t, r: 40, gang: "player", owner: "player", rival: false }));
    for (const t of this.turfs) if (t.owner === "player") this.claimBusinesses(t, true);

    // Keys are handled in the CAPTURE phase and swallowed, so they never leak into gameplay
    // (backflip / weapon-switch / business). U (tap) = crew menu, U (hold) + 0-9 = quick commands, K = recruit.
    this.uDown = false;
    this.uT = 0;
    this.uUsed = false;
    this.cmdTimer = null;
    this.onKeyDown = (e) => {
      if (document.activeElement?.tagName === "INPUT") return;
      if (e.code === "KeyU") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat && !this.uDown) {
          this.uDown = true; this.uT = performance.now(); this.uUsed = false;
          this.cmdTimer = setTimeout(() => { if (this.uDown && !useGang.getState().open) useGang.setState({ cmdHold: true }); }, 220);
        }
      } else if (this.uDown && /^Digit[0-9]$/.test(e.code)) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) { this.uUsed = true; this.quickCommand(e.code.slice(5)); }
      } else if (e.code === "KeyK") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!e.repeat) this.tryRecruit();
      } else if (e.code === "Escape" && useGang.getState().open) {
        useGang.getState().setOpen(false); window.__MAP__?.setOpen(false);
      }
    };
    this.onKeyUp = (e) => {
      if (e.code === "KeyU") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (this.cmdTimer) { clearTimeout(this.cmdTimer); this.cmdTimer = null; }
        const wasDown = this.uDown;
        this.uDown = false;
        useGang.setState({ cmdHold: false });
        if (wasDown && !this.uUsed && performance.now() - this.uT < 380) {
          const G = useGang.getState(); const next = !G.open; G.setOpen(next, "crew"); window.__MAP__?.setOpen(next);
        }
      } else if (this.uDown && /^Digit[0-9]$/.test(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener("keydown", this.onKeyDown, true);
    window.addEventListener("keyup", this.onKeyUp, true);
    window.__GANG__ = this;
    if (import.meta.env?.DEV) window.__GANGSTORE__ = useGang;
    this.pushSnapshot();
  }

  destroy() {
    window.removeEventListener("keydown", this.onKeyDown, true);
    window.removeEventListener("keyup", this.onKeyUp, true);
    if (this.cmdTimer) clearTimeout(this.cmdTimer);
    if (window.__GANG__ === this) window.__GANG__ = null;
  }

  // ------------------------------------------------------------------ people
  makePerson({ side, name, look, weapon, x, z, gang = null }) {
    const rig = CharacterFactory.createHumanoid({
      role: "npc", gender: look.gender, age: "young", job: "citizen",
      shirtColor: look.shirt, pantsColor: look.pants, skinColor: look.skin, hairColor: look.hair, hasGlasses: false,
    });
    const g = rig.group;
    g.position.set(x, surfaceY(x, z, 60), z);
    this.scene.add(g);
    // faction marker: a small cone above the head
    const mk = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), new THREE.MeshBasicMaterial({ color: side === "crew" ? CREW_COLOR : (GANGS[gang]?.hp || 0xef4444), toneMapped: false }));
    mk.rotation.x = Math.PI;
    mk.position.y = 2.35;
    g.add(mk);
    const p = {
      side, name, gang, rig, group: g, anim: new AnimationController(rig), marker: mk,
      pos: g.position, height: 1.8, radius: 0.55, kind: "human", dead: false, active: true, mesh: g,
      hp: side === "crew" ? 130 : 100, maxHp: side === "crew" ? 130 : 100, weapon: "fists", gun: null, flash: null, flashT: 0,
      heading: 0, speedNow: 0, cd: rr(0.2, 1), deadT: 0, aiming: false, target: null, scanT: rr(0, 0.4),
      state: "follow", slot: 0, wander: 0, home: { x, z }, taskT: 0, alert: 0, kills: 0, hurt: 0,
      inCar: null, patrolT: 0, wx: x, wz: z, taskCd: 0, task: null, kx: 0, kz: 0, stagger: 0, ragdoll: null, lastDir: { x: 0, z: 1 }, lastZone: "torso", lastDmg: 20, lastMelee: false, style: STYLE_NAMES[Math.floor(Math.random() * STYLE_NAMES.length)], combo: 0, cs: "none", csT: 0, cover: null, burst: 0, jumpT: 0, rollT: 0, rollDX: 0, rollDZ: 0, blockedT: 0, retreat: false, flank: 0, hitT: 0, coverScan: 0,
    };
    p.look = { shirt: look.shirt, pants: look.pants, skin: look.skin, hair: look.hair, gender: look.gender, hasGlasses: false, isPolice: false };
    p.onHit = (dmg, dir, zone, melee, opts) => this.hitPerson(p, dmg, dir, zone, melee, opts);
    this.setWeapon(p, weapon);
    return p;
  }

  setWeapon(p, id) {
    if (p.gun) { p.rig.rHandSocket.remove(p.gun); p.gun = null; p.flash = null; }
    p.weapon = id;
    if (id === "fists") return;
    const built = buildWeaponMesh(id);
    const gun = built.group;
    gun.rotation.x = -Math.PI / 2;
    const flash = worldFlash();
    flash.position.set(0, 0.05, built.muzzleZ);
    flash.visible = false;
    gun.add(flash);
    p.rig.rHandSocket.add(gun);
    p.gun = gun; p.flash = flash;
  }

  look(n) {
    return { gender: n?.gender || (Math.random() > 0.5 ? "male" : "female"), shirt: CREW_SHIRT, pants: CREW_PANTS, skin: n?.skinColor ?? 0xe0ac82, hair: n?.hairColor ?? 0x222222 };
  }

  hitPerson(p, dmg, dir, zone, melee = false, opts = null) {
    if (p.dead || !p.active) return;
    if (zone === "head") dmg *= 2.2;
    if (p.side === "crew") { dmg *= IMMUNITY[this.immunity] ?? 1; if (p.cs === "inCover") dmg *= 0.5; if (!p.dead && Math.random() < 0.1 && dmg > 0) this.startRoll(p); }
    p.hp -= dmg;
    p.hurt = 0.3;
    // remember the blow so a kill ragdolls in the right direction
    const dl = Math.hypot(dir?.x || 0, dir?.z || 0) || 1;
    p.lastDir = { x: (dir?.x || 0) / dl, z: (dir?.z || 0) / dl };
    p.lastZone = zone || "torso"; p.lastDmg = dmg; p.lastMelee = melee;
    if (p.hp > 0 && dmg > 0.5) {
      // flinch + knockback + short stagger, like every other NPC
      const heavy = !!opts?.heavy || dmg > 24;
      const kb = opts?.kb ?? (melee ? 7 : 2.6 + dmg * 0.05);
      p.kx += p.lastDir.x * kb * 0.5; p.kz += p.lastDir.z * kb * 0.5;
      p.stagger = Math.max(p.stagger, heavy ? 0.8 : melee ? 0.5 : 0.22);
      p.rollT = 0; p.jumpT = 0; p.cs = "none";
      let clip = null;
      if (melee && opts) { // gang members have no living ragdoll: what would floor another man makes them reel
        const hit = { ...opts, dirX: p.lastDir.x, dirZ: p.lastDir.z, hitZone: p.lastZone, knockback: kb, heavy, knockdown: opts.launch };
        const r = receiveBlow(p, this.clock, p.heading, hit, 2.8);
        if (r.drop) r.duration = 1.9;
        reelFrom(p.anim, hit, { ...r, drop: false, collapse: false, reeling: r.reeling && !r.drop });
        if (r.dazed) { p.stagger = Math.max(p.stagger, r.duration); clip = r.clip; }
      }
      try { p.anim.playImpact(clip || (zone === "head" ? "impact_head_snap" : heavy ? "impact_heavy_launch" : zone === "torso" ? "impact_gut_fold" : "impact_stagger_left")); } catch { /* ignore */ }
    }
    const gp = p.group.position;
    this.hooks.blood?.(gp.x, gp.y + 1.2, gp.z, dir || { x: 0, y: 0, z: 0 }, zone === "head" ? 10 : 6);
    if (p.side === "rival") { p.alert = 25; if (p.turf) p.turf.alert = 25; }
    if (p.hp <= 0) this.kill(p);
  }

  kill(p) {
    p.dead = true; p.deadT = 0; p.aiming = false; p.stagger = 0;
    if (p.flash) p.flash.visible = false;
    p.marker.visible = false;
    const rs = this.hooks.ragdolls;
    if (rs) {
      const d = p.lastDir, hz = p.lastZone;
      const kb = Math.min(14, 5.5 + (p.lastDmg || 20) * 0.07) * (p.lastMelee ? 1.2 : 1);
      p.group.rotation.y = p.heading;
      p.ragdoll = rs.spawn(p.group.position, p.heading, { x: d.x * kb, y: hz === "head" ? 2.6 : 3.4, z: d.z * kb }, p.look, hz, p.rig, { sourceType: p.lastMelee ? "melee" : "pistol", drive: { rig: p.rig, anim: p.anim, mesh: p.group, alive: () => p.dead } });
    }
    if (p.ragdoll) { if (p.gun) p.gun.visible = false; p.marker.visible = false; }
    else p.anim.setBase("downed_writhe", 1);
    if (p.side === "rival") {
      const G = useGang.getState();
      useGang.setState({ rep: G.rep + 1 });
      useBiz.getState().addCash(Math.round(rr(40, 140)));
      this.checkCapture(p.turf);
    } else this.hooks.toast?.(`${p.name} IS DOWN! (gets back up soon)`);
  }

  // ------------------------------------------------------------------ recruit / manage
  nearestRecruit() {
    const npcs = this.hooks.npcs;
    if (!npcs) return null;
    const pp = this.hooks.getPos();
    let best = null, bd = 4.2 * 4.2;
    for (const n of npcs.npcs) {
      if (!npcs.isUsable(n) || !n.mesh.visible || n.reinf) continue;
      const dx = n.mesh.position.x - pp.x, dz = n.mesh.position.z - pp.z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  tryRecruit() {
    if (this.hooks.getMode() !== "foot" || this.recruitCd > 0) return;
    const n = this.nearestRecruit();
    if (!n) return;
    if (this.crew.length >= MAX_CREW) { this.hooks.toast?.(`CREW FULL (${MAX_CREW})`); return; }
    const B = useBiz.getState();
    const cost = 250;
    if (B.cash < cost) { this.hooks.toast?.(`NEED $${cost} TO RECRUIT`); return; }
    this.recruitCd = 1.2;
    const rep = useGang.getState().rep;
    const hostile = n.state === "aggro" || n.state === "flee";
    const chance = Math.min(0.95, 0.55 + rep * 0.01 + (n.gang ? 0.15 : 0) - (hostile ? 0.4 : 0));
    if (Math.random() > chance) { this.hooks.toast?.("THEY SAID NO - TRY AGAIN"); return; }
    B.addCash(-cost); B.persist();
    const m = this.addMember(this.look(n), n.baseArmed ? (n.weaponId === "shotgun" ? "shotgun" : "pistol") : "fists", n.mesh.position.x, n.mesh.position.z);
    // the pedestrian leaves the street and a new one fills in later
    this.hooks.npcs.releaseActivity(n);
    n.state = "respawning"; n.respawnTimer = 70; n.mesh.visible = false; n.hpBar.group.visible = false;
    this.hooks.toast?.(`${m.name} JOINED ${useGang.getState().name}!`);
    this.pushSnapshot();
  }

  addMember(look, weapon, x, z) {
    const name = NAMES[this.nameIdx++ % NAMES.length];
    const m = this.makePerson({ side: "crew", name, look, weapon, x, z });
    m.state = "follow";
    this.crew.push(m);
    this.reslot();
    return m;
  }

  reslot() { this.crew.forEach((m, i) => { m.slot = i; }); }

  dismiss(id) {
    const i = this.crew.findIndex((m) => m.name === id);
    if (i < 0) return;
    const m = this.crew[i];
    if (m.ragdoll) { this.hooks.ragdolls?.release(m.ragdoll); m.ragdoll = null; }
    this.scene.remove(m.group);
    const pi = this.passengers.indexOf(m); if (pi >= 0) this.passengers.splice(pi, 1);
    this.crew.splice(i, 1);
    this.reslot();
    this.pushSnapshot();
  }

  arm(id, weapon) {
    const m = this.crew.find((c) => c.name === id);
    const gun = GUNS[weapon];
    if (!m || !gun) return;
    const B = useBiz.getState();
    if (m.weapon === weapon) return;
    if (B.cash < gun.cost) { this.hooks.toast?.(`NEED $${gun.cost}`); return; }
    B.addCash(-gun.cost); B.persist();
    this.setWeapon(m, weapon);
    this.hooks.toast?.(`${m.name} NOW CARRIES ${gun.name}`);
    this.pushSnapshot();
  }

  // order for everyone (member = null) or a single member
  setOrder(o, member = null, silent = false) {
    if (!ORDERS.includes(o)) return;
    const pp = this.hooks.getPos();
    const list = member ? [member] : this.crew;
    for (const m of list) {
      m.order = o;
      m.guard = o === "HOLD" || o === "GUARD" ? { x: pp.x, z: pp.z } : null;
      m.task = null; m.target = null;
    }
    if (!member) { this.order = o; this.guardPoint = o === "HOLD" || o === "GUARD" ? { x: pp.x, z: pp.z } : null; }
    const msg = { FOLLOW: "COME WITH ME", HOLD: "HOLD HERE - WAIT FOR MY ORDER", GUARD: "STAND GUARD - WATCH THIS PLACE", STEAL: "GO STEAL - BRING THE CASH", KILL: "ATTACK - HUNT THEM DOWN", RAID: "RAID THE NEAREST RIVAL TURF" }[o];
    if (!silent) this.hooks.toast?.(`${member ? member.name + ": " : useGang.getState().name + ": "}${msg}`);
    this.pushSnapshot();
  }

  quickCommand(d) {
    switch (d) {
      case "1": this.setOrder("FOLLOW"); break;
      case "2": this.setOrder("HOLD"); break;
      case "3": this.setOrder("GUARD"); break;
      case "4": this.setRide("PASSENGER"); break;
      case "5": this.setRide("CONVOY"); break;
      case "6": this.setOrder("KILL"); break;
      case "7": this.setOrder("STEAL"); break;
      case "8": this.setOrder("RAID"); break;
      case "9": this.setPassive(!this.passive); break;
      case "0": this.gotoWaypoint(); break;
      default: break;
    }
  }

  setPassive(v) {
    this.passive = v;
    useGang.setState({ passive: v });
    this.hooks.toast?.(v ? "CEASEFIRE - DON'T SHOOT UNLESS ATTACKED" : "WEAPONS FREE - FIGHT!");
  }

  setRide(mode) {
    this.ride = mode;
    useGang.setState({ ride: mode });
    this.hooks.toast?.(mode === "PASSENGER" ? "GET IN MY CAR - FILL THE SEATS, REST FOLLOW IN CARS" : mode === "CONVOY" ? "TAKE YOUR OWN CARS AND FOLLOW ME" : "STAY OUT OF THE CARS");
    // already driving? re-assign right now
    if (this.hooks.getMode() === "car") { this.releaseRiders(); this.startConvoy(); }
    this.pushSnapshot();
  }

  gotoWaypoint() {
    const wp = this.hooks.waypoint?.();
    if (!wp) { this.hooks.toast?.("SET A WAYPOINT ON THE MAP FIRST"); return; }
    for (const m of this.crew) { m.order = "HOLD"; m.guard = { x: wp.x, z: wp.z }; m.task = null; m.target = null; }
    this.order = "HOLD"; this.guardPoint = { x: wp.x, z: wp.z };
    this.hooks.toast?.("CREW: GO THERE AND HOLD");
    this.pushSnapshot();
  }

  setImmunity(level) {
    if (!(level in IMMUNITY)) return;
    this.immunity = level;
    useGang.setState({ immunity: level });
    this.hooks.toast?.(level === "IMMORTAL" ? "CREW IS IMMORTAL" : `CREW TOUGHNESS: ${level}`);
  }

  healAll() {
    const B = useBiz.getState();
    if (B.cash < 300) { this.hooks.toast?.("MEDKITS COST $300"); return; }
    B.addCash(-300); B.persist();
    for (const m of this.crew) { m.hp = m.maxHp; if (m.dead) this.revive(m); }
    this.hooks.toast?.("CREW PATCHED UP");
    this.pushSnapshot();
  }

  setConvoy(v) { this.setRide(v ? "PASSENGER" : "STAY"); }

  callBackup() {
    const B = useBiz.getState();
    const cost = 1500;
    const room = MAX_CREW - this.crew.length;
    if (room <= 0) { this.hooks.toast?.("CREW FULL"); return; }
    if (B.cash < cost) { this.hooks.toast?.(`BACKUP COSTS $${cost}`); return; }
    B.addCash(-cost); B.persist();
    const pp = this.hooks.getPos();
    const n = Math.min(3, room);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = this.addMember(this.look(null), i === 0 ? "smg" : "pistol", pp.x + Math.cos(a) * 7, pp.z + Math.sin(a) * 7);
      this.hooks.burst?.(m.group.position.x, m.group.position.y + 1, m.group.position.z, 8);
    }
    this.hooks.toast?.(`BACKUP ARRIVED: ${n} NEW MEMBERS (SMG + PISTOLS)`);
    this.pushSnapshot();
  }

  // ------------------------------------------------------------------ turf
  /** The flag stands beside whatever was built on the spot, not in its doorway. */
  placeFlag(t, pp) {
    const C = this.hooks.chunks; if (t.flagSet || !t.pole || !pp || !C || Math.hypot(pp.x - t.x, pp.z - t.z) > 70) return;
    t.flagSet = true;
    for (let i = 0; i < 24; i++) {
      const r = 4.6 + Math.floor(i / 8) * 2.2, a = i * 0.785 + 0.39, x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r, y = surfaceY(x, z, 60);
      if (C.roomAt(x, z) || C.roadNetwork?.isNearCurvedRoad(x, z, 1) || C.resolveCollision(x, z, 1.1, y + 0.6).hit) continue;
      t.pole.position.set(x, y + 4.5, z); t.flag.position.set(x + 1.63, y + 8, z); return;
    }
  }

  makeTurf(t) {
    const g = new THREE.Group();
    const col = t.owner === "player" ? CREW_COLOR : (GANGS[t.gang]?.hp || 0xef4444);
    // the border: thin iron poles with a cloth pennant in the gang's colour
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.9, side: THREE.DoubleSide }), iron = new THREE.MeshStandardMaterial({ color: 0x3b4046, roughness: 0.6, metalness: 0.5 });
    const postGeo = new THREE.CylinderGeometry(0.03, 0.04, 2.7, 7), penGeo = new THREE.PlaneGeometry(0.75, 0.42, 6, 1);
    { const p = penGeo.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 0.75 + 0.5; p.setXYZ(i, u * 0.72 + 0.03, p.getY(i) * (1 - u * 0.85) - u * 0.08, Math.sin(u * 5) * 0.06); } penGeo.computeVertexNormals(); }
    const n = 18, posts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = t.x + Math.cos(a) * t.r, z = t.z + Math.sin(a) * t.r;
      const post = new THREE.Mesh(postGeo, iron), pen = new THREE.Mesh(penGeo, mat);
      post.position.set(x, surfaceY(x, z, 60) + 1.3, z); pen.position.set(x, post.position.y + 1.1, z); pen.rotation.y = i * 0.7;
      g.add(post, pen); posts.push([post, pen]);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, 9, 10), new THREE.MeshLambertMaterial({ color: 0x374151 }));
    pole.position.set(t.x, surfaceY(t.x, t.z, 60) + 4.5, t.z);
    g.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.8, 12, 3), new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, roughness: 0.9 }));
    { const p = flag.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / 3.2 + 0.5; p.setZ(i, Math.sin(u * 7 + p.getY(i)) * 0.2 * u); } flag.geometry.computeVertexNormals(); }
    flag.position.set(t.x + 1.7, surfaceY(t.x, t.z, 60) + 8, t.z);
    g.add(flag);
    this.scene.add(g);
    return { ...t, group: g, posts, pole, flag, mat, flagMat: flag.material, alert: 0, spawned: false, defenders: [], raidSpawned: 0 };
  }

  recolor(t) {
    const col = t.owner === "player" ? CREW_COLOR : (GANGS[t.gang]?.hp || 0xef4444);
    t.mat.color.setHex(col);
    t.flagMat.color.setHex(col);
  }

  claimTurf() {
    const pp = this.hooks.getPos();
    const B = useBiz.getState();
    const cost = 3000;
    if (this.crew.length < 2) { this.hooks.toast?.("NEED AT LEAST 2 CREW MEMBERS TO CLAIM TURF"); return; }
    for (const t of this.turfs) {
      if (Math.hypot(t.x - pp.x, t.z - pp.z) < t.r + 45) { this.hooks.toast?.("TOO CLOSE TO ANOTHER TURF"); return; }
    }
    if (B.cash < cost) { this.hooks.toast?.(`CLAIMING TURF COSTS $${cost}`); return; }
    B.addCash(-cost); B.persist();
    const G = useGang.getState();
    const id = "p" + Date.now().toString(36);
    const name = `${G.name} HQ ${G.ownTurfs.length + 1}`;
    const rec = { id, x: Math.round(pp.x), z: Math.round(pp.z), name };
    useGang.setState({ ownTurfs: [...G.ownTurfs, rec] });
    useGang.getState().persist();
    const t = this.makeTurf({ ...rec, r: 40, gang: "player", owner: "player", rival: false });
    this.turfs.push(t);
    this.claimBusinesses(t, false);
    this.hooks.toast?.(`TURF CLAIMED: ${name}`);
    this.pushSnapshot();
  }

  claimBusinesses(t, silent) {
    const biz = this.hooks.biz;
    if (!biz) return;
    let n = 0;
    for (const m of biz.markers || []) {
      if (Math.hypot(m.x - t.x, m.z - t.z) > t.r + 12) continue;
      const s = biz.state(m.id);
      if (s?.owner === "player") continue;
      useBiz.getState().setProp(m.id, { owner: "player", use: "IDLE", earned: 0, npcUse: null });
      n++;
    }
    if (n) { useBiz.getState().persist(); if (!silent) this.hooks.toast?.(`${n} BUSINESS${n > 1 ? "ES" : ""} NOW UNDER YOUR PROTECTION`); }
  }

  checkCapture(t) {
    if (!t || t.owner === "player" || !t.spawned) return;
    if (t.defenders.some((d) => !d.dead)) return;
    t.owner = "player";
    this.recolor(t);
    const G = useGang.getState();
    useGang.setState({ captured: [...G.captured, t.id], rep: G.rep + 10 });
    useGang.getState().persist();
    useBiz.getState().addCash(2000);
    this.claimBusinesses(t, false);
    this.hooks.toast?.(`TURF CAPTURED: ${t.name}  (+$2000)`);
    this.pushSnapshot();
  }

  spawnDefenders(t) {
    t.spawned = true;
    const gang = GANGS[t.gang];
    const kinds = ["pistol", "shotgun", "pistol", "smg", "pistol"];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rr(-0.3, 0.3), d = rr(8, 26);
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      const p = this.makePerson({
        side: "rival", name: gang.name, gang: t.gang,
        look: { gender: Math.random() > 0.3 ? "male" : "female", shirt: gang.shirt, pants: gang.pants, skin: [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524][i % 4], hair: 0x1c1614 },
        weapon: kinds[i], x, z,
      });
      this.pushOutOfWalls(p);
      // two of the five hold a rooftop / balcony / shack top over the turf and shoot down from there
      if (i >= 3) {
        const cm = this.hooks.chunks;
        const sp = findPerch(cm, cm?.chunkSize || 72, t.x, t.z, t.x, t.z, 4, 26);
        if (sp) { p.group.position.set(sp.x, sp.y, sp.z); p.perch = true; p.perchY = sp.y; p.perchBox = sp.box; this.setWeapon(p, "rifle"); }
      }
      p.turf = t; p.state = "guard"; p.home = { x: p.group.position.x, z: p.group.position.z };
      t.defenders.push(p);
      this.rivals.push(p);
    }
  }

  despawnDefenders(t) {
    for (const p of t.defenders) {
      if (p.ragdoll) { this.hooks.ragdolls?.release(p.ragdoll); p.ragdoll = null; }
      this.scene.remove(p.group);
      const i = this.rivals.indexOf(p);
      if (i >= 0) this.rivals.splice(i, 1);
    }
    t.defenders.length = 0;
    t.spawned = false;
  }

  spawnRaid(t) {
    const gang = GANGS[RIVAL_TURFS[Math.floor(Math.random() * RIVAL_TURFS.length)].gang];
    const gk = Object.keys(GANGS).find((k) => GANGS[k] === gang);
    const n = 3 + Math.floor(Math.random() * 2);
    this.hooks.toast?.(`RIVALS ARE RAIDING ${t.name}! DEFEND IT!`);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const x = t.x + Math.cos(a) * (t.r + 8), z = t.z + Math.sin(a) * (t.r + 8);
      const p = this.makePerson({
        side: "rival", name: gang.name, gang: gk,
        look: { gender: "male", shirt: gang.shirt, pants: gang.pants, skin: 0xc6865c, hair: 0x1c1614 },
        weapon: ["pistol", "smg", "shotgun"][i % 3], x, z,
      });
      this.pushOutOfWalls(p);
      p.raid = true; p.raidTurf = t; p.state = "fight"; p.alert = 90; p.hp = 90;
      this.raiders.push(p);
      this.rivals.push(p);
    }
    t.raidLive = true;
  }

  pushOutOfWalls(p) {
    const c = this.hooks.chunks?.resolveCollision?.(p.group.position.x, p.group.position.z, 0.6, p.group.position.y);
    if (c?.hit) { p.group.position.x = c.x; p.group.position.z = c.z; }
  }

  // ------------------------------------------------------------------ targeting
  targetPos(t) {
    if (t.kind === "npc") return t.ref.mesh.position;
    if (t.kind === "player") return this.hooks.getPos();
    return t.ref.group.position;
  }

  hostileNpc(n) {
    const npcs = this.hooks.npcs;
    return npcs.isUsable(n) && n.mesh.visible && !n.reinf0 && (n.state === "aggro" || n.state === "gang_fight" || n.war || n.revenge) && n.isArmed;
  }

  findTarget(p, pp) {
    const g = p.group.position;
    const ord = p.order || this.order;
    if (this.passive && !(this.hurtT > 0)) return null;
    const wide = ord === "HOLD" ? 30 : this.hurtT > 0 ? 62 : 38;
    let best = null, bd = wide * wide;
    const consider = (kind, ref, pos) => {
      const dx = pos.x - g.x, dz = pos.z - g.z;
      const d = dx * dx + dz * dz;
      const dp = (pos.x - pp.x) ** 2 + (pos.z - pp.z) ** 2;
      if (d < bd && (p.state !== "follow" || dp < wide * wide * 1.8)) { bd = d; best = { kind, ref }; }
    };
    for (const r of this.rivals) if (!r.dead && r.active && r.alert > 0) consider("rival", r, r.group.position);
    // rivals that haven't noticed anyone yet are only engaged on a RAID order or when close
    for (const r of this.rivals) {
      if (r.dead) continue;
      if (ord === "RAID" || (r.group.position.x - g.x) ** 2 + (r.group.position.z - g.z) ** 2 < 22 * 22) consider("rival", r, r.group.position);
    }
    const npcs = this.hooks.npcs;
    if (npcs) {
      for (const n of npcs.npcs) {
        if (this.hostileNpc(n)) consider("npc", n, n.mesh.position);
        else if (ord === "KILL" && npcs.isUsable(n) && n.mesh.visible && n.state !== "respawning") consider("npc", n, n.mesh.position);
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ per-person movement + combat
  move(p, tx, tz, speed, dt) {
    const g = p.group.position;
    const dx = tx - g.x, dz = tz - g.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) { p.speedNow = 0; return d; }
    const step = Math.min(d, speed * dt);
    let nx = g.x + (dx / d) * step, nz = g.z + (dz / d) * step;
    const c = this.hooks.chunks?.resolveCollision?.(nx, nz, 0.45, g.y + 0.5);
    if (c?.hit) {
      // a median / low wall in the way of a charging gunman or brawler: vault it
      if (!p.vault && !p.perch && !p.inCar && !p.dead && d > 3 && (p.vaultCd || 0) <= this.clock) {
        p.vaultCd = this.clock + 1.2;
        const pr = probeVault(this.hooks.chunks, g.x, g.y, g.z, dx / d, dz / d);
        if (pr) { startVault(p, g, pr, surfaceY(pr.ex, pr.ez, g.y), p.anim); p.speedNow = 0; return d; }
      }
      nx = c.x; nz = c.z;
    }
    g.x = nx; g.z = nz; g.y = climbFloor(p, g, this.hooks.chunks, surfaceY(nx, nz, g.y));
    p.speedNow = step / Math.max(dt, 1e-4);
    return d;
  }

  face(p, tx, tz, dt) {
    const g = p.group.position;
    const want = Math.atan2(-(tx - g.x), -(tz - g.z));
    const diff = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
    p.heading += diff * (1 - Math.exp(-12 * dt));
    p.group.rotation.y = p.heading;
  }

  // martial-arts strike: each member has a style and plays its strings through, then a finisher
  martial(p, applyHit, foe = null) {
    if (!p.anim.isFree()) return;
    const st = STYLES[p.style] || STYLES.BOXING, any = (a) => a[Math.floor(Math.random() * a.length)];
    if (!p.str || p.strI >= p.str.length) { p.str = Math.random() < 0.3 ? [any(st.finishers)] : any(st.strings); p.strI = 0; }
    const id = p.str[p.strI++], fin = p.str.length === 1, clip = animLibrary.getClip(id), n = clip.hits?.length || 1;
    p.combo++;
    p.cd = clip.duration * (clip.free || 0.74) + (p.strI >= p.str.length ? rr(0.3, 0.6) : 0.02);
    p.anim.playAction(id, {
      mesh: p.group, foe,
      onHit: (_c, i = 0) => applyHit(st.dmg * (fin ? 1.7 : 1) * (n > 1 ? 0.6 : 1) * rr(0.85, 1.2), (clip.hits?.[i] || clip).hitZone || (Math.random() < 0.2 ? "head" : "torso"), true, { id, clip, i }),
    });
  }

  revive(p) {
    p.dead = false; p.deadT = 0;
    if (p.ragdoll) { this.hooks.ragdolls?.release(p.ragdoll); p.ragdoll = null; }
    p.group.visible = true; p.marker.visible = true;
    p.group.rotation.set(0, p.heading, 0);
    p.anim.stopOverlays?.();
    p.anim.setBase("idle", 1);
  }

  // knockback slide + stagger: returns true while the person is stunned and must not act
  stunned(p, dt) {
    if (Math.abs(p.kx) + Math.abs(p.kz) > 0.15) {
      const g = p.group.position;
      this.move(p, g.x + p.kx, g.z + p.kz, Math.hypot(p.kx, p.kz), dt);
      const f = Math.exp(-5 * dt); p.kx *= f; p.kz *= f;
    }
    if (p.stagger > 0) {
      const reel = stumble(p.anim), g = p.group.position;
      if (reel) this.move(p, g.x + reel.x, g.z + reel.z, Math.hypot(reel.x, reel.z), dt);
      p.stagger -= dt; p.anim.setBase(reel ? "loco" : "idle", 1); p.anim.update(dt);
      return true;
    }
    return false;
  }

  startRoll(p) {
    if (p.rollT > 0 || p.jumpT > 0 || this.clock - (p.lastRoll || -9) < 3) return;
    p.lastRoll = this.clock;
    const side = Math.random() < 0.5 ? 1 : -1;
    const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
    p.rollT = 0.78; p.rollDX = -fz * side; p.rollDZ = fx * side;
    try { p.anim.playAction("combat_roll"); } catch { /* ignore */ }
  }

  // retaliation from the pedestrian / gangster being fought (they are not part of the player's world fight code)
  incoming(p, tgt, tp, d, dt) {
    if (tgt.kind !== "npc") return;
    const n = tgt.ref;
    p.hitT -= dt;
    if (p.hitT > 0) return;
    if (n.isArmed && d < 30 && d > 2.5) { p.hitT = rr(1.0, 1.8); if (Math.random() < 0.38) this.hitPerson(p, rr(5, 10), { x: p.group.position.x - tp.x, y: 0, z: p.group.position.z - tp.z }, "torso"); }
    else if (d <= 2.2) { p.hitT = rr(0.9, 1.5); if (Math.random() < 0.5) this.hitPerson(p, rr(3, 7), { x: 0, y: 0, z: 0 }, "torso"); }
  }

  // find a wall / car to hide behind that sits between me and the enemy
  findCoverSpot(p, tp) {
    const g = p.group.position;
    const cm = this.hooks.chunks;
    if (!cm) return null;
    const ex = tp.x - g.x, ez = tp.z - g.z, el = Math.hypot(ex, ez) || 1;
    const cars = this.hooks.carMeshes?.() || [];
    let best = null, bd = 1e9;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      for (const r of [3, 7]) {
        const probe = { x: g.x + Math.cos(a) * r, y: g.y, z: g.z + Math.sin(a) * r };
        const c = CoverSystem.findNearestCover(probe, cm, cars);
        if (!c) continue;
        // cover normal points wall -> open side; enemy must be on the far side of the wall (opposite the normal)
        const dot = (c.nx * ex + c.nz * ez) / el;
        if (dot > -0.25) continue;
        const dd = Math.hypot(c.x - g.x, c.z - g.z);
        if (dd < bd) { bd = dd; best = c; }
      }
    }
    return best;
  }

  animate(p, moving, running) {
    if (p.jumpT > 0) { p.anim.setBase("jump", 1); return; }
    if (p.cs === "inCover" && p.cover) { p.anim.setBase(p.cover.type === "low" ? "cover_low" : "cover_high", 1); return; }
    if (p.aiming && p.gun) p.anim.setBase(moving ? (running ? "run" : "walk") : "idle", 1);
    else p.anim.setBase(running ? "run" : moving ? "walk" : p.side === "rival" && p.state === "guard" ? "idle_guard" : "idle", 1);
  }

  fire(p, tpos, applyHit) {
    const w = GUNS[p.weapon] || GUNS.fists;
    p.cd = w.rate * rr(0.85, 1.3);
    const g = p.group.position;
    if (p.weapon === "fists") { this.martial(p, applyHit); return; }
    p.flashT = 0.07;
    if (p.flash) p.flash.visible = true;
    this.hooks.burst?.(g.x - Math.sin(p.heading) * 0.7, g.y + 1.3, g.z - Math.cos(p.heading) * 0.7, 3);
    const d = Math.hypot(tpos.x - g.x, tpos.z - g.z);
    const acc = w.acc * (1 - Math.min(0.7, d / (w.range * 1.4))) * (p.side === "rival" ? 0.7 : 1);
    if (Math.random() < acc) applyHit(w.dmg * rr(0.8, 1.2), Math.random() < 0.12 ? "head" : "torso", false);
  }

  hitTarget(p, tgt, dmg, zone, melee, move = null) {
    const tp = this.targetPos(tgt);
    const g = p.group.position;
    if (melee && Math.hypot(tp.x - g.x, tp.z - g.z) > 3.1) return; // he stepped out of it
    const dir = new THREE.Vector3(tp.x - g.x, 0.1, tp.z - g.z).normalize();
    if (tgt.kind === "npc") {
      const n = tgt.ref;
      const was = n.hp > 0;
      this.hooks.npcs.markPlayerHit(n);
      this.hooks.npcs.damageNPC(n, dmg, dir, melee ? 8 : 9, this.hooks.pickups, zone, null, 0.24, melee, { sourceType: melee ? "melee" : "bullet", hold: melee });
      if (was && n.hp <= 0) {
        p.kills++;
        const G = useGang.getState();
        useGang.setState({ rep: G.rep + 1 });
        if ((p.order || this.order) === "KILL") this.hooks.crime?.(tp, 40, "kill");
      }
    } else if (tgt.kind === "player") {
      this.hooks.damagePlayer?.(Math.round(dmg), melee ? undefined : { dir, zone },
        move ? meleeContact(g, tp, move.id, move.clip, move.i) : undefined);
    } else {
      const last = move && move.i >= (move.clip.hits?.length || 1) - 1;
      this.hitPerson(tgt.ref, dmg, dir, zone, melee, move && { moveId: move.id, launch: last && move.clip.knockdown, followThrough: !last });
      if (tgt.ref.dead && p.side === "crew") p.kills++;
    }
  }

  // ------------------------------------------------------------------ crew AI
  updateCrew(p, dt, pp, playerFoot) {
    if (p.inCar) return;
    const g = p.group.position;
    if (p.vault) {
      if (!p.dead && stepVault(p, g, dt, p.group)) { p.anim.update(dt); return; }
      p.vault = null;
    }
    if (p.dead) {
      p.deadT += dt;
      if (!p.ragdoll) p.anim.update(dt);
      if (p.deadT > 25) { this.revive(p); p.hp = p.maxHp * 0.6; this.hooks.toast?.(`${p.name} IS BACK ON HIS FEET`); }
      return;
    }
    if (p.hurt > 0) p.hurt -= dt;
    p.cd -= dt;
    p.scanT -= dt;
    if (this.stunned(p, dt)) return;
    p.hp = Math.min(p.maxHp, p.hp + dt * (this.immunity === "GOOD" ? 2.2 : this.immunity === "IMMORTAL" ? 8 : 0.8) * (p.cs === "inCover" ? 2.5 : 1));
    const dPlayer = Math.hypot(pp.x - g.x, pp.z - g.z);
    const ord = p.order || this.order;
    const post = p.guard || this.guardPoint;

    // too far -> catch up (unless holding / guarding / on a raid)
    if (dPlayer > 70 && (ord === "FOLLOW" || ord === "STEAL" || ord === "KILL")) {
      const a = Math.random() * Math.PI * 2;
      g.x = pp.x + Math.cos(a) * 6; g.z = pp.z + Math.sin(a) * 6; g.y = surfaceY(g.x, g.z, pp.y || 0);
      p.target = null; p.task = null;
    }

    if (p.scanT <= 0) {
      p.scanT = 0.45 + Math.random() * 0.25;
      p.target = this.findTarget(p, pp);
      if (!p.target && !p.task && (ord === "STEAL") && p.taskCd <= 0) p.task = this.pickSteal(p);
      if (p.taskCd > 0) p.taskCd -= 0.5;
      if (!p.target && (ord === "RAID") && !p.task) {
        let bt = null, bd = 1e12;
        for (const t of this.turfs) if (t.owner === "rival") { const d = (t.x - g.x) ** 2 + (t.z - g.z) ** 2; if (d < bd) { bd = d; bt = t; } }
        if (bt) p.task = { type: "raid", x: bt.x, z: bt.z };
      }
    }

    // the crew goes wherever the boss goes: up walls, over roofs
    if (playerFoot && !p.perch && (ord === "FOLLOW" || ord === "KILL") && canClimb(p, true)) {
      const to = p.target && !p.target.ref?.dead ? this.targetPos(p.target) : pp;
      if (stepClimber(p, g, p.group, to, this.hooks.chunks, dt, p.anim, p.gun)) { p.anim.update(dt); return; }
    }

    let moving = false, running = false, aiming = false;
    const w = GUNS[p.weapon] || GUNS.fists;

    if (p.rollT > 0) {
      p.rollT -= dt;
      this.move(p, g.x + p.rollDX * 3, g.z + p.rollDZ * 3, 4.9, dt);
      moving = true; running = true;
    } else if (p.target) {
      const t = p.target;
      const dead = (t.kind === "npc" && (t.ref.hp <= 0 || !this.hooks.npcs.isUsable(t.ref))) || (t.kind === "rival" && t.ref.dead);
      if (dead) { p.target = null; p.cs = "none"; }
      else {
        const tp = this.targetPos(t);
        const d = Math.hypot(tp.x - g.x, tp.z - g.z);
        const gunner = p.weapon !== "fists";
        const melee = !gunner || d < 2.4;
        this.incoming(p, t, tp, d, dt);
        // badly hurt -> pull back towards the boss and recover
        if (!p.retreat && p.hp < p.maxHp * 0.28 && this.immunity !== "IMMORTAL") p.retreat = true;
        if (p.retreat && p.hp > p.maxHp * 0.55) p.retreat = false;
        const leashOk = ord === "HOLD" ? false : ord === "GUARD" && post ? Math.hypot(g.x - post.x, g.z - post.z) < 16 : true;

        if (p.retreat && ord !== "HOLD") {
          p.cs = "none";
          this.move(p, pp.x, pp.z, 6.4, dt); this.face(p, pp.x, pp.z, dt);
          moving = true; running = true;
        } else if (gunner && !melee && p.cs === "toCover" && p.cover) {
          // sprint to the cover spot
          const dc = this.move(p, p.cover.x, p.cover.z, 6.4, dt);
          this.face(p, p.cover.x, p.cover.z, dt);
          moving = dc > 0.5; running = true;
          p.csT -= dt;
          if (dc < 0.6 || p.csT <= 0) { p.cs = "inCover"; p.csT = rr(1.3, 2.6); }
        } else if (gunner && !melee && p.cs === "inCover" && p.cover) {
          // crouch behind it, back to the wall; then lean out and shoot
          p.group.rotation.y = p.heading = Math.atan2(-p.cover.nx, -p.cover.nz);
          p.csT -= dt;
          if (p.csT <= 0) { p.cs = "peek"; p.csT = rr(1.0, 1.8); p.burst = 0; }
        } else {
          if (p.cs === "peek" || p.cs === "inCover" || p.cs === "toCover") { /* leaving cover */ }
          this.face(p, tp.x, tp.z, dt);
          const ideal = melee ? 1.3 : Math.min(w.range * 0.55, 14);
          if (d > (melee ? 1.5 : ideal + 1.5) && (leashOk || (melee && d < 3))) {
            // each member approaches from a different angle (flanking) instead of one clump
            let gx = tp.x, gz = tp.z;
            if (!melee && d > 8) {
              const ang = Math.atan2(g.z - tp.z, g.x - tp.x) + (p.flank = p.flank || ((p.slot % 3) - 1) * 0.75);
              gx = tp.x + Math.cos(ang) * ideal; gz = tp.z + Math.sin(ang) * ideal;
            }
            const before = Math.hypot(g.x - gx, g.z - gz);
            this.move(p, gx, gz, d > 16 ? 6.2 : 3.4, dt);
            const after = Math.hypot(g.x - gx, g.z - gz);
            // blocked by a low obstacle -> hop over it
            if (before - after < 0.25 * 3.4 * dt && p.jumpT <= 0) { p.blockedT += dt; if (p.blockedT > 0.35) { p.jumpT = 0.65; p.blockedT = 0; } } else p.blockedT = 0;
            moving = true; running = d > 16;
            if (running && p.jumpT <= 0 && Math.random() < dt * 0.25) p.jumpT = 0.65; // parkour hop while charging
          } else if (gunner && !melee && d < 4 && ord !== "HOLD") { this.move(p, g.x - (tp.x - g.x), g.z - (tp.z - g.z), 2.4, dt); moving = true; }
          aiming = gunner && !melee && d < w.range;
          if (p.cd <= 0 && d <= (melee ? (gunner ? 2.4 : w.range) : w.range * 0.95)) {
            if (melee) p.anim.foe = t.ref?.rig || null;
            if (melee) this.martial(p, (dmg, zone, m, move) => this.hitTarget(p, t, dmg, zone, m, move), tp);
            else {
              this.fire(p, tp, (dmg, zone, m, move) => this.hitTarget(p, t, dmg, zone, m, move));
              p.burst++;
              if (p.cs === "peek") { p.csT -= 0.3; if (p.csT <= 0 || p.burst >= 3) { p.cs = "none"; p.csT = 0; } }
            }
          }
          // decide to take cover: after a burst, or when hurt; not for melee / HOLD
          p.coverScan -= dt;
          if (gunner && !melee && p.cs === "none" && p.coverScan <= 0 && d > 7) {
            p.coverScan = rr(1.6, 3.2);
            if (p.burst >= 3 || p.hurt > 0 || p.hp < p.maxHp * 0.6) {
              const c = this.findCoverSpot(p, tp);
              if (c) { p.cover = c; p.cs = "toCover"; p.csT = 4; p.burst = 0; }
            }
          }
          if (p.cs === "peek" && p.csT <= 0) p.cs = "none";
          // under fire in the open: dive / jump out of the way now and then
          if (p.hurt > 0 && p.rollT <= 0 && p.jumpT <= 0 && Math.random() < dt * 0.35) { if (Math.random() < 0.5) this.startRoll(p); else p.jumpT = 0.65; }
        }
      }
    } else if (p.task) {
      const k = p.task;
      if (k.type === "steal" || k.type === "mug") {
        const n = k.npc;
        if (!n || !this.hooks.npcs.isUsable(n) || n.hp <= 0) p.task = null;
        else {
          const tp = n.mesh.position;
          const d = Math.hypot(tp.x - g.x, tp.z - g.z);
          this.face(p, tp.x, tp.z, dt);
          if (d > 1.6) { this.move(p, tp.x, tp.z, 5.2, dt); moving = true; running = true; }
          else if (p.cd <= 0) {
            p.cd = 1.0; p.anim.playAction("punch_cross");
            const cash = Math.round(rr(60, 240));
            this.hooks.npcs.markPlayerHit(n);
            this.hooks.npcs.damageNPC(n, 8, new THREE.Vector3(tp.x - g.x, 0.1, tp.z - g.z).normalize(), 6, this.hooks.pickups, "torso", null, 0.2, true, { sourceType: "melee" });
            useBiz.getState().addCash(cash);
            this.hooks.toast?.(`${p.name} MUGGED A PEDESTRIAN: +$${cash}`);
            this.hooks.crime?.(tp, 16, "kill");
            p.task = null; p.taskCd = 8;
          }
        }
      } else if (k.type === "shop") {
        const d = Math.hypot(k.x - g.x, k.z - g.z);
        this.face(p, k.x, k.z, dt);
        if (d > 2.2) { this.move(p, k.x, k.z, 5.2, dt); moving = true; running = true; }
        else {
          p.taskT += dt; p.anim.setBase("idle", 1);
          if (p.taskT > 4) {
            const cash = Math.round(rr(300, 900));
            useBiz.getState().addCash(cash);
            this.hooks.toast?.(`${p.name} ROBBED ${k.name}: +$${cash}`);
            this.hooks.crime?.({ x: k.x, y: 0, z: k.z }, 30, "kill");
            p.task = null; p.taskT = 0; p.taskCd = 25;
          }
        }
      } else if (k.type === "raid") {
        const d = this.move(p, k.x, k.z, 4.6, dt);
        this.face(p, k.x, k.z, dt);
        moving = d > 6; running = d > 30;
        aiming = false;
        if (d < 8) p.task = null;
      }
    } else {
      // follow / hold / guard
      let tx, tz, hold = false;
      if ((ord === "HOLD" || ord === "GUARD") && post) {
        const a = (p.slot / Math.max(1, this.crew.length)) * Math.PI * 2;
        const rad = ord === "GUARD" ? 8 : 2.5;
        tx = post.x + Math.cos(a) * rad; tz = post.z + Math.sin(a) * rad; hold = true;
      } else {
        const a = (p.slot / Math.max(1, this.crew.length)) * Math.PI * 2 + 0.6;
        const rad = 2.6 + (p.slot % 2) * 1.4;
        tx = pp.x + Math.cos(a) * rad; tz = pp.z + Math.sin(a) * rad;
      }
      const d = Math.hypot(tx - g.x, tz - g.z);
      if (d > (hold ? 1.2 : 1.8)) {
        const sp = d > 14 ? 6.4 : d > 5 ? 4.4 : 2.2;
        this.move(p, tx, tz, sp, dt);
        this.face(p, tx, tz, dt);
        moving = true; running = sp > 6;
      } else if (hold) {
        // on guard duty they face OUTWARD from the post, scanning; on hold they just wait
        const out = post ? Math.atan2(g.x - post.x, g.z - post.z) : 0;
        this.face(p, g.x + Math.sin(out + (ord === "GUARD" ? Math.sin(this.clock * 0.6 + p.slot) * 0.8 : 0)), g.z + Math.cos(out + (ord === "GUARD" ? Math.sin(this.clock * 0.6 + p.slot) * 0.8 : 0)), dt);
      }
      else this.face(p, pp.x, pp.z, dt);
    }

    // keep the crew spread out (no clumping) - they push each other apart
    for (const o of this.crew) {
      if (o === p || o.dead || o.inCar) continue;
      const dx = g.x - o.group.position.x, dz = g.z - o.group.position.z;
      const dd = Math.hypot(dx, dz);
      if (dd < 1.5 && dd > 0.01) { g.x += (dx / dd) * (1.5 - dd) * Math.min(1, dt * 4); g.z += (dz / dd) * (1.5 - dd) * Math.min(1, dt * 4); }
    }
    if (p.jumpT > 0) { p.jumpT -= dt; g.y += Math.sin((1 - Math.max(0, p.jumpT) / 0.65) * Math.PI) * 1.1; }
    if (p.cs === "inCover" && !p.target) p.cs = "none";
    if (!p.target && p.cs !== "none") p.cs = "none";

    p.aiming = aiming && p.cs !== "inCover";
    this.animate(p, moving, running);
    p.anim.update(dt);
    if (p.aiming && p.gun) {
      p.rig.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05);
      p.rig.rElbow.rotation.x = 0.2;
    }
    if (p.gun) p.gun.visible = p.weapon !== "fists" && p.cs !== "inCover" && (p.aiming || p.flashT > 0 || p.target != null);
    if (p.flashT > 0) { p.flashT -= dt; if (p.flashT <= 0 && p.flash) p.flash.visible = false; }
  }

  pickSteal(p) {
    const g = p.group.position;
    // rob a nearby shop half the time, otherwise mug a pedestrian
    const biz = this.hooks.biz;
    if (biz && Math.random() < 0.5) {
      let best = null, bd = 150 * 150;
      for (const m of biz.markers || []) {
        if (!["shop", "bank", "gunshop"].includes(m.kind)) continue;
        if (biz.state(m.id)?.owner === "player") continue;
        const d = (m.x - g.x) ** 2 + (m.z - g.z) ** 2;
        if (d < bd) { bd = d; best = m; }
      }
      if (best) return { type: "shop", x: best.x, z: best.z, name: best.name };
    }
    const npcs = this.hooks.npcs;
    let best = null, bd = 60 * 60;
    for (const n of npcs.npcs) {
      if (!npcs.isUsable(n) || !n.mesh.visible || n.gang || n.reinf) continue;
      const d = (n.mesh.position.x - g.x) ** 2 + (n.mesh.position.z - g.z) ** 2;
      if (d < bd) { bd = d; best = n; }
    }
    return best ? { type: "steal", npc: best } : null;
  }

  // ------------------------------------------------------------------ rival AI
  updateRival(p, dt, pp, playerFoot) {
    const g = p.group.position;
    if (p.vault) {
      if (!p.dead && stepVault(p, g, dt, p.group)) { p.anim.update(dt); return; }
      p.vault = null;
    }
    if (p.dead) {
      p.deadT += dt;
      if (!p.ragdoll) p.anim.update(dt);
      if (p.deadT > 24) {
        this.scene.remove(p.group);
        p.active = false;
        const i = this.rivals.indexOf(p); if (i >= 0) this.rivals.splice(i, 1);
        const j = this.raiders.indexOf(p); if (j >= 0) this.raiders.splice(j, 1);
        if (p.raid && !this.raiders.some((r) => r.raidTurf === p.raidTurf && !r.dead)) {
          p.raidTurf.raidLive = false;
          useBiz.getState().addCash(1200);
          useGang.setState({ rep: useGang.getState().rep + 5 });
          this.hooks.toast?.("RAID REPELLED! +$1200");
        }
      }
      return;
    }
    if (p.hurt > 0) p.hurt -= dt;
    if (this.stunned(p, dt)) return;
    p.cd -= dt;
    p.scanT -= dt;
    if (p.alert > 0) p.alert -= dt;
    const t = p.turf;
    const dPlayer = Math.hypot(pp.x - g.x, pp.z - g.z);
    if (p.state === "guard" && !p.raid) {
      if (dPlayer < 24 || p.alert > 0 || t?.alert > 0 || this.crew.some((c) => !c.dead && !c.inCar && Math.hypot(c.group.position.x - g.x, c.group.position.z - g.z) < 24)) { p.state = "fight"; if (t) t.alert = Math.max(t.alert, 25); p.alert = 25; }
    }
    if (t && t.alert > 0) t.alert -= dt / Math.max(1, t.defenders.length);
    if (p.state === "fight" && p.alert <= 0 && !p.raid) p.state = "guard";

    if (p.state === "fight" && playerFoot && !p.perch && p.target?.kind === "player" && canClimb(p) && stepClimber(p, g, p.group, pp, this.hooks.chunks, dt, p.anim, p.gun)) { p.anim.update(dt); return; }

    let moving = false, running = false, aiming = false;
    const w = GUNS[p.weapon] || GUNS.fists;
    if (p.state === "guard") {
      p.patrolT -= dt;
      if (p.patrolT <= 0) { p.patrolT = rr(3, 7); p.wx = p.home.x + rr(-5, 5); p.wz = p.home.z + rr(-5, 5); }
      const d = Math.hypot(p.wx - g.x, p.wz - g.z);
      if (d > 0.8 && !p.perch) { this.move(p, p.wx, p.wz, 1.5, dt); this.face(p, p.wx, p.wz, dt); moving = true; }
    } else {
      if (p.scanT <= 0) {
        p.scanT = 0.4;
        // nearest enemy: the player (on foot or in a car) or any crew member
        let best = null, bd = (p.raid ? 120 : 48) ** 2;
        const dp = dPlayer * dPlayer;
        if (dp < bd) { bd = dp; best = { kind: "player" }; }
        for (const c of this.crew) {
          if (c.dead || c.inCar) continue;
          const d = (c.group.position.x - g.x) ** 2 + (c.group.position.z - g.z) ** 2;
          if (d < bd) { bd = d; best = { kind: "crew", ref: c }; }
        }
        p.target = best;
      }
      const tgt = p.target;
      if (tgt && !(tgt.kind === "crew" && tgt.ref.dead)) {
        const tp = tgt.kind === "player" ? pp : tgt.ref.group.position;
        const d = Math.hypot(tp.x - g.x, tp.z - g.z);
        this.face(p, tp.x, tp.z, dt);
        const ideal = p.weapon === "shotgun" ? 8 : 15;
        if (p.perch && !perchHolds(p, g.x, g.z)) { p.perch = false; g.y = surfaceY(g.x, g.z, g.y); } // roof gone / shoved off
        const perched = p.perch && Math.abs(g.y - p.perchY) < 1.5; // rooftop gunmen hold their position
        if (perched) { /* stay put */ }
        else if (d > ideal + 2) { this.move(p, tp.x, tp.z, d > 22 ? 5.4 : 3.0, dt); moving = true; running = d > 22; }
        else if (d < ideal - 5) { this.move(p, g.x - (tp.x - g.x), g.z - (tp.z - g.z), 2.2, dt); moving = true; }
        aiming = d < w.range;
        // at most 3 rivals shoot at the player at once (cinematic, not a bullet hose)
        const wantsToShoot = p.cd <= 0 && d <= w.range * 0.9;
        if (wantsToShoot) {
          if (tgt.kind === "player") {
            if (this.rivalShooters < 3) { this.rivalShooters++; this.fire(p, tp, (dmg, zone, melee, move) => this.hitTarget(p, tgt, Math.min(dmg, 9), zone, melee, move)); }
            else p.cd = 0.5;
          } else this.fire(p, tp, (dmg, zone, melee, move) => this.hitTarget(p, tgt, dmg, zone, melee, move));
        }
      }
    }
    p.aiming = aiming;
    this.animate(p, moving, running);
    p.anim.update(dt);
    if (p.aiming && p.gun) {
      p.rig.rightArm.rotation.set(Math.PI / 2 - 0.1, 0.28, 0.05);
      p.rig.rElbow.rotation.x = 0.2;
    }
    if (p.gun) p.gun.visible = p.weapon !== "fists" && (p.aiming || p.flashT > 0 || p.state === "fight");
    if (p.flashT > 0) { p.flashT -= dt; if (p.flashT <= 0 && p.flash) p.flash.visible = false; }
  }

  // ------------------------------------------------------------------ convoy
  playerCar() { return this.hooks.car; }

  seatsFor(type) {
    if (type === "bike" || type === "heli" || type === "plane") return [];
    if (this.playerCar()?.real && passengerSeat(type, 0)) return [0, 1, 2].map((i) => passengerSeat(type, i)).filter(Boolean);
    const all = [
      { x: 0.45, z: 0.4 },    // front passenger
      { x: -0.45, z: -0.45 }, // rear left
      { x: 0.45, z: -0.45 },  // rear right
    ];
    return type === "sports" || type === "monster" ? all.slice(0, 1) : all;
  }

  // put the crew into the cars: first into my own car (PASSENGER), the rest into their own convoy cars
  startConvoy() {
    const car = this.playerCar();
    if (!car || car.isAirVehicle?.() || this.ride === "STAY") return;
    const riders = this.crew.filter((m) => !m.dead && !m.inCar && (m.order || this.order) === "FOLLOW");
    if (!riders.length) return;
    for (const c of this.cars) this.scene.remove(c.mesh);
    this.cars.length = 0;
    let rest = riders;
    if (this.ride === "PASSENGER") {
      const seats = this.seatsFor(car.vehicleType);
      const take = riders.slice(0, seats.length);
      take.forEach((m, i) => { m.inCar = "player"; m.seat = seats[i]; m.target = null; m.task = null; m.aiming = false; if (m.gun) m.gun.visible = false; this.passengers.push(m); });
      rest = riders.slice(seats.length);
    }
    const cp = car.mesh.position;
    const fwd = { x: -Math.sin(car.heading), z: -Math.cos(car.heading) };
    const nCars = Math.min(3, Math.ceil(rest.length / 3));
    for (let k = 0; k < nCars; k++) {
      const type = ["suv", "sedan", "sports"][k % 3];
      const mesh = VehicleFactory.createVehicle(type, k % 2 ? 0x0e7490 : 0x111827, { sharedLights: false });
      mesh.rotation.order = "YXZ";
      const gap = 9 * (k + 1);
      mesh.position.set(cp.x - fwd.x * gap, cp.y, cp.z - fwd.z * gap);
      mesh.rotation.y = car.heading;
      this.scene.add(mesh);
      this.cars.push({ mesh, k, riders: [], mode: "follow", speed: 0, heading: car.heading, parkT: 0 });
    }
    rest.forEach((m, i) => {
      const c = this.cars[i % nCars];
      c.riders.push(m);
      m.inCar = c; m.group.visible = false; m.target = null; m.task = null;
    });
    this.trail.length = 0;
    const np = this.passengers.length;
    this.hooks.toast?.(`${np ? np + " IN MY CAR" : ""}${np && rest.length ? " + " : ""}${rest.length ? rest.length + " IN " + nCars + " CAR" + (nCars > 1 ? "S" : "") : ""} - CREW IS WITH ME`);
  }

  releaseRiders() {
    const pp = this.hooks.getPos();
    this.dropPassengers(true);
    for (const c of this.cars) { this.scene.remove(c.mesh); for (const r of c.riders) { r.inCar = null; r.group.visible = true; r.group.position.set(pp.x + rr(-3, 3), pp.y, pp.z + rr(-3, 3)); } }
    this.cars.length = 0;
  }

  // passengers step out next to my car
  dropPassengers() {
    const car = this.playerCar();
    const cp = car.mesh.position;
    const side = { x: Math.cos(car.heading), z: -Math.sin(car.heading) };
    this.passengers.forEach((m, i) => {
      m.inCar = null; m.seat = null;
      m.group.scale.setScalar(1);
      m.group.visible = true;
      const o = (i % 2 ? -1 : 1) * (2.4 + i * 0.5);
      m.group.position.set(cp.x + side.x * o, cp.y, cp.z + side.z * o);
      m.group.position.y = surfaceY(m.group.position.x, m.group.position.z, cp.y);
      m.heading = car.heading;
      m.anim.setBase("idle", 1);
      this.pushOutOfWalls(m);
    });
    this.passengers.length = 0;
  }

  updatePassengers(car) {
    const spec = { x: 0, y: 0.6, z: 0, s: 0.8 };
    const t = car.vehicleType;
    spec.y = t === "sports" ? 0.46 : t === "suv" || t === "monster" ? 0.72 : 0.6;
    spec.s = t === "sports" ? 0.7 : t === "suv" || t === "monster" ? 0.84 : 0.8;
    const v = this._pv || (this._pv = new THREE.Vector3());
    const body = car.real && car.modelRoot?.userData.bodyGroup;
    if (body) body.updateWorldMatrix(true, false);
    for (const m of this.passengers) {
      if (body && m.seat.s) { // a modelled cabin: on the seat cushion, riding on the springs with it
        const s = m.seat;
        m.group.visible = true;
        m.group.position.set(s.x, s.y - 0.46 * s.s, s.z).applyMatrix4(body.matrixWorld);
        body.getWorldQuaternion(m.group.quaternion);
        m.group.scale.setScalar(s.s);
        m.marker.visible = false;
        applyPassengerPose(m.rig, s.lean);
        continue;
      }
      v.set(m.seat.x, spec.y - 0.46 * spec.s, m.seat.z).applyQuaternion(car.mesh.quaternion).add(car.mesh.position);
      m.group.visible = true;
      m.group.position.copy(v);
      m.group.quaternion.copy(car.mesh.quaternion);
      m.group.scale.setScalar(spec.s);
      m.marker.visible = false;
      applySeatPose(m.rig, 0, 0);
      m.rig.rightArm.rotation.set(0.8, 0.1, 0.12); // hands on lap, relaxed
    }
  }

  trailPoint(dist) {
    // point on the breadcrumb trail `dist` metres behind the head (head = last pushed point)
    const tr = this.trail;
    if (!tr.length) return null;
    let acc = 0;
    for (let i = tr.length - 1; i > 0; i--) {
      const a = tr[i], b = tr[i - 1];
      const seg = Math.hypot(a.x - b.x, a.z - b.z);
      if (acc + seg >= dist) { const f = (dist - acc) / (seg || 1); return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }; }
      acc += seg;
    }
    return { x: tr[0].x, z: tr[0].z };
  }

  updateConvoy(dt, pp, mode) {
    const car = this.playerCar();
    if (mode === "car" && car) {
      const cp = car.mesh.position;
      const last = this.trail[this.trail.length - 1];
      if (!last || Math.hypot(cp.x - last.x, cp.z - last.z) > 1.5) {
        this.trail.push({ x: cp.x, z: cp.z });
        if (this.trail.length > 700) this.trail.splice(0, 100);
      }
    }
    for (const c of this.cars) {
      const gap = 9 * (c.k + 1);
      const tp = this.trailPoint(gap);
      const m = c.mesh;
      if (c.mode === "follow" && tp) {
        const dx = tp.x - m.position.x, dz = tp.z - m.position.z;
        const d = Math.hypot(dx, dz);
        const sp = Math.min(46, d * 3.2);
        if (d > 0.4) {
          const want = Math.atan2(-dx, -dz);
          const diff = Math.atan2(Math.sin(want - c.heading), Math.cos(want - c.heading));
          c.heading += diff * (1 - Math.exp(-6 * dt));
          m.position.x += (dx / d) * sp * dt;
          m.position.z += (dz / d) * sp * dt;
        }
        c.speed = sp;
        m.rotation.y = c.heading;
        m.position.y = surfaceY(m.position.x, m.position.z, m.position.y);
        if (mode === "foot" && c.speed < 2.6) { c.parkT += dt; if (c.parkT > 0.6) this.unload(c); } else c.parkT = 0;
      } else if (c.mode === "park") {
        c.ttl -= dt;
        if (c.ttl <= 0 || Math.hypot(m.position.x - pp.x, m.position.z - pp.z) > 160) {
          this.scene.remove(m);
          c.dead = true;
        }
      }
    }
    if (this.cars.some((c) => c.dead)) this.cars = this.cars.filter((c) => !c.dead);
  }

  unload(c) {
    c.mode = "park"; c.ttl = 40;
    const m = c.mesh.position;
    const side = { x: Math.cos(c.heading), z: -Math.sin(c.heading) };
    c.riders.forEach((r, i) => {
      r.inCar = null; r.group.visible = true;
      const o = (i % 2 ? 1 : -1) * (2.3 + i * 0.4);
      r.group.position.set(m.x + side.x * o, m.y, m.z + side.z * o);
      r.group.position.y = surfaceY(r.group.position.x, r.group.position.z, m.y);
      this.pushOutOfWalls(r);
    });
    c.riders = [];
  }

  // ------------------------------------------------------------------ main loop
  update(dt, pp) {
    this.clock += dt;
    if (this.clock > (this.postAt || 0)) { this.postAt = this.clock + 1.5; for (const t of this.turfs) for (const [a, b] of t.posts || []) a.visible = b.visible = !this.hooks.chunks?.roomAt(a.position.x, a.position.z); for (const t of this.turfs) this.placeFlag(t, pp); } // no border poles inside houses
    this.recruitCd = Math.max(0, this.recruitCd - dt);
    this.hurtT = Math.max(0, (this.hurtT || 0) - dt);
    this.rivalShooters = 0;
    const mode = this.hooks.getMode();
    const playerFoot = mode === "foot";

    // convoy transitions
    if (mode === "car" && this.prevMode !== "car") this.startConvoy();
    if (mode !== "car" && this.prevMode === "car" && this.passengers.length) this.dropPassengers();
    if (mode === "car" && this.passengers.length && this.playerCar()) this.updatePassengers(this.playerCar());
    this.prevMode = mode;

    // crew rider safety: if convoy got disabled/cars vanished release riders
    for (const m of this.crew) if (m.inCar && m.inCar !== "player" && !this.cars.includes(m.inCar)) { m.inCar = null; m.group.visible = true; m.group.position.set(pp.x + 2, pp.y, pp.z + 2); }

    // rival turfs: spawn/despawn defenders by distance
    for (const t of this.turfs) {
      const d = Math.hypot(t.x - pp.x, t.z - pp.z);
      t.group.visible = d < 420;
      if (t.rival && t.owner === "rival") {
        if (!t.spawned && d < 150) this.spawnDefenders(t);
        else if (t.spawned && d > 300) this.despawnDefenders(t);
      }
      if (t.flag) t.flag.rotation.y = Math.sin(this.clock * 1.6 + t.x) * 0.25;
    }

    for (const m of this.crew) this.updateCrew(m, dt, pp, playerFoot);
    for (let i = this.rivals.length - 1; i >= 0; i--) this.updateRival(this.rivals[i], dt, pp, playerFoot);
    this.updateConvoy(dt, pp, mode);

    // income + raids on your turf
    this.incomeT -= dt;
    if (this.incomeT <= 0) {
      this.incomeT = 60;
      let sum = 0;
      for (const t of this.turfs) if (t.owner === "player") sum += 150 + (t.rival ? 100 : 0);
      if (sum > 0) { useBiz.getState().addCash(sum); useBiz.getState().persist(); this.hooks.toast?.(`TURF INCOME +$${sum}`); }
    }
    this.raidT -= dt;
    if (this.raidT <= 0) {
      this.raidT = rr(190, 280);
      const mine = this.turfs.filter((t) => t.owner === "player" && Math.hypot(t.x - pp.x, t.z - pp.z) < 220 && !t.raidLive);
      if (mine.length && this.raiders.length === 0) this.spawnRaid(mine[Math.floor(Math.random() * mine.length)]);
    }

    // rival + crew shootable list for the weapon / melee systems
    this.targets.length = 0;
    for (const r of this.rivals) if (!r.dead && r.active) this.targets.push(r);

    // recruit prompt
    this.prompt = "";
    if (playerFoot && this.crew.length < MAX_CREW) {
      const n = this.nearestRecruit();
      if (n) this.prompt = `[K] Recruit pedestrian ($250)  |  [U] Crew menu`;
    }

    this.snapT -= dt;
    if (this.snapT <= 0) { this.snapT = 0.6; this.pushSnapshot(pp); }
  }

  playerHurt() { this.hurtT = 8; }

  pushSnapshot(pp) {
    const p = pp || this.hooks.getPos();
    useGang.getState().snapshot({
      members: this.crew.map((m) => ({ id: m.name, name: m.name, weapon: m.weapon, hp: Math.round(m.hp), maxHp: m.maxHp, dead: m.dead, style: m.style, cover: m.cs, order: m.order || this.order, state: m.inCar ? (m.inCar === "player" ? "IN MY CAR" : "IN CONVOY") : m.task ? m.task.type.toUpperCase() : m.target ? "FIGHTING" : this.order })),
      turfs: this.turfs.map((t) => ({ id: t.id, name: t.name, owner: t.owner, gang: t.gang, dist: Math.round(Math.hypot(t.x - p.x, t.z - p.z)), defenders: t.defenders.filter((d) => !d.dead).length, x: t.x, z: t.z })),
      order: this.order,
      convoy: this.ride !== "STAY",
      ride: this.ride,
      passive: this.passive,
      immunity: this.immunity,
    });
  }
}
