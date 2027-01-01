// =====================================================================================
//  LoadGovernor: the game carries less when the computer cannot keep up, and picks everything up again afterwards.
//
//  Works in every graphics mode (also HIGH chosen by hand) and never says a word. It only touches things nobody looks at
//  while playing, the least visible first, and nothing that would make a shader compile again:
//   level 1  cars mirror the city less often, water mirror and shadows refresh every other frame
//   level 2  a quarter of the traffic and a few pedestrians leave (only out of sight), small things end a little nearer
//   level 3  half of the traffic, lighter models a little earlier, parked cars only nearby
//   level 4  the car mirror stands still, a third of the traffic
//  Down quickly, up slowly, and slower still when the last step up turned out to be too early.
// =====================================================================================
import * as THREE from "three";
import { GFX } from "./GfxShared.js";

//                 car mirror  water  shadow  traffic  people  detail  model  parked  smallest object (x)
const LEVELS = [
  { refl: 1,  water: 0, shadow: 1, cars: 1,    people: 1,    detail: 1,    lod: 1,    park: 85, px: 1 },
  { refl: 3,  water: 3, shadow: 2, cars: 1,    people: 1,    detail: 1,    lod: 1,    park: 85, px: 1.15 },
  { refl: 8,  water: 4, shadow: 2, cars: 0.75, people: 0.85, detail: 0.88, lod: 1.12, park: 75, px: 1.35 },
  { refl: 20, water: 5, shadow: 3, cars: 0.5,  people: 0.7,  detail: 0.76, lod: 1.3,  park: 62, px: 1.6 },
  { refl: 0,  water: 6, shadow: 3, cars: 0.35, people: 0.55, detail: 0.64, lod: 1.5,  park: 50, px: 1.9 },
];
const SLOW = 19.6, VERY_SLOW = 30, FINE = 18.2; // ms per frame: under 51, under 33, 55 and more
const FREEZE = 110;

const _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere(new THREE.Vector3(), 4);

export class LoadGovernor {
  constructor(engine) {
    this.e = engine;
    this.level = 0;
    this.max = LEVELS.length - 1;
    this.on = true;
    this.ms = 16;      // smoothed frame time
    this.low = 0;      // seconds it has been too slow
    this.fine = 0;     // seconds it has been good
    this.hold = 3;     // good seconds asked for before the next step up
    this.sinceUp = 99;
    this.calm = 0;     // seconds after a freeze in which nothing heavy is started
    this.freezes = 0;
    this._t = 0;
    this.now = LEVELS[0];
    GFX.reflectionBudget = true;
  }

  /** Every frame, with the real time since the last one. */
  frame(ms) {
    const set = this.e.missions?.run?.world; // a mission wants the streets empty (or full)
    if (set) this.back = 15;
    if (!this.on && this.back > 0) { this.back -= ms / 1000; if ((this._t -= ms / 1000) <= 0) { this._t = 0.3; this._crowd(); } }
    if (!this.on || document.hidden || this.e.studioOpen || this.e.mapOpen) return;
    if (ms > 1500) return; // the tab was away
    const dt = Math.min(ms, 250) / 1000;
    this.calm = Math.max(0, this.calm - dt);
    this.sinceUp += dt;
    // a single long frame is a freeze, not a low frame rate
    if (ms > FREEZE && this.ms < ms * 0.5) {
      this.freezes++;
      if (this.calm > 0) { // the second one within a few seconds
        this.set(this.level + 1);
        this.e.easeResolution();
      }
      this.calm = 6;
      this.fine = 0;
    } else this.ms += (Math.min(ms, 100) - this.ms) * Math.min(1, dt * 2.5);

    if (this.ms > SLOW) {
      this.fine = 0;
      this.low += dt * (this.ms > VERY_SLOW ? 2 : 1);
      if (this.low > 0.9 && this.level < this._limit()) {
        if (this.sinceUp < 12) this.hold = Math.min(45, this.hold * 2); // that step up was too early
        this.set(this.level + 1);
      }
    } else if (this.ms < FINE) {
      this.low = 0;
      this.fine += dt;
      if (this.level > 0 && this.fine > this.hold) { this.sinceUp = 0; this.set(this.level - 1); }
      else if (this.level === 0 && this.sinceUp > 30) this.hold = 3;
    } else { this.low = Math.max(0, this.low - dt); this.fine = Math.max(0, this.fine - dt * 0.5); }

    if ((this._t -= dt) <= 0) { this._t = 0.3; this._crowd(); }
  }

  // While the graphics card is the slow side and the picture is still at full size, a slightly smaller picture helps more
  // than an empty street: the last two levels wait for _scaleFromGpu.
  _limit() {
    const e = this.e;
    return !e._hd && e._gpuMs > 15 && (e._drs ?? 1) > 0.8 && !(e._drsHold > 0) ? 2 : this.max;
  }

  set(level) {
    level = Math.max(0, Math.min(this.max, level));
    this.low = this.fine = 0;
    if (level === this.level) return;
    this.level = level;
    this.apply();
  }

  /** Also called after a change of the graphics level, which writes its own values first. */
  apply() {
    const L = (this.now = LEVELS[this.level]), e = this.e, b = e._lodBase;
    GFX.detail = L.detail;
    // At sustained load retain material specular and the existing car cube,
    // but stop tracing wet streets and sampling the cube on every window.
    GFX.reflectionBudget = this.level < 2;
    if (b && e.humans) e.humans.lodBias = b.humans * L.lod;
    if (b && e.vehicles) e.vehicles.lodBias = b.vehicles * L.lod;
    if (e.parked) e.parked.show = L.park;
  }

  _seen(p, r) {
    _s.center.set(p.x, p.y + 1, p.z);
    _s.radius = r;
    return _f.intersectsSphere(_s);
  }

  // Cars and people come and go only where the camera is not looking.
  _crowd() {
    const e = this.e, cars = e.traffic?.cars, W = e.missions?.run?.world, L = W ? { cars: Math.min(this.now.cars, W.cars), people: Math.min(this.now.people, W.people) } : this.now;
    if (!cars) return;
    const at = e.mode === "car" ? e.car.mesh.position : e.player.mesh.position, cam = e.camera;
    _f.setFromProjectionMatrix(_m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const far = (p, d) => (p.x - at.x) ** 2 + (p.z - at.z) ** 2 > d * d;

    let away = 0;
    for (const c of cars) if (c.benched) away++;
    const want = Math.round(cars.length * (1 - L.cars));
    if (away < want) {
      for (const c of cars) {
        const p = c.mesh.position;
        if (c.benched || !c.mesh.visible || c.destroyed || c.fallen || c.driverDead || c.isHijackFrozen || c.hp < c.maxHp || !far(p, 30)) continue;
        if (this._seen(p, 4) && !far(p, 190)) continue;
        c.benched = true; c.waitT = 0; c.mesh.visible = false; p.y = -500;
        if (++away >= want) break;
      }
    } else if (away > want) {
      const i = cars.findIndex((c) => c.benched), c = cars[i];
      e.traffic.placeNearPlayer(c, at.x, at.z, false, i);
      if (c.mesh.visible && this._seen(c.mesh.position, 4) && !far(c.mesh.position, 150)) { c.mesh.visible = false; c.mesh.position.y = -500; c.waitT = 0; } // in view: another try next time
      else c.benched = false;
    }

    const all = e.npcs?.npcs;
    if (!all) return;
    let out = 0, total = 0;
    for (const n of all) if (!n.reinf && !n.cast) { total++; if (n.benched) { if (n.state === "respawning") out++; else n.benched = false; } }
    const wantOut = Math.round(total * (1 - L.people));
    if (out < wantOut) {
      for (const n of all) {
        const p = n.mesh.position;
        if (n.benched || n.reinf || n.cast || n.state !== "walk" || n.gang || n.isArmed || n.isCriminal || !n.mesh.visible || !far(p, 30) || (this._seen(p, 1.5) && !far(p, 90))) continue;
        n.benched = true; n.state = "respawning"; n.respawnTimer = 1e9; n.mesh.visible = false; n.hpBar.group.visible = false; p.y = -500;
        break; // one at a time
      }
    } else if (out > wantOut) {
      const n = all.find((q) => q.benched);
      e.npcs.placeNearPlayer(n, at.x, at.z, false, e.chunkManager);
      if (this._seen(n.mesh.position, 1.5) && !far(n.mesh.position, 60)) {
        e.npcs.releaseActivity(n);
        n.state = "respawning"; n.respawnTimer = 1e9; n.mesh.visible = false; n.mesh.position.y = -500;
      } else n.benched = false;
    }
  }
}
