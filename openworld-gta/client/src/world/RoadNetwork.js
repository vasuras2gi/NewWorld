import * as THREE from 'three';
import { getTerrainHeight, registerBridgeZone, riverInfluence, registerRoadCorridor, enableCorridors, MOUNTAIN_TOWNS, ACTIVE_MAP } from './Terrain';
import { buildBayRoads } from './maps/BayMap';
import { buildMetro } from './Metro';
import { finishDeadEnds } from './DeadEnds';
import { TextureFactory } from './TextureFactory';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

  if (variant === 'dirt') {
    ctx.fillStyle = '#6b4f2f';
    ctx.fillRect(0, 0, W, 512);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(40,24,10,0.25)' : i % 3 === 1 ? 'rgba(190,150,90,0.18)' : 'rgba(90,70,40,0.25)';
      ctx.fillRect((i * 53) % W, (i * 131) % 512, 3 + (i % 4), 2 + (i % 3));
    }
    ctx.fillStyle = 'rgba(30,18,8,0.35)'; // wheel ruts
    ctx.fillRect(W * 0.26, 0, 6, 512);
    ctx.fillRect(W * 0.70, 0, 6, 512);
  } else if (variant === 'neon') {
    ctx.fillStyle = '#12151f';
    ctx.fillRect(0, 0, W, 512);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, 0, 4, 512);
    ctx.fillRect(W - 4, 0, 4, 512);
    ctx.fillStyle = '#f0abfc';
    for (let y = 10; y < 512; y += 64) ctx.fillRect(W * 0.5 - 2, y, 4, 30);
    ctx.fillStyle = 'rgba(34,211,238,0.12)';
    for (let y = 0; y < 512; y += 128) ctx.fillRect(10, y, W - 20, 3);
  } else if (variant === 'gully') {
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

export function mergeFlatParts(parts, material) {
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
    this._gridVer = 0;
    this._wnCache = new Map();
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
    this.dirtTex = createAsphaltTexture('dirt');
    this.neonTex = createAsphaltTexture('neon');
    this.dirtMat = new THREE.MeshStandardMaterial({ map: this.dirtTex, roughness: 1.0, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.neonMat = new THREE.MeshStandardMaterial({ map: this.neonTex, roughness: 0.55, metalness: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.signalJunctions = [];
    this.roadLamps = [];
    this._utilTiles = new Map();
    this.breakables = [];
    this._brkGrid = new Map();
    this._fallActive = [];
    this._fallPool = [];
    this.onBreak = null;
    this.onLampDead = null;
    this.boostPads = [];
    this._sampleGrid = new Map();
    this.plazaMat = new THREE.MeshStandardMaterial({
      color: 0x20252e,
      roughness: 0.90,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x99a0aa, // was 0xc6ccd6: pavements read as snow under the midday sun
      map: TextureFactory.getPavingTexture(),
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
    this.buildSampleGrid();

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

    // roadside lamp posts + power lines: one instanced mesh per 360 m tile (frustum-culled) so each pole can break
    this._buildUtilityMeshes();

    this.structParts.length = 0;
    this.glowParts.length = 0;
    this._mergeStaticMeshes();
    this.scene.add(this.group);
  }

  registerInGrid(grid, entry, cx, cz, radius) {
    this._gridVer++;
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
    return entry;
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
      let zEnd = x === 0 || x === -240 || x === 240 ? 340 : 240;
      let zBeg = -120;
      // the centre avenue is carried by the express overpass at both ends (its ramps ARE the road there):
      // a ground road under a low ramp deck would overlap it, so the ground avenue only runs between the two cross streets
      if (x === 0) { zBeg = 0; zEnd = 240; }
      this.buildRoadFromStations(buildStraightStations(x, zBeg, x, zEnd, 6.0), {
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

    // ==================== 4A. LEVEL-1 ELEVATED EAST-WEST FLYOVER (+6.5m ALONG z = 60) ====================
    this.buildRoadFromStations(buildStraightStations(-336, 60, 336, 60, 6.0), {
      name: 'metro_elevated_flyover',
      width: 20.0,
      sidewalkW: 1.6,
      closed: false,
      elevPeak: 6.5,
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
    // Crosses 8m ABOVE the E-W Flyover at (0, 60) -> True 3-Level AAA Stack Interchange!
    this.buildRoadFromStations(buildStraightStations(0, -110, 0, 336, 6.0), {
      name: 'ns_express_overpass_L2',
      width: 18.0,
      sidewalkW: 1.5,
      closed: false,
      elevPeak: 14.5,
      rampGrade: 12,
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

    this.signalJunctions = [];
    for (let xi = 0; xi < gridXs.length; xi++) for (let zi = 0; zi < gridZs.length; zi++) this.signalJunctions.push({ x: gridXs[xi], z: gridZs[zi] });

    if (ACTIVE_MAP === 'bay') { buildBayRoads(this, junctions, { buildStraightStations }); buildMetro(this); }
    else this.buildWorldRoads(junctions);
  }

  buildRoadFromStations(
    rawPts,
    {
      width = 14.0,
      sidewalkW = 1.6,
      closed = false,
      elevPeak = 0,
      rampGrade = 16, // ramp length per metre of rise (16 = ~6% average slope)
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
      grade = false,
      noEnds = false,
    }
  ) {
    const count = rawPts.length;
    const halfW = width * 0.5;
    const totalHalfW = halfW + sidewalkW;

    // ---- Rivers: any station inside a river's influence becomes a causeway/bridge (terrain not carved there)
    const bridgeFlags = new Array(count).fill(false);
    for (let i = 0; i < count; i++) {
      if (riverInfluence(rawPts[i].x, rawPts[i].z) > 0.02) {
        for (let k = Math.max(0, i - 2); k <= Math.min(count - 1, i + 2); k++) bridgeFlags[k] = true;
      }
    }
    const bridgeR = totalHalfW + 3.5;
    for (let i = 0; i < count; i++) {
      if (bridgeFlags[i]) registerBridgeZone(rawPts[i].x, rawPts[i].z, bridgeR + 4);
    }

    // ---- Graded roads: smooth the centre-line profile (max ~11% grade) and level the ground across the road so it
    //      never tilts sideways or "folds" over ridges. Mountain roads asked for it; now any road that would climb
    //      steeper than 8% on raw terrain gets it too (cliff-steep sections used to throw cars into the air).
    if (!grade && !isFlyover && count > 3) {
      let steep = 0;
      let hPrev = getTerrainHeight(rawPts[0].x, rawPts[0].z);
      for (let i = 1; i < count; i++) {
        const h = getTerrainHeight(rawPts[i].x, rawPts[i].z);
        const dd = Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].z - rawPts[i - 1].z) || 1;
        steep = Math.max(steep, Math.abs(h - hPrev) / dd);
        hPrev = h;
      }
      if (steep > 0.08) grade = true;
    }
    if (grade && count > 3) {
      const raw = rawPts.map((q) => getTerrainHeight(q.x, q.z));
      let y = raw.slice();
      for (let pass = 0; pass < 5; pass++) {
        const n = y.slice();
        for (let i = 1; i < count - 1; i++) {
          let a = 0, c = 0;
          for (let k = -4; k <= 4; k++) {
            const j = Math.min(count - 1, Math.max(0, i + k));
            a += y[j];
            c++;
          }
          n[i] = a / c;
        }
        y = n;
      }
      const stepD = Math.max(1, Math.hypot(rawPts[1].x - rawPts[0].x, rawPts[1].z - rawPts[0].z));
      // slope limit: 11%, or whatever the two ends really need (a link joining a town plateau 8 m higher in 50 m cannot
      // do it at 11%: better a steady 17% climb than a 4 m cliff at the end). Both ends stay on the real ground so
      // the road meets the ring / junction / coast it connects to without a step.
      // places where this road crosses or merges into a road that already exists are pinned to that road's surface too
      const pin = new Array(count).fill(false);
      pin[0] = pin[count - 1] = true;
      if (this._stGrid) {
        for (let i = 1; i < count - 1; i++) {
          const gx = Math.floor(rawPts[i].x / 24), gz = Math.floor(rawPts[i].z / 24);
          let best = null, bd = 1e9;
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const l = this._stGrid.get((gx + dx) * 100003 + gz + dz);
            if (!l) continue;
            for (let k = 0; k < l.length; k++) {
              const q = l[k];
              if ((q.e || 0) > 1.5) continue;
              const d = Math.hypot(q.x - rawPts[i].x, q.z - rawPts[i].z);
              if (d < q.hw + 3 && d < bd) { bd = d; best = q; }
            }
          }
          if (best) { raw[i] = best.y; y[i] = best.y; pin[i] = true; }
        }
      }
      let need = 0;
      for (let a = 0, i = 1; i < count; i++) {
        if (!pin[i]) continue;
        need = Math.max(need, (Math.abs(raw[i] - raw[a]) / Math.max(1, (i - a) * stepD)) * 1.35);
        a = i;
      }
      const maxD = Math.max(0.11, need) * stepD;
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
        for (let i = 1; i < count; i++) y[i] = Math.max(y[i - 1] - maxD, Math.min(y[i - 1] + maxD, y[i]));
        for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
        for (let i = count - 2; i >= 0; i--) y[i] = Math.max(y[i + 1] - maxD, Math.min(y[i + 1] + maxD, y[i]));
      }
      for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
      enableCorridors();
      for (let i = 0; i < count; i++) registerRoadCorridor(rawPts[i].x, rawPts[i].z, y[i] - 0.1, totalHalfW + 1.2, 16);
      this._gradeDbg = this._gradeDbg || {};
      this._gradeDbg[name] = { raw, y: y.slice() };
    }

    const roadPos = [];
    const roadUv = [];
    const roadIdx = [];
    const walkPos = [];
    const walkIdx = [];

    // ---- Elevated roads (flyovers, bridges): deck profile worked out up front.
    //  * ramps are as long as the climb needs (about 6% average grade, 9% at the steepest point of the S-curve):
    //    the old fixed fractions made short roads climb at 15-20% and the sudden slope read as a bump
    //  * the deck rides a smoothed ground line that never dips below sea level, so a bridge crosses the water at one
    //    height instead of sagging with the sea floor
    //  * at both feet the deck blends into the real terrain, so the road leaves the ground with no step
    let elevArr = null, baseArr = null;
    if (elevPeak > 0) {
      const d = new Array(count).fill(0);
      for (let i = 1; i < count; i++) d[i] = d[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].z - rawPts[i - 1].z);
      const L = d[count - 1] || 1;
      const rampUp = Math.max((rampTop - rampStart) * L, elevPeak * rampGrade);
      const rampDn = Math.max((rampEnd - rampDownStart) * L, elevPeak * rampGrade);
      const upBeg = rampStart * L, upEnd = upBeg + rampUp;
      const dnEnd = rampEnd * L, dnBeg = dnEnd - rampDn;
      elevArr = d.map((x) => elevPeak * Math.min(smoothstep(upBeg, upEnd, x), 1 - smoothstep(dnBeg, dnEnd, x)));
      const hc0 = rawPts.map((q) => getTerrainHeight(q.x, q.z));
      let g = hc0.map((h) => Math.max(h, 0));
      const step = Math.max(1, L / Math.max(1, count - 1));
      const rad = Math.max(2, Math.round(45 / step));
      for (let pass = 0; pass < 3; pass++) {
        const n = g.slice();
        for (let i = 0; i < count; i++) {
          let a = 0, c = 0;
          for (let k = -rad; k <= rad; k++) { const j = Math.min(count - 1, Math.max(0, i + k)); a += g[j]; c++; }
          n[i] = a / c;
        }
        g = n;
      }
      baseArr = hc0.map((h, i) => {
        const w = Math.min(1, elevArr[i] / Math.max(0.5, elevPeak * 0.35));
        return h + (g[i] - h) * w;
      });
    }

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

      const elev = elevArr ? elevArr[i] : 0;

      const lx = curr.x - nx * halfW;
      const lz = curr.z - nz * halfW;
      const rx = curr.x + nx * halfW;
      const rz = curr.z + nz * halfW;

      const hc = getTerrainHeight(curr.x, curr.z);
      const hl = getTerrainHeight(lx, lz);
      const hr = getTerrainHeight(rx, rz);

      let yL, yC, yR;
      if (isFlyover && elev > 0.02) {
        const deckY = baseArr[i] + elev + 0.12;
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
      const yOL = isFlyover && elev > 0.02 ? yL + fpLift : getTerrainHeight(olx, olz) + fpLift + 0.03;
      const yOR = isFlyover && elev > 0.02 ? yR + fpLift : getTerrainHeight(orx, orz) + fpLift + 0.03;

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
    let gapOffset = -1;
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

      if (isFlyover && mElev > 0.02) {
        const deckSpanW = totalHalfW * 2 + 0.3;
        if (mElev < 3.6) {
          // solid fill under a low ramp: a slab parallel to the deck, thick enough to sink into the ground at both ends
          const t = Math.max(0.5, my - mGround + Math.abs(s1.yC - s0.yC) * 0.5 + 0.45);
          this.structParts.push({
            geo: gBox,
            color: 0x64748b,
            pos: [mx, my - t * 0.5 - 0.03, mz],
            rot: [pitch, yaw, 0],
            scale: [deckSpanW, t, segLen + 0.32],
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
      // the median is cut every ~130 m (12 m wide) so you can turn round; never on flyovers / bridges, near the
      // ends of a road or next to a junction. The offset is per road so parallel carriageways do not line up.
      let uTurnGap = false;
      if (hasDivider && !isFlyover && !bridgeFlags[i] && !bridgeFlags[i + 1]) {
        if (gapOffset < 0) { let h = 7; for (let c = 0; c < name.length; c++) h = (h * 31 + name.charCodeAt(c)) | 0; gapOffset = Math.abs(h) % 130; }
        const ph = (((s0.dist + gapOffset) % 130) + 130) % 130;
        uTurnGap = ph < 12 && s0.dist > 70 && accDist - s0.dist > 70;
      }

      if (hasDivider && !nearJunction && !nearOpenEnd && !uTurnGap) {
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
        this.addWallCollider(mx, mz, yaw, 0.44, segLen * 0.52, my - 0.4, my + divH + 0.22);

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

      const onBridge = !isFlyover && bridgeFlags[i] && bridgeFlags[i + 1];
      if ((hasSideWalls || onBridge) && !nearJunction && !nearOpenEnd) {
        const wallH = isFlyover ? 1.18 : 0.72;
        const wallOff = totalHalfW + 0.22;
        const wlX = mx - nx * wallOff;
        const wlZ = mz - nz * wallOff;
        const wrX = mx + nx * wallOff;
        const wrZ = mz + nz * wallOff;
        const wlY = isFlyover && mElev > 0.02 ? my : getTerrainHeight(wlX, wlZ) + 0.08;
        const wrY = isFlyover && mElev > 0.02 ? my : getTerrainHeight(wrX, wrZ) + 0.08;

        this.structParts.push(
          { geo: gBox, color: 0x94a3b8, pos: [wlX, wlY + wallH * 0.5 + 0.06, wlZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] },
          { geo: gBox, color: 0x94a3b8, pos: [wrX, wrY + wallH * 0.5 + 0.06, wrZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] }
        );

        if (onBridge) {
          // concrete abutment walls dropping into the water + bridge lamps
          this.structParts.push(
            { geo: gBox, color: 0x64748b, pos: [wlX, wlY - 2.0, wlZ], rot: [pitch, yaw, 0], scale: [0.9, 4.6, segLen + 0.2] },
            { geo: gBox, color: 0x64748b, pos: [wrX, wrY - 2.0, wrZ], rot: [pitch, yaw, 0], scale: [0.9, 4.6, segLen + 0.2] }
          );
          if (s0.dist - lastLampDist >= 22) {
            lastLampDist = s0.dist;
            this.structParts.push(
              { geo: gCyl, color: 0x1e293b, pos: [wlX, wlY + 2.6, wlZ], scale: [0.14, 5.2, 0.14] },
              { geo: gCyl, color: 0x1e293b, pos: [wrX, wrY + 2.6, wrZ], scale: [0.14, 5.2, 0.14] }
            );
            this.glowParts.push(
              { geo: gBox, color: 0xfff3c4, pos: [wlX, wlY + 5.3, wlZ], scale: [0.5, 0.2, 0.5] },
              { geo: gBox, color: 0xfff3c4, pos: [wrX, wrY + 5.3, wrZ], scale: [0.5, 0.2, 0.5] }
            );
          }
        }
        const minColY = isFlyover && mElev < 3.6 ? mGround - 0.5 : Math.min(wlY, wrY) - 0.4;
        const maxColY = Math.max(wlY, wrY) + wallH + 0.1;
        this.addWallCollider(wlX, wlZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
        this.addWallCollider(wrX, wrZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
      }
    }

    if (!isFlyover && (variant === 'avenue' || variant === 'highway' || variant === 'neon')) {
      this.addRoadsideUtilities(stations, { halfW, totalHalfW, junctions, bridgeFlags, closed, count });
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
          : variant === 'dirt'
            ? this.dirtMat
            : variant === 'neon'
              ? this.neonMat
              : this.avenueMat;
    const roadMesh = new THREE.Mesh(roadGeo, mat);
    roadMesh.receiveShadow = true;
    this.group.add(roadMesh);

    if (walkIdx.length > 0) {
      const walkGeo = new THREE.BufferGeometry();
      walkGeo.setAttribute('position', new THREE.Float32BufferAttribute(walkPos, 3));
      walkGeo.setIndex(walkIdx);
      walkGeo.computeVertexNormals();
      {
        // world-space UVs: slabs on top faces, vertical kerb faces by horizontal run x height
        const P = walkGeo.attributes.position, N = walkGeo.attributes.normal, uvs = new Float32Array(P.count * 2);
        for (let i = 0; i < P.count; i++) {
          if (N.getY(i) > 0.6) { uvs[i * 2] = P.getX(i) / 2; uvs[i * 2 + 1] = P.getZ(i) / 2; }
          else { uvs[i * 2] = (P.getX(i) + P.getZ(i)) / 2; uvs[i * 2 + 1] = P.getY(i) / 2; }
        }
        walkGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }
      const walkMesh = new THREE.Mesh(walkGeo, this.sidewalkMat);
      walkMesh.receiveShadow = true;
      this.group.add(walkMesh);
    }

    // remember where this road starts / ends so dead ends can be joined or capped afterwards
    this._roadId = (this._roadId || 0) + 1;
    const rid = this._roadId;
    this._allStations = this._allStations || [];
    this._roadEnds = this._roadEnds || [];
    this._stGrid = this._stGrid || new Map();
    for (let i = 0; i < stations.length; i += 2) {
      const ent = { x: stations[i].x, z: stations[i].z, rid, i, n: stations.length, hw: halfW, e: stations[i].elev || 0, name, variant, y: stations[i].yC };
      this._allStations.push(ent);
      const gk = Math.floor(ent.x / 24) * 100003 + Math.floor(ent.z / 24);
      let gl = this._stGrid.get(gk);
      if (!gl) this._stGrid.set(gk, (gl = []));
      gl.push(ent);
    }
    if (!closed && !noEnds && stations.length > 3) {
      const a = stations[0], b = stations[stations.length - 1];
      const opts = { width, sidewalkW, variant, hasDivider: false, hasSideWalls: false, junctions, grade };
      this._roadEnds.push({ rid, idx: 0, x: a.x, z: a.z, tx: -a.tx, tz: -a.tz, width, opts, name });
      this._roadEnds.push({ rid, idx: stations.length - 1, x: b.x, z: b.z, tx: b.tx, tz: b.tz, width, opts, name });
    }

    if (variant !== 'gully') {
      this.routes.push({
        name,
        closed,
        width,
        elevPeak,
        isServiceRoad: variant !== 'highway',
        variant,
        stations,
      });
    }
  }

  // ===================================================================================
  //  WORLD-SCALE ROAD NETWORK: interstates to every region + a distinct street plan per city
  // ===================================================================================
  splineRoad(points, opts) {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const samples = Math.max(8, Math.ceil(len / 6));
    this.buildRoadFromStations(buildSplineStations(points, samples), opts);
  }

  lineRoad(x0, z0, x1, z1, opts) {
    this.buildRoadFromStations(buildStraightStations(x0, z0, x1, z1, 6.0), opts);
  }

  // Lamp posts every ~36 m alternating sides along the outer kerb, an arm reaching over the carriageway, and two
  // power lines sagging between same-side poles. Everything follows the road centre-line. Posts, lamp heads and
  // wire segments are kept as per-tile instance data so a car can knock a single post (and its wires) down.
  addRoadsideUtilities(stations, { halfW, totalHalfW, junctions, bridgeFlags, closed, count }) {
    const tileOf = (x, z) => {
      const k = `${Math.floor(x / 360)},${Math.floor(z / 360)}`;
      let t = this._utilTiles.get(k);
      if (!t) this._utilTiles.set(k, (t = { posts: [], heads: [], wires: [], post: [], head: [], wire: [] }));
      return t;
    };
    let nextDist = 14, side = 1;
    const last = { '-1': null, '1': null };
    const ARM = 4.6;
    const addWire = (tile, A, B) => {
      const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
      const sag = L * 0.022;
      const N = 5;
      const at = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - sag * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t];
      const start = tile.wire.length;
      for (let k = 0; k < N; k++) {
        const P = at(k / N), Q = at((k + 1) / N);
        const dx = Q[0] - P[0], dy = Q[1] - P[1], dz = Q[2] - P[2];
        const hl = Math.hypot(dx, dz), len = Math.hypot(hl, dy);
        tile.wire.push({ pos: [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], rot: [-Math.atan2(dy, hl), Math.atan2(dx, dz), 0], scale: [0.035, 0.035, len + 0.02] });
      }
      return [start, N];
    };
    for (let i = 4; i < stations.length - 4; i++) {
      const s = stations[i];
      if (s.dist < nextDist) continue;
      nextDist = s.dist + 36;
      side = -side;
      if (s.elev > 0.4 || bridgeFlags[i]) continue;
      if (!closed && (i < 4 || i > count - 6)) continue;
      if (this.isNearJunction(junctions, s.x, s.z, 14)) continue;
      const off = totalHalfW + 0.5;
      const px = s.x + s.nx * side * off, pz = s.z + s.nz * side * off;
      const gy = getTerrainHeight(px, pz) + 0.12;
      const inx = -s.nx * side, inz = -s.nz * side;
      const yaw = Math.atan2(inx, inz);
      const tile = tileOf(px, pz);
      const hx = px + inx * (ARM - 0.3), hz = pz + inz * (ARM - 0.3);
      const lamp = { x: hx, y: getTerrainHeight(hx, hz), z: hz, dead: false, idx: this.roadLamps.length };
      this.roadLamps.push(lamp);
      const post = { kind: 'lamp', x: px, z: pz, y: gy, yaw, tile, postIdx: tile.post.length, headIdx: tile.head.length, lamp, broken: false, spanPrev: null, spanNext: null, col: null, topY: gy + 7.3 };
      tile.post.push({ pos: [px, gy, pz], yaw });
      tile.head.push({ pos: [px, gy, pz], yaw });
      post.col = this.addWallCollider(px, pz, 0, 0.22, 0.22, gy - 0.2, gy + 6.5);
      // wire attachment points (cross offsets along the road normal)
      const att = (o) => [px + s.nx * o, gy + 6.6, pz + s.nz * o];
      post.att = att;
      const prev = last[side];
      if (prev && Math.hypot(prev.x - px, prev.z - pz) < 95) {
        const a1 = addWire(tile, prev.att(-0.5), att(-0.5));
        const a2 = addWire(tile, prev.att(0.5), att(0.5));
        post.spanPrev = [a1, a2];
        prev.spanNext = [a1, a2];
        prev.spanNextTile = tile;
      }
      post.spanTile = tile;
      last[side] = post;
      this.registerBreakable(post);
    }
  }

  registerBreakable(b) {
    this.breakables.push(b);
    const k = `${Math.floor(b.x / 16)},${Math.floor(b.z / 16)}`;
    let a = this._brkGrid.get(k);
    if (!a) this._brkGrid.set(k, (a = []));
    a.push(b);
  }

  // Every road / pavement / plaza / turnaround used to be its own mesh (hundreds of draw calls, most of them tiny).
  // Bake them into one mesh per material per 240 m tile: same look, a fraction of the draw calls, still frustum-culled.
  _mergeStaticMeshes() {
    const TILE = 240;
    const buckets = new Map();
    const keep = [];
    const sph = new THREE.Sphere();
    for (const o of this.group.children) {
      if (!o.isMesh || !o.visible || o.isInstancedMesh || o.userData.noMerge || Array.isArray(o.material)) { keep.push(o); continue; }
      const g = o.geometry;
      if (!g.attributes.position) { keep.push(o); continue; }
      o.updateMatrix();
      if (!g.boundingSphere) g.computeBoundingSphere();
      sph.copy(g.boundingSphere).applyMatrix4(o.matrix);
      const attrs = Object.keys(g.attributes).sort().join(',');
      const key = `${o.material.uuid}|${attrs}|${g.index ? 1 : 0}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${Math.floor(sph.center.x / TILE)},${Math.floor(sph.center.z / TILE)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, items: [] }));
      b.items.push(o);
    }
    let merged = 0;
    for (const b of buckets.values()) {
      if (b.items.length < 2) { keep.push(...b.items); continue; }
      const geos = b.items.map((o) => o.geometry.clone().applyMatrix4(o.matrix));
      const geo = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!geo) { keep.push(...b.items); continue; }
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const m = new THREE.Mesh(geo, b.mat);
      m.castShadow = b.cast;
      m.receiveShadow = b.recv;
      m.matrixAutoUpdate = false;
      keep.push(m);
      merged += b.items.length;
    }
    for (const o of [...this.group.children]) this.group.remove(o);
    for (const o of keep) this.group.add(o);
    this._mergedCount = merged;
  }

  _buildUtilityMeshes() {
    const gBox = this.prims.box, gCyl = this.prims.cyl;
    const POLE = 0x2c323b;
    const ARM = 4.6;
    // lamp-post geometry in local space (+z = towards the road)
    const postParts = [
      { geo: gCyl, color: 0x3a2a22, pos: [0, 0.3, 0], scale: [0.5, 0.6, 0.5] },
      { geo: gCyl, color: POLE, pos: [0, 3.65, 0], scale: [0.2, 7.3, 0.2] },
      { geo: gBox, color: POLE, pos: [0, 7.0, ARM * 0.5], scale: [0.14, 0.14, ARM] },
      { geo: gBox, color: 0x4b5563, pos: [0, 6.5, 0], scale: [0.12, 0.12, 1.2] },
      { geo: gCyl, color: 0x9ca3af, pos: [0, 6.68, 0.5], scale: [0.1, 0.2, 0.1] },
      { geo: gCyl, color: 0x9ca3af, pos: [0, 6.68, -0.5], scale: [0.1, 0.2, 0.1] },
    ];
    const postMesh0 = mergeFlatParts(postParts, this.structMat);
    const headMesh0 = mergeFlatParts([{ geo: gBox, color: 0xfff3c4, pos: [0, 6.88, ARM - 0.3], scale: [0.5, 0.12, 0.8] }], this.glowMat);
    this._postGeo = postMesh0.geometry;
    this._headGeo = headMesh0.geometry;
    const wireGeo = new THREE.BoxGeometry(1, 1, 1);
    const wc = new Float32Array(wireGeo.attributes.position.count * 3);
    const wcol = new THREE.Color(0x14171c);
    for (let i = 0; i < wireGeo.attributes.position.count; i++) { wc[i * 3] = wcol.r; wc[i * 3 + 1] = wcol.g; wc[i * 3 + 2] = wcol.b; }
    wireGeo.setAttribute('color', new THREE.BufferAttribute(wc, 3));
    this._wireGeo = wireGeo;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    for (const t of this._utilTiles.values()) {
      if (t.post.length) {
        const pm = new THREE.InstancedMesh(this._postGeo, this.structMat, t.post.length);
        const hm = new THREE.InstancedMesh(this._headGeo, this.glowMat, t.head.length);
        for (let i = 0; i < t.post.length; i++) {
          const d = t.post[i];
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
          m.compose(v.set(d.pos[0], d.pos[1], d.pos[2]), q, sc);
          pm.setMatrixAt(i, m); hm.setMatrixAt(i, m);
        }
        pm.castShadow = false; pm.receiveShadow = false;
        pm.computeBoundingSphere(); hm.computeBoundingSphere();
        this.group.add(pm, hm);
        t.postMesh = pm; t.headMesh = hm;
      }
      if (t.wire.length) {
        const wm = new THREE.InstancedMesh(this._wireGeo, this.structMat, t.wire.length);
        for (let i = 0; i < t.wire.length; i++) {
          const d = t.wire[i];
          e.set(d.rot[0], d.rot[1], d.rot[2], 'YXZ');
          q.setFromEuler(e);
          m.compose(v.set(d.pos[0], d.pos[1], d.pos[2]), q, sc.set(d.scale[0], d.scale[1], d.scale[2]));
          wm.setMatrixAt(i, m);
        }
        sc.set(1, 1, 1);
        wm.computeBoundingSphere();
        this.group.add(wm);
        t.wireMesh = wm;
      }
    }
  }

  _zeroInstance(mesh, i) {
    if (!mesh) return;
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
  }

  _killSpan(post, span, tile) {
    if (!span) return;
    const mesh = tile?.wireMesh;
    if (!mesh) return;
    for (const [start, n] of span) for (let k = 0; k < n; k++) this._zeroInstance(mesh, start + k);
  }

  // knock a breakable (lamp post / signal pole) over; dirX,dirZ = direction of the hit
  breakPole(b, dirX, dirZ) {
    if (b.broken) return;
    b.broken = true;
    if (b.kind === 'lamp') {
      this._zeroInstance(b.tile.postMesh, b.postIdx);
      this._zeroInstance(b.tile.headMesh, b.headIdx);
      this._killSpan(b, b.spanPrev, b.spanTile);
      this._killSpan(b, b.spanNext, b.spanNextTile || b.spanTile);
      if (b.lamp) { b.lamp.dead = true; this.onLampDead?.(b.lamp); }
      if (b.col) { b.col.minY = 1e9; b.col.maxY = -1e9; }
      this.spawnFall(this._postGeo, this.structMat, b.x, b.y, b.z, dirX, dirZ, b.yaw);
    } else if (b.kind === 'signal') {
      b.onBreak?.();
      if (b.col) { b.col.minY = 1e9; b.col.maxY = -1e9; }
      this.spawnFall(b.fallGeo, b.fallMat, b.x, b.y, b.z, dirX, dirZ, 0);
    }
    this.onBreak?.(b);
  }

  // test a circle (x,z,r) against breakable poles; returns the first one broken
  breakPolesNear(x, z, r, dirX, dirZ) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let hit = null;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const a = this._brkGrid.get(`${cx + ox},${cz + oz}`);
      if (!a) continue;
      for (const b of a) {
        if (b.broken) continue;
        const dx = b.x - x, dz = b.z - z;
        if (dx * dx + dz * dz < (r + 0.35) * (r + 0.35)) { this.breakPole(b, dirX, dirZ); hit = hit || b; }
      }
    }
    return hit;
  }

  spawnFall(geo, mat, x, y, z, dirX, dirZ, yaw) {
    let f = this._fallPool.pop();
    if (!f) {
      if (this._fallActive.length >= 16) { f = this._fallActive.shift(); }
      else { f = { mesh: new THREE.Mesh(geo, mat), t: 0 }; }
    }
    f.mesh.geometry = geo; f.mesh.material = mat;
    f.mesh.castShadow = true;
    f.t = 0; f.life = 30;
    f.x = x; f.y = y; f.z = z; f.yaw = yaw;
    const l = Math.hypot(dirX, dirZ) || 1;
    f.dx = dirX / l; f.dz = dirZ / l;
    f.mesh.position.set(x, y, z);
    f.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    f.mesh.visible = true;
    if (!f.mesh.parent) this.group.add(f.mesh);
    this._fallActive.push(f);
  }

  updateFalling(dt) {
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = this._fallActive.length - 1; i >= 0; i--) {
      const f = this._fallActive[i];
      f.t += dt; f.life -= dt;
      // ease-in fall to ~84 deg, then two small bounces
      let ang;
      if (f.t < 0.85) { const k = f.t / 0.85; ang = k * k * 1.47; }
      else if (f.t < 1.15) { const k = (f.t - 0.85) / 0.3; ang = 1.47 - Math.sin(k * Math.PI) * 0.1; }
      else ang = 1.47;
      const axis = new THREE.Vector3(f.dz, 0, -f.dx);
      const qT = new THREE.Quaternion().setFromAxisAngle(axis, ang);
      const qY = new THREE.Quaternion().setFromAxisAngle(up, f.yaw);
      f.mesh.quaternion.copy(qT).multiply(qY);
      if (f.life <= 0) {
        f.mesh.visible = false;
        this._fallActive.splice(i, 1);
        this._fallPool.push(f);
      }
    }
  }

  addBoostPad(x, z, yaw) {
    const gBox = this.prims.box;
    const y = getTerrainHeight(x, z) + 0.16;
    for (let k = 0; k < 3; k++) {
      const off = (k - 1) * 3.0;
      const px = x - Math.sin(yaw) * off;
      const pz = z - Math.cos(yaw) * off;
      this.glowParts.push(
        { geo: gBox, color: 0x22d3ee, pos: [px + Math.cos(yaw) * 1.5, y, pz - Math.sin(yaw) * 1.5], rot: [0, yaw + 0.6, 0], scale: [3.2, 0.06, 0.7] },
        { geo: gBox, color: 0x22d3ee, pos: [px - Math.cos(yaw) * 1.5, y, pz + Math.sin(yaw) * 1.5], rot: [0, yaw - 0.6, 0], scale: [3.2, 0.06, 0.7] }
      );
    }
    this.boostPads.push({ x, z, r: 6.5 });
  }

  // Stunt kicker: drive in the direction `appr` (car-heading convention) to launch off the lip
  addRamp(x, z, appr, width = 11, length = 18, height = 3.6) {
    const gBox = this.prims.box;
    const yaw = appr + Math.PI;
    const y0 = getTerrainHeight(x, z) + 0.05;
    const y1 = y0 + height;
    const pitch = -Math.atan2(height, length);
    const slab = Math.hypot(length, height);
    this.addDeckSegment(x, z, yaw, width * 0.5, width * 0.5 + 0.2, length * 0.5, y0, y1);
    this.structParts.push(
      { geo: gBox, color: 0xf59e0b, pos: [x, (y0 + y1) * 0.5 - 0.2, z], rot: [pitch, yaw, 0], scale: [width, 0.5, slab + 0.2] },
      { geo: gBox, color: 0x1f2937, pos: [x, (y0 + y1) * 0.5 - 1.0, z], rot: [pitch, yaw, 0], scale: [width - 1.4, 1.2, slab * 0.92] },
      { geo: gBox, color: 0x92400e, pos: [x + Math.sin(yaw) * length * 0.38, y0 + height * 0.18, z + Math.cos(yaw) * length * 0.38], rot: [0, yaw, 0], scale: [width - 1.8, height * 0.36, length * 0.2] }
    );
    this.glowParts.push(
      { geo: gBox, color: 0xfacc15, pos: [x + Math.sin(yaw) * length * 0.5, y1 + 0.1, z + Math.cos(yaw) * length * 0.5], rot: [0, yaw, 0], scale: [width, 0.16, 0.35] }
    );
    this.collisionSamples.push({ x, z, r: length * 0.6 });
  }

  buildWorldRoads(junctions) {
    const hw = { width: 20.0, sidewalkW: 1.8, hasDivider: true, hasSideWalls: false, variant: 'highway', junctions };
    const av = (w = 13.0) => ({ width: w, sidewalkW: 1.5, hasDivider: false, hasSideWalls: false, variant: 'avenue', junctions });
    const tr = (w = 7.5, variant = 'dirt') => ({ width: w, sidewalkW: 0.4, hasDivider: false, hasSideWalls: false, variant, junctions });

    // mountain passes + alpine towns FIRST (their graded corridors reshape the terrain the other roads sample)
    this.buildMountainNetwork(junctions);

    // ---------------- INTERSTATES (6-lane) : ring -> every region ----------------
    this.splineRoad([[340, 60], [520, 66], [700, 40], [850, 64], [1000, 96], [1200, 64], [1340, 70]], { ...hw, name: 'hwy_east_harbor' });
    this.splineRoad([[-340, 60], [-520, 80], [-700, 44], [-900, 72], [-1100, 50], [-1340, 64]], { ...hw, name: 'hwy_west_neon' });
    this.splineRoad([[0, 340], [0, 470], [20, 620], [70, 800], [120, 980], [120, 1340]], { ...hw, name: 'hwy_south_strip' });
    this.splineRoad([[0, -340], [0, -460], [-50, -620], [-30, -760]], { ...av(14), name: 'hwy_north_hills' });

    // ---------------- DIAGONAL ARTERIES ----------------
    this.splineRoad([[240, 340], [300, 450], [420, 640], [640, 770], [860, 870], [1040, 930], [1250, 1010]], { ...av(14), name: 'art_southeast_slums' });
    this.splineRoad([[-240, 340], [-300, 460], [-450, 630], [-620, 770], [-800, 900], [-1000, 1010]], { ...av(12), name: 'art_southwest_jungle' });
    this.splineRoad([[-340, -60], [-420, -210], [-520, -400], [-560, -560], [-620, -760]], { ...av(13), name: 'art_northwest_frost' });
    this.splineRoad([[340, -60], [430, -300], [580, -430], [660, -620], [580, -780], [440, -880]], { ...av(13), name: 'art_northeast_hills' });

    // ---------------- SUNSTRIP DESERT CASINO CITY : boulevard grid + dune circuit ----------------
    [640, 800, 960, 1120].forEach((z, i) => {
      this.lineRoad(-330, z + (i % 2) * 12, 540, z - (i % 2) * 10, { ...av(14), name: `strip_cross_${z}` });
    });
    [-210, 330].forEach((x) => {
      this.lineRoad(x, 560, x + 30, 1240, { ...av(12), name: `strip_ns_${x}` });
    });
    this.splineRoad([[330, 560], [470, 720], [500, 900], [420, 1080], [250, 1200], [120, 1260]], { ...av(12), name: 'dune_circuit_east' });
    this.splineRoad([[-210, 560], [-300, 760], [-280, 980], [-160, 1150], [30, 1250]], { ...av(12), name: 'dune_circuit_west' });

    // ---------------- NEO-VICE CYBER DISTRICT : tight neon grid + elevated express ----------------
    [-300, -150, 200, 330].forEach((z) => {
      this.lineRoad(-400, z, -1000, z, { ...av(12), variant: 'neon', name: `neon_ew_${z}` });
    });
    [-500, -660, -820, -980].forEach((x) => {
      this.lineRoad(x, -400, x, 420, { ...av(12), variant: 'neon', name: `neon_ns_${x}` });
    });
    this.buildRoadFromStations(buildStraightStations(-380, -70, -1000, -70, 6.0), {
      name: 'neon_elevated_express', width: 18, sidewalkW: 1.4, closed: false, elevPeak: 10.0,
      rampStart: 0.03, rampTop: 0.14, rampDownStart: 0.86, rampEnd: 0.97,
      hasDivider: true, hasSideWalls: true, isFlyover: true, variant: 'neon', junctions,
    });

    // ---------------- HARBOR & DOCKS : wide industrial grid ----------------
    [-250, -100, 200, 330].forEach((z) => {
      this.lineRoad(400, z, 1100, z, { ...av(15), name: `dock_ew_${z}` });
    });
    [500, 640, 900, 1040].forEach((x) => {
      this.lineRoad(x, -260, x, 400, { ...av(15), name: `dock_ns_${x}` });
    });

    // ---------------- FAVELA SLUMS : winding narrow alleys climbing the hill ----------------
    const slumAlleys = [
      [[700, 520], [770, 640], [700, 760], [790, 890], [730, 1010], [800, 1120]],
      [[900, 570], [850, 700], [950, 810], [880, 950], [980, 1060], [940, 1180]],
      [[640, 700], [780, 690], [890, 760], [1010, 740], [1120, 810]],
      [[660, 900], [790, 960], [900, 1000], [1040, 980], [1160, 1050]],
      [[1060, 600], [1030, 760], [1110, 900], [1050, 1040], [1140, 1160]],
      [[760, 560], [880, 640], [1000, 600], [1140, 660], [1250, 740]],
    ];
    slumAlleys.forEach((pts, i) => this.splineRoad(pts, { ...tr(6.4, 'gully'), name: `slum_alley_${i}` }));

    // ---------------- EMERALD JUNGLE : muddy trails ----------------
    this.splineRoad([[-420, 520], [-520, 600], [-600, 540], [-720, 640], [-800, 740], [-700, 860], [-560, 900]], { ...tr(8.0), name: 'jungle_trail_a' });
    this.splineRoad([[-460, 700], [-580, 780], [-520, 900], [-640, 1000], [-800, 1070], [-940, 1040]], { ...tr(8.0), name: 'jungle_trail_b' });
    this.splineRoad([[-700, 560], [-860, 600], [-980, 700], [-1060, 840]], { ...tr(7.0), name: 'jungle_trail_c' });

    // ---------------- FROSTPEAK : ring road + main street ----------------
    this.splineRoad([[-320, -520], [-520, -500], [-700, -560], [-770, -690], [-610, -750], [-430, -700], [-320, -600]], { ...av(11), name: 'frost_ring' });
    this.lineRoad(-520, -500, -610, -750, { ...av(10), name: 'frost_main' });

    // ---------------- VINEWOOD LAKE scenic ring ----------------
    this.splineRoad(
      [[225, -520], [300, -455], [430, -455], [525, -535], [545, -690], [450, -775], [300, -775], [215, -700], [195, -600], [225, -520]],
      { width: 10.5, sidewalkW: 0.9, hasDivider: false, hasSideWalls: false, variant: 'avenue', junctions, name: 'lake_scenic_ring' }
    );

    // ---------------- DRIVING FUN: boost pads on the interstates ----------------
    const padSpots = [
      [470, 63, Math.PI * 1.5], [900, 70, Math.PI * 1.5], [1150, 76, Math.PI * 1.5],
      [-560, 78, Math.PI * 0.5], [-1000, 62, Math.PI * 0.5],
      [10, 520, Math.PI], [45, 700, Math.PI], [105, 900, Math.PI], [120, 1100, Math.PI],
    ];
    padSpots.forEach(([x, z, yaw]) => {
      const px = Math.cos(yaw);
      const pz = -Math.sin(yaw);
      this.addBoostPad(x + px * 6.6, z + pz * 6.6, yaw);
      this.addBoostPad(x - px * 6.6, z - pz * 6.6, yaw + Math.PI);
    });

    // ---------------- DRIVING FUN: stunt parks (kicker ramps) ----------------
    // desert dune park
    this.addRamp(-120, 700, Math.PI, 12, 20, 4.2);
    this.addRamp(-120, 745, 0, 12, 20, 4.2);
    this.addRamp(40, 860, Math.PI * 0.5, 12, 22, 5.0);
    this.addRamp(300, 700, Math.PI * 1.5, 12, 22, 5.0);
    this.addRamp(220, 1010, Math.PI, 14, 26, 6.0);
    // harbor yard
    this.addRamp(620, -180, Math.PI * 1.5, 12, 20, 4.2);
    this.addRamp(740, -180, Math.PI * 0.5, 12, 20, 4.2);
    this.addRamp(560, 290, Math.PI, 12, 22, 5.0);
    // neon district rooftop jump
    this.addRamp(-600, -220, Math.PI, 12, 20, 4.5);
    // core plaza
    this.addRamp(130, -190, Math.PI * 0.5, 11, 18, 3.6);

    // ---------------- ALLEYS (small gully roads) in every city, then join / cap every loose road end ----------------
    this.buildGullyNetwork(junctions);
    this.resolveDeadEnds(junctions);
  }

  // ===================================================================================
  //  MOUNTAINS: smooth switchback pass + a ring road, main street and alleys for every alpine town
  // ===================================================================================
  buildMountainNetwork(junctions) {
    const mt = (w = 9.5) => ({ width: w, sidewalkW: 0.8, hasDivider: false, hasSideWalls: false, variant: 'avenue', junctions, grade: true });
    const T = Object.fromEntries(MOUNTAIN_TOWNS.map((t) => [t.id, t]));
    const ringR = (t) => Math.min(58, t.r * 0.6);
    const ringPt = (t, fx, fz) => {
      const dx = fx - t.x, dz = fz - t.z, d = Math.hypot(dx, dz) || 1;
      return [t.x + (dx / d) * ringR(t), t.z + (dz / d) * ringR(t)];
    };

    // --- Mount Chiliad switchbacks: long smooth S-curves (min radius ~40m), graded <= 11%
    const sp = [];
    const z0 = -760, z1 = -1252;
    for (let z = z0; z >= z1; z -= 20) {
      const t = (z0 - z) / (z0 - z1);
      const env = Math.min(1, t * 5) * Math.min(1, (1 - t) * 5);
      sp.push([-30 + 92 * Math.sin(t * Math.PI * 2 * 1.4) * env, z]);
    }
    sp.push([-30, z1]);
    this.splineRoad(sp, { ...mt(11), name: 'mountain_serpentine' });

    // --- towns: ring road + cross streets + alleys (all ends land on the ring => no loose ends)
    MOUNTAIN_TOWNS.forEach((t) => {
      const R = ringR(t);
      const ring = [];
      for (let k = 0; k <= 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        ring.push([t.x + Math.cos(a) * R, t.z + Math.sin(a) * R]);
      }
      this.splineRoad(ring, { ...mt(9), name: `${t.id}_ring` });
      this.lineRoad(t.x - R, t.z, t.x + R, t.z, { ...mt(9.5), name: `${t.id}_main_ew` });
      this.lineRoad(t.x, t.z - R, t.x, t.z + R, { ...mt(9.5), name: `${t.id}_main_ns` });
      [-0.45, 0.45].forEach((f, i) => {
        const hx = Math.sqrt(1 - f * f) * R;
        this.lineRoad(t.x - hx, t.z + f * R, t.x + hx, t.z + f * R, { ...mt(5.6), variant: 'gully', sidewalkW: 0.6, name: `${t.id}_alley_${i}` });
        this.lineRoad(t.x + f * R, t.z - hx, t.x + f * R, t.z + hx, { ...mt(5.6), variant: 'gully', sidewalkW: 0.6, name: `${t.id}_lane_${i}` });
      });
    });

    // --- mountain links between towns and down to the lowlands
    const ep = (a, b) => ringPt(a, b.x, b.z);
    this.splineRoad([[-620, -760], [-585, -860], [-520, -950], [-470, -1020], ringPt(T.pinehaven, -620, -760)], { ...mt(10), name: 'link_pinehaven' });
    this.splineRoad([ep(T.pinehaven, T.alpenglow), [-560, -1120], [-680, -1140], [-790, -1115], ep(T.alpenglow, T.pinehaven)], { ...mt(9), name: 'link_alpenglow' });
    this.splineRoad([[440, -880], [432, -960], [410, -1040], ringPt(T.skyridge, 440, -880)], { ...mt(10), name: 'link_skyridge' });
    this.splineRoad([ep(T.summit, T.skyridge), [100, -1290], [220, -1250], [330, -1210], ep(T.skyridge, T.summit)], { ...mt(9), name: 'link_summit_skyridge' });
    this.splineRoad([ep(T.summit, T.pinehaven), [-120, -1260], [-250, -1200], [-350, -1140], ep(T.pinehaven, T.summit)], { ...mt(9), name: 'link_summit_pinehaven' });
    this.splineRoad([[660, -620], [790, -640], [920, -650], [1030, -640], ringPt(T.eagle, 660, -620)], { ...mt(10), name: 'link_eagle' });
    this.splineRoad([ep(T.eagle, T.coldwater), [1160, -720], [1150, -820], [1180, -930], ep(T.coldwater, T.eagle)], { ...mt(9), name: 'link_coldwater' });
  }

  // ===================================================================================
  //  ALLEYS: narrow gully roads threading between the avenues of every city (ends sit on avenues)
  // ===================================================================================
  buildGullyNetwork(junctions) {
    const g = (name) => ({ width: 6.0, sidewalkW: 0.7, hasDivider: false, hasSideWalls: false, variant: 'gully', junctions, name });
    // downtown (north half + far south, plus cross alleys between the E-W avenues)
    [-180, -60, 60, 180].forEach((x) => {
      this.lineRoad(x, -113, x, -7, g(`gully_nn_${x}`));
      this.lineRoad(x, 247, x, 333, g(`gully_ss_${x}`));
    });
    [-60, 60, 180].forEach((z) => this.lineRoad(-240, z, 240, z, g(`gully_ew_${z}`)));
    // desert casino city
    [720, 880, 1040].forEach((z) => this.lineRoad(-210, z, 330, z, g(`strip_alley_${z}`)));
    [-60, 120].forEach((x) => this.lineRoad(x, 640, x, 1120, g(`strip_lane_${x}`)));
    // RANGPUR: Station Road + Mandi Road avenues, market lanes (gali) in a tight grid
    const mav = (name) => ({ width: 12.0, sidewalkW: 1.6, hasDivider: false, hasSideWalls: false, variant: 'avenue', junctions, name });
    this.lineRoad(-1290, 1075, -1010, 1075, mav('meerut_delhi_road'));
    this.lineRoad(-1155, 935, -1155, 1225, mav('meerut_hapur_road'));
    [995, 1160].forEach((z) => this.lineRoad(-1290, z, -1020, z, g(`meerut_gali_ew_${z}`)));
    [-1235, -1075].forEach((x) => this.lineRoad(x, 935, x, 1225, g(`meerut_gali_ns_${x}`)));
    // harbor & docks
    [570, 970].forEach((x) => this.lineRoad(x, -250, x, 330, g(`dock_lane_${x}`)));
    [-175, 265].forEach((z) => this.lineRoad(500, z, 1040, z, g(`dock_alley_${z}`)));
    // neon district
    [-580, -740, -900].forEach((x) => this.lineRoad(x, -300, x, 330, g(`neon_lane_${x}`)));
    [-225, 265].forEach((z) => this.lineRoad(-500, z, -980, z, g(`neon_alley_${z}`)));
  }

  // ===================================================================================
  //  NO LOOSE ENDS: every road end is either joined to the nearest road ahead of it
  //  or finished with a proper turnaround circle.
  // ===================================================================================
  resolveDeadEnds(junctions) {
    const ends = this._roadEnds || [];
    const st = this._allStations || [];
    let linkId = 0;
    const unresolved = [];
    for (let n = 0; n < ends.length; n++) {
      const e = ends[n];
      let connected = false;
      // on a mountain shelf two roads that nearly touch must not get a stub link (it just overlaps both)
      const highEnd = getTerrainHeight(e.x, e.z) > 8;
      for (let k = 0; k < st.length; k++) {
        const q = st[k];
        if (q.rid === e.rid && Math.abs(q.i - e.idx) < 30) continue;
        if ((q.e || 0) > 2) continue;
        if (Math.hypot(q.x - e.x, q.z - e.z) < q.hw + (highEnd ? 17 : 9)) { connected = true; break; }
      }
      if (connected) continue;
      let best = null, bd = 1e9;
      for (let k = 0; k < st.length; k++) {
        const q = st[k];
        if (q.rid === e.rid && Math.abs(q.i - e.idx) < 40) continue;
        const dx = q.x - e.x, dz = q.z - e.z;
        const d = Math.hypot(dx, dz);
        if ((q.e || 0) > 0.4) continue; // never hang a link off a ramp (it would run under the deck)
        if (q.name && /express|overpass|flyover|bridge/.test(q.name)) continue;
        if (d < 14 || d > 280) continue;
        if ((dx * e.tx + dz * e.tz) / d < 0.55) continue;
        if (d < bd) { bd = d; best = q; }
      }
      if (best) {
        const dx = best.x - e.x, dz = best.z - e.z, d = Math.hypot(dx, dz);
        const L1 = Math.min(26, d * 0.3);
        const ap = Math.min(22, d * 0.3);
        this.splineRoad(
          [[e.x, e.z], [e.x + e.tx * L1, e.z + e.tz * L1], [best.x - (dx / d) * ap, best.z - (dz / d) * ap], [best.x, best.z]],
          { ...e.opts, junctions, noEnds: true, name: `link_${++linkId}_${e.name}` }
        );
      } else {
        unresolved.push(e);
      }
    }
    // whatever could not simply join the road ahead: frontage boulevards, long links, then a destination
    // (pier plaza / cul-de-sac colony / shop closing an alley) - never a bare stub
    finishDeadEnds(this, unresolved, junctions);
  }

  addTurnaround(e) {
    (this.turnarounds = this.turnarounds || []).push({ x: e.x, z: e.z, tx: e.tx, tz: e.tz, name: e.name, width: e.width, variant: e.opts && e.opts.variant });
    const R = Math.max(9, e.width * 0.9);
    const cx = e.x + e.tx * R * 0.7, cz = e.z + e.tz * R * 0.7;
    const y = getTerrainHeight(cx, cz) + 0.12;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 28), this.plazaMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(cx, y, cz);
    disc.receiveShadow = true;
    this.group.add(disc);
    const curb = new THREE.Mesh(new THREE.RingGeometry(R, R + 1.3, 28), this.sidewalkMat);
    curb.rotation.x = -Math.PI / 2;
    curb.position.set(cx, y + 0.06, cz);
    curb.receiveShadow = true;
    this.group.add(curb);
    // reflective bollards on the far half so it reads as a deliberate cul-de-sac
    const gBox = this.prims.box;
    const base = Math.atan2(e.tz, e.tx);
    for (let k = -3; k <= 3; k++) {
      const a = base + k * 0.4;
      this.structParts.push({ geo: gBox, color: k % 2 ? 0xf59e0b : 0xe2e8f0, pos: [cx + Math.cos(a) * (R + 0.7), y + 0.5, cz + Math.sin(a) * (R + 0.7)], rot: [0, 0, 0], scale: [0.28, 1.0, 0.28] });
    }
    this.collisionSamples.push({ x: cx, z: cz, r: R + 2.4 });
  }

  _deckNeighbors(gx, gz) {
    const key = gx * 100003 + gz;
    if (!this._dnCache) this._dnCache = new Map();
    const sz = this._gridVer;
    const e = this._dnCache.get(key);
    if (e && e.sz === sz) return e.lists;
    if (this._dnCache.size > 4000) this._dnCache.clear();
    const lists = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const l = this.deckGrid.get(`${gx + dx},${gz + dz}`);
        if (l && l.length) lists.push(l);
      }
    this._dnCache.set(key, { sz, lists });
    return lists;
  }

  getDeckHeight(x, z, refY = 0) {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    let bestY = -Infinity;

    const nl = this._deckNeighbors(gx, gz);
    {
      for (let li = 0; li < nl.length; li++) {
        const list = nl[li];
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

  // the 3x3 cells of wall lists around a cell, cached (string keys + Map lookups every call were a hot spot with many NPCs)
  _wallNeighbors(gx, gz) {
    const key = gx * 100003 + gz;
    let e = this._wnCache.get(key);
    if (e && e.ver === this._gridVer) return e.lists;
    if (this._wnCache.size > 900) this._wnCache.clear();
    const lists = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const l = this.wallGrid.get(`${gx + dx},${gz + dz}`);
        if (l && l.length) lists.push(l);
      }
    }
    this._wnCache.set(key, { ver: this._gridVer, lists });
    return lists;
  }

  // top of any road wall / median / barrier at (x,z) (pad = reach around it), -Infinity if none: lets walkers judge a vault
  wallTopAt(x, z, pad, refY) {
    let top = -Infinity;
    const lists = this._wallNeighbors(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize));
    for (let li = 0; li < lists.length; li++) {
      const list = lists[li];
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (refY + 1.6 < w.minY || refY > w.maxY) continue;
        const rx = x - w.cx, rz = z - w.cz;
        const lx = rx * w.cos - rz * w.sin, lz = rx * w.sin + rz * w.cos;
        if (Math.abs(lx) <= w.halfW + pad && Math.abs(lz) <= w.halfL + pad && w.maxY > top) top = w.maxY;
      }
    }
    return top;
  }

  resolveRoadColliders(x, z, radius = 1.55, refY = 0) {
    let newX = x;
    let newZ = z;
    let hit = false;
    const r2 = radius * radius;

    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1 && !hit) break; // nothing pushed us in pass 1: pass 2 would find the same nothing
      const lists = this._wallNeighbors(Math.floor(newX / this.cellSize), Math.floor(newZ / this.cellSize));
      for (let li = 0; li < lists.length; li++) {
        const list = lists[li];
        for (let i = 0; i < list.length; i++) {
          const w = list[i];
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

          if (dSq < r2) {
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

    return { x: newX, z: newZ, hit };
  }

  buildSampleGrid() {
    const C = 64;
    this._sampleCell = C;
    this._sampleGrid.clear();
    const samples = this.collisionSamples;
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      const k = `${Math.floor(sm.x / C)},${Math.floor(sm.z / C)}`;
      let l = this._sampleGrid.get(k);
      if (!l) this._sampleGrid.set(k, (l = []));
      l.push(sm);
    }
  }

  isNearCurvedRoad(wx, wz, extraPad = 4.5) {
    const C = this._sampleCell || 64;
    const gx = Math.floor(wx / C);
    const gz = Math.floor(wz / C);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const l = this._sampleGrid.get(`${gx + ox},${gz + oz}`);
        if (!l) continue;
        for (let i = 0; i < l.length; i++) {
          const s = l[i];
          const dx = wx - s.x;
          const dz = wz - s.z;
          const lim = s.r + extraPad;
          if (dx * dx + dz * dz < lim * lim) return true;
        }
      }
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