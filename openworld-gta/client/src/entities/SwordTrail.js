import * as THREE from "three";

// Ribbon swept by the outer half of a blade. Additive, gone in ~0.2 s; the arc between two frames is
// rounded (Catmull-Rom), so a fast cut does not leave a fan of straight pieces.
const S = 16, SUB = 4, N = (S - 1) * SUB + 1, LIFE = 0.2, FROM = 0.5;
const cr = (a, b, c, d, u) => b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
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
    const A = this.samples;
    for (const s of A) s.age += dt;
    if (emit && base && tip) {
      const s = A.length >= S ? A.pop() : {};
      s.bx = base.x + (tip.x - base.x) * FROM; s.by = base.y + (tip.y - base.y) * FROM; s.bz = base.z + (tip.z - base.z) * FROM;
      s.tx = tip.x; s.ty = tip.y; s.tz = tip.z; s.age = 0;
      A.unshift(s);
    }
    while (A.length && A[A.length - 1].age > LIFE) A.pop();
    if (A.length < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const pos = this.geo.attributes.position.array;
    const col = this.geo.attributes.color.array;
    const n = A.length, R = this.color.r, G = this.color.g, B = this.color.b;
    for (let i = 0; i < N; i++) {
      const f0 = Math.min(i / SUB, n - 1), k = Math.min(n - 2, Math.floor(f0)), u = f0 - k;
      const a = A[Math.max(0, k - 1)], b = A[k], c = A[k + 1], d = A[Math.min(n - 1, k + 2)], o = i * 6;
      pos[o] = cr(a.bx, b.bx, c.bx, d.bx, u); pos[o + 1] = cr(a.by, b.by, c.by, d.by, u); pos[o + 2] = cr(a.bz, b.bz, c.bz, d.bz, u);
      pos[o + 3] = cr(a.tx, b.tx, c.tx, d.tx, u); pos[o + 4] = cr(a.ty, b.ty, c.ty, d.ty, u); pos[o + 5] = cr(a.tz, b.tz, c.tz, d.tz, u);
      const f = Math.max(0, 1 - (b.age + (c.age - b.age) * u) / LIFE), g = f * f * 0.55;
      col[o] = col[o + 1] = col[o + 2] = 0; // fades out towards the hand
      col[o + 3] = R * g; col[o + 4] = G * g; col[o + 5] = B * g;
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
