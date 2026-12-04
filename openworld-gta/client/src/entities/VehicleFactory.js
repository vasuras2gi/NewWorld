import * as THREE from 'three';

export const VEHICLE_SPECS = {
  sports:  { name: 'SPORTS COUPE',   category: 'car',   maxSpeed: 48, accel: 25, handling: 3.1, maxHp: 110, radius: 1.9 },
  sedan:   { name: 'CITY SEDAN',     category: 'car',   maxSpeed: 35, accel: 17, handling: 2.7, maxHp: 120, radius: 1.9 },
  suv:     { name: 'HEAVY SUV',      category: 'car',   maxSpeed: 32, accel: 15, handling: 2.3, maxHp: 175, radius: 2.0 },
  taxi:    { name: 'CITY TAXI',      category: 'car',   maxSpeed: 37, accel: 18, handling: 2.8, maxHp: 125, radius: 1.9 },
  police:  { name: 'POLICE CRUISER', category: 'car',   maxSpeed: 46, accel: 23, handling: 3.0, maxHp: 165, radius: 1.9 },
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
function createSideExtrude(pointsZY, width, bevel = 0.07) {
  const shape = new THREE.Shape();
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerW = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.translate(0, 0, -innerW * 0.5);
  // Rotate -90 deg around Y -> shapeX maps to +Z (front=-Z, rear=+Z), depth maps to X!
  geo.rotateY(-Math.PI / 2);
  return geo;
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

// Self-contained high-speed non-indexed merger -> crisp faceted normals + zero draw-call bloat!
function mergeVehicleParts(parts) {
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
  merged.computeVertexNormals();
  merged.computeBoundingSphere();
  return merged;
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
      taxiSign: new THREE.BoxGeometry(0.68, 0.22, 0.24),
      siren: new THREE.BoxGeometry(0.52, 0.14, 0.22),
      box: new THREE.BoxGeometry(1, 1, 1),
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
        flatShading: true,
        roughness: 0.32,
        metalness: 0.38,
        clearcoat: 0.72,
        clearcoatRoughness: 0.16,
      }),
      bodySports: new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.20,
        metalness: 0.58,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      }),
      wheel: new THREE.MeshStandardMaterial({
        vertexColors: true,
        flatShading: true,
        roughness: 0.52,
        metalness: 0.55,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0x0b172a,
        flatShading: true,
        roughness: 0.06,
        metalness: 0.88,
        clearcoat: 1.0,
      }),
      rotor: new THREE.MeshStandardMaterial({
        color: 0x1e242c,
        flatShading: true,
        roughness: 0.35,
        metalness: 0.7,
      }),
      wreck: new THREE.MeshStandardMaterial({
        color: 0x1b1b1d,
        flatShading: true,
        roughness: 0.96,
        metalness: 0.1,
      }),
      sharedHead: new THREE.MeshBasicMaterial({ color: 0xfff8d6, toneMapped: false }),
      sharedTailDim: new THREE.MeshBasicMaterial({ color: 0xb91c1c }),
      sharedTailBrake: new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false }),
      afterburner: new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: false }),
    };
  }

  static createBike(colorHex, sharedLights) {
    const g = this.geos;
    const m = this.mats;
    const root = new THREE.Group();
    const bodyGroup = new THREE.Group();
    root.add(bodyGroup);

    const trimHex = 0x14181f;
    const metalHex = 0x94a3b8;
    const bodyMesh = new THREE.Mesh(
      mergeVehicleParts([
        // Sculpted Extruded Superbike Racing Fairing & Tank!
        { geo: g.bikeFairing, color: colorHex },
        // Racing Stripe & Seat Pad
        { geo: g.box, color: 0xf8fafc, pos: [0, 0.98, -0.35], rot: [-0.22, 0, 0], scale: [0.16, 0.04, 0.55] },
        { geo: g.box, color: trimHex, pos: [0, 0.85, 0.28], rot: [0.06, 0, 0], scale: [0.34, 0.11, 0.62] },
        // Exposed Engine Block, Swingarm & Twin Chrome Exhausts
        { geo: g.box, color: 0x262d38, pos: [0, 0.48, -0.05], scale: [0.38, 0.34, 0.58] },
        { geo: g.box, color: metalHex, pos: [-0.14, 0.38, 0.50], scale: [0.06, 0.08, 0.82] },
        { geo: g.box, color: metalHex, pos: [0.14, 0.38, 0.50], scale: [0.06, 0.08, 0.82] },
        { geo: g.cyl, color: metalHex, pos: [-0.24, 0.52, 0.62], rot: [Math.PI / 2 - 0.24, 0, 0], scale: [0.10, 0.82, 0.10] },
        { geo: g.cyl, color: metalHex, pos: [0.24, 0.52, 0.62], rot: [Math.PI / 2 - 0.24, 0, 0], scale: [0.10, 0.82, 0.10] },
        // Gold USD Front Forks + Clip-On Handlebars + Mirrors
        { geo: g.cyl, color: 0xfacc15, pos: [-0.13, 0.66, -0.82], rot: [-0.36, 0, 0], scale: [0.055, 0.76, 0.055] },
        { geo: g.cyl, color: 0xfacc15, pos: [0.13, 0.66, -0.82], rot: [-0.36, 0, 0], scale: [0.055, 0.76, 0.055] },
        { geo: g.box, color: trimHex, pos: [0, 1.03, -0.62], scale: [0.84, 0.045, 0.055] },
        { geo: g.box, color: 0x0f172a, pos: [-0.42, 1.03, -0.62], scale: [0.14, 0.058, 0.058] },
        { geo: g.box, color: 0x0f172a, pos: [0.42, 1.03, -0.62], scale: [0.14, 0.058, 0.058] },
      ]),
      m.bodySports
    );
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyGroup.add(bodyMesh);

    const glassMesh = new THREE.Mesh(
      mergeVehicleParts([{ geo: g.box, color: 0xffffff, pos: [0, 1.12, -0.80], rot: [0.72, 0, 0], scale: [0.34, 0.30, 0.045] }]),
      m.glass
    );
    bodyGroup.add(glassMesh);

    const headLightMat = sharedLights
      ? m.sharedHead
      : new THREE.MeshStandardMaterial({ color: 0xfff8d6, emissive: 0xfff4c2, emissiveIntensity: 1.1 });
    const brakeLightMat = sharedLights
      ? m.sharedTailDim
      : new THREE.MeshStandardMaterial({ color: 0x991111, emissive: 0xff1111, emissiveIntensity: 0.45 });

    const headLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), headLightMat);
    headLightMesh.position.set(0, 0.84, -1.12);
    const tailLightMesh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.08), brakeLightMat);
    tailLightMesh.position.set(0, 0.88, 1.10);
    bodyGroup.add(headLightMesh, tailLightMesh);

    const wheels = [];
    const frontWheelPivots = [];
    [[0, 0.35, -0.96, true], [0, 0.35, 0.94, false]].forEach(([wx, wy, wz, isFront]) => {
      const pivot = new THREE.Group();
      pivot.position.set(wx, wy, wz);
      const wheelMesh = new THREE.Mesh(this.bikeWheelGeo, m.wheel);
      pivot.add(wheelMesh);
      root.add(pivot);
      wheels.push(wheelMesh);
      if (isFront) frontWheelPivots.push(pivot);
    });

    root.userData = {
      type: 'bike',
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

  static createVehicle(
    type = 'sedan',
    colorHex = 0xe63946,
    { redSirenMat = null, blueSirenMat = null, sharedLights = false } = {}
  ) {
    this.initAssets();
    if (type === 'bike') return this.createBike(colorHex, sharedLights);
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
    const bodyMat = isSports ? m.bodySports : m.bodyStandard;

    const liftY = isMonster ? 0.56 : 0;
    const lowerGeo = isSports ? g.sportsLower : (isSuv || isMonster) ? g.suvLower : g.sedanLower;
    const cabinGeo = isSports ? g.sportsCabin : (isSuv || isMonster) ? g.suvCabin : g.sedanCabin;

    const bodyParts = [
      // Sculpted Chamfered Automotive Lower Body (with real wheel-arch cutouts!)
      { geo: lowerGeo, color: paintColor, pos: [0, liftY, 0] },
      // Sculpted Aerodynamic Cabin Roof & Pillars
      { geo: cabinGeo, color: isPolice ? whiteHex : paintColor, pos: [0, liftY, 0] },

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
        { geo: g.doorGlass, color: 0x0b172a, pos: [0.05, 0.42, 0.64] },
        { geo: g.doorHandle, color: chromeHex, pos: [-0.06, 0.14, 0.94] },
        { geo: g.mirror, color: trimHex, pos: [-0.12, 0.28, 0.12] },
      ]),
      bodyMat
    );
    driverDoorPivot.add(doorMesh);
    bodyGroup.add(driverDoorPivot);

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

    root.userData = {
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

export class VehicleFX {
  constructor(scene) {
    this.scene = scene;
    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();

    this.maxSmoke = 90;
    this.smokeIdx = 0;
    this.smokeMesh = new THREE.InstancedMesh(
      new THREE.DodecahedronGeometry(0.45, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72, depthWrite: false }),
      this.maxSmoke
    );
    this.smokeMesh.frustumCulled = false;
    this.smokes = Array.from({ length: this.maxSmoke }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      baseScale: 1,
      isFire: false,
    }));
    for (let i = 0; i < this.maxSmoke; i++) this.hide(this.smokeMesh, i);
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.smokeMesh);

    this.flashLight = new THREE.PointLight(0xff7b22, 0, 42);
    this.flashLight.position.set(0, -30, 0);
    this.scene.add(this.flashLight);
  }

  hide(mesh, i) {
    this.dummy.position.set(0, -60, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
  }

  emitEngineSmoke(carMesh, isBlack = false, isFire = false) {
    const h = carMesh.rotation.y;
    const ex = carMesh.position.x - Math.sin(h) * 1.45 + (Math.random() - 0.5) * 0.5;
    const ez = carMesh.position.z - Math.cos(h) * 1.45 + (Math.random() - 0.5) * 0.5;

    const idx = this.smokeIdx;
    this.smokeIdx = (this.smokeIdx + 1) % this.maxSmoke;
    const p = this.smokes[idx];
    p.active = true;
    p.pos.set(ex, carMesh.position.y + 0.95, ez);
    p.vel.set(
      (Math.random() - 0.5) * 1.2,
      isFire ? 3.2 + Math.random() * 2.4 : 2.0 + Math.random() * 1.5,
      (Math.random() - 0.5) * 1.2
    );
    p.maxLife = isFire ? 0.45 : 1.15;
    p.life = p.maxLife;
    p.baseScale = isFire ? 0.65 : 0.75;
    p.isFire = isFire;

    this.color.setHex(isFire ? (Math.random() > 0.4 ? 0xff6b00 : 0xffdd33) : isBlack ? 0x1e2229 : 0xcbd5e1);
    this.smokeMesh.setColorAt(idx, this.color);
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
  }

  spawnExplosion(pos) {
    this.flashLight.position.set(pos.x, pos.y + 2.4, pos.z);
    this.flashLight.intensity = 95;

    for (let i = 0; i < 32; i++) {
      const idx = this.smokeIdx;
      this.smokeIdx = (this.smokeIdx + 1) % this.maxSmoke;
      const p = this.smokes[idx];
      const isFire = i < 22;
      const angle = Math.random() * Math.PI * 2;
      const spd = isFire ? 4 + Math.random() * 10 : 2 + Math.random() * 6;

      p.active = true;
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 1.2,
        pos.y + 0.8 + Math.random() * 0.8,
        pos.z + (Math.random() - 0.5) * 1.2
      );
      p.vel.set(Math.cos(angle) * spd, (isFire ? 4 : 6) + Math.random() * 8, Math.sin(angle) * spd);
      p.maxLife = isFire ? 0.55 + Math.random() * 0.35 : 1.4 + Math.random() * 0.8;
      p.life = p.maxLife;
      p.baseScale = isFire ? 1.5 + Math.random() * 1.1 : 1.4 + Math.random() * 1.2;
      p.isFire = isFire;

      this.color.setHex(isFire ? (i % 2 === 0 ? 0xff5500 : 0xffcc22) : 0x181b22);
      this.smokeMesh.setColorAt(idx, this.color);
    }
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
  }

  update(delta) {
    if (this.flashLight.intensity > 0.1) {
      this.flashLight.intensity = Math.max(0, this.flashLight.intensity - delta * 140);
    }

    let dirty = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokes[i];
      if (!p.active) continue;
      dirty = true;

      p.life -= delta;
      if (p.life <= 0) {
        p.active = false;
        this.hide(this.smokeMesh, i);
        continue;
      }

      p.pos.addScaledVector(p.vel, delta);
      p.vel.x *= Math.pow(0.18, delta);
      p.vel.z *= Math.pow(0.18, delta);

      const prog = 1 - p.life / p.maxLife;
      const scale = p.isFire
        ? p.baseScale * Math.sin((1 - prog) * Math.PI * 0.85)
        : p.baseScale * (0.6 + prog * 1.7) * (1 - prog * 0.85);

      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(prog * 3, prog * 2, 0);
      this.dummy.scale.setScalar(Math.max(0.01, scale));
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) this.smokeMesh.instanceMatrix.needsUpdate = true;
  }

  destroy() {
    this.scene.remove(this.smokeMesh, this.flashLight);
    this.smokeMesh.geometry.dispose();
    this.smokeMesh.material.dispose();
  }
}