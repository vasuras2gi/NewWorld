import * as THREE from 'three';
import { getTerrainHeight } from './Terrain';

function createAsphaltTexture(variant = 'avenue') {
  const isWide = variant === 'highway';
  const c = document.createElement('canvas');
  c.width = isWide ? 256 : 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  const W = c.width;

  ctx.fillStyle =
    variant === 'gully' ? '#2c313c' : variant === 'highway' ? '#1b1f27' : '#222730';
  ctx.fillRect(0, 0, W, 512);

  const grain = isWide ? 2000 : 1000;
  for (let i = 0; i < grain; i++) {
    const x = (i * 73) % W;
    const y = (i * 197) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.075)';
    ctx.fillRect(x, y, 2, 2);
  }

  if (variant === 'gully') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 8, 512);
    ctx.fillRect(W - 8, 0, 8, 512);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let y = 24; y < 512; y += 72) {
      ctx.fillRect(W * 0.5 - 1, y, 2, 22);
    }
  } else if (isWide) {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 6, 512);
    ctx.fillRect(W - 6, 0, 6, 512);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(9, 0, 3, 512);
    ctx.fillRect(W - 12, 0, 3, 512);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(W * 0.5 - 5, 0, 3, 512);
    ctx.fillRect(W * 0.5 + 2, 0, 3, 512);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    const lanes = [46, 84, 172, 210];
    for (let y = 16; y < 512; y += 64) {
      for (let i = 0; i < lanes.length; i++) {
        ctx.fillRect(lanes[i], y, 3, 28);
      }
    }
  } else {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 5, 512);
    ctx.fillRect(W - 5, 0, 5, 512);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(8, 0, 3, 512);
    ctx.fillRect(W - 11, 0, 3, 512);

    ctx.fillStyle = '#facc15';
    for (let y = 18; y < 512; y += 64) {
      ctx.fillRect(W * 0.5 - 2, y, 4, 28);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

function mergeFlatParts(parts, material) {
  if (!parts.length) return null;
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    total += g.index ? g.index.count : g.attributes.position.count;
  }

  const outPos = new Float32Array(total * 3);
  const outCol = new Float32Array(total * 3);
  let off = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;
    const pAttr = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : pAttr.count;

    _pos.set(p.pos[0], p.pos[1], p.pos[2]);
    _e.set(p.rot ? p.rot[0] : 0, p.rot ? p.rot[1] : 0, p.rot ? p.rot[2] : 0, 'YXZ');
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

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function buildRoundedRingStations(halfExtent = 340, cornerRadius = 85, stepDist = 6.0) {
  const R = cornerRadius;
  const H = halfExtent;
  const straightLen = 2 * (H - R);
  const arcLen = Math.PI * 0.5 * R;
  const totalPerimeter = 4 * straightLen + 4 * arcLen;
  const numSteps = Math.round(totalPerimeter / stepDist);

  const segs = [
    { type: 'line', len: straightLen, x0: -H + R, z0: -H, dx: 1, dz: 0 },
    { type: 'arc',  len: arcLen, cx: H - R, cz: -H + R, a0: -Math.PI * 0.5, a1: 0 },
    { type: 'line', len: straightLen, x0: H, z0: -H + R, dx: 0, dz: 1 },
    { type: 'arc',  len: arcLen, cx: H - R, cz: H - R, a0: 0, a1: Math.PI * 0.5 },
    { type: 'line', len: straightLen, x0: H - R, z0: H, dx: -1, dz: 0 },
    { type: 'arc',  len: arcLen, cx: -H + R, cz: H - R, a0: Math.PI * 0.5, a1: Math.PI },
    { type: 'line', len: straightLen, x0: -H, z0: H - R, dx: 0, dz: -1 },
    { type: 'arc',  len: arcLen, cx: -H + R, cz: -H + R, a0: Math.PI, a1: Math.PI * 1.5 },
  ];

  const pts = [];
  for (let i = 0; i <= numSteps; i++) {
    let d = (i / numSteps) * totalPerimeter;
    if (d >= totalPerimeter) d = 0;

    let acc = 0;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (d <= acc + seg.len || s === segs.length - 1) {
        const localD = Math.min(seg.len, Math.max(0, d - acc));
        const t = localD / seg.len;
        if (seg.type === 'line') {
          pts.push({
            x: seg.x0 + seg.dx * localD,
            z: seg.z0 + seg.dz * localD,
            tx: seg.dx,
            tz: seg.dz,
          });
        } else {
          const a = seg.a0 + (seg.a1 - seg.a0) * t;
          pts.push({
            x: seg.cx + Math.cos(a) * R,
            z: seg.cz + Math.sin(a) * R,
            tx: -Math.sin(a),
            tz: Math.cos(a),
          });
        }
        break;
      }
      acc += seg.len;
    }
  }
  return pts;
}

function buildStraightStations(x0, z0, x1, z1, stepDist = 6.0) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const steps = Math.max(2, Math.round(len / stepDist));
  const tx = dx / len;
  const tz = dz / len;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: x0 + dx * t, z: z0 + dz * t, tx, tz });
  }
  return pts;
}

function buildSplineStations(controlPtsXZ, samples = 100) {
  const pts3 = controlPtsXZ.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts3, false, 'catmullrom', 0.35);
  const sampled = curve.getSpacedPoints(samples);
  const count = sampled.length;
  const out = [];
  for (let i = 0; i < count; i++) {
    const curr = sampled[i];
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(count - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    out.push({ x: curr.x, z: curr.z, tx: tx / len, tz: tz / len });
  }
  return out;
}

export class RoadNetwork {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.routes = [];
    this.collisionSamples = [];
    this.roundabouts = [];

    this.cellSize = 20;
    this.deckGrid = new Map();
    this.wallGrid = new Map();
    this._checkedIds = new Set();
    this._nextColliderId = 1;

    this.structParts = [];
    this.glowParts = [];
    this.prims = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
    };

    this.highwayTex = createAsphaltTexture('highway');
    this.avenueTex = createAsphaltTexture('avenue');
    this.gullyTex = createAsphaltTexture('gully');

    this.highwayMat = new THREE.MeshStandardMaterial({
      map: this.highwayTex,
      roughness: 0.88,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.avenueMat = new THREE.MeshStandardMaterial({
      map: this.avenueTex,
      roughness: 0.90,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.gullyMat = new THREE.MeshStandardMaterial({
      map: this.gullyTex,
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.plazaMat = new THREE.MeshStandardMaterial({
      color: 0x20252e,
      roughness: 0.90,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x9aa5b4,
      flatShading: true,
      roughness: 0.90,
    });
    this.structMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.80,
      metalness: 0.16,
    });
    this.glowMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });

    this.buildMultiLevelPlannedCity();

    const structMesh = mergeFlatParts(this.structParts, this.structMat);
    if (structMesh) {
      structMesh.castShadow = true;
      structMesh.receiveShadow = true;
      this.group.add(structMesh);
    }
    const glowMesh = mergeFlatParts(this.glowParts, this.glowMat);
    if (glowMesh) {
      this.group.add(glowMesh);
    }

    this.structParts.length = 0;
    this.glowParts.length = 0;
    this.scene.add(this.group);
  }

  registerInGrid(grid, entry, cx, cz, radius) {
    const minX = Math.floor((cx - radius) / this.cellSize);
    const maxX = Math.floor((cx + radius) / this.cellSize);
    const minZ = Math.floor((cz - radius) / this.cellSize);
    const maxZ = Math.floor((cz + radius) / this.cellSize);
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        const k = `${gx},${gz}`;
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(entry);
      }
    }
  }

  addWallCollider(cx, cz, yaw, halfW, halfL, minY, maxY) {
    const entry = {
      id: this._nextColliderId++,
      cx,
      cz,
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      halfW,
      halfL,
      minY,
      maxY,
    };
    this.registerInGrid(this.wallGrid, entry, cx, cz, Math.hypot(halfW, halfL) + 2.5);
  }

  addDeckSegment(cx, cz, yaw, roadHalfW, totalHalfW, halfL, y0, y1) {
    const entry = {
      id: this._nextColliderId++,
      cx,
      cz,
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      roadHalfW,
      totalHalfW,
      halfL,
      y0,
      y1,
    };
    this.registerInGrid(this.deckGrid, entry, cx, cz, Math.hypot(totalHalfW, halfL) + 2.5);
  }

  isNearJunction(junctions, x, z, extra = 0) {
    if (!junctions || junctions.length === 0) return false;
    for (let i = 0; i < junctions.length; i++) {
      const j = junctions[i];
      const r = j.r + extra;
      const dx = x - j.x;
      const dz = z - j.z;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  addIntersectionPlaza(x, z, size = 16.5) {
    const y = getTerrainHeight(x, z) + 0.11;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.plazaMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.collisionSamples.push({ x, z, r: size * 0.62 + 1.5 });
  }

  buildMultiLevelPlannedCity() {
    const gridXs = [-240, -120, 0, 120, 240];
    const gridZs = [-120, 0, 120, 240];

    const junctions = [];
    for (let xi = 0; xi < gridXs.length; xi++) {
      for (let zi = 0; zi < gridZs.length; zi++) {
        const x = gridXs[xi];
        const z = gridZs[zi];
        junctions.push({ x, z, r: 12.5 });
        this.addIntersectionPlaza(x, z, 15.6);
      }
    }
    const ringJunctions = [
      { x: 0, z: 340, r: 24 },
      { x: 0, z: -340, r: 24 },
      { x: -340, z: 60, r: 24 },
      { x: 340, z: 60, r: 24 },
      { x: -240, z: 340, r: 24 },
      { x: 240, z: 340, r: 24 },
    ];
    ringJunctions.forEach((j) => junctions.push(j));

    // ==================== 1. OUTER 6-LANE COASTAL RING HIGHWAY (R = 340m) ====================
    this.buildRoadFromStations(buildRoundedRingStations(340, 85, 6.0), {
      name: 'coastal_ring_highway',
      width: 20.0,
      sidewalkW: 1.8,
      closed: true,
      hasDivider: true,
      hasSideWalls: false,
      variant: 'highway',
      junctions,
    });

    // ==================== 2. LEVEL-0 CITY GRID AVENUES (14m WIDE) ====================
    gridXs.forEach((x) => {
      const zEnd = x === 0 || x === -240 || x === 240 ? 340 : 240;
      this.buildRoadFromStations(buildStraightStations(x, -120, x, zEnd, 6.0), {
        name: `avenue_ns_${x}`,
        width: 14.0,
        sidewalkW: 1.8,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'avenue',
        junctions,
      });
    });

    gridZs.forEach((z) => {
      this.buildRoadFromStations(buildStraightStations(-240, z, 240, z, 6.0), {
        name: `avenue_ew_${z}`,
        width: 14.0,
        sidewalkW: 1.8,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'avenue',
        junctions,
      });
    });

    // ==================== 3. NEIGHBORHOOD GULLYS / ALLEYS (6.5m WIDE) ====================
    const gullyXs = [-180, -60, 60, 180];
    gullyXs.forEach((gx) => {
      this.buildRoadFromStations(buildStraightStations(gx, 7, gx, 113, 6.0), {
        name: `gully_n_${gx}`,
        width: 6.5,
        sidewalkW: 0.7,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'gully',
        junctions,
      });
      this.buildRoadFromStations(buildStraightStations(gx, 127, gx, 233, 6.0), {
        name: `gully_s_${gx}`,
        width: 6.5,
        sidewalkW: 0.7,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'gully',
        junctions,
      });
    });

    // ==================== 4A. LEVEL-1 ELEVATED EAST-WEST FLYOVER (+9.0m ALONG z = 60) ====================
    this.buildRoadFromStations(buildStraightStations(-336, 60, 336, 60, 6.0), {
      name: 'metro_elevated_flyover',
      width: 20.0,
      sidewalkW: 1.6,
      closed: false,
      elevPeak: 9.0,
      rampStart: 0.02,
      rampTop: 0.11,
      rampDownStart: 0.89,
      rampEnd: 0.98,
      hasDivider: true,
      hasSideWalls: true,
      isFlyover: true,
      variant: 'highway',
      junctions,
    });

    // ==================== 4B. LEVEL-2 NORTH-SOUTH EXPRESS OVERPASS (+14.5m ALONG x = 0) ====================
    // Crosses 5.5m ABOVE the E-W Flyover at (0, 60) -> True 3-Level AAA Stack Interchange!
    this.buildRoadFromStations(buildStraightStations(0, -110, 0, 336, 6.0), {
      name: 'ns_express_overpass_L2',
      width: 18.0,
      sidewalkW: 1.5,
      closed: false,
      elevPeak: 14.5,
      rampStart: 0.03,
      rampTop: 0.16,
      rampDownStart: 0.84,
      rampEnd: 0.97,
      hasDivider: true,
      hasSideWalls: true,
      isFlyover: true,
      variant: 'highway',
      junctions,
    });

    // ==================== 4C. OVERHEAD GREEN HIGHWAY SIGN GANTRIES ====================
    const addGantry = (gx, gz, yaw, spanW = 24, baseY = 0) => {
      const gBox = this.prims.box;
      const gCyl = this.prims.cyl;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const half = spanW * 0.5;
      this.structParts.push(
        { geo: gCyl, color: 0x64748b, pos: [gx - cos * half, baseY + 4.2, gz + sin * half], scale: [0.42, 8.4, 0.42] },
        { geo: gCyl, color: 0x64748b, pos: [gx + cos * half, baseY + 4.2, gz - sin * half], scale: [0.42, 8.4, 0.42] },
        { geo: gBox, color: 0x475569, pos: [gx, baseY + 8.1, gz], rot: [0, yaw, 0], scale: [spanW + 0.8, 0.55, 0.55] },
        { geo: gBox, color: 0x15803d, pos: [gx, baseY + 7.8, gz], rot: [0, yaw, 0], scale: [spanW * 0.46, 2.1, 0.22] }
      );
      this.glowParts.push(
        { geo: gBox, color: 0xf8fafc, pos: [gx, baseY + 8.15, gz], rot: [0, yaw, 0], scale: [spanW * 0.34, 0.26, 0.28] },
        { geo: gBox, color: 0xf8fafc, pos: [gx, baseY + 7.45, gz], rot: [0, yaw, 0], scale: [spanW * 0.24, 0.22, 0.28] },
        { geo: gBox, color: 0xfacc15, pos: [gx - cos * (half * 0.6), baseY + 6.9, gz + sin * (half * 0.6)], rot: [0, yaw, 0], scale: [0.6, 0.16, 0.35] },
        { geo: gBox, color: 0xfacc15, pos: [gx + cos * (half * 0.6), baseY + 6.9, gz - sin * (half * 0.6)], rot: [0, yaw, 0], scale: [0.6, 0.16, 0.35] }
      );
    };

    addGantry(-250, 60, Math.PI / 2, 24, 2.2);
    addGantry( 250, 60, Math.PI / 2, 24, 2.2);
    addGantry(   0, 290, 0,          22, 2.2);
    addGantry(   0, 340, 0,          24, 0.0);

    // ==================== 5. VINEWOOD HILLS SCENIC ROAD ====================
    this.buildRoadFromStations(
      buildSplineStations(
        [
          [   0, -122],
          [ -54, -168],
          [-112, -210],
          [ -34, -254],
          [  92, -284],
          [  40, -316],
          [   0, -340],
        ],
        120
      ),
      {
        name: 'vinewood_hill_road',
        width: 12.6,
        sidewalkW: 1.2,
        closed: false,
        hasDivider: false,
        hasSideWalls: true,
        variant: 'avenue',
        junctions,
      }
    );
  }

  buildRoadFromStations(
    rawPts,
    {
      width = 14.0,
      sidewalkW = 1.6,
      closed = false,
      elevPeak = 0,
      rampStart = 0.02,
      rampTop = 0.12,
      rampDownStart = 0.88,
      rampEnd = 0.98,
      hasDivider = false,
      hasSideWalls = false,
      isFlyover = false,
      variant = 'avenue',
      junctions = null,
      name = 'road',
    }
  ) {
    const count = rawPts.length;
    const halfW = width * 0.5;
    const totalHalfW = halfW + sidewalkW;

    const roadPos = [];
    const roadUv = [];
    const roadIdx = [];
    const walkPos = [];
    const walkIdx = [];

    const stations = [];
    let accDist = 0;

    for (let i = 0; i < count; i++) {
      const curr = rawPts[i];
      if (i > 0) {
        const prev = rawPts[i - 1];
        accDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
      }

      const utx = curr.tx;
      const utz = curr.tz;
      const nx = -utz;
      const nz = utx;

      const tNorm = i / Math.max(1, count - 1);
      let elev = 0;
      if (elevPeak > 0) {
        const up = smoothstep(rampStart, rampTop, tNorm);
        const down = 1 - smoothstep(rampDownStart, rampEnd, tNorm);
        elev = elevPeak * Math.min(up, down);
      }

      const lx = curr.x - nx * halfW;
      const lz = curr.z - nz * halfW;
      const rx = curr.x + nx * halfW;
      const rz = curr.z + nz * halfW;

      const hc = getTerrainHeight(curr.x, curr.z);
      const hl = getTerrainHeight(lx, lz);
      const hr = getTerrainHeight(rx, rz);

      let yL, yC, yR;
      if (isFlyover && elev > 0.12) {
        const deckY = hc + elev + 0.12;
        yL = deckY;
        yC = deckY;
        yR = deckY;
      } else {
        const lift = variant === 'gully' ? 0.06 : 0.08;
        yL = hl + lift;
        yC = hc + lift + 0.01;
        yR = hr + lift;
      }

      stations.push({
        x: curr.x,
        z: curr.z,
        yC,
        yL,
        yR,
        groundY: hc,
        elev,
        nx,
        nz,
        tx: utx,
        tz: utz,
        dist: accDist,
      });

      const vUv = accDist / (variant === 'highway' ? 18.0 : 14.0);
      roadPos.push(lx, yL, lz, curr.x, yC, curr.z, rx, yR, rz);
      roadUv.push(0, vUv, 0.5, vUv, 1, vUv);

      const olx = curr.x - nx * totalHalfW;
      const olz = curr.z - nz * totalHalfW;
      const orx = curr.x + nx * totalHalfW;
      const orz = curr.z + nz * totalHalfW;
      const fpLift = isFlyover ? 0.22 : 0.09;
      const yOL = isFlyover && elev > 0.12 ? yL + fpLift : getTerrainHeight(olx, olz) + fpLift + 0.03;
      const yOR = isFlyover && elev > 0.12 ? yR + fpLift : getTerrainHeight(orx, orz) + fpLift + 0.03;

      walkPos.push(
        lx, yL + fpLift, lz,   olx, yOL, olz,
        rx, yR + fpLift, rz,   orx, yOR, orz
      );

      if (i < count - 1) {
        const b = i * 3;
        roadIdx.push(
          b,     b + 1, b + 3,  b + 1, b + 4, b + 3,
          b + 1, b + 2, b + 4,  b + 2, b + 5, b + 4
        );

        const skipWalk =
          !isFlyover && this.isNearJunction(junctions, curr.x, curr.z, 2.0);
        if (!skipWalk) {
          const wb = i * 4;
          walkIdx.push(wb, wb + 4, wb + 1, wb + 1, wb + 4, wb + 5);
          walkIdx.push(wb + 2, wb + 3, wb + 6, wb + 3, wb + 7, wb + 6);
        }
      }

      // Tight sidewalk-hug exclusion so buildings sit right along sidewalks with zero empty gaps
      if (i % 2 === 0) {
        this.collisionSamples.push({
          x: curr.x,
          z: curr.z,
          r: totalHalfW + (variant === 'gully' ? 1.0 : 1.6),
        });
      }
    }

    let lastPillarDist = -999;
    let lastLampDist = -999;
    const gBox = this.prims.box;
    const gCyl = this.prims.cyl;

    for (let i = 0; i < count - 1; i++) {
      const s0 = stations[i];
      const s1 = stations[i + 1];
      const dx = s1.x - s0.x;
      const dz = s1.z - s0.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) continue;

      const mx = (s0.x + s1.x) * 0.5;
      const mz = (s0.z + s1.z) * 0.5;
      const my = (s0.yC + s1.yC) * 0.5;
      const mElev = (s0.elev + s1.elev) * 0.5;
      const mGround = (s0.groundY + s1.groundY) * 0.5;

      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(s1.yC - s0.yC, segLen);
      const nx = (s0.nx + s1.nx) * 0.5;
      const nz = (s0.nz + s1.nz) * 0.5;

      if (isFlyover) {
        this.addDeckSegment(mx, mz, yaw, halfW, totalHalfW, segLen * 0.55, s0.yC, s1.yC);
      }

      if (isFlyover && mElev > 0.12) {
        const deckSpanW = totalHalfW * 2 + 0.3;
        if (mElev < 3.6) {
          const embH = Math.max(0.4, my - mGround);
          this.structParts.push({
            geo: gBox,
            color: 0x64748b,
            pos: [mx, mGround + embH * 0.5 - 0.02, mz],
            rot: [0, yaw, 0],
            scale: [deckSpanW, embH, segLen + 0.32],
          });
        } else {
          this.structParts.push(
            {
              geo: gBox,
              color: 0x6b7280,
              pos: [mx, my - 0.46, mz],
              rot: [pitch, yaw, 0],
              scale: [deckSpanW, 0.88, segLen + 0.34],
            },
            {
              geo: gBox,
              color: 0x334155,
              pos: [mx, my - 1.10, mz],
              rot: [pitch, yaw, 0],
              scale: [width * 0.54, 0.50, segLen + 0.28],
            }
          );

          const nearCrossRoad =
            Math.abs(((mx % 60) + 60) % 60) < 12 ||
            Math.abs(((mx % 60) + 60) % 60 - 60) < 12 ||
            Math.abs(((mz % 60) + 60) % 60) < 12 ||
            Math.abs(((mz % 60) + 60) % 60 - 60) < 12;

          if (s0.dist - lastPillarDist >= 30 && !nearCrossRoad) {
            lastPillarDist = s0.dist;
            const pillarH = Math.max(1.2, my - 1.10 - mGround);
            this.structParts.push(
              { geo: gBox, color: 0x64748b, pos: [mx, mGround + pillarH * 0.5, mz], rot: [0, yaw, 0], scale: [1.9, pillarH, 1.9] },
              { geo: gBox, color: 0x475569, pos: [mx, my - 1.38, mz], rot: [0, yaw, 0], scale: [width * 0.80, 0.86, 2.0] },
              { geo: gBox, color: 0x334155, pos: [mx, mGround + 0.35, mz], rot: [0, yaw, 0], scale: [2.6, 0.70, 2.6] }
            );
            this.addWallCollider(mx, mz, yaw, 1.05, 1.05, mGround - 1.0, my - 1.2);
          }
        }
      }

      const nearJunction = !isFlyover && this.isNearJunction(junctions, mx, mz, 5.0);
      const nearOpenEnd = !closed && (i < 4 || i > count - 6);

      if (hasDivider && !nearJunction && !nearOpenEnd) {
        const divH = isFlyover ? 0.86 : 0.70;
        this.structParts.push(
          { geo: gBox, color: 0x94a3b8, pos: [mx, my + 0.20, mz], rot: [pitch, yaw, 0], scale: [0.80, 0.38, segLen + 0.14] },
          { geo: gBox, color: 0xcbd5e1, pos: [mx, my + divH * 0.54, mz], rot: [pitch, yaw, 0], scale: [0.44, divH * 0.80, segLen + 0.12] }
        );
        if (!isFlyover && i % 3 === 1) {
          this.structParts.push({
            geo: gBox,
            color: 0x2d6a4f,
            pos: [mx, my + divH + 0.14, mz],
            rot: [pitch, yaw, 0],
            scale: [0.48, 0.26, segLen * 0.88],
          });
        }
        this.addWallCollider(mx, mz, yaw, 0.44, segLen * 0.52, my - 0.4, my + 1.8);

        if (isFlyover && mElev > 1.8 && s0.dist - lastLampDist >= 28) {
          lastLampDist = s0.dist;
          this.structParts.push(
            { geo: gCyl, color: 0x1e293b, pos: [mx, my + 3.4, mz], rot: [0, yaw, 0], scale: [0.16, 6.4, 0.16] },
            { geo: gBox, color: 0x1e293b, pos: [mx, my + 6.5, mz], rot: [0, yaw, 0], scale: [3.6, 0.14, 0.14] }
          );
          this.glowParts.push(
            { geo: gBox, color: 0xfff3c4, pos: [mx - nx * 1.65, my + 6.38, mz - nz * 1.65], rot: [0, yaw, 0], scale: [0.64, 0.14, 0.34] },
            { geo: gBox, color: 0xfff3c4, pos: [mx + nx * 1.65, my + 6.38, mz + nz * 1.65], rot: [0, yaw, 0], scale: [0.64, 0.14, 0.34] }
          );
        }
      }

      if (hasSideWalls && !nearJunction && !nearOpenEnd) {
        const wallH = isFlyover ? 1.18 : 0.72;
        const wallOff = totalHalfW + 0.22;
        const wlX = mx - nx * wallOff;
        const wlZ = mz - nz * wallOff;
        const wrX = mx + nx * wallOff;
        const wrZ = mz + nz * wallOff;
        const wlY = isFlyover && mElev > 0.12 ? my : getTerrainHeight(wlX, wlZ) + 0.08;
        const wrY = isFlyover && mElev > 0.12 ? my : getTerrainHeight(wrX, wrZ) + 0.08;

        this.structParts.push(
          { geo: gBox, color: 0x94a3b8, pos: [wlX, wlY + wallH * 0.5 + 0.06, wlZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] },
          { geo: gBox, color: 0x94a3b8, pos: [wrX, wrY + wallH * 0.5 + 0.06, wrZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] }
        );

        const minColY = isFlyover && mElev < 3.6 ? mGround - 0.5 : Math.min(wlY, wrY) - 0.4;
        const maxColY = Math.max(wlY, wrY) + wallH + 1.2;
        this.addWallCollider(wlX, wlZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
        this.addWallCollider(wrX, wrZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
    roadGeo.setIndex(roadIdx);
    roadGeo.computeVertexNormals();
    const mat =
      variant === 'highway'
        ? this.highwayMat
        : variant === 'gully'
          ? this.gullyMat
          : this.avenueMat;
    const roadMesh = new THREE.Mesh(roadGeo, mat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    if (walkIdx.length > 0) {
      const walkGeo = new THREE.BufferGeometry();
      walkGeo.setAttribute('position', new THREE.Float32BufferAttribute(walkPos, 3));
      walkGeo.setIndex(walkIdx);
      walkGeo.computeVertexNormals();
      const walkMesh = new THREE.Mesh(walkGeo, this.sidewalkMat);
      walkMesh.receiveShadow = true;
      this.group.add(walkMesh);
    }

    if (variant !== 'gully') {
      this.routes.push({
        name,
        closed,
        width,
        elevPeak,
        isServiceRoad: variant !== 'highway',
        stations,
      });
    }
  }

  getDeckHeight(x, z, refY = 0) {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    let bestY = -Infinity;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.deckGrid.get(`${gx + dx},${gz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const d = list[i];
          const rx = x - d.cx;
          const rz = z - d.cz;
          const lx = rx * d.cos - rz * d.sin;
          const lz = rx * d.sin + rz * d.cos;
          if (Math.abs(lx) <= d.totalHalfW && Math.abs(lz) <= d.halfL + 0.45) {
            const t = THREE.MathUtils.clamp((lz + d.halfL) / Math.max(0.01, d.halfL * 2), 0, 1);
            let deckY = d.y0 + (d.y1 - d.y0) * t;
            if (Math.abs(lx) > d.roadHalfW) deckY += 0.22;
            if (refY >= deckY - 2.6 && deckY > bestY) {
              bestY = deckY;
            }
          }
        }
      }
    }
    return bestY;
  }

  getSurfaceHeight(x, z, refY = 0) {
    const groundY = getTerrainHeight(x, z);
    const deckY = this.getDeckHeight(x, z, refY);
    return deckY > groundY ? deckY : groundY;
  }

  resolveRoadColliders(x, z, radius = 1.55, refY = 0) {
    let newX = x;
    let newZ = z;
    let hit = false;

    for (let pass = 0; pass < 2; pass++) {
      const gx = Math.floor(newX / this.cellSize);
      const gz = Math.floor(newZ / this.cellSize);
      this._checkedIds.clear();

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = this.wallGrid.get(`${gx + dx},${gz + dz}`);
          if (!list) continue;

          for (let i = 0; i < list.length; i++) {
            const w = list[i];
            if (this._checkedIds.has(w.id)) continue;
            this._checkedIds.add(w.id);

            if (refY + 1.6 < w.minY || refY > w.maxY) continue;

            const rx = newX - w.cx;
            const rz = newZ - w.cz;
            const lx = rx * w.cos - rz * w.sin;
            const lz = rx * w.sin + rz * w.cos;

            const cx = Math.max(-w.halfW, Math.min(lx, w.halfW));
            const cz = Math.max(-w.halfL, Math.min(lz, w.halfL));
            const dlx = lx - cx;
            const dlz = lz - cz;
            const dSq = dlx * dlx + dlz * dlz;

            if (dSq < radius * radius) {
              hit = true;
              let pushX = 0;
              let pushZ = 0;
              if (dSq < 1e-6) {
                const penX = w.halfW - Math.abs(lx);
                const penZ = w.halfL - Math.abs(lz);
                if (penX < penZ) pushX = (lx >= 0 ? 1 : -1) * (penX + radius);
                else pushZ = (lz >= 0 ? 1 : -1) * (penZ + radius);
              } else {
                const dist = Math.sqrt(dSq);
                const overlap = radius - dist;
                pushX = (dlx / dist) * overlap;
                pushZ = (dlz / dist) * overlap;
              }
              newX += pushX * w.cos + pushZ * w.sin;
              newZ += -pushX * w.sin + pushZ * w.cos;
            }
          }
        }
      }
    }

    return { x: newX, z: newZ, hit };
  }

  isNearCurvedRoad(wx, wz, extraPad = 4.5) {
    const samples = this.collisionSamples;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const dx = wx - s.x;
      const dz = wz - s.z;
      const lim = s.r + extraPad;
      if (dx * dx + dz * dz < lim * lim) return true;
    }
    return false;
  }

  destroy() {
    this.scene.remove(this.group);
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    this.prims.box.dispose();
    this.prims.cyl.dispose();
    this.highwayTex.dispose();
    this.avenueTex.dispose();
    this.gullyTex.dispose();
    this.highwayMat.dispose();
    this.avenueMat.dispose();
    this.gullyMat.dispose();
    this.plazaMat.dispose();
    this.sidewalkMat.dispose();
    this.structMat.dispose();
    this.glowMat.dispose();
  }
}