import * as THREE from 'three';

export class SkidMarkManager {
  constructor(scene, maxMarks = 600) {
    this.scene = scene;
    this.maxMarks = maxMarks;
    this.index = 0;

    const geo = new THREE.PlaneGeometry(0.32, 0.9);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0d0d0d,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, maxMarks);
    this.mesh.frustumCulled = false;
    this.dummy = new THREE.Object3D();

    // Hide all initially underground
    this.dummy.position.set(0, -10, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < maxMarks; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.mesh);
  }

  // one strip of rubber from where the wheel was to where it is now, so the line has no gaps
  addMark(from, x, y, z) {
    const dx = x - from.x, dz = z - from.z, len = Math.hypot(dx, dz);
    this.dummy.position.set((x + from.x) / 2, (y + from.y) / 2, (z + from.z) / 2);
    this.dummy.rotation.set(Math.atan2(y - from.y, len), Math.atan2(-dx, -dz), 0, 'YXZ');
    this.dummy.scale.set(1, 1, len / 0.9 + 0.04);
    this.dummy.updateMatrix();

    this.mesh.setMatrixAt(this.index, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.index = (this.index + 1) % this.maxMarks;
  }

  update(car) {
    if (!car.isDrifting || car.bikeDown > 0) { this.last = null; return; }
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    const { x: px, y: py, z: pz } = car.mesh.position;
    const bike = car.isBike(), back = bike ? 0.7 : 1.35, half = bike ? 0 : 0.85;

    const now = (bike ? [0] : [-1, 1]).map((side) => ({ x: px + sin * back + cos * half * side, y: py + 0.03, z: pz + cos * back - sin * half * side }));
    if (!this.last || this.last.length !== now.length) { this.last = now; return; }
    const moved = Math.hypot(now[0].x - this.last[0].x, now[0].z - this.last[0].z);
    if (moved < 0.25) return; // lay the next strip once the wheel has gone somewhere
    if (moved < 4) now.forEach((w, i) => this.addMark(this.last[i], w.x, w.y, w.z)); // further than that it was put there, not driven
    this.last = now;
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}