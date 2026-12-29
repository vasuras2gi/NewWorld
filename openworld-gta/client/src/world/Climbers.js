// =====================================================================================
//  Climbers — police, hostile people and the gang that can follow the player up: scale a wall,
//  run on the roof, leap to the next one and drop back down.
//   stepClimber: call each frame for an agent that is after the player; true = it moved the agent
//   climbFloor:  the owners' ground snap goes through this, so a man on a roof stays on it
// =====================================================================================
import { animLibrary } from "../animation/AnimationClips";

const ss = (t) => t * t * (3 - 2 * t);
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const street = (x, z, y) => window.__SURFACE_HEIGHT__?.(x, z, y) ?? 0;
const floorAt = (cm, x, z, y) => Math.max(street(x, z, y), cm.getSupportY(x, z, y, 0.45, 0.15));

function land(a, pos, cm) {
  a.high = pos.y - street(pos.x, pos.z, pos.y) > 1;
  a.hx = pos.x; a.hy = pos.y; a.hz = pos.z;
}

export function climbFloor(a, pos, cm, fallback) {
  if (a.pkm && performance.now() - a.pkAt < 600) return pos.y; // in the middle of a climb or a leap: leave him
  if (!a.high || !cm) return fallback;
  // somebody else moved him (thrown, respawned)
  if (Math.hypot(pos.x - a.hx, pos.z - a.hz) > 2.5 || Math.abs(pos.y - a.hy) > 1.4) { a.high = false; return fallback; }
  const under = floorAt(cm, a.hx, a.hz, a.hy);
  if (under < a.hy - 0.7) { // came up on a thin parapet (or the roof went): down onto whatever roof is under him, else the street
    if (under - street(a.hx, a.hz, under) < 1) { a.high = false; return fallback; }
    a.hy = under;
  }
  const f = floorAt(cm, pos.x, pos.z, a.hy);
  if (f < a.hy - 0.7) { pos.x = a.hx; pos.z = a.hz; return a.hy; } // he does not walk off the edge
  a.hx = pos.x; a.hz = pos.z; a.hy = f;
  return f;
}

function show(a, gun) { if (a.pkGun) { a.pkGun.visible = true; a.pkGun = null; } if (gun) { gun.visible = false; a.pkGun = gun; } }

/** A clip stretched over `dur` seconds. */
const play = (anim, id, dur) => anim.setBase(id, animLibrary.getClip(id).duration / dur);

function startClimb(a, pos, turn, h, dx, dz) {
  const hx = pos.x + dx * h.dist, hz = pos.z + dz * h.dist; // where the look met the wall
  pos.x = hx + h.nx * 0.42; pos.z = hz + h.nz * 0.42;
  turn.rotation.y = Math.atan2(h.nx, h.nz);
  a.pkm = { mode: "climb", nx: h.nx, nz: h.nz, top: h.top, t: 0 };
}

/** Everything but running: the moves play out on their own once started. */
function move(a, pos, turn, cm, dt, anim) {
  const m = a.pkm;
  m.t += dt;
  if (m.mode === "climb") {
    anim.setBase("pk_climb", 1.25);
    pos.y += 2.6 * dt;
    if (pos.y < m.top - 1.5) return;
    // no room to stand on this ledge: on up the wall behind it
    const up = cm.rayBox(pos.x, pos.z, -m.nx, -m.nz, 1.7, m.top);
    if (up && (up.nx || up.nz) && !up.box.sheet && up.top - m.top > 1.2 && up.dist < 1.35) {
      if (pos.y < m.top - 0.3) return;
      pos.x -= m.nx * Math.max(0, up.dist - 0.42); pos.z -= m.nz * Math.max(0, up.dist - 0.42);
      m.top = up.top;
      return;
    }
    a.pkm = { mode: "mantle", t: 0, x0: pos.x, z0: pos.z, y0: pos.y, x1: pos.x - m.nx * 0.85, z1: pos.z - m.nz * 0.85, y1: m.top, dur: 0.95 };
  } else if (m.mode === "mantle") {
    const u = clamp01(m.t / m.dur), e = ss(clamp01((u - 0.45) / 0.55));
    play(anim, "pk_mantle", m.dur);
    pos.y = m.y0 + (m.y1 - m.y0) * ss(clamp01(u / 0.65));
    pos.x = m.x0 + (m.x1 - m.x0) * e; pos.z = m.z0 + (m.z1 - m.z0) * e;
    if (u >= 1) { pos.y = m.y1; land(a, pos, cm); a.pkm = null; }
  } else if (m.mode === "jump") {
    const u = clamp01(m.t / m.dur);
    play(anim, "pk_leap", m.dur);
    pos.x = m.x0 + (m.x1 - m.x0) * u; pos.z = m.z0 + (m.z1 - m.z0) * u;
    pos.y = m.y0 + (m.y1 - m.y0) * u + Math.sin(Math.PI * u) * 1.05;
    if (u >= 1) { pos.y = m.y1; land(a, pos, cm); a.pkm = null; }
  } else { // fall
    anim.setBase("pk_fall", 1);
    m.vy -= 22 * dt;
    pos.x += m.vx * dt; pos.z += m.vz * dt;
    const col = cm.resolveCollision(pos.x, pos.z, 0.36, pos.y);
    if (col.hit) { pos.x = col.x; pos.z = col.z; }
    const f = floorAt(cm, pos.x, pos.z, pos.y);
    pos.y += m.vy * dt;
    if (pos.y <= f) { pos.y = f; land(a, pos, cm); a.pkm = null; }
  }
}

/**
 * a: the agent record; pos: its THREE position; turn: object whose rotation.y faces it (model looks −z);
 * target: the player's (or enemy's) feet; anim: AnimationController; gun: weapon mesh to put away meanwhile.
 */
export function stepClimber(a, pos, turn, target, cm, dt, anim, gun = null) {
  if (!cm?.rayBox || !a.pk) return false;
  const now = performance.now();
  if (now - (a.pkAt || 0) > 600) { a.pkm = null; a.upT = 0; show(a); } // was knocked over or did something else
  a.pkAt = now;
  if (a.pkm) {
    move(a, pos, turn, cm, dt, anim);
    if (!a.pkm) show(a);
    return true;
  }
  const dx0 = target.x - pos.x, dz0 = target.z - pos.z, d = Math.hypot(dx0, dz0) || 0.01, dy = target.y - pos.y;
  a.upT = dy > 1.7 ? (a.upT || 0) + dt : 0; // a jump of his is not a climb
  const up = a.upT > 0.5, down = a.high && dy < -2 && d > 7, over = a.high && Math.abs(dy) <= 1.7 && d > 9;
  if (d > 95 || !(up || down || over)) return false;

  let dx = dx0 / d, dz = dz0 / d;
  if (a.side > 0) { a.side -= dt; [dx, dz] = [-dz * a.sgn, dx * a.sgn]; } // round whatever stopped him
  const h = cm.rayBox(pos.x, pos.z, dx, dz, 0.9, pos.y);
  if (h && (h.nx || h.nz) && h.top - pos.y > 0.45 && h.top - pos.y < 16 && dy > -1) {
    show(a, gun);
    startClimb(a, pos, turn, h, dx, dz);
    return true;
  }
  turn.rotation.y = Math.atan2(-dx, -dz);
  const sp = 5.4 * dt;
  let nx = pos.x + dx * sp, nz = pos.z + dz * sp;
  const col = cm.resolveCollision(nx, nz, 0.36, pos.y);
  if (col.hit) { nx = col.x; nz = col.z; }
  a.stuck = Math.hypot(nx - pos.x, nz - pos.z) < sp * 0.35 ? (a.stuck || 0) + dt : 0;
  if (a.stuck > 0.5) { a.stuck = 0; a.side = 0.9; a.sgn = -(a.sgn || 1); }
  const f = floorAt(cm, nx, nz, pos.y);
  if (f < pos.y - 0.6) { // the edge: over to the next roof, or down
    if (dy > -2) for (let s = 1.6; s <= 6.5; s += 0.45) {
      const x = pos.x + dx * s, z = pos.z + dz * s, l = floorAt(cm, x, z, pos.y + 0.8);
      if (l < pos.y - 1.6 || l > pos.y + 1.2 || cm.resolveCollision(x, z, 0.34, l + 0.05).hit) continue;
      const x1 = x + dx * 0.4, z1 = z + dz * 0.4, l1 = floorAt(cm, x1, z1, l);
      show(a, gun);
      a.pkm = { mode: "jump", t: 0, x0: pos.x, z0: pos.z, y0: pos.y, x1: l1 >= l - 0.3 ? x1 : x, z1: l1 >= l - 0.3 ? z1 : z, y1: l1 >= l - 0.3 ? l1 : l, dur: 0.4 + s * 0.06 };
      return true;
    }
    pos.x = nx; pos.z = nz;
    a.high = false;
    show(a, gun);
    a.pkm = { mode: "fall", t: 0, vx: dx * 3.2, vz: dz * 3.2, vy: 1.5 };
    return true;
  }
  pos.x = nx; pos.z = nz; pos.y = f;
  if (a.high) land(a, pos, cm);
  anim.setBase("run", 1.05);
  return true;
}

/** Who can do it: every gang member, and four in ten of everyone else. */
export const canClimb = (a, always = false) => (a.pk ??= always || Math.random() < 0.4);
