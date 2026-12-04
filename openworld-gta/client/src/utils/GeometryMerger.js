import * as THREE from 'three';

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();

export function mergeColoredParts(parts) {
  const baked = [];
  let totalVerts = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const src = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();

    _pos.set(p.pos?.[0] || 0, p.pos?.[1] || 0, p.pos?.[2] || 0);
    _euler.set(p.rot?.[0] || 0, p.rot?.[1] || 0, p.rot?.[2] || 0);
    _quat.setFromEuler(_euler);
    _scale.set(p.scale?.[0] ?? 1, p.scale?.[1] ?? 1, p.scale?.[2] ?? 1);
    _mat.compose(_pos, _quat, _scale);

    src.applyMatrix4(_mat);
    const posAttr = src.attributes.position;
    const normAttr = src.attributes.normal;
    const uvAttr = src.attributes.uv;
    totalVerts += posAttr.count;
    baked.push({ src, posAttr, normAttr, uvAttr, count: posAttr.count, color: p.color });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let vOffset = 0;
  for (let i = 0; i < baked.length; i++) {
    const b = baked[i];
    positions.set(b.posAttr.array, vOffset * 3);
    if (b.normAttr) normals.set(b.normAttr.array, vOffset * 3);
    if (b.uvAttr) uvs.set(b.uvAttr.array, vOffset * 2);

    _color.setHex(b.color);
    for (let v = 0; v < b.count; v++) {
      const idx = (vOffset + v) * 3;
      colors[idx] = _color.r;
      colors[idx + 1] = _color.g;
      colors[idx + 2] = _color.b;
    }
    vOffset += b.count;
    b.src.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  return merged;
}