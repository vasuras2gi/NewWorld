import { streetVehicle } from './StreetVehicle';
import { COP_UNIFORM } from './HumanLooks';
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CharacterFactory } from './CharacterFactory';
import { seatSpec, applySeatPose, applyBikePose, REAL_SEAT, REAL_RIDE } from './SeatPose';
import { buildReal, realDamage, realGlassHit, seatDriver } from './RealVehicle';

export const VEHICLE_SPECS = {
  auto: { name: 'AUTO RICKSHAW', category: 'car', maxSpeed: 19, accel: 9, handling: 3.4, maxHp: 85, radius: 1.32 },
  scooter: { name: 'CITY SCOOTY', category: 'bike', maxSpeed: 24, accel: 13, handling: 4, maxHp: 60, radius: .85 },
  sports:  { name: 'SPORTS COUPE',   category: 'car',   maxSpeed: 48, accel: 25, handling: 3.1, maxHp: 110, radius: 1.9 },
  sedan:   { name: 'CITY SEDAN',     category: 'car',   maxSpeed: 35, accel: 17, handling: 2.7, maxHp: 120, radius: 1.9 },
  suv:     { name: 'HEAVY SUV',      category: 'car',   maxSpeed: 32, accel: 15, handling: 2.3, maxHp: 175, radius: 2.0 },
  taxi:    { name: 'CITY TAXI',      category: 'car',   maxSpeed: 37, accel: 18, handling: 2.8, maxHp: 125, radius: 1.9 },
  police:  { name: 'POLICE CRUISER', category: 'car',   maxSpeed: 46, accel: 23, handling: 3.0, maxHp: 165, radius: 1.9 },
  truck:   { name: 'BOX TRUCK',      category: 'car',   maxSpeed: 26, accel: 9,  handling: 1.7, maxHp: 240, radius: 2.5 },
  monster: { name: 'MONSTER TRUCK',  category: 'car',   maxSpeed: 42, accel: 22, handling: 2.4, maxHp: 260, radius: 2.3 },
  bike:    { name: 'SUPERBIKE',      category: 'bike',  maxSpeed: 58, accel: 34, handling: 3.9, maxHp: 75,  radius: 1.0 },
  plane:   { name: 'STUNT PLANE',    category: 'plane', maxSpeed: 82, accel: 30, handling: 2.6, maxHp: 140, radius: 3.2 },
  heli:    { name: 'CITY CHOPPER',   category: 'heli',  maxSpeed: 46, accel: 20, handling: 2.8, maxHp: 155, radius: 2.8 },
};

function tintHex(hex, mult = 1.0) {
  const c = new THREE.Color(hex);
  c.r = Math.min(1, c.r * mult);
  c.g = Math.min(1, c.g * mult);
  c.b = Math.min(1, c.b * mult);
  return c.getHex();
}

// Extrudes a 2D side-profile [z, y] along X-width with crisp automotive bevels!
// Front = -Z, Rear = +Z, Up = +Y
// Chaikin corner cutting on a closed outline: rounds every corner (bumpers, roof line, wheel arches)
function chaikinClosed(pts, iters = 2) {
  let p = pts;
  for (let k = 0; k < iters; k++) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = out;
  }
  return p;
}

function createSideExtrude(pointsZY, width, bevel = 0.07) {
  const pts = chaikinClosed(pointsZY, 2);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();

  // fuller, rounder flanks: the bevel is what curves the body sides in from the widest point
  const bv = Math.min(bevel * 2.0, width * 0.18);
  const innerW = Math.max(0.05, width - bv * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: bv > 0,
    bevelThickness: bv,
    bevelSize: bv * 0.6,
    bevelSegments: 4,
    curveSegments: 6,
  });
  geo.translate(0, 0, -innerW * 0.5);
  // Rotate -90 deg around Y -> shapeX maps to +Z (front=-Z, rear=+Z), depth maps to X!
  geo.rotateY(-Math.PI / 2);
  // smooth shading across the rounded profile, crisp only at real creases
  const smooth = toCreasedNormals(geo, Math.PI / 5);
  geo.dispose();
  return smooth;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

const _up = new THREE.Vector3(0, 1, 0);
const _dirv = new THREE.Vector3();
const _qq = new THREE.Quaternion();
const _ee = new THREE.Euler();
// cylinder part running from point a to point b (diameter d) for mergeVehicleParts
function tubePart(cyl, a, b, d, color) {
  _dirv.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _dirv.length();
  _qq.setFromUnitVectors(_up, _dirv.normalize());
  _ee.setFromQuaternion(_qq, 'XYZ');
  return { geo: cyl, color, pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [_ee.x, _ee.y, _ee.z], scale: [d, len, d] };
}

// Body paint material with a door-shaped hole: when the driver door swings open the solid lower side wall in
// front of the cabin is discarded (and the shell is drawn double-sided), so you see the real seats, floor and
// dashboard through the doorway instead of a second solid door panel.
function makeDoorCutMat(base, cut, deck) {
  const mat = base.clone();
  mat.side = THREE.DoubleSide;
  const open = { value: 0 };
  mat.userData.doorOpen = open;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uDoorOpen = open;
    sh.uniforms.uDoorCut = { value: new THREE.Vector4(cut[0], cut[1], cut[2], cut[3]) };
    sh.uniforms.uDeck = { value: new THREE.Vector4(deck[0], deck[1], deck[2], deck[3]) };
    sh.uniforms.uDeckTop = { value: deck[4] };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDoorP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDoorP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDoorP;\nuniform float uDoorOpen;\nuniform vec4 uDoorCut;\nuniform vec4 uDeck;\nuniform float uDeckTop;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.07, 0.075, 0.09);')
      .replace('void main() {', 'void main() {\n  if (vDoorP.y > uDeck.w && vDoorP.y < uDeckTop && abs(vDoorP.x) < uDeck.z && vDoorP.z > uDeck.x && vDoorP.z < uDeck.y) discard;\n  if (uDoorOpen > 0.5 && vDoorP.x < -0.78 && vDoorP.z > uDoorCut.x && vDoorP.z < uDoorCut.y && vDoorP.y > uDoorCut.z && vDoorP.y < uDoorCut.w) discard;');
  };
  mat.customProgramCacheKey = () => 'doorcut';
  return mat;
}

// shared canvas textures for the dashboard: instrument cluster (speedo + rev counter) and an infotainment/nav screen
let _dashTex = null;
function dashTextures() {
  if (_dashTex) return _dashTex;
  const mk = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d'); draw(x, w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  };
  const gauge = (x, cx, cy, r, max, step, redFrom) => {
    x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = '#05070a'; x.fill();
    x.lineWidth = 3; x.strokeStyle = '#475569'; x.stroke();
    for (let i = 0; i <= max; i += step) {
      const a = Math.PI * 0.75 + (i / max) * Math.PI * 1.5;
      const hot = redFrom && i >= redFrom;
      x.strokeStyle = hot ? '#ef4444' : '#e2e8f0'; x.lineWidth = 3;
      x.beginPath(); x.moveTo(cx + Math.cos(a) * r * 0.78, cy + Math.sin(a) * r * 0.78); x.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94); x.stroke();
    }
    const a = Math.PI * 0.75 + 0.32 * Math.PI * 1.5;
    x.strokeStyle = '#fb923c'; x.lineWidth = 4; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82); x.stroke();
    x.fillStyle = '#e2e8f0'; x.beginPath(); x.arc(cx, cy, 5, 0, 7); x.fill();
  };
  _dashTex = {
    cluster: mk(256, 96, (x, w, h) => {
      x.fillStyle = '#0a0d12'; x.fillRect(0, 0, w, h);
      gauge(x, 62, 50, 42, 260, 20); gauge(x, 194, 50, 42, 8, 1, 6.5);
      x.fillStyle = '#38bdf8'; x.font = 'bold 14px monospace'; x.textAlign = 'center'; x.fillText('D', 128, 30);
      x.fillStyle = '#22c55e'; x.fillRect(116, 44, 24, 6); x.fillStyle = '#facc15'; x.fillRect(116, 56, 24, 6);
    }),
    screen: mk(192, 112, (x, w, h) => {
      x.fillStyle = '#0b1b2e'; x.fillRect(0, 0, w, h);
      x.strokeStyle = '#1e3a5f'; x.lineWidth = 6;
      for (let i = 0; i < 7; i++) { x.beginPath(); x.moveTo(i * 34 - 10, 0); x.lineTo(i * 34 + 30, h); x.stroke(); }
      x.strokeStyle = '#3b82f6'; x.lineWidth = 5; x.beginPath(); x.moveTo(8, 100); x.lineTo(70, 64); x.lineTo(124, 70); x.lineTo(176, 22); x.stroke();
      x.fillStyle = '#f8fafc'; x.beginPath(); x.moveTo(124, 70); x.lineTo(116, 84); x.lineTo(132, 84); x.fill();
      x.fillStyle = '#e2e8f0'; x.font = 'bold 12px monospace'; x.fillText('18:05   21C', 8, 14);
    }),
  };
  return _dashTex;
}

// Self-contained high-speed non-indexed merger -> crisp faceted normals + zero draw-call bloat!
const _rbCache = new Map();
function roundedPanel(sx, sy, sz) {
  const r = Math.min(0.1, Math.min(sx, sy, sz) * 0.32);
  const key = sx.toFixed(2) + ',' + sy.toFixed(2) + ',' + sz.toFixed(2);
  let geo = _rbCache.get(key);
  if (!geo) { geo = new RoundedBoxGeometry(sx, sy, sz, 2, r); _rbCache.set(key, geo); }
  return geo;
}

function mergeVehicleParts(inParts) {
  // big box panels get softly rounded edges instead of razor-sharp cube corners
  const parts = inParts.map((p) => {
    if (!p.geo || !p.geo.userData?.unitBox || !p.scale) return p;
    const [sx, sy, sz] = p.scale;
    const mn = Math.min(sx, sy, sz);
    if (mn < 0.16 || Math.max(sx, sy, sz) < 0.55) return p;
    return { ...p, geo: roundedPanel(sx, sy, sz), scale: null };
  });
  let totalVerts = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    totalVerts += g.index ? g.index.count : g.attributes.position.count;
  }

  const outPos = new Float32Array(totalVerts * 3);
  const outCol = new Float32Array(totalVerts * 3);
  let vOffset = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;
    const pAttr = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : pAttr.count;

    _pos.set(p.pos ? p.pos[0] : 0, p.pos ? p.pos[1] : 0, p.pos ? p.pos[2] : 0);
    _e.set(p.rot ? p.rot[0] : 0, p.rot ? p.rot[1] : 0, p.rot ? p.rot[2] : 0, 'XYZ');
    _q.setFromEuler(_e);
    _scl.set(p.scale ? p.scale[0] : 1, p.scale ? p.scale[1] : 1, p.scale ? p.scale[2] : 1);
    _m4.compose(_pos, _q, _scl);

    _col.setHex(p.color ?? 0xffffff);
    const shade = p.shade ?? 1.0;
    const cr = Math.min(1, _col.r * shade);
    const cg = Math.min(1, _col.g * shade);
    const cb = Math.min(1, _col.b * shade);

    for (let k = 0; k < count; k++) {
      const vi = idx ? idx.getX(k) : k;
      const o3 = (vOffset + k) * 3;
      _v.fromBufferAttribute(pAttr, vi).applyMatrix4(_m4);
      outPos[o3] = _v.x;
      outPos[o3 + 1] = _v.y;
      outPos[o3 + 2] = _v.z;
      outCol[o3] = cr;
      outCol[o3 + 1] = cg;
      outCol[o3 + 2] = cb;
    }
    vOffset += count;
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  // smooth across shallow angles (rounded bevels / curved panels), keep hard edges on sharp creases
  const out = toCreasedNormals(merged, 0.72);
  out.computeBoundingSphere();
  return out;
}

// Detailed Multi-Spoke Low-Poly Wheel with Deep Rim, Tire Sidewall & Red Brake Caliper!
function buildDetailedWheelGeo(radius, width, rimColor = 0xdbe2ea, caliperColor = 0xdc2626) {
  const tire = new THREE.CylinderGeometry(radius, radius, width, 14);
  tire.rotateZ(Math.PI / 2);

  const outerRim = new THREE.CylinderGeometry(radius * 0.65, radius * 0.65, width * 1.03, 10);
  outerRim.rotateZ(Math.PI / 2);

  const innerDish = new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 1.05, 10);
  innerDish.rotateZ(Math.PI / 2);

  const hub = new THREE.CylinderGeometry(radius * 0.22, radius * 0.22, width * 1.12, 8);
  hub.rotateZ(Math.PI / 2);

  const spokeBox = new THREE.BoxGeometry(width * 1.08, radius * 1.12, radius * 0.13);
  const caliper = new THREE.BoxGeometry(width * 0.65, radius * 0.34, radius * 0.22);

  const parts = [
    { geo: tire, color: 0x16181c },
    { geo: outerRim, color: rimColor },
    { geo: innerDish, color: 0x1f242c },
    { geo: hub, color: tintHex(rimColor, 0.85) },
    { geo: caliper, color: caliperColor, pos: [0, radius * 0.18, -radius * 0.28] },
  ];

  // 5 Crisp Alloy Spokes
  for (let i = 0; i < 5; i++) {
    parts.push({
      geo: spokeBox,
      color: rimColor,
      rot: [(i / 5) * Math.PI, 0, 0],
    });
  }

  return mergeVehicleParts(parts);
}

export class VehicleFactory {
  static geos = null;
  static mats = null;
  static wheelGeo = null;
  static policeWheelGeo = null;
  static monsterWheelGeo = null;
  static bikeWheelGeo = null;

  static initAssets() {
    if (this.geos) return;

    // Sculpted Extruded Car Lower Chassis & Cabin Silhouettes!
    const sportsLower = createSideExtrude([
      [-2.28, 0.26], [-2.22, 0.54], [-1.72, 0.68], [-0.92, 0.78],
      [ 1.25, 0.84], [ 2.18, 0.82], [ 2.26, 0.56], [ 2.16, 0.28],
      [ 1.72, 0.24], [ 1.66, 0.58], [ 1.06, 0.58], [ 1.00, 0.24], // Rear wheel well cutout
      [-1.00, 0.24], [-1.06, 0.58], [-1.66, 0.58], [-1.72, 0.24], // Front wheel well cutout
    ], 2.02, 0.08);

    const sportsCabin = createSideExtrude([
      [-0.86, 0.76], [-0.18, 1.23], [0.72, 1.23], [1.56, 0.82],
    ], 1.56, 0.07);

    const sedanLower = createSideExtrude([
      [-2.24, 0.28], [-2.22, 0.64], [-1.96, 0.74], [-0.88, 0.82],
      [ 1.32, 0.86], [ 2.20, 0.82], [ 2.24, 0.54], [ 2.18, 0.28],
      [ 1.72, 0.26], [ 1.66, 0.60], [ 1.06, 0.60], [ 1.00, 0.26],
      [-1.00, 0.26], [-1.06, 0.60], [-1.66, 0.60], [-1.72, 0.26],
    ], 2.00, 0.07);

    const sedanCabin = createSideExtrude([
      [-0.88, 0.80], [-0.42, 1.38], [0.84, 1.38], [1.34, 0.84],
    ], 1.62, 0.06);

    const suvLower = createSideExtrude([
      [-2.24, 0.34], [-2.22, 0.84], [-1.98, 0.94], [-0.90, 0.98],
      [ 2.18, 0.98], [ 2.24, 0.62], [ 2.18, 0.34],
      [ 1.74, 0.32], [ 1.68, 0.68], [ 1.06, 0.68], [ 1.00, 0.32],
      [-1.00, 0.32], [-1.06, 0.68], [-1.68, 0.68], [-1.74, 0.32],
    ], 2.08, 0.07);

    const suvCabin = createSideExtrude([
      [-0.92, 0.96], [-0.52, 1.62], [1.86, 1.62], [2.10, 0.96],
    ], 1.74, 0.06);

    const bikeFairing = createSideExtrude([
      [-1.12, 0.74], [-0.74, 1.08], [-0.18, 0.98], [0.22, 0.82],
      [ 1.08, 0.94], [ 0.92, 0.72], [ 0.20, 0.56], [-0.48, 0.42], [-0.92, 0.56],
    ], 0.46, 0.05);

    this.geos = {
      sportsLower,
      sportsCabin,
      sedanLower,
      sedanCabin,
      suvLower,
      suvCabin,
      bikeFairing,
      hoodSports: createSideExtrude([[-2.18, 0.0], [-1.72, 0.14], [-0.88, 0.20], [-0.88, 0.10], [-2.18, -0.04]], 1.56, 0.03),
      hoodSedan:  createSideExtrude([[-2.14, 0.0], [-1.88, 0.09], [-0.86, 0.14], [-0.86, 0.05], [-2.14, -0.04]], 1.58, 0.03),
      doorPanel: new THREE.BoxGeometry(0.08, 0.52, 1.24),
      doorGlass: new THREE.BoxGeometry(0.04, 0.38, 1.04),
      doorHandle: new THREE.BoxGeometry(0.045, 0.036, 0.16),
      mirror: new THREE.BoxGeometry(0.20, 0.10, 0.13),
      spoilerWing: new THREE.BoxGeometry(1.98, 0.06, 0.30),
      spoilerStrut: new THREE.BoxGeometry(0.06, 0.26, 0.18),
      wheelRing: new THREE.TorusGeometry(0.5, 0.075, 6, 16),
      taxiSign: new THREE.BoxGeometry(0.68, 0.22, 0.24),
      siren: new THREE.BoxGeometry(0.52, 0.14, 0.22),
      box: (() => { const b = new THREE.BoxGeometry(1, 1, 1); b.userData.unitBox = true; return b; })(),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      cone: new THREE.ConeGeometry(0.5, 1, 10),
      rotorBlade: new THREE.BoxGeometry(8.2, 0.05, 0.28),
      tailBlade: new THREE.BoxGeometry(0.06, 1.55, 0.16),
      propBlade: new THREE.BoxGeometry(2.15, 0.16, 0.05),
    };

    // High-Detail 5-Spoke Alloy Wheels + Red Brake Calipers
    this.wheelGeo = buildDetailedWheelGeo(0.36, 0.28, 0xdbe2ea, 0xef4444);
    this.policeWheelGeo = buildDetailedWheelGeo(0.36, 0.28, 0x2a313d, 0x38bdf8);
    this.monsterWheelGeo = buildDetailedWheelGeo(0.76, 0.54, 0xe2e8f0, 0xf97316);
    this.bikeWheelGeo = buildDetailedWheelGeo(0.35, 0.16, 0x38bdf8, 0xfacc15);

    this.mats = {
      bodyStandard: new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        flatShading: false,
        roughness: 0.32,
        metalness: 0.38,
        clearcoat: 0.72,
        clearcoatRoughness: 0.16,
      }),
      bodySports: new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        flatShading: false,
        roughness: 0.20,
        metalness: 0.58,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
      wheel: new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: false,
        roughness: 0.52,
        metalness: 0.55,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x3a5068,
        flatShading: false,
        roughness: 0.05,
        metalness: 0.1,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
      }),
      rotor: new THREE.MeshStandardMaterial({
        color: 0x1e242c,
        flatShading: false,
        roughness: 0.35,
        metalness: 0.7,
      }),
      wreck: new THREE.MeshStandardMaterial({
        color: 0x1b1b1d,
        flatShading: false,
        roughness: 0.96,
        metalness: 0.1,
      }),
      sharedHead: new THREE.MeshBasicMaterial({ color: 0xfff8d6, toneMapped: false }),
      sharedTailDim: new THREE.MeshBasicMaterial({ color: 0xb91c1c }),
      sharedTailBrake: new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false }),
      afterburner: new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }),
    };
  }

  // ---- motorcycles: three real-world styles (sport / cruiser / classic roadster) ---------------------
  // every variant keeps the same rider contact points (seat ~0.88, grips ~(Â±0.4,1.04,-0.6), pegs ~(Â±0.26,0.36,0.08))
  // so the player / NPC rider pose fits all of them. Front = -Z.
  static bikeGeo(name) {
    this._bg = this._bg || {};
    if (this._bg[name]) return this._bg[name];
    const P = {
      // sport: full fairing (nose + screen + belly pan), tank, tail cowl
      sportFairing: [[-1.02, 0.88], [-0.97, 0.97], [-0.86, 1.03], [-0.74, 1.16], [-0.60, 1.14], [-0.52, 1.01], [-0.47, 0.86], [-0.52, 0.70], [-0.66, 0.64], [-0.80, 0.72], [-0.92, 0.78]],
      sportTank: [[-0.58, 1.00], [-0.46, 1.09], [-0.20, 1.14], [0.06, 1.10], [0.24, 1.00], [0.26, 0.88], [0.06, 0.74], [-0.30, 0.70], [-0.52, 0.80]],
      sportTail: [[0.12, 0.88], [0.40, 0.86], [0.78, 0.92], [1.02, 1.03], [1.16, 1.08], [1.22, 1.02], [1.08, 0.90], [0.80, 0.80], [0.40, 0.76], [0.14, 0.78]],
      // cruiser / classic: teardrop tank, deep fenders
      tearTank: [[-0.62, 0.98], [-0.50, 1.08], [-0.22, 1.16], [0.10, 1.12], [0.26, 1.00], [0.16, 0.88], [-0.14, 0.82], [-0.46, 0.84]],
      roadTank: [[-0.50, 1.00], [-0.38, 1.09], [-0.14, 1.12], [0.12, 1.07], [0.18, 0.96], [0.0, 0.88], [-0.30, 0.86], [-0.46, 0.90]],
      fenderF: [[-1.28, 0.62], [-1.22, 0.78], [-1.06, 0.86], [-0.86, 0.84], [-0.70, 0.74], [-0.70, 0.66], [-0.86, 0.76], [-1.06, 0.78], [-1.20, 0.66]],
      fenderR: [[0.52, 0.80], [0.70, 0.86], [1.00, 0.86], [1.24, 0.74], [1.34, 0.60], [1.26, 0.60], [1.16, 0.70], [0.98, 0.78], [0.70, 0.78]],
    };
    const W = { sportFairing: 0.32, sportTank: 0.28, sportTail: 0.19, tearTank: 0.34, roadTank: 0.28, fenderF: 0.20, fenderR: 0.26 };
    this._bg[name] = createSideExtrude(P[name], W[name], 0.05);
    return this._bg[name];
  }

  static bikeWheel(variant, front) {
    this._bw = this._bw || {};
    const k = variant + (front ? 'F' : 'R');
    if (this._bw[k]) return this._bw[k];
    const cfg = {
      sport: { rim: 0x2a313b, cal: 0xe11d48, wf: 0.15, wr: 0.20 },
      cruiser: { rim: 0xe2e8f0, cal: 0x4b5563, wf: 0.14, wr: 0.22 },
      classic: { rim: 0xc5ccd6, cal: 0x4b5563, wf: 0.13, wr: 0.17 },
    }[variant];
    this._bw[k] = buildDetailedWheelGeo(0.35, front ? cfg.wf : cfg.wr, cfg.rim, cfg.cal);
    return this._bw[k];
  }

  static createBike(colorHex, sharedLights, variant = 'sport') {
    if (!['sport', 'cruiser', 'classic'].includes(variant)) variant = 'sport';
    const g = this.geos;
    const m = this.mats;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const trim = 0x12161d, black = 0x0b0e13, steel = 0xaab3c0, chrome = 0xdfe5ec, gold = 0xe0a526, rubber = 0x1a1d22;
    const tube = (a, b, d, color) => tubePart(g.cyl, a, b, d, color);
    const disc = (x, y, z, d, th, color) => ({ geo: g.cyl, color, pos: [x, y, z], rot: [0, 0, Math.PI / 2], scale: [d, th, d] });
    const box = (x, y, z, sx, sy, sz, color, rot) => ({ geo: g.box, color, pos: [x, y, z], rot, scale: [sx, sy, sz] });
    const parts = [];
    const AX_F = [0, 0.35, -0.96], AX_R = [0, 0.35, 0.94];

    // ---- shared running gear ----
    // swingarm (aluminium) + chain + sprockets
    for (const s of [-1, 1]) parts.push(tube([s * 0.14, 0.48, 0.30], [s * 0.115, 0.35, 0.94], variant === 'sport' ? 0.075 : 0.06, variant === 'sport' ? 0xc3cad4 : trim));
    parts.push(tube([0.10, 0.47, 0.30], [0.10, 0.35, 0.94], 0.022, 0x2b3038));
    parts.push(tube([0.10, 0.37, 0.30], [0.10, 0.31, 0.94], 0.022, 0x2b3038));
    parts.push(disc(0.095, 0.35, 0.94, 0.24, 0.02, steel), disc(0.095, 0.42, 0.30, 0.13, 0.02, steel));
    // brake rotors + calipers
    parts.push(disc(-0.085, 0.35, -0.96, 0.40, 0.014, 0xc9d0d9), disc(0.085, 0.35, -0.96, 0.40, 0.014, 0xc9d0d9));
    parts.push(disc(-0.075, 0.35, 0.94, 0.28, 0.014, 0xc9d0d9));
    parts.push(box(0.105, 0.50, -0.90, 0.045, 0.10, 0.10, variant === 'sport' ? 0xe11d48 : 0x4b5563));
    parts.push(box(-0.105, 0.50, -0.90, 0.045, 0.10, 0.10, variant === 'sport' ? 0xe11d48 : 0x4b5563));
    // foot pegs, rear brake pedal, side stand bracket
    parts.push(box(-0.27, 0.36, 0.08, 0.06, 0.03, 0.22, steel), box(0.27, 0.36, 0.08, 0.06, 0.03, 0.22, steel));
    parts.push(tube([-0.14, 0.44, 0.1], [-0.27, 0.37, 0.08], 0.03, trim), tube([0.14, 0.44, 0.1], [0.27, 0.37, 0.08], 0.03, trim));
    // number plate on a short tail hanger
    parts.push(box(0, 0.80, 1.40, 0.22, 0.14, 0.015, 0xf4f4ee, [0.55, 0, 0]));

    let lensGeo, lensPos, tailPos, tailGeo;

    if (variant === 'sport') {
      parts.push({ geo: this.bikeGeo('sportFairing'), color: colorHex });
      parts.push({ geo: this.bikeGeo('sportTank'), color: colorHex, shade: 0.92 });
      parts.push({ geo: this.bikeGeo('sportTail'), color: colorHex, shade: 0.74 });
      // contrast: dark belly pan + engine bottom, white tank stripe, seat
      parts.push(box(0, 0.47, -0.04, 0.30, 0.30, 0.48, 0x2a313c)); // crankcase
      parts.push({ geo: g.box, color: 0x3a424d, pos: [0, 0.70, -0.16], rot: [-0.3, 0, 0], scale: [0.24, 0.22, 0.34] }); // cylinder head
      parts.push(box(0, 0.30, -0.02, 0.22, 0.07, 0.40, 0x1a1f27)); // sump
      parts.push(tube([0.06, 0.68, -0.40], [0.17, 0.34, -0.26], 0.05, steel)); // exhaust headers
      parts.push(tube([-0.06, 0.68, -0.40], [-0.17, 0.34, -0.26], 0.05, steel));
      for (const s of [-1, 1]) parts.push(tube([s * 0.13, 0.96, -0.66], [s * 0.12, 0.60, 0.30], 0.06, 0xc3cad4)); // frame spars
      parts.push(box(0, 1.135, -0.18, 0.06, 0.018, 0.50, 0xf8fafc, [0.03, 0, 0]));
      parts.push(box(0, 0.865, 0.42, 0.27, 0.07, 0.70, trim, [0.02, 0, 0]));
      parts.push(box(0, 0.93, 0.98, 0.19, 0.05, 0.36, trim, [-0.2, 0, 0]));
      // fork: black sliders + gold USD stanchions, triple clamp, clip-ons, mirrors
      for (const s of [-1, 1]) {
        parts.push(tube([s * 0.10, 0.35, -0.96], [s * 0.095, 0.66, -0.84], 0.085, trim));
        parts.push(tube([s * 0.095, 0.66, -0.84], [s * 0.085, 1.00, -0.70], 0.06, gold));
        parts.push(tube([s * 0.075, 1.0, -0.70], [s * 0.41, 1.04, -0.60], 0.032, trim));
        parts.push(tube([s * 0.36, 1.035, -0.61], [s * 0.45, 1.045, -0.585], 0.042, rubber));
        parts.push(tube([s * 0.30, 1.12, -0.70], [s * 0.32, 1.22, -0.68], 0.018, trim));
        parts.push(box(s * 0.34, 1.235, -0.67, 0.12, 0.07, 0.02, 0x9fb3c8));
      }
      parts.push(box(0, 0.99, -0.72, 0.30, 0.05, 0.10, trim));
      // front mudguard + underseat exhaust with steel can, rear shock, radiator duct
      parts.push({ geo: this.bikeGeo('fenderF'), color: colorHex });
      parts.push(tube([0.17, 0.34, -0.26], [0.20, 0.38, 0.62], 0.06, steel));
      parts.push(tube([0.20, 0.40, 0.55], [0.17, 0.62, 1.20], 0.12, 0xb7c0cc));
      parts.push(tube([0.17, 0.62, 1.20], [0.165, 0.635, 1.235], 0.085, black));
      parts.push(tube([0, 0.50, 0.46], [0, 0.82, 0.30], 0.06, 0xe11d48));
      parts.push(box(0, 0.60, -0.50, 0.22, 0.20, 0.05, 0x0f172a));
      lensGeo = new THREE.BoxGeometry(0.24, 0.07, 0.05); lensPos = [0, 0.925, -1.025];
      tailGeo = new THREE.BoxGeometry(0.24, 0.06, 0.05); tailPos = [0, 1.02, 1.30];
      // windscreen
      const glassMesh = new THREE.Mesh(mergeVehicleParts([{ geo: g.box, color: 0xffffff, pos: [0, 1.20, -0.69], rot: [0.95, 0, 0], scale: [0.30, 0.22, 0.025] }]), m.glass);
      bodyGroup.add(glassMesh);
    } else if (variant === 'cruiser') {
      // teardrop tank, wide pull-back bars, deep valanced fenders, V-twin, twin chrome pipes
      parts.push({ geo: this.bikeGeo('tearTank'), color: colorHex });
      parts.push({ geo: this.bikeGeo('fenderF'), color: colorHex });
      parts.push({ geo: this.bikeGeo('fenderR'), color: colorHex });
      parts.push(box(0, 0.855, 0.34, 0.36, 0.08, 0.56, trim, [0.04, 0, 0]));
      parts.push(box(0, 0.925, 0.50, 0.30, 0.06, 0.26, 0x2b1d14, [-0.1, 0, 0]));
      // V-twin: two finned cylinders over a crankcase
      parts.push(box(0, 0.42, -0.03, 0.34, 0.30, 0.40, 0x2a313b));
      for (const [zz, rx] of [[-0.20, -0.55], [0.14, 0.55]]) {
        parts.push({ geo: g.cyl, color: 0x6b7280, pos: [0, 0.62, zz], rot: [rx, 0, 0], scale: [0.20, 0.30, 0.20] });
        for (let f = 0; f < 4; f++) {
          const t = 0.03 + f * 0.05;
          parts.push({ geo: g.cyl, color: steel, pos: [0, 0.62 + Math.cos(rx) * t, zz + Math.sin(rx) * t], rot: [rx, 0, 0], scale: [0.27, 0.014, 0.27] });
        }
      }
      parts.push(box(0, 0.80, -0.04, 0.13, 0.08, 0.16, 0x9aa4b0));
      // chrome forks with shrouds, bars, round mirrors
      for (const s of [-1, 1]) {
        parts.push(tube([s * 0.10, 0.35, -0.96], [s * 0.095, 0.62, -0.80], 0.07, chrome));
        parts.push(tube([s * 0.095, 0.62, -0.80], [s * 0.085, 1.0, -0.64], 0.055, chrome));
        parts.push(tube([s * 0.07, 0.99, -0.66], [s * 0.20, 1.13, -0.56], 0.03, chrome));
        parts.push(tube([s * 0.20, 1.13, -0.56], [s * 0.42, 1.06, -0.60], 0.03, chrome));
        parts.push(tube([s * 0.36, 1.07, -0.59], [s * 0.46, 1.055, -0.595], 0.042, rubber));
        parts.push(tube([s * 0.30, 1.10, -0.585], [s * 0.34, 1.21, -0.57], 0.016, chrome));
        parts.push({ geo: g.cyl, color: chrome, pos: [s * 0.36, 1.225, -0.565], rot: [Math.PI / 2, 0, 0], scale: [0.10, 0.025, 0.10] });
      }
      parts.push(tube([0, 0.96, -0.74], [0, 1.0, -0.66], 0.2, black)); // headlight nacelle
      parts.push({ geo: g.cyl, color: chrome, pos: [0, 0.97, -0.92], rot: [Math.PI / 2, 0, 0], scale: [0.30, 0.16, 0.30] });
      // twin pipes on the right + twin chrome shocks
      parts.push(tube([0.23, 0.47, -0.26], [0.29, 0.57, 1.18], 0.10, chrome));
      parts.push(tube([0.21, 0.35, -0.24], [0.25, 0.41, 1.14], 0.11, chrome));
      parts.push(tube([0.26, 0.57, 1.18], [0.265, 0.575, 1.22], 0.075, black));
      for (const s of [-1, 1]) parts.push(tube([s * 0.19, 0.42, 0.94], [s * 0.18, 0.82, 0.70], 0.05, chrome));
      lensGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.05, 14); lensGeo.rotateX(Math.PI / 2); lensPos = [0, 0.97, -1.0];
      tailGeo = new THREE.BoxGeometry(0.18, 0.07, 0.05); tailPos = [0, 0.80, 1.38];
    } else {
      // classic roadster (single-cylinder, round lamp, flat seat, chrome pipe)
      parts.push({ geo: this.bikeGeo('roadTank'), color: colorHex });
      parts.push(box(0, 1.125, -0.17, 0.05, 0.016, 0.34, 0xf8fafc, [0.03, 0, 0]));
      parts.push(box(0, 0.865, 0.45, 0.30, 0.07, 0.86, trim, [0.0, 0, 0]));
      parts.push({ geo: this.bikeGeo('fenderF'), color: 0xc5ccd6 });
      parts.push({ geo: this.bikeGeo('fenderR'), color: 0xc5ccd6 });
      // single-cylinder engine: finned barrel + head over a crankcase
      parts.push(box(0, 0.44, -0.02, 0.32, 0.28, 0.44, 0x2f3640));
      parts.push({ geo: g.cyl, color: 0x6b7280, pos: [0, 0.70, -0.10], rot: [-0.22, 0, 0], scale: [0.20, 0.34, 0.20] });
      for (let f = 0; f < 5; f++) parts.push({ geo: g.cyl, color: steel, pos: [0, 0.60 + f * 0.05, -0.10 - f * 0.011], rot: [-0.22, 0, 0], scale: [0.27, 0.014, 0.27] });
      parts.push(box(0, 0.88, -0.17, 0.22, 0.10, 0.22, 0x3a424d));
      // forks, wide flat bars, mirrors
      for (const s of [-1, 1]) {
        parts.push(tube([s * 0.10, 0.35, -0.96], [s * 0.095, 0.64, -0.82], 0.07, chrome));
        parts.push(tube([s * 0.095, 0.64, -0.82], [s * 0.085, 1.0, -0.68], 0.055, steel));
        parts.push(tube([s * 0.07, 1.0, -0.68], [s * 0.42, 1.04, -0.60], 0.03, chrome));
        parts.push(tube([s * 0.36, 1.035, -0.61], [s * 0.46, 1.045, -0.585], 0.042, rubber));
        parts.push(tube([s * 0.28, 1.04, -0.62], [s * 0.30, 1.16, -0.62], 0.016, chrome));
        parts.push({ geo: g.cyl, color: chrome, pos: [s * 0.30, 1.18, -0.62], rot: [Math.PI / 2, 0, 0], scale: [0.09, 0.02, 0.09] });
      }
      parts.push({ geo: g.cyl, color: chrome, pos: [0, 0.95, -0.88], rot: [Math.PI / 2, 0, 0], scale: [0.27, 0.15, 0.27] });
      parts.push(tube([0, 0.93, -0.80], [0, 0.99, -0.69], 0.14, black));
      // single pipe + twin shocks
      parts.push(tube([0.20, 0.38, -0.22], [0.225, 0.42, 0.7], 0.085, chrome));
      parts.push(tube([0.225, 0.43, 0.55], [0.23, 0.50, 1.22], 0.13, chrome));
      parts.push(tube([0.23, 0.50, 1.22], [0.23, 0.505, 1.26], 0.09, black));
      for (const s of [-1, 1]) parts.push(tube([s * 0.17, 0.42, 0.94], [s * 0.16, 0.84, 0.74], 0.05, steel));
      lensGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.05, 14); lensGeo.rotateX(Math.PI / 2); lensPos = [0, 0.95, -0.97];
      tailGeo = new THREE.BoxGeometry(0.16, 0.06, 0.05); tailPos = [0, 0.86, 1.31];
    }

    const bodyMesh = new THREE.Mesh(mergeVehicleParts(parts), m.bodySports);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const headLightMat = sharedLights
      ? m.sharedHead
      : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 1.1 });
    const brakeLightMat = sharedLights
      ? m.sharedTailDim
      : new THREE.MeshStandardMaterial({ color: 0x991111, emissive: 0xff1111, emissiveIntensity: 0.45 });

    const headLightMesh = new THREE.Mesh(lensGeo, headLightMat);
    headLightMesh.position.set(...lensPos);
    const tailLightMesh = new THREE.Mesh(tailGeo, brakeLightMat);
    tailLightMesh.position.set(...tailPos);
    bodyGroup.add(headLightMesh, tailLightMesh);

    const wheels = [];
    const frontWheelPivots = [];
    [[0, 0.35, -0.96, true], [0, 0.35, 0.94, false]].forEach(([wx, wy, wz, isFront]) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheelMesh = new THREE.Mesh(this.bikeWheel(variant, isFront), m.wheel);
      pivot.add(wheelMesh);
      root.add(pivot);
      wheels.push(wheelMesh);
      if (isFront) frontWheelPivots.push(pivot);
    });

    root.userData = {
      type: 'bike',
      variant,
      colorHex,
      bodyGroup,
      bodyMesh,
      hoodMesh: null,
      doorMesh: null,
      baseBodyMat: m.bodySports,
      hoodPivot: null,
      driverDoorPivot: null,
      headLightMesh,
      tailLightMesh,
      headLightMat,
      brakeLightMat,
      sharedLights,
      wheels,
      frontWheelPivots,
      propeller: null,
      mainRotor: null,
      tailRotor: null,
      afterburner: null,
    };
    return root;
  }

  // delivery box truck: cab at the front (-z), cargo box behind, three axles. Same userData contract as the cars.
  // rider for AI-controlled bikes: the same rig as the car drivers, leaning forward over the tank
  static addBikeRider(bikeRoot) {
    // full-size rig, hips on the seat, feet on the pegs, hands on the bars (the old car-driver figure floated
    // above the tank with its arms out as if holding a steering wheel)
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const rig = CharacterFactory.createHumanoid({
      role: 'npc',
      gender: Math.random() < 0.2 ? 'female' : 'male',
      age: 'adult',
      job: 'rider',
      shirtColor: pick([0x111827, 0x1f2937, 0x7f1d1d, 0x1e3a8a, 0x14532d, 0x334155, 0xf1f5f9]),
      pantsColor: pick([0x111827, 0x1f2937, 0x1e3a8a, 0x292524]),
      skinColor: pick([0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524]),
      hairColor: pick([0x1c1614, 0x4a3222, 0x222222]),
      hasGlasses: Math.random() < 0.3,
    });
    const d = new THREE.Group();
    d.add(rig.group);
    rig.ride = REAL_RIDE[bikeRoot.userData.variant] || null;
    applyBikePose(rig, 0.45, 0);
    d.userData.rig = rig;
    bikeRoot.add(d);
    bikeRoot.userData.driver = d;
    return d;
  }

  static createTruck(colorHex, sharedLights) {
    const g = this.geos;
    const m = this.mats;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);
    const trim = 0x14181f, chrome = 0xcbd5e1;
    const cargoCol = [0xf1f5f9, 0xe2e8f0, 0xfef3c7, 0xdbeafe][Math.floor(Math.random() * 4)];
    const stripe = colorHex;
    const parts = [
      // chassis rails + fuel tank + cross members
      { geo: g.box, color: trim, pos: [0, 0.72, 0.4], scale: [1.5, 0.26, 7.0] },
      { geo: g.cyl, color: 0x6b7280, pos: [-0.98, 0.7, 0.2], rot: [Math.PI / 2, 0, 0], scale: [0.34, 0.9, 0.34] },
      // cab: lower body, roof, hood-less cab-over shape, visor
      { geo: g.box, color: colorHex, pos: [0, 1.28, -2.55], scale: [2.3, 1.1, 1.9] },
      { geo: g.box, color: colorHex, pos: [0, 2.1, -2.35], scale: [2.3, 0.7, 1.5] },
      { geo: g.box, color: colorHex, pos: [0, 2.52, -2.3], scale: [2.34, 0.1, 1.7] },
      { geo: g.box, color: trim, pos: [0, 2.46, -3.18], scale: [2.3, 0.1, 0.34] },
      // tinted cab glass painted onto the body so it always reads (the transparent glass mesh sits on top)
      { geo: g.box, color: 0x1e3a5f, pos: [0, 2.12, -3.12], scale: [2.0, 0.55, 0.06] },
      { geo: g.box, color: 0x1e3a5f, pos: [-1.17, 2.12, -2.45], scale: [0.05, 0.5, 0.95] },
      { geo: g.box, color: 0x1e3a5f, pos: [1.17, 2.12, -2.45], scale: [0.05, 0.5, 0.95] },
      // grille, bumper, plate, step
      { geo: g.box, color: 0x0b0f16, pos: [0, 1.0, -3.52], scale: [1.5, 0.62, 0.1] },
      { geo: g.box, color: chrome, pos: [0, 1.0, -3.58], scale: [1.3, 0.05, 0.05] },
      { geo: g.box, color: chrome, pos: [0, 1.18, -3.58], scale: [1.3, 0.05, 0.05] },
      { geo: g.box, color: trim, pos: [0, 0.52, -3.62], scale: [2.4, 0.3, 0.34] },
      { geo: g.box, color: 0xe2e8f0, pos: [0, 0.82, -3.58], scale: [0.5, 0.14, 0.03] },
      // cargo box with a colour stripe, roof rim, roll-up rear door ribs
      { geo: g.box, color: cargoCol, pos: [0, 2.35, 1.5], scale: [2.45, 2.9, 5.0] },
      { geo: g.box, color: stripe, pos: [0, 1.6, 1.5], scale: [2.5, 0.28, 5.04] },
      { geo: g.box, color: trim, pos: [0, 3.82, 1.5], scale: [2.5, 0.08, 5.05] },
      { geo: g.box, color: 0x9ca3af, pos: [0, 2.2, 4.02], scale: [2.1, 2.5, 0.06] },
      ...[0, 1, 2, 3, 4].map((i) => ({ geo: g.box, color: 0x6b7280, pos: [0, 1.2 + i * 0.5, 4.06], scale: [2.1, 0.05, 0.03] })),
      { geo: g.box, color: trim, pos: [0, 0.6, 4.1], scale: [2.4, 0.3, 0.3] },
      // mirrors on arms, exhaust stack
      ...[-1, 1].flatMap((sx) => [
        { geo: g.box, color: trim, pos: [sx * 1.4, 2.1, -3.0], scale: [0.5, 0.06, 0.06] },
        { geo: g.box, color: trim, pos: [sx * 1.62, 2.1, -3.0], scale: [0.1, 0.55, 0.22] },
      ]),
      { geo: g.cyl, color: chrome, pos: [1.28, 2.2, -1.5], scale: [0.18, 2.0, 0.18] },
      // mud flaps + side skirts
      { geo: g.box, color: trim, pos: [-1.1, 0.5, 2.2], scale: [0.04, 0.4, 0.5] },
      { geo: g.box, color: trim, pos: [1.1, 0.5, 2.2], scale: [0.04, 0.4, 0.5] },
    ];
    const bodyMesh = new THREE.Mesh(mergeVehicleParts(parts), m.bodyStandard);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const glassMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: 0xffffff, pos: [0, 2.0, -3.17], rot: [0.12, 0, 0], scale: [2.0, 0.78, 0.06] },
        { geo: g.box, color: 0xffffff, pos: [-1.19, 2.0, -2.45], scale: [0.05, 0.66, 1.0] },
        { geo: g.box, color: 0xffffff, pos: [1.19, 2.0, -2.45], scale: [0.05, 0.66, 1.0] },
      ]),
      m.glass
    );
    glassMesh.userData.isGlass = true;
    bodyGroup.add(glassMesh);

    const headLightMat = sharedLights ? m.sharedHead : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 0.9 });
    const brakeLightMat = sharedLights ? m.sharedTailDim : new THREE.MeshStandardMaterial({ color: 0x991111, emissive: 0xff1111, emissiveIntensity: 0.4 });
    const headLightMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: 0xffffff, pos: [-0.85, 1.0, -3.56], scale: [0.4, 0.2, 0.08] },
        { geo: g.box, color: 0xffffff, pos: [0.85, 1.0, -3.56], scale: [0.4, 0.2, 0.08] },
      ]),
      headLightMat
    );
    const tailLightMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: 0xffffff, pos: [-1.0, 0.95, 4.05], scale: [0.3, 0.5, 0.08] },
        { geo: g.box, color: 0xffffff, pos: [1.0, 0.95, 4.05], scale: [0.3, 0.5, 0.08] },
      ]),
      brakeLightMat
    );
    bodyGroup.add(headLightMesh, tailLightMesh);

    const wheels = [];
    const frontWheelPivots = [];
    [[-2.5, true], [1.9, false], [3.1, false]].forEach(([wz, isFront]) => {
      for (const sx of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(sx * 1.2, 0.5, wz);
        pivot.scale.setScalar(1.38);
        const wheelMesh = new THREE.Mesh(this.policeWheelGeo, m.wheel);
        pivot.add(wheelMesh);
        root.add(pivot);
        wheels.push(wheelMesh);
        if (isFront) frontWheelPivots.push(pivot);
      }
    });

    const driver = VehicleFactory.makeDriver('suv', false, 0);
    driver.position.set(-0.55, 1.35, -2.0);
    driver.scale.setScalar(0.88);
    root.add(driver);

    root.userData = {
      driver, glassMesh, glassHits: 0, glassDecals: [], liftY: 0, type: 'truck', colorHex,
      bodyGroup, bodyMesh, hoodMesh: null, doorMesh: null, baseBodyMat: m.bodyStandard,
      hoodPivot: null, driverDoorPivot: null, headLightMesh, tailLightMesh, headLightMat, brakeLightMat, sharedLights,
      wheels, frontWheelPivots, propeller: null, mainRotor: null, tailRotor: null, afterburner: null,
    };
    return root;
  }

  static createPlane(colorHex, sharedLights) {
    const g = this.geos;
    const m = this.mats;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const stripeHex = 0xf8fafc;
    const trimHex = 0x1e293b;

    const bodyMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: colorHex, pos: [0, 1.18, 0.15], scale: [1.32, 1.05, 5.4] },
        { geo: g.cone, color: stripeHex, pos: [0, 1.18, -3.15], rot: [-Math.PI / 2, 0, 0], scale: [1.26, 1.35, 1.02] },
        { geo: g.box, color: colorHex, pos: [0, 1.06, -0.35], scale: [9.6, 0.18, 1.72] },
        { geo: g.box, color: stripeHex, pos: [-4.4, 1.08, -0.35], scale: [0.9, 0.20, 1.74] },
        { geo: g.box, color: stripeHex, pos: [4.4, 1.08, -0.35], scale: [0.9, 0.20, 1.74] },
        { geo: g.box, color: colorHex, pos: [0, 1.24, 3.65], scale: [0.76, 0.72, 2.2] },
        { geo: g.box, color: colorHex, pos: [0, 2.24, 4.15], rot: [-0.25, 0, 0], scale: [0.16, 1.75, 1.25] },
        { geo: g.box, color: stripeHex, pos: [0, 1.34, 4.25], scale: [3.4, 0.12, 0.88] },
        { geo: g.box, color: trimHex, pos: [-1.15, 0.62, -0.8], rot: [0, 0, 0.28], scale: [0.12, 0.82, 0.14] },
        { geo: g.box, color: trimHex, pos: [1.15, 0.62, -0.8], rot: [0, 0, -0.28], scale: [0.12, 0.82, 0.14] },
        { geo: g.box, color: trimHex, pos: [0, 0.62, 3.6], scale: [0.10, 0.75, 0.12] },
        // detailing: wing struts, aileron/flap seams, wing-tip lights, tailplane, exhaust stubs, cockpit frame, door seam
        { geo: g.box, color: trimHex, pos: [-2.1, 0.62, -0.3], rot: [0, 0, 0.62], scale: [0.07, 1.2, 0.1] },
        { geo: g.box, color: trimHex, pos: [2.1, 0.62, -0.3], rot: [0, 0, -0.62], scale: [0.07, 1.2, 0.1] },
        { geo: g.box, color: 0x111827, pos: [-3.0, 1.17, -0.35], scale: [2.6, 0.02, 0.04] },
        { geo: g.box, color: 0x111827, pos: [3.0, 1.17, -0.35], scale: [2.6, 0.02, 0.04] },
        { geo: g.box, color: 0x111827, pos: [-3.0, 1.17, 0.35], scale: [2.6, 0.02, 0.04] },
        { geo: g.box, color: 0x111827, pos: [3.0, 1.17, 0.35], scale: [2.6, 0.02, 0.04] },
        { geo: g.box, color: 0x22c55e, pos: [4.78, 1.1, -0.35], scale: [0.1, 0.1, 0.18] },
        { geo: g.box, color: 0xef4444, pos: [-4.78, 1.1, -0.35], scale: [0.1, 0.1, 0.18] },
        { geo: g.cyl, color: 0x94a3b8, pos: [-0.42, 0.98, -2.4], rot: [Math.PI / 2, 0, 0], scale: [0.16, 0.5, 0.16] },
        { geo: g.cyl, color: 0x94a3b8, pos: [0.42, 0.98, -2.4], rot: [Math.PI / 2, 0, 0], scale: [0.16, 0.5, 0.16] },
        { geo: g.box, color: 0x0b0f16, pos: [0, 1.32, -0.85], scale: [1.12, 0.06, 0.06] },
        { geo: g.box, color: 0x0b0f16, pos: [-0.55, 1.78, -0.25], scale: [0.05, 0.6, 2.2] },
        { geo: g.box, color: 0x0b0f16, pos: [0.55, 1.78, -0.25], scale: [0.05, 0.6, 2.2] },
        { geo: g.box, color: 0x111827, pos: [0.67, 1.1, 0.3], scale: [0.02, 0.8, 0.04] },
        { geo: g.box, color: stripeHex, pos: [0, 1.65, -2.0], scale: [1.3, 0.04, 1.1] },
      ]),
      m.bodySports
    );
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const glassMesh = new THREE.Mesh(
      mergeVehicleParts([{ geo: g.box, color: 0xffffff, pos: [0, 1.85, -0.25], scale: [1.06, 0.56, 2.15] }]),
      m.glass
    );
    bodyGroup.add(glassMesh);

    const propPivot = new THREE.Group();
    propPivot.position.set(0, 1.18, -3.88);
    const p1 = new THREE.Mesh(g.propBlade, m.rotor);
    const p2 = new THREE.Mesh(g.propBlade, m.rotor);
    p2.rotation.z = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), m.bodySports);
    propPivot.add(p1, p2, hub);
    bodyGroup.add(propPivot);

    const headLightMat = sharedLights
      ? m.sharedHead
      : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 1.0 });
    const brakeLightMat = sharedLights
      ? m.sharedTailDim
      : new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xff2222, emissiveIntensity: 0.8 });

    const headLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.16), headLightMat);
    headLightMesh.position.set(0, 0.92, -3.2);
    const tailLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), brakeLightMat);
    tailLightMesh.position.set(0, 3.12, 4.25);

    const afterburner = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.8, 8), m.afterburner);
    afterburner.rotation.x = Math.PI / 2;
    afterburner.position.set(0, 1.24, 5.45);
    afterburner.visible = false;
    bodyGroup.add(headLightMesh, tailLightMesh, afterburner);

    const wheels = [];
    [[-1.32, 0.34, -0.8], [1.32, 0.34, -0.8], [0, 0.28, 3.6]].forEach(([wx, wy, wz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wMesh = new THREE.Mesh(this.wheelGeo, m.wheel);
      wMesh.scale.setScalar(0.8);
      pivot.add(wMesh);
      root.add(pivot);
      wheels.push(wMesh);
    });

    root.userData = {
      type: 'plane',
      colorHex,
      bodyGroup,
      bodyMesh,
      hoodMesh: null,
      doorMesh: null,
      baseBodyMat: m.bodySports,
      hoodPivot: null,
      driverDoorPivot: null,
      headLightMesh,
      tailLightMesh,
      headLightMat,
      brakeLightMat,
      sharedLights,
      wheels,
      frontWheelPivots: [],
      propeller: propPivot,
      mainRotor: null,
      tailRotor: null,
      afterburner,
    };
    return root;
  }

  static createHelicopter(colorHex, sharedLights) {
    const g = this.geos;
    const m = this.mats;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const trimHex = 0x1e293b;
    const stripeHex = 0xfacc15;

    const bodyMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: colorHex, pos: [0, 1.55, -0.15], scale: [1.95, 1.45, 3.45] },
        { geo: g.box, color: stripeHex, pos: [0, 1.32, -0.15], scale: [2.00, 0.24, 3.50] },
        { geo: g.box, color: trimHex, pos: [0, 2.48, 0.10], scale: [1.05, 0.48, 1.85] },
        { geo: g.cyl, color: 0x94a3b8, pos: [0, 2.95, 0.0], scale: [0.22, 0.65, 0.22] },
        { geo: g.box, color: colorHex, pos: [0, 1.85, 3.45], scale: [0.46, 0.46, 4.2] },
        { geo: g.box, color: stripeHex, pos: [0, 2.25, 5.25], rot: [-0.25, 0, 0], scale: [0.16, 1.35, 0.72] },
        { geo: g.box, color: trimHex, pos: [-1.18, 0.14, 0.0], scale: [0.14, 0.14, 3.85] },
        { geo: g.box, color: trimHex, pos: [1.18, 0.14, 0.0], scale: [0.14, 0.14, 3.85] },
        { geo: g.box, color: trimHex, pos: [-1.05, 0.56, -0.85], rot: [0, 0, -0.24], scale: [0.12, 0.86, 0.12] },
        { geo: g.box, color: trimHex, pos: [1.05, 0.56, -0.85], rot: [0, 0, 0.24], scale: [0.12, 0.86, 0.12] },
        { geo: g.box, color: trimHex, pos: [-1.05, 0.56, 0.85], rot: [0, 0, -0.24], scale: [0.12, 0.86, 0.12] },
        { geo: g.box, color: trimHex, pos: [1.05, 0.56, 0.85], rot: [0, 0, 0.24], scale: [0.12, 0.86, 0.12] },
        // detailing: door seams/handles, engine intake + exhaust, boom strut, searchlight, antenna, seats, nose cone
        { geo: g.box, color: 0x0b0f16, pos: [-0.99, 1.5, -0.2], scale: [0.02, 1.0, 0.03] },
        { geo: g.box, color: 0x0b0f16, pos: [0.99, 1.5, -0.2], scale: [0.02, 1.0, 0.03] },
        { geo: g.box, color: 0x0b0f16, pos: [-0.99, 1.5, 0.85], scale: [0.02, 1.0, 0.03] },
        { geo: g.box, color: 0x0b0f16, pos: [0.99, 1.5, 0.85], scale: [0.02, 1.0, 0.03] },
        { geo: g.box, color: 0xcbd5e1, pos: [-1.0, 1.55, 0.3], scale: [0.03, 0.05, 0.2] },
        { geo: g.box, color: 0xcbd5e1, pos: [1.0, 1.55, 0.3], scale: [0.03, 0.05, 0.2] },
        { geo: g.box, color: 0x0b0f16, pos: [0, 2.75, -0.45], scale: [0.7, 0.32, 0.12] },
        { geo: g.cyl, color: 0x6b7280, pos: [-0.3, 2.66, 1.2], rot: [Math.PI / 2, 0, 0], scale: [0.14, 0.4, 0.14] },
        { geo: g.cyl, color: 0x6b7280, pos: [0.3, 2.66, 1.2], rot: [Math.PI / 2, 0, 0], scale: [0.14, 0.4, 0.14] },
        { geo: g.box, color: trimHex, pos: [0, 2.2, 3.0], rot: [0.3, 0, 0], scale: [0.08, 0.9, 0.08] },
        { geo: g.cyl, color: 0xe5e7eb, pos: [0, 0.86, -1.1], scale: [0.2, 0.18, 0.2] },
        { geo: g.cyl, color: 0x14171d, pos: [0, 1.4, -1.55], rot: [0.3, 0, 0], scale: [0.04, 0.3, 0.04] },
        { geo: g.box, color: 0x2b2f3a, pos: [-0.45, 1.22, -0.9], scale: [0.5, 0.12, 0.5] },
        { geo: g.box, color: 0x2b2f3a, pos: [0.45, 1.22, -0.9], scale: [0.5, 0.12, 0.5] },
        { geo: g.box, color: 0x2b2f3a, pos: [-0.45, 1.62, -0.65], scale: [0.5, 0.6, 0.1] },
        { geo: g.box, color: 0x2b2f3a, pos: [0.45, 1.62, -0.65], scale: [0.5, 0.6, 0.1] },
        { geo: g.box, color: 0x0b0f16, pos: [0, 1.58, -1.18], scale: [1.6, 0.05, 0.05] },
        { geo: g.box, color: 0xef4444, pos: [0, 1.86, 3.0], scale: [0.06, 0.06, 0.06] },
      ]),
      m.bodyStandard
    );
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const glassMesh = new THREE.Mesh(
      mergeVehicleParts([{ geo: g.box, color: 0xffffff, pos: [0, 1.62, -1.68], rot: [0.35, 0, 0], scale: [1.78, 1.05, 0.85] }]),
      m.glass
    );
    bodyGroup.add(glassMesh);

    const mainRotor = new THREE.Group();
    mainRotor.position.set(0, 3.24, 0.0);
    const b1 = new THREE.Mesh(g.rotorBlade, m.rotor);
    const b2 = new THREE.Mesh(g.rotorBlade, m.rotor);
    b2.rotation.y = Math.PI / 2;
    mainRotor.add(b1, b2);
    bodyGroup.add(mainRotor);

    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.24, 2.25, 5.38);
    const tb1 = new THREE.Mesh(g.tailBlade, m.rotor);
    const tb2 = new THREE.Mesh(g.tailBlade, m.rotor);
    tb2.rotation.x = Math.PI / 2;
    tailRotor.add(tb1, tb2);
    bodyGroup.add(tailRotor);

    const headLightMat = sharedLights
      ? m.sharedHead
      : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 1.2 });
    const brakeLightMat = sharedLights
      ? m.sharedTailDim
      : new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xff2222, emissiveIntensity: 0.9 });

    const headLightMesh = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), headLightMat);
    headLightMesh.position.set(0, 0.98, -1.98);
    const tailLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), brakeLightMat);
    tailLightMesh.position.set(0, 2.92, 5.25);
    bodyGroup.add(headLightMesh, tailLightMesh);

    root.userData = {
      type: 'heli',
      colorHex,
      bodyGroup,
      bodyMesh,
      hoodMesh: null,
      doorMesh: null,
      baseBodyMat: m.bodyStandard,
      hoodPivot: null,
      driverDoorPivot: null,
      headLightMesh,
      tailLightMesh,
      headLightMat,
      brakeLightMat,
      sharedLights,
      wheels: [],
      frontWheelPivots: [],
      propeller: null,
      mainRotor,
      tailRotor,
      afterburner: null,
    };
    return root;
  }

  // bullet holes / spider-web cracks on the windows; after enough hits the glass shatters
  static glassHit(mesh, worldPoint, countOnly = false) {
    const real = mesh?.userData?.real ? mesh : mesh?.children?.find((c) => c.userData?.real);
    if (real) return realGlassHit(real, countOnly); // the exact hit test already said whether it was glass
    const ud = mesh?.userData;
    if (!ud || !ud.glassMesh || ud.glassBroken) return 0;
    const local = mesh.worldToLocal(worldPoint.clone());
    const ly = local.y - (ud.liftY || 0);
    if (ly < 0.75 || ly > 1.6 || Math.abs(local.x) > 1.2 || Math.abs(local.z) > 2.2) return 0;
    if (!countOnly && !VehicleFactory._crackMat) {
      const S = 128, c = document.createElement('canvas');
      c.width = c.height = S;
      const g = c.getContext('2d');
      g.strokeStyle = 'rgba(235,245,255,0.95)';
      g.lineWidth = 1.6;
      const n = 9 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.283 + Math.random() * 0.3;
        let x = S / 2, y = S / 2;
        g.beginPath(); g.moveTo(x, y);
        const len = S * (0.28 + Math.random() * 0.2);
        for (let k = 1; k <= 4; k++) { x += Math.cos(a + (Math.random() - 0.5) * 0.35) * len / 4; y += Math.sin(a + (Math.random() - 0.5) * 0.35) * len / 4; g.lineTo(x, y); }
        g.stroke();
      }
      g.lineWidth = 1;
      for (let r = 14; r < 46; r += 14) { g.beginPath(); for (let i = 0; i <= 12; i++) { const a = (i / 12) * 6.283, rr = r + (Math.random() - 0.5) * 5; const px = S / 2 + Math.cos(a) * rr, py = S / 2 + Math.sin(a) * rr; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); }
      g.fillStyle = 'rgba(10,14,20,0.95)';
      g.beginPath(); g.arc(S / 2, S / 2, 3.2, 0, 6.283); g.fill();
      const tex = new THREE.CanvasTexture(c);
      VehicleFactory._crackMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      VehicleFactory._crackGeo = new THREE.PlaneGeometry(0.34, 0.34);
    }
    if (countOnly) {
      ud.glassHits++;
      if (ud.glassHits >= 6) { ud.glassBroken = true; ud.glassMesh.visible = false; for (const x of ud.glassDecals) x.visible = false; return 2; }
      return 1;
    }
    const d = new THREE.Mesh(VehicleFactory._crackGeo, VehicleFactory._crackMat);
    const sideHit = Math.abs(local.x) > 0.7 && Math.abs(local.x) > Math.abs(local.z) * 0.45;
    if (sideHit) { const s = Math.sign(local.x); d.position.set(local.x + s * 0.02, local.y, local.z); d.rotation.y = s * Math.PI / 2; }
    else { const s = local.z < 0.2 ? -1 : 1; d.position.set(local.x, local.y, local.z + s * 0.02); d.rotation.y = s < 0 ? Math.PI : 0; d.rotation.x = s < 0 ? 0.55 : -0.7; }
    d.rotateZ(Math.random() * 6.28);
    d.scale.setScalar(0.7 + Math.random() * 0.7);
    mesh.add(d);
    ud.glassDecals.push(d);
    ud.glassHits++;
    if (ud.glassHits >= 6) { // shatter: pane disappears, cracks fall away
      ud.glassBroken = true;
      ud.glassMesh.visible = false;
      for (const x of ud.glassDecals) x.visible = false;
      return 2;
    }
    return 1;
  }

  static resetGlass(mesh) {
    const ud = mesh?.userData;
    if (ud?.real) { ud.real.glassGone = false; ud.glassBroken = false; ud.glassHits = 0; return; }
    if (!ud || !ud.glassMesh) return;
    for (const d of ud.glassDecals) d.parent?.remove(d);
    ud.glassDecals.length = 0;
    ud.glassHits = 0;
    ud.glassBroken = false;
    ud.glassMesh.visible = true;
  }

  // a REAL character rig (same as the game's NPCs) seated behind the wheel
  static makeDriver(type = 'sedan', isCop = false, liftY = 0) {
    const spec = seatSpec(type, liftY);
    const pick = (a) => a[Math.floor(Math.random() * a.length)];
    const rig = CharacterFactory.createHumanoid({
      role: isCop ? 'police' : 'npc',
      gender: Math.random() < 0.25 ? 'female' : 'male',
      age: 'adult',
      job: isCop ? 'police' : 'driver',
      shirtColor: isCop ? COP_UNIFORM.shirt : pick([0x2563eb, 0x16a34a, 0xdc2626, 0xf59e0b, 0x7c3aed, 0x0f766e, 0xf1f5f9]),
      pantsColor: isCop ? COP_UNIFORM.pants : pick([0x1f2937, 0x374151, 0x1e3a8a, 0x44403c]),
      skinColor: pick([0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524]),
      hairColor: pick([0x1c1614, 0x4a3222, 0x222222, 0x7c5030]),
      hasGlasses: Math.random() < 0.2,
    });
    const grp = new THREE.Group();
    rig.group.position.set(0, -0.46, 0);
    grp.add(rig.group);
    grp.userData.rig = rig;
    if (REAL_SEAT[type]) return seatDriver(grp, type);
    applySeatPose(rig, 0);
    grp.position.set(spec.x, spec.y, spec.z);
    grp.scale.setScalar(spec.s);
    return grp;
  }

  static wheelBatch = null; // RigidBatcher for the wheels of pooled cars (set by the engine)
  static vehicleData = null; // the modelled vehicles (engine/VehicleBatch.js loadVehicles), or null
  static batch = null; // their VehicleBatch

  static createVehicle(type, colorHex, opts = {}) {
    if (type === 'auto' || type === 'scooter' || (type === 'bike' && opts.variant === 'scooter')) {
      this.initAssets();
      return streetVehicle(type === 'auto', colorHex, type === 'auto' && opts.traffic ? this.makeDriver('auto') : null);
    }
    const real = buildReal(this.batch, type, colorHex, opts, () => (type === 'bike' || type === 'plane' || type === 'heli' ? null : this.makeDriver(type, type === 'police')));
    if (real) return real;
    const root = this._buildVehicle(type, colorHex, opts);
    if (this.wheelBatch && opts.sharedLights && opts.batch !== false) for (const w of root.userData.wheels || []) this.wheelBatch.add(w);
    return root;
  }

  static _buildVehicle(
    type = 'sedan',
    colorHex = 0xe63946,
    { redSirenMat = null, blueSirenMat = null, sharedLights = false, variant = 'sport' } = {}
  ) {
    this.initAssets();
    if (type === 'bike') return this.createBike(colorHex, sharedLights, variant);
    if (type === 'truck') return this.createTruck(colorHex, sharedLights);
    if (type === 'plane') return this.createPlane(colorHex, sharedLights);
    if (type === 'heli') return this.createHelicopter(colorHex, sharedLights);

    const g = this.geos;
    const m = this.mats;

    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const isSports = type === 'sports';
    const isSuv = type === 'suv';
    const isMonster = type === 'monster';
    const isTaxi = type === 'taxi';
    const isPolice = type === 'police';

    const paintColor = isTaxi ? 0xf5b800 : isPolice ? 0x161f30 : colorHex;
    const whiteHex = 0xf1f5f9;
    const trimHex = 0x14181f;
    const chromeHex = 0xcbd5e1;
    const cabDims = isSports ? { z0: -0.86, y0: 0.76, z1: -0.18, y1: 1.23, z2: 0.72, z3: 1.56, y3: 0.82, w: 1.56, belt: 0.8 }
        : (isSuv || isMonster) ? { z0: -0.92, y0: 0.96, z1: -0.52, y1: 1.62, z2: 1.86, z3: 2.10, y3: 0.96, w: 1.74, belt: 0.98 }
        : { z0: -0.88, y0: 0.80, z1: -0.42, y1: 1.38, z2: 0.84, z3: 1.34, y3: 0.84, w: 1.62, belt: 0.82 };
    const doorYc = (isMonster ? 0.56 : 0) + (isSports ? 0.56 : isSuv || isMonster ? 0.76 : 0.62);
    const bodyMat = makeDoorCutMat(isSports ? m.bodySports : m.bodyStandard, [-0.72, 0.54, doorYc - 0.28, doorYc + 0.32],
      [cabDims.z0 + 0.9, cabDims.z3 - 0.12, cabDims.w / 2 - 0.1, (isMonster ? 0.56 : 0) + cabDims.belt - 0.07, (isMonster ? 0.56 : 0) + cabDims.y1 - 0.12]);

    const liftY = isMonster ? 0.56 : 0;
    const lowerGeo = isSports ? g.sportsLower : (isSuv || isMonster) ? g.suvLower : g.sedanLower;
    const cabinGeo = isSports ? g.sportsCabin : (isSuv || isMonster) ? g.suvCabin : g.sedanCabin;

    const bodyParts = [
      // Sculpted Chamfered Automotive Lower Body (with real wheel-arch cutouts!)
      { geo: lowerGeo, color: paintColor, pos: [0, liftY, 0] },
      // Sculpted Aerodynamic Cabin Roof & Pillars
      // (the cabin is now hollow: roof slab + pillars + a real interior, see below)

      // Aggressive Front Splitter, Recessed Air Grille & License Plate
      { geo: g.box, color: trimHex, pos: [0, liftY + (isSports ? 0.24 : 0.30), -2.26], scale: [2.04, 0.14, 0.22] },
      { geo: g.box, color: 0x090c12, pos: [0, liftY + (isSports ? 0.44 : 0.56), -2.25], scale: [1.26, isSports ? 0.22 : 0.28, 0.10] },
      { geo: g.box, color: chromeHex, pos: [0, liftY + (isSports ? 0.44 : 0.56), -2.28], scale: [1.16, 0.03, 0.04] },
      { geo: g.box, color: 0xe2e8f0, pos: [0, liftY + (isSports ? 0.34 : 0.40), -2.31], scale: [0.42, 0.13, 0.02] },

      // Rear Diffuser, Twin Chrome Exhaust Pipes & Rear License Plate
      { geo: g.box, color: trimHex, pos: [0, liftY + (isSports ? 0.27 : 0.33), 2.24], scale: [2.04, 0.18, 0.20] },
      { geo: g.cyl, color: chromeHex, pos: [-0.62, liftY + (isSports ? 0.26 : 0.30), 2.34], rot: [Math.PI / 2, 0, 0], scale: [0.11, 0.16, 0.11] },
      { geo: g.cyl, color: chromeHex, pos: [0.62, liftY + (isSports ? 0.26 : 0.30), 2.34], rot: [Math.PI / 2, 0, 0], scale: [0.11, 0.16, 0.11] },
      { geo: g.box, color: 0xe2e8f0, pos: [0, liftY + (isSports ? 0.52 : 0.56), 2.28], scale: [0.44, 0.13, 0.02] },

      // Dark Side Rocker Skirts & Flared Wheel Arch Lips
      { geo: g.box, color: trimHex, pos: [-1.02, liftY + (isSports ? 0.24 : 0.28), 0], scale: [0.08, 0.12, 1.92] },
      { geo: g.box, color: trimHex, pos: [ 1.02, liftY + (isSports ? 0.24 : 0.28), 0], scale: [0.08, 0.12, 1.92] },
      // Passenger Side Mirror & Chrome Door Handle
      { geo: g.mirror, color: trimHex, pos: [1.08, liftY + (isSports ? 0.84 : 0.94), -0.62] },
      { geo: g.doorHandle, color: chromeHex, pos: [1.04, liftY + (isSports ? 0.68 : 0.76), 0.16] },
    ];

    // ---- Hollow cabin: thin roof, pillars, dashboard, seats, wheel -> visible through the glass ----
    {
      const cab = cabDims;
      const roofCol = isPolice ? whiteHex : paintColor;
      const hx = cab.w / 2 - 0.04;
      const L = liftY;
      bodyParts.push({ geo: g.box, color: roofCol, pos: [0, L + cab.y1 - 0.03, (cab.z1 + cab.z2) / 2], scale: [cab.w, 0.08, cab.z2 - cab.z1 + 0.04] });
      const pillar = (za, ya, zb, yb, x, th = 0.09) => {
        const dz = zb - za, dy = yb - ya;
        bodyParts.push({ geo: g.box, color: roofCol, pos: [x, L + (ya + yb) / 2, (za + zb) / 2], rot: [-Math.atan2(dy, dz), 0, 0], scale: [th, th, Math.hypot(dz, dy)] });
      };
      for (const sx of [-hx, hx]) {
        pillar(cab.z0, cab.y0, cab.z1, cab.y1, sx);          // A pillar
        pillar(cab.z2, cab.y1, cab.z3, cab.y3, sx, 0.12);     // C pillar
        if (!isSports) bodyParts.push({ geo: g.box, color: roofCol, pos: [sx, L + (cab.belt + cab.y1) / 2, (cab.z1 + cab.z2) / 2 + 0.1], scale: [0.08, cab.y1 - cab.belt, 0.1] }); // B pillar
      }
      // window surrounds: black belt trim, glass-run on the roof edge, door handles, side repeaters, light bezels
      for (const sx of [-1, 1]) {
        bodyParts.push(
          { geo: g.box, color: 0x0a0d12, pos: [sx * (cab.w / 2 + 0.004), L + cab.belt + 0.02, (cab.z0 + cab.z3) / 2 + 0.1], scale: [0.025, 0.05, cab.z3 - cab.z0 + 0.1] },
          { geo: g.box, color: 0x0a0d12, pos: [sx * (cab.w / 2 + 0.004), L + cab.y1 - 0.05, (cab.z1 + cab.z2) / 2], scale: [0.03, 0.04, cab.z2 - cab.z1 + 0.05] },
          { geo: g.box, color: 0xffb020, pos: [sx * 1.035, L + (isSports ? 0.62 : 0.7), -1.7], scale: [0.02, 0.06, 0.14] },
          { geo: g.box, color: 0xcbd5e1, pos: [sx * 0.72, L + (isSports ? 0.54 : isSuv || isMonster ? 0.78 : 0.64), -2.235], scale: [0.54, 0.19, 0.05] },
          { geo: g.box, color: 0x0a0d12, pos: [sx * 0.72, L + (isSports ? 0.68 : isSuv || isMonster ? 0.8 : 0.7), 2.235], scale: [0.54, 0.21, 0.05] },
        );
      }
      // ---- interior: colour scheme per car, real seats, dash, console, headliner, belts ----
      const pick2 = ((paintColor >> 3) & 1);
      const pal = isPolice ? { seat: 0x1a1d24, trim: 0x13151a, dash: 0x181a20, liner: 0x3a3d44, acc: 0x3b82f6, wood: 0x13151a }
        : isSports ? { seat: 0x15171c, trim: 0x0f1115, dash: 0x14161b, liner: 0x23252b, acc: 0xdc2626, wood: 0x2a2d33 }
        : isTaxi ? { seat: 0x6b7280, trim: 0x2f343b, dash: 0x2a2e35, liner: 0xb9b7ab, acc: 0xf5b800, wood: 0x2f343b }
        : (isSuv || isMonster) ? { seat: 0x6a5238, trim: 0x2a231b, dash: 0x25201a, liner: 0xcdc3ac, acc: 0xb45309, wood: 0x5b3a22 }
        : pick2 ? { seat: 0x8a775e, trim: 0x2d2820, dash: 0x2a2620, liner: 0xd6cdb8, acc: 0xa16207, wood: 0x6a4428 }
        : { seat: 0x474d5b, trim: 0x1e2229, dash: 0x1d2026, liner: 0xc3c6cc, acc: 0x2563eb, wood: 0x2b2f36 };
      const by = L + cab.belt;
      const sp = seatSpec(type, liftY);
      const cushY = sp.y - 0.1;
      const flY = L + 0.36;
      const backTop = by + Math.max(0.22, Math.min(0.5, cab.y1 - 0.16 - cab.belt));
      const backH = backTop - cushY;
      const dashZ = cab.z0 + 0.62;
      const sZ = cab.z0 + 1.38;
      const bZ = cab.z0 + 1.68; // seat-back plane
      const P = (o) => bodyParts.push(o);

      // dash: padded top, binnacle hood, vents, glovebox, wood/aluminium trim strip, centre stack
      P({ geo: g.box, color: pal.dash, pos: [0, by + 0.06, dashZ - 0.04], scale: [cab.w - 0.2, 0.16, 0.5] });
      P({ geo: g.box, color: pal.trim, pos: [0, by + 0.16, dashZ - 0.14], scale: [cab.w - 0.26, 0.05, 0.26], rot: [0.12, 0, 0] });
      P({ geo: g.box, color: pal.trim, pos: [-0.45, by + 0.205, dashZ + 0.05], scale: [0.56, 0.12, 0.2], rot: [0.28, 0, 0] });  // instrument hood
      P({ geo: g.box, color: pal.wood, pos: [0.2, by + 0.075, dashZ + 0.215], scale: [cab.w * 0.52, 0.04, 0.02] });             // trim strip
      P({ geo: g.box, color: pal.trim, pos: [0.42, by + 0.1, dashZ + 0.2], scale: [0.5, 0.15, 0.04] });                          // glovebox
      for (const vx of [-0.05, 0.08, 0.62, -0.88]) P({ geo: g.box, color: 0x0b0d11, pos: [vx, by + 0.17, dashZ + 0.13], scale: [0.1, 0.03, 0.02] }); // vents
      P({ geo: g.box, color: pal.trim, pos: [0.12, by + 0.02, dashZ + 0.22], scale: [0.34, 0.26, 0.12] });                       // centre stack housing
      // steering: column shroud, three-spoke wheel, airbag hub, paddles
      P({ geo: g.cyl, color: pal.trim, pos: [-0.45, by + 0.13, dashZ + 0.22], rot: [1.0, 0, 0], scale: [0.09, 0.32, 0.09] });
      const wy = by + 0.3, wz = dashZ + 0.4, wrx = -0.9;
      P({ geo: g.wheelRing, color: 0x0b0d11, pos: [-0.45, wy, wz], rot: [wrx, 0, 0], scale: [0.34, 0.34, 0.34] });
      for (const ang of [Math.PI / 2, Math.PI / 2 + 2.3, Math.PI / 2 - 2.3]) {
        P({ geo: g.box, color: 0x14161b, pos: [-0.45 + Math.cos(ang) * 0.085, wy + Math.sin(ang) * 0.085 * Math.cos(-wrx), wz - Math.sin(ang) * 0.085 * Math.sin(-wrx)], rot: [wrx, 0, ang - Math.PI / 2], scale: [0.03, 0.16, 0.02] });
      }
      P({ geo: g.cyl, color: 0x0b0d11, pos: [-0.45, wy, wz], rot: [wrx + Math.PI / 2, 0, 0], scale: [0.11, 0.05, 0.11] });
      P({ geo: g.cyl, color: pal.acc, pos: [-0.45, wy - 0.002, wz + 0.01], rot: [wrx + Math.PI / 2, 0, 0], scale: [0.04, 0.052, 0.04] });
      // floor, tunnel, console with cupholders + gear selector + handbrake, pedals
      P({ geo: g.box, color: 0x101216, pos: [0, flY, (cab.z0 + cab.z3) / 2], scale: [cab.w - 0.1, 0.04, cab.z3 - cab.z0 - 0.3] });
      P({ geo: g.box, color: pal.trim, pos: [0, flY + 0.12, cab.z0 + 1.05], scale: [0.26, 0.24, 1.3] });                           // tunnel
      P({ geo: g.box, color: pal.dash, pos: [0, by - 0.18, sZ - 0.04], scale: [0.3, 0.1, 0.62] });                                // armrest box
      P({ geo: g.box, color: 0x0b0d11, pos: [0, by - 0.11, cab.z0 + 1.0], scale: [0.2, 0.02, 0.2] });                             // cupholders
      P({ geo: g.cyl, color: 0x9ca3af, pos: [0, by - 0.05, cab.z0 + 0.82], scale: [0.03, 0.2, 0.03] });                           // gear lever stalk
      P({ geo: g.box, color: 0x0b0d11, pos: [0, by + 0.07, cab.z0 + 0.82], scale: [0.06, 0.06, 0.08] });                          // lever knob
      P({ geo: g.box, color: 0x0b0d11, pos: [-0.5, flY + 0.07, cab.z0 + 0.85], scale: [0.1, 0.03, 0.2], rot: [0.5, 0, 0] });       // pedals
      P({ geo: g.box, color: 0x0b0d11, pos: [-0.36, flY + 0.07, cab.z0 + 0.85], scale: [0.1, 0.03, 0.2], rot: [0.5, 0, 0] });
      P({ geo: g.box, color: 0x0b0d11, pos: [-0.2, flY + 0.045, cab.z0 + 0.8], scale: [0.12, 0.02, 0.16] });                       // footrest
      // headliner, visors, mirror, grab handles
      P({ geo: g.box, color: pal.liner, pos: [0, L + cab.y1 - 0.075, (cab.z1 + cab.z2) / 2], scale: [cab.w - 0.14, 0.03, cab.z2 - cab.z1 - 0.1] });
      for (const vx of [-0.45, 0.45]) P({ geo: g.box, color: pal.liner, pos: [vx, L + cab.y1 - 0.13, cab.z1 + 0.14], scale: [0.4, 0.03, 0.2], rot: [0.12, 0, 0] });
      P({ geo: g.box, color: 0x0b0d11, pos: [0, L + cab.y1 - 0.2, cab.z0 + 0.55], scale: [0.26, 0.07, 0.04] });
      // door cards: soft-touch upper, speaker grille, pocket, armrest, switch pack, handle
      for (const sx of [-1, 1]) {
        const cx = sx * (hx - 0.02);
        P({ geo: g.box, color: pal.trim, pos: [cx, (flY + by) / 2, (cab.z1 + cab.z2) / 2 + 0.05], scale: [0.06, by - flY + 0.12, cab.z2 - cab.z1 + 0.2] });
        P({ geo: g.box, color: pal.seat, pos: [sx * (hx - 0.06), by - 0.14, (cab.z1 + cab.z2) / 2 + 0.05], scale: [0.04, 0.2, cab.z2 - cab.z1 - 0.1] });
        P({ geo: g.box, color: pal.dash, pos: [sx * (hx - 0.07), by - 0.04, sZ - 0.05], scale: [0.1, 0.05, 0.7] });
        P({ geo: g.box, color: 0x0b0d11, pos: [sx * (hx - 0.05), by - 0.28, cab.z1 + 0.2], scale: [0.04, 0.14, 0.16] });
        P({ geo: g.box, color: pal.dash, pos: [sx * (hx - 0.05), flY + 0.12, (cab.z1 + cab.z2) / 2 + 0.2], scale: [0.05, 0.1, 0.4] });
        P({ geo: g.box, color: 0x9ca3af, pos: [sx * (hx - 0.06), by - 0.02, cab.z1 + 0.1], scale: [0.03, 0.04, 0.16] });
      }
      // seats (front pair + rear bench): cushion, side bolsters, tilted back, bolsters, headrests on posts
      const seatAt = (x, zc, back, withBelt) => {
        P({ geo: g.box, color: pal.seat, pos: [x, cushY, zc], scale: [0.5, 0.12, 0.56] });
        P({ geo: g.box, color: pal.seat, pos: [x - 0.24, cushY + 0.07, zc], scale: [0.07, 0.1, 0.52] });
        P({ geo: g.box, color: pal.seat, pos: [x + 0.24, cushY + 0.07, zc], scale: [0.07, 0.1, 0.52] });
        P({ geo: g.box, color: pal.seat, pos: [x, cushY + backH / 2, back], scale: [0.5, backH, 0.12], rot: [-0.14, 0, 0] });
        P({ geo: g.box, color: pal.seat, pos: [x - 0.24, cushY + backH / 2, back - 0.04], scale: [0.07, backH * 0.92, 0.14], rot: [-0.14, 0, 0] });
        P({ geo: g.box, color: pal.seat, pos: [x + 0.24, cushY + backH / 2, back - 0.04], scale: [0.07, backH * 0.92, 0.14], rot: [-0.14, 0, 0] });
        P({ geo: g.box, color: pal.trim, pos: [x, cushY + backH * 0.5, back + 0.065], scale: [0.4, backH * 0.7, 0.01], rot: [-0.14, 0, 0] }); // seat-back panel
        for (const px of [-0.1, 0.1]) P({ geo: g.cyl, color: 0x9ca3af, pos: [x + px, backTop - 0.01, back], scale: [0.02, 0.1, 0.02] });
        P({ geo: g.box, color: pal.seat, pos: [x, backTop + 0.1, back - 0.02], scale: [0.26, 0.16, 0.09], rot: [-0.1, 0, 0] });
        if (withBelt) P({ geo: g.box, color: 0x0d0f13, pos: [x + 0.16, cushY + backH * 0.55, back - 0.075], scale: [0.05, backH * 1.05, 0.012], rot: [-0.14, 0, -0.5] });
      };
      seatAt(-0.45, sZ, bZ, true);
      seatAt(0.45, sZ, bZ, true);
      // rear bench with three headrests
      P({ geo: g.box, color: pal.seat, pos: [0, cushY, cab.z3 - 0.6], scale: [cab.w - 0.24, 0.12, 0.5] });
      P({ geo: g.box, color: pal.seat, pos: [0, cushY + backH / 2, cab.z3 - 0.3], scale: [cab.w - 0.24, backH, 0.1] });
      for (const rx of [-0.5, 0, 0.5]) P({ geo: g.box, color: pal.seat, pos: [rx, backTop + 0.07, cab.z3 - 0.3], scale: [0.24, 0.13, 0.08] });
      // coloured stitching accent along the dash/door line
      P({ geo: g.box, color: pal.acc, pos: [0, by + 0.0, dashZ + 0.225], scale: [cab.w - 0.5, 0.012, 0.01] });
      // cluster + centre screen are separate emissive meshes (see below)
      bodyGroup.userData.cab = { by, dashZ, sx: cab.w };
    }

    // ---- extra automotive detailing: seams, trims, slats, fog lamps, wipers, antenna, steps ----
    {
      const heavy = isSuv || isMonster;
      const beltY = liftY + (heavy ? 0.98 : isSports ? 0.78 : 0.82);
      const lowY = liftY + (heavy ? 0.52 : 0.44);
      const sdx = 1.032;
      const seams = isSports ? [-0.9, 0.45] : [-0.82, 0.34, 1.28];
      const dk = 0x0a0d12;
      for (const sx of [-1, 1]) {
        for (const sz of seams) bodyParts.push({ geo: g.box, color: dk, pos: [sx * sdx, lowY + 0.14, sz], scale: [0.016, heavy ? 0.52 : 0.46, 0.022] });
        bodyParts.push({ geo: g.box, color: chromeHex, pos: [sx * 1.03, beltY - 0.05, 0.2], scale: [0.02, 0.03, isSports ? 3.1 : 3.5] }); // chrome beltline
        bodyParts.push({ geo: g.box, color: dk, pos: [sx * 1.03, lowY - 0.02, 0.1], scale: [0.02, 0.05, 2.7] });                          // lower character line
        bodyParts.push({ geo: g.box, color: chromeHex, pos: [sx * 1.04, beltY - 0.2, seams[1] + 0.12], scale: [0.03, 0.04, 0.22] });     // door handle (both sides)
        bodyParts.push({ geo: g.box, color: 0xfff7d6, pos: [sx * 0.82, liftY + (isSports ? 0.36 : 0.4), -2.28], scale: [0.14, 0.07, 0.04] }); // fog lamps
        bodyParts.push({ geo: g.box, color: 0xb91c1c, pos: [sx * 0.9, liftY + (isSports ? 0.34 : 0.4), 2.27], scale: [0.18, 0.06, 0.03] });  // rear reflectors
      }
      bodyParts.push({ geo: g.box, color: dk, pos: [0, liftY + 0.2, 0], scale: [1.9, 0.1, 4.2] });                                          // underbody plank
      for (let k = 0; k < 4; k++) bodyParts.push({ geo: g.box, color: 0x1a1d24, pos: [0, liftY + (isSports ? 0.4 : 0.5) + k * 0.045, -2.268], scale: [1.1, 0.018, 0.03] }); // grille slats
      const wy = liftY + (heavy ? 1.02 : isSports ? 0.84 : 0.9);
      const wz = heavy ? -0.88 : isSports ? -0.74 : -0.7;
      bodyParts.push(
        { geo: g.box, color: dk, pos: [-0.3, wy, wz], rot: [0.62, 0, 0.12], scale: [0.5, 0.018, 0.03] },                               // wipers
        { geo: g.box, color: dk, pos: [0.26, wy, wz], rot: [0.62, 0, 0.12], scale: [0.5, 0.018, 0.03] },
      );
      if (!isPolice && !isTaxi) bodyParts.push({ geo: g.cyl, color: dk, pos: [0.72, liftY + (heavy ? 1.9 : isSports ? 1.4 : 1.58), 1.5], scale: [0.02, heavy ? 0.5 : 0.42, 0.02] }); // whip antenna
      bodyParts.push({ geo: g.box, color: chromeHex, pos: [1.03, beltY - 0.12, 1.62], scale: [0.02, 0.14, 0.14] });                    // fuel cap
      if (heavy) for (const sx of [-1, 1]) {
        bodyParts.push({ geo: g.box, color: trimHex, pos: [sx * 1.1, liftY + 0.34, 0.1], scale: [0.22, 0.05, 1.9] });                    // running boards
        bodyParts.push({ geo: g.box, color: trimHex, pos: [sx * 0.96, liftY + 0.4, -2.28], scale: [0.08, 0.5, 0.08] });                  // bull-bar legs
      }
      if (heavy) bodyParts.push({ geo: g.box, color: trimHex, pos: [0, liftY + 0.66, -2.34], scale: [1.9, 0.1, 0.08] });                  // bull-bar rail
      if (isSports) bodyParts.push(
        { geo: g.box, color: dk, pos: [0, liftY + 0.86, -1.1], scale: [0.5, 0.025, 0.9] },                                              // hood vent
        { geo: g.box, color: 0xe5e7eb, pos: [-0.5, liftY + 0.855, -1.1], scale: [0.04, 0.03, 0.9] },
        { geo: g.box, color: 0xe5e7eb, pos: [0.5, liftY + 0.855, -1.1], scale: [0.04, 0.03, 0.9] },
      );
      if (isPolice) bodyParts.push({ geo: g.box, color: 0xfde047, pos: [-0.72, liftY + 1.04, -0.78], scale: [0.14, 0.14, 0.14] });      // A-pillar spotlight
    }

    // Flared Dark Fender Arch Caps over all 4 Wheels
    const archY = liftY + (isSuv || isMonster ? 0.72 : 0.62);
    [[-1.02, -1.36], [1.02, -1.36], [-1.02, 1.36], [1.02, 1.36]].forEach(([ax, az]) => {
      bodyParts.push({ geo: g.box, color: trimHex, pos: [ax, archY, az], scale: [0.10, 0.08, 0.76] });
    });

    if (isSports) {
      // Carbon Fiber GT Rear Wing + Side Air Intakes + Racing Hood Stripes
      bodyParts.push(
        { geo: g.spoilerWing, color: trimHex, pos: [0, 1.08, 2.02], rot: [0.08, 0, 0] },
        { geo: g.spoilerStrut, color: trimHex, pos: [-0.68, 0.94, 2.02] },
        { geo: g.spoilerStrut, color: trimHex, pos: [ 0.68, 0.94, 2.02] },
        { geo: g.box, color: 0x0b0e14, pos: [-1.02, 0.56, 0.72], scale: [0.06, 0.22, 0.36] },
        { geo: g.box, color: 0x0b0e14, pos: [ 1.02, 0.56, 0.72], scale: [0.06, 0.22, 0.36] },
        { geo: g.box, color: whiteHex, pos: [-0.22, 1.255, 0.26], scale: [0.14, 0.02, 0.88] },
        { geo: g.box, color: whiteHex, pos: [ 0.22, 1.255, 0.26], scale: [0.14, 0.02, 0.88] }
      );
    } else if (isTaxi) {
      // Illuminated Roof TAXI Sign + Classic Checkered Side Accent Strip
      bodyParts.push({ geo: g.taxiSign, color: 0xfef08a, pos: [0, 1.50, 0.10] });
      for (let c = 0; c < 6; c++) {
        const cz = -0.82 + c * 0.32;
        const col = c % 2 === 0 ? 0x11151d : 0xf8fafc;
        bodyParts.push({ geo: g.box, color: col, pos: [1.03, 0.62, cz], scale: [0.04, 0.09, 0.18] });
      }
    } else if (isSuv || isMonster) {
      // Roof Rack Rails + Crossbars + Rear Tailgate Mounted Spare Tire!
      bodyParts.push(
        { geo: g.box, color: trimHex, pos: [-0.74, liftY + 1.68, 0.62], scale: [0.07, 0.08, 2.15] },
        { geo: g.box, color: trimHex, pos: [ 0.74, liftY + 1.68, 0.62], scale: [0.07, 0.08, 2.15] },
        { geo: g.box, color: trimHex, pos: [0, liftY + 1.69, -0.15], scale: [1.46, 0.05, 0.08] },
        { geo: g.box, color: trimHex, pos: [0, liftY + 1.69, 1.35], scale: [1.46, 0.05, 0.08] },
        { geo: g.cyl, color: 0x14171c, pos: [0, liftY + 1.02, 2.34], rot: [Math.PI / 2, 0, 0], scale: [0.68, 0.24, 0.68] },
        { geo: g.cyl, color: chromeHex, pos: [0, liftY + 1.02, 2.36], rot: [Math.PI / 2, 0, 0], scale: [0.34, 0.26, 0.34] }
      );
      if (isMonster) {
        // Heavy Tubular Lift Suspension Axles + Yellow Shocks + Roof Light Bar!
        bodyParts.push(
          { geo: g.box, color: 0xfacc15, pos: [0, 0.76, -1.46], scale: [2.25, 0.20, 0.24] },
          { geo: g.box, color: 0xfacc15, pos: [0, 0.76,  1.46], scale: [2.25, 0.20, 0.24] },
          { geo: g.cyl, color: 0xef4444, pos: [-0.88, 1.02, -1.46], scale: [0.14, 0.56, 0.14] },
          { geo: g.cyl, color: 0xef4444, pos: [ 0.88, 1.02, -1.46], scale: [0.14, 0.56, 0.14] },
          { geo: g.box, color: trimHex, pos: [0, liftY + 0.66, -2.38], scale: [1.75, 0.34, 0.16] },
          { geo: g.box, color: 0xfef08a, pos: [0, liftY + 1.74, -0.35], scale: [1.32, 0.12, 0.12] }
        );
      }
    } else if (isPolice) {
      // Tactical Police Push-Bar + White Patrol Door Panel + Dual Trunk Whip Antennas
      bodyParts.push(
        { geo: g.box, color: trimHex, pos: [0, 0.58, -2.38], scale: [1.38, 0.10, 0.10] },
        { geo: g.box, color: trimHex, pos: [0, 0.74, -2.38], scale: [1.38, 0.08, 0.10] },
        { geo: g.box, color: trimHex, pos: [-0.46, 0.58, -2.36], scale: [0.09, 0.48, 0.14] },
        { geo: g.box, color: trimHex, pos: [ 0.46, 0.58, -2.36], scale: [0.09, 0.48, 0.14] },
        { geo: g.box, color: whiteHex, pos: [1.01, 0.60, 0.05], scale: [0.04, 0.48, 1.28] },
        { geo: g.cyl, color: trimHex, pos: [-0.72, 1.24, 2.04], scale: [0.025, 0.85, 0.025] },
        { geo: g.cyl, color: trimHex, pos: [ 0.72, 1.24, 2.04], scale: [0.025, 0.85, 0.025] }
      );
    }

    const bodyMesh = new THREE.Mesh(mergeVehicleParts(bodyParts), bodyMat);
    bodyMesh.userData.cutMat = bodyMat;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    // Sleek Flush Tinted Windshield, Rear Window & Side Cabin Glass
    const glassParts = isSports
      ? [
          { geo: g.box, color: 0xffffff, pos: [0, 1.00, -0.52], rot: [0.95, 0, 0], scale: [1.46, 0.72, 0.06] },
          { geo: g.box, color: 0xffffff, pos: [0, 1.02,  1.12], rot: [-1.05, 0, 0], scale: [1.42, 0.78, 0.06] },
          { geo: g.box, color: 0xffffff, pos: [0, 1.00,  0.22], scale: [1.60, 0.36, 1.20] },
        ]
      : (isSuv || isMonster)
        ? [
            { geo: g.box, color: 0xffffff, pos: [0, liftY + 1.28, -0.70], rot: [0.55, 0, 0], scale: [1.62, 0.66, 0.06] },
            { geo: g.box, color: 0xffffff, pos: [0, liftY + 1.28,  1.98], rot: [-0.35, 0, 0], scale: [1.60, 0.56, 0.06] },
            { geo: g.box, color: 0xffffff, pos: [0, liftY + 1.29,  0.64], scale: [1.78, 0.48, 2.18] },
          ]
        : [
            { geo: g.box, color: 0xffffff, pos: [0, 1.10, -0.64], rot: [0.68, 0, 0], scale: [1.50, 0.64, 0.06] },
            { geo: g.box, color: 0xffffff, pos: [0, 1.10,  1.08], rot: [-0.72, 0, 0], scale: [1.48, 0.62, 0.06] },
            { geo: g.box, color: 0xffffff, pos: [0, 1.10,  0.20], scale: [1.66, 0.44, 1.38] },
          ];

    const glassMesh = new THREE.Mesh(mergeVehicleParts(glassParts), m.glass);
    bodyGroup.add(glassMesh);
    glassMesh.userData.isGlass = true;

    // instrument cluster behind the wheel + infotainment screen on the centre stack (emissive, so they glow at night)
    if (bodyGroup.userData.cab) {
      const { by: dby, dashZ: dz } = bodyGroup.userData.cab;
      const dt = dashTextures();
      const clMat = new THREE.MeshBasicMaterial({ map: dt.cluster, toneMapped: false });
      const scMat = new THREE.MeshBasicMaterial({ map: dt.screen, toneMapped: false });
      const cluster = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.128), clMat);
      cluster.position.set(-0.45, dby + 0.17, dz + 0.152);
      cluster.rotation.x = -0.45;
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.15), scMat);
      screen.position.set(0.12, dby + 0.2, dz + 0.17);
      screen.rotation.x = -0.35;
      bodyGroup.add(cluster, screen);
    }

    // Sculpted Hinged Front Hood (Pops open cleanly on engine damage!)
    const hoodPivot = new THREE.Group();
    hoodPivot.position.set(0, liftY + (isSports ? 0.64 : isSuv || isMonster ? 0.86 : 0.72), -0.82);
    const hoodMesh = new THREE.Mesh(
      mergeVehicleParts([
        {
          geo: isSports ? g.hoodSports : g.hoodSedan,
          color: isPolice ? paintColor : paintColor,
          pos: [0, 0, 0.82],
        },
      ]),
      bodyMat
    );
    hoodPivot.add(hoodMesh);
    bodyGroup.add(hoodPivot);

    // Hinged Driver Door (With sculpted handle & wing mirror)
    const doorY = liftY + (isSports ? 0.56 : isSuv || isMonster ? 0.76 : 0.62);
    const driverDoorPivot = new THREE.Group();
    driverDoorPivot.position.set(-1.01, doorY, -0.72);
    const doorMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.doorPanel, color: isPolice ? whiteHex : paintColor, pos: [0, 0, 0.62] },
        { geo: g.doorHandle, color: chromeHex, pos: [-0.06, 0.14, 0.94] },
        { geo: g.mirror, color: paintColor, pos: [-0.12, 0.28, 0.12], scale: [0.8, 0.8, 0.8] },
        { geo: g.box, color: 0x23272f, pos: [0.065, 0.0, 0.62], scale: [0.035, 0.44, 1.1] },   // door card (inner face)
        { geo: g.box, color: 0x3b4252, pos: [0.085, 0.14, 0.7], scale: [0.05, 0.05, 0.6] },     // armrest
      ]),
      bodyMat
    );
    driverDoorPivot.add(doorMesh);
    const doorGlassMesh = new THREE.Mesh(g.doorGlass, m.glass);
    doorGlassMesh.position.set(0.05, 0.42, 0.64);
    driverDoorPivot.add(doorGlassMesh);
    bodyGroup.add(driverDoorPivot);
    bodyMesh.onBeforeRender = () => { bodyMat.userData.doorOpen.value = Math.abs(driverDoorPivot.rotation.y) > 0.04 ? 1 : 0; };

    // Crisp Recessed Headlights & Wide LED Taillights
    const headLightMat = sharedLights
      ? m.sharedHead
      : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 0.9 });
    const brakeLightMat = sharedLights
      ? m.sharedTailDim
      : new THREE.MeshStandardMaterial({ color: 0x991111, emissive: 0xff1111, emissiveIntensity: 0.4 });

    const hlY = liftY + (isSports ? 0.54 : isSuv || isMonster ? 0.78 : 0.64);
    const tlY = liftY + (isSports ? 0.68 : isSuv || isMonster ? 0.80 : 0.70);

    const headLightMesh = new THREE.Mesh(
      mergeVehicleParts([
        { geo: g.box, color: 0xffffff, pos: [-0.72, hlY, -2.26], scale: [0.46, 0.13, 0.08] },
        { geo: g.box, color: 0xffffff, pos: [ 0.72, hlY, -2.26], scale: [0.46, 0.13, 0.08] },
      ]),
      headLightMat
    );
    const tailLightMesh = new THREE.Mesh(
      mergeVehicleParts(
        isSports
          ? [{ geo: g.box, color: 0xffffff, pos: [0, tlY, 2.25], scale: [1.78, 0.10, 0.08] }] // Sleek full-width supercar LED bar!
          : [
              { geo: g.box, color: 0xffffff, pos: [-0.72, tlY, 2.25], scale: [0.46, 0.15, 0.08] },
              { geo: g.box, color: 0xffffff, pos: [ 0.72, tlY, 2.25], scale: [0.46, 0.15, 0.08] },
            ]
      ),
      brakeLightMat
    );
    bodyGroup.add(headLightMesh, tailLightMesh);

    if (isPolice) {
      const rMat = redSirenMat || new THREE.MeshBasicMaterial({ color: 0xff1111, toneMapped: false });
      const bMat = blueSirenMat || new THREE.MeshBasicMaterial({ color: 0x1166ff, toneMapped: false });
      const baseBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.06, 0.24), m.rotor);
      baseBar.position.set(0, 1.42, 0.10);
      const redBar = new THREE.Mesh(g.siren, rMat);
      redBar.position.set(-0.34, 1.48, 0.10);
      const blueBar = new THREE.Mesh(g.siren, bMat);
      blueBar.position.set( 0.34, 1.48, 0.10);
      bodyGroup.add(baseBar, redBar, blueBar);
    }

    // 4 Detailed 5-Spoke Alloy Wheels with Brake Calipers
    const wxOff = isMonster ? 1.32 : 1.02;
    const wyOff = isMonster ? 0.76 : 0.36;
    const wzF = isMonster ? -1.46 : -1.36;
    const wzR = isMonster ? 1.46 : 1.36;
    const activeWheelGeo = isMonster
      ? this.monsterWheelGeo
      : isPolice
        ? this.policeWheelGeo
        : this.wheelGeo;

    const wheelOffsets = [
      [-wxOff, wyOff, wzF, true],
      [ wxOff, wyOff, wzF, true],
      [-wxOff, wyOff, wzR, false],
      [ wxOff, wyOff, wzR, false],
    ];
    const wheels = [];
    const frontWheelPivots = [];

    wheelOffsets.forEach(([wx, wy, wz, isFront]) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheelMesh = new THREE.Mesh(activeWheelGeo, m.wheel);
      pivot.add(wheelMesh);
      root.add(pivot);
      wheels.push(wheelMesh);
      if (isFront) frontWheelPivots.push(pivot);
    });

    // seated driver (visible through the glass; hidden/shown by whoever owns the car)
    const driver = VehicleFactory.makeDriver(type, isPolice, liftY);
    root.add(driver);

    root.userData = {
      driver,
      glassMesh,
      glassHits: 0,
      glassDecals: [],
      liftY,
      type,
      colorHex: paintColor,
      bodyGroup,
      bodyMesh,
      hoodMesh,
      doorMesh,
      baseBodyMat: bodyMat,
      hoodPivot,
      driverDoorPivot,
      headLightMesh,
      tailLightMesh,
      headLightMat,
      brakeLightMat,
      sharedLights,
      wheels,
      frontWheelPivots,
      propeller: null,
      mainRotor: null,
      tailRotor: null,
      afterburner: null,
    };

    return root;
  }

  static applyVisualDamage(vehicleRoot, hpRatio) {
    const ud = vehicleRoot.userData;
    if (!ud) return;
    if (ud.real) { realDamage(vehicleRoot, hpRatio); return; }
    if (hpRatio <= 0) {
      if (ud.bodyMesh) ud.bodyMesh.material = this.mats.wreck;
      if (ud.hoodMesh) ud.hoodMesh.material = this.mats.wreck;
      if (ud.doorMesh) ud.doorMesh.material = this.mats.wreck;
      if (ud.hoodPivot) ud.hoodPivot.rotation.x = -0.42;
      if (ud.headLightMesh) ud.headLightMesh.visible = false;
      if (ud.tailLightMesh) ud.tailLightMesh.visible = false;
      if (ud.afterburner) ud.afterburner.visible = false;
    } else {
      if (ud.bodyMesh) ud.bodyMesh.material = ud.baseBodyMat;
      if (ud.hoodMesh) ud.hoodMesh.material = ud.baseBodyMat;
      if (ud.doorMesh) ud.doorMesh.material = ud.baseBodyMat;
      if (ud.headLightMesh) ud.headLightMesh.visible = true;
      if (ud.tailLightMesh) ud.tailLightMesh.visible = true;
      if (ud.hoodPivot) ud.hoodPivot.rotation.x = hpRatio < 0.45 ? -(0.45 - hpRatio) * 0.55 : 0;
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Vehicle smoke / fire / explosions: soft camera-facing puffs instead of solid polyhedra.
//  - smoke: normal blending, noisy soft sprite, grows + rises + drifts with the wind, fades in AND out
//  - fire: additive teardrop flames with a yellow -> orange -> red ramp and flicker, plus embers
//  - a flickering orange point light while something burns, tinted by the time of day for the smoke
// Two instanced billboard systems (one draw call each), driven by plain typed arrays.
// ---------------------------------------------------------------------------------------------
function makePuffTexture(kind) {
  const S = 128, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  // tiny deterministic value noise
  const rnd = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const vn = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return (rnd(xi, yi) * (1 - u) + rnd(xi + 1, yi) * u) * (1 - v) + (rnd(xi, yi + 1) * (1 - u) + rnd(xi + 1, yi + 1) * u) * v;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const nx = (x / S) * 2 - 1, ny = (y / S) * 2 - 1;
    let a;
    if (kind === 'flame') {
      // teardrop: wide at the bottom, pointed at the top (y grows downward in the canvas)
      const t = (ny + 1) / 2;                       // 0 top .. 1 bottom
      const half = Math.pow(t, 0.8) * 0.78;          // half width at this height
      const d = Math.abs(nx) / Math.max(0.05, half);
      a = Math.max(0, 1 - d * d) * Math.min(1, t * 2.2) * (1 - Math.pow(Math.max(0, t - 0.55) / 0.45, 2.2));
      a *= 0.65 + 0.7 * vn(x * 0.09, y * 0.09 + 3.0);
    } else {
      const r = Math.hypot(nx, ny);
      const n = 0.55 * vn(x * 0.06, y * 0.06) + 0.3 * vn(x * 0.13 + 7, y * 0.13) + 0.15 * vn(x * 0.27, y * 0.27 + 2);
      a = Math.max(0, 1 - r * (0.95 + 0.5 * (1 - n))) ;
      a = Math.pow(a, 0.9) * (0.55 + 0.9 * n);
    }
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
    img.data[i + 3] = Math.max(0, Math.min(255, a * 255));
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class SpriteSystem {
  constructor(scene, count, tex, additive) {
    this.count = count;
    this.alive = new Uint8Array(count);
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count).fill(1);
    this.size0 = new Float32Array(count);
    this.size1 = new Float32Array(count);
    this.rot = new Float32Array(count);
    this.spin = new Float32Array(count);
    this.drag = new Float32Array(count).fill(0.5);
    this.rise = new Float32Array(count);
    this.col0 = new Float32Array(count * 3);
    this.col1 = new Float32Array(count * 3);
    this.alpha = new Float32Array(count);
    this.idx = 0;
    this.additive = additive;

    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.aPos = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aData = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage); // size, rot
    this.aCol = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);  // rgb, alpha
    geo.setAttribute('aPos', this.aPos);
    geo.setAttribute('aData', this.aData);
    geo.setAttribute('aCol', this.aCol);
    geo.instanceCount = count;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: tex }, uLight: { value: 1 } },
      vertexShader: `
        attribute vec3 aPos; attribute vec2 aData; attribute vec4 aCol;
        varying vec2 vUv; varying vec4 vCol;
        void main() {
          vUv = uv; vCol = aCol;
          vec4 mv = viewMatrix * vec4(aPos, 1.0);
          float c = cos(aData.y), s = sin(aData.y);
          vec2 q = position.xy * aData.x;
          mv.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; uniform float uLight;
        varying vec2 vUv; varying vec4 vCol;
        void main() {
          float a = texture2D(uMap, vUv).a * vCol.a;
          if (a < 0.004) discard;
          vec3 col = vCol.rgb * ${additive ? '1.0' : 'uLight'};
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
    scene.add(this.mesh);
    this.scene = scene;
    // park everything
    for (let i = 0; i < count; i++) this.aCol.array[i * 4 + 3] = 0;
  }

  spawn(p) {
    const i = this.idx; this.idx = (this.idx + 1) % this.count;
    this.alive[i] = 1;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = p.vx; this.vel[i * 3 + 1] = p.vy; this.vel[i * 3 + 2] = p.vz;
    this.life[i] = this.maxLife[i] = p.life;
    this.size0[i] = p.s0; this.size1[i] = p.s1;
    this.rot[i] = Math.random() * 6.283; this.spin[i] = (Math.random() - 0.5) * (p.spin ?? 1.2);
    this.drag[i] = p.drag ?? 0.5; this.rise[i] = p.rise ?? 0;
    this.col0[i * 3] = p.c0[0]; this.col0[i * 3 + 1] = p.c0[1]; this.col0[i * 3 + 2] = p.c0[2];
    this.col1[i * 3] = p.c1[0]; this.col1[i * 3 + 1] = p.c1[1]; this.col1[i * 3 + 2] = p.c1[2];
    this.alpha[i] = p.alpha;
  }

  update(delta, wind) {
    const pa = this.aPos.array, da = this.aData.array, ca = this.aCol.array;
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      this.life[i] -= delta;
      if (this.life[i] <= 0) { this.alive[i] = 0; ca[i * 4 + 3] = 0; continue; }
      const prog = 1 - this.life[i] / this.maxLife[i];
      const k = Math.pow(this.drag[i], delta);
      const i3 = i * 3;
      this.vel[i3] = this.vel[i3] * k + wind * delta * 0.9;
      this.vel[i3 + 1] = this.vel[i3 + 1] * (0.5 + 0.5 * k) + this.rise[i] * delta;
      this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * delta; this.pos[i3 + 1] += this.vel[i3 + 1] * delta; this.pos[i3 + 2] += this.vel[i3 + 2] * delta;
      this.rot[i] += this.spin[i] * delta;
      pa[i3] = this.pos[i3]; pa[i3 + 1] = this.pos[i3 + 1]; pa[i3 + 2] = this.pos[i3 + 2];
      // size eases out (fast growth first, like a real plume)
      const e = 1 - Math.pow(1 - prog, 2);
      da[i * 2] = this.size0[i] + (this.size1[i] - this.size0[i]) * e;
      da[i * 2 + 1] = this.rot[i];
      for (let c = 0; c < 3; c++) ca[i * 4 + c] = this.col0[i3 + c] + (this.col1[i3 + c] - this.col0[i3 + c]) * prog;
      // fade in over the first 12 %, out over the rest
      const fin = Math.min(1, prog / 0.12), fout = 1 - Math.pow(prog, 1.6);
      ca[i * 4 + 3] = this.alpha[i] * fin * fout;
    }
    this.aPos.needsUpdate = this.aData.needsUpdate = this.aCol.needsUpdate = true;
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.uniforms.uMap.value.dispose();
    this.mat.dispose();
  }
}

export class VehicleFX {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new SpriteSystem(scene, 260, makePuffTexture('smoke'), false);
    this.fire = new SpriteSystem(scene, 160, makePuffTexture('flame'), true);
    this.flashLight = new THREE.PointLight(0xff7b22, 0, 42);
    this.flashLight.position.set(0, -30, 0);
    this.scene.add(this.flashLight);
    this.fireLight = new THREE.PointLight(0xff8a2a, 0, 16);
    this.fireLight.position.set(0, -30, 0);
    this.scene.add(this.fireLight);
    this._fireT = 0;
    this._t = 0;
    this._fireAge = 99;
  }

  // called every ~0.05-0.14 s per damaged car. isBlack = heavy (dark) smoke, isFire = engine fire
  emitEngineSmoke(carMesh, isBlack = false, isFire = false) {
    const h = carMesh.rotation.y;
    const fx = -Math.sin(h), fz = -Math.cos(h);          // forward (hood side)
    const rx = Math.cos(h), rz = -Math.sin(h);            // right
    const sx = carMesh.position.x + fx * 1.35 + rx * (Math.random() - 0.5) * 0.7;
    const sz = carMesh.position.z + fz * 1.35 + rz * (Math.random() - 0.5) * 0.7;
    const sy = carMesh.position.y + 0.95;

    if (isFire) {
      this._fireAge = 0;
      this.fireLight.position.set(sx, sy + 0.8, sz);
      // 2 flame tongues + an ember now and then, then thick dark smoke above them
      for (let k = 0; k < 2; k++) {
        const hot = Math.random();
        this.fire.spawn({
          x: sx + (Math.random() - 0.5) * 0.6, y: sy + Math.random() * 0.25, z: sz + (Math.random() - 0.5) * 0.6,
          vx: (Math.random() - 0.5) * 0.5, vy: 1.6 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 0.5,
          life: 0.38 + Math.random() * 0.28, s0: 0.7 + Math.random() * 0.4, s1: 0.45, spin: 0.4, drag: 0.4, rise: 2.2,
          c0: hot > 0.5 ? [1.0, 0.86, 0.38] : [1.0, 0.62, 0.16], c1: [0.9, 0.16, 0.02], alpha: 0.95,
        });
      }
      if (Math.random() < 0.35) {
        this.fire.spawn({
          x: sx, y: sy + 0.4, z: sz,
          vx: (Math.random() - 0.5) * 3.2, vy: 3 + Math.random() * 3.5, vz: (Math.random() - 0.5) * 3.2,
          life: 0.7 + Math.random() * 0.6, s0: 0.09, s1: 0.04, spin: 0, drag: 0.6, rise: -4.0,
          c0: [1.0, 0.8, 0.3], c1: [1.0, 0.25, 0.05], alpha: 1.0,
        });
      }
    }
    // smoke: fire -> dark and heavy, damaged -> grey, light damage -> pale steam
    const dark = isFire || isBlack;
    this.smoke.spawn({
      x: sx + (Math.random() - 0.5) * 0.4, y: sy + (isFire ? 0.9 : 0.15), z: sz + (Math.random() - 0.5) * 0.4,
      vx: (Math.random() - 0.5) * 0.7, vy: (dark ? 1.9 : 1.3) + Math.random() * 0.9, vz: (Math.random() - 0.5) * 0.7,
      life: dark ? 2.6 + Math.random() * 1.4 : 1.7 + Math.random() * 0.8,
      s0: dark ? 0.9 : 0.6, s1: dark ? 4.6 + Math.random() * 1.6 : 2.6 + Math.random(),
      spin: 0.7, drag: 0.55, rise: dark ? 0.9 : 0.5,
      c0: dark ? [0.05, 0.05, 0.06] : [0.78, 0.8, 0.82], c1: dark ? [0.2, 0.2, 0.22] : [0.9, 0.9, 0.92],
      alpha: dark ? 0.62 : 0.42,
    });
  }

  // the cloud off a sliding tyre; on a wet or snowy road it is pale spray
  emitTyreSmoke(x, y, z, wet = false) {
    this.smoke.spawn({
      x: x + (Math.random() - 0.5) * 0.3, y: y + 0.18, z: z + (Math.random() - 0.5) * 0.3,
      vx: (Math.random() - 0.5) * 1.1, vy: 0.5 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 1.1,
      life: 0.9 + Math.random() * 0.6, s0: 0.6, s1: 2.6 + Math.random() * 1.2, spin: 0.8, drag: 0.7, rise: 0.5,
      c0: wet ? [0.85, 0.88, 0.93] : [0.72, 0.72, 0.72], c1: [0.9, 0.9, 0.9], alpha: wet ? 0.4 : 0.55,
    });
  }

  spawnExplosion(pos) {
    this.flashLight.position.set(pos.x, pos.y + 2.4, pos.z);
    this.flashLight.intensity = 95;
    this._fireAge = 0;
    this.fireLight.position.set(pos.x, pos.y + 1.4, pos.z);
    // fireball core + billowing flames
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * 6.283, r = Math.random() * 1.2, sp = 1.5 + Math.random() * 6.5;
      this.fire.spawn({
        x: pos.x + Math.cos(a) * r, y: pos.y + 0.6 + Math.random() * 1.0, z: pos.z + Math.sin(a) * r,
        vx: Math.cos(a) * sp, vy: 2 + Math.random() * 6.5, vz: Math.sin(a) * sp,
        life: 0.5 + Math.random() * 0.5, s0: 1.6 + Math.random() * 1.0, s1: 3.4 + Math.random() * 2.0, spin: 1.0, drag: 0.22, rise: 3.0,
        c0: i % 3 === 0 ? [1.0, 0.95, 0.6] : [1.0, 0.66, 0.2], c1: [0.8, 0.12, 0.02], alpha: 0.9,
      });
    }
    // a rolling cloud of black smoke that lingers and climbs
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.283, sp = 0.6 + Math.random() * 4.2;
      this.smoke.spawn({
        x: pos.x + (Math.random() - 0.5) * 1.8, y: pos.y + 0.8 + Math.random() * 1.2, z: pos.z + (Math.random() - 0.5) * 1.8,
        vx: Math.cos(a) * sp, vy: 2.2 + Math.random() * 4.5, vz: Math.sin(a) * sp,
        life: 2.6 + Math.random() * 2.4, s0: 1.4, s1: 6.5 + Math.random() * 4.0, spin: 0.5, drag: 0.3, rise: 1.2,
        c0: [0.04, 0.04, 0.05], c1: [0.22, 0.22, 0.24], alpha: 0.7,
      });
    }
    // sparks
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * 6.283, sp = 3 + Math.random() * 11;
      this.fire.spawn({
        x: pos.x, y: pos.y + 0.9, z: pos.z,
        vx: Math.cos(a) * sp, vy: 4 + Math.random() * 9, vz: Math.sin(a) * sp,
        life: 0.8 + Math.random() * 0.9, s0: 0.11, s1: 0.04, spin: 0, drag: 0.7, rise: -9,
        c0: [1.0, 0.85, 0.4], c1: [1.0, 0.3, 0.05], alpha: 1.0,
      });
    }
  }

  update(delta) {
    this._t += delta;
    if (this.flashLight.intensity > 0.1) this.flashLight.intensity = Math.max(0, this.flashLight.intensity - delta * 140);
    // burning light: flickers while fire was emitted in the last 0.25 s
    this._fireAge += delta;
    const burning = this._fireAge < 0.25;
    const target = burning ? 14 + Math.sin(this._t * 31) * 3 + Math.sin(this._t * 17.3) * 2.5 : 0;
    this.fireLight.intensity += (target - this.fireLight.intensity) * Math.min(1, delta * 10);
    // smoke is unlit: tint it by how bright the sky is so it is not glowing white at night
    const bg = this.scene.background;
    const lum = bg && bg.isColor ? bg.r * 0.3 + bg.g * 0.59 + bg.b * 0.11 : 0.6;
    this.smoke.mat.uniforms.uLight.value = Math.max(0.28, Math.min(1.0, 0.25 + lum * 1.2));
    this.smoke.update(delta, 0.8);
    this.fire.update(delta, 0.3);
  }

  destroy() {
    this.smoke.dispose();
    this.fire.dispose();
    this.scene.remove(this.flashLight, this.fireLight);
  }
}
