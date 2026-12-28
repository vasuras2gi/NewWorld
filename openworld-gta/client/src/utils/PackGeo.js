// =====================================================================================
//  PackGeo: the same shape in about half the memory.
//
//  Integrated graphics have very little memory of their own. Once the game (and whatever else is open) needs more, Windows
//  moves buffers in and out while we draw, and that is a freeze of up to a second. So corners that are exactly the same are
//  stored once (index), and normals take 4 bytes instead of 12.
// =====================================================================================
import * as THREE from "three";

export const indexArray = (count, verts) => (verts > 65535 ? new Uint32Array(count) : new Uint16Array(count));

/** Float normals (x y z x y z ...) as signed bytes. The 4th byte is padding: graphics cards read 4 at a time. */
export function packNormals(src) {
  const n = src.length / 3, out = new Int8Array(n * 4);
  for (let i = 0, a = 0, b = 0; i < n; i++, a += 3, b += 4) {
    out[b] = Math.round(src[a] * 127); out[b + 1] = Math.round(src[a + 1] * 127); out[b + 2] = Math.round(src[a + 2] * 127);
  }
  return new THREE.BufferAttribute(out, 4, true);
}

/** Merges corners that are the same in every attribute. smallNormals: also pack the normals (not for wide wet roads). */
export function weldGeometry(geo, smallNormals = true) {
  const src = geo.index ? geo.toNonIndexed() : geo, n = src.attributes.position.count;
  if (smallNormals && src.attributes.normal?.array instanceof Float32Array) src.setAttribute("normal", packNormals(src.attributes.normal.array));
  const names = Object.keys(src.attributes), words = [], own = [];
  for (const k of names) { // every attribute as 32-bit words
    const a = src.attributes[k], arr = a.array, w = (arr.BYTES_PER_ELEMENT * a.itemSize) / 4;
    if (w % 1 || a.isInterleavedBufferAttribute) return geo;
    words.push(new Int32Array(arr.buffer, arr.byteOffset, n * w)); own.push(w);
  }
  let size = 16; while (size < n * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1), first = new Int32Array(n), index = new Uint32Array(n);
  let m = 0;
  for (let i = 0; i < n; i++) {
    let h = 17;
    for (let k = 0; k < words.length; k++) for (let W = words[k], w = own[k], j = i * w, e = j + w; j < e; j++) h = Math.imul(h ^ W[j], 0x9e3779b1) ^ (h >>> 15);
    let s = (h ^ (h >>> 13)) & (size - 1);
    for (;;) {
      const c = table[s];
      if (c < 0) { table[s] = m; first[m] = i; index[i] = m++; break; }
      const f = first[c]; let same = true;
      for (let k = 0; same && k < words.length; k++) for (let W = words[k], w = own[k], j = 0; j < w; j++) if (W[f * w + j] !== W[i * w + j]) { same = false; break; }
      if (same) { index[i] = c; break; }
      s = (s + 1) & (size - 1);
    }
  }
  const out = new THREE.BufferGeometry();
  for (const k of names) {
    const a = src.attributes[k], z = a.itemSize, arr = new a.array.constructor(m * z);
    for (let i = 0; i < m; i++) for (let j = 0, f = first[i] * z; j < z; j++) arr[i * z + j] = a.array[f + j];
    out.setAttribute(k, new THREE.BufferAttribute(arr, z, a.normalized));
  }
  const ix = indexArray(n, m); ix.set(index);
  out.setIndex(new THREE.BufferAttribute(ix, 1));
  out.boundingSphere = geo.boundingSphere; out.boundingBox = geo.boundingBox;
  return out;
}
