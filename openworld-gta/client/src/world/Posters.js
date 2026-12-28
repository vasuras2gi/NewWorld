// ------------------------------------------------------------------------------------
//  The game's poster art on banners and hoardings. All twelve pictures live in one atlas (public/posters/atlas.webp,
//  3 x 4 cells of 16:9), so every chunk or room needs one mesh and they all share one material.
// ------------------------------------------------------------------------------------
import * as THREE from "three";

export const ART_COUNT = 12;
const COLS = 3, ROWS = 4, W = 682 * COLS, H = 384 * ROWS, CELL = 682 / 384;

let mat = null;
export function posterMaterial() {
  if (mat) return mat;
  const tex = new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL || "/"}posters/atlas.webp`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // lit like a hoarding with its own lamps: the pictures are dark and would vanish at night
  mat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3, roughness: 0.85, metalness: 0 });
  return mat;
}

// list: { x, y, z, ry, w, h, i } - centre of each picture, facing +z turned by ry; i picks the art
export function posterMesh(list) {
  const n = list.length, P = new Float32Array(n * 12), N = new Float32Array(n * 12), U = new Float32Array(n * 8), I = [];
  list.forEach(({ x, y, z, ry = 0, w, h, i }, k) => {
    const c = Math.cos(ry), s = Math.sin(ry), a = ((i % ART_COUNT) + ART_COUNT) % ART_COUNT;
    let u0 = ((a % COLS) * 682 + 1) / W, u1 = ((a % COLS) * 682 + 681) / W;
    let v1 = 1 - (Math.floor(a / COLS) * 384 + 1) / H, v0 = v1 - 382 / H;
    // a panel of another shape shows a cut of the picture; heads are high up, so most of the cut comes off the bottom
    const shape = w / h / CELL;
    if (shape > 1.02) { const cut = (v1 - v0) * (1 - 1 / shape); v1 -= cut * 0.3; v0 += cut * 0.7; }
    else if (shape < 0.98) { const cut = ((u1 - u0) * (1 - shape)) / 2; u0 += cut; u1 -= cut; }
    [[-1, -1, u0, v0], [1, -1, u1, v0], [1, 1, u1, v1], [-1, 1, u0, v1]].forEach(([sx, sy, u, v], j) => {
      const du = (sx * w) / 2;
      P.set([x + du * c, y + (sy * h) / 2, z - du * s], k * 12 + j * 3);
      N.set([s, 0, c], k * 12 + j * 3);
      U.set([u, v], k * 8 + j * 2);
    });
    const b = k * 4;
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(N, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(U, 2));
  geo.setIndex(I);
  const mesh = new THREE.Mesh(geo, posterMaterial());
  mesh.userData.disposeGeo = true; // freed with its chunk, and flattened with a building that collapses
  return mesh;
}
