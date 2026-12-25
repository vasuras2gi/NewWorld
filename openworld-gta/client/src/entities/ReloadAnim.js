import * as THREE from 'three';

// Per-gun reload choreography, shared by the third-person body (Player) and the first-person view model.
// A gun model carries named moving parts (see WeaponDefs): 'mag' (the magazine in the gun), 'mag2' (the spare the
// left hand brings), 'slide' / 'bolt' / 'pump' (racking parts), 'cyl' + 'rounds' (revolver).  info.reload says
// where they are and how they move; evalReload(info, p) turns progress p (0..1) into a pose for all of them plus the
// gun-local point the supporting hand must be at.

const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (o, a, b, t) => { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; return o; };

export const ReloadFX = { fpActive: false };

const OUT = {
  has: false, magOff: 0, magVis: true, m2Vis: false, m2: [0, 0, 0], hand: [0, 0, 0], handW: 0,
  rack: 0, pump: 0, bolt: 0, cyl: 0, rounds: true, drop: false, brass: false, sound: '',
};
const _A = [0, 0, 0], _B = [0, 0, 0], _E = [0, 0, 0], _P = [0, 0, 0];

// slot k of n shells: hand goes to the ammo pouch, grabs a shell, pushes it into the loading port
function shellSlot(R, L, u, first, o) {
  const port = R.port, pouch = R.pouch;
  _E[0] = port[0]; _E[1] = port[1] - 0.09; _E[2] = port[2] + 0.01;
  const start = first ? L : port;
  if (u < 0.34) mix3(o.hand, start, pouch, sm(0, 0.34, u));
  else if (u < 0.74) { mix3(o.hand, pouch, _E, sm(0.34, 0.74, u)); }
  else mix3(o.hand, _E, port, sm(0.74, 0.88, u));
  o.m2Vis = u > 0.3 && u < 0.88;
  mix3(o.m2, [0, 0, 0], [0, 0, 0], 0);
  o.m2[0] = o.hand[0] - port[0]; o.m2[1] = o.hand[1] - port[1]; o.m2[2] = o.hand[2] - port[2];
}

export function evalReload(info, p, missing = 1) {
  const o = OUT;
  const R = info && info.reload;
  o.has = !!R && R.type !== 'none';
  o.magOff = 0; o.magVis = true; o.m2Vis = false; o.handW = 0; o.rack = 0; o.pump = 0; o.bolt = 0; o.cyl = 0; o.rounds = true; o.drop = false; o.brass = false;
  if (!o.has) return o;
  const L = info.L;
  const t = p;
  o.handW = 1;
  if (R.type === 'mag') {
    const base = R.base, dir = R.dir, trv = R.travel;
    _B[0] = base[0] + dir[0] * trv; _B[1] = base[1] + dir[1] * trv; _B[2] = base[2] + dir[2] * trv; // mag fully out
    _E[0] = base[0] + dir[0] * 0.16; _E[1] = base[1] + dir[1] * 0.16; _E[2] = base[2] + dir[2] * 0.16; // spare waiting under the well
    const rk = R.rack;
    if (t < 0.10) mix3(o.hand, L, L, 0);
    else if (t < 0.22) mix3(o.hand, L, base, sm(0.10, 0.22, t));
    else if (t < 0.34) { const s = sm(0.22, 0.34, t); o.magOff = s * trv; mix3(o.hand, base, _B, s); }
    else if (t < 0.48) mix3(o.hand, _B, R.pouch, sm(0.34, 0.48, t));
    else if (t < 0.66) mix3(o.hand, R.pouch, _E, sm(0.48, 0.66, t));
    else if (t < 0.76) mix3(o.hand, _E, base, sm(0.66, 0.76, t));
    else if (t < 0.82) { mix3(o.hand, base, base, 0); o.hand[1] += 0.012 * Math.sin(sm(0.76, 0.82, t) * Math.PI); }
    else if (t < 0.88) mix3(o.hand, base, rk ? rk.grip : L, sm(0.82, 0.88, t));
    else if (t < 0.97) {
      const grip = rk ? rk.grip : L;
      mix3(o.hand, grip, grip, 0);
      if (rk) {
        const a = sm(0.88, 0.93, t) * (1 - sm(0.93, 0.97, t));
        o.rack = a;
        o.hand[0] = grip[0] + (rk.dir ? rk.dir[0] : 0) * rk.travel * a;
        o.hand[1] = grip[1] + (rk.dir ? rk.dir[1] : 0) * rk.travel * a;
        o.hand[2] = grip[2] + (rk.dir ? rk.dir[2] : 1) * rk.travel * a;
      }
    } else mix3(o.hand, rk ? rk.grip : L, L, sm(0.97, 1.0, t));
    if (rk && rk.byRight) o.rack = sm(0.88, 0.93, t) * (1 - sm(0.93, 0.97, t));
    o.magVis = !(t >= 0.34 && t < 0.76);
    if (t >= 0.76) o.magOff = 0;
    o.m2Vis = t >= 0.46 && t < 0.76;
    if (o.m2Vis) { o.m2[0] = o.hand[0] - base[0]; o.m2[1] = o.hand[1] - base[1]; o.m2[2] = o.hand[2] - base[2]; }
    o.drop = t >= 0.34;
    if (t < 0.34) o.magVis = true;
  } else if (R.type === 'shell') {
    const n = Math.max(1, Math.min(6, missing));
    const t0 = 0.06, t1 = 0.86, w = (t1 - t0) / n;
    o.magVis = false;
    if (t < t0) { mix3(o.hand, L, L, 0); }
    else if (t < t1) {
      const k = Math.min(n - 1, Math.floor((t - t0) / w));
      const u = (t - t0 - k * w) / w;
      shellSlot(R, L, u, k === 0, o);
    } else if (t < 0.9) mix3(o.hand, R.port, L, sm(t1, 0.9, t));
    else {
      mix3(o.hand, L, L, 0);
      const a = sm(0.9, 0.95, t) * (1 - sm(0.95, 0.99, t));
      o.pump = a;
      o.hand[2] = L[2] + R.pumpTravel * a;
    }
  } else if (R.type === 'revolver') {
    const cyl = R.cyl, rk = R;
    if (t < 0.08) mix3(o.hand, L, L, 0);
    else if (t < 0.20) mix3(o.hand, L, cyl, sm(0.08, 0.20, t));
    else if (t < 0.30) { mix3(o.hand, cyl, cyl, 0); o.cyl = sm(0.20, 0.30, t); }
    else if (t < 0.42) { o.cyl = 1; mix3(o.hand, cyl, cyl, 0); }
    else if (t < 0.52) { o.cyl = 1; mix3(o.hand, cyl, R.pouch, sm(0.42, 0.52, t)); }
    else if (t < 0.70) { o.cyl = 1; mix3(o.hand, R.pouch, R.entry, sm(0.52, 0.70, t)); }
    else if (t < 0.78) { o.cyl = 1; mix3(o.hand, R.entry, cyl, sm(0.70, 0.78, t)); }
    else if (t < 0.90) { o.cyl = 1 - sm(0.80, 0.90, t); mix3(o.hand, cyl, cyl, 0); }
    else mix3(o.hand, cyl, L, sm(0.90, 1.0, t));
    o.rounds = !(t >= 0.34 && t < 0.77);
    o.drop = t >= 0.36;
    o.brass = t >= 0.36;
    o.m2Vis = t >= 0.5 && t < 0.77;
    if (o.m2Vis) { o.m2[0] = o.hand[0] - cyl[0]; o.m2[1] = o.hand[1] - cyl[1]; o.m2[2] = o.hand[2] - cyl[2]; }
    o.magVis = true;
    void rk;
  } else if (R.type === 'rocket') {
    o.handW = 0;
    o.magVis = !(t < 0.45);
    o.magOff = t < 0.5 ? 1 : (1 - sm(0.5, 0.8, t));
    o.magOff *= R.travel;
    o.drop = false;
  }
  return o;
}

// move the named parts of one gun instance to the pose in o (cached lookup per instance)
export function applyReloadParts(group, info, o) {
  if (!group) return;
  let P = group.userData._rp;
  if (!P) {
    P = group.userData._rp = {
      mag: group.getObjectByName('mag'), mag2: group.getObjectByName('mag2'), slide: group.getObjectByName('slide'),
      bolt: group.getObjectByName('bolt'), pump: group.getObjectByName('pump'), cyl: group.getObjectByName('cyl'),
      rounds: group.getObjectByName('rounds'),
    };
  }
  const R = info.reload;
  if (!R) return;
  if (P.mag) {
    P.mag.visible = o.magVis;
    P.mag.position.set(R.dir ? R.dir[0] * o.magOff : 0, R.dir ? R.dir[1] * o.magOff : 0, R.dir ? R.dir[2] * o.magOff : 0);
    if (R.type === 'rocket') P.mag.position.set(0, 0, -o.magOff);
  }
  if (P.mag2) { P.mag2.visible = o.m2Vis; if (o.m2Vis) P.mag2.position.set(o.m2[0], o.m2[1], o.m2[2]); }
  const rk = R.rack;
  if (P.slide && rk && rk.part === 'slide') P.slide.position.z = rk.travel * o.rack;
  if (P.bolt && rk && rk.part === 'bolt') { P.bolt.position.z = rk.travel * o.rack; }
  if (P.pump) P.pump.position.z = (R.pumpTravel || 0.06) * o.pump;
  if (P.cyl) P.cyl.rotation.z = (R.swing || 1.25) * o.cyl;
  if (P.rounds) P.rounds.visible = o.rounds;
  group.userData._rpDirty = true;
}

export function resetReloadParts(group) {
  if (!group || !group.userData._rpDirty) return;
  const P = group.userData._rp;
  group.userData._rpDirty = false;
  if (!P) return;
  if (P.mag) { P.mag.visible = true; P.mag.position.set(0, 0, 0); }
  if (P.mag2) P.mag2.visible = false;
  if (P.slide) P.slide.position.z = 0;
  if (P.bolt) P.bolt.position.z = 0;
  if (P.pump) P.pump.position.z = 0;
  if (P.cyl) P.cyl.rotation.z = 0;
  if (P.rounds) P.rounds.visible = true;
}

// ------------------------------------------------------------------ things that fall out of the gun
const _drops = [];
let _scene = null;
const _tmpV = new THREE.Vector3(), _tmpQ = new THREE.Quaternion(), _tmpS = new THREE.Vector3();
const brassGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 6);
const brassMat = new THREE.MeshStandardMaterial({ color: 0xc98a1b, roughness: 0.3, metalness: 0.85 });

export function setDropScene(scene) { _scene = scene; }

// spawn a copy of a part (e.g. the empty magazine) at its current world transform and let it fall
export function dropPart(part, scene = _scene, kick = null) {
  if (!part || !scene) return;
  part.updateWorldMatrix(true, false);
  const c = part.clone(true);
  c.visible = true;
  c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1);
  part.matrixWorld.decompose(_tmpV, _tmpQ, _tmpS);
  c.position.copy(_tmpV); c.quaternion.copy(_tmpQ); c.scale.copy(_tmpS);
  c.traverse((m) => { if (m.isMesh) { m.castShadow = false; m.frustumCulled = false; } });
  scene.add(c);
  _drops.push({
    obj: c, vx: (kick?.[0] ?? (Math.random() - 0.5) * 0.8), vy: kick?.[1] ?? -0.5, vz: kick?.[2] ?? (Math.random() - 0.5) * 0.8,
    wx: (Math.random() - 0.5) * 6, wy: (Math.random() - 0.5) * 4, wz: (Math.random() - 0.5) * 6, life: 9, still: false, kind: 'part',
  });
}

export function dropBrass(origin, count = 6) {
  if (!_scene) return;
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(brassGeo, brassMat);
    m.position.copy(origin);
    m.position.x += (Math.random() - 0.5) * 0.06; m.position.z += (Math.random() - 0.5) * 0.06;
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    m.frustumCulled = false;
    _scene.add(m);
    _drops.push({ obj: m, vx: (Math.random() - 0.5) * 1.6, vy: 0.4 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 1.6, wx: (Math.random() - 0.5) * 12, wy: (Math.random() - 0.5) * 12, wz: (Math.random() - 0.5) * 12, life: 9, still: false, kind: 'brass' });
  }
}

export function updateDrops(dt) {
  for (let i = _drops.length - 1; i >= 0; i--) {
    const d = _drops[i];
    d.life -= dt;
    if (d.life <= 0) {
      _scene?.remove(d.obj);
      _drops.splice(i, 1);
      continue;
    }
    if (d.still) continue;
    d.vy -= 9.8 * dt;
    const o = d.obj;
    o.position.x += d.vx * dt; o.position.y += d.vy * dt; o.position.z += d.vz * dt;
    o.rotation.x += d.wx * dt; o.rotation.y += d.wy * dt; o.rotation.z += d.wz * dt;
    const gy = (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(o.position.x, o.position.z, o.position.y + 1) : 0) + (d.kind === 'brass' ? 0.005 : 0.03);
    if (o.position.y <= gy) {
      o.position.y = gy;
      if (Math.abs(d.vy) > 1.4) { d.vy = -d.vy * 0.3; d.vx *= 0.5; d.vz *= 0.5; d.wx *= 0.5; d.wy *= 0.5; d.wz *= 0.5; }
      else { d.still = true; d.life = Math.min(d.life, 7); }
    }
  }
}
