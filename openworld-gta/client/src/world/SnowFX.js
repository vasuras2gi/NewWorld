import * as THREE from 'three';
import { snowZone } from './SnowZone';

// Snow experience around the player:
//  - falling flakes (a box of points that follows the camera, fades in with the snow zone)
//  - vehicles leave dark compressed tyre tracks in the snow and kick up powder behind the wheels
const FLAKES = 1500;
const BOX = 64, TOP = 34;
const MAX_TRACKS = 700;
const MAX_PUFFS = 260;
const _d = new THREE.Object3D();

function flakeTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 15);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.7)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SnowFX {
  constructor(scene, surfaceY) {
    this.scene = scene;
    this.surfaceY = surfaceY;
    this.k = 0; // 0..1 how much snow is falling here

    // ---- flakes ----
    const pos = new Float32Array(FLAKES * 3);
    this.fx = new Float32Array(FLAKES * 3); // offsets inside the box (x, y, z)
    this.fv = new Float32Array(FLAKES * 3); // fall speed, sway phase, sway amount
    for (let i = 0; i < FLAKES; i++) {
      this.fx[i * 3] = Math.random() * BOX;
      this.fx[i * 3 + 1] = Math.random() * TOP;
      this.fx[i * 3 + 2] = Math.random() * BOX;
      this.fv[i * 3] = 1.1 + Math.random() * 1.5;
      this.fv[i * 3 + 1] = Math.random() * 6.28;
      this.fv[i * 3 + 2] = 0.3 + Math.random() * 0.9;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.flakeMat = new THREE.PointsMaterial({
      size: 0.2, sizeAttenuation: true, map: flakeTexture(), transparent: true, opacity: 0.0,
      depthWrite: false, color: 0xffffff,
    });
    this.flakes = new THREE.Points(geo, this.flakeMat);
    this.flakes.frustumCulled = false;
    this.flakes.visible = false;
    scene.add(this.flakes);

    // ---- tyre tracks ----
    const tg = new THREE.PlaneGeometry(0.34, 1.15);
    tg.rotateX(-Math.PI / 2);
    this.trackMat = new THREE.MeshBasicMaterial({
      color: 0x6c7a92, transparent: true, opacity: 0.5, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.tracks = new THREE.InstancedMesh(tg, this.trackMat, MAX_TRACKS);
    this.tracks.frustumCulled = false;
    _d.position.set(0, -50, 0); _d.updateMatrix();
    for (let i = 0; i < MAX_TRACKS; i++) this.tracks.setMatrixAt(i, _d.matrix);
    scene.add(this.tracks);
    this.tHead = 0;
    this._last = new Map(); // emitter id -> {x, z}

    // ---- powder puffs ----
    this.puffMat = new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0.6, depthWrite: false });
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 1), this.puffMat, MAX_PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.count = 0;
    scene.add(this.puffs);
    this.pp = Array.from({ length: MAX_PUFFS }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0.3 }));
    this.pHead = 0;
    this._acc = new Map();
    this.time = 0;
  }

  _addTrack(x, z, y, yaw) {
    _d.position.set(x, this.surfaceY(x, z, y) + 0.045, z);
    _d.rotation.set(0, yaw, 0);
    _d.scale.set(1, 1, 1);
    _d.updateMatrix();
    this.tracks.setMatrixAt(this.tHead, _d.matrix);
    this.tHead = (this.tHead + 1) % MAX_TRACKS;
    this.tracks.instanceMatrix.needsUpdate = true;
  }

  // emitters: [{id,x,y,z,yaw,speed,type}]
  update(dt, playerPos, emitters, raining = 0) {
    this.time += dt;
    const target = snowZone(playerPos.x, playerPos.z);
    this.k += (target - this.k) * Math.min(1, dt * 0.8);
    const k = this.k;

    // ---- snowfall ----
    const on = k > 0.03;
    this.flakes.visible = on;
    if (on) {
      this.flakeMat.opacity = Math.min(0.9, k * 1.1);
      const arr = this.flakes.geometry.attributes.position.array;
      const ox = playerPos.x - BOX / 2, oz = playerPos.z - BOX / 2, oy = playerPos.y - 6;
      const n = Math.floor(FLAKES * Math.min(1, 0.25 + k));
      const t = this.time;
      for (let i = 0; i < FLAKES; i++) {
        const i3 = i * 3;
        if (i >= n) { arr[i3 + 1] = -9999; continue; }
        let y = this.fx[i3 + 1] - this.fv[i3] * dt;
        if (y < 0) y += TOP;
        this.fx[i3 + 1] = y;
        const ph = this.fv[i3 + 1], sw = this.fv[i3 + 2];
        // flakes live in world space (so they stream past a moving player) and wrap around the box
        const x = (this.fx[i3] += (Math.sin(t * 0.9 + ph) * sw + 0.45) * dt);
        const z = (this.fx[i3 + 2] += Math.cos(t * 0.7 + ph) * sw * dt);
        arr[i3] = ox + (((x - ox) % BOX) + BOX) % BOX;
        arr[i3 + 1] = oy + y;
        arr[i3 + 2] = oz + (((z - oz) % BOX) + BOX) % BOX;
      }
      this.flakes.geometry.attributes.position.needsUpdate = true;
    }

    // ---- tyre tracks + powder ----
    for (const e of emitters) {
      const sz = snowZone(e.x, e.z);
      if (sz < 0.25) continue;
      const sp = Math.abs(e.speed);
      const id = e.id ?? 'p';
      const fwx = -Math.sin(e.yaw), fwz = -Math.cos(e.yaw);
      const rx = -fwz, rz = fwx;
      const rear = e.type === 'bike' ? 0.95 : e.type === 'truck' ? 2.4 : 1.4;
      const half = e.type === 'bike' ? 0.0 : e.type === 'truck' ? 1.1 : 0.9;
      // tracks on the open snow (roads are ploughed: no tracks there)
      const last = this._last.get(id);
      if (sp > 0.8 && !e.onRoad) {
        if (!last || Math.hypot(e.x - last.x, e.z - last.z) > 1.0) {
          const sides = half === 0 ? [0] : [-1, 1];
          for (const s of sides) this._addTrack(e.x - fwx * rear + rx * half * s, e.z - fwz * rear + rz * half * s, e.y, e.yaw);
          this._last.set(id, { x: e.x, z: e.z });
        }
      }
      // powder spray
      if (sp > 4) {
        let acc = (this._acc.get(id) || 0) + dt * Math.min(36, sp * 1.5) * sz * (e.onRoad ? 0.35 : 1);
        while (acc >= 1) {
          acc -= 1;
          const side = half === 0 ? 0 : (Math.random() < 0.5 ? -1 : 1);
          const px = e.x - fwx * rear + rx * half * side;
          const pz = e.z - fwz * rear + rz * half * side;
          const d = this.pp[this.pHead];
          this.pHead = (this.pHead + 1) % MAX_PUFFS;
          d.max = d.life = 0.7 + Math.random() * 0.6;
          d.x = px; d.y = e.y + 0.2; d.z = pz;
          const back = sp * (0.08 + Math.random() * 0.1);
          d.vx = -fwx * back + rx * side * (0.6 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4;
          d.vz = -fwz * back + rz * side * (0.6 + Math.random() * 1.6) + (Math.random() - 0.5) * 1.4;
          d.vy = 1.0 + Math.random() * 1.6 + sp * 0.04;
          d.s = 0.25 + Math.random() * 0.3;
        }
        this._acc.set(id, acc);
      }
    }
    if (this._acc.size > 80) this._acc.clear();
    if (this._last.size > 80) this._last.clear();

    let c = 0;
    for (let i = 0; i < MAX_PUFFS; i++) {
      const d = this.pp[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      d.vy -= 2.2 * dt;
      d.vx *= 1 - dt * 1.2; d.vz *= 1 - dt * 1.2;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      const a = Math.max(0, d.life / d.max);
      _d.position.set(d.x, d.y, d.z);
      _d.rotation.set(0, 0, 0);
      _d.scale.setScalar(d.s * (1.6 - a) * (0.4 + a));
      _d.updateMatrix();
      this.puffs.setMatrixAt(c++, _d.matrix);
    }
    this.puffs.count = c;
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  destroy() {
    this.scene.remove(this.flakes, this.tracks, this.puffs);
    this.flakes.geometry.dispose(); this.flakeMat.map.dispose(); this.flakeMat.dispose();
    this.tracks.geometry.dispose(); this.trackMat.dispose(); this.tracks.dispose();
    this.puffs.geometry.dispose(); this.puffMat.dispose(); this.puffs.dispose();
  }
}
