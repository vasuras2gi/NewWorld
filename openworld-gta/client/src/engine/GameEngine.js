import * as THREE from "three";
import { useGameStore } from "../entities/store/useGameStore";
import { ChunkManager } from "../world/ChunkManager";
import { InputManager } from "./InputManager";
import { Car } from "../entities/Car";
import { NetworkManager } from "../network/NetworkManager";
import { Player } from "../entities/Player";
import { DayNightCycle } from "../world/DayNightCycle";
import { TrafficManager } from "../world/TrafficManager";
import { NPCManager } from "../world/NPCManager";
import { SkidMarkManager } from "../world/SkidMarkManager";
import { WeaponSystem } from "../entities/WeaponSystem";
import { PoliceManager } from "../world/PoliceManager";
import { RagdollSystem } from "../physics/RagdollSystem";
import { PickupManager } from "../world/PickupManager";
import { StudioGizmo } from "../animation/StudioGizmo";
import { CharacterFactory } from "../entities/CharacterFactory";
import { AnimationController } from "../animation/AnimationController";
import { animLibrary } from "../animation/AnimationClips";
import { WeatherSystem } from "../world/WeatherSystem";
import { CheatManager } from "./CheatManager";
import { VehicleFX } from "../entities/VehicleFactory";
import { getDistrict, DISTRICT_NAMES, getTerrainHeight } from "../world/Terrain";
import { buildCityEnvironmentMap } from "../world/EnvironmentBuilder";
import { PostFX } from "./PostFX";

const getSurfaceY = (x, z, refY = 0) =>
  window.__SURFACE_HEIGHT__
    ? window.__SURFACE_HEIGHT__(x, z, refY)
    : getTerrainHeight(x, z);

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
    this.initRearviewMirror();

    this.input = new InputManager();
    this.chunkManager = new ChunkManager(this.scene);
    this.car = new Car(this.scene);
    this.player = new Player(this.scene);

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
    });
    this.dummyRig.group.visible = false;
    this.scene.add(this.dummyRig.group);
    this.dummyAnim = new AnimationController(this.dummyRig);
    this.dummyRagdollTimer = 0;
    this.dummyResetTimer = 0;
    this.dummyPendingHit = null;
    this.studioEditTarget = "player";
    this.studioScrubbing = false;
    this.prevCustomKeys = {};

    this.dayNight = new DayNightCycle(
      this.scene,
      this.sunLight,
      this.hemiLight,
      this.chunkManager,
      this.car
    );
    this.weather = new WeatherSystem(this.scene, this.chunkManager);
    this.vehicleFX = new VehicleFX(this.scene);
    this.carjackSeq = null;

    this.cheatToastTimer = null;
    this.showToast = (msg) => {
      useGameStore.getState().setCheatToast(msg);
      clearTimeout(this.cheatToastTimer);
      this.cheatToastTimer = setTimeout(() => {
        useGameStore.getState().setCheatToast("");
      }, 3200);
    };
    this.cheats = new CheatManager(this, this.showToast);
    window.__CHEATS__ = { execute: (code) => this.cheats.execute(code) };

    this.traffic = new TrafficManager(
      this.scene,
      this.chunkManager.chunkSize,
      14
    );
    this.ragdolls = new RagdollSystem(this.scene, 14);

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
        }
      }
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
      if (!this.studioOpen && !this.isWasted && !this.finisherSeq) {
        const src = goreOpts.sourceType || "";
        if (
          src === "shotgun" ||
          src === "explosion" ||
          hitZone === "head" ||
          goreOpts.explosive
        ) {
          this.triggerSlowMo(0.26, 0.72);
        }
      }
    };

    this.pickups = new PickupManager(this.scene);
    this.npcs = new NPCManager(
      this.scene,
      this.chunkManager.chunkSize,
      20,
      this.ragdolls
    );
    this.police = new PoliceManager(this.scene, this.ragdolls);
    this.skidMarks = new SkidMarkManager(this.scene);
    this.weapons = new WeaponSystem(this.scene, this.camera);
    this.network = new NetworkManager(this.scene);

    // Starter Weapon Arsenal Pickups right outside spawn
    this.pickups.spawn({ x: -3.5, z: 33 }, "pistol");
    this.pickups.spawn({ x: 3.5, z: 33 }, "shotgun");
    this.pickups.spawn({ x: -6.5, z: 31 }, "smg");
    this.pickups.spawn({ x: 6.5, z: 31 }, "rifle");
    this.pickups.spawn({ x: -6.5, z: 27 }, "sniper");
    this.pickups.spawn({ x: 6.5, z: 27 }, "rpg");
    this.pickups.spawn({ x: 0, z: 25 }, "flamethrower");

    this.playerHealth = 100;
    this.isWasted = false;
    this.wastedTimer = 0;
    this.damageFlash = 0;
    this.hitStopTimer = 0;
    this.camShake = 0;
    this.currentPrompt = "";
    this.studioOpen = false;

    this.mode = "car";
    this.fKeyWasPressed = false;
    this.eKeyWasPressed = false;
    this.vKeyWasPressed = false;
    this.prevLmb = false;
    this.prevRmb = false;
    this.camYaw = 0;
    this.camPitch = 0.32;

    // Scratch Vectors / Quaternions for zero-GC FP Camera & Mirror math
    this.tempCamPos = new THREE.Vector3();
    this._fpEye = new THREE.Vector3();
    this._fpLookQuat = new THREE.Quaternion();
    this._fpEuler = new THREE.Euler(0, 0, 0, "YXZ");
    this._mirrorEye = new THREE.Vector3();
    this._mirrorTarget = new THREE.Vector3();
    this._mirrorUp = new THREE.Vector3();

    window.__GAME_STATE__ = {
      x: 0,
      z: 35,
      heading: 0,
      colliders: this.chunkManager.getActiveColliders(),
    };

    window.__ANIM_STUDIO__ = {
      setOpen: (isOpen) => {
        this.studioOpen = isOpen;
        this.studioScrubbing = false;
        this.dummyRagdollTimer = 0;
        this.dummyResetTimer = 0;
        this.dummyPendingHit = null;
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
        this.studioScrubbing = false;
        this.dummyRig.group.visible = true;
        this.studioGizmo.setTargetRig(
          target === "dummy" ? this.dummyRig : this.player.rig
        );
      },
      setManualPose: (pose, target = "player") => {
        this.studioScrubbing = false;
        const anim = target === "dummy" ? this.dummyAnim : this.player.anim;
        anim.manualPose = pose;
        if (pose && !this.studioGizmo.isDraggingGizmo) {
          anim.applyToRig(pose, 0.016, true);
          this.studioGizmo.syncHandlesFromRig();
        }
      },
      scrubPair: (normT, pClip, iClip) => {
        this.studioScrubbing = true;
        this.dummyRagdollTimer = 0;
        this.dummyResetTimer = 0;
        this.ragdolls.clearAll();
        this.dummyRig.group.visible = true;
        this.player.anim.manualPose = null;
        this.dummyAnim.manualPose = null;
        this.player.anim.applyScrub(pClip, normT);

        const hitT = pClip.hitTime ?? 0.45;
        if (normT >= hitT && iClip) {
          const iNorm = Math.min(1, (normT - hitT) / Math.max(0.05, 1 - hitT));
          this.dummyAnim.applyScrub(iClip, iNorm);
        } else {
          this.dummyAnim.applyScrub(animLibrary.getClip("idle"), 0);
        }
      },
      previewPairedCombat: (attackId, impactId, testRagdoll, speed = 1) => {
        this.studioScrubbing = false;
        this.ragdolls.clearAll();
        this.dummyRig.group.visible = true;
        this.dummyRagdollTimer = 0;
        this.dummyResetTimer = 0;

        this.player.anim.manualPose = null;
        this.dummyAnim.manualPose = null;
        this.player.anim.stopOverlays();
        this.dummyAnim.stopOverlays();
        this.player.anim.playbackRate = speed;
        this.dummyAnim.playbackRate = speed;
        this.player.anim.setBase("idle_guard", 1.0);
        this.dummyAnim.setBase("idle", 1.0);

        this.player.anim.playAction(attackId, {
          onHit: (clip) => {
            const fwdX = -Math.sin(this.player.heading);
            const fwdZ = -Math.cos(this.player.heading);
            const dPos = this.dummyRig.group.position;
            this.weapons.spawnBlood(
              dPos.x,
              dPos.y + 1.15,
              dPos.z,
              { x: fwdX, z: fwdZ },
              10
            );
            if (impactId) this.dummyAnim.playImpact(impactId);

            if (testRagdoll) {
              this.dummyRagdollTimer =
                (clip.ragdollDelay ?? 0.22) / Math.max(0.25, speed);
              this.dummyPendingHit = {
                dir: { x: fwdX, z: fwdZ },
                kb: clip.knockback || 13,
                zone: clip.hitZone || "head",
              };
            }
          },
        });
      },
      setPreviewHidden: (hidden) => this.studioGizmo.setPreviewHidden(hidden),
      setKinematics: (mode) => this.studioGizmo.setKinematics(mode),
      setGizmoMode: (mode) => this.studioGizmo.setGizmoMode(mode),
      setAxisLock: (axis, enabled) =>
        this.studioGizmo.setAxisLock(axis, enabled),
      setPinFeet: (pin) => this.studioGizmo.setPinFeet(pin),
      toggleBoneLock: (bone) => this.studioGizmo.toggleBoneLock(bone),
      selectPart: (part) => this.studioGizmo.selectPart(part),
      playBlend: (baseId, actionId, impactId, actionWeight = 1) => {
        this.studioScrubbing = false;
        this.player.anim.manualPose = null;
        this.player.anim.playbackRate = 1.0;
        if (baseId) this.player.anim.setBase(baseId, 1.0);
        if (actionId) {
          this.player.anim.playAction(actionId);
          this.player.anim.layers.action.weight = actionWeight;
        }
        if (impactId) this.player.anim.playImpact(impactId);
      },
    };

    this.bindEvents();
  }

  initRearviewMirror() {
    this.mirrorRT = new THREE.WebGLRenderTarget(256, 96, {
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
          getSurfaceY(info.x, info.z, pMesh.position.y),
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
    this.vehicleFX.spawnExplosion(pos);
    this.weapons.spawnBurst(pos.x, pos.y + 1.1, pos.z, 26);
    this.camShake = Math.max(this.camShake, isRocketShockwave ? 0.68 : 0.55);
    this.triggerSlowMo(0.26, 0.70);

    const blastRad = isRocketShockwave ? 13.5 : 11;
    this.npcs.applyExplosion(pos, blastRad, this.pickups);
    this.police.applyExplosion(pos, blastRad, this.pickups);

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

  damageCarByMesh(carMesh, amount) {
    if (carMesh === this.car.mesh) {
      this.car.damage(amount, (p) => this.triggerExplosion(p, false));
      return;
    }
    const tCar = this.traffic.findByMesh(carMesh);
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

  damagePlayer(amount) {
    if (
      this.isWasted ||
      this.cheats?.godMode ||
      this.finisherSeq ||
      (this.mode === "foot" && this.player.isRolling())
    ) {
      return;
    }
    this.playerHealth = Math.max(0, this.playerHealth - amount);
    this.damageFlash = 1.0;
    this.camShake = Math.max(this.camShake, 0.14);
    if (this.mode === "foot") this.player.anim.playImpact("impact_head_snap");

    if (this.playerHealth <= 0) {
      this.isWasted = true;
      this.wastedTimer = 3.2;
      this.carjackSeq = null;
      this.finisherSeq = null;
      this.car.setFirstPersonView(false);
      if (this.player.rig?.head) this.player.rig.head.visible = true;
      if (this.mode === "foot") {
        this.player.mesh.visible = false;
        this.ragdolls.spawn(
          this.player.mesh.position,
          this.player.heading,
          { x: (Math.random() - 0.5) * 8, y: 4, z: (Math.random() - 0.5) * 8 },
          {
            shirt: 0x1f7a8c,
            pants: 0x1b2028,
            skin: 0xf1c29b,
            hair: 0x1a1412,
            hasGlasses: true,
          },
          "torso",
          this.player.rig,
          { sourceType: "pistol" }
        );
      }
    }
    this.syncCombatHUD();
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
    return list;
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
      if (
        (n.mesh.visible || n.liveRagdoll) &&
        n.state !== "respawning" &&
        n.state !== "dying" &&
        n.state !== "finisher_locked"
      ) {
        pushTarget("npc", n, n.mesh.position);
      }
    }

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

    const pushActor = (pos, height, fixed) => {
      let slot = pool[count];
      if (!slot) {
        slot = { pos: null, radius: 0.42, height: 1.75, fixed: false };
        pool[count] = slot;
      }
      slot.pos = pos;
      slot.radius = 0.42;
      slot.height = height;
      slot.fixed = fixed;
      actors.push(slot);
      count++;
    };

    const npcs = this.npcs.npcs;
    for (let i = 0; i < npcs.length; i++) {
      const n = npcs[i];
      if (
        !n.mesh.visible ||
        n.state === "respawning" ||
        n.state === "dying" ||
        n.state === "finisher_locked"
      )
        continue;
      const isLow = n.state === "downed" || n.state === "knockdown";
      pushActor(n.mesh.position, isLow ? 0.85 : 1.75, isLow);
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
      pushActor(u.officer.position, isLow ? 0.85 : 1.75, isLow);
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
          if (dx * dx + dz * dz > 16) continue;

          const rot = car.rotation.y;
          const cos = Math.cos(rot);
          const sin = Math.sin(rot);

          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;

          const isBikeMesh = car === this.car.mesh && this.car.isBike();
          const halfW = isBikeMesh ? 0.55 : 1.12;
          const halfL = isBikeMesh ? 1.25 : 2.25;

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

      if (!this.player.inCover) {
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
    const meleeGore = { sourceType: "melee" };

    if (target.type === "npc") {
      const wasAlive = target.ref.hp > 0;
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
      this.hitStopTimer = isHeavy ? 0.055 : 0.035;
      this.camShake = isHeavy ? 0.22 : 0.11;
      this.weapons.spawnBlood(
        target.pos.x,
        target.pos.y + 1.15,
        target.pos.z,
        dir,
        isHeavy ? 14 : 8
      );
      this.police.damageOfficer(
        target.ref,
        dmg,
        dir,
        kb,
        this.pickups,
        hitZone,
        impactClip,
        ragdollDelay,
        meleeGore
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

        if (!this.car.isAirVehicle()) {
          this.car.speed = 0;
          this.car.setDoorOpen(true);
          setTimeout(() => this.car.setDoorOpen(false), 650);
        }

        const ex = carPos.x - Math.cos(this.car.heading) * exitOffset;
        const ez = carPos.z + Math.sin(this.car.heading) * exitOffset;
        const exitY = Math.max(getSurfaceY(ex, ez, carPos.y), carPos.y);
        this.player.mesh.position.set(ex, exitY, ez);
        this.player.isGrounded = exitY <= gy + 0.45;
        this.player.vy = 0;
        this.player.heading = this.car.heading;
        this.player.mesh.rotation.set(0, this.car.heading, 0);
        this.player.mesh.visible = true;
        this.player.gunSocket.visible = this.player.getActiveWeaponDef().isGun;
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
      } else {
        const pPos = this.player.mesh.position;
        const ownRange = this.car.isAirVehicle() ? 6.5 : 4.6;
        const distOwn = !this.car.isDestroyed
          ? pPos.distanceTo(this.car.mesh.position)
          : 999;
        const nearTraffic = this.traffic.findNearestHijackable(pPos, 4.6);
        const nearCop = this.police.findNearestHijackable(pPos, 4.6);

        let target = null;
        if (distOwn < ownRange) {
          target = { kind: "own", carMesh: this.car.mesh, ref: this.car };
        } else if (nearTraffic) {
          nearTraffic.isHijackFrozen = true;
          nearTraffic.currentSpeed = 0;
          target = {
            kind: "traffic",
            carMesh: nearTraffic.mesh,
            ref: nearTraffic,
          };
        } else if (nearCop) {
          nearCop.isHijackFrozen = true;
          target = { kind: "police", carMesh: nearCop.car, ref: nearCop };
        }

        if (target) {
          if (this.player.rig?.head) this.player.rig.head.visible = true;
          const h = target.carMesh.rotation.y;
          const doorX = target.carMesh.position.x - Math.cos(h) * 1.65;
          const doorZ = target.carMesh.position.z + Math.sin(h) * 1.65;
          const doorPos = new THREE.Vector3(
            doorX,
            getSurfaceY(doorX, doorZ, target.carMesh.position.y),
            doorZ
          );
          this.carjackSeq = {
            ...target,
            elapsed: 0,
            duration: target.kind === "own" ? 0.45 : 0.92,
            doorPos,
            carHeading: h,
            pulledDriver: false,
          };
          this.player.inCover = false;
          this.player.isCrouching = false;
          this.player.activeStrike = null;
        }
      }
    }
    this.fKeyWasPressed = fPressed;
  }

  updateCarjackSequence(delta) {
    const seq = this.carjackSeq;
    if (!seq) return false;
    seq.elapsed += delta;
    const t = Math.min(1, seq.elapsed / seq.duration);

    if (t < 0.35) {
      this.player.mesh.position.lerp(seq.doorPos, 1 - Math.exp(-14 * delta));
      this.player.heading = seq.carHeading - Math.PI / 2;
      this.player.mesh.rotation.y = this.player.heading;
      this.player.anim.setBase("walk", 1.1);
    } else {
      if (seq.kind === "own") seq.ref.setDoorOpen(true);
      else seq.ref.doorTarget = -1.18;

      if (seq.kind !== "own" && t >= 0.45 && !seq.pulledDriver) {
        seq.pulledDriver = true;
        this.player.anim.playAction("punch_hook");
        const angry = seq.kind === "police" ? true : seq.ref.driverHostile;
        this.npcs.spawnEjectedDriver(seq.doorPos, seq.carHeading, angry);
        this.police.reportCrime(
          seq.doorPos,
          seq.kind === "police" ? 130 : 35,
          seq.kind === "police" ? "cop" : "minor"
        );
      }

      if (t >= 0.68) {
        this.player.mesh.position.lerp(
          seq.carMesh.position,
          1 - Math.exp(-12 * delta)
        );
        this.player.anim.setBase("crouch", 1.0);
      }
    }

    this.player.anim.update(delta);

    if (t >= 1) {
      if (seq.kind === "traffic") {
        const info = this.traffic.completeHijack(seq.ref);
        this.car.mesh.position.copy(info.pos);
        this.car.heading = info.heading;
        this.car.mesh.rotation.y = info.heading;
        this.car.swapVehicle(info.type, info.colorHex, info.hp);
      } else if (seq.kind === "police") {
        const info = this.police.completeHijack(seq.ref);
        this.car.mesh.position.copy(info.pos);
        this.car.heading = info.heading;
        this.car.mesh.rotation.y = info.heading;
        this.car.swapVehicle(info.type, info.colorHex, info.hp);
      }
      this.car.setDoorOpen(false);
      this.mode = "car";
      this.player.mesh.visible = this.car.isBike();
      this.fpLookYaw = 0;
      this.fpLookPitch = 0;
      this.camYaw = this.car.heading;
      this.camPitch = this.car.isAirVehicle() ? 0.24 : 0.32;
      this.car.setFirstPersonView(
        this.cameraMode === "first",
        this.mirrorRT.texture
      );
      this.carjackSeq = null;
    }
    return true;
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
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(
      this.container.clientWidth,
      this.container.clientHeight
    );
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.info.autoReset = false;
    this.container.appendChild(this.renderer.domElement);

    this.envRT = buildCityEnvironmentMap(this.renderer);
    this.scene.environment = this.envRT.texture;
    this.postFX = new PostFX(this.renderer, this.scene, this.camera);
  }

  initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xddeeff, 0x222222, 0.7);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e6, 1.5);
    this.sunLight.position.set(50, 80, 40);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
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
      this.renderer.setSize(w, h);
      this.postFX?.resize(w, h);
    };
    window.addEventListener("resize", this.onResize);

    // [Tab] toggles First-Person Cockpit / FPS View <-> Third-Person View cleanly!
    this.onKeyDown = (e) => {
      if (this.studioOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Tab") {
        e.preventDefault();
        this.toggleCameraView();
      }
    };
    window.addEventListener("keydown", this.onKeyDown);

    this.onCanvasClick = () => {
      if (this.studioOpen) return;
      if (document.pointerLockElement !== this.renderer.domElement) {
        this.renderer.domElement.requestPointerLock?.();
      }
    };
    this.renderer.domElement.addEventListener("click", this.onCanvasClick);
  }

  start() {
    if (this.isRunning) return;
    this.lastTime = performance.now();
    this.isRunning = true;
    this.loop();
  }

  loop = () => {
    if (!this.isRunning) return;
    this.animationFrameId = requestAnimationFrame(this.loop);

    const now = performance.now();
    const rawDelta = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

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
    this.update(scaledDelta, rawDelta);

    this.renderer.info.reset();
    // Render live rearview mirror right before main PostFX pass!
    this.renderRearviewMirror();

    const slowMoChroma = Math.max(0, (1 - this.timeScale) * 0.42);
    const maxVSpd = this.car.specs?.maxSpeed || 48;
    this.postFX.render({
      damageFlash: Math.max(this.damageFlash, slowMoChroma),
      speedRatio: this.mode === "car" ? Math.abs(this.car.speed) / maxVSpd : 0,
      nightFactor: this.dayNight.nightFactor,
    });
    this.lastDrawCalls = this.renderer.info.render.calls;
    this.trackPerformance();
  };

  update(delta, rawDelta = delta) {
    if (this.studioOpen) {
      this.input.consumeMouseDelta();
      if (!this.studioGizmo.isDraggingGizmo && !this.studioScrubbing) {
        this.player.update(delta, this.input, this.camYaw, this.camPitch, {
          studioOpen: true,
        });
        this.dummyAnim.update(delta);
      }

      if (this.dummyRagdollTimer > 0) {
        this.dummyRagdollTimer -= delta;
        if (this.dummyRagdollTimer <= 0 && this.dummyPendingHit) {
          const { dir, kb, zone } = this.dummyPendingHit;
          this.dummyRig.group.visible = false;
          this.ragdolls.spawn(
            this.dummyRig.group.position,
            this.dummyRig.group.rotation.y,
            { x: dir.x * kb, y: 3.2, z: dir.z * kb },
            { shirt: 0xd9383a, pants: 0x1e293b, skin: 0xe0ac82 },
            zone,
            this.dummyRig,
            { sourceType: "melee" }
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

    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= rawDelta;
      return;
    }

    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - rawDelta * 2.5);
      this.syncCombatHUD();
    }

    if (this.isWasted) {
      this.input.consumeMouseDelta();
      this.ragdolls.update(rawDelta * 0.45, this.chunkManager);
      this.vehicleFX.update(rawDelta * 0.5);
      this.wastedTimer -= rawDelta;
      if (this.wastedTimer <= 0) {
        this.isWasted = false;
        this.playerHealth = 100;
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
    const isFootFirstPerson =
      this.mode === "foot" &&
      this.cameraMode === "first" &&
      !isFinisher &&
      !isHijacking;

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
        this.camYaw -= dx * sensitivity;
        const minPitch = this.mode === "foot" ? -0.65 : -0.15;
        const maxPitch = this.mode === "foot" ? 0.85 : 1.15;
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch + dy * sensitivity,
          minPitch,
          maxPitch
        );
      }
    }

    if (!isFinisher) {
      let targetFov = isCarFirstPerson ? 76 : isFootFirstPerson ? 74 : 65;
      if (isAiming) {
        targetFov = wDef.zoomFov || 46;
      } else if (this.mode === "car") {
        const boostRatio = Math.min(
          1,
          Math.abs(this.car.speed) / (this.car.specs?.maxSpeed || 48)
        );
        targetFov += boostRatio * (this.car.vehicleType === "plane" ? 15 : 8);
      }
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

    if (this.mode === "car") {
      this.car.update(delta, this.input, (p) => this.triggerExplosion(p, false));
      this.car.setFirstPersonView(isCarFirstPerson, this.mirrorRT.texture);

      // Visible Animated Superbike Rider (hides only head in 1st-person helmet-cam so hands stay visible!)
      if (this.car.isBike()) {
        this.player.syncToBike(this.car, delta);
        if (this.player.rig?.head) {
          this.player.rig.head.visible = !isCarFirstPerson;
        }
      } else {
        this.player.mesh.visible = false;
      }

      activePos = this.car.mesh.position;
      activeHeading = this.car.heading;

      // Height-Aware Wall, Divider, Side Barrier & Flyover Pillar Collisions!
      const skipAirWall = this.car.isAirVehicle() && activePos.y > 46;
      if (!skipAirWall) {
        const col = this.chunkManager.resolveCollision(
          activePos.x,
          activePos.z,
          this.car.getCollisionRadius(),
          activePos.y
        );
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
        this.currentPrompt = `${gTag} | [Shift/Space] Wheelie | [M] Auto/Man | [Q/E] Shift | [Tab] ${isCarFirstPerson ? "3rd" : "1st"} Person`;
      } else {
        this.currentPrompt = `${gTag} | [M] Auto/Man | [Q/E] Shift | [Tab] ${isCarFirstPerson ? "3rd" : "1st"} Person Cockpit`;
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
        this._fpEye.set(eyeOff.x, eyeOff.y, eyeOff.z);
        this.car.mesh.localToWorld(this._fpEye);
        this.camera.position.copy(this._fpEye);

        const steerGlance = (this.car.steerAngle || 0) * 0.16;
        this._fpEuler.set(
          this.fpLookPitch - 0.04,
          this.fpLookYaw + steerGlance,
          0,
          "YXZ"
        );
        this._fpLookQuat.setFromEuler(this._fpEuler);
        this.camera.quaternion
          .copy(this.car.mesh.quaternion)
          .multiply(this._fpLookQuat);
      } else {
        const autoAlignDelay = this.car.isAirVehicle() ? 900 : 2000;
        if (
          dx === 0 &&
          dy === 0 &&
          (Math.abs(this.car.speed) > 1 || this.car.isAirVehicle()) &&
          performance.now() - this.input.lastMouseMove > autoAlignDelay
        ) {
          const diff = Math.atan2(
            Math.sin(activeHeading - this.camYaw),
            Math.cos(activeHeading - this.camYaw)
          );
          this.camYaw += diff * (1 - Math.exp(-3.8 * rawDelta));
          const restPitch = this.car.isAirVehicle() ? 0.22 : 0.32;
          this.camPitch = THREE.MathUtils.lerp(
            this.camPitch,
            restPitch,
            2.5 * rawDelta
          );
        }

        const dist =
          this.car.vehicleType === "plane"
            ? 16.5
            : this.car.vehicleType === "heli"
              ? 15.0
              : this.car.vehicleType === "monster"
                ? 13.0
                : this.car.isBike()
                  ? 7.8
                  : 11.5;
        const lookYOff = this.car.isAirVehicle()
          ? 2.1
          : this.car.isBike()
            ? 1.3
            : 1.8;

        const camX =
          activePos.x + Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist;
        const camZ =
          activePos.z + Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist;
        const camMinY = getSurfaceY(camX, camZ, activePos.y) + 0.65;
        this.tempCamPos.set(
          camX,
          Math.max(
            camMinY,
            activePos.y + lookYOff + Math.sin(this.camPitch) * dist
          ),
          camZ
        );
        this.camera.position.lerp(
          this.tempCamPos,
          1 - Math.exp(-10 * rawDelta)
        );
        this.camera.lookAt(activePos.x, activePos.y + lookYOff, activePos.z);
      }
    } else {
      // ON-FOOT MODE (Supports Third-Person, First-Person FPS & Seamless Walk-In Interiors!)
      this.car.setFirstPersonView(false);
      if (this.player.rig?.head) {
        this.player.rig.head.visible = !isFootFirstPerson;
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

      if (!isHijacking && !isFinisher) {
        this.player.update(delta, this.input, this.camYaw, this.camPitch, {
          chunkManager: this.chunkManager,
          carMeshes: allCarMeshes,
          studioOpen: false,
          getMeleeTargets: () => this.getMeleeTargets(),
          onMeleeImpact: onMeleeHit,
        });
        if (
          isFootFirstPerson &&
          this.player.rollTimer <= 0 &&
          !this.player.inCover
        ) {
          this.player.heading = this.camYaw;
          this.player.mesh.rotation.y = this.camYaw;
        }
      }

      activePos = this.player.mesh.position;
      activeHeading = this.player.heading;

      if (!this.player.inCover && !isHijacking && !isFinisher) {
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

      if (nearFinisher && gDown && !this.gKeyWasPressed) {
        this.startFinisher(nearFinisher);
      }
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
        this.currentPrompt = `BRUTAL FINISHER: ${this.finisherSeq.kind}`;
      } else if (nearPickup) {
        this.currentPrompt = `[E] Pick up ${nearPickup.name}`;
      } else if (nearFinisher) {
        this.currentPrompt = nearFinisher.isGround
          ? `[G] FINISHER (HEAD STOMP / GROUND & POUND)`
          : `[G] FINISHER (NECK RIP / GUT RIP / ARM SNAP / SPINE BREAKER)`;
      } else if (!isHijacking) {
        const nearT = this.traffic.findNearestHijackable(activePos, 4.6);
        const nearC = this.police.findNearestHijackable(activePos, 4.6);
        const ownRange = this.car.isAirVehicle() ? 6.5 : 4.6;
        if (nearT) {
          this.currentPrompt = `[F] Steal ${nearT.name}`;
        } else if (nearC) {
          this.currentPrompt = `[F] Steal POLICE CRUISER`;
        } else if (
          !this.car.isDestroyed &&
          activePos.distanceTo(this.car.mesh.position) < ownRange
        ) {
          this.currentPrompt = `[F] Enter ${this.car.specs.name} | [Tab] ${isFootFirstPerson ? "3rd" : "1st"} Person`;
        } else if (this.player.inCover) {
          this.currentPrompt = isGun
            ? "IN COVER (Hold RMB to Peek & Shoot | Q to Exit)"
            : "IN COVER (Q to Exit)";
        } else if (this.player.isCrouching) {
          this.currentPrompt = "CROUCHING (C to Stand | X/Alt: Dodge Roll)";
        } else if (this.currentInterior) {
          this.currentPrompt = `${this.currentInterior.label} | [Tab] ${isFootFirstPerson ? "3rd" : "1st"} Person`;
        }
      }
      this.eKeyWasPressed = eDown;

      if (!isFinisher) {
        if (isFootFirstPerson) {
          const eyeY = activePos.y + this.player.getEyeHeight() - 0.05;
          const fwdX = -Math.sin(this.camYaw);
          const fwdZ = -Math.cos(this.camYaw);
          this.camera.position.set(
            activePos.x + fwdX * 0.14,
            eyeY,
            activePos.z + fwdZ * 0.14
          );
          const lookX =
            this.camera.position.x + fwdX * Math.cos(this.camPitch) * 30;
          const lookY = eyeY - Math.sin(this.camPitch) * 30;
          const lookZ =
            this.camera.position.z + fwdZ * Math.cos(this.camPitch) * 30;
          this.camera.lookAt(lookX, lookY, lookZ);
        } else {
          let dist = isAiming
            ? wDef.id === "sniper"
              ? 1.45
              : 2.3
            : isGun
              ? 4.1
              : 4.8;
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

          const pivotX = activePos.x + rightX * shoulderRight;
          const pivotY = activePos.y + this.player.getEyeHeight();
          const pivotZ = activePos.z + rightZ * shoulderRight;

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
          this.camera.position.lerp(
            this.tempCamPos,
            1 - Math.exp(-16 * rawDelta)
          );

          const lookX =
            pivotX - Math.sin(this.camYaw) * Math.cos(this.camPitch) * 30;
          const lookY = pivotY - Math.sin(this.camPitch) * 30;
          const lookZ =
            pivotZ - Math.cos(this.camYaw) * Math.cos(this.camPitch) * 30;
          this.camera.lookAt(lookX, lookY, lookZ);
        }
      }

      const lmb = this.input.isMouseDown(0);
      const rmb = this.input.isMouseDown(2);
      const vDown = this.input.isPressed("KeyV");

      if (!isHijacking && !isFinisher) {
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
          if (down && !this.prevCustomKeys[keyCode]) {
            this.player.triggerCustomClip(
              customKeys[keyCode],
              this.camYaw,
              () => this.getMeleeTargets(),
              onMeleeHit
            );
          }
          this.prevCustomKeys[keyCode] = down;
        }

        if (this.input.isPointerLocked && !this.player.isRolling()) {
          if (isGun && lmb) {
            const firedDef = this.weapons.tryShoot(
              this.player,
              this.npcs,
              this.police,
              this.chunkManager,
              allCarMeshes,
              this.pickups,
              (severity, type) =>
                this.police.reportCrime(activePos, severity, type),
              (carMesh, dmg) => this.damageCarByMesh(carMesh, dmg),
              (pos, isRocket) => this.triggerExplosion(pos, isRocket)
            );
            if (firedDef) {
              this.camPitch = Math.max(-0.65, this.camPitch - firedDef.camKick);
              this.camShake = Math.max(this.camShake, firedDef.camKick * 2.2);
            }
          } else if (!isGun) {
            if (lmb && !this.prevLmb) triggerMelee(false);
            if (rmb && !this.prevRmb) triggerMelee(true);
          }
        }
      }
      this.vKeyWasPressed = vDown;
      this.prevLmb = lmb;
      this.prevRmb = rmb;
    }

    const weatherState = this.weather.update(
      delta,
      activePos,
      this.dayNight.nightFactor
    );
    this.dayNight.update(
      delta,
      activePos.x,
      activePos.z,
      this.input.isPressed("KeyT"),
      weatherState
    );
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

    this.car.updateVisuals(delta, this.vehicleFX, (p) =>
      this.triggerExplosion(p, false)
    );
    this.vehicleFX.update(delta);
    this.chunkManager.update(activePos.x, activePos.z);
    // Proximity interior culling + auto-hide roof in 3rd-person + warm pooled interior light!
    this.currentInterior = this.chunkManager.updateInteriors(
      activePos,
      this.cameraMode === "first"
    );
    this.network.update(delta, this.car);

    const groundCarRef =
      this.mode === "car" && !this.car.isAirborne && !this.car.isAirVehicle()
        ? this.car
        : null;

    this.traffic.update(
      delta,
      activePos,
      groundCarRef,
      this.vehicleFX,
      (p) => this.triggerExplosion(p, false),
      (dmg, pos) => {
        this.car.damage(dmg, (p) => this.triggerExplosion(p, false));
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
          this.car.applyCrashImpulse(
            { x: (dx / len) * 8, z: (dz / len) * 8 },
            6.2,
            6.0
          );
        }
      }
    );

    this.npcs.update(
      delta,
      activePos,
      groundCarRef,
      this.police,
      this.pickups,
      (sev) => this.police.reportCrime(activePos, sev, "kill"),
      (dmg) => this.damagePlayer(dmg),
      this.chunkManager
    );
    this.ragdolls.update(delta, this.chunkManager);
    this.pickups.update(delta);
    if (!this.car.isAirVehicle() && !this.car.isAirborne) {
      this.skidMarks.update(this.car);
    }
    this.weapons.update(delta, {
      npcManager: this.npcs,
      policeManager: this.police,
      chunkManager: this.chunkManager,
      carMeshes: allCarMeshes,
      pickupManager: this.pickups,
      onCarHit: (carMesh, dmg) => this.damageCarByMesh(carMesh, dmg),
      onExplosion: (pos, isRocket) => this.triggerExplosion(pos, isRocket),
    });
    this.police.update(
      delta,
      activePos,
      groundCarRef,
      this.mode,
      this.mode === "foot" && this.player.isLowProfile(),
      this.chunkManager,
      allCarMeshes,
      this.weapons,
      this.pickups,
      (dmg) => this.damagePlayer(dmg),
      this.npcs,
      this.vehicleFX,
      (p) => this.triggerExplosion(p, false)
    );

    this.resolveEntityCollisions(allCarMeshes);

    const gs = window.__GAME_STATE__;
    gs.x = activePos.x;
    gs.z = activePos.z;
    gs.heading = activeHeading;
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
        : DISTRICT_NAMES[distKey];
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
          this.player.getAmmo(),
          this.player.comboCount,
          this.currentPrompt,
          areaAndWeather,
          this.dayNight.getClockString()
        );
      this.frameCount = 0;
      this.lastStatsUpdate = now;
    }
  }

  destroy() {
    this.isRunning = false;
    cancelAnimationFrame(this.animationFrameId);
    clearTimeout(this.cheatToastTimer);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKeyDown);
    this.renderer.domElement.removeEventListener("click", this.onCanvasClick);
    delete window.__ANIM_STUDIO__;
    delete window.__CHEATS__;
    delete window.__SURFACE_HEIGHT__;

    this.postFX?.destroy();
    this.mirrorRT?.dispose();
    this.car?.destroy();
    this.dayNight.skyDome?.destroy();
    this.envRT?.dispose();
    this.studioGizmo.destroy();
    this.weather.destroy();
    this.vehicleFX.destroy();
    this.cheats.destroy();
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