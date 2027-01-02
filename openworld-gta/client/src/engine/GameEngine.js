import { canGuard, duckAvoids, incomingHigh, receiveBlow, reelFrom, shrugsOff, giveArmour, countStagger } from "./MeleeBalance";
import { Navigation } from "../world/Navigation";
import { TrialGate } from "../world/TrialGate";
import { nearbyCounter, orderAt } from "../world/StreetRoutine";
import { BusinessSystem } from "../world/BusinessSystem";
import { GangSystem } from "../world/GangSystem";
import { Birds } from "../world/Birds";
import { Animals } from "../world/Animals";
import { executeMonster, canExecute } from "../world/MonsterBrain";
import * as THREE from "three";
import { FarShadow } from "./ShaderPatch.js"; // must come before anything that compiles a material
import { RigidBatcher, updateSceneMatrices } from "./RigidBatcher";
import { HumanBatch } from "./HumanBatch";
import { BloodFX } from "../entities/BloodFX";
import { BulletHoles } from "../entities/BulletHoles";
import { VehicleStrikes } from "../world/VehicleStrikes";
import { useGameStore } from "../entities/store/useGameStore";
import { beginCull, cullGroups, endCull, showGroups } from "./DrawCull";
import { ChunkManager } from "../world/ChunkManager";
import { InputManager } from "./InputManager";
import { Car } from "../entities/Car";
import { NetworkManager } from "../network/NetworkManager";
import { useOnline } from "../entities/store/useOnline";
import { Player } from "../entities/Player";
import { FPViewModel } from "../entities/FPViewModel";
import { DayNightCycle } from "../world/DayNightCycle";
import { TrafficManager } from "../world/TrafficManager";
import { MissionSystem } from "../missions/MissionSystem";
import { MissionEditor } from "../missions/MissionEditor";
import { combos } from "../animation/Combos";
import { ParkedCars } from "../world/ParkedCars";
import { MetroTrains } from "../world/Metro";
import { AirTraffic } from "../world/AirTraffic";
import { NPCManager } from "../world/NPCManager";
import { SkidMarkManager } from "../world/SkidMarkManager";
import { WeaponSystem } from "../entities/WeaponSystem";
import { PoliceManager } from "../world/PoliceManager";
import { RagdollSystem } from "../physics/RagdollSystem";
import { PickupManager } from "../world/PickupManager";
import { StudioGizmo } from "../animation/StudioGizmo";
import { CharacterFactory } from "../entities/CharacterFactory";
import { AnimationController, createEmptyPose } from "../animation/AnimationController";
import { applyBikePose, applySeatPose, seatSpec, REAL_RIDE, REAL_SEAT } from "../entities/SeatPose";
import { animLibrary } from "../animation/AnimationClips";
import { Duo, closeGrips } from "../animation/Duo";
import { updateCarEntry, updateCarExit, startCarExit, hasDoor, updateBikeEntry, startBikeExit, updateBikeExit } from "./VehicleEntry";
import { WeatherSystem } from "../world/WeatherSystem";
import { CheatManager } from "./CheatManager";
import { VehicleFX, VehicleFactory } from "../entities/VehicleFactory";
import { registerSeats, dentFrom, vehicleOf } from "../entities/RealVehicle";
import { VehicleBatch } from "./VehicleBatch";
import { HeadBeams } from "./HeadBeams";
import { GLASS, ReflectionCube } from "./ReflectionCube";
import { ColorGrade } from "./ColorGrade";
import { getDistrict, DISTRICT_NAMES, getTerrainHeight, getAreaName } from "../world/Terrain";
import { WorldLifeManager } from "../world/WorldLifeManager";
import { WaterSystem } from "../world/WaterSystem";
import { GFX } from "./GfxShared";
import { LoadGovernor } from "./LoadGovernor";
import { isInWater, RIVER_WATER_Y } from "../world/Terrain";
import { buildCityEnvironmentMap } from "../world/EnvironmentBuilder";
import { PostFX } from "./PostFX";
import { RainFX } from "../world/RainFX";
import { SnowFX } from "../world/SnowFX";
import { AudioManager } from "./AudioManager";
import { VoiceFX } from "./VoiceFX";
import { WEAPON_DEFS } from "../entities/WeaponDefs";
import { RoadblockManager } from "../world/RoadblockManager";

const getSurfaceY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

// the same, but a body may lie on a roof or a crate
const getBodyY = (x, z, refY = 0) => (window.__BODY_FLOOR__ ? window.__BODY_FLOOR__(x, z, refY) : getSurfaceY(x, z, refY));

// each world keeps its own save (a position from one map is meaningless on the other)
const SAVE_KEY = "openworld_save_bay_v1";

/** Half width and half length of the car that is really drawn. */
function carHalf(car, bike) {
  const b = vehicleOf(car)?.type.box;
  if (b) return [Math.max(b[3], -b[0]) * 0.97, Math.max(b[5], -b[2]) * 0.98];
  return bike ? [0.55, 1.25] : [1.12, 2.25];
}

const AUTO_LAMP = [[0, 0.8, -1.17]]; // the rickshaw is not a batched model

export class GameEngine {
  constructor(container) {
    this.container = container;
    this.isRunning = false;
    this.animationFrameId = null;

    // Zero-GC reusable buffers
    this._carMeshBuf = [];
    this._meleeTargetBuf = [];
    this._meleeTargetPool = [];
    this._actorBuf = [];
    this._actorPool = [];

    this.lastTime = 0;
    this.frameCount = 0;
    this.lastStatsUpdate = performance.now();
    this.lastDrawCalls = 0;

    // Cinematic Slow-Motion & 6-Move Brutal Finisher State
    this.timeScale = 1.0;
    this.slowMoTimer = 0;
    this.bulletTime = false;
    this.slowMoTargetScale = 1.0;
    this.finisherSeq = null;
    this.finisherStandIdx = 0;
    this.finisherGroundIdx = 0;
    this.gKeyWasPressed = false;

    // First-Person / Third-Person Camera & Live Rearview Mirror State
    this.cameraMode = "third"; // 'third' | 'first'
    this.fpLookYaw = 0;
    this.fpLookPitch = 0;
    this.mirrorFrame = 0;
    this.currentInterior = null;

    this.initScene();
    this.initRenderer();
    this.initLights();
    if (this.isTouch) this.setQuality(1);
    this.initRearviewMirror();

    // every NPC / officer / driver body in one draw call, and all pooled cars' wheels in another
    this.scene.matrixWorldAutoUpdate = false; // see updateSceneMatrices() in the loop
    CharacterFactory.initAssets();
    VehicleFactory.initAssets();
    if (CharacterFactory.humanData) this.humans = CharacterFactory.humans = new HumanBatch(this.scene, CharacterFactory.humanData);
    else this.bodyBatch = CharacterFactory.batch = new RigidBatcher(this.scene, CharacterFactory.bodyMat, { instances: 2600, vertices: 800000, indices: 1700000, name: "bodyBatch" });
    if (VehicleFactory.vehicleData) { // modelled cars: all of them in two draw calls, mirroring the city around the player
      this.vehicles = VehicleFactory.batch = new VehicleBatch(this.scene, VehicleFactory.vehicleData);
      registerSeats(this.vehicles);
      this.reflections = new ReflectionCube(this.renderer, this.scene);
    }
    this.wheelBatch = VehicleFactory.wheelBatch = new RigidBatcher(this.scene, VehicleFactory.mats.wheel, { instances: 500, vertices: 60000, name: "wheelBatch" });

    this.input = new InputManager();
    this.chunkManager = new ChunkManager(this.scene);
    this.metro = new MetroTrains(this.scene, this.chunkManager.roadNetwork);
    this.air = new AirTraffic(this.scene, this.chunkManager.roadNetwork);
    this.car = new Car(this.scene);
    this.player = new Player(this.scene);
    this.player.onReloadSound = (n, id) => this.audio?.reloadSfx?.(n, id);
    this.fpView = new FPViewModel(this.scene);
    this.player.fpView = this.fpView;
    this.fpView.setOwner(this.player.rig.human);

    this.studioCallbacks = { onPoseDrag: null, onSelectPart: null };
    this.studioGizmo = new StudioGizmo(
      this.scene,
      this.camera,
      this.renderer.domElement,
      this.player.rig,
      (pose) => this.studioCallbacks.onPoseDrag?.(pose),
      (part, gMode) => this.studioCallbacks.onSelectPart?.(part, gMode)
    );

    this.dummyRig = CharacterFactory.createHumanoid({
      role: "npc",
      shirtColor: 0xd9383a,
      pantsColor: 0x1e293b,
      skinColor: 0xe0ac82,
      batch: false,
    });
    this.dummyRig.group.visible = false;
    this.scene.add(this.dummyRig.group);
    this.dummyAnim = new AnimationController(this.dummyRig);
    this.dummyRagdollTimer = 0;
    this.rage = 0;
    this.rageT = 0;
    this.hitFov = 0;
    this.rmbHold = 0;
    this.timers = [];
    this.dummyResetTimer = 0;
    this.dummyPendingHit = null;
    this.studioEditTarget = "player";
    this.prevCustomKeys = {};

    this.dayNight = new DayNightCycle(
      this.scene,
      this.sunLight,
      this.hemiLight,
      this.chunkManager,
      this.car
    );
    this._lodBase = { humans: 1, vehicles: 1 };
    this.governor = new LoadGovernor(this);
    if (this.quality < 2) this.setQuality(this.quality);
    this.weather = new WeatherSystem(this.scene, this.chunkManager);
    this.vehicleFX = new VehicleFX(this.scene);
    this.carjackSeq = null;
    this.victims = []; // carjacked drivers: thrown out, ragdoll, get up and run

    this.cheatToastTimer = null;
    this.showToast = (msg) => {
      useGameStore.getState().setCheatToast(msg);
      clearTimeout(this.cheatToastTimer);
      this.cheatToastTimer = setTimeout(() => {
        useGameStore.getState().setCheatToast("");
      }, 3200);
    };
    this.cheats = new CheatManager(this, this.showToast);
    this.player.onStyleKey = () => this.cheats.execute("STYLE");
    if (import.meta.env?.DEV) window.__ENGINE__ = this;
    window.__CHEATS__ = { execute: (code) => this.cheats.execute(code), relock: () => this.cheats.relock() };

    this.traffic = new TrafficManager(
      this.scene,
      this.chunkManager.chunkSize,
      42
    );
    this.parked = new ParkedCars(this.scene, this.chunkManager);
    this.ragdolls = new RagdollSystem(this.scene, 14);
    this.audio = new AudioManager();
    this.voice = new VoiceFX(this.audio);
    if (this.vehicles) this.headBeams = new HeadBeams(this.scene, this.vehicles, (out) => {
      for (const c of this.traffic.cars) if (c.type === "auto" && !c.destroyed && c.mesh.visible) out.push({ root: c.mesh, lamps: AUTO_LAMP, power: this.vehicles.night });
    });
    this.traffic.onPlayerBikeHit = (closing) => this.crashPlayerBike(this.car.vx || 0, this.car.vz || 0, closing);
    this.traffic.onBikerDown = (c, vx, vz, killed) => this.spawnBikerRagdoll(c, vx, vz, killed);

    // Calibrated Slow-Mo: Returns ragdoll ref cleanly & only fires on brutal lethal kills
    const origRagdollSpawn = this.ragdolls.spawn.bind(this.ragdolls);
    this.ragdolls.spawn = (
      pos,
      heading,
      impulseVec,
      colors,
      hitZone,
      sourceRig,
      goreOpts = {}
    ) => {
      const r = origRagdollSpawn(
        pos,
        heading,
        impulseVec,
        colors,
        hitZone,
        sourceRig,
        goreOpts
      );
      if (
        !goreOpts.isLiveKnockdown &&
        !this.studioOpen &&
        !this.isWasted &&
        !this.finisherSeq
      ) {
        const src = goreOpts.sourceType || "";
        const isBrutalGun =
          src === "shotgun" ||
          src === "explosion" ||
          (hitZone === "head" &&
            (src === "rifle" || (goreOpts.zoneTrauma || 0) >= 85));
        if (
          isBrutalGun ||
          goreOpts.severZone ||
          goreOpts.gutRip ||
          goreOpts.crushHead ||
          goreOpts.explosive
        ) {
          this.triggerSlowMo(0.26, 0.72);
        } else if (goreOpts.byPlayer && !goreOpts.isLiveKnockdown) {
          // every kill the player makes with a gun or the car gets a short cinematic slow-mo
          this.triggerSlowMo(src === "car" ? 0.32 : 0.38, src === "car" ? 0.6 : 0.5);
        }
      }
      if (r && !goreOpts.isLiveKnockdown) this.audio?.bodyFall(pos);
      return r;
    };

    const origConvertDead = this.ragdolls.convertToDead.bind(this.ragdolls);
    this.ragdolls.convertToDead = (
      r,
      hitDir,
      knockback,
      hitZone,
      goreOpts = {}
    ) => {
      origConvertDead(r, hitDir, knockback, hitZone, goreOpts);
      if (r?.nodes) this.audio?.bodyFall(r.nodes[0], 0.8);
      if (!this.studioOpen && !this.isWasted && !this.finisherSeq) {
        const src = goreOpts.sourceType || "";
        if (
          src === "shotgun" ||
          src === "explosion" ||
          hitZone === "head" ||
          goreOpts.explosive
        ) {
          this.triggerSlowMo(0.26, 0.72);
        } else if (goreOpts.byPlayer) {
          this.triggerSlowMo(src === "car" ? 0.32 : 0.38, src === "car" ? 0.6 : 0.5);
        }
      }
    };

    this.nav = new Navigation(this.chunkManager.roadNetwork);
    window.__NAV__ = this.nav;
    this.mapOpen = false;
    const eng = this;
    this.biz = new BusinessSystem(this.scene, {
      get player() { return eng.player; },
      get chunks() { return eng.chunkManager; },
      get car() { return eng.car; },
      get police() { return eng.police; },
      get input() { return eng.input; },
      get ragdolls() { return eng.ragdolls; },
      get pickups() { return eng.pickups; },
      get voice() { return eng.voice; },
      get npcs() { return eng.npcs; },
      get life() { return eng.life; },
      getCamera: () => this.camera,
      damagePlayer: (d) => this.damagePlayer(d),
      blood: (x, y, z, dir, n) => this.weapons?.spawnBlood(x, y, z, dir, n),
      burst: (x, y, z, n) => this.weapons?.spawnBurst(x, y, z, n),
      crime: (pos, sev, type) => this.police?.reportCrime(pos, sev, type),
      shot: (p) => this.audio?.gunshot("pistol", p),
      toast: (m) => this.showToast(m),
      getMode: () => this.mode,
      getPos: () => (this.mode === "car" ? this.car.mesh.position : this.player.mesh.position),
      heal: (n) => { this.playerHealth = Math.min(100, this.playerHealth + n); this.syncCombatHUD(); },
    });
    this.gang = new GangSystem(this.scene, {
      get chunks() { return eng.chunkManager; },
      get car() { return eng.car; },
      get npcs() { return eng.npcs; },
      get pickups() { return eng.pickups; },
      get biz() { return eng.biz; },
      toast: (m) => this.showToast(m),
      getMode: () => this.mode,
      getPos: () => (this.mode === "car" ? this.car.mesh.position : this.player.mesh.position),
      waypoint: () => this.nav.waypoint,
      carMeshes: () => this.getAllCarMeshes(),
      get ragdolls() { return eng.ragdolls; },
      damagePlayer: (d, shot, hit) => (hit ? this.onNpcMeleeHit(d, hit) : this.damagePlayer(d)),
      blood: (x, y, z, dir, n) => this.weapons?.spawnBlood(x, y, z, dir, n),
      burst: (x, y, z, n) => this.weapons?.spawnBurst(x, y, z, n),
      crime: (pos, sev, type) => this.police?.reportCrime(pos, sev, type),
    });
    window.__MAP__ = {
      setOpen: (v) => {
        this.mapOpen = !!v;
        if (v) document.exitPointerLock?.();
      },
    };
    this.pickups = new PickupManager(this.scene);
    this.npcs = new NPCManager(
      this.scene,
      this.chunkManager.chunkSize,
      this.isTouch ? 26 : 38,
      this.ragdolls
    );
    this.npcs.voice = this.voice;
    this.npcs.playerRig = this.player.rig; // their blows are aimed at him
    this.npcs.onEvent = (kind, payload) => {
      if (kind === "gang_war") this.showToast(`GANG WAR! ${String(payload).toUpperCase()} GANG IS COMING FOR YOU`);
      else if (kind === "family_revenge") this.showToast(payload > 0 ? "FAMILY SEEKS REVENGE!" : "THEY'LL REMEMBER THIS...");
      else if (kind === "friends_coming") this.showToast("THEIR FRIENDS HEARD - MORE ARE COMING!");
      else if (kind === "gang_peace") this.showToast("GANG WAR COOLED DOWN");
    };
    this.npcs.onGangAlert = (gang) => {
      const hs = this.life && this.life.humans;
      if (!hs) return;
      for (const h of hs) if (h.active && !h.dead && h.gang === gang) { h.hostile = true; h.hostileTimer = 60; }
    };
    this.police = new PoliceManager(this.scene, this.ragdolls);
    this.birds = new Birds(this.scene);
    this.animals = new Animals(this);
    this.skidMarks = new SkidMarkManager(this.scene);
    this.weapons = new WeaponSystem(this.scene, this.camera, this.vehicleFX.flow);
    {
      const w = this.weapons, muzzle = w.emitWeaponMuzzleFX.bind(w), burst = w.spawnBurst.bind(w), blood = w.spawnBlood.bind(w);
      w.emitWeaponMuzzleFX = (def, o, f) => { if (def?.muzzleFX) this.audio?.gunshot(def.id, null, !!w.silencedNow); return muzzle(def, o, f); };
      w.spawnBurst = (x, y, z, n) => {
        const p = { x, y, z };
        if (n >= 20) this.audio?.explosion(Math.min(1.4, n / 28), p);
        else if (n >= 10) this.audio?.impact(n / 14, p);
        return burst(x, y, z, n);
      };
      w.spawnBlood = (x, y, z, dir, n) => { this.audio?.flesh({ x, y, z }); return blood(x, y, z, dir, n); };
      // enemies' guns are heard in 3D (distance, direction, echo, speed-of-sound delay)
      const shot = (pos, kind) => this.audio?.gunshot(kind || "pistol", pos);
      this.npcs.onGunshot = shot;
      this.police.onGunshot = shot;
      // every shot, whoever fires it, puts the birds up
      const bang = this.audio.gunshot.bind(this.audio);
      this.audio.gunshot = (kind, pos, silenced) => {
        if (!silenced) { this.birds?.scare(pos, 28); this.animals?.scare(pos, 26); }
        if (!pos && this.missions?.run) this.missions.actors.noise(this.mode === "car" ? this.car.mesh.position : this.player.mesh.position, silenced ? 7 : 48, !silenced); // the player's own gun
        return bang(kind, pos, silenced);
      };
      w.onSurfaceHit = (pt, big) => this.audio?.impact(big ? 1.3 : 0.8, { x: pt.x, y: pt.y, z: pt.z });
      this.holes = new BulletHoles(this.scene);
    this.holes.world = this.chunkManager;
      w.onBulletHole = (pt, n, kind, car, dir) => (car || kind === "ground" ? this.holes.add(pt, n, kind, car) : this.holes.addWall(pt, dir, n, kind));
    }
    this.roadblocks = new RoadblockManager(this.scene, this.chunkManager);
    this.player.onFlightEvent = (type, pos, power) => {
      const y = pos.y + 0.2;
      if (type === "charge") {
        this.weapons.spawnBurst(pos.x, y, pos.z, 10);
        this.camShake = Math.max(this.camShake, 0.08);
      } else if (type === "launch") {
        this.weapons.spawnBurst(pos.x, y, pos.z, Math.round(26 * power) + 6);
        this.camShake = Math.max(this.camShake, 0.3 * power);
        this.flightFovKick = 1;
      } else if (type === "land") {
        this.weapons.spawnBurst(pos.x, y, pos.z, Math.round(30 * power) + 6);
        this.camShake = Math.max(this.camShake, 0.4 * power);
        if (power > 0.7) this.npcs.applyExplosion(pos, 6 + 6 * power, this.pickups);
      }
    };
    this.flightFovKick = 0;
    this.water = new WaterSystem(this.scene, this.renderer);
    this.waterTimer = 0;
    this.wetTime = 0;
    this.chunkManager.destruction.shakeCb = (v) => {
      this.camShake = Math.max(this.camShake, v);
    };
    this.life = new WorldLifeManager(this.scene, {
      voice: this.voice,
      ragdolls: this.ragdolls,
      playerAttacking: () => this.mode === "foot" && !!this.player.activeStrike,
      getNPCs: () => this.npcs,
      getPickups: () => this.pickups,
      damagePlayer: (d, hit) => this.onNpcMeleeHit(d, hit),
      burst: (x, y, z, n) => this.weapons.spawnBurst(x, y, z, n),
      blood: (x, y, z, dir, n) => this.weapons.spawnBlood(x, y, z, dir, n),
      explosionFX: (p) => this.vehicleFX.spawnExplosion(new THREE.Vector3(p.x, p.y, p.z)),
      toast: (m) => this.showToast(m),
      shake: (v) => {
        this.camShake = Math.max(this.camShake, v);
      },
    });
    this.life.playerRig = this.player.rig;
    this.weapons.lifeTargets = () => this.getLifeTargets();
    this.network = new NetworkManager(this.scene);
    this.weapons.remoteTargets = () => this.network.getShootables();
    this.weapons.onRemoteHit = (sid, w, z, n) => this.network.reportHit(sid, w, z, n);

    // Starter Weapon Arsenal Pickups right outside spawn
    this.pickups.spawn({ x: -3.5, z: 33 }, "pistol");
    this.pickups.spawn({ x: 3.5, z: 33 }, "shotgun");
    this.pickups.spawn({ x: -6.5, z: 31 }, "smg");
    this.pickups.spawn({ x: 6.5, z: 31 }, "rifle");
    this.pickups.spawn({ x: -9.5, z: 29 }, "plasma");
    this.pickups.spawn({ x: 9.5, z: 29 }, "grenade");
    this.pickups.spawn({ x: -6.5, z: 27 }, "sniper");
    this.pickups.spawn({ x: 6.5, z: 27 }, "rpg");
    this.pickups.spawn({ x: 0, z: 25 }, "flamethrower");
    this.pickups.spawn({ x: -3.5, z: 21 }, "mauser");
    this.pickups.spawn({ x: -1.5, z: 21 }, "glock");
    this.pickups.spawn({ x: 3.5, z: 21 }, "revolver");
    this.pickups.spawn({ x: -6.5, z: 19 }, "tommy");
    this.pickups.spawn({ x: 6.5, z: 19 }, "ak47");
    this.pickups.spawn({ x: 0, z: 17 }, "scar");

    this.playerHealth = 100;
    this.isWasted = false;
    this.wastedTimer = 0;
    this.damageFlash = 0;
    this.hitStopTimer = 0;
    this.camShake = 0;
    this.currentPrompt = "";
    this.studioOpen = false;

    this.mode = "car";
    this._loadGame();
    window.__RESETSAVE__ = () => { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } };
    window.__SAVE_NOW__ = () => this._saveGame();
    window.addEventListener("beforeunload", () => this._saveGame());
    this.fKeyWasPressed = false;
    this.eKeyWasPressed = false;
    this.vKeyWasPressed = false;
    this.prevLmb = false;
    this.prevRmb = false;
    this.camYaw = 0;
    this.camZoom = 1;
    this.camCine = false;
    this._lastFootPos = new THREE.Vector3();
    this._camT = 0;
    this.camPitch = 0.32;

    // Scratch Vectors / Quaternions for zero-GC FP Camera & Mirror math
    this.tempCamPos = new THREE.Vector3();
    this._v3tmp = new THREE.Vector3();
    this.duos = []; // pairs of people in one animation
    this._fpEye = new THREE.Vector3();
    this._fpLookQuat = new THREE.Quaternion();
    this._fpEuler = new THREE.Euler(0, 0, 0, "YXZ");
    this._mirrorEye = new THREE.Vector3();
    this._mirrorTarget = new THREE.Vector3();
    this._mirrorUp = new THREE.Vector3();

    this.trial = new TrialGate(this);
    window.__GAME_STATE__ = {
      trial: this.trial,
      x: 0,
      z: 35,
      heading: 0,
      colliders: this.chunkManager.getActiveColliders(),
    };

    window.__ANIM_STUDIO__ = {
      setOpen: (isOpen) => {
        this.studioOpen = isOpen;
        this.dummyRagdollTimer = 0;
        this.dummyResetTimer = 0;
        this.dummyPendingHit = null;
        for (const d of [...this.duos]) d.stop();
        this.studioDuo?.stop(); this.studioDuo = this.studioPair = this.studioFaces = null;
        this.finisherSeq = null;
        this.slowMoTimer = 0;
        this.timeScale = 1.0;
        this.player.anim.playbackRate = 1.0;
        this.dummyAnim.playbackRate = 1.0;
        if (this.player.rig?.head) this.player.rig.head.visible = true;
        this.car.setFirstPersonView(false);

        if (isOpen) {
          document.exitPointerLock?.();
          if (this.mode === "car") {
            this.mode = "foot";
            this.car.speed = 0;
            const carPos = this.car.mesh.position;
            const px = carPos.x - 2.4;
            const pz = carPos.z;
            this.player.mesh.position.set(
              px,
              getSurfaceY(px, pz, carPos.y),
              pz
            );
            this.player.mesh.rotation.set(0, this.car.heading, 0);
            this.player.mesh.visible = true;
          }
          const p = this.player.mesh.position;
          const h = this.player.heading;
          const dx = p.x - Math.sin(h) * 1.35;
          const dz = p.z - Math.cos(h) * 1.35;
          this.dummyRig.group.position.set(dx, getSurfaceY(dx, dz, p.y), dz);
          this.dummyRig.group.rotation.y = h + Math.PI;
          this.dummyRig.group.visible = true;
          this.dummyAnim.setBase("idle", 1.0);
          this.studioGizmo.setActive(true);
        } else {
          this.ragdolls.clearAll();
          this.player.anim.manualPose = null;
          this.dummyAnim.manualPose = null;
          this.dummyRig.group.visible = false;
          this.studioGizmo.setTargetRig(this.player.rig);
          this.studioGizmo.setActive(false);
        }
      },
      setCallbacks: (cbs) => {
        this.studioCallbacks = cbs;
      },
      setEditTarget: (target) => {
        this.studioEditTarget = target;
        this.dummyRig.group.visible = true;
        this.studioGizmo.setTargetRig(
          target === "dummy" ? this.dummyRig : this.player.rig
        );
      },
      setManualPose: (pose, target = "player") => {
        const anim = target === "dummy" ? this.dummyAnim : this.player.anim;
        anim.manualPose = pose;
        if (pose && !this.studioGizmo.isDraggingGizmo) {
          anim.applyToRig(pose, 0.016, true);
          this.studioGizmo.syncHandlesFromRig();
        }
      },
      /** The pose a clip has at 0..1, as the game would show it. */
      sample: (clip, normT) => {
        const p = createEmptyPose();
        this.player.anim.sampleClip(clip, normT, p);
        return p;
      },
      showDummy: (v) => {
        if (this.dummyResetTimer > 0) { this.dummyResetTimer = 0; this.ragdolls.clearAll(); this.dummyAnim.stopOverlays(); }
        this.dummyRig.group.visible = v;
      },
      /** The hero has finished the move, or can go on to the next one. */
      free: () => !this.studioDuo && this.player.anim.isFree(),
      /** Two people being worked on: where they stand, whose hands hold on (only while it plays), and both faces. */
      setPair: (p, faceA = "", faceB = "") => { this.studioPair = p; this.studioFaces = [faceA, faceB]; },
      /** Throws a move at the dummy, with everything it does in the game. chain: straight after another one */
      previewMove: (id, { chain = false, last = true, speed = 1 } = {}) => {
        const P = this.player.anim, d = this.dummyAnim, c = animLibrary.getClip(id), D = this.dummyRig.group;
        P.manualPose = d.manualPose = null;
        P.playbackRate = d.playbackRate = speed;
        if (c.pair) { // both together, and then what is to become of the second one
          this.dummyRagdollTimer = this.dummyResetTimer = 0; this.ragdolls.clearAll(); D.visible = true;
          this.studioDuo = new Duo({ mesh: this.player.mesh, rig: this.player.rig, anim: P, player: true }, { mesh: D, rig: this.dummyRig, anim: d }, c, {
            hold: "a", ground: getSurfaceY,
            onHit: (q) => { if (q.end === "none") return; this.dummyRagdollTimer = 0.001; this.dummyPendingHit = { dir: { x: -Math.sin(q.h), z: -Math.cos(q.h) }, kb: c.pair.force, zone: c.pair.zone === "head" ? "head" : "torso", lift: c.pair.force < 2 ? 0 : Math.min(3.2, c.pair.force * 0.3), dry: c.pair.quiet }; },
            onEnd: () => { this.studioDuo = null; },
          });
          this.studioDuo.rate = speed;
          return;
        }
        if (!chain) {
          this.dummyRagdollTimer = this.dummyResetTimer = 0;
          this.ragdolls.clearAll();
          P.stopOverlays(); d.stopOverlays();
          P.setBase(c.damage ? "idle_guard" : "idle", 1.0); d.setBase("idle", 1.0);
        }
        if (c.category === "impact") { d.playImpact(id); P.playAction("punch_cross"); return; }
        P.foe = c.damage ? this.dummyRig : null;
        P.playAction(id, { onHit: c.damage ? (clip, i = 0) => {
          const h = clip.hits?.[i] || clip, dir = { x: -Math.sin(this.player.heading), z: -Math.cos(this.player.heading) }, kb = h.knockback ?? clip.knockback ?? 0;
          this.weapons.spawnBlood(D.position.x, D.position.y + (h.hitZone === "head" ? 1.5 : 1.15), D.position.z, dir, 8);
          this.audio?.punch?.();
          d.playImpact(h.impactClip || clip.impactClip || "impact_gut_fold");
          if (last && kb >= 10 && i >= (clip.hits?.length || 1) - 1) {
            this.dummyRagdollTimer = (clip.ragdollDelay ?? 0.22) / Math.max(0.25, speed);
            this.dummyPendingHit = { dir, kb, zone: h.hitZone || "head" };
          }
        } : null });
      },
      setPreviewHidden: (hidden) => this.studioGizmo.setPreviewHidden(hidden),
      setKinematics: (mode) => this.studioGizmo.setKinematics(mode),
      setGizmoMode: (mode) => this.studioGizmo.setGizmoMode(mode),
      setAxisLock: (axis, enabled) =>
        this.studioGizmo.setAxisLock(axis, enabled),
      setPinFeet: (pin) => this.studioGizmo.setPinFeet(pin),
      toggleBoneLock: (bone) => this.studioGizmo.toggleBoneLock(bone),
      selectPart: (part) => this.studioGizmo.selectPart(part),
    };

    this.missions = new MissionSystem(this);
    this.editor = new MissionEditor(this);
    this.bindEvents();
  }

  initRearviewMirror() {
    this.mirrorRT = new THREE.WebGLRenderTarget(320, 120, {
      type: THREE.HalfFloatType, // same range as the main picture, so that it is graded the same way
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.mirrorCam = new THREE.PerspectiveCamera(58, 256 / 96, 0.35, 130);
  }

  // Renders live rear traffic & pursuing police cruisers onto the Cockpit Rearview Mirror at 30Hz!
  renderRearviewMirror() {
    if (
      this.mode !== "car" ||
      this.cameraMode !== "first" ||
      this.car.isBike() ||
      this.studioOpen ||
      this.isWasted
    ) {
      return;
    }

    if (this.mirrorFrame++ % 2 !== 0) return;

    this.car.mesh.updateMatrixWorld(true);
    const baseY = this.car.getCockpitBaseY();
    this._mirrorEye.set(0, baseY + 0.65, 2.35);
    this._mirrorTarget.set(0, baseY + 0.45, 26.0);
    this._mirrorUp
      .set(0, 1, 0)
      .applyQuaternion(this.car.mesh.quaternion)
      .normalize();

    this.car.mesh.localToWorld(this._mirrorEye);
    this.car.mesh.localToWorld(this._mirrorTarget);

    this.mirrorCam.position.copy(this._mirrorEye);
    this.mirrorCam.up.copy(this._mirrorUp);
    this.mirrorCam.lookAt(this._mirrorTarget);

    // Hide cockpit & skip shadow redraw during tiny mirror pass for 0 FPS drop!
    const prevCockpitVis = this.car.cockpit.group.visible;
    const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
    this.car.cockpit.group.visible = false;
    this.renderer.shadowMap.autoUpdate = false;

    this.renderer.setRenderTarget(this.mirrorRT);
    this.renderer.render(this.scene, this.mirrorCam);
    this.renderer.setRenderTarget(null);

    this.renderer.shadowMap.autoUpdate = prevShadowAuto;
    this.car.cockpit.group.visible = prevCockpitVis;
  }

  toggleCameraView() {
    this.cameraMode = this.cameraMode === "third" ? "first" : "third";
    this.fpLookYaw = 0;
    this.fpLookPitch = 0;

    const isCarFP = this.mode === "car" && this.cameraMode === "first";
    this.car.setFirstPersonView(isCarFP, this.mirrorRT.texture);

    if (this.cameraMode === "third" && this.player.rig?.head) {
      this.player.rig.head.visible = true;
    }

    this.showToast(
      this.cameraMode === "first"
        ? "VIEW: FIRST-PERSON (COCKPIT / FPS) — Press [Tab] for 3rd Person"
        : "VIEW: THIRD-PERSON — Press [Tab] for 1st Person"
    );
  }

  triggerSlowMo(scale = 0.24, realDuration = 0.8) {
    this.slowMoTargetScale = Math.min(this.slowMoTargetScale, scale);
    this.slowMoTimer = Math.max(this.slowMoTimer, realDuration);
  }

  // ==================== TWO PEOPLE IN ONE ANIMATION (animation/Duo.js) ====================
  /** Somebody of the world as Duo wants him. */
  duoOf(ref) {
    if (ref === "player") return { mesh: this.player.mesh, rig: this.player.rig, anim: this.player.anim, player: true };
    if (ref.officer) return { mesh: ref.officer, rig: ref.rig, anim: ref.anim, u: ref };
    return { mesh: ref.mesh, rig: ref.rig, anim: ref.anim, n: ref };
  }
  /** opt: { end, quiet, onHit, onEnd, hold } */
  startDuo(aRef, bRef, clipId, opt = {}) {
    const clip = animLibrary.clips[clipId], a = this.duoOf(aRef), b = this.duoOf(bRef), me = a.player || b.player;
    if (!clip?.pair || !a.rig || !b.rig || (me && (this.mode !== "foot" || this.finisherSeq || this.isWasted))) return null;
    if (this.duos.some((d) => d.a.mesh === a.mesh || d.b.mesh === a.mesh || d.a.mesh === b.mesh || d.b.mesh === b.mesh)) return null;
    for (const w of [a, b]) {
      if (w.n) { w.was = w.n.state; w.n.state = "finisher_locked"; w.n.vx = w.n.vz = 0; if (w.n.gunMesh) w.n.gunMesh.visible = false; }
      if (w.u) { w.was = w.u.officerState; w.u.officerState = "finisher_locked"; w.u.vx = w.u.vz = 0; }
      if (w.player) {
        const P = this.player;
        P.inCover = false; P.coverData = null; P.isCrouching = false; P.activeStrike = null; P.queuedAttack = null; P.rollTimer = 0; P.vx = P.vz = 0; P.rigGroup.rotation.set(0, 0, 0);
        if (P.rig?.head) P.rig.head.visible = true;
      }
    }
    const quiet = opt.quiet ?? !!clip.pair.quiet;
    const d = new Duo(a, b, clip, {
      end: opt.end, hold: opt.hold || (b.player ? "b" : "b"), ground: (x, z, y) => Math.max(getSurfaceY(x, z, y), this.chunkManager.getSupportY(x, z, y, 0.7, 0.15)),
      onHit: (q) => this.duoHit(q, quiet, opt),
      onEnd: (q) => {
        this.duos.splice(this.duos.indexOf(q), 1);
        for (const w of q.gone ? [a] : [a, b]) {
          if (w.n && w.n.state === "finisher_locked") w.n.state = w.n.mission ? "cast" : w.was === "aggro" ? "aggro" : "walk";
          if (w.u && w.u.officerState === "finisher_locked") w.u.officerState = w.was;
          if (w.player) { this.player.heading = w.mesh.rotation.y; this.player.vx = this.player.vz = 0; }
        }
        if (me && this.finisherSeq?.duo === q) { this.finisherSeq = null; if (!this.missions.cut) { this.camYaw = q.camYaw ?? this.camYaw; this.camPitch = 0.14; } }
        opt.onEnd?.(q);
      },
    });
    d.quiet = quiet;
    this.duos.push(d);
    if (me) this.finisherSeq = { duo: d, kind: clip.name };
    return d;
  }
  /** The moment of a pair animation in which the second one gets what is coming to him. */
  duoHit(d, quiet, opt) {
    const { a, b, P } = d, p = b.mesh.position, f = { x: -Math.sin(d.h), y: 0, z: -Math.cos(d.h) }, hard = P.force >= 1.2 && !quiet, mine = a.player;
    if (hard && d.end !== "none") {
      this.camShake = Math.max(this.camShake, 0.3); this.audio?.punch?.(); this.audio?.impact?.(1.1, { x: p.x, y: p.y + 0.3, z: p.z });
      if (mine && !this.missions.cut) this.triggerSlowMo(0.3, 0.5);
      if (d.end === "kill") this.weapons.spawnBlood(p.x, p.y + (P.zone === "head" ? 0.4 : 0.8), p.z, f, 9);
    }
    opt.onHit?.(d);
    const lift = P.force < 2 ? 0 : Math.min(3.2, P.force * 0.3), gore = { sourceType: "duo", lift, dry: quiet };
    if (d.end === "none") return;
    if (b.n) {
      if (d.end === "kill") {
        b.n.anim.blendFrom(0); this.npcs.executeFinisherKill(b.n, f, P.force, P.zone === "head" ? "head" : "torso", this.pickups, gore);
        if (mine && !quiet) this.police.reportCrime(p, 30, "kill");
      } else {
        b.n.state = b.n.mission ? "cast" : "walk";
        this.npcs.damageNPC(b.n, Math.min(35, Math.max(1, b.n.hp - 1)), f, Math.max(13, P.force), this.pickups, "torso", null, 0.02, true, { sourceType: "melee", lift });
        if (mine && !quiet) this.police.reportCrime(p, 12, "assault");
      }
    } else if (b.u) {
      if (d.end === "kill") { this.police.executeFinisherKill(b.u, f, P.force, P.zone === "head" ? "head" : "torso", this.pickups, gore); if (mine) this.police.reportCrime(p, 65, "cop"); } else { b.u.officerState = b.was; d.gone = false; }
    } else { // the hero himself: he goes down and gets up again, or that was it
      d.gone = false; const kill = d.end === "kill";
      d.opt.onEnd = ((old) => (q) => { old(q); if (kill) { this.playerHealth = Math.min(this.playerHealth, 1); this.damagePlayer(999); } else this.player.anim.blendFrom(0.6); })(d.opt.onEnd);
    }
  }
  /** A key of the player's own: the nearest one in reach takes part. */
  duoKey(clipId) {
    const t = this.player.isGrounded && !this.finisherSeq && this.findFinisherTarget(this.player.mesh.position);
    if (!t || t.isGround || t.ref.liveRagdoll) { this.showToast("Iske liye koi paas me khada hona chahiye"); return; }
    this.startDuo("player", t.ref, clipId);
  }
  /** Camera and blocking while the player is one of the two. */
  duoCamera(rawDelta) {
    const d = this.finisherSeq.duo, u = d.t / d.clip.duration, a = d.pos[0], b = d.pos[1], P = this.player;
    P.heading = P.mesh.rotation.y;
    if (d.camYaw === undefined) { d.camYaw = d.h; d.camAt = this.camYaw; const q = Math.atan2(Math.sin(this.camYaw - d.h), Math.cos(this.camYaw - d.h)); d.camTo = d.h + (q >= 0 ? 1 : -1) * (d.quiet ? 0.75 : 1.15); }
    const yaw = d.camTo + u * 0.35 * Math.sign(d.camTo - d.h), fx = (a.x + b.x) / 2, fy = Math.min(a.y, b.y) + (d.end === "kill" && d.hit ? 0.8 : 1.12), fz = (a.z + b.z) / 2, dist = d.quiet ? 2.5 : 2.9;
    this.tempCamPos.set(fx + Math.sin(yaw) * dist, fy + 0.42, fz + Math.cos(yaw) * dist);
    this.clipCamera(fx, fy, fz, this.tempCamPos);
    this.camera.position.lerp(this.tempCamPos, 1 - Math.exp(-8 * rawDelta));
    d.look = (d.look || new THREE.Vector3(fx, fy, fz)).lerp(this._v3tmp.set(fx, fy, fz), 1 - Math.exp(-8 * rawDelta));
    this.camera.lookAt(d.look);
    this.camera.fov += (46 - this.camera.fov) * (1 - Math.exp(-7 * rawDelta)); this.camera.updateProjectionMatrix();
    return true;
  }

  // ==================== 6-MOVE BRUTAL FINISHER SYSTEM ([G]) ====================
  findFinisherTarget(playerPos) {
    let best = null;
    let bestScore = Infinity;

    const consider = (type, ref, mesh, state, hp) => {
      const isGround = state === "downed" || state === "knockdown";
      const maxRange = isGround ? 3.8 : 3.2;
      const dx = mesh.position.x - playerPos.x;
      const dz = mesh.position.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRange) return;
      if (Math.abs(mesh.position.y - playerPos.y) > 2.2) return;
      const score = dist - (isGround ? 2.5 : hp <= 65 ? 1.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { type, ref, mesh, isGround };
      }
    };

    for (let i = 0; i < this.npcs.npcs.length; i++) {
      const n = this.npcs.npcs[i];
      if (
        (!n.mesh.visible && !n.liveRagdoll) ||
        n.state === "respawning" ||
        n.state === "dying" ||
        n.state === "finisher_locked"
      )
        continue;
      consider("npc", n, n.mesh, n.state, n.hp);
    }

    for (let i = 0; i < this.police.units.length; i++) {
      const u = this.police.units[i];
      if (
        !u.active ||
        (!u.officer.visible && !u.liveRagdoll) ||
        u.officerState === "dead" ||
        u.officerState === "dying" ||
        u.officerState === "in_car" ||
        u.officerState === "finisher_locked"
      )
        continue;
      consider("cop", u, u.officer, u.officerState, u.hp);
    }

    return best;
  }

  startFinisher(target) {
    if (!target) return;
    if (this.player.rig?.head) this.player.rig.head.visible = true;

    const isGround = target.isGround;
    const pMesh = this.player.mesh;
    const vMesh = target.mesh;

    if (target.ref.liveRagdoll) {
      const info = this.ragdolls.getRagdollPoseInfo(target.ref.liveRagdoll);
      if (info) {
        vMesh.position.set(
          info.x,
          getBodyY(info.x, info.z, info.y),
          info.z
        );
        vMesh.rotation.set(0, info.yaw, 0);
      }
      this.ragdolls.release(target.ref.liveRagdoll);
      target.ref.liveRagdoll = null;
      target.ref.isUnconscious = false;
      vMesh.visible = true;
    }

    const dx = vMesh.position.x - pMesh.position.x;
    const dz = vMesh.position.z - pMesh.position.z;
    const yawToVictim = Math.atan2(-dx, -dz);

    let kind, attackerClip, victimClip, spacing, goreOpts, hitZone, subHits;
    let sprayKind = "blood";

    if (isGround) {
      if (this.finisherGroundIdx++ % 2 === 0) {
        kind = "HEAD STOMP";
        attackerClip = "finisher_head_stomp";
        victimClip = "victim_head_stomp";
        spacing = 0.72;
        hitZone = "head";
        sprayKind = "brain";
        goreOpts = { sourceType: "finisher", crushHead: true };
        subHits = [];
      } else {
        kind = "GROUND & POUND";
        attackerClip = "finisher_ground_pummel";
        victimClip = "victim_ground_pummel";
        spacing = 0.68;
        hitZone = "head";
        sprayKind = "brain";
        goreOpts = { sourceType: "finisher", brainCrush: true };
        subHits = [
          { t: 0.26, fired: false },
          { t: 0.48, fired: false },
        ];
      }
    } else {
      const pick = this.finisherStandIdx++ % 4;
      if (pick === 0) {
        kind = "NECK RIP";
        attackerClip = "finisher_neck_rip";
        victimClip = "victim_neck_rip";
        spacing = 0.88;
        hitZone = "head";
        goreOpts = { sourceType: "finisher", severZone: "head" };
        subHits = [{ t: 0.28, fired: false }];
      } else if (pick === 1) {
        kind = "GUT RIPPER";
        attackerClip = "finisher_gut_rip";
        victimClip = "victim_gut_rip";
        spacing = 0.92;
        hitZone = "torso";
        goreOpts = { sourceType: "finisher", gutRip: true };
        subHits = [{ t: 0.44, fired: false }];
      } else if (pick === 2) {
        kind = "ARM JOINT SNAP";
        attackerClip = "finisher_arm_snap";
        victimClip = "victim_arm_snap";
        spacing = 0.86;
        hitZone = "rArm";
        goreOpts = { sourceType: "finisher", fractureJoint: "rArm" };
        subHits = [];
      } else {
        kind = "SPINE BREAKER";
        attackerClip = "finisher_spine_breaker";
        victimClip = "victim_spine_breaker";
        spacing = 0.86;
        hitZone = "torso";
        goreOpts = { sourceType: "finisher", fractureJoint: "torso" };
        subHits = [];
      }
    }

    if (target.type === "npc") {
      target.ref.state = "finisher_locked";
      target.ref.vx = 0;
      target.ref.vz = 0;
    } else {
      target.ref.officerState = "finisher_locked";
      target.ref.vx = 0;
      target.ref.vz = 0;
    }

    const fwdX = -Math.sin(yawToVictim);
    const fwdZ = -Math.cos(yawToVictim);
    const targetPlayerX = vMesh.position.x - fwdX * spacing;
    const targetPlayerZ = vMesh.position.z - fwdZ * spacing;

    this.player.inCover = false;
    this.player.coverData = null;
    this.player.isCrouching = false;
    this.player.activeStrike = null;
    this.player.queuedAttack = null;
    this.player.rollTimer = 0;
    this.player.vx = 0;
    this.player.vz = 0;
    this.player.rigGroup.rotation.set(0, 0, 0);

    const aClipObj = animLibrary.getClip(attackerClip);
    this.player.anim.stopOverlays();
    this.player.anim.setBase("idle_guard", 1.0);
    this.player.anim.playAction(attackerClip);

    target.ref.anim.stopOverlays();
    target.ref.anim.setBase(isGround ? "downed_writhe" : "idle", 1.0);
    target.ref.anim.playImpact(victimClip);

    this.finisherSeq = {
      kind,
      target,
      elapsed: 0,
      duration: (aClipObj.duration || 1.0) + 0.12,
      hitTime: aClipObj.hitTime ?? 0.56,
      hitFired: false,
      slowMoTriggered: false,
      hitZone,
      goreOpts,
      sprayKind,
      subHits,
      yawToVictim,
      startCamYaw: yawToVictim + 1.15,
      targetPlayerPos: new THREE.Vector3(
        targetPlayerX,
        getSurfaceY(targetPlayerX, targetPlayerZ, vMesh.position.y),
        targetPlayerZ
      ),
      victimPos: vMesh.position.clone(),
      fwd: { x: fwdX, z: fwdZ },
    };
  }

  updateFinisherSequence(delta, rawDelta) {
    const seq = this.finisherSeq;
    if (!seq) return false;
    if (seq.duo) return this.duoCamera(rawDelta);

    seq.elapsed += delta;
    const norm = Math.min(1, seq.elapsed / Math.max(0.01, seq.duration - 0.12));

    const alignK = 1 - Math.exp(-16 * rawDelta);
    this.player.mesh.position.lerp(seq.targetPlayerPos, alignK);
    this.player.heading = seq.yawToVictim;
    this.player.mesh.rotation.y = seq.yawToVictim;

    if (!seq.hitFired) {
      seq.target.mesh.rotation.y = seq.yawToVictim + Math.PI;
    }

    this.player.anim.update(delta);

    for (let i = 0; i < seq.subHits.length; i++) {
      const sh = seq.subHits[i];
      if (!sh.fired && norm >= sh.t) {
        sh.fired = true;
        const vPos = seq.victimPos;
        const hitY = seq.target.isGround ? vPos.y + 0.3 : vPos.y + 1.1;
        this.camShake = Math.max(this.camShake, 0.18);
        this.weapons.spawnBlood(vPos.x, hitY, vPos.z, seq.fwd, 10);
        this.ragdolls.emitGoreSpray(
          vPos.x,
          hitY,
          vPos.z,
          seq.fwd.x * 2.5,
          2.2,
          seq.fwd.z * 2.5,
          8,
          false,
          "blood"
        );
      }
    }

    if (!seq.slowMoTriggered && norm >= seq.hitTime - 0.14) {
      seq.slowMoTriggered = true;
      this.triggerSlowMo(0.20, 0.95);
    }

    if (!seq.hitFired && norm >= seq.hitTime) {
      seq.hitFired = true;
      const vPos = seq.victimPos;
      this.camShake = 0.36;
      this.player.comboCount += 2;
      this.player.comboResetTimer = 5.0;

      const burstY = seq.target.isGround ? vPos.y + 0.28 : vPos.y + 1.2;
      this.weapons.spawnBlood(vPos.x, burstY, vPos.z, seq.fwd, 20);
      this.ragdolls.emitGoreSpray(
        vPos.x,
        burstY,
        vPos.z,
        seq.fwd.x * 3.5,
        3.2,
        seq.fwd.z * 3.5,
        22,
        true,
        seq.sprayKind
      );

      const finishKb = seq.target.isGround ? 4 : 11;
      if (seq.target.type === "npc") {
        this.npcs.executeFinisherKill(
          seq.target.ref,
          seq.fwd,
          finishKb,
          seq.hitZone,
          this.pickups,
          seq.goreOpts
        );
        this.police.reportCrime(vPos, 30, "kill");
      } else {
        this.police.executeFinisherKill(
          seq.target.ref,
          seq.fwd,
          finishKb,
          seq.hitZone,
          this.pickups,
          seq.goreOpts
        );
        this.police.reportCrime(vPos, 65, "cop");
      }
    }

    const orbitYaw = seq.startCamYaw + norm * 0.65;
    const focusX = (this.player.mesh.position.x + seq.victimPos.x) * 0.5;
    const focusY = seq.victimPos.y + (seq.target.isGround ? 0.62 : 1.15);
    const focusZ = (this.player.mesh.position.z + seq.victimPos.z) * 0.5;
    const camDist = 3.05;

    const camX = focusX + Math.sin(orbitYaw) * camDist;
    const camZ = focusZ + Math.cos(orbitYaw) * camDist;
    const camY = Math.max(
      getSurfaceY(camX, camZ, seq.victimPos.y) + 0.6,
      focusY + (seq.target.isGround ? 0.95 : 0.45)
    );
    this.tempCamPos.set(camX, camY, camZ);
    this.camera.position.lerp(this.tempCamPos, 1 - Math.exp(-10 * rawDelta));
    this.camera.lookAt(focusX, focusY, focusZ);

    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      46,
      1 - Math.exp(-8 * rawDelta)
    );
    this.camera.updateProjectionMatrix();

    if (seq.elapsed >= seq.duration) {
      this.camYaw = this.player.heading;
      this.camPitch = 0.14;
      this.finisherSeq = null;
    }
    return true;
  }

  // ==================== EXPLOSIONS & ROCKET SHOCKWAVE FLIPS ====================
  triggerExplosion(pos, isRocketShockwave = false) {
    this.vehicleFX.spawnExplosion(pos, isRocketShockwave);
    this.weapons.spawnBurst(pos.x, pos.y + 1.1, pos.z, 26);
    this.camShake = Math.max(this.camShake, isRocketShockwave ? 0.68 : 0.55);
    this.triggerSlowMo(0.26, 0.70);

    const blastRad = isRocketShockwave ? 13.5 : 11;
    if (this.missions) for (const c of this.missions.actors.cars) { const d = c.v.mesh.position.distanceTo(pos); if (!c.mine && !c.dead && d > 0.5 && d < blastRad) this.missions.actors.damageCar(c, 130 * (1 - d / blastRad)); }
    this.npcs.applyExplosion(pos, blastRad, this.pickups);
    this.police.applyExplosion(pos, blastRad, this.pickups);
    this.life?.applyExplosion(pos, blastRad);
    this.animals?.blast(pos, blastRad);
    this.chunkManager.tins.blast(pos.x, pos.y, pos.z, blastRad * 0.55);
    this.chunkManager.destruction.damageBuildings(pos.x, pos.z, pos.y, blastRad + 2, isRocketShockwave ? 520 : 220);
    if (this.traffic) this.traffic.threat = { x: pos.x, z: pos.z, t: this.traffic.time };

    const carDist = Math.hypot(
      this.car.mesh.position.x - pos.x,
      this.car.mesh.position.z - pos.z
    );
    if (carDist < 14 && carDist > 0.35) {
      const falloff = 1 - carDist / 14;
      const dx = (this.car.mesh.position.x - pos.x) / carDist;
      const dz = (this.car.mesh.position.z - pos.z) / carDist;
      const power = (isRocketShockwave ? 16 : 11) * falloff;
      this.car.applyCrashImpulse(
        { x: dx * power, z: dz * power },
        (isRocketShockwave ? 8.5 : 6.5) * falloff + 2.0,
        (isRocketShockwave ? 9.5 : 6.8) * falloff + 2.2
      );
      if (isRocketShockwave && !this.car.isDestroyed) {
        this.car.damage(120 * falloff, (p) => this.triggerExplosion(p, false));
      }
    }

    if (isRocketShockwave) {
      for (let i = 0; i < this.traffic.cars.length; i++) {
        const t = this.traffic.cars[i];
        if (!t.mesh.visible || t.destroyed) continue;
        const d = Math.hypot(t.mesh.position.x - pos.x, t.mesh.position.z - pos.z);
        if (d < 12) {
          this.traffic.damageCar(t, 160 * (1 - d / 12), (p) =>
            this.triggerExplosion(p, false)
          );
        }
      }
      for (let i = 0; i < this.police.units.length; i++) {
        const u = this.police.units[i];
        if (!u.active || !u.car.visible || u.carDestroyed) continue;
        const d = Math.hypot(u.car.position.x - pos.x, u.car.position.z - pos.z);
        if (d < 12) {
          this.police.damagePoliceCar(u, 180 * (1 - d / 12), (p) =>
            this.triggerExplosion(p, false)
          );
        }
      }
    }

    const activePos =
      this.mode === "car" ? this.car.mesh.position : this.player.mesh.position;
    const dist = Math.hypot(activePos.x - pos.x, activePos.z - pos.z);
    if (this.mode === "car" && dist < 3.2) {
      this.mode = "foot";
      this.car.setFirstPersonView(false);
      const ex = pos.x - Math.cos(this.car.heading) * 3.0;
      const ez = pos.z + Math.sin(this.car.heading) * 3.0;
      this.player.mesh.position.set(ex, getSurfaceY(ex, ez, pos.y), ez);
      this.player.mesh.rotation.set(0, this.car.heading, 0);
      this.player.mesh.visible = true;
      this.damagePlayer(45);
    } else if (dist < 10) {
      this.damagePlayer(Math.round((1 - dist / 10) * 55));
    }
    this.police.reportCrime(pos, 45, "kill");
  }

  // the man in the driving seat of this car, if the bullet that came through at `point` goes on into his head or chest
  bulletReachesOccupant(carMesh, point, dir) {
    const rig = carMesh.userData?.driver?.visible && carMesh.userData.driver.userData.rig;
    if (!rig) return false;
    const h = rig.head.getWorldPosition(this._occ || (this._occ = new THREE.Vector3()));
    for (const drop of [0, 0.3]) {
      const x = h.x - point.x, y = h.y - drop - point.y, z = h.z - point.z, t = x * dir.x + y * dir.y + z * dir.z;
      if (t > -0.25 && t < 2.2 && Math.hypot(x - dir.x * t, y - dir.y * t, z - dir.z * t) < 0.42) return true;
    }
    return false;
  }

  damageCarByMesh(carMesh, amount, hitPoint = null, glass = undefined, dir = null, normal = null) {
    if (hitPoint && glass !== false) {
      const gh = VehicleFactory.glassHit(carMesh, hitPoint, glass === true);
      if (gh === 2) this.holes?.hideGlassOn(carMesh);
      if (gh) {
        this.weapons.spawnBurst(hitPoint.x, hitPoint.y, hitPoint.z, gh === 2 ? 22 : 5); // glass chips / shards
        if (gh === 2) this.showToast("WINDOW SHATTERED");
      }
    }
    if (carMesh === this.car.mesh) {
      this.car.damage(amount, (p) => this.triggerExplosion(p, false));
      return;
    }
    if (this.missions?.actors.hitCar(carMesh, amount)) return;
    const tCar = this.traffic.findByMesh(carMesh);
    let killed = false;
    if (tCar && hitPoint && !tCar.driverDead && !tCar.destroyed) {
      // window-height hit near the driver's seat -> driver is shot, car loses control
      const h = carMesh.rotation.y;
      const rx = hitPoint.x - carMesh.position.x, rz = hitPoint.z - carMesh.position.z;
      const lx = rx * Math.cos(h) - rz * Math.sin(h);
      const ly = hitPoint.y - carMesh.position.y;
      if (ly > 0.7 && ly < 1.9 && Math.abs(lx) < 1.25) {
        if (this.traffic.shootDriver(tCar)) {
          killed = true;
          this.weapons.spawnBlood(hitPoint.x, hitPoint.y, hitPoint.z, { x: 0, y: 0, z: 0 }, 10);
          this.police.reportCrime(carMesh.position, 38, "kill");
          this.showToast("DRIVER SHOT - CAR OUT OF CONTROL");
        }
      }
    }
    // somebody behind that window: the glass he was shot through is splashed with his blood
    if (glass && hitPoint && dir && normal && carMesh.userData?.driver?.visible && (killed || this.bulletReachesOccupant(carMesh, hitPoint, dir))) {
      this.holes?.add(hitPoint, normal, "blood", carMesh);
      this.weapons.spawnBlood(hitPoint.x, hitPoint.y, hitPoint.z, dir, 8);
    }
    if (tCar) {
      this.traffic.damageCar(tCar, amount, (p) =>
        this.triggerExplosion(p, false)
      );
      return;
    }
    const pUnit = this.police.findUnitByCarMesh(carMesh);
    if (pUnit) {
      this.police.damagePoliceCar(pUnit, amount, (p) =>
        this.triggerExplosion(p, false)
      );
    }
  }

  syncCombatHUD() {
    useGameStore
      .getState()
      .setCombatState(this.playerHealth, this.isWasted, this.damageFlash);
  }

  // Rivers / lake: vehicles bog down & eventually sink, swimmers float at the surface
  updateWaterPhysics(delta, activePos) {
    const wet = isInWater(activePos.x, activePos.z);
    if (this.mode === "car" && !this.car.isAirVehicle()) {
      if (wet && !this.car.isAirborne && activePos.y < RIVER_WATER_Y + 0.9) {
        this.wetTime += delta;
        this.car.speed *= Math.exp(-1.7 * delta);
        this.car.vx *= Math.exp(-1.7 * delta);
        this.car.vz *= Math.exp(-1.7 * delta);
        this.waterTimer -= delta;
        if (this.waterTimer <= 0) {
          this.waterTimer = 0.22;
          this.weapons.spawnBurst(activePos.x, RIVER_WATER_Y + 0.2, activePos.z, 7);
        }
        if (this.wetTime > 3.5) this.car.damage(14 * delta, (p) => this.triggerExplosion(p, false));
        if (this.wetTime > 3.4 && this.wetTime - delta <= 3.4) this.showToast("YOUR VEHICLE IS SINKING! Get out of the water!");
      } else {
        this.wetTime = Math.max(0, this.wetTime - delta * 2);
      }
    } else if (this.mode === "foot" && !this.player.flyMode) {
      if (wet) {
        const p = this.player.mesh.position;
        p.y = RIVER_WATER_Y - 0.75;
        this.player.vx *= 0.88;
        this.player.vz *= 0.88;
        this.player.isGrounded = true;
        this.player.vy = 0;
        this.waterTimer -= delta;
        if (this.waterTimer <= 0 && Math.hypot(this.player.vx, this.player.vz) > 0.8) {
          this.waterTimer = 0.3;
          this.weapons.spawnBurst(p.x, RIVER_WATER_Y + 0.15, p.z, 4);
        }
      }
    }
  }

  // Nitro pads painted on the interstates
  updateBoostPads(delta) {
    if (this.mode !== "car" || this.car.isAirVehicle() || this.car.isAirborne) return;
    const pads = this.chunkManager.roadNetwork.boostPads;
    const p = this.car.mesh.position;
    for (let i = 0; i < pads.length; i++) {
      const b = pads[i];
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      if (dx * dx + dz * dz < b.r * b.r) {
        const max = (this.car.specs?.maxSpeed || 48) * 1.55;
        this.car.speed = Math.min(max, this.car.speed + 70 * delta);
        this.camShake = Math.max(this.camShake, 0.05);
        if (!this._padToastT || performance.now() - this._padToastT > 6000) {
          this._padToastT = performance.now();
          this.showToast("NITRO BOOST!");
        }
        return;
      }
    }
  }

  // falling bodies cannot pass through cars either
  ragdollCars(allCarMeshes) {
    const list = this.ragdolls.cars || (this.ragdolls.cars = []);
    let n = 0;
    for (let i = 0; i < allCarMeshes.length; i++) {
      const c = allCarMeshes[i];
      if (!c || !c.visible || (c === this.car.mesh && this.car.isAirVehicle())) continue;
      const P = this.player.mesh.position;
      if (Math.abs(c.position.x - P.x) > 70 || Math.abs(c.position.z - P.z) > 70) continue;
      const [hw, hl] = carHalf(c, c === this.car.mesh && this.car.isBike());
      const b = list[n] || (list[n] = {});
      b.x = c.position.x; b.y = c.position.y; b.z = c.position.z; b.cos = Math.cos(c.rotation.y); b.sin = Math.sin(c.rotation.y); b.hw = hw; b.hl = hl;
      n++;
    }
    list.length = n;
  }

  // Which part of the player the bullet's line goes through, and the point on that part facing the shooter.
  bulletWound(shot) {
    const P = this.player, p = P.mesh.position, rig = P.rig, d = shot.dir;
    const h = P.heading, fx = -Math.sin(h), fz = -Math.cos(h), rx = -fz, rz = fx;
    let zone = shot.zone, side = Math.random() < 0.5 ? -1 : 1, height = 1.15;
    if (shot.point) {
      const l2 = d.x * d.x + d.z * d.z || 1, t = ((p.x - shot.point.x) * d.x + (p.z - shot.point.z) * d.z) / l2;
      const x = shot.point.x + d.x * t - p.x, z = shot.point.z + d.z * t - p.z;
      const off = THREE.MathUtils.clamp((x * rx + z * rz) * 0.5, -0.3, 0.3);
      height = THREE.MathUtils.clamp(1.1 + (shot.point.y + d.y * t - p.y - 1.1) * 1.6, 0.25, 1.75);
      side = off < 0 ? -1 : 1;
      zone = height > 1.5 && Math.abs(off) < 0.16 ? "head" : height < 0.86 ? "leg" : Math.abs(off) > 0.19 ? "arm" : "torso";
    } else zone = zone === "head" ? "head" : ["torso", "torso", "arm", "leg"][Math.floor(Math.random() * 4)];
    const front = d.x * fx + d.z * fz < 0 ? 1 : -1;
    const part = zone === "head" ? rig.head : zone === "arm" ? (side > 0 ? rig.rightArm : rig.leftArm) : zone === "leg" ? (side > 0 ? rig.rightLeg : rig.leftLeg) : height < 1.1 ? rig.pelvis : rig.spine;
    const off = zone === "head" ? [0, 0.12, 0] : zone === "arm" ? [0, -0.14, 0] : zone === "leg" ? [0, -0.2, 0] : height < 1.1 ? [side * 0.05, 0.06, 0] : [side * 0.07, 0.24, 0];
    part.updateWorldMatrix(true, false);
    const at = part.localToWorld(new THREE.Vector3(off[0], off[1], off[2]));
    const r = zone === "torso" ? 0.14 : zone === "head" ? 0.1 : 0.06;
    at.x -= d.x * r; at.y -= d.y * r; at.z -= d.z * r;
    return { zone, side, front, at, gut: height < 1.15 };
  }

  // the part that was struck jerks back, and the body follows it
  applyHitFlinch(delta) {
    const F = this.hitFlinch;
    if (!F) return;
    F.t += delta;
    const rig = this.player.rig;
    if (F.t > 0.55 || this.mode !== "foot" || this.isWasted || this.carjackSeq || !rig) { this.hitFlinch = null; return; }
    const w = F.t < 0.07 ? Math.sin((F.t / 0.07) * Math.PI / 2) : Math.exp(-(F.t - 0.07) * 7);
    const f = F.front, s = F.side;
    if (F.zone === "head") {
      rig.head.rotation.x += 0.7 * w * f; rig.spine.rotation.x += 0.18 * w * f; rig.head.rotation.z += 0.25 * w * s;
    } else if (F.zone === "torso") {
      rig.spine.rotation.x += (F.gut ? -0.55 : 0.4) * w * (F.gut ? 1 : f);
      rig.spine.rotation.y += 0.35 * w * s; rig.head.rotation.x += (F.gut ? -0.3 : -0.2) * w;
    } else if (F.zone === "arm") {
      const arm = s > 0 ? rig.rightArm : rig.leftArm, el = s > 0 ? rig.rElbow : rig.lElbow;
      arm.rotation.x -= 0.95 * w * f; arm.rotation.z += 0.55 * w * s; if (el) el.rotation.x += 0.8 * w;
      rig.spine.rotation.y += 0.45 * w * s; rig.spine.rotation.x += 0.1 * w * f;
    } else {
      const leg = s > 0 ? rig.rightLeg : rig.leftLeg, knee = s > 0 ? rig.rKnee : rig.lKnee;
      leg.rotation.x += 0.55 * w; if (knee) knee.rotation.x -= 1.15 * w;
      rig.spine.rotation.z += 0.28 * w * s; rig.spine.rotation.x -= 0.25 * w;
    }
  }

  // smoke off sliding tyres, how slippery the road is for the next frame, and a bike sliding out from under
  tyreEffects(delta) {
    const c = this.car, snow = this.snowFX?.k || 0, wet = this.rainFX?.wet || 0;
    c.surfaceGrip = Math.max(0.42, 1 - 0.3 * wet - 0.5 * snow);
    if (this.mode !== "car" || c.bikeDown > 0) return;
    if (c.isDrifting && (this._tyreSmoke = (this._tyreSmoke || 0) - delta) <= 0) {
      this._tyreSmoke = 0.03;
      const p = c.mesh.position, back = c.isBike() ? 0.7 : 1.35, half = c.isBike() ? 0 : 0.85;
      const s = Math.sin(c.heading), k = Math.cos(c.heading);
      for (const side of half ? [-1, 1] : [0]) this.vehicleFX.emitTyreSmoke(p.x + s * back + k * half * side, p.y, p.z + k * back - s * half * side, wet > 0.3 || snow > 0.3);
    }
    if (c.slidOut) { c.slidOut = false; this.crashPlayerBike(c.vx, c.vz, Math.hypot(c.vx, c.vz) * 0.6); }
  }

  /** True when the blow landed. God mode only keeps the health: he still flinches, reels and falls. */
  damagePlayer(amount, shot, guardable = true) {
    if (this.mode === "foot" && this.player.isRolling() && !this.isWasted && !this.finisherSeq) {
      // perfect dodge: rolled right into an incoming hit -> brief bullet-time
      if (performance.now() / 1000 - (this._lastPerfectDodge || -9) > 2.5 && amount >= 5) {
        this._lastPerfectDodge = performance.now() / 1000;
        this.triggerSlowMo(0.35, 0.45);
        this.player.critNext = true; // next strike after a perfect dodge is a counter-crit
        this.showToast("PERFECT DODGE! (counter ready)");
      }
      return;
    }
    if (
      this.isWasted ||
      this.missions?.cut ||
      this.finisherSeq
    ) {
      return;
    }
    if (guardable && this.mode === "foot" && this.player.parryT > 0 && amount < 70) {
      // PERFECT PARRY: negate the blow, spark, bullet-time, then an automatic critical riposte
      const P = this.player;
      P.parryT = 0;
      this.camShake = Math.max(this.camShake, 0.3);
      this.hitFov = Math.max(this.hitFov, 6);
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.09);
      this.weapons.spawnBurst(P.mesh.position.x - Math.sin(P.heading) * 0.9, P.mesh.position.y + 1.3, P.mesh.position.z - Math.cos(P.heading) * 0.9, 18);
      this.triggerSlowMo(0.3, 0.4);
      this.showToast("PARRY!");
      this.addRage(8);
      this.timers.push({
        t: 0.2,
        fn: () => {
          if (this.mode !== "foot" || this.isWasted || this.carjackSeq || P.hitStun > 0 || !this._onMeleeHit) return;
          P.critNext = true;
          P.activeStrike = null;
          P.triggerCustomClip(P.fresh(P.moveSet().open.L.fwd, "riposte"), this.camYaw, () => this.getMeleeTargets(), this._onMeleeHit);
        },
      });
      return;
    }
    if (guardable && this.mode === "foot" && this.player.blocking && amount < 40) {
      // guarded: soak 80% of the hit, spark + tiny shake
      amount = Math.max(1, Math.round(amount * 0.2));
      this.camShake = Math.max(this.camShake, 0.06);
      this.weapons.spawnBurst(
        this.player.mesh.position.x,
        this.player.mesh.position.y + 1.3,
        this.player.mesh.position.z,
        6
      );
    }
    if (!this.cheats?.godMode) this.playerHealth = Math.max(0, this.playerHealth - amount);
    this.gang?.playerHurt();
    const hole = shot && this.mode === "foot" && this.player.rig?.spine && !this.carjackSeq ? this.bulletWound(shot) : null;
    if (hole) { // the wound, the spurt and the jerk are all at the place the bullet went in
      BloodFX.woundAt(this.player.rig, hole.at, shot.dir, amount * 1.4, "pistol");
      this.weapons.spawnBlood(hole.at.x, hole.at.y, hole.at.z, shot.dir, 7);
      this.hitFlinch = { t: 0, zone: hole.zone, side: hole.side, front: hole.front, gut: hole.gut };
      this.player.vx += shot.dir.x * 1.4;
      this.player.vz += shot.dir.z * 1.4;
      if (hole.zone === "head") this.camShake = Math.max(this.camShake, 0.32);
    } else if (amount > 2) {
      BloodFX.wound(this.player.rig, ["torso", "torso", "arm", "leg", "head"][Math.floor(Math.random() * 5)], amount);
    }
    if (amount > 2 && this.mode === "foot") BloodFX.groundBlood(this.player.mesh.position.x, this.player.mesh.position.y, this.player.mesh.position.z, shot?.dir || { x: 0, z: 0 }, amount > 20 ? 2 : 1, 0.9);
    this.damageFlash = 1.0;
    this.audio?.impact(1.2);
    this.camShake = Math.max(this.camShake, 0.14);
    if (this.mode === "foot") { this.player.cancelGesture?.(true); if (!hole && !shrugsOff(this.player, this.npcs?.clock || 0)) this.player.anim.playImpact("impact_head_snap"); }

    if (this.playerHealth <= 0) {
      this.isWasted = true;
      this.wastedTimer = 3.2;
      this.network?.notifyDied();
      if (this.carjackSeq?.ref) this.carjackSeq.ref.lifting = false;
      this.carjackSeq = null;
      this.finisherSeq = null;
      this.car.setFirstPersonView(false);
      if (this.player.rig?.head) this.player.rig.head.visible = true;
      if (this.mode === "foot") {
        // his own body falls (face, hair, clothes), not a stand-in
        const P = this.player;
        P.mesh.visible = true;
        this.playerBody = this.ragdolls.spawn(
          P.mesh.position,
          P.heading,
          { x: (Math.random() - 0.5) * 8, y: 4, z: (Math.random() - 0.5) * 8 },
          {},
          "torso",
          P.rig,
          { sourceType: "pistol", drive: { rig: P.rig, anim: P.anim, mesh: P.mesh } }
        );
      }
    }
    this.syncCombatHUD();
    return amount > 0;
  }

  getAllCarMeshes() {
    const list = this._carMeshBuf;
    list.length = 0;
    list.push(this.car.mesh);

    const units = this.police.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.active && u.car.visible) list.push(u.car);
    }
    const trafficCars = this.traffic.cars;
    for (let i = 0; i < trafficCars.length; i++) {
      if (trafficCars[i].mesh.visible) list.push(trafficCars[i].mesh);
    }
    this.parked?.meshes(list);
    if (this.missions) for (const c of this.missions.actors.cars) if (!c.mine && c.v.mesh.visible) list.push(c.v.mesh);
    return list;
  }

  getLifeTargets() {
    const a = this.life.getTargets();
    const b = this.gang ? this.gang.targets : null, c = this.biz?.life.targets;
    const out = this._lifeBuf || (this._lifeBuf = []);
    out.length = 0;
    for (let i = 0; i < a.length; i++) out.push(a[i]);
    if (b) for (let i = 0; i < b.length; i++) out.push(b[i]);
    if (c) for (let i = 0; i < c.length; i++) out.push(c[i]);
    this.animals?.shootable(out);
    return out;
  }

  getMeleeTargets() {
    const targets = this._meleeTargetBuf;
    const pool = this._meleeTargetPool;
    targets.length = 0;
    let count = 0;

    const pushTarget = (type, ref, pos) => {
      let slot = pool[count];
      if (!slot) {
        slot = { type: "", ref: null, pos: null };
        pool[count] = slot;
      }
      slot.type = type;
      slot.ref = ref;
      slot.pos = pos;
      targets.push(slot);
      count++;
    };

    const npcs = this.npcs.npcs;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (n.friend || n.inCar) continue; // his own men in a mission, or somebody behind a wheel
      if (
        (n.mesh.visible || n.liveRagdoll) &&
        n.state !== "respawning" &&
        n.state !== "dying" &&
        n.state !== "finisher_locked"
      ) {
        pushTarget("npc", n, n.mesh.position);
      } else if (n.corpse) {
        pushTarget("corpse", n, n.mesh.position); // dead bodies can be punched / kicked around
      }
    }

    // somebody riding a motorbike in traffic can be knocked off it
    for (const c of this.traffic.cars) {
      if (c.type === "bike" && !c.fallen && !c.destroyed && !c.driverDead && c.mesh.visible) pushTarget("biker", c, c.mesh.position);
    }

    // bodies of police / gang / crime-scene NPCs / bike riders lying on the ground can be punched and kicked too
    const rgs = this.ragdolls?.ragdolls;
    if (rgs) for (let i = 0; i < rgs.length; i++) {
      const r = rgs[i];
      if (r.active && r.drive && !r.isLive && r.drive.mesh) pushTarget("driven", r, r.drive.mesh.position);
    }

    const lifeT = this.getLifeTargets();
    for (let i = 0; i < lifeT.length; i++) pushTarget("extra", lifeT[i], lifeT[i].pos);

    const rem = this.network.getShootables(); // real players (not allies, not downed)
    for (let i = 0; i < rem.length; i++) pushTarget("remote", rem[i], rem[i].pos);

    const units = this.police.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (
        u.active &&
        (u.officer.visible || u.liveRagdoll) &&
        (u.officerState === "combat" ||
          u.officerState === "stagger" ||
          u.officerState === "knockdown" ||
          u.officerState === "getup" ||
          u.officerState === "downed")
      ) {
        pushTarget("cop", u, u.officer.position);
      }
    }
    return targets;
  }

  resolveEntityCollisions(allCarMeshes) {
    const actors = this._actorBuf;
    const pool = this._actorPool;
    actors.length = 0;
    let count = 0;

    const pushActor = (pos, height, fixed, busy = false) => {
      let slot = pool[count];
      if (!slot) {
        slot = { pos: null, radius: 0.42, height: 1.75, fixed: false };
        pool[count] = slot;
      }
      slot.pos = pos;
      slot.radius = 0.42;
      slot.height = height;
      slot.fixed = fixed;
      slot.busy = busy; // vaulting, getting in or out of a car
      slot.berth = 0.34;
      slot.x0 = pos.x; slot.z0 = pos.z;
      actors.push(slot);
      count++;
    };

    const npcs = this.npcs.npcs;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (
        !n.mesh.visible ||
        n.inCar ||
        n.state === "respawning" ||
        n.state === "dying" ||
        n.state === "finisher_locked"
      )
        continue;
      const isLow = n.state === "downed" || n.state === "knockdown";
      pushActor(n.mesh.position, isLow ? 0.85 : 1.75, isLow, !!(n.vault || n.perch));
      if (n.state === "stagger" || n.state === "blocking" || n.state === "aggro" || n.state === "getup") actors[actors.length - 1].berth = 0.55;
    }

    const units = this.police.units;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (
        !u.active ||
        !u.officer.visible ||
        (u.officerState !== "combat" &&
          u.officerState !== "stagger" &&
          u.officerState !== "knockdown" &&
          u.officerState !== "getup" &&
          u.officerState !== "downed")
      ) {
        continue;
      }
      const isLow =
        u.officerState === "downed" || u.officerState === "knockdown";
      pushActor(u.officer.position, isLow ? 0.85 : 1.75, isLow, !!u.vault);
    }

    if (
      this.mode === "foot" &&
      this.player.mesh.visible &&
      !this.carjackSeq &&
      !this.finisherSeq
    ) {
      const pPos = this.player.mesh.position;
      const pRadius = 0.42;

      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (Math.abs(pPos.y - a.pos.y) >= a.height) continue;

        const minDist = pRadius + a.radius;
        const dx = pPos.x - a.pos.x;
        const dz = pPos.z - a.pos.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const overlap = minDist - dist;
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;

          if (this.player.inCover) {
            a.pos.x -= nx * overlap;
            a.pos.z -= nz * overlap;
          } else if (a.fixed) {
            pPos.x += nx * overlap;
            pPos.z += nz * overlap;
          } else {
            pPos.x += nx * overlap * 0.65;
            pPos.z += nz * overlap * 0.65;
            a.pos.x -= nx * overlap * 0.35;
            a.pos.z -= nz * overlap * 0.35;
          }
        }
      }

      if (!this.player.inCover) {
        const r = 0.46;
        for (let i = 0; i < allCarMeshes.length; i++) {
          const car = allCarMeshes[i];
          if (!car || !car.visible) continue;
          if (Math.abs(pPos.y - car.position.y) >= 2.1) continue;

          const dx = pPos.x - car.position.x;
          const dz = pPos.z - car.position.z;
          if (dx * dx + dz * dz > 49) continue;

          const rot = car.rotation.y;
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);

          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;

          const isBikeMesh = car === this.car.mesh && this.car.isBike();
          const [halfW, halfL] = carHalf(car, isBikeMesh);

          const cx = Math.max(-halfW, Math.min(lx, halfW));
          const cz = Math.max(-halfL, Math.min(lz, halfL));
          const dlx = lx - cx;
          const dlz = lz - cz;
          const dSq = dlx * dlx + dlz * dlz;

          if (dSq < r * r) {
            let pushX = 0;
            let pushZ = 0;
            if (dSq < 1e-6) {
              const penX = halfW - Math.abs(lx);
              const penZ = halfL - Math.abs(lz);
              if (penX < penZ) pushX = (lx >= 0 ? 1 : -1) * (penX + r);
              else pushZ = (lz >= 0 ? 1 : -1) * (penZ + r);
            } else {
              const dist = Math.sqrt(dSq);
              const overlap = r - dist;
              pushX = (dlx / dist) * overlap;
              pushZ = (dlz / dist) * overlap;
            }
            pPos.x += pushX * cos + pushZ * sin;
            pPos.z += -pushX * sin + pushZ * cos;
          }
        }
      }

      if (!this.player.inCover && !this.player.parkour?.crossing) {
        const wallCol = this.chunkManager.resolveCollision(
          pPos.x,
          pPos.z,
          0.58,
          pPos.y
        );
        if (wallCol.hit) {
          pPos.x = wallCol.x;
          pPos.z = wallCol.z;
        }
      }
    }

    // nobody stands inside a car
    for (let c = 0; c < allCarMeshes.length; c++) {
      const car = allCarMeshes[c];
      if (!car || !car.visible) continue;
      let hw = 0, hl = 0, cos = 0, sin = 0;
      for (let i = 0; i < actors.length; i++) {
        const a = actors[i];
        if (a.fixed || a.busy) continue;
        const dx = a.pos.x - car.position.x, dz = a.pos.z - car.position.z;
        if (dx * dx + dz * dz > 49 || Math.abs(a.pos.y - car.position.y) >= 2.1) continue;
        if (!hw) { [hw, hl] = carHalf(car, false); cos = Math.cos(car.rotation.y); sin = Math.sin(car.rotation.y); }
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos, r = a.berth;
        const px = hw + r - Math.abs(lx), pz = hl + r - Math.abs(lz);
        if (px <= 0 || pz <= 0) continue;
        const mx = px < pz ? (lx >= 0 ? px : -px) : 0, mz = px < pz ? 0 : lz >= 0 ? pz : -pz;
        a.pos.x += mx * cos + mz * sin;
        a.pos.z += -mx * sin + mz * cos;
      }
    }

    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      for (let j = i + 1; j < actors.length; j++) {
        const b = actors[j];
        if (Math.abs(a.pos.y - b.pos.y) >= 1.75) continue;
        const minDist = a.radius + b.radius;
        const dx = a.pos.x - b.pos.x;
        const dz = a.pos.z - b.pos.z;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const overlap = (minDist - dist) * 0.5;
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;

          if (!a.fixed) {
            a.pos.x += nx * overlap;
            a.pos.z += nz * overlap;
          }
          if (!b.fixed) {
            b.pos.x -= nx * overlap;
            b.pos.z -= nz * overlap;
          }
        }
      }
    }
    // whoever was pushed aside must not end up in a wall; the others are looked at now and then (people who stand still)
    const turn = (this._wallTurn = ((this._wallTurn | 0) + 1) & 15);
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.busy || (a.pos.x === a.x0 && a.pos.z === a.z0 && (i & 15) !== turn)) continue;
      const w = this.chunkManager.resolveCollision(a.pos.x, a.pos.z, 0.4, a.pos.y);
      if (!w.hit) continue;
      const f = this.chunkManager.resolveCollision(w.x, w.z, 0.2, a.pos.y).hit ? this.chunkManager.freeNear(a.pos.x, a.pos.z, 0.45, a.pos.y) : w; // caught in a gap
      if (f) { a.pos.x = f.x; a.pos.z = f.z; }
    }
  }

  addRage(v) {
    if (this.rageT > 0) return;
    const before = this.rage;
    this.rage = Math.min(100, this.rage + v);
    if (before < 100 && this.rage >= 100) this.showToast("RAGE READY - PRESS T");
  }

  runTimers(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) {
        this.timers.splice(i, 1);
        t.fn();
      }
    }
    if (this.rageT > 0) {
      this.rageT -= dt;
      if (this.rageT <= 0) {
        this.player.superPunch = false;
        this.showToast("RAGE FADES");
      }
    }
  }

  // radial knock-back of everything near (x,z): used by slam & rage
  shockwave(cx, cz, y, radius, power, dmg, bldg) {
    this.camShake = Math.max(this.camShake, 0.85);
    this.hitFov = Math.max(this.hitFov, 9);
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.09);
    const ds = this.chunkManager.destruction;
    this.chunkManager.tins.blast(cx, y, cz, radius * 0.7);
    ds.spawnDust(cx, y + 0.3, cz, 12, radius * 0.7, 2);
    ds.spawnDebris(cx, y + 0.2, cz, 26, [0.5, 0.48, 0.45], 9, 0, 0, 0.35);
    ds.damageBuildings(cx, cz, y, radius * 0.8, bldg);
    this.weapons.spawnBurst(cx, y + 0.6, cz, 22);
    const ts = this.getLifeTargets();
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      const dx = t.pos.x - cx;
      const dz = t.pos.z - cz;
      const d = Math.hypot(dx, dz);
      if (d > radius + (t.radius || 0)) continue;
      const f = 1 - Math.min(1, d / (radius + 0.001));
      t.onHit(dmg * f + 20, { x: dx / (d || 1), z: dz / (d || 1) }, "torso", true, { kb: power * (0.4 + f), heavy: true, up: f > 0.55 });
    }
    this.npcs.applyExplosion({ x: cx, y, z: cz }, radius * 0.9, this.pickups);
  }

  doChargedSlam(onMeleeHit) {
    const ok = this.player.triggerCustomClip("heavy_slam", this.camYaw, () => this.getMeleeTargets(), onMeleeHit);
    if (!ok) return;
    this.showToast("TITAN SLAM!");
    this.timers.push({
      t: 0.46,
      fn: () => {
        const p = this.player.mesh.position;
        const h = this.player.heading;
        this.shockwave(p.x - Math.sin(h) * 1.7, p.z - Math.cos(h) * 1.7, p.y, 7.5, 24, 70, 380);
      },
    });
  }

  activateRage() {
    if (this.rage < 100 || this.rageT > 0 || this.mode !== "foot" || this.isWasted) return;
    this.rage = 0;
    this.rageT = 10;
    this.player.superPunch = true;
    this.player.anim.playAction("rage_roar");
    this.triggerSlowMo(0.3, 0.9);
    this.hitFov = 12;
    this.showToast("SPARTAN RAGE! (10s)");
    this.timers.push({
      t: 0.55,
      fn: () => {
        const p = this.player.mesh.position;
        this.shockwave(p.x, p.z, p.y, 13, 22, 45, 500);
      },
    });
  }

  findExecutable(pos) {
    let best = null;
    let bd = 5.2;
    const ms = this.life.monsters;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      if (!m.active || !canExecute(m)) continue;
      const d = Math.hypot(m.pos.x - pos.x, m.pos.z - pos.z);
      if (d < bd) {
        bd = d;
        best = m;
      }
    }
    return best;
  }

  executeMonsterSeq(m) {
    const p = this.player.mesh.position;
    const dx = m.pos.x - p.x;
    const dz = m.pos.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    this.player.heading = Math.atan2(-dx, -dz);
    this.player.mesh.rotation.y = this.player.heading;
    this.player.activeStrike = null;
    this.player.anim.playAction("heavy_slam", { speed: 1.25 });
    this.hitFov = 8;
    this.timers.push({
      t: 0.4,
      fn: () => {
        if (m.dead || !m.active) return;
        executeMonster(this.life, m, dx / d, dz / d);
        this.triggerSlowMo(0.2, 1.0);
        this.camShake = Math.max(this.camShake, 0.95);
        this.hitFov = 14;
        this.hitStopTimer = 0.14;
        this.addRage(15);
        this.showToast("EXECUTION!");
      },
    });
  }

  handleMeleeImpact(
    activePos,
    target,
    dmg,
    dir,
    kb,
    hitZone,
    impactClip,
    isHeavy,
    ragdollDelay = 0.24
  ) {
    const bi = this.player.blowInfo;
    const meleeGore = { sourceType: "melee", hold: bi.hold, launch: bi.launch,
      moveId: bi.moveId, heavy: isHeavy, followThrough: bi.followThrough };
    if (bi.hold && target.type !== "remote") dmg *= 0.55; // fists wear a man down, they do not drop him in two
    if (target?.pos) this.audio?.punch(!!isHeavy, target.pos);
    if (target.type === "remote") {
      // another real player: effects now, the server decides the damage
      this.weapons.spawnBlood(target.pos.x, target.pos.y + 1.2, target.pos.z, dir, isHeavy ? 14 : 8);
      this.camShake = Math.max(this.camShake, isHeavy ? 0.2 : 0.1);
      this.network.reportHit(target.ref.sid, this.player.activeWeapon, hitZone === "head" ? "head" : "torso", 1);
      return;
    }
    {
      const cc = this.player.comboCount;
      const ranks = [[6, "BRUTAL!"], [12, "SAVAGE!"], [20, "UNSTOPPABLE!"], [30, "LEGENDARY!"]];
      if (cc < 3) this._rankIdx = 0;
      const nx = ranks[this._rankIdx || 0];
      if (nx && cc >= nx[0]) {
        this.showToast(nx[1]);
        this._rankIdx = (this._rankIdx || 0) + 1;
        this.addRage(6);
      }
    }
    const swordDef = this.player.getActiveWeaponDef();
    if (swordDef.isSword && target.pos) {
      // blade impact: sparks + slash blood, heavier feel
      const px = target.pos.x, py = target.pos.y + 1.2, pz = target.pos.z;
      this.weapons.spawnBurst(px, py, pz, 14);
      this.weapons.spawnBlood(px, py, pz, dir, isHeavy ? 18 : 11);
      this.hitStopTimer = Math.max(this.hitStopTimer, isHeavy ? 0.1 : 0.06);
      this.camShake = Math.max(this.camShake, isHeavy ? 0.4 : 0.2);
      this.hitFov = Math.max(this.hitFov, isHeavy ? 7 : 3.5);
      if (isHeavy) this.chunkManager.destruction.spawnDebris(px, target.pos.y + 0.2, pz, 6, [0.6, 0.55, 0.5], 6, dir.x, dir.z, 0.25);
    }

    if (target.type === "corpse") {
      if (this.npcs.hitCorpse(target.ref, dir, kb, hitZone === "head" ? "head" : "torso", meleeGore, dmg)) {
        this.weapons.spawnBlood(target.pos.x, target.pos.y + 0.3, target.pos.z, dir, isHeavy ? 10 : 6);
        this.camShake = Math.max(this.camShake, isHeavy ? 0.16 : 0.08);
      }
      return;
    }

    if (target.type === "biker") {
      if (this.traffic.knockOffBike(target.ref, dir, isHeavy)) {
        this.weapons.spawnBlood(target.pos.x, target.pos.y + 1.25, target.pos.z, dir, isHeavy ? 12 : 7);
        this.hitStopTimer = Math.max(this.hitStopTimer, isHeavy ? 0.085 : 0.05);
        this.camShake = Math.max(this.camShake, isHeavy ? 0.3 : 0.16);
        this.addRage(5);
      }
      return;
    }

    if (target.type === "driven") {
      if (this.ragdolls.hitDriven(target.ref, dir, kb, hitZone === "head" ? "head" : "torso", meleeGore, dmg)) {
        this.weapons.spawnBlood(target.pos.x, target.pos.y + 0.3, target.pos.z, dir, isHeavy ? 10 : 6);
        this.camShake = Math.max(this.camShake, isHeavy ? 0.16 : 0.08);
      }
      return;
    }

    if (target.type === "extra") {
      const e = target.ref;
      const clipId = this.player.activeStrike?.clip?.id || "";
      const up = /upper|_rise|rising|bolo|fly_knee|knee_flying|gs_drag/.test(clipId);
      const res = e.onHit(dmg * (this.player.superPunch ? 2.5 : 1.2), dir, hitZone === "head" ? "head" : "torso", true, { ...meleeGore, kb, up });
      if (res?.dodged) {
        return;
      }
      if (res?.blocked) {
        this.weapons.spawnBurst(target.pos.x, target.pos.y + 1.35, target.pos.z, 10);
        this.hitStopTimer = 0.03;
        this.camShake = Math.max(this.camShake, 0.08);
        return;
      }
      const big = isHeavy || kb >= 16;
      this.hitStopTimer = big ? 0.085 : 0.045;
      this.camShake = Math.max(this.camShake, big ? 0.32 : 0.15);
      this.hitFov = Math.max(this.hitFov, big ? 6 : 2.5);
      this.addRage(big ? 7 : 4);
      this.weapons.spawnBlood(target.pos.x, target.pos.y + 1.15, target.pos.z, dir, big ? 14 : 8);
      if (up) this.triggerSlowMo(0.4, 0.25);
      return;
    }

    if (target.type === "npc") {
      const wasAlive = target.ref.hp > 0;
      this.npcs.markPlayerHit(target.ref);
      const res = this.npcs.damageNPC(
        target.ref,
        dmg,
        dir,
        kb,
        this.pickups,
        hitZone,
        impactClip,
        ragdollDelay,
        true,
        meleeGore
      );
      if (res?.dodged) return;
      if (res?.blocked) {
        this.weapons.spawnBurst(
          target.pos.x,
          target.pos.y + 1.35,
          target.pos.z,
          10
        );
        this.hitStopTimer = 0.03;
        this.camShake = 0.08;
        return;
      }
      this.addRage(isHeavy ? 6 : 3);
      this.hitFov = Math.max(this.hitFov, isHeavy ? 4 : 1.5);
      this.hitStopTimer = isHeavy ? 0.055 : 0.035;
      this.camShake = isHeavy ? 0.22 : 0.11;
      this.weapons.spawnBlood(
        target.pos.x,
        target.pos.y + 1.15,
        target.pos.z,
        dir,
        isHeavy ? 14 : 8
      );
      const killed = wasAlive && target.ref.hp <= 0;
      if (killed && (isHeavy || this.player.comboCount >= 4)) {
        this.triggerSlowMo(0.28, 0.65);
      }
      this.police.reportCrime(
        activePos,
        killed ? 22 : 9,
        killed ? "kill" : "minor"
      );
    } else {
      const wasAlive = target.ref.hp > 0;
      const res = this.police.damageOfficer(target.ref, dmg, dir, kb, this.pickups,
        hitZone, impactClip, ragdollDelay, meleeGore);
      if (res?.dodged) return;
      this.hitStopTimer = isHeavy ? 0.055 : 0.035;
      this.camShake = isHeavy ? 0.22 : 0.11;
      this.weapons.spawnBlood(
        target.pos.x,
        target.pos.y + 1.15,
        target.pos.z,
        dir,
        isHeavy ? 14 : 8
      );
      const killed = wasAlive && target.ref.hp <= 0;
      if (killed && (isHeavy || this.player.comboCount >= 4)) {
        this.triggerSlowMo(0.28, 0.65);
      }
      this.police.reportCrime(activePos, killed ? 50 : 20, "cop");
    }
  }

  handleModeToggle() {
    const fPressed = this.input.isPressed("KeyF");
    if (
      fPressed &&
      !this.fKeyWasPressed &&
      !this.carjackSeq &&
      !this.finisherSeq
    ) {
      if (this.mode === "car") {
        this.mode = "foot";
        this.car.setFirstPersonView(false);
        const carPos = this.car.mesh.position;
        const gy = getSurfaceY(carPos.x, carPos.z, carPos.y);
        const exitOffset = this.car.isAirVehicle()
          ? 3.4
          : this.car.isBike()
            ? 1.5
            : 2.3;

        const exitSpeed = this.car.isAirVehicle() ? 0 : Math.abs(this.car.speed);
        const exitFwd = Math.sign(this.car.speed) || 1;
        if (!this.car.isAirVehicle()) {
          if (exitSpeed > 9) { this.car.speed *= 0.95; this.car.runawayT = 6; }
          else this.car.speed = this.car.speed * 0.4;
          this.car.setDoorOpen(true);
          setTimeout(() => { if (!this.carjackSeq) this.car.setDoorOpen(false); }, 650);
        }

        const cabZ = this.car.isAirVehicle() ? 0 : REAL_SEAT[this.car.vehicleType]?.z ?? 0, ahead = cabZ < -1 ? cabZ + 0.15 : 0;
        const ex = carPos.x - Math.cos(this.car.heading) * exitOffset + Math.sin(this.car.heading) * ahead;
        const ez = carPos.z + Math.sin(this.car.heading) * exitOffset + Math.cos(this.car.heading) * ahead;
        const exitY = Math.max(getSurfaceY(ex, ez, carPos.y), carPos.y);
        this.player.mesh.position.set(ex, exitY, ez);
        this.player.isGrounded = exitY <= gy + 0.45;
        this.player.vy = 0;
        this.player.heading = this.car.heading;
        this.player.mesh.rotation.set(0, this.car.heading, 0);
        this.player.mesh.visible = true;
        this.player.gunSocket.visible = this.player.getActiveWeaponDef().isGun && this.player.activeWeapon !== 'fists';
        if (this.player.rig?.head) {
          this.player.rig.head.visible = this.cameraMode !== "first";
        }
        this.player.inCover = false;
        this.player.isCrouching = false;
        this.player.activeStrike = null;
        this.player.queuedAttack = null;
        this.player.vx = 0;
        this.player.vz = 0;
        this.camYaw = this.car.heading;
        this.camPitch = 0.08;
        if (exitSpeed > 9) {
          // bailing out of a moving car: tumble along the road
          const h = this.car.heading;
          const outX = -Math.cos(h), outZ = Math.sin(h); // out through the driver's door
          this.player.mesh.scale.setScalar(1);
          this.startPlayerRagdoll(-Math.sin(h) * exitSpeed * 0.45 * exitFwd + outX * 4.5, -Math.cos(h) * exitSpeed * 0.45 * exitFwd + outZ * 4.5, 3.0, Math.min(26, exitSpeed * 0.6));
        } else if (this.car.isBike() && exitSpeed < 5 && this.cameraMode !== "first" && !this.car.isDestroyed && !this.car.isAirborne) { this.car.speed = 0; startBikeExit(this); }
        else if (!this.car.isAirVehicle() && !this.car.isBike() && this.cameraMode !== "first" && !this.car.isDestroyed) startCarExit(this);
      } else {
        const pPos = this.player.mesh.position;
        const target = this.nearestVehicle(pPos);
        if (target?.kind === "traffic" || target?.kind === "police") {
          target.ref.isHijackFrozen = true;
          if (target.kind === "traffic") target.ref.currentSpeed = 0;
        }
        if (target) {
          if (this.player.rig?.head) this.player.rig.head.visible = true;
          const h = target.carMesh.rotation.y;
          // a truck's cab sits far ahead of its middle: stand at the cab door, not at the box
          const seatZ = REAL_SEAT[target.kind === "own" ? this.car.vehicleType : target.carMesh.userData?.type]?.z ?? 0;
          const ahead = seatZ < -1 ? seatZ + 0.15 : 0;
          const doorX = target.carMesh.position.x - Math.cos(h) * 1.65 + Math.sin(h) * ahead;
          const doorZ = target.carMesh.position.z + Math.sin(h) * 1.65 + Math.cos(h) * ahead;
          const doorPos = new THREE.Vector3(
            doorX,
            getSurfaceY(doorX, doorZ, target.carMesh.position.y),
            doorZ
          );
          const drvGrp = target.kind !== "own" && target.kind !== "parked" && target.kind !== "prop" ? target.carMesh.userData?.driver : null;
          const useRig = !!(drvGrp && drvGrp.userData?.rig);
          this.carjackSeq = {
            ...target,
            useRig,
            drvGrp,
            elapsed: 0,
            duration: target.kind === "own" ? 0.45 : useRig ? 2.85 : 0.92,
            doorPos,
            carHeading: h,
            pulledDriver: false,
          };
          this.player.inCover = false;
          this.player.isCrouching = false;
          this.player.activeStrike = null;
          // motorbikes get their own choreography: heave a fallen bike upright, yank a rider off, swing a leg over the seat
          if (target.kind === "own" ? this.car.isBike() : (target.ref.type || target.carMesh.userData?.type) === "bike") {
            if (target.ref.fallen) this.carjackSeq.useRig = false;
            this.carjackSeq.bike = true;
            this.carjackSeq.duration = 99;
          } else if ((target.kind !== "own" || !this.car.isAirVehicle()) && hasDoor(this.carjackSeq) && (useRig || !drvGrp)) {
            this.carjackSeq.doors = true; // everything with a driver's door: walk round, open it, climb in
            this.carjackSeq.duration = 99;
            if (target.kind === "own") { this.car.speed *= 0.2; this.car.runawayT = 0; }
          }
        }
      }
    }
    this.fKeyWasPressed = fPressed;
  }

  // player on a bike hits something hard: thrown off in a ragdoll, the bike drops and slides on its side
  crashPlayerBike(vx, vz, impact = 10) {
    const car = this.car;
    if (this.mode !== "car" || !car.isBike() || car.bikeDown || this.carjackSeq || this.isWasted) return;
    const sp = Math.hypot(vx, vz);
    const cp = car.mesh.position;
    const P = this.player;
    this.mode = "foot";
    car.setFirstPersonView(false);
    P.mesh.position.set(cp.x, cp.y + 0.8, cp.z);
    P.heading = car.heading;
    P.mesh.rotation.set(0, car.heading, 0);
    P.mesh.visible = true;
    P.isGrounded = false;
    if (P.rig?.head) P.rig.head.visible = true;
    car.crashBike(Math.random() < 0.5 ? -1 : 1);
    car.speed = Math.min(22, Math.max(5, sp * 0.55)) * (Math.sign(car.speed) || 1);
    car.runawayT = 4;
    this.weapons.spawnBurst(cp.x, cp.y + 0.4, cp.z, 12);
    this.showToast("BIKE CRASH!");
    this.startPlayerRagdoll(vx * 0.8, vz * 0.8, 4.2 + Math.min(3, impact * 0.12), Math.min(32, 6 + impact * 1.2));
  }

  // AI biker thrown from a traffic bike (crash or gunshot): real ragdoll, the bike keeps sliding on its side
  spawnBikerRagdoll(c, vx, vz, killed) {
    const m = c.mesh;
    m.updateMatrixWorld(true);
    const pos = new THREE.Vector3(0, 0.95, 0.35);
    m.localToWorld(pos);
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    // the rider's OWN character (face, hair, clothes) tumbles off the bike; it goes back on the bike afterwards
    const rig = m.userData.driver?.userData?.rig || null;
    let drive = null;
    if (rig) {
      const g = rig.group;
      const saved = { parent: g.parent, pos: g.position.clone(), rot: g.rotation.clone(), scl: g.scale.clone() };
      const anim = new AnimationController(rig);
      drive = {
        rig,
        anim,
        mesh: g,
        onEnd: () => {
          g.parent?.remove(g);
          saved.parent?.add(g);
          g.position.copy(saved.pos);
          g.rotation.copy(saved.rot);
          g.scale.copy(saved.scl);
          g.visible = true;
          applyBikePose(rig, 0.45, 0);
        },
      };
    }
    const ragSpawnRig = rig;
    if (rig) this.scene.attach(rig.group);
    // the machine falls to one side and slides on; the rider is flung out the OTHER side so he never ends up under it
    const sd = c.fallen?.side || 1;
    const sx = Math.cos(m.rotation.y), sz = -Math.sin(m.rotation.y);
    pos.x -= sd * sx * 0.35; pos.z -= sd * sz * 0.35;
    this.ragdolls.spawn(
      pos,
      m.rotation.y,
      { x: vx * 0.9 - sd * sx * 3.4, y: 4.5, z: vz * 0.9 - sd * sz * 3.4 },
      {
        shirt: pick([0x2563eb, 0x16a34a, 0xdc2626, 0xf59e0b, 0x0f766e, 0x111827]),
        pants: pick([0x1b2028, 0x1e3a8a, 0x3f3f46]),
        skin: pick([0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524]),
        hair: pick([0x1c1614, 0x4a3222, 0x222222]),
        hasGlasses: false,
      },
      "torso",
      ragSpawnRig,
      { sourceType: killed ? "pistol" : "car", isUnconscious: !killed, drive }
    );
    this.weapons.spawnBurst(m.position.x, m.position.y + 0.5, m.position.z, 8);
    this.police.reportCrime(m.position, killed ? 38 : 14, killed ? "kill" : "minor");
  }

  updateRoadDust(delta, pos, rain) {
    const cm = this.chunkManager, fx = cm.destruction, P = this.player, c = this.car;
    fx.dryGround = !cm.activeInterior && !this.currentInterior && rain < 0.1 &&
      this.rainFX.wet < 0.16 && this.snowFX.k < 0.05;
    const driving = this.mode === "car";
    const landed = this._dustAirborne && P.isGrounded && !driving;
    this._dustAirborne = !driving && !P.isGrounded && P.vy < -3;
    if (!fx.dryGround || this.carjackSeq || this.isWasted) return;
    if (driving ? c.isAirVehicle() || c.isAirborne || c.bikeDown : !P.isGrounded || P.inCover) return;
    this._dustWait = (this._dustWait || 0) - delta;
    if (this._dustWait > 0 && !landed) return;
    const speed = driving ? Math.abs(c.speed) : Math.hypot(P.vx, P.vz);
    if (speed < (driving ? 5 : 3.8) && !landed) return;
    const { x, y, z } = pos;
    const district = getDistrict(Math.floor(x / cm.chunkSize), Math.floor(z / cm.chunkSize));
    const loose = district === "desert" || district === "slums" || district === "industrial" ||
      (!cm.roadNetwork.isNearCurvedRoad(x, z, 0) && Math.abs(y - getTerrainHeight(x, z)) < 0.24);
    if (!driving && !loose) return; // shoes raise no dust off paving or tar
    if (landed) fx.impactDust(pos);
    const yaw = driving ? c.heading : P.heading, sx = Math.sin(yaw), sz = Math.cos(yaw);
    const budget = this.quality === 0 ? 1.6 : 1;
    if (driving) {
      this._dustWait = budget * (loose || c.drifting ? 0.075 : 0.16);
      if (!loose && !c.drifting && speed < 13) return;
      const bike = c.isBike(), rear = bike ? 0.78 : 1.32;
      const size = (loose || c.drifting ? 0.86 : 0.45) * Math.min(1.65, 0.6 + speed * 0.034);
      for (let i = -1; i <= (bike ? -1 : 1); i += 2) {
        const side = bike ? 0 : i * 0.82;
        fx.groundPuff(x + sx * rear + sz * side, y, z + sz * rear - sx * side,
          sx * c.speed * 0.08 + sz * side, sz * c.speed * 0.08 - sx * side, size, loose || c.drifting ? 0.38 : 0.19);
      }
    } else {
      this._dustWait = budget * Math.max(0.16, Math.min(0.29, 1.48 / speed));
      const foot = this._dustFoot = -(this._dustFoot || 0.15);
      fx.groundPuff(x + sz * foot - P.vx * 0.045, y, z - sx * foot - P.vz * 0.045,
        -P.vx * 0.1, -P.vz * 0.1, loose ? 0.59 : 0.36, loose ? 0.4 : 0.23);
    }
  }

  onNpcMeleeHit(dmg, info, shot) {
    const P = this.player;
    if (info && ["fall", "getup"].includes(this.carjackSeq?.kind)) return;
    if (info && this.mode === "foot" && duckAvoids(P.anim, info.hitZone, info.moveId)) return;
    const front = !info || canGuard(P.heading, info.dirX, info.dirZ);
    const landed = this.damagePlayer(dmg, shot, front);
    if (!info || this.mode !== "foot" || this.isWasted || this.carjackSeq || this.finisherSeq) return;
    if (!landed) return;
    if (front && P.blocking && dmg < 40) {
      P.vx += info.dirX;
      P.vz += info.dirZ;
      return;
    }
    if (shrugsOff(P, this.npcs.clock || 0)) return; // it hurts, but he stays on his feet and keeps his move
    const reaction = receiveBlow(P, this.npcs.clock || 0, P.heading, info, 4.5);
    countStagger(P, this.npcs.clock || 0, reaction.duration);
    P.interruptAttack();
    this.rmbHold = 0;
    this.hitStopTimer = Math.max(this.hitStopTimer, reaction.dazed ? 0.04 : 0.022);
    this.camShake = Math.max(this.camShake, reaction.back || reaction.dazed ? 0.26 : 0.13);
    const vx = info.dirX * reaction.speed, vz = info.dirZ * reaction.speed;
    if (reaction.drop) {
      P.anim.dizzy = null;
      this.startPlayerRagdoll(vx, vz, reaction.lift);
      if (this.carjackSeq) return;
    }
    P.vx = P.vx * 0.25 + vx;
    P.vz = P.vz * 0.25 + vz;
    P.hitStun = reaction.duration;
    P.collapse = reaction.collapse ? { x: info.dirX, z: info.dirZ } : null;
    reelFrom(P.anim, info, reaction);
    P.anim.playImpact(reaction.clip, reaction.dazed ? 0.8 : 1);
  }

  // he reeled as long as he could: now the legs give way, in the direction he was stumbling
  updateCollapse() {
    const P = this.player, c = P.collapse;
    if (!c || P.hitStun > 0) return;
    P.collapse = P.anim.dizzy = null;
    if (P.balance) Object.assign(P.balance, { load: 0, dizzyUntil: 0, recoverAt: (this.npcs.clock || 0) + 4.5 });
    this.startPlayerRagdoll(c.x * 2, c.z * 2, 0.5);
  }

  startPlayerRagdoll(vx, vz, vy = 3.2, dmg = 0) {
    const P = this.player;
    if (this.carjackSeq || this.finisherSeq || this.isWasted || this.mode !== "foot") return;
    const r = this.ragdolls.spawn(
      P.mesh.position,
      P.heading,
      { x: vx, y: vy, z: vz },
      { shirt: 0x1f7a8c, pants: 0x1b2028, skin: 0xf1c29b, hair: 0x1a1412, hasGlasses: true },
      "torso",
      P.rig,
      { isLiveKnockdown: true }
    );
    if (!r) return;
    P.mesh.visible = true;
    P.inCover = false;
    P.isCrouching = false;
    P.activeStrike = null;
    P.queuedAttack = null;
    P.reloadT = 0;
    P.vx = P.vz = P.vy = 0;
    this._pRagBuf = this._pRagBuf || createEmptyPose();
    this.carjackSeq = { kind: "fall", elapsed: 0, duration: 99, r, yaw: P.heading, settle: 0 };
    this.camShake = Math.max(this.camShake, 0.3);
    if (dmg > 0) this.damagePlayer(dmg);
  }

  updateFallSequence(delta, seq) {
    const P = this.player;
    const info = this.ragdolls.getRagdollPoseInfo(seq.r);
    if (!info || this.isWasted) {
      this.ragdolls.release(seq.r);
      this.carjackSeq = null;
      return false;
    }
    const gy = getBodyY(info.x, info.z, info.y);
    P.mesh.position.set(info.x, gy, info.z);
    this.chunkManager.destruction.fallDust(seq.r, seq.elapsed, info.y, P.mesh.position, P.mesh.position);
    P.mesh.rotation.set(0, seq.yaw, 0);
    this.ragdolls.extractRigPose(seq.r, info.x, gy, info.z, seq.yaw, this._pRagBuf);
    P.anim.applyRagdollPose(this._pRagBuf, delta);
    if (seq.elapsed > 0.5 && info.speed < 0.8) seq.settle += delta;
    else seq.settle = Math.max(0, seq.settle - delta * 0.5);
    if (seq.settle > 0.45 || seq.elapsed > 3.4) {
      this.ragdolls.extractRigPose(seq.r, info.x, gy, info.z, info.yaw, this._pRagBuf);
      this.ragdolls.release(seq.r);
      P.mesh.position.set(info.x, gy, info.z);
      P.heading = info.yaw;
      P.mesh.rotation.set(0, info.yaw, 0);
      P.anim.beginRagdollBlendOut(this._pRagBuf, 0.45);
      P.isGrounded = true;
      // hands under the chest or up over a knee, depending on how he lies
      const id = info.isFaceDown ? "getup_front" : "getup_back";
      P.anim.stopOverlays();
      P.anim.setBase("idle", 1);
      P.anim.playAction(id, { speed: 1.25 });
      this.carjackSeq = { kind: "getup", elapsed: 0, duration: animLibrary.getClip(id).duration / 1.25 };
    }
    return true;
  }

  updateCarjackSequence(delta) {
    const seq = this.carjackSeq;
    if (!seq) return false;
    seq.elapsed += delta;
    if (seq.kind === "fall") return this.updateFallSequence(delta, seq);
    if (seq.kind === "getup") {
      const P = this.player, k = seq.elapsed / seq.duration, I = this.input;
      P.vx = P.vz = P.vy = 0;
      P.anim.update(delta);
      const go = ["KeyW", "KeyA", "KeyS", "KeyD", "Space"].some((q) => I.isPressed(q));
      if (k >= 1 || (k > 0.74 && go)) { if (k < 1) P.anim.stopOverlays(); this.carjackSeq = null; giveArmour(P, this.npcs.clock || 0, 3); } // room to fight back
      return true;
    }
    if (seq.bike) { updateBikeEntry(this, delta, seq, () => this.completeCarjack(seq)); return true; }
    if (seq.exit) { (seq.bikeExit ? updateBikeExit : updateCarExit)(this, delta, seq); return true; }
    if (seq.doors) { updateCarEntry(this, delta, seq, () => this.completeCarjack(seq)); return true; }
    if (seq.useRig) return this.updateCarjackPull(delta, seq);
    const t = Math.min(1, seq.elapsed / seq.duration);

    if (t < 0.35) {
      this.player.mesh.position.lerp(seq.doorPos, 1 - Math.exp(-14 * delta));
      this.player.heading = seq.carHeading - Math.PI / 2;
      this.player.mesh.rotation.y = this.player.heading;
      this.player.anim.setBase("walk", 1.1);
    } else {
      if (seq.kind === "own") seq.ref.setDoorOpen(true);
      else seq.ref.doorTarget = -1.18;

      if (seq.kind !== "own" && seq.kind !== "parked" && seq.kind !== "prop" && t >= 0.4 && !seq.pulledDriver) {
        seq.pulledDriver = true;
        this.player.anim.playAction("punch_hook");
        // driver appears seated at the wheel, then gets yanked through the door
        const cp = seq.carMesh.position;
        seq.seat = new THREE.Vector3(
          cp.x + (seq.doorPos.x - cp.x) * 0.42,
          cp.y + 0.15,
          cp.z + (seq.doorPos.z - cp.z) * 0.42
        );
        seq.driver = this.npcs.beginDriverPull(seq.seat, seq.carHeading);
        if (seq.ref.driver) seq.ref.driver.visible = false; // the seated figure becomes the animated NPC
        this.police.reportCrime(
          seq.doorPos,
          seq.kind === "police" ? 130 : 35,
          seq.kind === "police" ? "cop" : "minor"
        );
      }
      if (seq.driver && !seq.thrown) {
        const k = Math.min(1, (t - 0.4) / 0.2);
        const e = k * k * (3 - 2 * k);
        const d = seq.driver;
        const gy = getSurfaceY(seq.doorPos.x, seq.doorPos.z, seq.doorPos.y);
        d.mesh.position.set(
          THREE.MathUtils.lerp(seq.seat.x, seq.doorPos.x - (seq.doorPos.x - seq.carMesh.position.x) * 0.1, e),
          THREE.MathUtils.lerp(seq.seat.y, gy, e * e),
          THREE.MathUtils.lerp(seq.seat.z, seq.doorPos.z - (seq.doorPos.z - seq.carMesh.position.z) * 0.1, e)
        );
        d.mesh.rotation.z = Math.sin(e * Math.PI) * 0.35; // dragged sideways
        d.mesh.rotation.y = seq.carHeading + Math.PI / 2 + e * 0.5;
        d.anim.update(delta);
        if (k >= 1) {
          seq.thrown = true;
          d.mesh.rotation.z = 0;
          const angry = seq.kind === "police" ? true : seq.ref.driverHostile;
          const outX = seq.doorPos.x - seq.carMesh.position.x, outZ = seq.doorPos.z - seq.carMesh.position.z;
          const ol = Math.hypot(outX, outZ) || 1;
          this.npcs.releaseDriver(d, { x: outX / ol, z: outZ / ol }, angry);
          this.player.anim.playAction("punch_cross");
        }
      }

      if (t >= 0.68) {
        // slide onto the seat but stay visible (no more vanishing into the roof)
        const tgt = seq.seat || seq.doorPos;
        this.player.mesh.position.x = THREE.MathUtils.lerp(this.player.mesh.position.x, tgt.x, 1 - Math.exp(-6 * delta));
        this.player.mesh.position.z = THREE.MathUtils.lerp(this.player.mesh.position.z, tgt.z, 1 - Math.exp(-6 * delta));
        this.player.mesh.position.y = THREE.MathUtils.lerp(this.player.mesh.position.y, seq.carMesh.position.y + 0.1, 1 - Math.exp(-8 * delta));
        this.player.anim.setBase("crouch", 1.0);
      }
    }

    this.player.anim.update(delta);

    if (t >= 1) this.completeCarjack(seq);
    return true;
  }

  nearestVehicle(pos) {
    let best = null, dist = Infinity;
    const consider = (kind, ref, mesh, range = 4.6) => {
      if (!mesh || Math.abs(mesh.position.y-pos.y) > 2.6 && kind !== "own") return;
      const d = mesh.position.distanceToSquared(pos);
      if (d < range*range && d < dist) { best = {kind,ref,carMesh:mesh}; dist = d; }
    };
    if (!this.car.isDestroyed) consider("own",this.car,this.car.mesh,this.car.isAirVehicle()?6.5:4.6);
    const traffic = this.traffic.findNearestHijackable(pos,4.6);
    const cop = this.police.findNearestHijackable(pos,4.6);
    const parked = this.parked.findNearestHijackable(pos,4.6);
    consider("traffic",traffic,traffic?.mesh);
    consider("police",cop,cop?.car);
    consider("parked",parked,parked?.mesh);
    for (const v of this.life.vehicles) if (v.active && v.mesh.visible && !v.locked) consider("prop",v,v.mesh);
    return best;
  }

  completeCarjack(seq) {
    if (seq.kind !== "own") this.missions?.actors.left();
    if (seq.kind === "traffic") {
      const info = this.traffic.completeHijack(seq.ref);
      this.car.mesh.position.copy(info.pos);
      this.car.heading = info.heading;
      this.car.mesh.rotation.y = info.heading;
      this.car.swapVehicle(info.type, info.colorHex, info.hp, info.variant);
      seq.ref.doorTarget = 0;
    } else if (seq.kind === "police") {
      const info = this.police.completeHijack(seq.ref);
      this.car.mesh.position.copy(info.pos);
      this.car.heading = info.heading;
      this.car.mesh.rotation.y = info.heading;
      this.car.swapVehicle(info.type, info.colorHex, info.hp);
      seq.ref.doorTarget = 0;
    }
    else if (seq.kind === "parked") {
      const info = this.parked.take(seq.ref);
      this.car.mesh.position.copy(info.pos);
      this.car.heading = info.heading;
      this.car.mesh.rotation.y = info.heading;
      this.car.swapVehicle(info.type, info.colorHex, info.hp, info.variant);
      if (info.type === "police") this.police.reportCrime(info.pos, 60, "minor");
    } else if (seq.kind === "prop") {
      const v = seq.ref;
      this.car.mesh.position.copy(v.mesh.position);
      this.car.heading = v.mesh.rotation.y;
      this.car.mesh.rotation.y = v.mesh.rotation.y;
      this.car.swapVehicle(v.type, v.color ?? 0xe63946);
      v.active = false; v.driving = false; v.stolen = true; v.mesh.visible = false;
      if (v.mission) this.missions.actors.taken(v);
      else this.police.reportCrime(v.mesh.position, 25, "minor");
    }
    this.car.setDoorOpen(false);
    if (seq.kind === "own" && this.car.bikeDown) this.car.standBike();
    this.mode = "car";
    this.player.mesh.scale.setScalar(1);
    this.player.mesh.visible = this.car.isBike();
    this.fpLookYaw = 0;
    this.fpLookPitch = 0;
    this.camYaw = this.car.heading;
    this.camPitch = this.car.isAirVehicle() ? 0.24 : 0.32;
    this.car.setFirstPersonView(this.cameraMode === "first", this.mirrorRT.texture);
    this.carjackSeq = null;
  }

  // blend the player's current pose toward the seated driving pose (w: 0..1)
  _blendSeatPose(rig, w, seat = null) {
    const J = ["pelvis", "spine", "head", "leftLeg", "lKnee", "rightLeg", "rKnee", "leftArm", "lElbow", "rightArm", "rElbow"];
    const cur = J.map((k) => [rig[k].rotation.x, rig[k].rotation.y, rig[k].rotation.z]);
    const py = rig.pelvis.position.y, pz = rig.pelvis.position.z;
    applySeatPose(rig, 0, 0, seat);
    J.forEach((k, i) => {
      const r = rig[k].rotation;
      r.set(cur[i][0] + (r.x - cur[i][0]) * w, cur[i][1] + (r.y - cur[i][1]) * w, cur[i][2] + (r.z - cur[i][2]) * w);
    });
    rig.pelvis.position.y = py + (rig.pelvis.position.y - py) * w;
    rig.pelvis.position.z = pz + (rig.pelvis.position.z - pz) * w;
  }

  // GTA-style carjack: open the door, grab the driver, haul him out through the doorway, throw him to the road
  // (real ragdoll), step in, sit down and pull the door shut. The victim is the car's OWN seated driver.
  updateCarjackPull(delta, seq) {
    const P = this.player;
    const e = seq.elapsed;
    const cm = seq.carMesh;
    const h = seq.carHeading;
    const T_REACH = 0.4, T_PULL = 0.85, T_THROW = 1.65, T_SIT = 2.55, T_CLOSE = 2.5;
    const out = new THREE.Vector3(-Math.cos(h), 0, Math.sin(h));
    const fwd = new THREE.Vector3(-Math.sin(h), 0, -Math.cos(h));
    const ud = cm.userData || {};
    const spec = seatSpec(ud.type || "sedan", ud.liftY || 0);
    const setDoor = (v) => { seq.ref.doorTarget = v; };
    cm.updateMatrixWorld(true);
    const rig = seq.drvGrp.userData.rig;
    const ease = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };

    // ---- player ----
    if (e < T_REACH) {
      P.mesh.position.lerp(seq.doorPos, 1 - Math.exp(-14 * delta));
      P.heading = h - Math.PI / 2;
      P.mesh.rotation.y = P.heading;
      P.anim.setBase("walk", 1.1);
    } else if (e < T_THROW) {
      P.mesh.position.x += (seq.doorPos.x - P.mesh.position.x) * (1 - Math.exp(-12 * delta));
      P.mesh.position.z += (seq.doorPos.z - P.mesh.position.z) * (1 - Math.exp(-12 * delta));
      P.heading = h - Math.PI / 2;
      P.mesh.rotation.y = P.heading;
      P.anim.setBase("idle", 1.0);
    }

    // door swings open as the player reaches for the handle
    if (e >= 0.3 && e < T_CLOSE) setDoor(-1.18);
    if (e >= T_CLOSE) setDoor(0);

    // ---- victim ----
    if (e >= T_REACH && !seq.reported) {
      seq.reported = true;
      this.police.reportCrime(seq.doorPos, seq.kind === "police" ? 130 : 35, seq.kind === "police" ? "cop" : "minor");
    }
    if (e >= T_REACH && e < T_PULL) {
      // startled: head snaps to the stranger at the window, body jolts back, one hand lets go of the wheel
      const k = ease((e - T_REACH) / (T_PULL - T_REACH));
      rig.head.rotation.y = 0.8 * k;
      rig.spine.rotation.x = -0.14 * Math.sin(Math.PI * Math.min(1, k * 1.4));
      rig.leftArm.rotation.x = 1.35 + 0.35 * k;
      rig.lElbow.rotation.x = 0.8 + 0.3 * k;
    }
    if (e >= T_PULL && !seq.victim) {
      // grabbed: the figure leaves the car's seat group and is moved by hand
      rig.group.updateMatrixWorld(true);
      this.scene.attach(rig.group);
      seq.victim = {
        rig, grp: seq.drvGrp, anim: new AnimationController(rig), state: "pull",
        s0: rig.group.scale.x, start: rig.group.position.clone(), r: null, t: 0, yaw: h,
        pelvisY0: rig.pelvis.position.y, car: cm, brave: Math.random() < 0.45,
        voiceNpc: { gender: rig.gender, rig, mesh: rig.group, hp: 100 },
      };
      this.voice?.carjack(seq.victim.voiceNpc, false);
      const T = seq.doorPos.clone().addScaledVector(out, 0.75).addScaledVector(fwd, 0.85);
      T.y = getSurfaceY(T.x, T.z, seq.doorPos.y);
      seq.victim.target = T;
      this.victims.push(seq.victim);
    }
    const V = seq.victim;
    if (V && V.state === "pull") {
      const k = Math.min(1, (e - T_PULL) / (T_THROW - T_PULL));
      const g = rig.group;
      const SPLIT = 0.5; // 0..SPLIT: dragged across the seat to the sill, still sitting; SPLIT..1: hauled up and out
      const P1 = V._sill || (V._sill = seq.doorPos.clone().addScaledVector(out, -0.1).setY(V.start.y + 0.04));
      const lerp = THREE.MathUtils.lerp;
      let q2 = 0;
      if (k < SPLIT) {
        const a = ease(k / SPLIT);
        g.position.set(lerp(V.start.x, P1.x, a), lerp(V.start.y, P1.y, a), lerp(V.start.z, P1.z, a));
        g.scale.setScalar(lerp(V.s0, 1, a * 0.5));
        V.yaw = h + a * 0.55;
        g.rotation.set(0, V.yaw, -0.5 * a);                       // body pulled sideways toward the door
        // still seated, legs swung toward the opening, both hands clawing at the arm that has him
        rig.leftLeg.rotation.z = -0.5 * a; rig.rightLeg.rotation.z = 0.35 * a;
        rig.leftArm.rotation.set(1.5 + Math.sin(e * 26) * 0.12, 0, -0.35);
        rig.rightArm.rotation.set(1.3, 0, 0.2); rig.rElbow.rotation.x = 0.9; rig.lElbow.rotation.x = 0.9;
        rig.spine.rotation.x = -0.1 - 0.15 * a;
        rig.head.rotation.y = 0.8 - 0.5 * a;
      } else {
        const a = ease((k - SPLIT) / (1 - SPLIT));
        q2 = a;
        g.position.set(
          lerp(P1.x, V.target.x, a),
          lerp(P1.y, V.target.y, a) + Math.sin(Math.PI * a) * 0.22,
          lerp(P1.z, V.target.z, a)
        );
        g.scale.setScalar(lerp(V.s0, 1, 0.5 + 0.5 * a));
        V.yaw = h + 0.55 + a * (Math.PI / 2 - 0.55);
        g.rotation.set(0, V.yaw, -0.5 * (1 - a) - 0.25 * Math.sin(Math.PI * a));
        // sitting -> hunched, stumbling upright, off balance
        rig.pelvis.position.y = lerp(V.pelvisY0, 0.84, a);
        rig.leftLeg.rotation.x = lerp(1.45, 0.45 + Math.sin(e * 15) * 0.25, a);
        rig.rightLeg.rotation.x = lerp(1.45, 0.25 - Math.sin(e * 15) * 0.25, a);
        rig.lKnee.rotation.x = lerp(-1.35, -0.5, a);
        rig.rKnee.rotation.x = lerp(-1.35, -0.25, a);
        rig.leftLeg.rotation.z = lerp(-0.5, -0.25, a); rig.rightLeg.rotation.z = lerp(0.35, 0.25, a);
        rig.leftArm.rotation.set(lerp(1.5, 0.55, a) + Math.sin(e * 18) * 0.1, 0.2, -0.25);
        rig.rightArm.rotation.set(lerp(1.3, 0.8, a) + Math.cos(e * 18) * 0.1, -0.2, 0.2);
        rig.lElbow.rotation.x = 1.0; rig.rElbow.rotation.x = 1.2;
        rig.spine.rotation.x = lerp(-0.25, 0.42, a);               // hunched forward, dragged by the collar
        rig.head.rotation.x = 0.0; rig.head.rotation.y = 0.3 * (1 - a);
      }
      // the player's hand stays on his collar: the victim follows the yank, then is shoved free
      if (k >= 1) {
        // thrown out: real physics ragdoll from this exact pose
        g.updateMatrixWorld(true);
        const spd = seq.kind === "police" ? 8.0 : 6.8;
        V.r = this.ragdolls.spawn(
          g.position, V.yaw,
          { x: out.x * spd + fwd.x * 1.2, y: 2.8, z: out.z * spd + fwd.z * 1.2 },
          {}, "torso", rig, { isLiveKnockdown: true, isUnconscious: false }
        );
        V.state = V.r ? "rag" : "getup";
        V.t = 0; V.settle = 0;
        V.angry = seq.kind === "police" ? true : !!seq.ref.driverHostile;
        if (!V.r) { V.anim.setBase("idle", 1); }
        P.anim.playAction("punch_cross");
        this.camShake = Math.max(this.camShake, 0.18);
      }
    }

    // ---- player steps in, sits down, door shuts ----
    if (e >= T_THROW) {
      const k = ease((e - T_THROW) / (T_SIT - T_THROW));
      const seat = cm.localToWorld(new THREE.Vector3(spec.x, spec.y - 0.46 * spec.s, spec.z));
      const sx = THREE.MathUtils.lerp(seq.doorPos.x, seat.x, k);
      const sz = THREE.MathUtils.lerp(seq.doorPos.z, seat.z, k);
      const sy = THREE.MathUtils.lerp(seq.doorPos.y, seat.y, ease((k - 0.35) / 0.65)) + Math.sin(Math.PI * Math.min(1, k * 1.2)) * 0.05;
      P.mesh.position.set(sx, sy, sz);
      P.heading = THREE.MathUtils.lerp(h - Math.PI / 2, h, ease((k - 0.25) / 0.6));
      P.mesh.rotation.y = P.heading;
      P.mesh.scale.setScalar(THREE.MathUtils.lerp(1, spec.s, ease((k - 0.3) / 0.7)));
      P.anim.setBase(k < 0.4 ? "crouch_walk" : "idle", 1.0);
    }

    P.anim.update(delta);

    // arm work AFTER the clip is applied
    const R = P.rig;
    if (e >= T_REACH && e < T_PULL) {
      const k = ease((e - T_REACH) / (T_PULL - T_REACH));
      R.rightArm.rotation.set(0.4 + 1.2 * k, -0.2 * k, 0.12);
      R.rElbow.rotation.x = 1.0 - 0.75 * k;
      R.leftArm.rotation.set(0.5, 0, -0.15);
    } else if (e >= T_PULL && e < T_THROW) {
      // fist closed on his collar: yank back hard, then drive the arm out to hurl him clear
      const k = (e - T_PULL) / (T_THROW - T_PULL);
      const yank = ease(Math.min(1, k / 0.55)), shove = ease((k - 0.7) / 0.3);
      R.rightArm.rotation.set(1.5 - 0.5 * yank + 0.9 * shove, -0.25 - 0.3 * shove, 0.12);
      R.rElbow.rotation.x = 0.3 + 1.1 * yank - 1.2 * shove;
      R.leftArm.rotation.set(1.2 - 0.3 * yank, 0.3, -0.2);
      R.lElbow.rotation.x = 0.7;
      R.spine.rotation.x += 0.12 * Math.sin(Math.PI * Math.min(1, k * 1.3));
      R.spine.rotation.y += 0.25 * yank - 0.5 * shove;
    }
    if (e >= T_THROW) {
      const k = ease((e - T_THROW) / (T_SIT - T_THROW));
      this._blendSeatPose(R, ease((k - 0.45) / 0.55), spec);
    }

    if (e >= seq.duration) this.completeCarjack(seq);
    return true;
  }

  // victims of a carjack: ragdoll -> get up -> run off -> back into the (relocated) car
  updateVictims(delta) {
    if (!this.victims.length) return;
    const pp = this.player.mesh.position;
    for (let i = this.victims.length - 1; i >= 0; i--) {
      const V = this.victims[i];
      const rig = V.rig, g = rig.group;
      V.t += delta;
      let done = false;
      if (V.state === "pull") {
        // still being hauled: the carjack sequence owns the pose
        if (!this.carjackSeq || this.carjackSeq.victim !== V) done = true;
      } else if (V.state === "rag") {
        const info = this.ragdolls.getRagdollPoseInfo(V.r);
        if (!info || this.isWasted) { this.ragdolls.release(V.r); done = true; }
        else {
          this._vBuf = this._vBuf || createEmptyPose();
          const gy = getBodyY(info.x, info.z, info.y);
          g.position.set(info.x, gy, info.z);
          g.rotation.set(0, V.yaw, 0);
          this.ragdolls.extractRigPose(V.r, info.x, gy, info.z, V.yaw, this._vBuf);
          V.anim.applyRagdollPose(this._vBuf, delta);
          if (V.t > 0.5 && info.speed < 0.8) V.settle += delta; else V.settle = Math.max(0, V.settle - delta * 0.5);
          if (V.settle > 0.5 || V.t > 3.4) {
            this.ragdolls.extractRigPose(V.r, info.x, gy, info.z, info.yaw, this._vBuf);
            this.ragdolls.release(V.r);
            g.position.set(info.x, gy, info.z);
            V.yaw = info.yaw;
            g.rotation.set(0, V.yaw, 0);
            V.anim.beginRagdollBlendOut(this._vBuf, 0.45);
            V.anim.setBase("idle", 1);
            V.up = info.isFaceDown ? "getup_front" : "getup_back";
            V.anim.playAction(V.up, { speed: 1.1 });
            V.state = "getup"; V.t = 0;
          }
        }
      } else if (V.state === "getup") {
        V.anim.setBase("idle", 1);
        V.anim.update(delta);
        if (V.t > (V.up ? animLibrary.getClip(V.up).duration / 1.1 : 1.1)) {
          // GTA-style: some drivers panic and run, others get angry and come after you
          V.state = V.brave ? "attack" : "flee"; V.t = 0; V.hitCd = 0.4;
          if (V.voiceNpc) { this.voice?.sound(V.brave ? "grunt" : "scream", V.voiceNpc); this.voice?.say(V.brave ? "carjackAngry" : "fear", V.voiceNpc, { prio: 3, delay: 0.3 }); }
          V.yaw = Math.atan2(-(g.position.x - pp.x), -(g.position.z - pp.z)) + (V.brave ? Math.PI : 0);
        }
      } else if (V.state === "attack") {
        const dx = pp.x - g.position.x, dz = pp.z - g.position.z, dist = Math.hypot(dx, dz);
        const toward = Math.atan2(-dx, -dz);
        let d = toward - V.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        V.yaw += d * Math.min(1, delta * 8);
        V.hitCd -= delta;
        if (dist > 1.7) {
          if (!V.anim.isActionPlaying()) V.anim.setBase("run", 1);
          const sp = 5.6;
          g.position.x += -Math.sin(V.yaw) * sp * delta;
          g.position.z += -Math.cos(V.yaw) * sp * delta;
        } else {
          V.anim.setBase("idle", 1);
          if (V.hitCd <= 0 && !V.anim.isActionPlaying()) {
            V.anim.playAction(Math.random() < 0.5 ? "punch_jab" : "punch_cross", { speed: 1.2 });
            V.hitCd = 1.0;
            setTimeout(() => { if (!this.isWasted && this.victims.includes(V)) this.damagePlayer(7 + Math.round(Math.random() * 5)); }, 220);
          }
        }
        g.position.y = getSurfaceY(g.position.x, g.position.z, g.position.y);
        g.rotation.set(0, V.yaw, 0);
        V.anim.update(delta);
        // loses interest if you drive off, or after a while: then he runs
        if (dist > 30 || V.t > 9) { V.state = "flee"; V.t = 0; V.anim.cancelAction?.(0.1); }
      } else if (V.state === "flee") {
        V.anim.setBase("run", 1);
        const away = Math.atan2(-(g.position.x - pp.x), -(g.position.z - pp.z));
        let d = away - V.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        V.yaw += d * Math.min(1, delta * 4);
        const sp = 6.2;
        g.position.x += -Math.sin(V.yaw) * sp * delta;
        g.position.z += -Math.cos(V.yaw) * sp * delta;
        g.position.y = getSurfaceY(g.position.x, g.position.z, g.position.y);
        g.rotation.set(0, V.yaw, 0);
        V.anim.update(delta);
        if (V.t > 4.5 || Math.hypot(g.position.x - pp.x, g.position.z - pp.z) > 45) done = true;
      }
      if (done && V.restore) {
        V.restore();
        this.victims.splice(i, 1);
      } else if (done) {
        // back to his seat group (inside the car that was moved away), invisible to the player
        g.parent?.remove(g);
        V.grp.add(g);
        g.position.set(0, -0.46, 0);
        g.rotation.set(0, 0, 0);
        g.scale.setScalar(1);
        applySeatPose(rig, 0, 0, seatSpec(V.car?.userData?.type || "sedan", V.car?.userData?.liftY || 0));
        V.grp.visible = true;
        this.victims.splice(i, 1);
      }
    }
  }

  // volumetric fog / god-ray parameters for the post pass: denser at sunrise & sunset, in rain and in fog weather
  _volFogParams() {
    const f = GFX.flags, q = this.quality;
    const k = f.volFog ? (q >= 2 ? 1 : q === 1 ? 0.7 : 0.4) : 0;
    const ws = this._weatherState;
    const low = 1 - Math.min(1, Math.abs(this.dayNight.sunDir.y) / 0.32); // 1 at the horizon
    const weather = ws ? Math.min(4.5, Math.max(0.8, 275 / Math.max(40, ws.fogFar || 275))) : 1;
    const night = this.dayNight.nightFactor || 0;
    return { k, dens: 0.0032 * GFX.look.fog * weather * (1 + 0.9 * low) * (1 - 0.25 * night), rays: f.rays && q >= 2 ? 1 : 0 };
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0x87ceeb, 90, 320);
    this.camera = new THREE.PerspectiveCamera(
      65,
      this.container.clientWidth / this.container.clientHeight,
      0.08,
      420
    );
    this.camera.position.set(0, 25, 35);
    this.camera.lookAt(0, 0, 0);
  }

  initRenderer() {
    this.usePostFX = true;
    this.quality = 2;
    this.isTouch = typeof window !== "undefined" && (new URLSearchParams(window.location.search).has("touch") || ((navigator.maxTouchPoints || 0) > 0 && window.matchMedia("(pointer: coarse)").matches));
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // edges are handled by PostFX; an MSAA backbuffer only made its fullscreen passes slower
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
    this.renderer.setSize(
      this.container.clientWidth,
      this.container.clientHeight
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.info.autoReset = false;
    this.container.appendChild(this.renderer.domElement);
    this.renderer.domElement.addEventListener("webglcontextlost", this._onGpuReset);

    this.envRT = buildCityEnvironmentMap(this.renderer);
    this.scene.environment = this.envRT.texture;
    this.postFX = new PostFX(this.renderer, this.scene, this.camera);
    this.postFX.look = GFX.look;
    this.postFX.grade = new ColorGrade();
    // PC graphics button: 'auto' (adaptive) or a fixed preset 0 LITE / 1 MED / 2 HIGH
    window.__GFXMODE__ = (m) => {
      this._hd = m === "hd"; // HD: every pixel of the screen, whatever the frame rate; traffic and such still adapt
      if (m === "auto") { this._qManual = false; this._qCap = 2; this._qCapT = 0; this._highT = 0; this._lowT = 0; }
      else { this._qManual = true; this.setQuality(this._hd ? 2 : Number(m)); }
      window.__GAME_STATE__ && (window.__GAME_STATE__.gfxAuto = !this._qManual);
    };
    window.__SETQUALITY__ = (q, manual = false) => { if (manual) this._qManual = true; this.setQuality(q); };
    window.__GFX__ = GFX; // A/B switches: __GFX__.flags.reflection = false ...
    if (this.isTouch) this.setQuality(1); // phones start in the light preset
    else this._applyRatio();
  }

  // 0 = lite (phones / tunnel), 1 = medium, 2 = full
  // auto = chosen by the adaptive FPS governor. Auto changes must never touch anything that is part of a shader's
  // compile key (post-FX on/off = render-target output, sun shadows on/off): flipping those recompiles EVERY material
  // in the game at once, which froze it for seconds right when the frame rate was already struggling.
  setQuality(q, auto = false) {
    this.quality = q;
    GFX.setQuality(q);
    this._lowT = 0;
    this._highT = 0;
    this._drs = q >= 2 && !this.isTouch && !this._hd ? 0.9 : 1; // HIGH starts a notch below native and climbs when the GPU has room
    if (!auto) this.usePostFX = q >= 2 || !this.isTouch; // phones on MED / LITE draw straight to the screen
    if (this.scene?.fog) {
      this.scene.fog.near = q === 0 ? 45 : 90;
      this.scene.fog.far = q === 0 ? 135 : 320;
    }
    if (this.chunkManager) {
      const rd = q === 0 ? 1 : 2;
      if (this.chunkManager.renderDistance !== rd) {
        this.chunkManager.renderDistance = rd;
        this.chunkManager.currentChunkKey = null;
      }
      this.chunkManager.sliceMs = q === 0 ? 3 : 5;
    }
    // fewer per-pixel lights on lighter presets (every light costs on every lit pixel)
    if (this.dayNight) this.dayNight.lightCap = q >= 2 ? 4 : 2;
    if (this.humans) {
      this.humans.lodBias = q >= 2 ? 1 : q === 1 ? 1.4 : 2.2; // people switch to their lighter models earlier
      this.humans.uniforms.uHDetail.value = q ? 1 : 0;
    }
    if (this.vehicles) this.vehicles.lodBias = q >= 2 ? 1 : q === 1 ? 1.5 : 2.6;
    this._lodBase = { humans: q >= 2 ? 1 : q === 1 ? 1.4 : 2.2, vehicles: q >= 2 ? 1 : q === 1 ? 1.5 : 2.6 };
    this.governor?.apply();
    if (this.renderer.shadowMap) this.renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.sunLight) {
      this.sunLight.shadow.radius = q >= 2 ? 3 : q === 1 ? 2 : 1; // PCF penumbra in shadow-map texels (soft edges, no extra cost)
      if (!auto) this.sunLight.castShadow = q > 0;
      const sz = q === 1 ? 1024 : 2048;
      if (this.sunLight.shadow.mapSize.x !== sz) {
        this.sunLight.shadow.mapSize.set(sz, sz);
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this._applyRatio();
  }

  initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xddeeff, 0x222222, 0.7);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e6, 1.5);
    this.sunLight.position.set(50, 80, 40);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.00036;
    this.sunLight.shadow.radius = 3;
    this.sunLight.shadow.normalBias = 0.09;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 470; // DayNightCycle keeps the light 330 m away
    const d = 42;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
  }

  bindEvents() {
    this.onResize = () => {
      if (!this.container) return;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this._applyRatio();
    };
    window.addEventListener("resize", this.onResize);

    // [Tab] toggles First-Person Cockpit / FPS View <-> Third-Person View cleanly!
    this.onKeyDown = (e) => {
      if (this.studioOpen || this.editor.active) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Tab") {
        e.preventDefault();
        this.toggleCameraView();
      } else if (e.code === "BracketLeft") this.adjustCamZoom(-0.12);
      else if (e.code === "F4" && !e.altKey && !e.repeat) {
        e.preventDefault();
        this.trial.toggle();
      }
      else if (e.code === "BracketRight") this.adjustCamZoom(0.12);
      else if (e.code === "KeyO") this.toggleCinematic();
      else if (e.code === "Backquote" && !e.repeat) {
        // multiplayer panel (needs the mouse, so release the pointer lock when it opens)
        const st = useOnline.getState();
        st.toggle();
        if (!st.open) document.exitPointerLock?.();
      }
      else if (e.code === "Semicolon" && !e.repeat && this.mode === "foot") {
        // ;  screw the suppressor on / off (pistols, SMG, rifles, sniper)
        const def = this.player.getActiveWeaponDef();
        if (!def.isGun) return;
        const r = this.player.toggleSilencer();
        if (r.changed) {
          this.showToast(r.on ? `${def.name}: SILENCER ATTACHED` : `${def.name}: SILENCER REMOVED`);
          this.audio?.reloadSfx?.(r.on ? "silencer" : "silencer", def.id);
        } else if (r.reason === "busy") this.showToast("FINISH RELOADING FIRST");
        else this.showToast(`${def.name} CANNOT TAKE A SILENCER`);
      }
      else if ((e.code === "KeyI" || e.code === "KeyL") && !e.repeat && this.mode === "foot") {
        // I: attach / remove the SCOPE   L: attach / remove the RED DOT   (the gun falls back to its iron sights)
        const def = this.player.getActiveWeaponDef();
        if (!def.isGun) return;
        const kind = e.code === "KeyI" ? "scope" : "dot";
        const label = kind === "scope" ? (def.id === "sniper" ? "8x SNIPER SCOPE" : "4x SCOPE") : "RED DOT SIGHT";
        const r = this.player.toggleOptic(kind);
        if (r.changed) {
          this.showToast(r.attached ? `${def.name}: ${label} ATTACHED` : `${def.name}: ${label} REMOVED - IRON SIGHTS`);
          this.audio?.ui?.();
        } else if (r.reason === "builtin") this.showToast(`${def.name}: SCOPE IS BUILT IN`);
        else this.showToast(`${def.name} CANNOT TAKE A ${kind === "scope" ? "SCOPE" : "RED DOT"}`);
      }
    };
    window.addEventListener("keydown", this.onKeyDown);
    this.onWheelZoom = (e) => {
      if (this.studioOpen || this.editor.active || this.mapOpen || document.pointerLockElement !== this.renderer.domElement) return;
      this.adjustCamZoom(THREE.MathUtils.clamp(e.deltaY / 100, -2, 2) * 0.13); // a notch is ~13 %, a touchpad moves it in small steps
    };
    window.addEventListener("wheel", this.onWheelZoom, { passive: true });
    window.__CAM__ = {
      zoom: (d) => this.adjustCamZoom(d),
      cine: () => this.toggleCinematic(),
    };

    this.onCanvasClick = () => {
      if (this.studioOpen || this.editor.active) return;
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock?.();
      }
    };
    this.renderer.domElement.addEventListener("click", this.onCanvasClick);
  }

  // progress save: position, time of day, health and weapons (cash / businesses are saved by their own store)
  _saveGame() {
    try {
      if (this.isWasted || this.currentInterior || this.studioOpen || this.editor.active || this.missions.run) return;
      const car = this.mode === "car";
      const p = car ? this.car.mesh.position : this.player.mesh.position;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) return;
      const inv = {};
      for (const [k, v] of Object.entries(this.player.inventory || {})) if (Number.isFinite(v) && v > 0) inv[k] = Math.round(v);
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        v: 1, x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10,
        h: car ? this.car.heading : this.player.heading || 0,
        t: this.dayNight.time, hp: Math.round(this.playerHealth), inv,
      }));
    } catch { /* storage full / blocked */ }
  }

  _loadGame() {
    try {
      const s = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
      if (!s || s.v !== 1 || !Number.isFinite(s.x) || !Number.isFinite(s.z)) return;
      const y = getSurfaceY(s.x, s.z, 0);
      this.car.mesh.position.set(s.x, y + 0.05, s.z);
      if (Number.isFinite(s.h)) { this.car.heading = s.h; this.car.mesh.rotation.y = s.h; }
      this.player.mesh.position.set(s.x + 3, getSurfaceY(s.x + 3, s.z, y), s.z);
      if (Number.isFinite(s.t)) this.dayNight.time = s.t;
      if (Number.isFinite(s.hp) && s.hp > 20) this.playerHealth = s.hp;
      for (const [k, v] of Object.entries(s.inv || {})) if (WEAPON_DEFS[k] && Number.isFinite(v)) this.player.inventory[k] = Math.max(this.player.inventory[k] || 0, v);
    } catch { /* corrupt save: start fresh */ }
  }

  // HITCH DETECTOR: any frame over 70 ms (after the start-up warm-up) is shown in a small box for a few seconds,
  // split into: browser time outside the loop (GC / UI), game update, render, and shaders / geometry / textures created.
  _reportHitch(total, gap, upd, rend, progs, geos, texs) {
    if (!this._warmed || (this._hFrames = (this._hFrames || 0) + 1) < 60) return;
    if (total < 70 || document.hidden) return;
    const line = `${Math.round(total)}ms: wait(GPU/GC/UI) ${Math.round(gap)} | update ${Math.round(upd)} | render ${Math.round(rend)}` +
      (progs ? ` | shaders+${progs}` : "") + (geos ? ` | geo+${geos}` : "") + (texs ? ` | tex+${texs}` : "") + ` | ${this.mode}`;
    (this._hitchLog = this._hitchLog || []).push(line);
    if (this._hitchLog.length > 6) this._hitchLog.shift();
    window.__HITCHES__ = this._hitchLog;
    // the on-screen box is a developer tool: only with ?debug in the URL (the log above is always kept)
    if (this._showHitches === undefined) this._showHitches = /[?&]debug\b/.test(window.location.search);
    if (!this._showHitches) return;
    if (!this._hitchEl) {
      const el = document.createElement("div");
      el.style.cssText = "position:fixed;right:8px;top:64px;z-index:9999;font:11px monospace;color:#fde68a;background:rgba(0,0,0,.72);padding:6px 8px;border-radius:4px;pointer-events:none;white-space:pre";
      document.body.appendChild(el);
      this._hitchEl = el;
    }
    this._hitchEl.textContent = "HITCH (atka):\n" + this._hitchLog.join("\n");
    this._hitchEl.style.display = "block";
    clearTimeout(this._hitchTO);
    this._hitchTO = setTimeout(() => { if (this._hitchEl) this._hitchEl.style.display = "none"; }, 6000);
  }

  // One-off GPU warm-up: everything hidden until something happens (ragdoll gore parts, blood decals, muzzle
  // flashes, interiors, vehicle FX...) is drawn once so its shaders / geometry / textures are compiled and
  // uploaded now, instead of freezing the game the first time you e.g. run someone over.
  /** Everything that is otherwise created on first use: its shaders should be compiled with the rest. */
  _prepareScene() {
    // InstancedMesh gets its instanceColor buffer lazily on the first setColorAt(), which flips the shader to a
    // different variant and recompiles it mid-game (the first blood spray / smoke puff). Create it up front.
    for (const m of [this.ragdolls?.dropMesh, this.weapons?.bloodMesh, this.weapons?.muzzlePartMesh, this.weapons?.bulletMesh, this.vehicleFX?.smokeMesh]) {
      if (!m || !m.isInstancedMesh || m.instanceColor) continue;
      for (let i = 0; i < m.count; i++) m.setColorAt(i, this._white || (this._white = new THREE.Color(1, 1, 1)));
      m.instanceColor.needsUpdate = true;
    }
    BloodFX.init(this.scene);
    BloodFX.world = {
      chunkManager: this.chunkManager, cars: () => this.getAllCarMeshes(),
      // cars are drawn in one batch, so their bodywork is asked directly where a drop would land
      carHit: (car, o, d, max) => this.weapons.exactCarHit(car, o, d, max),
      carMark: (h, car, size) => this.holes?.add(h.point, h.normal, h.glass ? "blood" : "gore", car, size),
    };
    BloodFX.prewarm();
    // every gun model is otherwise built (and its shaders compiled) the first time you switch to it
    if (this.player?.ensureWeaponMesh) for (const id in WEAPON_DEFS) this.player.ensureWeaponMesh(id);
  }

  /** Draws every object once, so textures and vertex buffers are on the GPU before the player can move. */
  _warmupGPU() {
    const saved = [];
    this.scene.traverse((o) => {
      if (!o.visible || o.frustumCulled) saved.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    updateSceneMatrices(this.scene, this.camera);
    try {
      for (let pass = 0; pass < 2; pass++) { // three compiles the shadow-depth shaders once more after the lights were first set up
        this.renderer.shadowMap.needsUpdate = true;
        if (!this.usePostFX) {
          this.renderer.setRenderTarget(null);
          this.renderer.render(this.scene, this.camera);
        } else this.postFX.render({ sunDir: this.dayNight.sunDir, sunStrength: this.dayNight.sunStrength || 0, nightFactor: pass });
      }
    } catch (err) { console.warn("warmup failed", err); }
    for (const [o, v, fc] of saved) { o.visible = v; o.frustumCulled = fc; }
    this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Loading, behind the loading screen: let the world stream in around the spawn point, compile all shaders at the same
   * time (the browser does that on worker threads, so the page keeps moving), draw everything once, then run.
   * onProgress(stage, 0..1) with stage "world" | "shaders" | "ready".
   */
  async start(onProgress = () => {}) {
    if (this.isRunning) return;
    this.isRunning = true;
    // a tab in the background gets no animation frames, but it should still finish loading
    const frame = () => new Promise((res) => { requestAnimationFrame(res); setTimeout(res, 80); });
    const r = this.renderer;
    for (let i = 0; i < 40; i++) {
      this.update(1 / 60, 1 / 60);
      if (i % 5 === 0) { onProgress("world", i / 40); await frame(); if (!this.isRunning) return; }
    }
    this.life?.warmMonsters?.();
    this._prepareScene();
    updateSceneMatrices(this.scene, this.camera);
    const tm = r.toneMapping;
    try {
      if (this.usePostFX) { r.setRenderTarget(this.postFX.sceneRT); r.toneMapping = THREE.NoToneMapping; } // both are part of a shader's key
      r.compile(this.scene, this.camera);
      if (this.usePostFX) this.postFX.compile();
    } catch (err) { console.warn("precompile failed", err); }
    r.setRenderTarget(null);
    r.toneMapping = tm;
    const todo = new Set(r.info.programs), n = todo.size || 1, t0 = performance.now();
    while (todo.size && performance.now() - t0 < 90000) {
      for (const p of todo) if (p.isReady()) todo.delete(p);
      onProgress("shaders", 1 - todo.size / n);
      await frame();
      if (!this.isRunning) return;
    }
    this._warmupGPU();
    this._warmed = true;
    await frame();
    if (!this.isRunning) return;
    this.lastTime = performance.now();
    this.loop();
    onProgress("ready", 1);
    setTimeout(() => this.isRunning && this.life?.prepareMonsters?.(), 1500); // modelled in a worker while the game runs
  }

  // An error inside one part must not leave the screen standing still for good: say it once and carry on.
  _safe(name, fn) {
    try { fn(); } catch (err) {
      const seen = this._broken || (this._broken = new Set());
      if (!seen.has(name)) { seen.add(name); console.error(`${name} failed`, err); }
    }
  }

  // A graphics driver reset empties the graphics card, and the bodies' textures are not kept in memory to send again
  // (people came back black). So: save, say what happened, and load the game afresh.
  _onGpuReset = () => {
    this._saveGame();
    this.isRunning = false; // nobody gets shot behind a dead screen
    cancelAnimationFrame(this.animationFrameId);
    const again = () => window.location.reload();
    let last = 0;
    try { last = Number(sessionStorage.getItem("gpuReset") || 0); sessionStorage.setItem("gpuReset", String(Date.now())); } catch { /* storage blocked */ }
    const box = document.createElement("div");
    box.id = "gpu-reset";
    box.style.cssText = "position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;gap:14px;align-items:center;justify-content:center;padding:24px;text-align:center;background:rgba(7,11,18,.93);color:#e5e7eb;font:600 16px system-ui,sans-serif";
    document.body.appendChild(box);
    if (Date.now() - last < 90000) { // twice in a row: no reload loop, the player decides
      box.textContent = "Graphics baar baar reset ho raha hai. Doosre tabs aur programs band karke dobara load karo.";
      const b = document.createElement("button");
      b.textContent = "DOBARA LOAD KARO";
      b.style.cssText = "padding:10px 18px;border:0;border-radius:8px;background:#e11d48;color:#fff;font:700 14px system-ui;cursor:pointer";
      b.onclick = again;
      box.appendChild(b);
      return;
    }
    box.textContent = "Graphics reset ho gaya. Game save ho gaya hai, dobara load ho raha hai...";
    this.renderer.domElement.addEventListener("webglcontextrestored", () => setTimeout(again, 300), { once: true });
    setTimeout(again, 6000); // a card that never comes back: a fresh page is still the way
  };

  loop = () => {
    if (!this.isRunning) return;
    this.animationFrameId = requestAnimationFrame(this.loop);
    const now = performance.now();
    const rawDelta = Math.min((now - this.lastTime) / 1000, 0.05);
    this.governor.frame(now - this.lastTime);
    this.lastTime = now;
    this._frMs = this._frMs ? this._frMs + (rawDelta * 1000 - this._frMs) * 0.05 : 16; // how long a frame really takes on screen

    if (this.bulletTime) this.triggerSlowMo(0.38, 0.15);
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDelta);
      this.timeScale = THREE.MathUtils.lerp(
        this.timeScale,
        this.slowMoTargetScale,
        1 - Math.exp(-16 * rawDelta)
      );
      if (this.slowMoTimer <= 0) this.slowMoTargetScale = 1.0;
    } else {
      this.timeScale = THREE.MathUtils.lerp(
        this.timeScale,
        1.0,
        1 - Math.exp(-6.5 * rawDelta)
      );
    }

    const scaledDelta = this.studioOpen ? rawDelta : rawDelta * this.timeScale;
    const _hT0 = performance.now();
    const _hGap = _hT0 - (this._hLastEnd || _hT0); // time spent OUTSIDE the game loop since last frame (GC, React, browser)
    const _hInfo = this.renderer.info;
    const _hP0 = _hInfo.programs ? _hInfo.programs.length : 0, _hG0 = _hInfo.memory.geometries, _hX0 = _hInfo.memory.textures;
    this._safe("update", () => this.update(scaledDelta, rawDelta)); // the frame is drawn whatever happens in here
    const _hT1 = performance.now();

    this.renderer.info.reset();
    // shadow budget: when the frame rate is below ~50 the sun shadow map is redrawn every 2nd frame (the sun barely moves;
    // dynamic casters only lag by one frame), which removes a whole extra pass over the casters from half of the frames
    {
      this._shadowTick = (this._shadowTick || 0) + 1;
      const every = this.quality === 0 ? 3 : Math.max(this.governor.now.shadow, (this._fps || 60) < 57 ? 2 : 1); // LITE (auto) keeps shadows but redraws them less often
      this.renderer.shadowMap.autoUpdate = false;
      if (this._shadowTick % every === 0) this.renderer.shadowMap.needsUpdate = true;
    }
    // a larger near plane in third person keeps depth precision high at range (no z-fighting on roofs / trim)
    {
      const fpNow = this.cameraMode === "first" || this._scopeView;
      const wantNear = fpNow ? (this.mode === "foot" && this.input.isMouseDown(2) ? 0.04 : 0.08) : 0.35; // aiming: the stock is right at the eye
      if (Math.abs(this.camera.near - wantNear) > 1e-4) {
        this.camera.near = wantNear;
        this.camera.updateProjectionMatrix();
      }
    }
    if (this.vehicles) {
      const dark = (this.dayNight.nightFactor || 0) > 0.42 || (this._weatherState?.rain || 0) > 0.55 ? 1 : 0;
      this.vehicles.night += (dark - this.vehicles.night) * Math.min(1, rawDelta * 2.5);
      this.car.clockText = this.dayNight.getClockString();
    }
    updateSceneMatrices(this.scene, this.camera);
    this._gpuBegin();
    {
      const sl = this.sunLight, p = sl.target.position;
      this._sunTo = (this._sunTo || new THREE.Vector3()).copy(sl.position).sub(p);
      this.farShadow = this.farShadow || new FarShadow(this.renderer, this.scene);
      this.farShadow.update(p, this._sunTo, this.quality >= 1 && sl.castShadow && sl.intensity > 0.05 && !this.chunkManager.activeInterior);
    }
    // Render live rearview mirror right before main PostFX pass!
    this.renderRearviewMirror();

    const slowMoChroma = Math.max(0, (1 - this.timeScale) * 0.42);
    const maxVSpd = this.car.specs?.maxSpeed || 48;
    // shared lighting / quality state for the enhanced shaders, then the planar water reflection (HIGH only)
    {
      const ws = this._weatherState;
      this.camera.updateMatrixWorld();
      // Project underbody occlusion onto the road itself, including ramps.
      const car = this.car, type = car.vehicleType;
      const width = car.isBike() ? 0.33 : type === "auto" ? 0.71 : type === "truck" ? 1.19 : type === "monster" ? 1.47 : 0.98;
      const length = car.isBike() ? 1.02 : type === "auto" ? 1.36 : type === "truck" ? 3.62 : 2.24;
      GFX.u.uCarOrigin.value.copy(car.mesh.position);
      GFX.u.uCarFootprint.value.set(Math.cos(car.heading), Math.sin(car.heading),
        car.mesh.visible && !car.isAirVehicle() ? width : 0, length);
      GFX.u.uRoadWet.value = Math.max(this.rainFX?.wet || 0, (ws?.rain || 0) * 0.82);
      GFX.update({
        time: performance.now() * 0.001,
        camera: this.camera,
        sunDir: this.dayNight.sunDir,
        sunColor: this.sunLight.color,
        sunStrength: this.dayNight.sunStrength || 0,
        nightFactor: this.dayNight.nightFactor,
        skyColor: this.dayNight.currentSky,
        zenithColor: this.dayNight.curZenith,
        wind: ws ? Math.min(1.5, ws.wind ?? 0.3) : 0.3,
        rain: ws ? ws.rain ?? 0 : 0,
      });
      this.water.renderReflection(
        this.camera,
        this.quality >= 2 && this.usePostFX && GFX.flags.reflection && !this.chunkManager.activeInterior && this.cameraMode !== "first",
        this._fps || 60,
        this.governor.now.water
      );
    }
    this.chunkManager.trees.update(this.camera.position);
    this.chunkManager.props.update(this.camera.position);
    this.chunkManager.grass.update(this.camera.position, rawDelta, this.quality >= 2 && this.governor.level < 3);
    this.chunkManager.roadNetwork?.updateLamps(this.camera.position);
    this._updateReflections();
    // chunks behind the camera and things of a few pixels do not get draw calls
    beginCull(this.camera, this.postFX?._h || this.container.clientHeight, (this.quality >= 2 ? 2 : this.quality === 1 ? 2.6 : 3.4) * this.governor.now.px);
    cullGroups(this.chunkManager.activeChunks.values(), this.camera, this.sunLight.target.position, 75, this.sunLight.shadow.getFrustum());
    if (!this.usePostFX) {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    } else this.postFX.render({
      damageFlash: Math.max(this.damageFlash, slowMoChroma),
      speedRatio: this.mode === "car" ? (this.cameraMode === "first" ? 0 : Math.abs(this.car.speed) / maxVSpd) : (this.player.flyMode ? Math.min(1.2, this.player.flySpeedRatio * 1.15) : 0),
      nightFactor: this.dayNight.nightFactor,
      sunDir: this.dayNight.sunDir,
      sunStrength: this.dayNight.sunStrength || 0,
      vol: this._volFogParams(),
    });
    endCull();
    showGroups();
    this._gpuEnd();
    this.lastDrawCalls = this.renderer.info.render.calls;
    {
      const end = performance.now();
      this._hLastEnd = end;
      this._cpuMs = this._cpuMs ? this._cpuMs + (end - _hT0 - this._cpuMs) * 0.05 : end - _hT0;
      this._reportHitch(end - _hT0 + _hGap, _hGap, _hT1 - _hT0, end - _hT1,
        (_hInfo.programs ? _hInfo.programs.length : 0) - _hP0, _hInfo.memory.geometries - _hG0, _hInfo.memory.textures - _hX0);
    }
    this.trackPerformance();
  };

  // what the cars mirror: one side of a small cube every couple of frames, the whole cube after a jump across the map
  _updateReflections() {
    const R = this.reflections;
    GLASS.uCityMix.value = R && GFX.localReflections && !this.chunkManager.activeInterior ? 1 : 0;
    // Don't leave a one-frame lightning flash baked into just one side of the cube.
    if (!R || this.chunkManager.activeInterior || this._weatherState?.lightningFlash > 0.01) return;
    const p = this.mode === "car" ? this.car.mesh.position : this.player.mesh.position;
    const at = (this._reflAt = this._reflAt || new THREE.Vector3(1e6, 0, 0)), jump = at.distanceToSquared(p) > 3600;
    at.set(p.x, p.y + 1.6, p.z);
    const less = this.governor.now.refl;
    if (!less && !jump) return; // the mirror image stands still for a while
    R.update(at, { sun: this.sunLight, hemi: this.hemiLight, every: (this.quality >= 2 ? 3 : this.quality === 1 ? 5 : 12) * (less || 1), force: jump });
  }

  // keep the 3rd-person camera from poking through walls: march pivot -> camera and stop at the first solid
  /** The distance factor of this frame: glides to what the wheel asked for. min keeps the camera out of the bodywork. */
  easeCamZoom(dt, min) {
    const want = Math.max(min, this.camZoom || 1);
    return (this._zoomNow = THREE.MathUtils.lerp(this._zoomNow ?? want, want, 1 - Math.exp(-11 * dt)));
  }

  adjustCamZoom(d) {
    this.camZoom = THREE.MathUtils.clamp((this.camZoom || 1) * Math.exp(d), this.mode === "car" ? 0.45 : 0.32, 3.2);
    this.showToast?.(`Camera distance ${Math.round(this.camZoom * 100)}%`);
  }

  toggleCinematic() {
    this.camCine = !this.camCine;
    this.showToast?.(this.camCine ? "Cinematic camera ON (follow + sway)" : "Cinematic camera OFF");
  }

  clipCamera(px, py, pz, cam) {
    const cm = this.chunkManager;
    const dx = cam.x - px, dy = cam.y - py, dz = cam.z - pz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    const steps = Math.ceil(len / 0.6);
    let last = 0;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const x = px + dx * f, y = py + dy * f, z = pz + dz * f;
      cm.camProbe = true;
      const blocked = cm.resolveCollision(x, z, 0.4, y - 0.9).hit;
      cm.camProbe = false;
      if (blocked) break;
      last = f;
    }
    if (last < 1) {
      const f = Math.max(0.12, last - 0.04);
      cam.set(px + dx * f, py + dy * f, pz + dz * f);
    }
  }

  update(delta, rawDelta = delta) {
    if (this.trial.run && (this.isWasted || this.studioOpen || this.editor.active)) this.trial.stop();
    if (this.mapOpen) {
      this.input.consumeMouseDelta();
      return;
    }
    if (this.editor.active) { // the world stands still while a mission is being built
      this.input.consumeMouseDelta();
      this.editor.update(rawDelta);
      return;
    }
    if (this.studioOpen) {
      this.input.consumeMouseDelta();
      if (!this.studioGizmo.isDraggingGizmo) {
        this.player.update(delta, this.input, this.camYaw, this.camPitch, {
          studioOpen: true,
        });
        this.dummyAnim.update(delta);
        const Q = this.studioPair, H = this.player.heading, pm = this.player.mesh.position, g = this.dummyRig.group;
        if (this.studioDuo) this.studioDuo.update(delta * this.studioDuo.rate); else {
          if (Q && !(this.dummyResetTimer > 0)) {
            const x = pm.x - Math.sin(H) * Q.P.gap, z = pm.z - Math.cos(H) * Q.P.gap;
            g.position.set(x, getSurfaceY(x, z, pm.y), z); g.rotation.y = Q.P.face < 0 ? H : H + Math.PI;
            if (Q.grips) { this.player.mesh.updateMatrixWorld(true); g.updateMatrixWorld(true); closeGrips(Q.P.grips, Q.t, this.player.rig, this.dummyRig); }
          }
          if (this.player.rig.human) this.player.rig.human.clipFace = this.studioFaces?.[0] || "";
          if (this.dummyRig.human) this.dummyRig.human.clipFace = this.studioFaces?.[1] || "";
        }
      }

      if (this.dummyRagdollTimer > 0) {
        this.dummyRagdollTimer -= delta;
        if (this.dummyRagdollTimer <= 0 && this.dummyPendingHit) {
          const { dir, kb, zone, lift, dry } = this.dummyPendingHit;
          this.dummyRig.group.visible = false;
          this.ragdolls.spawn(
            this.dummyRig.group.position,
            this.dummyRig.group.rotation.y,
            { x: dir.x * kb, y: lift ?? 3.2, z: dir.z * kb },
            { shirt: 0xd9383a, pants: 0x1e293b, skin: 0xe0ac82 },
            zone,
            this.dummyRig,
            { sourceType: "melee", dry }
          );
          this.dummyResetTimer = 2.6;
        }
      }
      if (this.dummyResetTimer > 0) {
        this.dummyResetTimer -= delta;
        if (this.dummyResetTimer <= 0) {
          this.ragdolls.clearAll();
          this.dummyRig.group.visible = true;
          this.dummyAnim.stopOverlays();
          this.dummyAnim.setBase("idle", 1.0);
        }
      }

      this.weapons.update(delta);
      this.holes?.update(delta, this.mode === "car" ? this.car.mesh.position : this.player.mesh.position);
      BloodFX.update(delta);
      if (this.playerHealth >= 98 && this.player.rig._wounds?.length) BloodFX.clear(this.player.rig);
      this.ragdolls.update(delta, this.chunkManager);

      const p = this.player.mesh.position;
      const d = this.dummyRig.group.position;
      const focus = {
        x: (p.x + d.x) * 0.5,
        y: (p.y + d.y) * 0.5,
        z: (p.z + d.z) * 0.5,
      };
      this.studioGizmo.updateCamera(delta, focus, this.player.heading + 0.9);
      return;
    }

    // hit-stop: a tiny impact pause for punches. Capped so chained hits can't stack into a visible freeze,
    // so a pause is never longer than ~2 frames.
    if (this.hitStopTimer > 0.04) this.hitStopTimer = 0.04;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDelta;
      return;
    }

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - rawDelta * 2.5);
      this.syncCombatHUD();
    }

    if (this.isWasted) {
      if (this.fpView.active || this.fpView.scoped) this.fpView.update(this.camera, { active: false });
      this.input.consumeMouseDelta();
      this.ragdolls.update(rawDelta * 0.45, this.chunkManager);
      this.vehicleFX.update(rawDelta * 0.5);
      this.wastedTimer -= rawDelta;
      if (this.wastedTimer <= 0) {
        this.isWasted = false;
        this.playerHealth = 100;
        this.player.balance = null;
        this.player.hitStun = 0;
        this.player.collapse = this.player.anim.dizzy = null;
        this.network?.notifyRespawned();
        if (this.playerBody?.drive?.rig === this.player.rig) this.ragdolls.release(this.playerBody);
        this.playerBody = null;
        BloodFX.clear(this.player.rig);
        this.slowMoTimer = 0;
        this.timeScale = 1.0;
        this.police.resetWanted();
        this.mode = "car";
        this.player.mesh.visible = false;
        this.car.repair();
        this.car.mesh.position.set(0, getTerrainHeight(0, 35), 35);
        this.car.heading = 0;
        this.car.mesh.rotation.set(0, 0, 0);
        this.camPitch = 0.32;
        this.car.setFirstPersonView(
          this.cameraMode === "first",
          this.mirrorRT.texture
        );
        this.syncCombatHUD();
      }
      return;
    }

    this.handleModeToggle();
    this.updateVictims(delta);
    const isHijacking = this.updateCarjackSequence(delta);
    const isFinisher = this.updateFinisherSequence(delta, rawDelta);
    const allCarMeshes = this.getAllCarMeshes();

    const { dx, dy } = this.input.consumeMouseDelta();
    const wDef = this.player.getActiveWeaponDef();
    const isGun = wDef.isGun;
    const isAiming =
      this.mode === "foot" &&
      !isHijacking &&
      !isFinisher &&
      isGun &&
      this.input.isMouseDown(2);

    const sensitivity = isAiming
      ? wDef.id === "sniper"
        ? 0.0008
        : 0.0018
      : 0.0028;

    const isCarFirstPerson = this.mode === "car" && this.cameraMode === "first";
    const ownDriver = this.car.modelRoot?.userData?.driver || this.car.mesh.userData?.driver;
    if (ownDriver) ownDriver.visible = false; // the real player rig sits in the seat instead
    if (this.mode !== "car" && !isHijacking && this.player.mesh.scale.x !== 1) this.player.mesh.scale.setScalar(1);
    const isFootFirstPerson =
      this.mode === "foot" &&
      this.cameraMode === "first" &&
      !isFinisher &&
      !isHijacking;
    // sniper / railgun aimed from third person: drop into the scope at the eye (like GTA), sights everywhere else
    const curOptic = this.player.getOptic(wDef.id);
    const scopeTP = isAiming && !isFootFirstPerson && (curOptic === "scope" || wDef.id === "railgun");
    const fpCam = isFootFirstPerson || scopeTP;
    this._scopeView = scopeTP;
    const fpAdsFov = fpCam && isAiming ? this.fpView.adsFov(wDef.id, curOptic) : null;
    const lookSens = fpAdsFov ? 0.0028 * Math.max(0.16, fpAdsFov / 74) : sensitivity;

    const counter = this.mode === "foot" && !isHijacking && !isFinisher && !isAiming &&
      !this.player.inCover && !this.currentInterior && !this.missions.run && !this.player.flyMode &&
      nearbyCounter(this.chunkManager, this.player.mesh.position);
    // Leave E available for buying food and collecting items.
    {
      const typing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "");
      const pkL = !typing && this.input.isPressed("KeyQ");
      const pkR = !typing && !counter && this.input.isPressed("KeyE") && !this.animals.near && !this.pickups.findNearest(this.player.mesh.position);
      const pt = this.mode !== "foot" || this.player.inCover || isHijacking || isFinisher ? 0 : (pkR ? 1 : 0) - (pkL ? 1 : 0);
      this._peek = (this._peek || 0) + (pt - (this._peek || 0)) * (1 - Math.exp(-11 * rawDelta));
      if (Math.abs(this._peek) < 0.003) this._peek = 0;
      this.player.peekLean = this._peek;
    }

    if (!isFinisher && (dx !== 0 || dy !== 0)) {
      if (isCarFirstPerson) {
        // Free-look inside cockpit to glance at left/right side mirrors!
        this.fpLookYaw = THREE.MathUtils.clamp(
          this.fpLookYaw - dx * 0.0022,
          -1.2,
          1.2
        );
        this.fpLookPitch = THREE.MathUtils.clamp(
          this.fpLookPitch - dy * 0.0018,
          -0.38,
          0.35
        );
      } else {
        this.camYaw -= dx * lookSens;
        const flying = this.mode === "foot" && this.player.flyMode;
        const minPitch = flying ? -1.1 : this.mode === "foot" ? -0.65 : -0.15;
        const maxPitch = flying ? 1.35 : this.mode === "foot" ? 0.85 : 1.15;
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch + dy * lookSens,
          minPitch,
          maxPitch
        );
      }
    }

    if (!isFinisher) {
      let targetFov = isCarFirstPerson ? 76 : isFootFirstPerson ? 74 : 65;
      if (isAiming) {
        targetFov = fpAdsFov || wDef.zoomFov || 46;
      } else if (this.mode === "car") {
        const boostRatio = Math.min(
          1,
          Math.abs(this.car.speed) / (this.car.specs?.maxSpeed || 48)
        );
        targetFov += boostRatio * boostRatio * (this.car.vehicleType === "plane" ? 15 : 11);
      }
      if (this.mode === "foot" && this.player.flyMode) {
        this.flightFovKick = Math.max(0, this.flightFovKick - rawDelta * 1.6);
        targetFov += this.player.flySpeedRatio * 18 + this.flightFovKick * 10;
      }
      if (this.player.lungeBurst > 0) {
        this.player.lungeBurst = 0;
        this.hitFov = Math.max(this.hitFov, 5);
        const lp = this.player.mesh.position;
      }
      this.hitFov = Math.max(0, this.hitFov - rawDelta * 14);
      targetFov += this.hitFov + (this.rageT > 0 ? 4 : 0);
      if (Math.abs(this.camera.fov - targetFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.lerp(
          this.camera.fov,
          targetFov,
          1 - Math.exp(-12 * rawDelta)
        );
        this.camera.updateProjectionMatrix();
      }
    }

    let activePos, activeHeading;
    this.currentPrompt = "";

    if (this.mode !== "car" && this.car.runawayT > 0) {
      // the abandoned car keeps rolling (throttle held for a moment) until it plows into something
      this.car.runawayT -= delta;
      const held = this.car.runawayT > 4.6;
      this._ghostInput = this._ghostInput || {
        held: false,
        isPressed(c) { return this.held && c === "KeyW"; },
        isMouseDown() { return false; },
        consumeMouseDelta() { return { dx: 0, dy: 0 }; },
      };
      this._ghostInput.held = held;
      this.car.update(delta, this._ghostInput, (p) => this.triggerExplosion(p, false));
    }

    if (this.mode === "car") {
      this.car.update(delta, this.input, (p) => this.triggerExplosion(p, false));
      this.car.setFirstPersonView(isCarFirstPerson, this.mirrorRT.texture);

      // Visible Animated Superbike Rider (hides only head in 1st-person helmet-cam so hands stay visible!)
      if (this.car.isBike()) {
        this.player.syncToBike(this.car, delta);
        if (this.player.rig?.head) {
          this.player.rig.head.visible = !isCarFirstPerson;
        }
      } else if (!this.car.isAirVehicle() || this.car.getDriverEyeLocalOffset().node) {
        this.player.syncToCar(this.car, delta);
        // a modelled cabin shows the player's own arms and legs, only the head is left out
        const own = !!this.car.getDriverEyeLocalOffset().node;
        this.player.mesh.visible = !isCarFirstPerson || own;
        if (this.player.rig?.head) this.player.rig.head.visible = !(isCarFirstPerson && own);
      } else {
        this.player.mesh.visible = false;
      }

      activePos = this.car.mesh.position;
      activeHeading = this.car.heading;

      // Height-Aware Wall, Divider, Side Barrier & Flyover Pillar Collisions!
      const skipAirWall = this.car.isAirVehicle() && activePos.y > 46;
      if (!skipAirWall) {
        // Multi-circle (nose / middle / tail) resolve -> one smooth net push
        const shape = this.car.getCollisionShape();
        const cfx = -Math.sin(this.car.heading);
        const cfz = -Math.cos(this.car.heading);
        let curX = activePos.x;
        let curZ = activePos.z;
        let anyHit = false;
        for (let iter = 0; iter < 2; iter++) {
          let pushX = 0;
          let pushZ = 0;
          for (let k = 0; k < shape.offsets.length; k++) {
            const o = shape.offsets[k];
            const sx = curX + cfx * o;
            const sz = curZ + cfz * o;
            const r = this.chunkManager.resolveCollision(sx, sz, shape.r, activePos.y);
            if (!r.hit) continue;
            anyHit = true;
            const ddx = r.x - sx;
            const ddz = r.z - sz;
            if (Math.abs(ddx) > Math.abs(pushX)) pushX = ddx;
            if (Math.abs(ddz) > Math.abs(pushZ)) pushZ = ddz;
          }
          if (pushX === 0 && pushZ === 0) break;
          curX += pushX;
          curZ += pushZ;
        }
        const col = { hit: anyHit, x: curX, z: curZ };
        // anti-stuck: wedged in a corner while holding the throttle -> ease the car back out and let it slide free
        const driveKey = this.input.isPressed("KeyW") || this.input.isPressed("KeyS") || this.input.isPressed("ArrowUp") || this.input.isPressed("ArrowDown");
        if (anyHit && driveKey && Math.abs(this.car.speed) < 2.2 && !this.car.isAirVehicle()) this.stuckT = (this.stuckT || 0) + delta;
        else this.stuckT = Math.max(0, (this.stuckT || 0) - delta * 2);
        if (this.stuckT > 0.9) {
          this.stuckT = 0;
          const pdx = curX - activePos.x, pdz = curZ - activePos.z;
          const pl = Math.hypot(pdx, pdz);
          const bx = pl > 0.01 ? pdx / pl : -cfx * 0, bz = pl > 0.01 ? pdz / pl : 0;
          // step out along the wall normal (or backwards) and give a small shove
          this.car.mesh.position.x += (pl > 0.01 ? bx : -cfx) * 1.1;
          this.car.mesh.position.z += (pl > 0.01 ? bz : -cfz) * 1.1;
          this.car.speed = this.car.speed >= 0 ? -3 : 3;
          this.showToast("UNSTUCK");
        }
        if (col.hit) {
          const hitRes = this.car.handleWallCollision(
            col.x,
            col.z,
            (p) => this.triggerExplosion(p, false),
            (x, y, z, cnt) => this.weapons.spawnBurst(x, y, z, cnt)
          );
          if (hitRes.camShake > 0) {
            this.camShake = Math.max(this.camShake, hitRes.camShake);
          }
          if (this.car.isBike() && this.car.lastVn > 10) {
            this.crashPlayerBike(this.car.vx || 0, this.car.vz || 0, this.car.lastVn);
          }
        }
      }

      // Contextual Vehicle, Gear & Camera Prompts
      const gTag = `GEAR ${this.car.gear} (${this.car.manualMode ? "MAN" : "AUTO"})`;
      if (this.car.isFlipped) {
        this.currentPrompt =
          "VEHICLE FLIPPED! Hold [A]/[D] or Press [R] to Flip Upright | [F] Exit";
      } else if (this.car.vehicleType === "plane") {
        this.currentPrompt =
          "STUNT PLANE: [W] Thrust | [Space] Pitch Up | [C] Dive | [Shift] Boost | [Tab] View";
      } else if (this.car.vehicleType === "heli") {
        this.currentPrompt =
          "CHOPPER: [Space] Up | [C] Down | [W/S] Pitch | [Q/E] Strafe | [Tab] View";
      } else if (this.car.isBike()) {
        this.currentPrompt = `${gTag} | [Space] Slide | [W+Space] Burnout | [Shift] Wheelie | [M] Auto/Man | [Q/E] Shift | [Tab] ${isCarFirstPerson ? "3rd" : "1st"} Person`;
      } else {
        this.currentPrompt = `${gTag} | [Space] Drift | [W+Space] Burnout | [Q/E] Shift | [Tab] ${isCarFirstPerson ? "3rd" : "1st"} Person Cockpit`;
      }

      if (isCarFirstPerson) {
        if (
          dx === 0 &&
          dy === 0 &&
          performance.now() - this.input.lastMouseMove > 1400
        ) {
          this.fpLookYaw = THREE.MathUtils.lerp(
            this.fpLookYaw,
            0,
            1 - Math.exp(-5 * rawDelta)
          );
          this.fpLookPitch = THREE.MathUtils.lerp(
            this.fpLookPitch,
            0,
            1 - Math.exp(-5 * rawDelta)
          );
        }

        this.car.mesh.updateMatrixWorld(true);
        const eyeOff = this.car.getDriverEyeLocalOffset();
        const eyeNode = eyeOff.node || this.car.mesh;
        this._fpEye.set(eyeOff.x, eyeOff.y, eyeOff.z);
        eyeNode.localToWorld(this._fpEye);
        this.camera.position.copy(this._fpEye);

        const steerGlance = (this.car.steerAngle || 0) * 0.16;
        this._fpEuler.set(
          this.fpLookPitch - (this.car.real && this.car.isBike() ? 0.27 : this.car.vehicleType === "heli" ? 0.15 : 0.04),
          this.fpLookYaw + steerGlance,
          0,
          "YXZ"
        );
        this._fpLookQuat.setFromEuler(this._fpEuler);
        eyeNode.getWorldQuaternion(this.camera.quaternion).multiply(this._fpLookQuat);
      } else {
        this._camT += rawDelta;
        const spdR = Math.min(1, Math.abs(this.car.speed) / (this.car.specs?.maxSpeed || 48));
        const autoAlignDelay = this.camCine ? 250 : this.car.isBike() ? 350 : 900;
        if (
          dx === 0 &&
          dy === 0 &&
          (Math.abs(this.car.speed) > 1 || this.car.isAirVehicle()) &&
          performance.now() - this.input.lastMouseMove > autoAlignDelay
        ) {
          let follow = activeHeading;
          if (!this.car.isAirVehicle() && this.car.speed > 6) { // in a drift it looks down the road, the car turns under it
            const way = Math.atan2(-this.car.vx, -this.car.vz);
            follow += Math.atan2(Math.sin(way - follow), Math.cos(way - follow)) * 0.65;
          }
          const diff = Math.atan2(
            Math.sin(follow - this.camYaw),
            Math.cos(follow - this.camYaw)
          );
          this.camYaw += diff * (1 - Math.exp(-(this.camCine ? 2.2 + spdR * 2.4 : this.car.isBike() ? 7 + spdR * 4 : 2.8 + spdR * 3.2) * rawDelta));
          const restPitch = this.car.isAirVehicle() ? 0.22 : this.camCine ? 0.2 : 0.3;
          this.camPitch = THREE.MathUtils.lerp(
            this.camPitch,
            restPitch,
            2.5 * rawDelta
          );
        }

        const baseDist =
          this.car.vehicleType === "plane"
            ? 16.5
            : this.car.vehicleType === "heli"
              ? 15.0
              : this.car.vehicleType === "monster"
                ? 13.0
                : this.car.isBike()
                  ? 7.2
                  : 11;
        // the lens opens with speed, so the camera moves in by as much: the car keeps its size on the screen
        const lens = Math.min(1, Math.tan(THREE.MathUtils.degToRad(32.5)) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
        // pulling away it hangs back for a moment, braking brings it closer
        const pull = THREE.MathUtils.clamp((this.car.push || 0) * 0.022, -0.55, 0.45);
        this._camPull = THREE.MathUtils.lerp(this._camPull || 0, this.car.isAirVehicle() ? 0 : pull, 1 - Math.exp(-4 * rawDelta));
        const dist = (baseDist * this.easeCamZoom(rawDelta, 0.45) * (this.camCine ? 0.92 : 1) + spdR * (this.camCine ? 1.1 : 0.4)) * lens + this._camPull;
        const lookYOff = this.car.isAirVehicle()
          ? 2.1
          : this.car.isBike()
            ? 1.3
            : 1.8;

        const sway = this.camCine ? Math.sin(this._camT * 0.55) * 0.9 * (0.4 + spdR) : 0;
        const camX =
          activePos.x + Math.sin(this.camYaw + sway * 0.05) * Math.cos(this.camPitch) * dist;
        const camZ =
          activePos.z + Math.cos(this.camYaw + sway * 0.05) * Math.cos(this.camPitch) * dist;
        const camMinY = getSurfaceY(camX, camZ, activePos.y) + 0.65;
        this.tempCamPos.set(
          camX,
          Math.max(
            camMinY,
            activePos.y + lookYOff + Math.sin(this.camPitch) * dist + (this.camCine ? Math.sin(this._camT * 0.8) * 0.25 : 0)
          ),
          camZ
        );
        this.clipCamera(activePos.x, activePos.y + lookYOff, activePos.z, this.tempCamPos);
        // it rides along with the car and only eases its place around it: easing the place in the world
        // left it further behind the faster the car went, and the car shrank to half its size
        if (this._carCamAt) {
          const mx = activePos.x - this._carCamAt.x, my = activePos.y - this._carCamAt.y, mz = activePos.z - this._carCamAt.z;
          if (mx * mx + my * my + mz * mz < 36) this.camera.position.set(this.camera.position.x + mx, this.camera.position.y + my * 0.8, this.camera.position.z + mz);
          this._carCamAt.copy(activePos);
        } else this._carCamAt = activePos.clone();
        this.camera.position.lerp(
          this.tempCamPos,
          1 - Math.exp(-(this.camCine ? 6.5 : 10) * rawDelta)
        );
        this.clipCamera(activePos.x, activePos.y + lookYOff, activePos.z, this.camera.position);
        // look slightly ahead of the car (GTA-style), more in cinematic mode
        const la = (this.camCine ? 1.6 : 0.7) * spdR * Math.sign(this.car.speed || 1);
        this.camera.lookAt(
          activePos.x - Math.sin(activeHeading) * la,
          activePos.y + lookYOff,
          activePos.z - Math.cos(activeHeading) * la
        );
      }
    } else {
      // ON-FOOT MODE (Supports Third-Person, First-Person FPS & Seamless Walk-In Interiors!)
      this._carCamAt = null;
      this.car.setFirstPersonView(false);
      if (this.player.rig?.head) {
        this.player.rig.head.visible = !fpCam;
      }

      const onMeleeHit = (
        target,
        dmg,
        dir,
        kb,
        hitZone,
        impactClip,
        heavyFlag,
        rDelay
      ) =>
        this.handleMeleeImpact(
          this.player.mesh.position,
          target,
          dmg,
          dir,
          kb,
          hitZone,
          impactClip,
          heavyFlag,
          rDelay
        );

      this._onMeleeHit = onMeleeHit;
      if (!isHijacking && !isFinisher) {
        this.player.update(delta, this.input, this.camYaw, this.camPitch, {
          chunkManager: this.chunkManager,
          carMeshes: allCarMeshes,
          studioOpen: false,
          getMeleeTargets: () => this.getMeleeTargets(),
          onMeleeImpact: onMeleeHit,
        });
        if (
          fpCam &&
          this.player.rollTimer <= 0 &&
          !this.player.inCover
        ) {
          this.player.heading = this.camYaw;
          this.player.mesh.rotation.y = this.camYaw;
        }
        const slam = this.player.slamImpact;
        if (slam) {
          // ground slam: the higher the dive, the wider and harder the shockwave
          this.player.slamImpact = null;
          const h = Math.min(slam.h, 14);
          this.shockwave(slam.x, slam.z, slam.y, Math.min(9, 3.2 + h * 0.45), 10 + h * 1.4, 26 + h * 5, 20 + h * 6);
        }
        const li = this.player.lastLandImpact || 0;
        if (li > 0) {
          this.player.lastLandImpact = 0;
          if (li > 24 && !this.player.superJump && !this.player.isFlying) {
            // hard landing from height: tumble with real joints, take fall damage
            this.startPlayerRagdoll(this.player.vx * 0.8, this.player.vz * 0.8, 2.2, Math.min(70, (li - 20) * 3.4));
          }
        }
      }

      activePos = this.player.mesh.position;
      activeHeading = this.player.heading;

      // a vault or a ledge pull-up goes over the very box that would push him back
      if (!this.player.inCover && !isHijacking && !isFinisher && !this.player.parkour?.crossing) {
        const col = this.chunkManager.resolveCollision(
          activePos.x,
          activePos.z,
          0.58,
          activePos.y
        );
        if (col.hit) {
          activePos.x = col.x;
          activePos.z = col.z;
        }
      }

      const gDown = this.input.isPressed("KeyG");
      const nearFinisher =
        !isHijacking && !isFinisher && this.player.isGrounded
          ? this.findFinisherTarget(activePos)
          : null;

      if (this.missions.sneak) { if (gDown && !this.gKeyWasPressed && !isFinisher) this.missions.takedown(); } else if (nearFinisher && gDown && !this.gKeyWasPressed) {
        this.startFinisher(nearFinisher);
      }
      const execMonster = !nearFinisher && !isHijacking && !isFinisher && this.player.isGrounded ? this.findExecutable(activePos) : null;
      if (execMonster) {
        this.currentPrompt = `G: EXECUTE ${execMonster.def.label}`;
        if (gDown && !this.gKeyWasPressed) this.executeMonsterSeq(execMonster);
      } else if (this.rage >= 100 && this.rageT <= 0 && !nearFinisher) {
        this.currentPrompt = "T: UNLEASH SPARTAN RAGE";
      }
      const tDown = this.input.isPressed("KeyT");
      if (tDown && !this.tKeyWasPressed) this.activateRage();
      this.tKeyWasPressed = tDown;
      this.gKeyWasPressed = gDown;

      const nearPickup =
        !isHijacking && !isFinisher
          ? this.pickups.findNearest(activePos)
          : null;
      const eDown = this.input.isPressed("KeyE");

      if (nearPickup && eDown && !this.eKeyWasPressed) {
        this.player.addWeapon(nearPickup.weaponId, nearPickup.ammo);
        this.pickups.collect(nearPickup);
      }

      if (isFinisher && this.finisherSeq) {
        this.currentPrompt = this.finisherSeq.duo ? "" : `BRUTAL FINISHER: ${this.finisherSeq.kind}`;
      } else if (nearPickup) {
        this.currentPrompt = `[E] Pick up ${nearPickup.name}`;
      } else if (counter && !execMonster && !gDown) {
        // Another customer in the queue can also be in range for G.
        const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
        this.currentPrompt = orderAt(this, counter, !typing && eDown && !this.eKeyWasPressed);
      } else if (nearFinisher) {
        this.currentPrompt = nearFinisher.isGround
          ? `[G] FINISHER (HEAD STOMP / GROUND & POUND)`
          : `[G] FINISHER (NECK RIP / GUT RIP / ARM SNAP / SPINE BREAKER)`;
      } else if (!isHijacking) {
        const vehicle = this.nearestVehicle(activePos);
        if (vehicle && vehicle.kind !== "own") {
          const name = vehicle.kind === "police" ? "POLICE CRUISER" : vehicle.ref.name || vehicle.ref.type;
          this.currentPrompt = `[F] ${vehicle.ref.variant === "scooter" ? "Ride" : "Steal"} ${name}`;
        } else if (vehicle) {
          this.currentPrompt = `[F] Enter ${this.car.specs.name} | [Tab] ${isFootFirstPerson ? "3rd" : "1st"} Person`;
        } else if (this.player.inCover) {
          this.currentPrompt = isGun
            ? "IN COVER (A/D Move | Hold RMB: Peek & Shoot | LMB: Blind Fire | Q Exit)"
            : this.player.coverData?.type === "low" ? "IN COVER (A/D Move | Space: Vault | Q Exit)" : "IN COVER (A/D Move, hold at a corner to go round | Q Exit)";
        } else if (this.player.isCrouching) {
          this.currentPrompt = "CROUCHING (C to Stand | X/Alt: Dodge Roll)";
        } else if (this.currentInterior) {
          this.currentPrompt = `${this.currentInterior.label} | [Tab] ${isFootFirstPerson ? "3rd" : "1st"} Person`;
        }
      }
      this.eKeyWasPressed = eDown;

      if (!isFinisher) {
        if (fpCam) {
          const eyeY = activePos.y + this.player.getEyeHeight() - 0.05;
          const fwdX = -Math.sin(this.camYaw);
          const fwdZ = -Math.cos(this.camYaw);
          const pk = this._peek || 0;
          this.camera.position.set(
            activePos.x + fwdX * 0.14 + Math.cos(this.camYaw) * pk * 0.55,
            eyeY - Math.abs(pk) * 0.07,
            activePos.z + fwdZ * 0.14 - Math.sin(this.camYaw) * pk * 0.55
          );
          if (pk) this.clipCamera(activePos.x + fwdX * 0.14, eyeY, activePos.z + fwdZ * 0.14, this.camera.position); // never peek through walls / cars
          const lookX =
            this.camera.position.x + fwdX * Math.cos(this.camPitch) * 30;
          const lookY = eyeY - Math.sin(this.camPitch) * 30;
          const lookZ =
            this.camera.position.z + fwdZ * Math.cos(this.camPitch) * 30;
          this.camera.lookAt(lookX, lookY, lookZ);
          if (pk) this.camera.rotateZ(-pk * 0.27);
        } else {
          let dist = isAiming
            ? wDef.id === "sniper"
              ? 1.45
              : 2.3
            : isGun
              ? 4.1
              : 4.8;
          if (!isAiming) dist *= this.easeCamZoom(rawDelta, 0.32);
          // GTA-style follow: while running forward and not touching the camera, drift behind the character
          const fdx = activePos.x - this._lastFootPos.x, fdz = activePos.z - this._lastFootPos.z;
          this._lastFootPos.copy(activePos);
          this._camT += rawDelta;
          const runningFwd = Math.hypot(fdx, fdz) / Math.max(rawDelta, 1e-3) > 1.8 && (this.input.keys["KeyW"] || this.input.keys["ArrowUp"]) && !this.input.keys["KeyS"];
          if (runningFwd && dx === 0 && dy === 0 && !isAiming && !this.player.inCover && !this.currentInterior && performance.now() - this.input.lastMouseMove > (this.camCine ? 600 : 1400)) {
            const dY = Math.atan2(Math.sin(activeHeading - this.camYaw), Math.cos(activeHeading - this.camYaw));
            this.camYaw += dY * (1 - Math.exp(-(this.camCine ? 2.0 : 1.1) * rawDelta));
          }
          // Smoothly pull 3rd-person camera slightly closer inside open buildings for crisp indoor view
          if (this.currentInterior && !isAiming) {
            dist = Math.min(dist, 3.35);
          }

          const shoulderRight = isGun
            ? isAiming
              ? wDef.id === "sniper"
                ? 0.55
                : 0.95
              : 0.82
            : 0.45;
          const rightX = Math.cos(this.camYaw);
          const rightZ = -Math.sin(this.camYaw);

          const pk3 = this._peek || 0;
          const pivotX = activePos.x + rightX * (shoulderRight + pk3 * 0.95);
          const pivotY = activePos.y + this.player.getEyeHeight() - Math.abs(pk3) * 0.08;
          const pivotZ = activePos.z + rightZ * (shoulderRight + pk3 * 0.95);

          const camX =
            pivotX + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
          const camZ =
            pivotZ + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;
          const camMinY = getSurfaceY(camX, camZ, activePos.y) + 0.55;

          this.tempCamPos.set(
            camX,
            Math.max(camMinY, pivotY + Math.sin(this.camPitch) * dist),
            camZ
          );
          this.clipCamera(pivotX, pivotY, pivotZ, this.tempCamPos);
          this.camera.position.lerp(
            this.tempCamPos,
            1 - Math.exp(-(this.camCine ? 9 : 16) * rawDelta)
          );
          this.clipCamera(pivotX, pivotY, pivotZ, this.camera.position);
          if (this.camCine && !isAiming) this.camera.position.y += Math.sin(this._camT * 0.7) * 0.05;

          const lookX =
            pivotX - Math.sin(this.camYaw) * Math.cos(this.camPitch) * 30;
          const lookY = pivotY - Math.sin(this.camPitch) * 30;
          const lookZ =
            pivotZ - Math.cos(this.camYaw) * Math.cos(this.camPitch) * 30;
          this.camera.lookAt(lookX, lookY, lookZ);
          if (pk3) this.camera.rotateZ(-pk3 * 0.13);
        }
      }

      const lmb = this.input.isMouseDown(0);
      const rmb = this.input.isMouseDown(2);
      if (!rmb && !this.prevRmb) this.rmbHold = 0;
      const vDown = this.input.isPressed("KeyV");

      if (!isHijacking && !isFinisher && !this.player.hitStun && !this.player.isDucking()) {
        const triggerMelee = (isHeavy) => {
          this.player.tryFreeFlowAttack(
            isHeavy,
            this.camYaw,
            () => this.getMeleeTargets(),
            onMeleeHit
          );
        };

        if (vDown && !this.vKeyWasPressed) triggerMelee(false);

        const customKeys = animLibrary.bindings.keys;
        for (const keyCode in customKeys) {
          const down = this.input.isPressed(keyCode);
          if (down && !this.prevCustomKeys[keyCode] && animLibrary.clips[customKeys[keyCode]]?.pair) this.duoKey(customKeys[keyCode]);
          else if (down && !this.prevCustomKeys[keyCode]) {
            this.player.triggerCustomClip(
              customKeys[keyCode],
              this.camYaw,
              () => this.getMeleeTargets(),
              onMeleeHit
            );
          }
          this.prevCustomKeys[keyCode] = down;
        }
        for (const c of combos.byKey()) { // a home-made combo: every press throws its next move
          const down = this.input.isPressed(c.key), id = c.id;
          if (down && !this.prevCustomKeys[id]) {
            const move = combos.peek(c);
            if (this.player.triggerCustomClip(move, this.camYaw, () => this.getMeleeTargets(), onMeleeHit)) combos.thrown(c, move);
          }
          this.prevCustomKeys[id] = down;
        }

        if (this.input.isPointerLocked && !this.player.isRolling()) {
          if (isGun && lmb) {
            const firedWeapon = this.player.activeWeapon; // the id the blast is credited to even if you switch before impact
            const firedDef = this.weapons.tryShoot(
              this.player,
              this.npcs,
              this.police,
              this.chunkManager,
              allCarMeshes,
              this.pickups,
              (severity, type) =>
                this.police.reportCrime(activePos, severity, type),
              (carMesh, dmg, hp, glass, dir, n) => this.damageCarByMesh(carMesh, dmg, hp, glass, dir, n),
              (pos, isRocket) => {
                this.network?.reportExplosion(pos, firedWeapon); // before the local blast: it may kill us, and a dead player cannot report
                this.triggerExplosion(pos, isRocket);
              }
            );
            if (firedDef) {
              this.traffic.threat = { x: activePos.x, z: activePos.z, t: this.traffic.time };
              this.camPitch = Math.max(-0.65, this.camPitch - firedDef.camKick);
              this.camShake = Math.max(this.camShake, firedDef.camKick * 2.2);
            }
          } else if (!isGun) {
            if (lmb && !this.prevLmb) triggerMelee(false);
            if (rmb) {
              this.rmbHold += delta;
              if (this.rmbHold > 0.5) this.hitFov = Math.max(this.hitFov, 2.5); // charge squeeze
            } else if (this.prevRmb) {
              if (this.rmbHold >= 0.5) this.doChargedSlam(onMeleeHit);
              else triggerMelee(true);
              this.rmbHold = 0;
            }
          }
        }
      }
      this.vKeyWasPressed = vDown;
      this.prevLmb = lmb;
      this.prevRmb = rmb;
    }

    const weatherState = this._weatherState = this.weather.update(
      delta,
      activePos,
      this.dayNight.nightFactor
    );
    this.postFX?.grade.update(delta, this.dayNight.time, weatherState, activePos, !!this.chunkManager.activeInterior);
    this.dayNight.update(
      delta,
      activePos.x,
      activePos.z,
      this.input.isPressed("KeyT"),
      weatherState
    );
    {
      let pd = 999, pPos = null;
      if (this.police.wantedLevel > 0) {
        const cars = this.police.getActiveCarMeshes();
        for (let i = 0; i < cars.length; i++) {
          const d = Math.hypot(cars[i].position.x - activePos.x, cars[i].position.z - activePos.z);
          if (d < pd) { pd = d; pPos = cars[i].position; }
        }
      }
      const cam = this.camera, cd = (this._camDir = this._camDir || new THREE.Vector3());
      cam.getWorldDirection(cd);
      const lis = (this._lis = this._lis || { x: 0, y: 0, z: 0, yaw: 0 });
      lis.x = cam.position.x; lis.y = cam.position.y; lis.z = cam.position.z; lis.yaw = Math.atan2(-cd.x, -cd.z);
      // the 3 nearest moving traffic cars get their own engine voice
      const tl = (this._tl = this._tl || []);
      tl.length = 0;
      {
        const cars = this.traffic.cars;
        for (let i = 0; i < cars.length; i++) {
          const c = cars[i];
          if (c.destroyed || !c.mesh.visible) continue;
          const d = (c.mesh.position.x - lis.x) ** 2 + (c.mesh.position.z - lis.z) ** 2;
          if (d > 70 * 70) continue;
          tl.push({ ref: c, x: c.mesh.position.x, z: c.mesh.position.z, speed: c.currentSpeed || 0, type: c.type, d });
        }
        tl.sort((a, b) => a.d - b.d);
        tl.length = Math.min(3, tl.length);
      }
      this._saveT = (this._saveT || 0) + delta;
    if (this._saveT > 10) { this._saveT = 0; this._saveGame(); }
    // sound and roadblocks are extras: if they ever throw they must not abort the rest of update() (traffic,
    // NPCs, ragdolls, chunks all run after this point - an audio error used to freeze all of them every frame)
    try {
    this.audio?.update({
        dt: delta,
        inCar: this.mode === "car",
        heli: this.mode === "car" && this.car.vehicleType === "heli",
        speedKmh: this.mode === "car" ? Math.abs(this.car.getSpeedKmh()) : 0,
        rpm: this.car.rpm,
        throttle: this.mode === "car" && this.input.isPressed("KeyW"),
        rain: weatherState.rain || 0,
        night: this.dayNight.nightFactor,
        wantedLevel: this.police.wantedLevel,
        policeDist: pd,
        policePos: pPos,
        vehicle: this.car.vehicleType,
        traffic: tl,
        metro: this.metro?.sample((this._ms = this._ms || [])) || null,
        air: this.air?.sample((this._as = this._as || [])) || null,
        listener: lis,
        brake: this.mode === "car" && this.input.isPressed("KeyS") && (this.car.speed || 0) > 3,
        drift: this.mode === "car" && !!this.car.isDrifting,
        footSpeed: this.mode === "foot" ? Math.hypot(this.player.vx || 0, this.player.vz || 0) : 0,
        grounded: this.mode === "foot" && !!this.player.isGrounded && !this.player.flyMode,
      });
    } catch (err) { if (!this._audioErr) { this._audioErr = true; console.warn("audio update failed", err); } }
    try {
      this.roadblocks?.update(delta, this.police.wantedLevel, activePos, this.mode === "car" ? this.car.heading : null, this.mode === "car" ? Math.abs(this.car.getSpeedKmh()) : 0);
    } catch (err) { if (!this._rbErr) { this._rbErr = true; console.warn("roadblock update failed", err); } }
    }
    // wet roads, puddles and wheel spray while it rains / after it rained
    if (!this.rainFX) this.rainFX = new RainFX(this.scene, this.chunkManager, getSurfaceY);
    {
      const em = (this._rainEm = this._rainEm || []);
      em.length = 0;
      if (!this.snowFX) this.snowFX = new SnowFX(this.scene, getSurfaceY);
      if (this.rainFX.wet > 0.2 || this.snowFX.k > 0.05) {
        const cp = this.car.mesh.position;
        if (this.mode === "car" && !this.car.isAirVehicle() && !this.car.bikeDown) {
          em.push({ id: "p", x: cp.x, y: cp.y, z: cp.z, yaw: this.car.mesh.rotation.y, speed: this.car.speed, type: this.car.vehicleType });
        }
        const tc = this.traffic.cars;
        for (let i = 0; i < tc.length; i++) {
          const c = tc[i];
          if (c.destroyed || c.fallen || !c.mesh.visible) continue;
          const dx = c.mesh.position.x - activePos.x, dz = c.mesh.position.z - activePos.z;
          if (dx * dx + dz * dz > 2500) continue;
          em.push({ id: i, x: c.mesh.position.x, y: c.mesh.position.y, z: c.mesh.position.z, yaw: c.mesh.rotation.y, speed: c.currentSpeed || 0, type: c.type });
        }
      }
      this.rainFX.update(delta, weatherState.rain, activePos, em);
      this.updateRoadDust(delta, activePos, weatherState.rain);
      this.updateCollapse();
      {
        const rn2 = this.chunkManager.roadNetwork;
        for (let i = 0; i < em.length; i++) em[i].onRoad = this.snowFX.k > 0.05 && rn2.isNearCurvedRoad(em[i].x, em[i].z, -1.0);
        this.snowFX.update(delta, activePos, em);
      }
    }

    // street furniture: cars (player + traffic) knock lamp posts and signal poles over
    {
      const rn = this.chunkManager.roadNetwork;
      if (!this._poleHooked) {
        this._poleHooked = true;
        rn.onBreak = (b) => {
          this.weapons.spawnBurst(b.x, (b.y || 0) + (b.kind === "lamp" ? 6.4 : 4.6), b.z, 16);
          if (this._poleByPlayer) {
            this.camShake = Math.max(this.camShake, 0.25);
            this.police?.reportCrime(new THREE.Vector3(b.x, b.y || 0, b.z), 6, "minor");
            this.showToast?.(b.kind === "lamp" ? "STREET LIGHT DESTROYED" : "TRAFFIC SIGNAL DESTROYED");
          }
        };
        this.traffic.world = (x, z, r, y) => {
          const a = this.chunkManager.resolveCollision(x, z, r, y);
          const b = rn.resolveRoadColliders(a.x, a.z, r, y);
          return { x: b.x, z: b.z, hit: a.hit || b.hit };
        };
        this.traffic.poles = (x, z, r, dx, dz) => rn.breakPolesNear(x, z, r, dx, dz);
      }
      if (this.mode === "car" && !this.car.isAirVehicle() && Math.abs(this.car.speed) > 4) {
        const sh = this.car.getCollisionShape();
        const cp = this.car.mesh.position, h = this.car.heading;
        const sn = Math.sin(h), cs = Math.cos(h);
        this._poleByPlayer = true;
        for (let i = 0; i < sh.offsets.length; i++) {
          const o = sh.offsets[i];
          if (rn.breakPolesNear(cp.x + sn * o, cp.z + cs * o, sh.r + 0.2, -sn * Math.sign(this.car.speed), -cs * Math.sign(this.car.speed))) {
            const sp = Math.abs(this.car.speed);
            this.car.speed *= 0.7;
            if (this.car.isBike() && sp > 12) this.crashPlayerBike(this.car.vx || 0, this.car.vz || 0, sp * 0.7);
            break;
          }
        }
        this._poleByPlayer = false;
      }
      rn.updateFalling(delta);
    }
    if (weatherState.lightningFlash > 0.85) {
      this.camShake = Math.max(this.camShake, 0.12);
    }

    if (this.camShake > 0.004) {
      const shakeScale = isCarFirstPerson ? 0.35 : 1.0;
      this.camera.position.x +=
        (Math.random() - 0.5) * this.camShake * shakeScale;
      this.camera.position.y +=
        (Math.random() - 0.5) * this.camShake * shakeScale;
      this.camShake *= Math.pow(0.001, rawDelta);
    }

    // first-person view model (gun + hands, iron sights / red dot / scope)
    {
      const pl = this.player;
      const vmOn = this.mode === "foot" && fpCam && isGun && !isHijacking && !isFinisher && pl.rollTimer <= 0 && pl.mesh.visible;
      const shotT = this.weapons.lastShot || 0;
      const shot = vmOn && shotT !== this._vmLastShot;
      this._vmLastShot = shotT;
      const pdx = pl.mesh.position.x - (this._vmPrevX ?? pl.mesh.position.x), pdz = pl.mesh.position.z - (this._vmPrevZ ?? pl.mesh.position.z);
      this._vmPrevX = pl.mesh.position.x; this._vmPrevZ = pl.mesh.position.z;
      try {
        this.fpView.update(this.camera, {
          active: vmOn,
          weaponId: wDef.id,
          optic: curOptic,
          aiming: isAiming && !pl.reloadT,
          dt: rawDelta,
          dx, dy,
          moveSpeed: pl.isGrounded ? Math.hypot(pdx, pdz) / Math.max(1e-3, delta) : 0,
          reloadProgress: pl.reloadT > 0 ? 1 - pl.reloadT / (pl.reloadDur || 1) : -1,
          reloadMissing: pl.reloadMissing || 1,
          silenced: pl.isSilenced(wDef.id),
          shot,
          recoil: wDef.recoil,
          flashVisible: pl.muzzleFlash.visible,
          flashScale: pl.muzzleFlash.scale,
          flashRot: pl.muzzleFlash.rotation.z,
          flashMat: pl.muzzleFlashMat,
        });
      } catch (e) {
        if (!this._vmWarned) { this._vmWarned = true; console.warn("fp view model", e); }
      }
      // the body's own arms + gun would poke through the view model: hide them while it is up
      const armsOn = !this.fpView.active;
      if (pl.rig && pl.rig.rightArm.visible !== armsOn) {
        pl.rig.rightArm.visible = armsOn;
        pl.rig.leftArm.visible = armsOn;
      }
      // third-person scope: the camera sits inside the body, so hide it while looking through the glass
      const hideBody = this._scopeView && this.fpView.scoped;
      if (hideBody !== !!this._vmBodyHidden) {
        this._vmBodyHidden = hideBody;
        pl.rigGroup.visible = !hideBody;
      }
      const ch = document.getElementById("hud-crosshair");
      if (ch) {
        const hide = this.fpView.sightsUp() || this.fpView.scoped;
        if ((ch.style.visibility === "hidden") !== hide) ch.style.visibility = hide ? "hidden" : "visible";
      }
    }

    this.car.updateVisuals(delta, this.vehicleFX, (p) =>
      this.triggerExplosion(p, false)
    );
    this.vehicleFX.wind = weatherState.wind;
    this.vehicleFX.rain = weatherState.rain;
    this.vehicleFX.update(delta);
    this.chunkManager.calm = this.governor.calm > 0;
    const stage = this.missions.focus() || activePos;
    this.chunkManager.update(stage.x, stage.z);
    this.metro?.update(delta);
    this.air?.update(delta);
    // Proximity interior culling + auto-hide roof in 3rd-person + warm pooled interior light!
    this.currentInterior = this.chunkManager.updateInteriors(
      activePos,
      this.cameraMode === "first"
    );
    this.network.update(delta, this);

    const groundCarRef =
      this.mode === "car" && !this.car.isAirborne && !this.car.isAirVehicle()
        ? this.car
        : null;

    this.parked.update(delta, activePos);
    this.traffic.obstacles = allCarMeshes;
    this.strikes = this.strikes || new VehicleStrikes(this, carHalf);
    this.traffic.people = this.strikes.onRoad();
    this.animals.road(this.traffic.people);
    this.traffic.rain = weatherState.rain || 0;
    this._safe("traffic", () => this.traffic.update(
      delta,
      activePos,
      groundCarRef,
      this.vehicleFX,
      (p) => this.triggerExplosion(p, false),
      (dmg, pos) => {
        this.car.damage(dmg, (p) => this.triggerExplosion(p, false));
        this.audio?.crash(Math.min(1.6, dmg / 25), pos);
        this.weapons.spawnBurst(pos.x, pos.y + 0.9, pos.z, 12);
        this.camShake = Math.max(this.camShake, 0.25);
        if (
          dmg > 26 &&
          Math.abs(this.car.speed) > 26 &&
          this.car.crashInvuln <= 0
        ) {
          const dx = this.car.mesh.position.x - pos.x;
          const dz = this.car.mesh.position.z - pos.z;
          const len = Math.hypot(dx, dz) || 1;
          dentFrom(this.car.real, dx, dz, dmg);
          this.car.applyCrashImpulse(
            { x: (dx / len) * 8, z: (dz / len) * 8 },
            6.2,
            6.0
          );
        }
      }
    ));

    this.npcs.nightFactor = this.dayNight.nightFactor || 0;
    this.npcs.hour = this.dayNight.time * 24;
    this.npcs.rain = weatherState.rain || 0;
    this.npcs.playerAttacking = this.mode === "foot" && !!this.player.activeStrike;
    this.npcs.highIncoming = this.police.highIncoming =
      this.npcs.playerAttacking && incomingHigh(this.player.activeStrike);
    this._safe("npcs", () => this.npcs.update(
      delta,
      activePos,
      groundCarRef,
      this.police,
      this.pickups,
      (sev) => this.police.reportCrime(activePos, sev, "kill"),
      (dmg, info, shot) => this.onNpcMeleeHit(dmg, info, shot),
      this.chunkManager
    ));
    this.runTimers(delta);
    this._safe("life", () => this.life.update(delta, activePos, this.chunkManager, this.dayNight.nightFactor));
    this.water.update(delta);
    this.updateWaterPhysics(delta, activePos);
    this.updateBoostPads(delta);
    this.ragdolls.update(delta, this.chunkManager);
    this.chunkManager.destruction.update(delta);
    if (!this.chunkManager.tins.onSound) this.chunkManager.tins.onSound = (k, p) => this.audio?.tin(k, p);
    this.chunkManager.tins.update(delta);
    // street rubbish: smashed by punches / kicks (on foot) and by driving through it (any ground vehicle)
    {
      const sm = this.chunkManager.smash;
      if (sm) {
        if (this.mode === "car") {
          const cm = this.car.mesh.position;
          const sp = Math.hypot(this.car.vx || 0, this.car.vz || 0) || Math.abs(this.car.speed || 0);
          if (sp > 2.5 && !this.car.isAirVehicle?.()) {
            const dx = (this.car.vx || 0) / sp, dz = (this.car.vz || 0) / sp;
            const n = sm.hit(cm.x + dx * 1.7, cm.z + dz * 1.7, 1.5, dx, dz, 3);
            if (n) this.car.speed *= Math.pow(0.97, n);
          }
        } else if (this.mode === "foot" && this.player.activeStrike) {
          const pp = this.player.mesh.position;
          sm.hit(pp.x, pp.z, 1.5, 0, 0, 1);
        }
      }
    }
    this.pickups.update(delta, activePos, this.mode === "foot");
    if (!this.car.isAirVehicle() && !this.car.isAirborne) {
      this.skidMarks.update(this.car);
      this.tyreEffects(delta);
    }
    this.weapons.update(delta, {
      npcManager: this.npcs,
      policeManager: this.police,
      chunkManager: this.chunkManager,
      carMeshes: allCarMeshes,
      pickupManager: this.pickups,
      onCarHit: (carMesh, dmg, hp, gl, dir, n) => this.damageCarByMesh(carMesh, dmg, hp, gl, dir, n),
      onExplosion: (pos, isRocket) => this.triggerExplosion(pos, isRocket),
    });
    this._safe("police", () => this.police.update(
      delta,
      activePos,
      groundCarRef,
      this.mode,
      this.mode === "foot" && this.player.isLowProfile(),
      this.chunkManager,
      allCarMeshes,
      this.weapons,
      this.pickups,
      (dmg, info, shot) => this.onNpcMeleeHit(dmg, info, shot),
      this.npcs,
      this.vehicleFX,
      (p) => this.triggerExplosion(p, false)
    ));

    this._safe("strikes", () => this.strikes.update(delta));
    this._safe("animals", () => this.animals.update(delta, activePos));
    this.ragdollCars(allCarMeshes);
    this.resolveEntityCollisions(allCarMeshes);

    if (this.nav.update(delta, activePos) && !this.missions.mine) this.showToast("WAYPOINT REACHED");
    this._safe("business", () => this.biz.update(delta, activePos));
    this._safe("gang", () => this.gang.update(delta, activePos));
    this._safe("duo", () => { for (const d of [...this.duos]) d.update(delta); });
    this._safe("missions", () => this.missions.update(delta));
    if (this.trial.run) this._safe("time trial", () => this.trial.update(activePos));
    this._safe("birds", () => this.birds.update(delta, activePos, this.chunkManager));
    this.applyHitFlinch(delta);
    if (this.missions.prompt) this.currentPrompt = this.missions.prompt;
    if (this.gang.prompt && !this.currentPrompt) this.currentPrompt = this.gang.prompt;
    if (this.biz.prompt && !this.currentPrompt) this.currentPrompt = this.biz.prompt;
    const gs = window.__GAME_STATE__;
    gs.route = this.nav.route;
    gs.streetChunks = this.chunkManager.chunkMeta;
    gs.hour = this.dayNight.time * 24;
    gs.waypoint = this.nav.waypoint;
    gs.mode = this.mode;
    gs.fp = this.mode === "car" ? this.cameraMode === "first" : this.cameraMode === "first";
    gs.vehicle = this.mode === "car" ? (this.car.isAirVehicle() ? "air" : this.car.isBike() ? "bike" : "car") : "foot";
    gs.weapon = this.player.activeWeapon;
    gs.inv = this.player.inventory;
    if (this.player.parkour?.prompt && (!this.currentPrompt || this.player.parkour.state === "climb")) this.currentPrompt = this.player.parkour.prompt;
    gs.prompt = this.currentPrompt || "";
    gs.cine = this.camCine;
    this._enemyT = (this._enemyT || 0) - delta;
    if (this._enemyT <= 0) {
      this._enemyT = 0.15;
      let near = false;
      const fx = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
      const chk = (arr) => {
        if (!arr) return;
        for (let i = 0; i < arr.length && !near; i++) {
          const t = arr[i];
          if (!t || t.dead || !t.pos) continue;
          const dx = t.pos.x - activePos.x, dz = t.pos.z - activePos.z;
          const d = Math.hypot(dx, dz);
          if (d < 2 || d > 38) continue;
          if ((dx * fx + dz * fz) / d > 0.8) near = true;
        }
      };
      chk(this.gang?.targets);
      chk(this.life?.monsters);
      gs.enemyNear = near;
    }
    gs.x = activePos.x;
    gs.z = activePos.z;
    gs.heading = activeHeading;
    this.missions.camera(delta);
  }

  // ---- GPU clock: how long the graphics card really needs per frame (browser timer query, every 3rd frame).
  // FPS alone cannot tell a GPU limit from a CPU limit, and with vsync it cannot show spare power either.
  _gpuBegin() {
    if (this._gpuExt === undefined) {
      const gl = this.renderer.getContext();
      this._gpuExt = gl.getExtension("EXT_disjoint_timer_query_webgl2") || null;
      this._gpuQ = [];
      this._gpuMs = 0;
    }
    if (!this._gpuExt || window.__NO_GPU_CLOCK__) return;
    const gl = this.renderer.getContext(), ext = this._gpuExt;
    const q0 = this._gpuQ[0];
    if (q0 && gl.getQueryParameter(q0, gl.QUERY_RESULT_AVAILABLE)) {
      this._gpuQ.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        const ms = gl.getQueryParameter(q0, gl.QUERY_RESULT) / 1e6;
        if (ms > 0 && ms < 200) this._gpuMs = this._gpuMs ? this._gpuMs + (ms - this._gpuMs) * 0.12 : ms;
      }
      gl.deleteQuery(q0);
    }
    this._gpuTick = (this._gpuTick || 0) + 1;
    if (this._gpuTick % 3 !== 0 || this._gpuQ.length > 3) return;
    this._gpuCur = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this._gpuCur);
  }

  _gpuEnd() {
    if (!this._gpuCur) return;
    this.renderer.getContext().endQuery(this._gpuExt.TIME_ELAPSED_EXT);
    this._gpuQ.push(this._gpuCur);
    this._gpuCur = null;
  }

  // Dynamic resolution from the GPU clock: aims for ~13 ms of GPU work (60 FPS with a margin), on every preset and
  // also when the player picked HIGH by hand. If the CPU is the slower side anyway, the picture keeps its pixels.
  _scaleFromGpu(dt) {
    if (!this._gpuMs || !this.usePostFX) return false;
    if (this._hd) return true;
    this._scaleT = (this._scaleT || 0) + dt;
    const drs = this._drs ?? 1, g = this._gpuMs;
    const budget = Math.min(15.5, Math.max(13.2, (this._cpuMs || 0) * 0.95));
    // The clock also counts the time the card waits for the processor. So the picture keeps all its pixels while the frame
    // rate is fine, and a lower resolution is a trial: when frames do not get faster by it, pixels are not the problem.
    const T = this._drsTrial;
    if (T) {
      if ((T.t -= dt) > 0) return true;
      this._drsTrial = null;
      if (Math.max(1 - g / T.g, 1 - this._frMs / T.f) < (1 - (drs * drs) / (T.drs * T.drs)) * 0.25) {
        this._drsHold = 12;
        this._drs = T.drs; // only this step back: jumping to full size choked a card that was busy already, for half a minute
        this._scaleT = 0;
        this._applyRatio();
        return true;
      }
    }
    if (this._drsHold > 0) this._drsHold -= dt;
    let want = drs;
    if (g > budget * 1.1 && this._scaleT > 0.9 && this._frMs > 17.8 && !(this._drsHold > 0)) want = Math.max(0.66, drs * Math.max(0.8, Math.sqrt(budget / g)));
    else if (g < budget * 0.8 && drs < 1 && this._scaleT > 2.5) want = Math.min(1, drs * Math.min(1.1, Math.sqrt((budget * 0.93) / g)));
    if (Math.abs(want - drs) >= 0.035 || (want === 1 && drs < 1 && this._scaleT > 2.5)) {
      this._scaleT = 0;
      if (want < drs) this._drsTrial = { t: 2, g, drs, f: this._frMs };
      else this._gpuMs *= (want * want) / (drs * drs); // expected result, so the filter does not overshoot
      this._drs = want;
      this._applyRatio();
    }
    return true;
  }

  /** Freezes in a row mean a graphics card without any reserve: one notch smaller at once, it climbs back by itself. */
  easeResolution() {
    if (this._hd || !this._gpuMs || !this.usePostFX || (this._drs ?? 1) <= 0.75) return;
    this._drsTrial = null;
    this._scaleT = 0;
    this._drs = Math.max(0.72, (this._drs ?? 1) * 0.88); // not set yet when the very first seconds stutter
    this._applyRatio();
  }

  // GTA-style smart rendering: dynamic resolution first (cheap, invisible steps), preset change only when that is not enough,
  // and the quality climbs back up on its own once the frame rate has been healthy for a while.
  adaptiveQuality(fps, dt) {
    if (this._qManual || this.studioOpen || !(this.chunkManager?.activeChunks.size > 4)) return;
    const t = (this._aqT = (this._aqT || 0) + dt);
    const low = 26, high = 30; // below 26 for ~1 s: lower; 30+ for 12 s: restore
    const clocked = !!this._gpuMs && this.usePostFX; // resolution is handled by _scaleFromGpu
    if (clocked && fps < low && this._gpuMs > 16 && (this._drs ?? 1) > 0.7 && !(this._drsHold > 0)) return; // let the resolution drop first
    const drs = clocked ? (fps < low ? 0 : 1) : this._drs ?? 1;
    if (fps < low) {
      this._lowT = (this._lowT || 0) + dt;
      this._highT = 0;
      if (this._lowT > 1.2) {
        this._lowT = 0;
        if (drs > 0.62) {
          this._drs = Math.max(0.6, drs - 0.1);
          this._applyRatio();
        } else if (this.quality > 0) {
          this._qCap = this.quality - 1; // do not climb back to the level that just failed (for a while)
          this._qCapT = t + 45;
          this.setQuality(this.quality - 1, true);
          this._lastDown = t;
          this.showToast?.(`Auto graphics: ${["LITE", "MED", "HIGH"][this.quality]}`);
        }
      }
    } else if (fps >= high) {
      this._lowT = 0;
      this._highT = (this._highT || 0) + dt;
      if (drs < 1 && this._highT > 1.5) {
        this._highT = 0;
        this._drs = Math.min(1, drs + 0.1);
        this._applyRatio();
      } else if (drs >= 1 && this._highT > 12 && t - (this._lastDown || -99) > 10) {
        const cap = t < (this._qCapT || 0) ? this._qCap : 2;
        if (this.quality < cap) {
          this._highT = 0;
          this._qUp = t;
          this.setQuality(cap, true); // straight back to the best level that is allowed
          this.showToast?.(`Auto graphics: ${["LITE", "MED", "HIGH"][this.quality]} (FPS is good)`);
        }
      }
    } else {
      this._lowT = Math.max(0, (this._lowT || 0) - dt * 0.5);
      this._highT = Math.max(0, (this._highT || 0) - dt);
    }
  }

  _applyRatio() {
    const dpr = window.devicePixelRatio || 1;
    const q = this.quality;
    const drs = this._drs ?? 1;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    let ratio;
    if (this.usePostFX && this.postFX) {
      // the canvas stays at display resolution; only the 3D image behind it scales, and PostFX sharpens it back up
      ratio = Math.min(dpr, this._hd ? 2 : 1.35);
      this.postFX.lite = q < 2;
      this.postFX.setRenderScale(Math.max(0.5, (q === 0 ? 0.62 : q === 1 ? 0.8 : 1) * drs));
    } else ratio = (q === 0 ? Math.min(dpr, 0.85) : q === 1 ? Math.min(dpr, 1) : Math.min(dpr, 1.35)) * drs;
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 1e-3 || this._sizedW !== w || this._sizedH !== h) {
      this._sizedW = w; this._sizedH = h;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(w, h);
      this.postFX?.resize(w, h);
    }
  }

  trackPerformance() {
    this.frameCount++;
    const now = performance.now();
    if (now - this.lastStatsUpdate >= 120) {
      const fps = Math.round(
        (this.frameCount * 1000) / (now - this.lastStatsUpdate)
      );
      const wDef = this.player.getActiveWeaponDef();
      const activePos =
        this.mode === "car" ? this.car.mesh.position : this.player.mesh.position;
      const distKey = getDistrict(
        Math.floor(activePos.x / this.chunkManager.chunkSize),
        Math.floor(activePos.z / this.chunkManager.chunkSize)
      );
      const locationLabel = this.currentInterior
        ? this.currentInterior.label
        : getAreaName(activePos.x, activePos.z) || DISTRICT_NAMES[distKey];
      const areaAndWeather = `${locationLabel} • ${this.weather.getLabel()}`;

      useGameStore
        .getState()
        .setDebugStats(
          fps,
          this.lastDrawCalls,
          this.car.getSpeedKmh(),
          this.police.wantedLevel,
          this.police.crimeHeat,
          this.mode,
          wDef.name,
          this.player.getAmmo() + (this.player.sightLabel() ? `  [${this.player.sightLabel()}]` : ""),
          this.player.comboCount,
          this.currentPrompt,
          areaAndWeather,
          this.dayNight.getClockString(),
          wDef.isGun ? "" : this.player.moveSet().name,
          !wDef.isGun && this.player.chainTimer > 0 ? this.player.moveName : ""
        );
      if (window.__GAME_STATE__) { window.__GAME_STATE__.gfx = this.quality; window.__GAME_STATE__.gfxAuto = !this._qManual; }
      this._fps = fps;
      if (!this.studioOpen && this.chunkManager?.activeChunks.size > 4) this._scaleFromGpu(0.12);
      this.adaptiveQuality(fps, 0.12);
      this.frameCount = 0;
      this.lastStatsUpdate = now;
    }
  }

  destroy() {
    this.trial?.destroy();
    this.animals?.destroy();
    if (window.__GAME_STATE__?.trial === this.trial) delete window.__GAME_STATE__.trial;
    this.missions?.destroy();
    this.editor?.destroy();
    this.biz?.destroy();
    this._hitchEl?.remove();
    this._hitchEl = null;
    this.fpView?.dispose();
    this.isRunning = false;
    cancelAnimationFrame(this.animationFrameId);
    clearTimeout(this.cheatToastTimer);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKeyDown);
    this.renderer.domElement.removeEventListener("click", this.onCanvasClick);
    this.renderer.domElement.removeEventListener("webglcontextlost", this._onGpuReset);
    delete window.__ANIM_STUDIO__;
    delete window.__CHEATS__;
    delete window.__SETQUALITY__;
    delete window.__GFXMODE__;
    delete window.__CAM__;
    window.removeEventListener("wheel", this.onWheelZoom);
    delete window.__SURFACE_HEIGHT__;

    this.postFX?.destroy();
    this.farShadow?.dispose();
    CharacterFactory.batch = null;
    CharacterFactory.humans = null;
    this.humans?.dispose();
    VehicleFactory.wheelBatch = null;
    VehicleFactory.batch = null;
    this.headBeams?.dispose();
    this.vehicles?.dispose();
    this.reflections?.dispose();
    this.bodyBatch?.dispose();
    this.wheelBatch?.dispose();
    this.mirrorRT?.dispose();
    this.car?.destroy();
    this.dayNight.skyDome?.destroy();
    this.envRT?.dispose();
    this.studioGizmo.destroy();
    this.weather.destroy();
    this.rainFX?.destroy();
    this.snowFX?.destroy();
    this.vehicleFX.destroy();
    this.cheats.destroy();
    this.gang?.destroy();
    this.traffic.destroy();
    this.npcs.destroy();
    this.ragdolls.destroy();
    this.pickups.destroy();
    this.skidMarks.destroy();
    this.weapons.destroy();
    this.police.destroy();
    this.input.destroy();
    this.network.destroy();
    this.chunkManager.destroy();

    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material))
          obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
