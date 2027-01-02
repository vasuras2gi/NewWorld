import * as THREE from 'three';
import { addWorldPos, chainCompile } from '../engine/GfxShared';
import { GLSL_NZ } from '../engine/NoiseTex';

// Rain aftermath on the streets:
//  - roads / pavements get darker and glossier while it rains and dry out slowly afterwards
//  - reflective puddles appear on the asphalt around the player
//  - vehicles that drive on wet ground throw water up from their wheels (more when they hit a puddle)
const MAX_PUDDLES = 46;
const MAX_DROPS = 260;
const _d = new THREE.Object3D();

export class RainFX {
  constructor(scene, chunkManager, surfaceY) {
    this.scene = scene;
    this.cm = chunkManager;
    this.surfaceY = surfaceY;
    this.wet = 0;
    this._applied = -1;
    this._mats = null;

    // ---- puddles ----
    const pg = new THREE.CircleGeometry(1, 18);
    pg.rotateX(-Math.PI / 2);
    this.puddleMat = new THREE.MeshStandardMaterial({
      color: 0x0c1118,
      roughness: 0.04,
      metalness: 0.12,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    });
    chainCompile(this.puddleMat, 'rainPools', shader => {
      addWorldPos(shader);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 poolPos;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\npoolPos = position.xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 poolPos;\n' + GLSL_NZ)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 bank = nz(gWP.xz * 2.4);
          float edge = dot(poolPos, poolPos) + (bank.r - 0.5) * 0.42 + (bank.b - 0.5) * 0.28;
          diffuseColor.a *= 1.0 - smoothstep(0.36, 0.69, edge);
          if (diffuseColor.a < 0.006) discard;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          // Each patch of the road gets an independent expanding raindrop ring.
          float nearPool = 1.0 - smoothstep(5.0, 18.0, distance(cameraPosition, gWP));
          if (uGQ > 1.5 && nearPool * uGRain > 0.01) {
            vec2 cell = gWP.xz * 2.8;
            float seed = gHash(floor(cell));
            vec2 delta = fract(cell) - 0.5 - (vec2(seed, fract(seed * 71.0)) - 0.5) * 0.25;
            float radius = length(delta);
            float age = fract(uGTime * 1.85 + seed);
            float wave = (radius - age * 0.37) * 24.0;
            float ring = wave * exp(-wave * wave) * (1.0 - age);
            vec2 slope = delta * ring / max(radius, 0.001);
            normal = normalize(normal + mat3(viewMatrix) * vec3(slope.x, 0.0, slope.y) * nearPool * uGRain * 0.25);
          }`);
    });
    this.poolBatch = new THREE.InstancedMesh(pg, this.puddleMat, MAX_PUDDLES);
    this.poolBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.poolBatch.renderOrder = 3;
    this.poolBatch.frustumCulled = false;
    this.poolBatch.visible = false;
    this.scene.add(this.poolBatch);
    this.puddles = [];
    for (let i = 0; i < MAX_PUDDLES; i++) {
      const m = new THREE.Object3D();
      m.visible = false;
      m.userData = { r: 1, ready: false, x: 0, z: 0 };
      this.puddles.push(m);
    }

    // ---- spray droplets ----
    const dg = new THREE.IcosahedronGeometry(0.5, 0);
    this.dropMat = new THREE.MeshBasicMaterial({ color: 0xd6e8f7, transparent: true, opacity: 0.55, depthWrite: false });
    this.drops = new THREE.InstancedMesh(dg, this.dropMat, MAX_DROPS);
    this.drops.frustumCulled = false;
    this.drops.count = 0;
    this.scene.add(this.drops);
    this.dp = Array.from({ length: MAX_DROPS }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0.1, gy: 0 }));
    this.dHead = 0;
    this._acc = new Map();
  }

  _collectMats() {
    const rn = this.cm?.roadNetwork;
    if (!rn) return null;
    const list = [rn.highwayMat, rn.avenueMat, rn.gullyMat, rn.neonMat, rn.desiMat, rn.desiGaliMat, rn.plazaMat, rn.sidewalkMat].filter(Boolean);
    return list.map((m) => ({ m, rough: m.roughness, metal: m.metalness, color: m.color.clone() }));
  }

  _applyWet(w) {
    if (!this._mats) this._mats = this._collectMats();
    if (!this._mats) return;
    for (const e of this._mats) {
      e.m.roughness = e.rough * (1 - 0.72 * w);
      e.m.metalness = Math.min(0.5, e.metal + 0.3 * w);
      e.m.color.copy(e.color).multiplyScalar(1 - 0.32 * w);
    }
    this.puddleMat.opacity = Math.min(0.78, w * 1.4);
    const dips = this.cm.roadNetwork.puddleMat; // a dry day shows no puddle at all
    if (dips) { dips.opacity = 0.57 * w; dips.visible = w > 0.02; }
  }

  _onRoad(x, z) {
    return this.cm.roadNetwork.isNearCurvedRoad(x, z, -1.8);
  }

  _placePuddle(p, px, pz, py) {
    for (let t = 0; t < 6; t++) {
      const a = Math.random() * Math.PI * 2;
      const r = 6 + Math.random() * 52;
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      if (!this._onRoad(x, z)) continue;
      const rad = 0.9 + Math.random() * 1.9;
      p.position.set(x, this.surfaceY(x, z, py) + 0.035, z);
      p.rotation.y = Math.random() * 6.28;
      p.scale.set(rad * (0.8 + Math.random() * 0.7), 1, rad);
      p.userData.r = rad;
      p.userData.x = x; p.userData.z = z;
      p.userData.ready = true;
      return true;
    }
    p.userData.ready = false;
    return false;
  }

  // emitters: [{x,y,z, yaw, speed, type}]
  update(dt, rain, playerPos, emitters) {
    const target = rain > 0.05 ? Math.min(1, rain * 1.15) : 0;
    if (this.wet < target) this.wet = Math.min(target, this.wet + dt * 0.07);
    else this.wet = Math.max(target, this.wet - dt * 0.012);
    const w = this.wet;
    if (Math.abs(w - this._applied) > 0.008 || (w === 0 && this._applied !== 0)) {
      this._applyWet(w);
      this._applied = w;
    }

    // puddles: keep a ring of them around the player, re-seed any that drift out of range
    const show = w > 0.22;
    const n = Math.floor(MAX_PUDDLES * Math.min(1, (w - 0.15) * 1.3));
    let fixes = 0, count = 0;
    for (let i = 0; i < this.puddles.length; i++) {
      const p = this.puddles[i];
      const on = show && i < n;
      if (!on) { p.visible = false; continue; }
      const dx = p.userData.x - playerPos.x, dz = p.userData.z - playerPos.z;
      if (!p.userData.ready || dx * dx + dz * dz > 70 * 70) {
        if (fixes < 4) { fixes++; this._placePuddle(p, playerPos.x, playerPos.z, playerPos.y); }
      }
      p.visible = p.userData.ready;
      if (p.visible) {
        p.updateMatrix();
        this.poolBatch.setMatrixAt(count++, p.matrix);
      }
    }
    this.poolBatch.count = count;
    this.poolBatch.visible = count > 0;
    if (count) this.poolBatch.instanceMatrix.needsUpdate = true;

    // spray from wheels
    if (w > 0.2) {
      for (const e of emitters) {
        const sp = Math.abs(e.speed);
        if (sp < 5) continue;
        let boost = 1;
        for (let i = 0; i < n; i++) {
          const p = this.puddles[i];
          if (!p.visible) continue;
          const dx = p.userData.x - e.x, dz = p.userData.z - e.z;
          const r = p.userData.r + 1.2;
          if (dx * dx + dz * dz < r * r) { boost = 2.6; break; }
        }
        const id = e.id ?? 'p';
        let acc = (this._acc.get(id) || 0) + dt * Math.min(40, sp * 1.7) * w * boost;
        const fwx = -Math.sin(e.yaw), fwz = -Math.cos(e.yaw); // vehicle forward
        const rx = -fwz, rz = fwx;                            // right
        const rear = e.type === 'bike' ? 0.95 : e.type === 'truck' ? 2.4 : 1.4;
        const half = e.type === 'bike' ? 0.0 : e.type === 'truck' ? 1.1 : 0.9;
        while (acc >= 1) {
          acc -= 1;
          const side = half === 0 ? 0 : (Math.random() < 0.5 ? -1 : 1);
          const px = e.x - fwx * rear + rx * half * side;
          const pz = e.z - fwz * rear + rz * half * side;
          const d = this.dp[this.dHead];
          this.dHead = (this.dHead + 1) % MAX_DROPS;
          d.life = 0.45 + Math.random() * 0.4;
          d.x = px; d.y = e.y + 0.12; d.z = pz;
          d.gy = e.y;
          const back = sp * (0.12 + Math.random() * 0.12);
          d.vx = -fwx * back + rx * side * (0.8 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.2;
          d.vz = -fwz * back + rz * side * (0.8 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.2;
          d.vy = 1.8 + Math.random() * 2.2 + sp * 0.07 * boost;
          d.s = 0.08 + Math.random() * 0.13 * boost;
        }
        this._acc.set(id, acc);
      }
    }

    // integrate drops
    let c = 0;
    for (let i = 0; i < MAX_DROPS; i++) {
      const d = this.dp[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      d.vy -= 13 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      if (d.y < d.gy) { d.life = 0; continue; }
      const k = Math.min(1, d.life * 3);
      _d.position.set(d.x, d.y, d.z);
      _d.scale.setScalar(d.s * (0.5 + k * 0.5));
      _d.updateMatrix();
      this.drops.setMatrixAt(c++, _d.matrix);
    }
    this.drops.count = c;
    this.drops.instanceMatrix.needsUpdate = true;
    // drop the accumulators of emitters that vanished
    if (this._acc.size > 80) this._acc.clear();
  }

  destroy() {
    this.scene.remove(this.poolBatch);
    this.poolBatch.geometry.dispose();
    this.poolBatch.dispose();
    this.scene.remove(this.drops);
    this.puddleMat.dispose();
    this.dropMat.dispose();
    this.drops.geometry.dispose();
    this.drops.dispose();
    this._applyWet(0);
  }
}
