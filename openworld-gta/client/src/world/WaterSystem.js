import * as THREE from "three";
import { getRiverSamples, getTerrainHeight, RIVER_WATER_Y, LAKES, WORLD_BOUNDS } from "./Terrain";
import { createWaterMaterial, getWaterField, WaterReflection } from "./WaterSurface";

// River + canal + lake surfaces. They share one shader with the ocean (see WaterSurface.js): depth-tinted,
// fresnel, wave normals, foam, caustics and - on HIGH - a planar reflection of the city.
export class WaterSystem {
  constructor(scene, renderer = null) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.field = getWaterField();

    // rivers run along one axis each: ripples drift downstream
    this.matX = createWaterMaterial({ level: RIVER_WATER_Y, flow: [1, 0] });
    this.matZ = createWaterMaterial({ level: RIVER_WATER_Y, flow: [0, 1] });
    this.lakeMats = [];

    const s = getRiverSamples(12);
    this.group.add(this.ribbon(s.r1, this.matX));
    this.group.add(this.ribbon(s.r2, this.matZ));

    for (let i = 0; i < LAKES.length; i++) {
      const L = LAKES[i];
      const geo = new THREE.CircleGeometry(L.r * 0.97, 40);
      geo.rotateX(-Math.PI / 2);
      const mat = createWaterMaterial({ level: L.level, flow: [0.04, 0.02] });
      this.lakeMats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(L.x, L.level, L.z);
      m.frustumCulled = true;
      this.group.add(m);
    }
    this.scene.add(this.group);

    // planar reflection (HIGH): which water is near the camera, in order of preference
    this.reflection = renderer ? new WaterReflection(renderer, scene) : null;
    if (this.reflection) {
      const near = (arr) => (x, z) => {
        let d = 1e9;
        for (let i = 0; i < arr.length; i++) {
          const p = arr[i];
          const dd = Math.hypot(p.x - x, p.z - z) - p.hw;
          if (dd < d) d = dd;
        }
        return d;
      };
      this.reflection.sources.push({ level: RIVER_WATER_Y, distance: near(s.r1) });
      this.reflection.sources.push({ level: RIVER_WATER_Y, distance: near(s.r2) });
      for (const L of LAKES) this.reflection.sources.push({ level: L.level, distance: (x, z) => Math.hypot(x - L.x, z - L.z) - L.r });
      this.reflection.sources.push({
        level: WORLD_BOUNDS.waterLevel,
        distance: (x, z) => (this.field.seaNear(x, z, WORLD_BOUNDS.waterLevel, 150) ? 0 : 1e9),
      });
    }
  }

  ribbon(samples, mat) {
    const pos = [];
    const idx = [];
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i];
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const nx = -tz;
      const nz = tx;
      const w = p.hw + 4;
      pos.push(p.x - nx * w, RIVER_WATER_Y, p.z - nz * w, p.x + nx * w, RIVER_WATER_Y, p.z + nz * w);
      if (i < samples.length - 1) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, mat);
  }

  update() {
    // all animation is driven by the shared GFX time uniform
  }

  // before the main render; `enabled` = HIGH + post-fx + flag
  renderReflection(camera, enabled, fps = 60) {
    return this.reflection ? this.reflection.render(camera, enabled, fps) : false;
  }

  destroy() {
    this.scene.remove(this.group);
    this.group.traverse((o) => o.geometry?.dispose());
    this.matX.dispose();
    this.matZ.dispose();
    this.lakeMats.forEach((m) => m.dispose());
    this.reflection?.dispose();
  }
}

export const sampleTerrain = getTerrainHeight;
