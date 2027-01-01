// =====================================================================================
//  HeadBeams: headlights of every car on the road, in two instanced draw calls.
//
//  Real spot lights cost every pixel of the city, so only the player's car (and parked police cars) has them. All others
//  get (1) a patch in front of the bumper that brightens whatever road is already there, so lane marks and asphalt stay
//  visible in it, and (2) a soft flare on each lamp that is strongest when the car looks at you.
// =====================================================================================
import * as THREE from "three";
import { sceneHooks } from "./RigidBatcher.js";

const CARS = 64, FAR = 190, LEN = 20, WIDE = 11;
const _v = new THREE.Vector3(), _m = new THREE.Matrix4();

// keeps the destination alpha: PostFX reads it as occlusion
const blend = (src) => ({
  transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.CustomBlending,
  blendSrc: src, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});

/** How strongly a vehicle's lamps burn: 0 when off, burnt out or lying on its side. up: world y of its up axis. */
export const beamPower = (lit, burnt, up) => (up < 0.7 ? 0 : Math.max(0, lit * (1 - Math.min(1, burnt))));

export class HeadBeams {
  /** extras(out): pushes { root, lamps, power } of vehicles that are not in the batch (auto rickshaws). */
  constructor(scene, batch, extras) {
    this.batch = batch; this.extras = extras; this.more = [];
    const plane = new THREE.PlaneGeometry(WIDE, LEN).rotateX(-Math.PI / 2).translate(0, 0, -LEN / 2);
    this.aBeam = new THREE.InstancedBufferAttribute(new Float32Array(CARS * 2), 2).setUsage(THREE.DynamicDrawUsage);
    plane.setAttribute("aBeam", this.aBeam);
    this.road = new THREE.InstancedMesh(plane, new THREE.ShaderMaterial({
      ...blend(THREE.DstColorFactor), polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
        attribute vec2 aBeam; varying vec2 vP; varying vec2 vB;
        void main() { vP = vec2( position.x, - position.z ); vB = aBeam; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: /* glsl */ `
        varying vec2 vP; varying vec2 vB; // vB: half the lamp distance, power
        void main() {
          float d = vP.y, w = 0.55 + d * 0.17, l = ( vP.x + vB.x ) / w, r = ( vP.x - vB.x ) / w;
          float i = ( exp( - l * l ) + exp( - r * r ) ) * smoothstep( 0.2, 3.5, d ) * ( 1.0 - smoothstep( 7.0, ${LEN.toFixed(1)}, d ) ) * ( 1.0 - smoothstep( 3.6, ${(WIDE / 2).toFixed(1)}, abs( vP.x ) ) );
          gl_FragColor = vec4( vec3( 1.0, 0.91, 0.74 ) * i * vB.y, 1.0 );
        }`,
    }), CARS);
    const quad = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2);
    quad.index = q.index; quad.setAttribute("position", q.attributes.position);
    this.aLamp = new THREE.InstancedBufferAttribute(new Float32Array(CARS * 8), 4).setUsage(THREE.DynamicDrawUsage);
    quad.setAttribute("aLamp", this.aLamp);
    this.glow = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      ...blend(THREE.OneFactor),
      vertexShader: /* glsl */ `
        attribute vec4 aLamp; varying vec2 vQ; varying float vI;
        void main() {
          vec4 c = viewMatrix * vec4( aLamp.xyz, 1.0 );
          float d = length( c.xyz );
          c.xyz *= 1.0 - min( 0.3, 0.45 / d ); // in front of the bumper it sits on
          c.xy += position.xy * ( 0.34 + min( d, 120.0 ) * 0.011 );
          vQ = position.xy; vI = aLamp.w;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vQ; varying float vI;
        void main() {
          float r = dot( vQ, vQ );
          if ( r > 1.0 ) discard;
          float e = 1.0 - r;
          gl_FragColor = vec4( vec3( 1.0, 0.93, 0.80 ) * ( exp( - r * 22.0 ) * 3.2 + exp( - r * 5.0 ) * 0.34 ) * e * vI, 1.0 );
        }`,
    }));
    for (const m of [this.road, this.glow]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.raycast = () => {}; scene.add(m); }
    this.road.name = "headBeams"; this.glow.name = "headGlow";
    this.road.renderOrder = 1; this.glow.renderOrder = 3; // glass is 2
    this.road.count = quad.instanceCount = 0;
    sceneHooks.push(this); // after the batch, which works out who has the lamps on
  }

  begin() {}

  finish(camera) {
    if (!camera) return;
    this.cam = camera.matrixWorld.elements; this.cars = this.lamps = 0;
    for (const v of this.batch.list) { // nearest first
      // lights 1: the player's car, lit by real spot lights
      if (v.type.lamps.length && v.row >= 0) this._add(v.root.matrixWorld, v.type.lamps, v.lit, v.burnt, v.lights < 0);
    }
    this.more.length = 0;
    this.extras?.(this.more);
    for (const x of this.more) this._add(x.root.matrixWorld, x.lamps, x.power, 0, true);
    this.road.count = this.cars; this.glow.geometry.instanceCount = this.lamps;
    this.road.visible = this.cars > 0; this.glow.visible = this.lamps > 0;
    if (this.cars) this.road.instanceMatrix.needsUpdate = this.aBeam.needsUpdate = true;
    if (this.lamps) this.aLamp.needsUpdate = true;
  }

  _add(M, lamps, lit, burnt, road) {
    const e = M.elements, c = this.cam, p = beamPower(lit, burnt, e[5]);
    if (p < 0.01) return;
    const dx = c[12] - e[12], dy = c[13] - e[13], dz = c[14] - e[14], dist = Math.hypot(dx, dy, dz);
    if (dist > FAR) return;
    const fade = Math.min(1, (FAR - dist) / 40) * p;
    if (road && this.cars < CARS) {
      const a = lamps[0], i = this.cars++;
      this.road.setMatrixAt(i, _m.makeTranslation(0, 0.07, a[2]).premultiply(M));
      this.aBeam.setXY(i, lamps.length > 1 ? Math.abs(a[0]) : 0, fade * (lamps.length > 1 ? 3.4 : 4.4));
    }
    const face = Math.max(0, -(dx * e[8] + dy * e[9] + dz * e[10]) / (dist || 1)); // the car looks along its -z
    if (face > 0.02) for (const l of lamps) {
      if (this.lamps >= CARS * 2) break;
      _v.set(l[0], l[1], l[2] - 0.03).applyMatrix4(M);
      this.aLamp.setXYZW(this.lamps++, _v.x, _v.y, _v.z, fade * (0.25 + 0.75 * face * face) * Math.min(1, face * 4));
    }
  }

  dispose() {
    const k = sceneHooks.indexOf(this);
    if (k >= 0) sceneHooks.splice(k, 1);
    for (const m of [this.road, this.glow]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); }
    this.road.dispose();
  }
}
