// =====================================================================================
//  AnimalRagdoll - a dog or cow knocked off its feet falls with every joint loose.
//  Points at the joints (Verlet) held together by sticks; the trunk is a stiff frame, legs, neck
//  and tail hang from it and may only fold as far as real ones do. The bones follow the points.
// =====================================================================================
import * as THREE from "three";
import { RIG } from "./AnimalModels";

const V = THREE.Vector3, Q = THREE.Quaternion, LEGS = ["hL", "hR", "fL", "fR"], TRUNK = 7;
const _a = new V(), _b = new V(), _c = new V(), _x = new V(), _y = new V(), _z = new V(), _m = new THREE.Matrix4(), _q = new Q(), _p = new V(), _w = new Q(), DOWN = new V(0, -1, 0);
const basis = (right, fwd, out) => { _x.copy(right).normalize(); _z.copy(fwd).negate(); _z.addScaledVector(_x, -_z.dot(_x)).normalize(); _y.crossVectors(_z, _x); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); };

export class AnimalRagdoll {
  /** starts in the pose the body has now; (vx, vy, vz) = the blow, spin = how much it twists */
  constructor(an, vx, vy, vz) {
    const q = (this.q = RIG[an.sp]), dog = an.dog, B = (this.B = an.model.B), s = (this.s = an.size); this.an = an; this.P = []; this.sticks = []; this.t = 0; this.calm = 0; this.asleep = false;
    an.group.updateMatrixWorld(true);
    const add = (b, x, y, z, r) => { const p = B[b].localToWorld(new V(x, y, z)); this.P.push({ p, o: p.clone(), r: r * s, g: -1e9, hit: false }); return this.P.length - 1; };
    const h = q.hind, f = q.fore, mid = q.chest[2] * 0.9, jr = dog ? 0.028 : 0.13, lr = dog ? 0.02 : 0.05;
    add("hips", -h[0], h[1], h[2], jr); add("hips", h[0], h[1], h[2], jr); add("chest", -f[0], f[1], f[2], jr); add("chest", f[0], f[1], f[2], jr);
    add("hips", 0, dog ? 0.07 : 0.28, mid, 0.02); add("hips", 0, dog ? -0.1 : -0.36, mid, 0.02); add("neck", 0, 0, 0, dog ? 0.05 : 0.16);
    this.head = add("head", 0, 0, 0, dog ? 0.042 : 0.1); this.nose = add("head", 0, 0, dog ? -0.16 : -0.34, dog ? 0.022 : 0.06);
    this.leg = LEGS.map((n) => [add(n + "2", 0, 0, 0, dog ? 0.028 : 0.07), add(n + "3", 0, 0, 0, lr), add(n + "4", 0, 0, 0, lr)]);
    this.tail = [add("tail2", 0, 0, 0, dog ? 0.02 : 0.03), add("tail3", 0, 0, 0, 0.02)];
    const d = (i, j) => this.P[i].p.distanceTo(this.P[j].p), rod = (i, j, soft = 1) => this.sticks.push([i, j, d(i, j), 0, soft]), apart = (i, j, l) => this.sticks.push([i, j, l * s, 1, 0.6]);
    for (let i = 0; i < TRUNK; i++) for (let j = i + 1; j < TRUNK; j++) rod(i, j);
    rod(6, this.head); rod(this.head, this.nose); const nk = Math.hypot(q.head[1], q.head[2]); apart(4, this.head, nk * 0.95); apart(5, this.head, nk * 1.05); apart(6, this.nose, nk * 0.75);
    this.leg.forEach((L, i) => {
      const hind = i < 2, S = hind ? h : f, far = i ^ 1; rod(i, L[0]); rod(L[0], L[1]); rod(L[1], L[2]);
      apart(i, L[1], (S[3] + S[4]) * 0.42); apart(L[0], L[2], (S[4] + S[5]) * 0.55); // knees and hocks fold only so far
      apart(4, L[0], S[3] * (hind ? 1.05 : 1.1)); apart(far, L[0], S[0] * 1.9); apart(L[0], this.leg[far][0], S[0] * 1.1); apart(L[2], this.leg[far][2], S[0] * 0.7); // nor over the back or through each other
    });
    rod(0, this.tail[0], 0.3); rod(1, this.tail[0], 0.3); rod(4, this.tail[0], 0.3); rod(this.tail[0], this.tail[1]);
    this.kick(vx, vy, vz, an.vx, an.vz);
  }

  /** a blow: harder on one end than the other, so that it turns over */
  kick(vx, vy, vz, bx = 0, bz = 0) {
    const top = 0.4 + Math.random() * 0.5, end = (Math.random() - 0.5) * 0.7, y0 = this.P[5].p.y, hy = this.q.hips[0] * this.s, dt = this.dt || 1 / 120; this.asleep = false; this.calm = 0;
    for (let i = 0; i < this.P.length; i++) { const p = this.P[i], up = (p.p.y - y0) / hy, e = i === 2 || i === 3 || i === 6 ? end : i < 2 ? -end : 0, k = 1 + up * top + e; p.o.x -= (vx * k + bx) * dt; p.o.y -= vy * (1 + e * 0.6) * dt; p.o.z -= (vz * k + bz) * dt; }
  }

  step(dt, chunks) {
    if (this.asleep) return; this.t += dt; const n = Math.max(1, Math.min(4, Math.round(dt * 120))), h = dt / n, P = this.P, k = h / (this.dt || 1 / 120); this.dt = h;
    for (const p of P) p.g = window.__SURFACE_HEIGHT__(p.p.x, p.p.z, p.p.y + 0.25) + p.r;
    for (let s = 0; s < n; s++) {
      const kk = s ? 1 : k, drag = Math.exp(-0.5 * h);
      for (const p of P) { const c = p.p, o = p.o, x = (c.x - o.x) * kk * drag, y = (c.y - o.y) * kk * drag, z = (c.z - o.z) * kk * drag; o.copy(c); c.x += x; c.y += y - 17 * h * h; c.z += z; }
      for (let it = 0; it < 7; it++) {
        for (const [i, j, l, min, soft] of this.sticks) {
          const a = P[i].p, b = P[j].p, dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, d = Math.hypot(dx, dy, dz) || 1e-6; if (min && d >= l) continue;
          // the trunk is heavy, the limbs follow it
          const wa = i < TRUNK && j >= TRUNK ? 0.18 : j < TRUNK && i >= TRUNK ? 0.82 : 0.5, f = ((d - l) / d) * soft; a.x += dx * f * wa; a.y += dy * f * wa; a.z += dz * f * wa; b.x -= dx * f * (1 - wa); b.y -= dy * f * (1 - wa); b.z -= dz * f * (1 - wa);
        }
        for (const p of P) if (p.p.y < p.g) p.p.y = p.g;
      }
      const grip = Math.exp(-6 * h); for (const p of P) if (p.p.y <= p.g + 0.004) { p.o.x = p.p.x - (p.p.x - p.o.x) * grip; p.o.z = p.p.z - (p.p.z - p.o.z) * grip; if (p.p.y - p.o.y > 0) p.o.y = p.p.y - (p.p.y - p.o.y) * 0.3; }
    }
    // walls: the whole body is pushed back
    const c = this.centre(_c), w = chunks.resolveCollision(c.x, c.z, 0.28 * this.s * (this.an.dog ? 1 : 1.8), c.y - 0.2);
    if (w?.hit) { const dx = w.x - c.x, dz = w.z - c.z; if (dx * dx + dz * dz < 4) for (const p of P) { p.p.x += dx; p.p.z += dz; p.o.x += dx + (p.p.x - dx - p.o.x) * 0.5; p.o.z += dz + (p.p.z - dz - p.o.z) * 0.5; } }
    let v = 0; for (let i = 0; i < TRUNK; i++) v = Math.max(v, P[i].p.distanceTo(P[i].o) / h); this.v = v; this.calm = v < 0.22 ? this.calm + dt : 0; if (this.calm > 0.8 && this.t > 1.5) this.asleep = true;
  }
  centre(out) { out.set(0, 0, 0); for (let i = 0; i < 4; i++) out.add(this.P[i].p); return out.multiplyScalar(0.25); }

  /** bones from points. The group stands (upright, turned by yaw) where the body lies. */
  pose() {
    const { P, B, q, s, an } = this, c = this.centre(_c), g = an.group; an.pos.set(c.x, window.__SURFACE_HEIGHT__(c.x, c.z, c.y + 0.3), c.z);
    _a.copy(P[2].p).add(P[3].p).sub(P[0].p).sub(P[1].p); if (_a.x * _a.x + _a.z * _a.z > 1e-4) an.yaw = Math.atan2(-_a.x, -_a.z);
    g.rotation.set(0, an.yaw, 0); an.model.lean.rotation.z = 0; an.model.lean.position.set(0, 0, 0); g.updateMatrixWorld(true);
    // the trunk
    const h = q.hind, f = q.fore, W = (this._W ||= new Q()), L = (this._L ||= new Q()); basis(_b.subVectors(P[1].p, P[0].p), _a, W); basis(_x.set(1, 0, 0).clone(), _y.set(0, q.chest[1] + f[1] - h[1], q.chest[2] + f[2] - h[2]).clone(), L); W.multiply(L.invert());
    const at = (this._at ||= new V()).copy(P[0].p).add(P[1].p).multiplyScalar(0.5).sub(_a.set(0, h[1], h[2]).multiplyScalar(s).applyQuaternion(W));
    B.hips.position.copy(g.worldToLocal(_a.copy(at))); _q.setFromAxisAngle(_y.set(0, 1, 0), -an.yaw); B.hips.quaternion.copy(_q).multiply(W); B.chest.rotation.set(0, 0, 0);
    const chest = (this._ch ||= new V()).set(...q.chest).multiplyScalar(s).applyQuaternion(W).add(at);
    // a bone turned as little as possible so that its child sits where its point is
    const aim = (bone, parentQ, parentAt, child, to) => { _p.copy(bone.position).multiplyScalar(s).applyQuaternion(parentQ).add(parentAt); _a.copy(child).normalize().applyQuaternion(parentQ); _b.subVectors(to, _p); if (_b.lengthSq() < 1e-9) _b.copy(_a); _b.normalize(); const qw = new Q().setFromUnitVectors(_a, _b).multiply(parentQ); bone.quaternion.copy(_w.copy(parentQ).invert()).multiply(qw); return [qw, _p.clone()]; };
    const N = aim(B.neck, W, chest, _x.set(...q.head).clone(), P[this.head].p); aim(B.head, N[0], N[1], new V(0, 0, -1), P[this.nose].p);
    B.jaw.rotation.x = -0.16;
    this.leg.forEach((l, i) => { const n = LEGS[i]; let r = aim(B[n + "1"], W, i < 2 ? at : chest, DOWN, P[l[0]].p); r = aim(B[n + "2"], r[0], r[1], DOWN, P[l[1]].p); aim(B[n + "3"], r[0], r[1], DOWN, P[l[2]].p); B[n + "4"].rotation.set(0.35, 0, 0); });
    { const t = aim(B.tail1, W, at, new V(0, 0, 1), P[this.tail[0]].p); aim(B.tail2, t[0], t[1], new V(0, 0, 1), P[this.tail[1]].p); }
  }

  /** the pose it lies in, to get up from */
  keep() { const o = { y: this.B.hips.position.clone(), q: {} }; for (const n in this.B) o.q[n] = this.B[n].quaternion.clone(); return o; }
}
/** from lying (k = 0) to the pose the bones have now (k = 1) */
export function riseFrom(B, from, k) { const s = k * k * (3 - 2 * k); B.hips.position.lerpVectors(from.y, B.hips.position, s); for (const n in B) { _q.copy(B[n].quaternion); B[n].quaternion.copy(from.q[n]).slerp(_q, s); } }
