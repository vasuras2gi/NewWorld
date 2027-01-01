// =====================================================================================
//  DestructionSystem — pooled debris + dust + building collapse.
//
//  * Debris: one InstancedMesh of tumbling chunks (gravity, ground bounce, fade by shrink)
//  * Dust:   one InstancedMesh of expanding grey puffs
//  * Buildings: instanced building slots can take damage; when hp reaches 0 the tower
//    collapses (height eases down to a rubble pile, details inside the footprint are
//    flattened, debris rains, a big dust cloud rolls out) and its collider becomes a
//    low, jumpable rubble pile.  Collapsed buildings persist while streaming chunks.
// =====================================================================================
import * as THREE from "three";
import { getPuffTexture } from "../entities/MuzzleFX";
import { GFX } from "../engine/GfxShared";
import { drawLive } from "../engine/DrawCull";

const MAX_DEBRIS = 420;
const MAX_DUST = 90;
const FOUNDATION = 5.0; // same value ChunkManager uses for the instanced box foundation
const RUBBLE_H = 1.7;

const rnd = (a, b) => a + Math.random() * (b - a);
const surfaceY = (x, z, y = 0) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(x, z, y) : 0);

export class DestructionSystem {
  constructor(scene, chunkManager) {
    this.scene = scene;
    this.cm = chunkManager;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();

    // a broken lump of masonry: a ball cut by a dozen random planes
    const dGeo = new THREE.IcosahedronGeometry(1, 3), dp = dGeo.attributes.position, v = new THREE.Vector3(), cuts = [];
    for (let i = 0; i < 13; i++) { const a = i * 2.4, y = 1 - (i + 0.5) / 6.5, r = Math.sqrt(1 - y * y), h = Math.sin(i * 91.7) * 43758.5; cuts.push([new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), 0.42 + 0.2 * (h - Math.floor(h))]); }
    for (let i = 0; i < dp.count; i++) { v.fromBufferAttribute(dp, i).normalize(); let k = 0.72; for (const [n, d] of cuts) { const q = v.dot(n); if (q > 0.01) k = Math.min(k, d / q); } dp.setXYZ(i, v.x * k, v.y * k, v.z * k); }
    this.debrisMesh = new THREE.InstancedMesh(dGeo, new THREE.MeshStandardMaterial({ color: 0x9c9488, roughness: 0.95, flatShading: true }), MAX_DEBRIS);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = false;
    this.debris = [];
    for (let i = 0; i < MAX_DEBRIS; i++) {
      this.debris.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, ax: 0, ay: 0, az: 0, s: 1, life: 0, max: 1 });
      this.debrisMesh.setColorAt(i, this.color.setRGB(0.5, 0.5, 0.5));
      this.dummy.scale.setScalar(0.0001);
      this.dummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.debrisMesh);

    // soft camera-facing puffs, lit by the time of day, thinner near the lens
    const pGeo = new THREE.PlaneGeometry(2.9, 2.9);
    // Opacity and height above the emitting surface share one small GPU upload.
    this.dustA = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DUST * 2), 2).setUsage(THREE.DynamicDrawUsage);
    pGeo.setAttribute("aA", this.dustA);
    this.dustMesh = new THREE.InstancedMesh(pGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { map: { value: getPuffTexture() }, day: GFX.u.uGDay },
      vertexShader: `attribute vec2 aA; varying vec2 vU; varying float vA, vGround;
        void main() { vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz), r = float(gl_InstanceID) * 2.4, k = cos(r), n = sin(r);
          vec2 offset = vec2(position.x * k - position.y * n, position.x * n + position.y * k) * s;
          vGround = aA.y < 0.0 ? 1.0 : aA.y + dot(offset, viewMatrix[1].xy);
          vU = uv; c.xy += offset; vA = aA.x * smoothstep(0.8, 4.0, -c.z); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform sampler2D map; uniform float day; varying vec2 vU; varying float vA, vGround;
        void main() { float a = texture2D(map, vU).a * vA * smoothstep(0.0, 0.19, vGround); if (a < 0.004) discard; gl_FragColor = vec4(vec3(0.42, 0.385, 0.335) * (0.12 + 0.88 * day) * (0.85 + 0.3 * vU.y), a); }`,
    }), MAX_DUST);
    this.dustMesh.frustumCulled = false;
    this.dust = [];
    for (let i = 0; i < MAX_DUST; i++) {
      this.dust.push({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, life: 0, max: 1 });
      this.dummy.scale.setScalar(0.0001);
      this.dummy.updateMatrix();
      this.dustMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.dustMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.dustMesh);

    this.dIdx = 0;
    this.pIdx = 0;
    this.collapsing = [];
    this.shakeCb = null;
  }

  // ---------------------------------------------------------------- particles
  spawnDebris(x, y, z, n, rgb, speed = 8, dx = 0, dz = 0, size = 0.5) {
    for (let k = 0; k < n; k++) {
      const ci = this.dIdx;
      const d = this.debris[ci];
      this.dIdx = (this.dIdx + 1) % MAX_DEBRIS;
      d.active = true;
      d.x = x + rnd(-0.6, 0.6);
      d.y = y + rnd(0, 0.6);
      d.z = z + rnd(-0.6, 0.6);
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(0.3, 1) * speed;
      d.vx = Math.cos(a) * sp + dx * speed * 0.6;
      d.vz = Math.sin(a) * sp + dz * speed * 0.6;
      d.vy = rnd(0.3, 1) * speed * 0.9;
      d.rx = rnd(0, 6);
      d.ry = rnd(0, 6);
      d.rz = rnd(0, 6);
      d.ax = rnd(-7, 7);
      d.ay = rnd(-7, 7);
      d.az = rnd(-7, 7);
      d.s = size * rnd(0.4, 1.5);
      d.life = d.max = rnd(2.2, 4.5);
      const sh = rnd(0.75, 1.15);
      this.debrisMesh.setColorAt(ci, this.color.setRGB(rgb[0] * sh, rgb[1] * sh, rgb[2] * sh));
    }
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
  }

  // Ambient puffs never evict debris clouds during a collapse or explosion.
  groundPuff(x, y, z, vx, vz, size, opacity) {
    if (!this.dryGround || y < -0.25) return;
    for (let i = 0; i < 5; i++) {
      const p = this.dust[this.pIdx];
      this.pIdx = (this.pIdx + 1) % MAX_DUST;
      if (p.active) continue;
      p.active = true;
      p.x = x; p.y = y + 0.08; p.z = z;
      p.vx = vx + rnd(-0.22, 0.42);
      p.vz = vz + rnd(-0.26, 0.26);
      p.vy = rnd(0.24, 0.52) * (0.45 + size);
      p.s = size * rnd(0.85, 1.18);
      p.floor = y;
      p.opacity = opacity;
      p.life = p.max = rnd(0.36, 0.52) + 0.48 * size;
      return;
    }
  }

  fallDust(ragdoll, elapsed, pelvisY, pos, viewer) {
    if (ragdoll.impactDust || elapsed < 0.24 || pelvisY - pos.y > 0.59) return;
    ragdoll.impactDust = true;
    if (Math.hypot(pos.x - viewer.x, pos.z - viewer.z) < 30) this.impactDust(pos);
  }

  impactDust(pos) {
    for (let i = 0; i < 5; i++) {
      const a = i * 1.257;
      this.groundPuff(pos.x, pos.y, pos.z, Math.sin(a) * 1.45, Math.cos(a) * 1.45, 0.86, 0.32);
    }
  }

  spawnDust(x, y, z, n, size = 3, rise = 2) {
    n = Math.max(1, Math.ceil(n * 0.45)); // keep clouds thin so combat stays readable
    size *= 0.7;
    for (let k = 0; k < n; k++) {
      const p = this.dust[this.pIdx];
      this.pIdx = (this.pIdx + 1) % MAX_DUST;
      p.active = true;
      p.x = x + rnd(-1, 1) * size * 0.4;
      p.floor = null;
      p.opacity = 0.55;
      p.y = y + rnd(0, 1);
      p.z = z + rnd(-1, 1) * size * 0.4;
      const a = Math.random() * Math.PI * 2;
      const sp = rnd(0.5, 3);
      p.vx = Math.cos(a) * sp;
      p.vz = Math.sin(a) * sp;
      p.vy = rnd(0.3, 1) * rise;
      p.s = size * rnd(0.6, 1.3);
      p.life = p.max = rnd(0.8, 1.6);
    }
  }

  // small impact: crack puff + chips
  impact(x, y, z, energy, nx = 0, nz = 0, rgb = [0.6, 0.6, 0.62]) {
    const e = Math.min(1, energy / 400);
    this.spawnDebris(x, y, z, 4 + Math.round(e * 14), rgb, 4 + e * 8, nx, nz, 0.25 + e * 0.35);
    this.spawnDust(x, y, z, 1 + Math.round(e * 4), 1.5 + e * 3, 1.5);
  }

  // ---------------------------------------------------------------- building damage
  isBuildingBox(b) {
    return b.maxX - b.minX >= 5 && b.maxZ - b.minZ >= 5 && b.maxY >= 9;
  }

  // Damage every destructible building near (x,z). Returns how many were touched.
  damageBuildings(x, z, y, radius, energy, dirX = 0, dirZ = 0) {
    const cm = this.cm;
    const cs = cm.chunkSize;
    const cx = Math.floor(x / cs);
    const cz = Math.floor(z / cs);
    let touched = 0;
    for (let ax = -1; ax <= 1; ax++) {
      for (let az = -1; az <= 1; az++) {
        const boxes = cm.chunkColliders.get(`${cx + ax},${cz + az}`);
        if (!boxes) continue;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (b.collapsed || !this.isBuildingBox(b)) continue;
          if (y > b.maxY + 2) continue;
          const px = Math.max(b.minX, Math.min(x, b.maxX));
          const pz = Math.max(b.minZ, Math.min(z, b.maxZ));
          const d = Math.hypot(x - px, z - pz);
          if (d > radius) continue;
          const f = 1 - d / (radius + 0.001);
          const dmg = energy * (0.35 + 0.65 * f);
          if (b.hp === undefined) {
            const w = b.maxX - b.minX;
            const dd = b.maxZ - b.minZ;
            b.maxHp = b.hp = Math.max(260, w * dd * 6 + (b.maxY - 4) * 14);
          }
          b.hp -= dmg;
          touched++;
          const slot = this.findSlot(b);
          const rgb = slot ? [Math.min(1, slot.r * 2.2 + 0.2), Math.min(1, slot.g * 2.2 + 0.2), Math.min(1, slot.b * 2.2 + 0.2)] : [0.55, 0.55, 0.58];
          const iy = Math.max(surfaceY(px, pz, y) + 0.5, Math.min(y, b.maxY));
          this.impact(px, iy, pz, dmg, dirX, dirZ, rgb);
          if (this.shakeCb) this.shakeCb(Math.min(0.5, dmg / 900));
          if (b.hp <= 0) this.collapseBox(b);
        }
      }
    }
    return touched;
  }

  findSlot(box) {
    const cs = this.cm.chunkSize;
    const mx = (box.minX + box.maxX) / 2;
    const mz = (box.minZ + box.maxZ) / 2;
    const key = `${Math.floor(mx / cs)},${Math.floor(mz / cs)}`;
    const info = this.cm.chunkBuildings.get(key);
    if (!info) return null;
    for (let i = 0; i < info.slots.length; i++) {
      const s = info.slots[i];
      if (Math.abs(info.worldX + s.lx - mx) < 0.7 && Math.abs(info.worldZ + s.lz - mz) < 0.7) {
        s._info = info;
        s._idx = i;
        return s;
      }
    }
    return null;
  }

  collapseBox(box, instant = false) {
    if (box.collapsed) return;
    box.collapsed = true;
    const slot = this.findSlot(box);
    const mx = (box.minX + box.maxX) / 2;
    const mz = (box.minZ + box.maxZ) / 2;
    const w = box.maxX - box.minX;
    const d = box.maxZ - box.minZ;
    const baseY = slot ? slot.baseY : surfaceY(mx, mz, 0);
    const h0 = slot ? slot.h : box.maxY - baseY;
    this.cm.destroyed.add(`${Math.round(mx)},${Math.round(mz)}`);
    if (!slot) {
      // landmark without an instanced slot: just burst it into debris, keep it standing
      box.collapsed = false;
      box.hp = box.maxHp || 600;
      this.spawnDebris(mx, baseY + h0 * 0.6, mz, 40, [0.6, 0.6, 0.62], 12, 0, 0, 0.8);
      this.spawnDust(mx, baseY + 3, mz, 10, 7, 3);
      return;
    }
    if (slot.enter) this.cm.demolishInterior(slot);
        const job = { box, slot, mx, mz, w, d, baseY, h0, t: 0, dur: instant ? 0.001 : 1.5 + Math.min(2.2, h0 * 0.03), flattened: false, rgb: [Math.min(1, slot.r * 2.2 + 0.2), Math.min(1, slot.g * 2.2 + 0.2), Math.min(1, slot.b * 2.2 + 0.2)] };
    this.collapsing.push(job);
    // collider shrinks to a jumpable rubble heap right away (so nobody is trapped inside)
    box.maxY = baseY + RUBBLE_H;
    box.rubble = true;
    this.dropRoofThings(box);
    if (instant) this.stepCollapse(job, 1);
    else {
      this.spawnDust(mx, baseY + 2, mz, 8, Math.max(w, d) * 0.7, 2);
      if (this.shakeCb) this.shakeCb(0.8);
    }
  }

  dropRoofThings(box) {
    this.cm.tins?.clear(box, true);
    for (const boxes of this.cm.chunkColliders.values()) for (const b of boxes) {
      if (!b.roof && !b.over) continue;
      const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
      if (x > box.minX - 0.6 && x < box.maxX + 0.6 && z > box.minZ - 0.6 && z < box.maxZ + 0.6) { b.top = b.maxY = -1e4; b.minY = -1e4 - 1; }
    }
  }

  stepCollapse(job, dt) {
    job.t += dt;
    const k = Math.min(1, job.t / job.dur);
    const e = k * k * (3 - 2 * k);
    const { slot, baseY, h0 } = job;
    const info = slot._info;
    const hNow = h0 + (RUBBLE_H - h0) * e;
    // shake / lean a little while falling
    const jit = (1 - k) * 0.35;
    this.dummy.position.set(slot.lx + rnd(-jit, jit) * 0.3, baseY - FOUNDATION, slot.lz + rnd(-jit, jit) * 0.3);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(slot.w * (1 + 0.08 * e), hNow + FOUNDATION, slot.d * (1 + 0.08 * e));
    this.dummy.updateMatrix();
    info.mesh.setMatrixAt(slot._idx, this.dummy.matrix);
    info.mesh.instanceMatrix.needsUpdate = true;

    // continuous rain of debris & dust from the roofline while it comes down
    if (k < 1) {
      const rate = Math.min(6, 2 + job.w * 0.2);
      for (let i = 0; i < rate; i++) {
        const px = job.mx + rnd(-job.w / 2, job.w / 2);
        const pz = job.mz + rnd(-job.d / 2, job.d / 2);
        this.spawnDebris(px, baseY + hNow, pz, 1, job.rgb, 4, 0, 0, 0.7);
      }
      if (Math.random() < 0.5) this.spawnDust(job.mx + rnd(-job.w / 2, job.w / 2), baseY + hNow * 0.6, job.mz + rnd(-job.d / 2, job.d / 2), 1, 5, 1);
      if (this.shakeCb && Math.random() < 0.15) this.shakeCb(0.25);
    }

    if (!job.flattened && k > 0.45) {
      job.flattened = true;
      this.flattenDetails(job);
    }
    if (k >= 1) {
      this.spawnDust(job.mx, baseY + 1.5, job.mz, 14, Math.max(job.w, job.d) * 0.8, 3);
      this.spawnDebris(job.mx, baseY + 2, job.mz, 24, job.rgb, 10, 0, 0, 0.9);
      if (this.shakeCb) this.shakeCb(0.5);
      return true;
    }
    return false;
  }

  // flatten every vertex of the chunk's merged detail meshes that sits inside the footprint and above the rubble line
  flattenDetails(job) {
    const info = job.slot._info;
    const yCut = job.baseY + RUBBLE_H;
    const x0 = job.box.minX - info.worldX - 0.5;
    const x1 = job.box.maxX - info.worldX + 0.5;
    const z0 = job.box.minZ - info.worldZ - 0.5;
    const z1 = job.box.maxZ - info.worldZ + 0.5;
    info.group.children.forEach((ch) => {
      if (!ch.isMesh || ch.isInstancedMesh || !ch.userData.disposeGeo || ch.userData.isGround) return;
      const pos = ch.geometry.attributes.position;
      if (!pos) return;
      const a = pos.array;
      let changed = false;
      for (let i = 0; i < a.length; i += 3) {
        const x = a[i];
        if (x < x0 || x > x1) continue;
        const z = a[i + 2];
        if (z < z0 || z > z1) continue;
        if (a[i + 1] > yCut) {
          a[i + 1] = yCut;
          changed = true;
        }
      }
      if (changed) pos.needsUpdate = true;
    });
  }

  // chunk (re)load: re-apply persistent destruction instantly
  restoreChunk(info, colliders) {
    if (this.cm.destroyed.size === 0) return;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      if (!this.isBuildingBox(b)) continue;
      const key = `${Math.round((b.minX + b.maxX) / 2)},${Math.round((b.minZ + b.maxZ) / 2)}`;
      if (this.cm.destroyed.has(key)) this.collapseBox(b, true);
    }
  }

  // ---------------------------------------------------------------- per frame
  update(dt) {
    dt = Math.min(dt, 0.05);
    for (let i = this.collapsing.length - 1; i >= 0; i--) {
      if (this.stepCollapse(this.collapsing[i], dt)) this.collapsing.splice(i, 1);
    }
    const dm = this.debrisMesh;
    let any = false;
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const d = this.debris[i];
      if (!d.active) continue;
      any = true;
      d.life -= dt;
      d.vy -= 22 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rx += d.ax * dt;
      d.ry += d.ay * dt;
      d.rz += d.az * dt;
      const gy = surfaceY(d.x, d.z, d.y) + d.s * 0.4;
      if (d.y < gy) {
        d.y = gy;
        if (d.vy < -3) {
          d.vy = -d.vy * 0.35;
          d.vx *= 0.6;
          d.vz *= 0.6;
        } else {
          d.vy = 0;
          d.vx *= 0.85;
          d.vz *= 0.85;
          d.ax *= 0.8;
          d.ay *= 0.8;
          d.az *= 0.8;
        }
      }
      const sc = d.s * Math.min(1, d.life / 0.6);
      if (d.life <= 0) {
        d.active = false;
        this.dummy.scale.setScalar(0.0001);
      } else {
        this.dummy.scale.set(sc, sc * 0.8, sc * 1.1);
      }
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(d.rx, d.ry, d.rz);
      this.dummy.updateMatrix();
      dm.setMatrixAt(i, this.dummy.matrix);
    }
    if (any) dm.instanceMatrix.needsUpdate = true;
    drawLive(dm, this.debris);

    const pm = this.dustMesh;
    const dragXZ = Math.pow(0.985, dt * 60), dragY = Math.pow(0.99, dt * 60);
    let anyP = false;
    for (let i = 0; i < MAX_DUST; i++) {
      const p = this.dust[i];
      if (!p.active) continue;
      anyP = true;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= dragXZ;
      p.vz *= dragXZ;
      p.vy *= dragY;
      const t = 1 - p.life / p.max;
      const sc = p.life <= 0 ? 0.0001 : p.s * (0.35 + Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.5) * 0.9) * 1;
      if (p.life <= 0) p.active = false;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.0001, sc));
      this.dustA.setXY(i, p.opacity * Math.min(1, t * 9) * Math.max(0, 1 - t) ** 1.2,
        p.floor === null ? -1 : p.y - p.floor);
      this.dummy.updateMatrix();
      pm.setMatrixAt(i, this.dummy.matrix);
    }
    if (anyP) pm.instanceMatrix.needsUpdate = this.dustA.needsUpdate = true;
    drawLive(pm, this.dust);
  }

  destroy() {
    this.scene.remove(this.debrisMesh, this.dustMesh);
    this.debrisMesh.dispose();
    this.dustMesh.dispose();
  }
}
