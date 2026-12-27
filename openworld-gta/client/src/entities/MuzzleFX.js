import * as THREE from "three";

// Shared muzzle-flash + smoke assets (procedural canvas textures, built once).
//  flash  : two crossed flame tongues along the barrel + a front-facing star burst, additive, no depth write
//  smoke  : soft irregular puff texture for the instanced smoke sprites in WeaponSystem

let _flashTex = null, _flashGeo = null, _puffTex = null;

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function flashTexture() {
  if (_flashTex) return _flashTex;
  const c = document.createElement("canvas");
  c.width = 256; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, 256, 128);
  g.globalCompositeOperation = "lighter";

  // left half: flame tongue, base at the bottom (muzzle), tip at the top (forward)
  g.save();
  g.translate(64, 112);
  g.scale(0.34, 1);
  let gr = g.createRadialGradient(0, 0, 0, 0, 0, 100);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.18, "rgba(255,236,170,0.95)");
  gr.addColorStop(0.5, "rgba(255,150,40,0.55)");
  gr.addColorStop(1, "rgba(255,90,0,0)");
  g.fillStyle = gr;
  g.beginPath(); g.arc(0, 0, 100, Math.PI, 0); g.fill(); // upper half only
  g.restore();
  // hot core near the base
  gr = g.createRadialGradient(64, 108, 0, 64, 108, 22);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(1, "rgba(255,200,100,0)");
  g.fillStyle = gr; g.fillRect(40, 84, 48, 44);

  // right half: star burst (8 uneven spikes + glow)
  const r = rng(7);
  g.save();
  g.translate(192, 64);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (r() - 0.5) * 0.25;
    const len = 34 + r() * 28 + (i % 2 === 0 ? 14 : 0);
    g.save();
    g.rotate(a);
    const sg = g.createLinearGradient(0, 0, len, 0);
    sg.addColorStop(0, "rgba(255,255,230,0.95)");
    sg.addColorStop(0.45, "rgba(255,170,60,0.6)");
    sg.addColorStop(1, "rgba(255,90,0,0)");
    g.fillStyle = sg;
    g.beginPath(); g.moveTo(0, -4.5); g.lineTo(len, 0); g.lineTo(0, 4.5); g.closePath(); g.fill();
    g.restore();
  }
  gr = g.createRadialGradient(0, 0, 0, 0, 0, 26);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,210,120,0.7)");
  gr.addColorStop(1, "rgba(255,120,20,0)");
  g.fillStyle = gr; g.fillRect(-30, -30, 60, 60);
  g.restore();

  _flashTex = new THREE.CanvasTexture(c);
  _flashTex.colorSpace = THREE.SRGBColorSpace;
  return _flashTex;
}

function planeUV(geo, u0, u1) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * (u1 - u0));
  return geo;
}

// barrel points -Z. total size ~0.3 m long when scale = 1
export function getFlashGeometry() {
  if (_flashGeo) return _flashGeo;
  const L = 0.3, W = 0.11;
  const mk = (rotZ) => {
    const p = planeUV(new THREE.PlaneGeometry(W, L), 0, 0.5);
    p.translate(0, L / 2 - 0.02, 0); // base slightly behind the muzzle
    p.rotateX(-Math.PI / 2);          // plane's +y (flame tip) -> -z (forward)
    if (rotZ) p.rotateZ(rotZ);
    return p;
  };
  const star = planeUV(new THREE.PlaneGeometry(0.2, 0.2 * 1), 0.5, 1);
  star.scale(1, 1, 1);
  star.translate(0, 0, -0.03);
  const parts = [mk(0), mk(Math.PI / 2), star];
  // merge manually (same attribute layout; avoids an import cycle on BufferGeometryUtils)
  let vCount = 0, iCount = 0;
  for (const p of parts) { vCount += p.attributes.position.count; iCount += p.index.count; }
  const pos = new Float32Array(vCount * 3), uvs = new Float32Array(vCount * 2), idx = new Uint16Array(iCount);
  let vo = 0, io = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, vo * 3);
    uvs.set(p.attributes.uv.array, vo * 2);
    for (let i = 0; i < p.index.count; i++) idx[io + i] = p.index.array[i] + vo;
    vo += p.attributes.position.count; io += p.index.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  _flashGeo = geo;
  return geo;
}

export function makeFlashMaterial(color = 0xffdd88) {
  return new THREE.MeshBasicMaterial({
    map: flashTexture(),
    color,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

// soft irregular smoke puff (white, alpha only matters)
export function getPuffTexture() {
  if (_puffTex) return _puffTex;
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.clearRect(0, 0, S, S);
  const r = rng(21);
  for (let i = 0; i < 16; i++) {
    const a = r() * Math.PI * 2, d = r() * 26;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, rad = 18 + r() * 22;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, "rgba(255,255,255,0.62)");
    gr.addColorStop(0.55, "rgba(255,255,255,0.26)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  // fade the whole thing to nothing at the edge so there is never a visible square / hard circle
  g.globalCompositeOperation = "destination-in";
  const m = g.createRadialGradient(S / 2, S / 2, S * 0.18, S / 2, S / 2, S / 2);
  m.addColorStop(0, "rgba(0,0,0,1)");
  m.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = m; g.fillRect(0, 0, S, S);
  _puffTex = new THREE.CanvasTexture(c);
  _puffTex.colorSpace = THREE.SRGBColorSpace;
  return _puffTex;
}

let _worldMat = null;
/** Flash for the gun of an NPC or officer: shared geometry and material, turned and sized a little differently every shot. */
export function worldFlash() {
  const m = new THREE.Mesh(getFlashGeometry(), _worldMat || (_worldMat = makeFlashMaterial(0xffdd88)));
  m.renderOrder = 6;
  m.scale.setScalar(0.8);
  m.onBeforeRender = () => { m.rotation.z = Math.random() * Math.PI; };
  return m;
}
