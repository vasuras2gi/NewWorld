import * as THREE from "three";
import { getRiverSamples, getTerrainHeight, RIVER_WATER_Y, LAKES } from "./Terrain";

// Animated river + canal + lake surfaces (3 draw calls total, no per-frame geometry work).
export class WaterSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();

    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d");
    g.fillStyle = "#2f86b8";
    g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) {
      g.strokeStyle = i % 2 ? "rgba(255,255,255,0.22)" : "rgba(10,60,100,0.22)";
      g.lineWidth = 1 + (i % 3);
      const x = (i * 37) % 128;
      const y = (i * 71) % 128;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 14, y + 5, x + 28, y);
      g.stroke();
    }
    this.tex = new THREE.CanvasTexture(c);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.colorSpace = THREE.SRGBColorSpace;

    this.mat = new THREE.MeshStandardMaterial({
      map: this.tex,
      color: 0xbfe6ff,
      transparent: true,
      opacity: 0.86,
      roughness: 0.12,
      metalness: 0.25,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const s = getRiverSamples(12);
    this.group.add(this.ribbon(s.r1, "x"));
    this.group.add(this.ribbon(s.r2, "z"));

    for (let i = 0; i < LAKES.length; i++) {
      const L = LAKES[i];
      const geo = new THREE.CircleGeometry(L.r * 0.97, 40);
      geo.rotateX(-Math.PI / 2);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 18, uv.getY(k) * 18);
      const m = new THREE.Mesh(geo, this.mat);
      m.position.set(L.x, L.level, L.z);
      m.frustumCulled = true;
      this.group.add(m);
    }
    this.scene.add(this.group);
  }

  ribbon(samples, axis) {
    const pos = [];
    const uv = [];
    const idx = [];
    let acc = 0;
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
      if (i > 0) acc += Math.hypot(p.x - prev.x, p.z - prev.z);
      pos.push(p.x - nx * w, RIVER_WATER_Y, p.z - nz * w, p.x + nx * w, RIVER_WATER_Y, p.z + nz * w);
      uv.push(0, acc / 14, 2, acc / 14);
      if (i < samples.length - 1) {
        const b = i * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    void axis;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, this.mat);
  }

  update(delta) {
    this.tex.offset.y -= delta * 0.09;
    this.tex.offset.x += delta * 0.012;
  }

  destroy() {
    this.scene.remove(this.group);
    this.group.traverse((o) => o.geometry?.dispose());
    this.mat.dispose();
    this.tex.dispose();
  }
}

export const sampleTerrain = getTerrainHeight;
