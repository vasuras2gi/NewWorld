import * as THREE from 'three';

export class SkidMarkManager {
  constructor(scene, maxMarks = 200) {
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

  addMark(x, z, heading) {
    this.dummy.position.set(x, 0.03, z);
    this.dummy.rotation.set(0, heading, 0);
    this.dummy.updateMatrix();

    this.mesh.setMatrixAt(this.index, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.index = (this.index + 1) % this.maxMarks;
  }

  update(car) {
    if (!car.isDrifting) return;
    const cos = Math.cos(car.heading);
    const sin = Math.sin(car.heading);
    const px = car.mesh.position.x;
    const pz = car.mesh.position.z;

    // Rear left & rear right wheel world positions
    this.addMark(px - cos * 1.05 + sin * 1.35, pz + sin * 1.05 + cos * 1.35, car.heading);
    this.addMark(px + cos * 1.05 + sin * 1.35, pz - sin * 1.05 + cos * 1.35, car.heading);
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}