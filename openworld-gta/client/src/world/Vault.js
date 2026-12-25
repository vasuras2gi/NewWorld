// =====================================================================================
//  Vault — chasing / fleeing characters hop over waist-high obstacles (medians, low walls, fences, crates)
//  instead of stopping dead against them.
//   probeVault: look ahead along the movement direction; a thin obstacle between 0.25 and 1.75 m high with free
//               standing room behind it is vaultable (tall walls, buildings and thick blocks are not)
//   startVault / stepVault: a 0.6-0.8 s arc over it, playing the parkour speed-vault clip
// =====================================================================================
import * as THREE from "three";

const ss = (t) => t * t * (3 - 2 * t);

export function probeVault(cm, x, y, z, dx, dz, maxH = 1.75) {
  if (!cm || !cm.obstacleTop) return null;
  let first = -1, last = -1;
  for (let d = 0.55; d <= 3.4; d += 0.25) {
    const hit = cm.resolveCollision(x + dx * d, z + dz * d, 0.28, y).hit;
    if (hit) { if (first < 0) first = d; last = d; } else if (first >= 0) break;
  }
  if (first < 0 || last - first > 2.6) return null; // nothing ahead, or a thick wall / a whole building
  let top = -Infinity;
  for (let d = first; d <= last + 0.01; d += 0.25) top = Math.max(top, cm.obstacleTop(x + dx * d, z + dz * d, y));
  const h = top - y;
  if (!(h > 0.25 && h <= maxH)) return null;
  const ex = x + dx * (last + 0.9), ez = z + dz * (last + 0.9);
  if (cm.resolveCollision(ex, ez, 0.45, y).hit) return null; // nowhere to land
  return { ex, ez, h, dx, dz };
}

// actor: any object that can carry `.vault`; pos: its THREE.Vector3; anim: AnimationController (optional)
export function startVault(actor, pos, probe, groundY, anim) {
  const dur = 0.56 + Math.min(0.24, probe.h * 0.14);
  actor.vault = { t: 0, dur, sx: pos.x, sz: pos.z, sy: pos.y, ex: probe.ex, ez: probe.ez, ey: groundY, h: probe.h, yaw: Math.atan2(-probe.dx, -probe.dz) };
  if (anim) {
    anim.stopOverlays();
    anim.playAction("pk_vault", { speed: 0.56 / dur });
  }
}

// returns true while the vault is in progress
export function stepVault(actor, pos, dt, obj3d) {
  const v = actor.vault;
  if (!v) return false;
  v.t += dt;
  const u = Math.min(1, v.t / v.dur);
  const s = ss(u);
  pos.x = v.sx + (v.ex - v.sx) * s;
  pos.z = v.sz + (v.ez - v.sz) * s;
  pos.y = v.sy + (v.ey - v.sy) * s + Math.sin(Math.PI * u) * (v.h * 0.85 + 0.12);
  if (obj3d) obj3d.rotation.y = v.yaw;
  if (u >= 1) { pos.y = v.ey; actor.vault = null; return false; }
  return true;
}

export const vaultDir = (fromX, fromZ, toX, toZ) => {
  const dx = toX - fromX, dz = toZ - fromZ, d = Math.hypot(dx, dz) || 1;
  return [dx / d, dz / d, d];
};
export { THREE };
