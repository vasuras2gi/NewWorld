// =====================================================================================
//  Cover: taking, holding and leaving cover.
//    in      run to the wall, turn during the last steps, shoulders meet it
//    move    along the wall, side-on: recorded walk / crouch-walk legs, near hand on the wall
//    edge    he turns to the corner and looks round it; keep pushing and he goes round it
//    aim     steps out past the edge and leans, or rises over a low wall
//    blind   the gun hand alone goes round the edge / over the top, barrel along the view
//    leave   push away from the wall, sprint, or Space over a low wall
//  Cover point c: { x, z } 0.52 m off the wall, normal n (wall -> open side), h (height of the
//  cover above the feet), eL / eR (metres of wall left towards -t / +t), t = (-nz, nx).
// =====================================================================================
import * as THREE from "three";
import { CoverSystem } from "../physics/CoverSystem";
import { reachTo, ARM } from "../animation/Reach";

const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const u = cl((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _w = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
const OFF = 0.52;  // distance of a cover point from the wall
const EDGE = 0.2;  // he stops this far from a corner

export class CoverMove {
  constructor(player) { this.p = player; this.outT = 0; this.reset(); }

  reset() {
    this.side = 1;      // the way he faces along the wall (+1 = +t, his right with the back to it)
    this.v = 0;         // speed along the wall
    this.move = 0;      // 0 back to the wall .. 1 walking side-on
    this.near = 0;      // 0 .. 1 at an edge
    this.push = 0;      // seconds he has been pushing against an edge
    this.away = 0;      // seconds he has been pushing off the wall
    this.path = null;
    this.spd = 0;
    this.lean = 0;
    this.hand = 0;
    this.up = false;
    this.time = 0;
  }

  enter(c) {
    const p = this.p, tx = -c.nz, tz = c.nx;
    this.reset();
    const v = p.vx * tx + p.vz * tz, off = (p.mesh.position.x - c.x) * tx + (p.mesh.position.z - c.z) * tz;
    this.side = Math.abs(v) > 0.6 ? Math.sign(v) : c.eR < c.eL ? 1 : c.eL < c.eR ? -1 : off > 0 ? -1 : 1;
    this.spd = Math.max(2.4, Math.hypot(p.vx, p.vz));
    this.path = [null]; // null = the cover point itself
    p.inCover = true; p.coverData = c; p.coverApproach = true; p.coverSlamT = 0;
    p.isCrouching = c.type === "low";
  }

  /** off the wall: he is moved clear of it before the walls push him again */
  leave(stand = true) {
    const p = this.p, c = p.coverData;
    if (c) { this.outT = 0.24; this.ox = c.nx; this.oz = c.nz; }
    p.inCover = false; p.coverData = null; p.coverApproach = false; p.isPeeking = false;
    if (stand) p.isCrouching = false;
  }

  /** Space behind a low wall: over it */
  vault(cm) {
    const p = this.p, c = p.coverData;
    if (!c || c.type !== "low" || p.isPeeking || !cm?.rayBox) return false;
    const pos = p.mesh.position, hit = cm.rayBox(pos.x, pos.z, -c.nx, -c.nz, 1.3, pos.y);
    const H = hit ? hit.top - pos.y : 0;
    if (!hit || H < 0.45 || H > 1.5) return false;
    p.anim.yawFrom(p.heading - Math.atan2(c.nx, c.nz));
    this.leave();
    p.parkour.startVault(hit, -c.nx, -c.nz, H, 3.4);
    return true;
  }

  update(dt, mf, mr, camYaw, aiming, sprint, cm, cars) {
    const p = this.p, c = p.coverData, pos = p.mesh.position;
    this.time += dt;
    const tx = -c.nz, tz = c.nx, low = c.type === "low", rest = Math.atan2(-c.nx, -c.nz);
    let along = 0, out = 0;
    if (mf || mr) {
      const l = Math.hypot(mf, mr), ix = (-Math.sin(camYaw) * mf + Math.cos(camYaw) * mr) / l, iz = (-Math.cos(camYaw) * mf - Math.sin(camYaw) * mr) / l;
      along = ix * tx + iz * tz; out = ix * c.nx + iz * c.nz;
    }
    if (p.coverApproach) { this.approach(dt, c, pos, rest, low); return; }

    // ---- leaving
    this.away = out > 0.72 && !aiming ? this.away + dt : 0;
    if (this.away > 0.12 || (sprint && (mf || mr) && !aiming && out > -0.6)) { this.leave(); return; }

    // ---- along the wall
    const go = !aiming && Math.abs(along) > 0.38 ? Math.sign(along) : 0;
    this.v += cl(go * (low ? 2.05 : 1.75) - this.v, -9 * dt, 9 * dt);
    if (go && go !== this.side && Math.abs(this.v) < 0.6) this.side = go;
    let blocked = false;
    if (Math.abs(this.v) > 0.01) {
      const s = Math.sign(this.v), left = s > 0 ? c.eR : c.eL, step = Math.min(Math.abs(this.v) * dt, Math.max(0, left - EDGE));
      if (left - EDGE > 0.001) { c.x += tx * s * step; c.z += tz * s * step; c.eR -= s * step; c.eL += s * step; }
      if (left - step <= EDGE + 0.02) {
        // end of this wall: the next one in line, or stop
        const n = CoverSystem.findNearestCover({ x: c.x + tx * s * (EDGE + 0.45), y: pos.y, z: c.z + tz * s * (EDGE + 0.45) }, cm, cars, 1.1);
        const same = n && n.type === c.type && n.nx * c.nx + n.nz * c.nz > 0.97 && Math.abs((n.x - c.x) * c.nx + (n.z - c.z) * c.nz) < 0.3 && (s > 0 ? n.eR : n.eL) > EDGE + 0.15;
        if (same) { const k = (n.x - c.x) * c.nx + (n.z - c.z) * c.nz, a = (n.x - c.x) * tx + (n.z - c.z) * tz; c.x += c.nx * k; c.z += c.nz * k; c.eR = n.eR + a; c.eL = n.eL - a; c.h = n.h; }
        else { blocked = true; this.v *= Math.exp(-14 * dt); }
      }
    }
    if (blocked && go === this.side) {
      this.push += dt;
      if (this.push > 0.5 && this.round(c, tx, tz, cm, cars, pos)) return;
    } else this.push = 0;

    const walking = Math.abs(this.v) > 0.25 && !blocked;
    this.move += ((walking ? 1 : 0) - this.move) * (1 - Math.exp(-(walking ? 11 : 6.5) * dt));
    if (aiming && !this.was) { // out on the side he aims at, if there is an edge
      const a = -Math.sin(camYaw) * tx - Math.cos(camYaw) * tz, R = c.eR < 1.3, L = c.eL < 1.3;
      if (R !== L) this.side = R ? 1 : -1; else if (R && Math.abs(a) > 0.1) this.side = Math.sign(a);
    }
    this.was = aiming;
    const left = this.side > 0 ? c.eR : c.eL, atEdge = left < 0.75;
    this.near += ((atEdge ? 1 : 0) - this.near) * (1 - Math.exp(-7 * dt));

    // ---- where he stands
    const w = p.coverPeekBlend, over = low && c.h > 1.1;
    this.up = aiming && over;
    if (low) p.isCrouching = !this.up;
    const rx = Math.cos(camYaw), rz = -Math.sin(camYaw), hisRight = Math.sign((tx * rx + tz * rz) * this.side) || 1;
    let inn = low ? 0.2 : 0.25 - 0.05 * this.move, lat = 0;
    if (aiming && !low) { inn = left < 1.3 ? 0.02 : -0.28; if (left < 1.3) lat = this.side * (left + (hisRight > 0 ? 0.14 : 0.34)); }
    else if (aiming) inn = 0.05;
    const gx = c.x - c.nx * inn + tx * lat, gz = c.z - c.nz * inn + tz * lat, k = 1 - Math.exp(-(aiming ? 9 : 11) * dt);
    pos.x += (gx - pos.x) * k; pos.z += (gz - pos.z) * k;
    p.vx = 0; p.vz = 0;
    this.lean += ((aiming && !low && left < 1.3 ? hisRight : 0) * 0.6 - this.lean) * (1 - Math.exp(-8 * dt));
    p.coverSlamT = Math.max(0, p.coverSlamT - dt);

    // ---- which way he faces: side-on when walking, back to the wall at rest, round the corner at an edge
    const idle = low ? 0.75 + 0.2 * this.near : 0.28 + 0.45 * this.near;
    const th = aiming ? camYaw : rest - this.side * (idle + (1.22 - idle) * this.move);
    this.turn(th, dt, aiming ? 17 : 12);
  }

  // soft start, soft end
  turn(th, dt, w) {
    const p = this.p, h = Math.min(dt, 0.033);
    p.turnV = cl((p.turnV || 0) + (w * w * wrap(th - p.heading) - 2 * w * (p.turnV || 0)) * h, -12, 12);
    p.heading += p.turnV * dt;
    p.mesh.rotation.y = p.heading;
  }

  approach(dt, c, pos, rest, low) {
    const p = this.p, last = this.path.length === 1, inn = low ? 0.2 : 0.25;
    const g = last ? null : this.path[0], gx = last ? c.x - c.nx * inn : g.x, gz = last ? c.z - c.nz * inn : g.z;
    const dx = gx - pos.x, dz = gz - pos.z, d = Math.hypot(dx, dz);
    const top = this.slow || 7, lim = last ? Math.min(top, 0.9 + Math.sqrt(26 * d)) : top;
    this.spd += cl(lim - this.spd, -60 * dt, 24 * dt);
    const step = Math.min(d, this.spd * dt);
    if (d > 1e-4) { pos.x += (dx / d) * step; pos.z += (dz / d) * step; p.vx = (dx / d) * this.spd; p.vz = (dz / d) * this.spd; }
    const fin = rest - this.side * (low ? 0.75 : 0.28), run = d > 0.05 ? Math.atan2(-dx, -dz) : fin;
    const k = last ? 1 - sm(0.25, 0.95, d) : 0; // the turn happens in the last steps
    this.turn(run + wrap(fin - run) * k, dt, 15);
    p.isCrouching = low && last && d < 1.3;
    if (!last && d < 0.22) this.path.shift();
    else if ((last && d < 0.07) || this.time > 2.6) {
      p.coverApproach = false; this.slow = 0;
      p.coverSlamT = this.spd > 1.6 && this.time > 0.18 ? 0.32 : 0.12;
      p.vx = p.vz = 0; this.v = 0; this.push = 0;
      if (low) p.isCrouching = true;
    }
  }

  /** round the corner on to the next face */
  round(c, tx, tz, cm, cars, pos) {
    const s = this.side, left = s > 0 ? c.eR : c.eL, k = s * (left + 0.42);
    const n = CoverSystem.findNearestCover({ x: c.x + tx * k - c.nx * 0.95, y: pos.y, z: c.z + tz * k - c.nz * 0.95 }, cm, cars, 0.8);
    this.push = -0.4;
    if (!n || n.nx * tx * s + n.nz * tz * s < 0.9 || n.eL + n.eR < 0.7) return false;
    this.path = [{ x: c.x + tx * k + c.nx * 0.02, z: c.z + tz * k + c.nz * 0.02 }, null];
    this.slow = 2.7; this.spd = 1.2; this.time = 0;
    this.p.coverData = n; this.p.coverApproach = true; this.p.isCrouching = n.type === "low";
    return true;
  }

  /** animation under it: legs of the recorded walks, stances with the feet locked */
  base() {
    const p = this.p, c = p.coverData, low = c.type === "low", armed = p.getActiveWeaponDef().isGun;
    if (p.coverApproach) return p.isCrouching ? "crouch_walk" : "walk";
    if (p.isPeeking) return low && !this.up ? "crouch" : "idle";
    if (Math.abs(this.v) > 0.3 && this.move > 0.12) return low ? "crouch_walk" : "walk";
    if (low && p.blindT > 0) return "crouch"; // up on his legs, so the gun clears the top
    return low ? (armed ? "cover_low" : "cover_low_free") : armed ? "cover_high" : "cover_high_free";
  }

  /** after the animation: look round the edge, duck under the top, hand on the wall, blind fire */
  pose(dt, camYaw, camPitch, oneHanded, armed) {
    const p = this.p, r = p.rig, c = p.coverData;
    const on = p.inCover && c && !p.coverApproach && !p.isPeeking;
    this.hand += ((on ? 1 : 0) - this.hand) * (1 - Math.exp(-9 * dt));
    if (!on) return;
    const s = this.side, low = c.type === "low", still = 1 - this.move, blind = armed ? sm(0, 0.16, p.blindT) : 0;
    r.head.rotation.y -= s * still * (0.25 + 0.4 * this.near) * (1 - blind);
    if (low) { // no head above the wall
      const duck = cl((1.32 - c.h) * 1.1, 0, 0.42) + 0.12 * blind;
      r.spine.rotation.x -= duck; r.head.rotation.x += duck * 0.6;
    } else if (this.near > 0.02) { r.spine.rotation.z -= s * 0.07 * this.near * still; r.spine.rotation.x -= 0.05 * this.near * still; }
    if (p.coverSlamT > 0) { const e = (p.coverSlamT / 0.32) ** 2; r.spine.rotation.x += 0.16 * e; r.head.rotation.x -= 0.2 * e; }
    const P = p.mesh.position, tx = -c.nz * s, tz = c.nx * s;
    // distance from him to the wall face
    const gap = (P.x - c.x) * c.nx + (P.z - c.z) * c.nz + OFF;
    if (blind > 0.01) {
      const left = s > 0 ? c.eR : c.eL;
      if (low) _p.set(P.x + tx * 0.16 - c.nx * (gap - 0.06), P.y + c.h + 0.17, P.z + tz * 0.16 - c.nz * (gap - 0.06));
      else { const a = left < 0.9 ? left + 0.2 : 0.5, b = left < 0.9 ? gap - 0.12 : -0.18; _p.set(P.x + tx * a - c.nx * b, P.y + 1.36, P.z + tz * a - c.nz * b); }
      reachTo(r.rightArm, r.rElbow, _p, ARM[0], ARM[1], 1, blind);
      // the barrel follows the view, whatever the arm is doing
      const hand = p.gunSocket.parent;
      hand.updateWorldMatrix(true, false); hand.getWorldQuaternion(_w);
      _q.setFromEuler(_e.set(camPitch + p.recoil * 0.35, camYaw, 0));
      p.gunSocket.quaternion.slerp(_w.invert().multiply(_q), blind);
      return;
    }
    // near hand flat on the wall
    const right = s > 0;
    if (armed && (right || !oneHanded)) return;
    const y = P.y + (low ? 0.62 + 0.05 * this.move : 1.12 + 0.06 * this.move), a = low ? 0.3 : 0.34;
    if (low && y > P.y + c.h - 0.08) return;
    _p.set(P.x + tx * a - c.nx * (gap - 0.05), y, P.z + tz * a - c.nz * (gap - 0.05));
    reachTo(right ? r.rightArm : r.leftArm, right ? r.rElbow : r.lElbow, _p, ARM[0], ARM[1], 1, this.hand * 0.92);
  }
}
