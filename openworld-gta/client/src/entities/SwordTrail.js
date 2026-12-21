import * as THREE from "three";

// Ribbon trail swept by a blade (base + tip samples). Additive, fades in ~0.28s.
const N = 22;
export class SwordTrail {
  constructor(scene) {
    this.scene = scene;
    this.samples = []; // {bx,by,bz,tx,ty,tz,age}
    const pos = new Float32Array(N * 2 * 3);
    const col = new Float32Array(N * 2 * 3);
    const idx = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.geo = g;
    this.mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.color = new THREE.Color(0x9be7ff);
    scene.add(this.mesh);
  }

  setColor(hex) {
    this.color.set(hex);
  }

  // base/tip are world-space Vector3; emit=false lets the trail fade out
  update(dt, base, tip, emit) {
    for (const s of this.samples) s.age += dt;
    if (emit && base && tip) {
      this.samples.unshift({ bx: base.x, by: base.y, bz: base.z, tx: tip.x, ty: tip.y, tz: tip.z, age: 0 });
    }
    while (this.samples.length > N || (this.samples.length && this.samples[this.samples.length - 1].age > 0.3)) this.samples.pop();
    if (this.samples.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    const n = this.samples.length;
    for (let i = 0; i < N; i++) {
      const s = this.samples[Math.min(i, n - 1)];
      const f = i < n ? Math.max(0, 1 - s.age / 0.28) : 0;
      const o = i * 6;
      pos[o] = s.bx; pos[o + 1] = s.by; pos[o + 2] = s.bz;
      pos[o + 3] = s.tx; pos[o + 4] = s.ty; pos[o + 5] = s.tz;
      // base side dim, tip side bright
      col[o] = this.color.r * f * 0.15; col[o + 1] = this.color.g * f * 0.15; col[o + 2] = this.color.b * f * 0.15;
      col[o + 3] = this.color.r * f * 0.9; col[o + 4] = this.color.g * f * 0.9; col[o + 5] = this.color.b * f * 0.9;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }

  destroy() {
    this.scene.remove(this.mesh);
    this.geo.dispose();
    this.mat.dispose();
  }
}
