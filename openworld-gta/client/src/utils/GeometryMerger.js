import * as THREE from 'three';
import { indexArray, packNormals } from './PackGeo';

const _mat = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

// Bakes every part straight into the output arrays (no per-part geometry clones / toNonIndexed),
// which keeps chunk streaming cheap: the old version allocated 3 temp geometries per part.
// arch: for the wall shader (ArchWeathering). Only pieces the size of a wall can have crumbled plaster or blocks: shutters,
// doors, signs and posts get 2 added to their red (3rd state +4: 'plain', sheet metal and glass, no masonry at all).
const _size = new THREE.Vector3();
function wallCode(p, arch) {
  if (arch === 'plain') return 4;
  const g = p.geo;
  if (g.attributes.position.count > 36) return 2; // only plain boxes are walls, not tree crowns, domes or rocks
  if (!g.boundingBox) g.computeBoundingBox();
  g.boundingBox.getSize(_size);
  const x = _size.x * Math.abs(p.scale?.[0] ?? 1), y = _size.y * Math.abs(p.scale?.[1] ?? 1), z = _size.z * Math.abs(p.scale?.[2] ?? 1);
  return y >= 1.9 && Math.max(x, z) >= 2.2 && Math.min(x, z) >= 0.14 ? 0 : 2;
}

export function mergeColoredParts(parts, arch = null) {
  let totalVerts = 0, totalIdx = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const index = indexArray(totalIdx, totalVerts);

  let o = 0, io = 0; // output vertex / index cursor
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;
    const pa = g.attributes.position.array;
    const na = g.attributes.normal ? g.attributes.normal.array : null;
    const ua = g.attributes.uv ? g.attributes.uv.array : null;
    const idx = g.index ? g.index.array : null;
    const count = g.attributes.position.count, ni = idx ? idx.length : count;
    for (let v = 0; v < ni; v++) index[io++] = o + (idx ? idx[v] : v);

    _pos.set(p.pos?.[0] || 0, p.pos?.[1] || 0, p.pos?.[2] || 0);
    _euler.set(p.rot?.[0] || 0, p.rot?.[1] || 0, p.rot?.[2] || 0);
    _quat.setFromEuler(_euler);
    _scale.set(p.scale?.[0] ?? 1, p.scale?.[1] ?? 1, p.scale?.[2] ?? 1);
    _mat.compose(_pos, _quat, _scale);
    _nm.getNormalMatrix(_mat);
    const m = _mat.elements, n = _nm.elements;
    _color.setHex(p.color);
    const cr = _color.r + (arch ? wallCode(p, arch) : 0), cg = _color.g, cb = _color.b;

    for (let v = 0; v < count; v++) {
      const s3 = v * 3, o3 = (o + v) * 3;
      const x = pa[s3], y = pa[s3 + 1], z = pa[s3 + 2];
      const w = 1 / (m[3] * x + m[7] * y + m[11] * z + m[15]);
      positions[o3] = (m[0] * x + m[4] * y + m[8] * z + m[12]) * w;
      positions[o3 + 1] = (m[1] * x + m[5] * y + m[9] * z + m[13]) * w;
      positions[o3 + 2] = (m[2] * x + m[6] * y + m[10] * z + m[14]) * w;
      if (na) {
        const nx = na[s3], ny = na[s3 + 1], nz = na[s3 + 2];
        let tx = n[0] * nx + n[3] * ny + n[6] * nz;
        let ty = n[1] * nx + n[4] * ny + n[7] * nz;
        let tz = n[2] * nx + n[5] * ny + n[8] * nz;
        const l = Math.hypot(tx, ty, tz) || 1;
        normals[o3] = tx / l; normals[o3 + 1] = ty / l; normals[o3 + 2] = tz / l;
      }
      if (ua) { uvs[(o + v) * 2] = ua[v * 2]; uvs[(o + v) * 2 + 1] = ua[v * 2 + 1]; }
      colors[o3] = cr; colors[o3 + 1] = cg; colors[o3 + 2] = cb;
    }
    o += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', packNormals(normals));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.computeBoundingSphere();
  return merged;
}
