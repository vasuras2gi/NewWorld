import { lampsOffByDay } from '../engine/GfxShared';
import * as THREE from 'three';

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

export class CityDetailBuilder {
  static geos = null;
  static matteMat = null;
  static glowMat = null;

  static init() {
    if (this.geos) return;
    this.geos = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 7),
      cone: new THREE.ConeGeometry(0.5, 1, 6),
      ico: new THREE.IcosahedronGeometry(0.5, 0),
    };
    this.matteMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.82,
      metalness: 0.14,
    });
    this.glowMat = lampsOffByDay(new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    }));
  }

  static mergeList(parts, material) {
    if (!parts || parts.length === 0) return null;
    let totalVerts = 0;
    for (let i = 0; i < parts.length; i++) {
      const g = parts[i].geo;
      totalVerts += g.index ? g.index.count : g.attributes.position.count;
    }
    const outPos = new Float32Array(totalVerts * 3);
    const outCol = new Float32Array(totalVerts * 3);
    let off = 0;

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      const g = p.geo;
      const pAttr = g.attributes.position;
      const idx = g.index;
      const count = idx ? idx.count : pAttr.count;

      _pos.set(p.pos[0], p.pos[1], p.pos[2]);
      _e.set(p.rot ? p.rot[0] : 0, p.rot ? p.rot[1] : 0, p.rot ? p.rot[2] : 0, 'XYZ');
      _q.setFromEuler(_e);
      _scl.set(p.scale[0], p.scale[1], p.scale[2]);
      _m4.compose(_pos, _q, _scl);
      _col.setHex(p.color ?? 0xffffff);

      for (let k = 0; k < count; k++) {
        const vi = idx ? idx.getX(k) : k;
        const o3 = (off + k) * 3;
        _v.fromBufferAttribute(pAttr, vi).applyMatrix4(_m4);
        outPos[o3] = _v.x;
        outPos[o3 + 1] = _v.y;
        outPos[o3 + 2] = _v.z;
        outCol[o3] = _col.r;
        outCol[o3 + 1] = _col.g;
        outCol[o3 + 2] = _col.b;
      }
      off += count;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return new THREE.Mesh(geo, material);
  }

  // Appends 3D Entrance Gate, Canopy, Storefront Windows, Cornice, Balconies & Rooftop Details!
  static appendBuildingDetails(matteParts, glowParts, {
    x, y, z, w, h, d, seed = 0, facingSide = 0,
  }) {
    this.init();
    const g = this.geos;
    const concrete = 0x334155;
    const darkMetal = 0x141820;
    const glassDoor = 0x162942;
    const awningColors = [0xb91c1c, 0x0f766e, 0x1d4ed8, 0xd97706, 0x6d28d9];
    const signColors = [0x38bdf8, 0xfbbf24, 0xf43f5e, 0x34d399, 0xa855f7];
    const awningCol = awningColors[seed % awningColors.length];
    const signCol = signColors[(seed * 3) % signColors.length];

    // 1. Ground-Floor Stone Plinth / Base Trim around Building
    matteParts.push({
      geo: g.box, color: 0x1e2530,
      pos: [x, y + 0.35, z], scale: [w + 0.35, 0.70, d + 0.35],
    });

    // 2. 3D BUILDING ENTRANCE GATE / GLASS LOBBY PORTAL (Faces nearest street!)
    // facingSide: 0 = +Z, 1 = -Z, 2 = +X, 3 = -X
    const isZFace = facingSide === 0 || facingSide === 1;
    const dir = facingSide === 0 || facingSide === 2 ? 1 : -1;
    const faceSpan = isZFace ? w : d;
    const halfDepth = (isZFace ? d : w) * 0.5;
    const gateW = Math.min(3.8, Math.max(2.4, faceSpan * 0.32));
    const gateH = 3.2;

    const addLocal = (targetList, geo, color, lx, ly, lz, sx, sy, sz, rx = 0) => {
      if (isZFace) {
        targetList.push({
          geo, color,
          pos: [x + lx, y + ly, z + dir * (halfDepth + lz)],
          rot: [dir * rx, 0, 0],
          scale: [sx, sy, sz],
        });
      } else {
        targetList.push({
          geo, color,
          pos: [x + dir * (halfDepth + lz), y + ly, z + lx],
          rot: [0, 0, -dir * rx],
          scale: [sz, sy, sx],
        });
      }
    };

    // Entry Step & Door Frame Pillars
    addLocal(matteParts, g.box, 0x475569, 0, 0.14, 0.45, gateW + 1.1, 0.28, 0.95);
    addLocal(matteParts, g.box, darkMetal, -gateW * 0.5 - 0.16, gateH * 0.5, 0.18, 0.32, gateH, 0.42);
    addLocal(matteParts, g.box, darkMetal,  gateW * 0.5 + 0.16, gateH * 0.5, 0.18, 0.32, gateH, 0.42);
    // Double Glass Doors + Center Mullion + Chrome Handles
    addLocal(matteParts, g.box, glassDoor, 0, gateH * 0.48, 0.08, gateW, gateH - 0.2, 0.16);
    addLocal(matteParts, g.box, darkMetal, 0, gateH * 0.48, 0.16, 0.10, gateH - 0.2, 0.08);
    addLocal(matteParts, g.box, 0xe2e8f0, -0.18, 1.35, 0.22, 0.06, 0.52, 0.06);
    addLocal(matteParts, g.box, 0xe2e8f0,  0.18, 1.35, 0.22, 0.06, 0.52, 0.06);
    // Warm Lit Lobby Glow Strip & Projecting Entrance Canopy / Awning
    addLocal(glowParts, g.box, 0xfef3c7, 0, gateH - 0.22, 0.18, gateW - 0.2, 0.34, 0.06);
    addLocal(matteParts, g.box, awningCol, 0, gateH + 0.15, 0.72, gateW + 1.2, 0.24, 1.45, 0.14);
    // Illuminated Neon Storefront / Office Signboard Above Gate
    addLocal(matteParts, g.box, darkMetal, 0, gateH + 0.85, 0.20, gateW + 0.8, 0.68, 0.22);
    addLocal(glowParts, g.box, signCol, 0, gateH + 0.85, 0.33, gateW + 0.4, 0.42, 0.05);

    // Flanking Ground-Floor Storefront Display Windows
    if (faceSpan > 9.5) {
      const winOff = gateW * 0.5 + 1.9;
      [-winOff, winOff].forEach((wx) => {
        addLocal(matteParts, g.box, darkMetal, wx, 1.75, 0.10, 2.3, 2.2, 0.16);
        addLocal(glowParts, g.box, 0x38557a, wx, 1.75, 0.18, 2.0, 1.9, 0.04);
        addLocal(matteParts, g.box, awningCol, wx, 3.05, 0.45, 2.4, 0.18, 0.85, 0.25);
      });
    }

    // 3. Upper Architectural Cornice Ledge & Parapet Roof Rim (Breaks the flat box top!)
    matteParts.push(
      { geo: g.box, color: concrete, pos: [x, y + h + 0.18, z], scale: [w + 0.55, 0.42, d + 0.55] },
      { geo: g.box, color: 0x1e293b, pos: [x, y + h + 0.62, z - d * 0.5 + 0.18], scale: [w + 0.2, 0.58, 0.36] },
      { geo: g.box, color: 0x1e293b, pos: [x, y + h + 0.62, z + d * 0.5 - 0.18], scale: [w + 0.2, 0.58, 0.36] },
      { geo: g.box, color: 0x1e293b, pos: [x - w * 0.5 + 0.18, y + h + 0.62, z], scale: [0.36, 0.58, d - 0.5] },
      { geo: g.box, color: 0x1e293b, pos: [x + w * 0.5 - 0.18, y + h + 0.62, z], scale: [0.36, 0.58, d - 0.5] }
    );

    // 4. Mid-Building Balconies / AC Units on Street Facade
    if (h >= 12) {
      const levels = Math.min(3, Math.floor((h - 6) / 5));
      for (let lv = 1; lv <= levels; lv++) {
        const by = 4.6 + lv * 4.2;
        if (by > h - 2.5) break;
        addLocal(matteParts, g.box, 0x475569, 0, by, 0.42, Math.min(4.2, faceSpan * 0.42), 0.18, 0.85);
        addLocal(matteParts, g.box, darkMetal, 0, by + 0.45, 0.80, Math.min(4.2, faceSpan * 0.42), 0.72, 0.08);
      }
    }

    // 5. Rooftop Mechanical Details (Stairwell Penthouse + HVAC Units + Water Tank / Antenna)
    const roofY = y + h + 0.38;
    matteParts.push(
      // Stairwell access penthouse
      { geo: g.box, color: 0x475569, pos: [x - w * 0.18, roofY + 1.15, z - d * 0.15], scale: [Math.min(3.4, w * 0.35), 2.3, Math.min(3.0, d * 0.35)] },
      // Twin HVAC AC units
      { geo: g.box, color: 0x64748b, pos: [x + w * 0.20, roofY + 0.55, z + d * 0.18], scale: [1.7, 1.1, 1.3] },
      { geo: g.box, color: darkMetal, pos: [x + w * 0.20, roofY + 1.12, z + d * 0.18], scale: [1.1, 0.08, 0.9] }
    );

    if (seed % 2 === 0 && h > 16) {
      // Tall Communications Mast + Red Aviation Blinker Beacon
      matteParts.push({ geo: g.cyl, color: 0x94a3b8, pos: [x - w * 0.18, roofY + 4.4, z - d * 0.15], scale: [0.16, 4.6, 0.16] });
      glowParts.push({ geo: g.ico, color: 0xef4444, pos: [x - w * 0.18, roofY + 6.8, z - d * 0.15], scale: [0.36, 0.36, 0.36] });
    } else if (w > 8 && d > 8) {
      // Classic Rooftop Wooden Water Tower on Legs
      const tx = x + w * 0.18;
      const tz = z - d * 0.18;
      matteParts.push(
        { geo: g.cyl, color: 0x78543a, pos: [tx, roofY + 2.3, tz], scale: [2.0, 2.0, 2.0] },
        { geo: g.cone, color: 0x334155, pos: [tx, roofY + 3.7, tz], scale: [2.25, 0.9, 2.25] },
        { geo: g.box, color: darkMetal, pos: [tx - 0.65, roofY + 0.65, tz - 0.65], scale: [0.16, 1.3, 0.16] },
        { geo: g.box, color: darkMetal, pos: [tx + 0.65, roofY + 0.65, tz + 0.65], scale: [0.16, 1.3, 0.16] },
        { geo: g.box, color: darkMetal, pos: [tx - 0.65, roofY + 0.65, tz + 0.65], scale: [0.16, 1.3, 0.16] },
        { geo: g.box, color: darkMetal, pos: [tx + 0.65, roofY + 0.65, tz - 0.65], scale: [0.16, 1.3, 0.16] }
      );
    }
  }

  // Faceted Stylized Low-Poly Tree (Replaces plain green sphere trees!)
  static appendStylizedTree(matteParts, x, y, z, scale = 1.0, seed = 0) {
    this.init();
    const g = this.geos;
    const greens = [0x2d6a4f, 0x40916c, 0x52b788, 0x386641];
    const baseGreen = greens[seed % greens.length];
    const topGreen = greens[(seed + 1) % greens.length];

    matteParts.push(
      // Soil planter ring + tapered faceted trunk
      { geo: g.box, color: 0x334155, pos: [x, y + 0.10, z], scale: [1.55 * scale, 0.22, 1.55 * scale] },
      { geo: g.cyl, color: 0x5c3d2e, pos: [x, y + 1.45 * scale, z], scale: [0.36 * scale, 2.8 * scale, 0.36 * scale] },
      // 3 Layered Faceted Low-Poly Foliage Clusters (Quaternius tree silhouette!)
      { geo: g.ico, color: baseGreen, pos: [x - 0.35 * scale, y + 3.1 * scale, z + 0.25 * scale], scale: [2.2 * scale, 1.8 * scale, 2.2 * scale] },
      { geo: g.ico, color: topGreen,  pos: [x + 0.40 * scale, y + 3.4 * scale, z - 0.30 * scale], scale: [1.9 * scale, 1.7 * scale, 1.9 * scale] },
      { geo: g.ico, color: topGreen,  pos: [x, y + 4.25 * scale, z], scale: [1.65 * scale, 1.45 * scale, 1.65 * scale] }
    );
  }

  // City Street Furniture: Park Bench, Fire Hydrant, Trash Bin, Bus Stop Shelter
  static appendStreetProp(matteParts, glowParts, type, x, y, z, rotY = 0) {
    this.init();
    const g = this.geos;

    if (type === 'bench') {
      matteParts.push(
        { geo: g.box, color: 0x7c4a2d, pos: [x, y + 0.48, z], rot: [0, rotY, 0], scale: [1.65, 0.08, 0.48] },
        { geo: g.box, color: 0x6b3e26, pos: [x, y + 0.84, z], rot: [0, rotY, 0], scale: [1.65, 0.36, 0.08] },
        { geo: g.box, color: 0x1e293b, pos: [x, y + 0.24, z], rot: [0, rotY, 0], scale: [1.45, 0.46, 0.42] }
      );
    } else if (type === 'hydrant') {
      matteParts.push(
        { geo: g.cyl, color: 0xdc2626, pos: [x, y + 0.38, z], scale: [0.24, 0.72, 0.24] },
        { geo: g.cyl, color: 0xb91c1c, pos: [x, y + 0.78, z], scale: [0.30, 0.14, 0.30] },
        { geo: g.box, color: 0xe2e8f0, pos: [x, y + 0.54, z], rot: [0, rotY, 0], scale: [0.40, 0.12, 0.12] }
      );
    } else if (type === 'trashbin') {
      matteParts.push(
        { geo: g.cyl, color: 0x334155, pos: [x, y + 0.44, z], scale: [0.46, 0.86, 0.46] },
        { geo: g.cyl, color: 0x1e293b, pos: [x, y + 0.90, z], scale: [0.52, 0.10, 0.52] }
      );
    } else if (type === 'busstop') {
      matteParts.push(
        { geo: g.box, color: 0x1e293b, pos: [x, y + 2.45, z], rot: [0, rotY, 0], scale: [3.6, 0.14, 1.45] },
        { geo: g.box, color: 0x334155, pos: [x, y + 1.22, z], rot: [0, rotY, 0], scale: [3.3, 2.35, 0.10] },
        { geo: g.box, color: 0x7c4a2d, pos: [x, y + 0.50, z], rot: [0, rotY, 0], scale: [2.2, 0.10, 0.45] }
      );
      glowParts.push({
        geo: g.box, color: 0x38bdf8,
        pos: [x, y + 1.35, z], rot: [0, rotY, 0], scale: [1.1, 1.45, 0.14],
      });
    }
  }
}