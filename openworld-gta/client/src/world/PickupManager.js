import * as THREE from 'three';
import { WEAPON_DEFS, buildWeaponMesh } from '../entities/WeaponDefs';
import { getTerrainHeight } from './Terrain';

const RING_COLORS = {
  pistol: 0x38bdf8,
  shotgun: 0xf97316,
  rifle: 0x22c55e,
  smg: 0xfacc15,
  sniper: 0xa855f7,
  rpg: 0xef4444,
  flamethrower: 0xff5500,
};

export class PickupManager {
  constructor(scene) {
    this.scene = scene;
    this.pickups = [];
    this.time = 0;
    this.ringGeo = new THREE.RingGeometry(0.48, 0.51, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  spawn(pos, weaponId = 'pistol') {
    const def = WEAPON_DEFS[weaponId];
    if (!def || !def.isGun) return null;
    // bounded: every armed NPC kill drops a gun; unbounded they piled up forever (~10-30 draw calls each)
    while (this.pickups.length >= 16) this.collect(this.pickups[0]);

    const group = new THREE.Group();
    const gy = window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(pos.x, pos.z, pos.y ?? 0) : getTerrainHeight(pos.x, pos.z);
    group.position.set(pos.x, gy, pos.z);

    const { group: model } = buildWeaponMesh(weaponId);
    const scale = ['pistol', 'glock', 'smg', 'mauser', 'revolver'].includes(weaponId) ? 1.2 : 1.05;
    model.scale.setScalar(scale);
    model.rotation.z = Math.PI / 2;
    const bounds = new THREE.Box3().setFromObject(model);
    model.position.set(-(bounds.min.x + bounds.max.x)/2, 0.018 - bounds.min.y, -(bounds.min.z + bounds.max.z)/2);
    group.rotation.y = Math.random() * Math.PI * 2;
    group.add(model);

    const ringMat = new THREE.MeshBasicMaterial({
      color: RING_COLORS[weaponId] || 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.06;
    group.add(ring);

    this.scene.add(group);

    const entry = {
      weaponId,
      name: def.name,
      ammo: def.ammoPerPickup || 30,
      group,
      model,
      ring,
      ringMat,
      baseY: gy,
      phase: Math.random() * Math.PI * 2,
      age: 0,
    };
    this.pickups.push(entry);
    return entry;
  }

  findNearest(pos, maxDist = 2.6) {
    let best = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      const dx = p.group.position.x - pos.x;
      const dz = p.group.position.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq && Math.abs(pos.y - p.baseY) < 1.8) {
        bestSq = dSq;
        best = p;
      }
    }
    return best;
  }

  collect(pickup) {
    const idx = this.pickups.indexOf(pickup);
    if (idx === -1) return;
    this.scene.remove(pickup.group);
    pickup.ringMat.dispose();
    this.pickups.splice(idx, 1);
  }

  update(delta, pos, onFoot) {
    this.time += delta;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age = (p.age || 0) + delta;
      if (p.age > 60) { this.collect(p); continue; }
      const dSq = p.group.position.distanceToSquared(pos);
      p.group.visible = dSq < 55 * 55;
      p.ring.visible = onFoot && dSq < 14 * 14 && Math.abs(pos.y - p.baseY) < 1.8;
      if (p.ring.visible) {
        p.ringMat.opacity = (1 - dSq / 196) * (0.45 + Math.sin(this.time * 3 + p.phase) * 0.12);
      }
    }
  }

  destroy() {
    this.pickups.forEach((p) => {
      this.scene.remove(p.group);
      p.ringMat.dispose();
    });
    this.pickups = [];
    this.ringGeo.dispose();
  }
}
