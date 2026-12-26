// =====================================================================================
//  MonsterFactory — articulated, low-poly hell creatures.
//  Every bone is ONE merged vertex-coloured mesh (+ one unlit glow mesh), so a whole
//  monster is ~30 draw calls and animates with simple joint rotations.
//
//  Conventions: model faces -Z, feet at y = 0.  Positive rotation.x on a hanging limb
//  swings it FORWARD; negative rotation.x on a shin/forearm-pivot bends the knee back.
// =====================================================================================
import * as THREE from "three";
import { mergeColoredParts } from "../utils/GeometryMerger";

const G = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(0.5, 1, 6),
  cone4: new THREE.ConeGeometry(0.5, 1, 4),
  sph: new THREE.IcosahedronGeometry(0.5, 1),
  rock: new THREE.IcosahedronGeometry(0.5, 0),
  cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 7),
  tri: new THREE.BufferGeometry(),
};
G.tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
G.tri.computeVertexNormals();

const P = (geo, color, pos = [0, 0, 0], scale = [1, 1, 1], rot = [0, 0, 0]) => ({ geo, color, pos, scale, rot });

function makeMats() {
  return {
    body: new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.78,
      metalness: 0.08,
      side: THREE.DoubleSide,
      emissive: 0x000000,
    }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
  };
}

function bone(parent, pos, body, glow, mats) {
  const pivot = new THREE.Group();
  pivot.position.set(pos[0], pos[1], pos[2]);
  if (body && body.length) {
    const m = new THREE.Mesh(mergeColoredParts(body), mats.body);
    m.castShadow = false;
    pivot.add(m);
  }
  if (glow && glow.length) {
    const m = new THREE.Mesh(mergeColoredParts(glow), mats.glow);
    pivot.add(m);
  }
  parent.add(pivot);
  return pivot;
}

// arm / leg with elbow / knee. Returns { up, low } pivots.
function limb(parent, pos, upLen, lowLen, w, c, mats, { upExtra = [], lowExtra = [], lowGlow = [], jointColor = null } = {}) {
  const upParts = [
    P(G.box, c, [0, -upLen / 2, 0], [w, upLen, w]),
    P(G.sph, jointColor ?? c, [0, 0, 0], [w * 1.25, w * 1.25, w * 1.25]),
    ...upExtra,
  ];
  const up = bone(parent, pos, upParts, null, mats);
  const lowParts = [
    P(G.box, c, [0, -lowLen / 2, 0], [w * 0.88, lowLen, w * 0.88]),
    P(G.sph, jointColor ?? c, [0, 0, 0], [w * 1.0, w * 1.0, w * 1.0]),
    ...lowExtra,
  ];
  // everything that sits past ~80% of the forearm / shin becomes a separate hand / foot joint (wrist & ankle)
  const thr = -lowLen * 0.8;
  const handParts = [], keepParts = [];
  for (const q of lowParts) (q.pos[1] <= thr && q.geo !== G.sph ? handParts : keepParts).push(q);
  const handGlow = [], keepGlow = [];
  for (const q of lowGlow) (q.pos[1] <= thr ? handGlow : keepGlow).push(q);
  const low = bone(up, [0, -upLen, 0], keepParts, keepGlow, mats);
  if (handParts.length || handGlow.length) {
    const sh = (q) => ({ ...q, pos: [q.pos[0], q.pos[1] + lowLen, q.pos[2]] });
    low.userData.hand = bone(low, [0, -lowLen, 0], handParts.map(sh), handGlow.map(sh), mats);
  }
  return { up, low };
}

const claws = (n, len, w, color, y, spread = 0.07, z = 0) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * spread;
    out.push(P(G.cone4, color, [x, y - len / 2, z], [w, len, w], [Math.PI, 0, 0]));
  }
  return out;
};

const spikes = (n, color, x0, y0, z0, dx, dy, dz, w, h, rot) => {
  const out = [];
  for (let i = 0; i < n; i++) out.push(P(G.cone, color, [x0 + dx * i, y0 + dy * i, z0 + dz * i], [w, h, w], rot));
  return out;
};

// ------------------------------------------------------------------------------------
export function buildMonster(type) {
  const mats = makeMats();
  const root = new THREE.Group(); // positioned / rotated by the manager
  const model = new THREE.Group(); // scaled
  root.add(model);
  const R = { mats, glowParts: [] };
  const build = { imp: buildImp, brute: buildBrute, demon: buildDemon, titan: buildTitan, reaper: buildReaper, warlord: buildWarlord, warlock: buildWarlock }[type];
  const S = build(model, mats, R);
  model.scale.setScalar(S);
  for (const [fk, hk] of [["foreL", "handL"], ["foreR", "handR"], ["shinL", "footL"], ["shinR", "footR"]]) if (R[fk]?.userData?.hand) R[hk] = R[fk].userData.hand;
  R.hips.userData.baseY = R.hips.position.y;
  root.rotation.order = "YXZ";
  return { group: root, model, parts: R, scale: S, mats };
}

// ===================================================================== IMP
function buildImp(model, mats, R) {
  const skin = 0xb8332a,
    dark = 0x6e1d1a,
    belly = 0xe08a4a,
    bone = 0xf2e8d5,
    glow = 0xffd23d,
    ember = 0xff6a1f;

  R.hips = bone_(model, [0, 1.15, 0], [P(G.box, dark, [0, 0, 0], [0.5, 0.34, 0.36]), P(G.box, 0x3b1d12, [0, -0.2, -0.2], [0.34, 0.3, 0.05])], null, mats);
  R.torso = bone_(
    R.hips,
    [0, 0.12, 0],
    [
      P(G.box, skin, [0, 0.3, 0], [0.62, 0.62, 0.4]),
      P(G.sph, belly, [0, 0.18, -0.1], [0.5, 0.45, 0.3]),
      P(G.sph, skin, [-0.34, 0.58, 0], [0.26, 0.26, 0.26]),
      P(G.sph, skin, [0.34, 0.58, 0], [0.26, 0.26, 0.26]),
      ...spikes(4, bone, 0, 0.1, 0.22, 0, 0.17, 0.02, 0.1, 0.22, [0.9, 0, 0]),
    ],
    null,
    mats
  );
  R.torso.rotation.x = 0.4; // hunched
  R.head = bone_(
    R.torso,
    [0, 0.68, -0.04],
    [
      P(G.sph, skin, [0, 0.22, -0.02], [0.62, 0.55, 0.6]),
      P(G.box, dark, [0, 0.3, -0.26], [0.5, 0.07, 0.1]),
      P(G.cone, skin, [0, 0.2, -0.36], [0.2, 0.22, 0.2], [-Math.PI / 2, 0, 0]),
      P(G.cone, skin, [-0.34, 0.3, 0.02], [0.2, 0.62, 0.1], [0, 0, 1.35]),
      P(G.cone, skin, [0.34, 0.3, 0.02], [0.2, 0.62, 0.1], [0, 0, -1.35]),
      P(G.cone, bone, [-0.14, 0.52, -0.02], [0.09, 0.3, 0.09], [0.1, 0, 0.3]),
      P(G.cone, bone, [0.14, 0.52, -0.02], [0.09, 0.3, 0.09], [0.1, 0, -0.3]),
    ],
    [P(G.box, glow, [-0.14, 0.24, -0.3], [0.13, 0.07, 0.04], [0, 0, 0.25]), P(G.box, glow, [0.14, 0.24, -0.3], [0.13, 0.07, 0.04], [0, 0, -0.25])],
    mats
  );
  R.jaw = bone_(
    R.head,
    [0, 0.08, -0.14],
    [
      P(G.box, dark, [0, -0.05, -0.1], [0.34, 0.1, 0.3]),
      ...spikes(4, 0xffffff, -0.12, 0.02, -0.22, 0.08, 0, 0, 0.06, 0.12, [0, 0, 0]),
    ],
    null,
    mats
  );
  const hand = (y) => claws(3, 0.24, 0.045, bone, y, 0.07);
  const aL = limb(R.torso, [-0.4, 0.58, 0], 0.5, 0.55, 0.13, skin, mats, { lowExtra: [P(G.sph, dark, [0, -0.58, 0], [0.16, 0.16, 0.16]), ...hand(-0.62)] });
  const aR = limb(R.torso, [0.4, 0.58, 0], 0.5, 0.55, 0.13, skin, mats, { lowExtra: [P(G.sph, dark, [0, -0.58, 0], [0.16, 0.16, 0.16]), ...hand(-0.62)] });
  R.armL = aL.up;
  R.foreL = aL.low;
  R.armR = aR.up;
  R.foreR = aR.low;
  const foot = [P(G.box, dark, [0, -0.04, -0.07], [0.15, 0.09, 0.28]), ...claws(3, 0.1, 0.04, bone, 0, 0.05, -0.22).map((c) => ({ ...c, rot: [Math.PI / 2, 0, 0] }))];
  const lL = limb(R.hips, [-0.17, -0.1, 0], 0.46, 0.5, 0.15, skin, mats, { lowExtra: foot.map((f) => ({ ...f, pos: [f.pos[0], f.pos[1] - 0.5, f.pos[2]] })) });
  const lR = limb(R.hips, [0.17, -0.1, 0], 0.46, 0.5, 0.15, skin, mats, { lowExtra: foot.map((f) => ({ ...f, pos: [f.pos[0], f.pos[1] - 0.5, f.pos[2]] })) });
  R.legL = lL.up;
  R.shinL = lL.low;
  R.legR = lR.up;
  R.shinR = lR.low;
  // spiked tail with a flaming spade tip
  R.tail = [];
  let parent = R.hips;
  for (let i = 0; i < 4; i++) {
    const tip = i === 3;
    const t = bone_(
      parent,
      i === 0 ? [0, -0.05, 0.2] : [0, 0, 0.26],
      [P(G.cone, skin, [0, 0, 0.13], [0.12 - i * 0.02, 0.3, 0.12 - i * 0.02], [Math.PI / 2, 0, 0])],
      tip ? [P(G.cone4, ember, [0, 0, 0.3], [0.22, 0.34, 0.05], [Math.PI / 2, 0, 0]), P(G.cone4, glow, [0, 0, 0.26], [0.14, 0.24, 0.04], [Math.PI / 2, 0, 0])] : null,
      mats
    );
    R.tail.push(t);
    parent = t;
  }
  return 0.62;
}

// ===================================================================== BRUTE
function buildBrute(model, mats, R) {
  const skin = 0x7a2f2c,
    dark = 0x40201f,
    stone = 0x6b6862,
    stoneD = 0x4a4843,
    bone = 0xe9e1cf,
    lava = 0xff7a1a,
    cloth = 0x4d3322;

  R.hips = bone_(
    model,
    [0, 1.3, 0],
    [
      P(G.box, dark, [0, 0, 0], [0.9, 0.4, 0.6]),
      P(G.box, cloth, [0, -0.38, -0.32], [0.64, 0.55, 0.06]),
      P(G.box, cloth, [0, -0.34, 0.32], [0.5, 0.45, 0.05]),
      P(G.box, 0x2a2420, [0, 0.12, 0], [0.96, 0.1, 0.66]),
      P(G.sph, bone, [0, 0.1, -0.36], [0.22, 0.26, 0.14]),
    ],
    null,
    mats
  );
  R.torso = bone_(
    R.hips,
    [0, 0.2, 0],
    [
      P(G.box, skin, [0, 0.55, 0], [1.3, 0.95, 0.82]),
      P(G.sph, skin, [0, 0.05, -0.1], [1.05, 0.7, 0.8]),
      P(G.box, stone, [0, 0.72, -0.43], [1.0, 0.62, 0.1]),
      P(G.box, stoneD, [0, 0.35, -0.44], [0.8, 0.22, 0.08]),
      P(G.box, stone, [-0.85, 1.0, 0], [0.62, 0.3, 0.8]),
      P(G.box, stone, [0.85, 1.0, 0], [0.62, 0.3, 0.8]),
      ...spikes(3, bone, -0.85, 1.28, -0.2, 0, 0, 0.2, 0.16, 0.4, [0, 0, 0]),
      ...spikes(3, bone, 0.85, 1.28, -0.2, 0, 0, 0.2, 0.16, 0.4, [0, 0, 0]),
      ...spikes(5, bone, -0.5, 0.95, 0.42, 0.25, 0, 0, 0.13, 0.4, [0.8, 0, 0]),
    ],
    [
      P(G.box, lava, [0, 0.72, -0.5], [0.06, 0.5, 0.03]),
      P(G.box, lava, [-0.2, 0.76, -0.5], [0.04, 0.28, 0.03], [0, 0, 0.5]),
      P(G.box, lava, [0.2, 0.76, -0.5], [0.04, 0.28, 0.03], [0, 0, -0.5]),
      P(G.box, lava, [0, 0.32, -0.5], [0.5, 0.04, 0.03]),
    ],
    mats
  );
  R.torso.rotation.x = 0.25;
  R.head = bone_(
    R.torso,
    [0, 1.14, -0.22],
    [
      P(G.box, skin, [0, 0.18, 0], [0.54, 0.46, 0.5]),
      P(G.box, dark, [0, 0.34, -0.2], [0.6, 0.12, 0.2]),
      // ram horns
      P(G.cone, bone, [-0.34, 0.34, 0], [0.2, 0.5, 0.2], [0, 0, 1.0]),
      P(G.cone, bone, [-0.58, 0.2, 0], [0.16, 0.36, 0.16], [0, 0, 0.1]),
      P(G.cone, bone, [0.34, 0.34, 0], [0.2, 0.5, 0.2], [0, 0, -1.0]),
      P(G.cone, bone, [0.58, 0.2, 0], [0.16, 0.36, 0.16], [0, 0, -0.1]),
    ],
    [P(G.box, 0xffe14d, [-0.14, 0.22, -0.26], [0.12, 0.07, 0.04]), P(G.box, 0xffe14d, [0.14, 0.22, -0.26], [0.12, 0.07, 0.04])],
    mats
  );
  R.jaw = bone_(
    R.head,
    [0, 0.0, -0.18],
    [
      P(G.box, dark, [0, -0.06, -0.08], [0.46, 0.16, 0.34]),
      P(G.cone, bone, [-0.2, 0.1, -0.2], [0.09, 0.3, 0.09], [0.15, 0, 0.1]),
      P(G.cone, bone, [0.2, 0.1, -0.2], [0.09, 0.3, 0.09], [0.15, 0, -0.1]),
    ],
    null,
    mats
  );
  const brace = (sx) => [P(G.cyl, stoneD, [0, -0.78, 0], [0.5, 0.4, 0.5]), ...spikes(3, bone, 0, -0.8, -0.24, 0, 0, 0, 0.1, 0.22, [-Math.PI / 2, 0, 0]).map((s, i) => ({ ...s, pos: [(i - 1) * 0.15 * sx, -0.8, -0.26] }))];
  const fist = [P(G.box, skin, [0, -1.12, 0], [0.58, 0.52, 0.58]), ...[-0.18, 0, 0.18].map((x) => P(G.cone, bone, [x, -1.1, -0.32], [0.1, 0.18, 0.1], [-Math.PI / 2, 0, 0]))];
  const aL = limb(R.torso, [-0.92, 0.95, 0], 0.85, 0.85, 0.36, skin, mats, { lowExtra: [...brace(1), ...fist], jointColor: stone });
  const aR = limb(R.torso, [0.92, 0.95, 0], 0.85, 0.85, 0.36, skin, mats, { lowExtra: [...brace(-1), ...fist], jointColor: stone });
  R.armL = aL.up;
  R.foreL = aL.low;
  R.armR = aR.up;
  R.foreR = aR.low;
  // spiked bone club: extends along the forearm axis (-y) past the fist
  R.weapon = bone_(
    R.foreR,
    [0, -1.1, 0],
    [
      P(G.cyl, 0x5a4636, [0, -0.7, 0], [0.22, 1.6, 0.22]),
      P(G.sph, stoneD, [0, -1.55, 0], [0.6, 0.6, 0.6]),
      ...spikes(6, bone, 0, 0, 0, 0, 0, 0, 0.14, 0.36, [0, 0, 0]).map((sp, i) => {
        const a = (i / 6) * Math.PI * 2;
        return { ...sp, pos: [Math.cos(a) * 0.32, -1.55, Math.sin(a) * 0.32], rot: [Math.sin(a) * 1.5, 0, -Math.cos(a) * 1.5] };
      }),
    ],
    null,
    mats
  );
  const hoof = [P(G.box, stoneD, [0, -0.5, -0.1], [0.5, 0.18, 0.7])];
  const lL = limb(R.hips, [-0.3, -0.12, 0], 0.6, 0.55, 0.42, skin, mats, { lowExtra: hoof, jointColor: stone });
  const lR = limb(R.hips, [0.3, -0.12, 0], 0.6, 0.55, 0.42, skin, mats, { lowExtra: hoof, jointColor: stone });
  R.legL = lL.up;
  R.shinL = lL.low;
  R.legR = lR.up;
  R.shinR = lR.low;
  return 1.1;
}

// ===================================================================== DEMON
function buildDemon(model, mats, R) {
  const skin = 0x3b1f52,
    dark = 0x1d0d2b,
    membrane = 0x5b1470,
    bone = 0xd9cfe8,
    glow = 0x6be7ff,
    fire = 0xff7b1c;

  R.hips = bone_(model, [0, 1.28, 0], [P(G.box, dark, [0, 0, 0], [0.55, 0.32, 0.36]), P(G.box, 0x2a0f3a, [0, -0.3, -0.2], [0.4, 0.55, 0.05], [0.1, 0, 0]), P(G.box, 0x2a0f3a, [0, -0.28, 0.2], [0.34, 0.5, 0.05], [-0.1, 0, 0])], null, mats);
  R.torso = bone_(
    R.hips,
    [0, 0.15, 0],
    [
      P(G.box, skin, [0, 0.4, 0], [0.72, 0.8, 0.44]),
      P(G.box, dark, [0, 0.55, -0.23], [0.5, 0.4, 0.05]),
      P(G.sph, dark, [-0.42, 0.78, 0], [0.3, 0.3, 0.3]),
      P(G.sph, dark, [0.42, 0.78, 0], [0.3, 0.3, 0.3]),
      ...spikes(2, bone, -0.42, 1.0, 0, 0.84, 0, 0, 0.1, 0.34, [0, 0, 0.3]),
    ],
    [P(G.box, glow, [0, 0.62, -0.27], [0.04, 0.34, 0.02]), P(G.box, glow, [0, 0.5, -0.27], [0.34, 0.03, 0.02]), P(G.box, glow, [0, 0.38, -0.27], [0.26, 0.03, 0.02])],
    mats
  );
  R.head = bone_(
    R.torso,
    [0, 0.98, -0.02],
    [
      P(G.box, skin, [0, 0.2, 0], [0.42, 0.5, 0.44]),
      P(G.cone, skin, [0, 0.12, -0.26], [0.26, 0.3, 0.2], [-Math.PI / 2, 0, 0]),
      P(G.box, dark, [0, 0.32, -0.23], [0.46, 0.07, 0.1]),
      // long swept horns (3 chained segments each side)
      P(G.cone, bone, [-0.2, 0.48, 0.02], [0.13, 0.46, 0.13], [-0.35, 0, 0.55]),
      P(G.cone, bone, [-0.38, 0.72, 0.16], [0.1, 0.4, 0.1], [-0.75, 0, 0.7]),
      P(G.cone, bone, [-0.5, 0.88, 0.38], [0.07, 0.32, 0.07], [-1.2, 0, 0.5]),
      P(G.cone, bone, [0.2, 0.48, 0.02], [0.13, 0.46, 0.13], [-0.35, 0, -0.55]),
      P(G.cone, bone, [0.38, 0.72, 0.16], [0.1, 0.4, 0.1], [-0.75, 0, -0.7]),
      P(G.cone, bone, [0.5, 0.88, 0.38], [0.07, 0.32, 0.07], [-1.2, 0, -0.5]),
    ],
    [P(G.box, glow, [-0.12, 0.26, -0.24], [0.12, 0.06, 0.03], [0, 0, 0.3]), P(G.box, glow, [0.12, 0.26, -0.24], [0.12, 0.06, 0.03], [0, 0, -0.3])],
    mats
  );
  R.jaw = bone_(R.head, [0, 0.0, -0.14], [P(G.box, dark, [0, -0.05, -0.08], [0.3, 0.09, 0.28]), ...spikes(4, 0xffffff, -0.1, 0.02, -0.2, 0.066, 0, 0, 0.05, 0.12, [0, 0, 0])], null, mats);
  const hand = [P(G.sph, dark, [0, -0.62, 0], [0.16, 0.16, 0.16]), ...claws(4, 0.3, 0.04, bone, -0.66, 0.05)];
  const aL = limb(R.torso, [-0.45, 0.78, 0], 0.6, 0.62, 0.14, skin, mats, { lowExtra: hand });
  const aR = limb(R.torso, [0.45, 0.78, 0], 0.6, 0.62, 0.14, skin, mats, { lowExtra: hand });
  R.armL = aL.up;
  R.foreL = aL.low;
  R.armR = aR.up;
  R.foreR = aR.low;
  // flame blade (along the forearm axis, -y)
  R.weapon = bone_(
    R.foreR,
    [0, -0.64, 0],
    [
      P(G.box, 0x15101c, [0, 0, 0], [0.07, 0.3, 0.07]),
      P(G.box, 0x2c2236, [0, -0.18, 0], [0.34, 0.06, 0.1]),
      P(G.box, 0x15101c, [0, -1.2, 0], [0.11, 2.0, 0.07]),
      P(G.cone4, 0x15101c, [0, -2.3, 0], [0.11, 0.35, 0.07], [Math.PI, 0, 0]),
    ],
    [P(G.box, fire, [0, -1.2, 0], [0.045, 1.9, 0.09]), P(G.box, 0xffe9a8, [0, -1.2, 0], [0.02, 1.7, 0.1])],
    mats
  );
  const hoof = [P(G.cone4, dark, [0, -0.62, -0.1], [0.16, 0.3, 0.16], [-Math.PI / 2, 0, 0]), P(G.box, dark, [0, -0.6, 0], [0.18, 0.1, 0.2])];
  const lL = limb(R.hips, [-0.17, -0.1, 0], 0.55, 0.58, 0.17, skin, mats, { lowExtra: hoof });
  const lR = limb(R.hips, [0.17, -0.1, 0], 0.55, 0.58, 0.17, skin, mats, { lowExtra: hoof });
  R.legL = lL.up;
  R.shinL = lL.low;
  R.legR = lR.up;
  R.shinR = lR.low;
  // bat wings: arm bone + 4 fingers + membrane triangles
  const wingParts = (sx) => {
    const out = [P(G.box, dark, [sx * 0.45, 0.08, 0], [0.9, 0.07, 0.07], [0, 0, sx * 0.12])];
    const tips = [
      [1.55, 0.75],
      [1.7, 0.1],
      [1.45, -0.7],
      [0.95, -1.25],
    ];
    let prev = [0.9, 0.12];
    tips.forEach((t) => {
      const dx = t[0] - 0.9,
        dy = t[1] - 0.12;
      const len = Math.hypot(dx, dy);
      out.push(P(G.box, dark, [sx * (0.9 + dx / 2), 0.12 + dy / 2, 0], [len, 0.045, 0.045], [0, 0, sx > 0 ? Math.atan2(dy, dx) : Math.PI - Math.atan2(dy, dx)]));
      // membrane panel between this finger and the previous
      out.push({
        geo: G.tri,
        color: membrane,
        pos: [sx * 0.15, 0.1, 0],
        scale: [sx, 1, 1],
        rot: [0, 0, 0],
        _custom: [prev, t],
      });
      prev = t;
    });
    return out;
  };
  // membrane triangles need real vertices: build a custom geometry per wing
  const mkWing = (sx) => {
    const verts = [];
    const tips = [
      [0.9, 0.12],
      [1.55, 0.75],
      [1.7, 0.1],
      [1.45, -0.7],
      [0.95, -1.25],
      [0.12, -0.5],
    ];
    for (let i = 1; i < tips.length - 1; i++) {
      verts.push(0.12 * sx, 0.1, 0, tips[i][0] * sx, tips[i][1], 0, tips[i + 1][0] * sx, tips[i + 1][1], 0);
    }
    verts.push(0.12 * sx, 0.1, 0, tips[0][0] * sx, tips[0][1], 0, tips[1][0] * sx, tips[1][1], 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(verts), 3));
    g.computeVertexNormals();
    return g;
  };
  const wingBody = (sx) => {
    const base = wingParts(sx).filter((p) => !p._custom);
    base.push({ geo: mkWing(sx), color: membrane, pos: [0, 0, 0], scale: [1, 1, 1], rot: [0, 0, 0] });
    return base;
  };
  R.wingL = bone_(R.torso, [-0.2, 0.78, 0.22], wingBody(-1), null, mats);
  R.wingR = bone_(R.torso, [0.2, 0.78, 0.22], wingBody(1), null, mats);
  R.wingL.rotation.y = 0.6;
  R.wingR.rotation.y = -0.6;
  // long tail with arrowhead
  R.tail = [];
  let parent = R.hips;
  for (let i = 0; i < 5; i++) {
    const tip = i === 4;
    const t = bone_(parent, i === 0 ? [0, -0.05, 0.2] : [0, 0, 0.3], [P(G.cone, skin, [0, 0, 0.15], [0.1 - i * 0.012, 0.34, 0.1 - i * 0.012], [Math.PI / 2, 0, 0])], tip ? [P(G.cone4, fire, [0, 0, 0.3], [0.2, 0.34, 0.05], [Math.PI / 2, 0, 0])] : null, mats);
    R.tail.push(t);
    parent = t;
  }
  return 0.9;
}

// ===================================================================== TITAN
function buildTitan(model, mats, R) {
  const rock = 0x4d4742,
    rockD = 0x2f2b28,
    rockL = 0x6a635b,
    lava = 0xff5a12,
    hot = 0xffc24a,
    bone = 0xe8dcc0;

  R.hips = bone_(
    model,
    [0, 1.5, 0],
    [
      P(G.box, rockD, [0, 0, 0], [1.1, 0.5, 0.8]),
      P(G.rock, rock, [-0.55, -0.1, -0.3], [0.5, 0.6, 0.5]),
      P(G.rock, rock, [0.55, -0.1, -0.3], [0.5, 0.6, 0.5]),
      P(G.rock, rockL, [0, -0.15, -0.46], [0.6, 0.5, 0.3]),
    ],
    [P(G.box, lava, [0, 0, -0.42], [0.5, 0.05, 0.03])],
    mats
  );
  R.torso = bone_(
    R.hips,
    [0, 0.25, 0],
    [
      P(G.rock, rock, [0, 0.6, 0], [1.75, 1.45, 1.15]),
      P(G.rock, rockL, [0, 0.9, -0.3], [1.3, 0.9, 0.8]),
      P(G.rock, rockD, [-1.0, 1.25, 0], [0.85, 0.7, 0.9]),
      P(G.rock, rockD, [1.0, 1.25, 0], [0.85, 0.7, 0.9]),
      ...spikes(3, rockL, -1.0, 1.65, -0.15, 0, 0, 0.18, 0.2, 0.55, [0, 0, 0]),
      ...spikes(3, rockL, 1.0, 1.65, -0.15, 0, 0, 0.18, 0.2, 0.55, [0, 0, 0]),
      ...spikes(5, rockL, -0.6, 1.1, 0.6, 0.3, 0, 0, 0.2, 0.6, [0.9, 0, 0]),
    ],
    [
      P(G.sph, hot, [0, 0.75, -0.55], [0.42, 0.42, 0.2]),
      P(G.sph, lava, [0, 0.75, -0.5], [0.6, 0.6, 0.2]),
      P(G.box, lava, [-0.45, 0.45, -0.56], [0.5, 0.05, 0.03], [0, 0, 0.5]),
      P(G.box, lava, [0.45, 0.45, -0.56], [0.5, 0.05, 0.03], [0, 0, -0.5]),
      P(G.box, lava, [0, 1.1, -0.6], [0.05, 0.4, 0.03]),
    ],
    mats
  );
  R.torso.rotation.x = 0.18;
  R.head = bone_(
    R.torso,
    [0, 1.5, -0.25],
    [
      P(G.rock, rock, [0, 0.2, 0], [0.7, 0.62, 0.66]),
      P(G.box, rockD, [0, 0.38, -0.26], [0.74, 0.14, 0.2]),
      ...[-0.3, -0.15, 0, 0.15, 0.3].map((x, i) => P(G.cone, bone, [x, 0.6 + (2 - Math.abs(i - 2)) * 0.06, 0.02], [0.1, 0.38 + (2 - Math.abs(i - 2)) * 0.12, 0.1], [0, 0, -x * 1.6])),
    ],
    [P(G.box, hot, [-0.17, 0.24, -0.32], [0.16, 0.08, 0.04]), P(G.box, hot, [0.17, 0.24, -0.32], [0.16, 0.08, 0.04])],
    mats
  );
  R.jaw = bone_(R.head, [0, 0.0, -0.2], [P(G.box, rockD, [0, -0.06, -0.1], [0.5, 0.18, 0.4]), ...spikes(5, bone, -0.2, 0.06, -0.3, 0.1, 0, 0, 0.08, 0.2, [0, 0, 0])], [P(G.box, lava, [0, 0.02, -0.18], [0.36, 0.05, 0.3])], mats);
  const fist = [P(G.rock, rock, [0, -1.35, 0], [0.9, 0.85, 0.9]), ...spikes(3, bone, -0.25, -1.3, -0.5, 0.25, 0, 0, 0.15, 0.3, [-Math.PI / 2, 0, 0])];
  const fistGlow = [P(G.box, lava, [0, -1.3, -0.46], [0.5, 0.05, 0.04])];
  const aL = limb(R.torso, [-1.15, 1.2, 0], 1.0, 1.0, 0.55, rock, mats, { lowExtra: fist, lowGlow: fistGlow, jointColor: rockL });
  const aR = limb(R.torso, [1.15, 1.2, 0], 1.0, 1.0, 0.55, rock, mats, { lowExtra: fist, lowGlow: fistGlow, jointColor: rockL });
  R.armL = aL.up;
  R.foreL = aL.low;
  R.armR = aR.up;
  R.foreR = aR.low;
  const foot = [P(G.rock, rockD, [0, -0.5, -0.12], [0.75, 0.3, 1.0])];
  const lL = limb(R.hips, [-0.42, -0.2, 0], 0.6, 0.6, 0.6, rock, mats, { lowExtra: foot, jointColor: rockL });
  const lR = limb(R.hips, [0.42, -0.2, 0], 0.6, 0.6, 0.6, rock, mats, { lowExtra: foot, jointColor: rockL });
  R.legL = lL.up;
  R.shinL = lL.low;
  R.legR = lR.up;
  R.shinR = lR.low;
  return 2.0;
}

// ===================================================================== REAPER (shadow blade-dancer)
function buildReaper(model, mats, R) {
  const cloak = 0x14101c, cloakL = 0x241a33, skin = 0x2b2438, bone = 0xe6e0d0, glow = 0x5dffb0, steel = 0xaab4c8;
  R.hips = bone_(model, [0, 1.12, 0], [
    P(G.box, cloak, [0, 0, 0], [0.46, 0.3, 0.3]),
    // ragged cloak tails
    P(G.box, cloakL, [-0.14, -0.55, 0.16], [0.16, 0.9, 0.04], [0.08, 0, 0.1]),
    P(G.box, cloak, [0.14, -0.6, 0.18], [0.16, 1.0, 0.04], [0.1, 0, -0.1]),
    P(G.box, cloakL, [0, -0.5, 0.2], [0.14, 0.8, 0.04], [0.06, 0, 0]),
  ], null, mats);
  R.torso = bone_(R.hips, [0, 0.12, 0], [
    P(G.box, cloak, [0, 0.3, 0], [0.5, 0.62, 0.3]),
    P(G.box, cloakL, [0, 0.34, -0.17], [0.3, 0.4, 0.05]),
    P(G.cone, cloak, [-0.3, 0.62, 0.02], [0.28, 0.24, 0.3], [0, 0, 1.3]),
    P(G.cone, cloak, [0.3, 0.62, 0.02], [0.28, 0.24, 0.3], [0, 0, -1.3]),
    ...spikes(3, bone, 0, 0.1, 0.17, 0, 0.17, 0, 0.08, 0.2, [0.8, 0, 0]),
  ], [P(G.box, glow, [0, 0.45, -0.2], [0.05, 0.22, 0.02])], mats);
  R.torso.rotation.x = 0.2;
  R.head = bone_(R.torso, [0, 0.66, -0.02], [
    P(G.sph, skin, [0, 0.2, 0], [0.38, 0.4, 0.4]),
    P(G.cone, cloak, [0, 0.32, 0.08], [0.56, 0.7, 0.5], [0.25, 0, 0]),   // hood
    P(G.cone, bone, [-0.1, 0.5, -0.1], [0.06, 0.34, 0.06], [-0.4, 0, 0.2]),
    P(G.cone, bone, [0.1, 0.5, -0.1], [0.06, 0.34, 0.06], [-0.4, 0, -0.2]),
  ], [P(G.box, glow, [-0.1, 0.22, -0.2], [0.1, 0.04, 0.03], [0, 0, 0.2]), P(G.box, glow, [0.1, 0.22, -0.2], [0.1, 0.04, 0.03], [0, 0, -0.2])], mats);
  R.jaw = bone_(R.head, [0, 0.05, -0.1], [P(G.box, bone, [0, -0.04, -0.08], [0.2, 0.06, 0.18])], null, mats);
  // twin scythe-blades bound to the forearms
  const blade = (sx) => [
    P(G.box, steel, [0, -0.66, 0], [0.05, 0.06, 0.22]),
    P(G.cone4, steel, [0, -0.86, -0.42], [0.1, 1.1, 0.03], [Math.PI / 2 + 0.25, 0, 0]),
    P(G.cone4, steel, [0, -0.42, -0.2], [0.07, 0.75, 0.025], [Math.PI / 2 - 0.1, 0, 0]),
  ];
  const bladeGlow = [P(G.box, glow, [0, -0.78, -0.55], [0.015, 0.02, 0.8], [0.25, 0, 0])];
  const aL = limb(R.torso, [-0.34, 0.6, 0], 0.4, 0.45, 0.1, skin, mats, { lowExtra: blade(1), lowGlow: bladeGlow });
  const aR = limb(R.torso, [0.34, 0.6, 0], 0.4, 0.45, 0.1, skin, mats, { lowExtra: blade(-1), lowGlow: bladeGlow });
  R.armL = aL.up; R.foreL = aL.low; R.armR = aR.up; R.foreR = aR.low;
  const foot = [P(G.box, cloak, [0, -0.5, -0.06], [0.12, 0.08, 0.26])];
  const lL = limb(R.hips, [-0.13, -0.1, 0], 0.46, 0.5, 0.12, cloak, mats, { lowExtra: foot });
  const lR = limb(R.hips, [0.13, -0.1, 0], 0.46, 0.5, 0.12, cloak, mats, { lowExtra: foot });
  R.legL = lL.up; R.shinL = lL.low; R.legR = lR.up; R.shinR = lR.low;
  return 1.05;
}

// ===================================================================== WARLORD (armoured hell-knight, sword + tower shield)
function buildWarlord(model, mats, R) {
  const steel = 0x3b3c46, steelL = 0x5a5c68, steelD = 0x24252d, crimson = 0x8a1620, bone = 0xe8dcc0, lava = 0xff5a14, gold = 0xc8963a;
  R.hips = bone_(model, [0, 1.3, 0], [
    P(G.box, steelD, [0, 0, 0], [0.8, 0.38, 0.52]),
    P(G.box, crimson, [0, -0.4, -0.3], [0.5, 0.7, 0.05]),
    P(G.box, crimson, [0, -0.38, 0.3], [0.44, 0.62, 0.05]),
    P(G.box, gold, [0, 0.1, 0], [0.86, 0.08, 0.58]),
  ], null, mats);
  R.torso = bone_(R.hips, [0, 0.2, 0], [
    P(G.box, steel, [0, 0.55, 0], [1.15, 0.95, 0.7]),
    P(G.box, steelL, [0, 0.7, -0.37], [0.9, 0.55, 0.1]),
    P(G.box, steelD, [0, 0.3, -0.38], [0.7, 0.2, 0.08]),
    P(G.box, steelL, [-0.78, 1.0, 0], [0.55, 0.3, 0.72]),
    P(G.box, steelL, [0.78, 1.0, 0], [0.55, 0.3, 0.72]),
    ...spikes(3, bone, -0.78, 1.25, -0.2, 0, 0, 0.2, 0.14, 0.36, [0, 0, 0]),
    ...spikes(3, bone, 0.78, 1.25, -0.2, 0, 0, 0.2, 0.14, 0.36, [0, 0, 0]),
    P(G.box, crimson, [0, 0.4, 0.38], [0.8, 1.1, 0.06]),   // cape
  ], [P(G.sph, lava, [0, 0.72, -0.44], [0.26, 0.26, 0.12]), P(G.box, lava, [0, 0.4, -0.44], [0.4, 0.03, 0.02])], mats);
  R.torso.rotation.x = 0.12;
  R.head = bone_(R.torso, [0, 1.1, -0.18], [
    P(G.box, steel, [0, 0.2, 0], [0.5, 0.5, 0.5]),
    P(G.box, steelD, [0, 0.22, -0.26], [0.42, 0.08, 0.06]),
    P(G.cone, bone, [-0.28, 0.46, 0], [0.16, 0.7, 0.16], [0, 0, 0.55]),
    P(G.cone, bone, [0.28, 0.46, 0], [0.16, 0.7, 0.16], [0, 0, -0.55]),
    P(G.box, crimson, [0, 0.52, 0.0], [0.08, 0.14, 0.5]),
  ], [P(G.box, lava, [-0.12, 0.23, -0.28], [0.12, 0.05, 0.03]), P(G.box, lava, [0.12, 0.23, -0.28], [0.12, 0.05, 0.03])], mats);
  R.jaw = bone_(R.head, [0, 0.0, -0.18], [P(G.box, steelD, [0, -0.07, -0.06], [0.38, 0.14, 0.26])], null, mats);
  // left forearm carries a tower shield
  const shield = [
    P(G.box, steelL, [-0.05, -0.55, -0.36], [0.22, 1.5, 0.95]),
    P(G.box, crimson, [-0.05, -0.55, -0.43], [0.2, 1.1, 0.7]),
    P(G.box, gold, [-0.05, -0.55, -0.46], [0.22, 0.12, 0.76]),
    P(G.cone, bone, [-0.05, -0.55, -0.55], [0.22, 0.4, 0.22], [-Math.PI / 2, 0, 0]),
  ];
  const aL = limb(R.torso, [-0.85, 0.95, 0], 0.72, 0.72, 0.3, steel, mats, { lowExtra: shield, jointColor: steelL });
  const aR = limb(R.torso, [0.85, 0.95, 0], 0.72, 0.72, 0.3, steel, mats, { lowExtra: [P(G.box, steelD, [0, -0.8, 0], [0.34, 0.3, 0.34])], jointColor: steelL });
  R.armL = aL.up; R.foreL = aL.low; R.armR = aR.up; R.foreR = aR.low;
  // greatsword along the forearm axis
  R.weapon = bone_(R.foreR, [0, -0.85, 0], [
    P(G.box, gold, [0, 0.05, 0], [0.9, 0.12, 0.16]),
    P(G.box, 0x5a4636, [0, -0.2, 0], [0.12, 0.45, 0.12]),
    P(G.box, 0xc4cad8, [0, -1.5, 0], [0.22, 2.4, 0.07]),
    P(G.cone4, 0xc4cad8, [0, -2.8, 0], [0.22, 0.45, 0.07], [Math.PI, 0, 0]),
  ], [P(G.box, lava, [0, -1.5, -0.05], [0.04, 2.3, 0.02])], mats);
  const boot = [P(G.box, steelD, [0, -0.5, -0.1], [0.46, 0.18, 0.64])];
  const lL = limb(R.hips, [-0.27, -0.12, 0], 0.58, 0.55, 0.36, steel, mats, { lowExtra: boot, jointColor: steelL });
  const lR = limb(R.hips, [0.27, -0.12, 0], 0.58, 0.55, 0.36, steel, mats, { lowExtra: boot, jointColor: steelL });
  R.legL = lL.up; R.shinL = lL.low; R.legR = lR.up; R.shinR = lR.low;
  return 1.1;
}

// ===================================================================== WARLOCK (floating hex-caster)
function buildWarlock(model, mats, R) {
  const robe = 0x1c1038, robeL = 0x3a1e66, bone = 0xe6e2f0, glow = 0xb86bff, eye = 0x7dffd4, gold = 0xcaa24a;
  R.hips = bone_(model, [0, 1.5, 0], [
    P(G.cone, robe, [0, -0.7, 0], [1.2, 1.9, 1.0]),
    P(G.cone, robeL, [0, -0.9, -0.1], [0.9, 1.5, 0.7]),
    P(G.box, gold, [0, 0.05, 0], [0.5, 0.06, 0.34]),
  ], [P(G.box, glow, [0, -1.55, 0], [0.9, 0.03, 0.03])], mats);
  R.torso = bone_(R.hips, [0, 0.12, 0], [
    P(G.box, robe, [0, 0.34, 0], [0.56, 0.7, 0.34]),
    P(G.cone, robeL, [-0.34, 0.66, 0], [0.34, 0.3, 0.34], [0, 0, 1.3]),
    P(G.cone, robeL, [0.34, 0.66, 0], [0.34, 0.3, 0.34], [0, 0, -1.3]),
    P(G.sph, gold, [0, 0.5, -0.19], [0.14, 0.14, 0.08]),
  ], [P(G.sph, glow, [0, 0.5, -0.2], [0.09, 0.09, 0.05])], mats);
  R.head = bone_(R.torso, [0, 0.72, -0.02], [
    P(G.sph, bone, [0, 0.2, 0], [0.34, 0.38, 0.36]),
    P(G.cone, robe, [0, 0.3, 0.1], [0.6, 0.8, 0.52], [0.3, 0, 0]),
    // floating crown of thorns
    ...[0, 1, 2, 3, 4].map((i) => P(G.cone, gold, [Math.cos(i * 1.26) * 0.3, 0.62, Math.sin(i * 1.26) * 0.3], [0.07, 0.32, 0.07])),
  ], [P(G.box, eye, [-0.09, 0.22, -0.19], [0.09, 0.07, 0.03]), P(G.box, eye, [0.09, 0.22, -0.19], [0.09, 0.07, 0.03])], mats);
  R.jaw = bone_(R.head, [0, 0.04, -0.1], [P(G.box, bone, [0, -0.04, -0.06], [0.18, 0.05, 0.14])], null, mats);
  const claw = (y) => claws(4, 0.3, 0.035, bone, y, 0.06);
  const aL = limb(R.torso, [-0.4, 0.62, 0], 0.46, 0.5, 0.09, robe, mats, { lowExtra: [P(G.sph, bone, [0, -0.52, 0], [0.12, 0.12, 0.12]), ...claw(-0.55)], jointColor: robeL });
  const aR = limb(R.torso, [0.4, 0.62, 0], 0.46, 0.5, 0.09, robe, mats, { lowExtra: [P(G.sph, bone, [0, -0.52, 0], [0.12, 0.12, 0.12]), ...claw(-0.55)], jointColor: robeL });
  R.armL = aL.up; R.foreL = aL.low; R.armR = aR.up; R.foreR = aR.low;
  // staff with a burning orb, held by the right hand
  R.weapon = bone_(R.foreR, [0, -0.55, 0], [
    P(G.cyl, 0x3a2a1c, [0, 0.5, 0], [0.08, 2.4, 0.08]),
    P(G.cone4, gold, [0, -0.78, 0], [0.18, 0.3, 0.18], [Math.PI, 0, 0]),
    ...[0, 1, 2, 3].map((i) => P(G.cone4, gold, [Math.cos(i * 1.57) * 0.16, -1.05, Math.sin(i * 1.57) * 0.16], [0.05, 0.4, 0.05], [Math.sin(i * 1.57) * 0.4, 0, -Math.cos(i * 1.57) * 0.4])),
  ], [P(G.sph, glow, [0, -1.0, 0], [0.26, 0.26, 0.26]), P(G.sph, 0xffffff, [0, -1.0, 0], [0.12, 0.12, 0.12])], mats);
  return 0.95;
}

// helper alias (kept below `limb` usage order-independent)
function bone_(parent, pos, body, glow, mats) {
  return bone(parent, pos, body, glow, mats);
}
