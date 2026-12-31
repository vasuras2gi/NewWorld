import * as THREE from "three";
import { TimeTrial } from "./TimeTrials";

// A single translucent cylinder with a bright rim and a soft vertical fade.
function makeGate() {
  const geo = new THREE.CylinderGeometry(1, 1, 1, 48, 1, true);
  const pos = geo.attributes.position, rgba = [];
  for (let i=0; i<pos.count; i++) rgba.push(1, 1, 1, pos.getY(i) > 0 ? 0 : 0.94);
  geo.setAttribute("color", new THREE.Float32BufferAttribute(rgba, 4));
  const mat = new THREE.MeshBasicMaterial({
    transparent: true, vertexColors: true, side: THREE.DoubleSide, depthWrite: false,
    toneMapped: false, forceSinglePass: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "Trial checkpoint";
  return mesh;
}

export class TrialGate {
  constructor(engine) { this.engine = engine; }

  toggle() {
    const e = this.engine;
    if (this.run && !this.run.done) return this.stop("Trial cancelled");
    if (e.missions.run || e.studioOpen || e.editor.active || e.mapOpen || e.isWasted) {
      e.showToast("Trials are available in free roam");
      return;
    }
    if (e.mode === "car" ? e.car.isAirVehicle() : e.player.flyMode) {
      e.showToast("Start on foot or in a ground vehicle");
      return;
    }
    let storage;
    try { storage = window.localStorage; } catch { /* No persistent storage. */ }
    this.run = new TimeTrial(e.mode, storage);
    if (!this.gate) {
      this.gate = makeGate();
      e.scene.add(this.gate);
    }
    this.lastIndex = -1;
    this.refresh = 0;
  }

  stop(message) {
    this.run = null;
    if (this.gate) this.gate.visible = false;
    window.dispatchEvent(new CustomEvent("bayview-trial", { detail: null }));
    if (message) this.engine.showToast(message);
  }

  update(pos) {
    const e = this.engine, run = this.run;
    const now = performance.now();
    if (run.done) {
      if (now - run.splitAt > 6500) this.stop();
      return;
    }
    if (e.missions.run || run.mode !== e.mode || (e.mode === "car" ? e.car.isAirVehicle() || e.car.hp <= 0 : e.player.flyMode)) {
      return this.stop("Trial ended");
    }
    run.update(pos, now);
    if (run.invalid) return this.stop("Trial ended · Position changed");
    const changed = this.lastIndex !== run.index;
    if (changed) {
      this.lastIndex = run.index;
      this.gate.visible = !run.done;
      if (run.target) {
        const [x,z] = run.target;
        const h = run.mode === "car" ? 3.2 : 2;
        this.gate.position.set(x, 0.16 + h/2, z);
        this.gate.scale.set(run.course.radius, h, run.course.radius);
        this.gate.material.color.setHex(run.index === run.course.gates.length-1 ? 0xffb138 : 0x23ffe0);
      }
    }
    if (!changed && now < this.refresh) return;
    this.refresh = now + 80;
    window.dispatchEvent(new CustomEvent("bayview-trial", { detail: {
      name: run.course.name, index: run.index, total: run.course.gates.length-1,
      best: run.best, time: run.elapsed, distance: run.distance,
      turn: run.done ? "" : run.turn, medal: run.medal, pb: run.personalBest,
      unsaved: run.unsaved, gold: run.course.medals[0],
      gap: now-run.splitAt < 2500 || run.done ? run.gap : null,
    } }));
  }

  destroy() {
    if (this.run) this.stop();
    if (!this.gate) return;
    this.gate.removeFromParent();
    this.gate.geometry.dispose();
    this.gate.material.dispose();
  }
}
