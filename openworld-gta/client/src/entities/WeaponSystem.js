import { vehicleOf } from './RealVehicle';
import { BloodFX } from "./BloodFX";
import * as THREE from 'three';
import { mergeColoredParts } from '../utils/GeometryMerger';
import { CoverSystem } from '../physics/CoverSystem';
import { getTerrainHeight } from '../world/Terrain';
const groundAt = (q) => (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(q.x, q.z, q.y) : getTerrainHeight(q.x, q.z));
import { getPuffTexture } from './MuzzleFX';
import { drawLive } from '../engine/DrawCull';

export class WeaponSystem {
  constructor(scene, camera, flow) {
    this.scene = scene;
    this.camera = camera;
    this.lastShot = 0;

    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.rayOrigin = new THREE.Vector3();
    this.baseDir = new THREE.Vector3();
    this.rayDir = new THREE.Vector3();
    this.muzzlePos = new THREE.Vector3();
    this.hitPoint = new THREE.Vector3();
    this.bulletDir = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();
    this.rightVec = new THREE.Vector3();
    this.upVec = new THREE.Vector3(0, 1, 0);

    // 1. Pooled High-Speed Bullet & Sniper Vapor Tracers (per-instance color!)
    this.maxBullets = 48;
    this.bulletMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.05, 0.05, 1.35),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      this.maxBullets
    );
    this.bulletMesh.frustumCulled = false;
    this.bullets = [];
    for (let i = 0; i < this.maxBullets; i++) {
      this.bullets.push({
        active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(), life: 0, maxLife: 0.4, scaleX: 1, scaleZ: 1,
      });
      this.hideInstance(this.bulletMesh, i);
    }
    this.bulletMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.bulletMesh);

    // 2. Pooled Sparks (Cover / Metal)
    this.maxSparks = 90;
    this.sparkIdx = 0;
    this.sparkMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.012, 0.004, 1, 4).rotateX(Math.PI / 2), // a streak along its flight
      new THREE.MeshBasicMaterial({ color: 0xffaa22, toneMapped: false }),
      this.maxSparks
    );
    this.sparkMesh.frustumCulled = false;
    this.sparks = Array.from({ length: this.maxSparks }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 0.3,
    }));
    for (let i = 0; i < this.maxSparks; i++) this.hideInstance(this.sparkMesh, i);
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.sparkMesh);

    // 3. Pooled Blood Mist
    // 3. Pooled Fine Velocity-Stretched Blood Spray & Mist (Zero Big Balls!)
    this.maxBlood = 160;
    this.bloodIdx = 0;
    BloodFX.init(scene);
    const bloodDropGeo = new THREE.IcosahedronGeometry(0.009, 1); // small drops, drawn out along their flight
    bloodDropGeo.scale(1, 1, 2.6);
    this.bloodMesh = new THREE.InstancedMesh(
      bloodDropGeo,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      this.maxBlood
    );
    this.bloodMesh.frustumCulled = false;
    this.bloods = Array.from({ length: this.maxBlood }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      life: 0, maxLife: 0.35, baseScale: 1,
    }));
    for (let i = 0; i < this.maxBlood; i++) this.hideInstance(this.bloodMesh, i);
    this.bloodMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.bloodMesh);

    // 4. Multi-Effect Muzzle Particles (Flames, Gun Smoke, Brass Shells, Flamethrower Stream & RPG Trails!)
    this.maxMuzzleParts = 220;
    this.muzzleIdx = 0;
    // camera-facing sprites: licking flame (adds light), soft smoke (covers) or a small brass case, told apart by aP.z
    const mg = new THREE.PlaneGeometry(1, 1);
    this.partP = new THREE.InstancedBufferAttribute(new Float32Array(this.maxMuzzleParts * 3), 3); // age 0..1, rotation, kind
    this.partP.setUsage(THREE.DynamicDrawUsage);
    mg.setAttribute('aP', this.partP);
    this.muzzlePartMesh = new THREE.InstancedMesh(mg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { map: { value: getPuffTexture() }, flow: { value: flow } },
      vertexShader: `
        attribute vec3 aP; varying vec2 vUv; varying vec3 vP, vC; varying float vN;
        void main(){
          vUv = uv; vP = aP; vC = instanceColor;
          vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sc = length(instanceMatrix[0].xyz) * (aP.z > 1.5 ? 0.24 : 0.62), cs = cos(aP.y), sn = sin(aP.y);
          vec2 q = position.xy * (aP.z > 1.5 ? vec2(1.0, 0.42) : vec2(1.0));
          c.xy += vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs) * sc;
          vN = aP.z > 1.5 ? 1.0 : smoothstep(0.25, 1.3, length(c.xyz)); // never blankets the first-person view
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: `
        uniform sampler2D map, flow; varying vec2 vUv; varying vec3 vP, vC; varying float vN;
        void main(){
          if (vP.z > 1.5) { float y = vUv.y; gl_FragColor = vec4(vC * (0.25 + 1.3 * exp(-pow((y - 0.68) * 5.0, 2.0))) * (vUv.x > 0.9 ? 0.5 : 1.0), 1.0); return; }
          vec2 q = vUv - 0.5; float r = length(q) * 2.0, soft = 1.0-smoothstep(.1,1.,r);
          if (vP.z < -.5) {
            vec2 uv = q + vec2(vP.y*.43,-vP.x*.55);
            float n1 = texture2D(flow,uv).r;
            float n2 = texture2D(flow,uv*2.4+n1*.29).r;
            float h = 1.45-r*r-vP.x*1.1+(n1-.5)*1.4+(n2-.5)*.75;
            float opacity = soft*smoothstep(-.18,.39,h)*vN;
            vec3 gas = mix(vec3(.75,.044,.002),vec3(2.1,.48,.015),smoothstep(.13,.75,h));
            gas = mix(gas,vec3(3.3,2.4,1.),smoothstep(.85,1.45,h));
            gl_FragColor = vec4(gas*opacity,opacity*.83);
            return;
          }
          float n = texture2D(map, fract(vUv * 0.7 + vP.yx * vec2(0.37, 0.25))).a * 0.6 + texture2D(map, vUv).a * 0.7;
          float a = soft * smoothstep(vP.x * 0.75, vP.x * 0.75 + 0.55, n * (0.35 + soft)) * vN;
          if (a < 0.004) discard;
          if (vP.z > 0.5) { a *= 0.5 * (1.0 - vP.x); gl_FragColor = vec4(vC * (0.55 + 0.6 * vUv.y) * a, a); return; }
          float heat = a * (1.15 - vP.x * 0.8);
          vec3 f = mix(vec3(0.5, 0.05, 0.01), vC * 1.6, smoothstep(0.05, 0.45, heat)); f = mix(f, vec3(3.2, 2.3, 1.2), smoothstep(0.5, 1.0, heat));
          gl_FragColor = vec4(f * a, a * 0.35);
        }`,
    }), this.maxMuzzleParts);
    this.muzzlePartMesh.renderOrder = 5;
    this.muzzlePartMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.maxMuzzleParts * 3), 3);
    this.muzzlePartMesh.frustumCulled = false;
    this.muzzleParts = Array.from({ length: this.maxMuzzleParts }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      life: 0, maxLife: 0.4, startScale: 0.5, endScale: 1.5, gravity: 0, drag: 0.2,
      isFlameDmg: false, damage: 0, onCarHit: null,
    }));
    for (let i = 0; i < this.maxMuzzleParts; i++) this.hideInstance(this.muzzlePartMesh, i);
    this.muzzlePartMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.muzzlePartMesh);

    // 4b. Soft gun smoke: camera-facing puff sprites with per-instance alpha, fading out near the lens
    this.maxSmoke = 72;
    this.smokeIdx = 0;
    const sg = new THREE.PlaneGeometry(1, 1);
    this.smokeAlpha = new THREE.InstancedBufferAttribute(new Float32Array(this.maxSmoke), 1);
    this.smokeRot = new THREE.InstancedBufferAttribute(new Float32Array(this.maxSmoke), 1);
    this.smokeAlpha.setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('aAlpha', this.smokeAlpha);
    sg.setAttribute('aRot', this.smokeRot);
    const smokeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false,
      uniforms: { map: { value: getPuffTexture() }, tint: { value: new THREE.Color(0xc9ced6) } },
      vertexShader: `
        attribute float aAlpha; attribute float aRot;
        varying vec2 vUv; varying float vA;
        void main(){
          vUv = uv;
          vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float sc = length(instanceMatrix[0].xyz);
          float cs = cos(aRot), sn = sin(aRot);
          vec2 p = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs) * sc;
          c.xy += p;
          // fade out when the puff is close to the camera so smoke never blankets the first-person view
          vA = aAlpha * smoothstep(0.6, 2.6, length(c.xyz));
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: `
        uniform sampler2D map; uniform vec3 tint;
        varying vec2 vUv; varying float vA;
        void main(){
          float a = texture2D(map, vUv).a * vA;
          if (a < 0.004) discard;
          gl_FragColor = vec4(tint, a);
        }`,
    });
    this.smokeMesh = new THREE.InstancedMesh(sg, smokeMat, this.maxSmoke);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.renderOrder = 4;
    this.smokes = Array.from({ length: this.maxSmoke }, () => ({
      active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
      life: 0, maxLife: 1, s0: 0.1, s1: 0.4, a0: 0.3, drag: 0.35, rise: 0.5, rot: 0, spin: 0,
    }));
    for (let i = 0; i < this.maxSmoke; i++) this.hideInstance(this.smokeMesh, i);
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.smokeMesh);

    // 5. Live RPG-7 Rocket Projectiles (Pool of 6)
    this.rockets = [];
    // warhead, motor tube, folded fins; the bright tail is the burning motor (vertex colours above 1 bloom)
    const rocketGeo = mergeColoredParts([
      { geo: new THREE.LatheGeometry([[0, -0.03], [0.02, -0.03], [0.022, 0.12], [0.05, 0.2], [0.052, 0.3], [0.03, 0.42], [0.008, 0.47], [0, 0.48]].map(([a, b]) => new THREE.Vector2(a, b)), 12), color: 0x3f4a2e, rot: [Math.PI / 2, 0, 0] },
      { geo: new THREE.CylinderGeometry(0.018, 0.018, 0.42, 8), color: 0x6b5a3a, rot: [Math.PI / 2, 0, 0], pos: [0, 0, -0.22] },
      ...[0, 1, 2, 3].map((i) => ({ geo: new THREE.BoxGeometry(0.16, 0.004, 0.07), color: 0x2a2c2e, rot: [0, 0, (i * Math.PI) / 4], pos: [0, 0, -0.4] })),
      { geo: new THREE.ConeGeometry(0.035, 0.3, 8), color: 0xffb040, rot: [-Math.PI / 2, 0, 0], pos: [0, 0, -0.58] },
    ]);
    const rocketMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(rocketGeo, rocketMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.rockets.push({
        active: false, mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        life: 0, trailTimer: 0, onExplode: null,
      });
    }

    // 6. Active Burning Targets (Flamethrower DoT + Rising Fire Visuals)
    this.burningTargets = new Map();
  }

  hideInstance(mesh, index) {
    this.dummy.position.set(0, -50, 0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
  }

  spawnMuzzleParticle({
    x, y, z, vx, vy, vz,
    colorHex = 0xffaa22, life = 0.25, startScale = 0.4, endScale = 1.1,
    gravity = 0, drag = 0.15, jet = false, isFlameDmg = false, damage = 0,
  }) {
    const idx = this.muzzleIdx;
    this.muzzleIdx = (this.muzzleIdx + 1) % this.maxMuzzleParts;
    const p = this.muzzleParts[idx];
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.maxLife = life;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.drag = drag;
    p.isFlameDmg = isFlameDmg;
    p.damage = damage;

    this.color.setHex(colorHex);
    p.spin = gravity > 10 ? 26 : (Math.random() - 0.5) * 2;
    this.partP.setXYZ(idx, 0, Math.random() * 6.283, jet ? -1 : gravity > 10 ? 2 : this.color.r > this.color.b * 1.5 || this.color.r + this.color.g + this.color.b > 2 ? 0 : 1);
    this.muzzlePartMesh.setColorAt(idx, this.color);
    if (this.muzzlePartMesh.instanceColor) this.muzzlePartMesh.instanceColor.needsUpdate = true;
  }

  spawnSmoke({ x, y, z, vx, vy, vz, life = 0.8, s0 = 0.1, s1 = 0.45, a0 = 0.3, drag = 0.35, rise = 0.5 }) {
    const idx = this.smokeIdx;
    this.smokeIdx = (this.smokeIdx + 1) % this.maxSmoke;
    const p = this.smokes[idx];
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.life = p.maxLife = life;
    p.s0 = s0; p.s1 = s1; p.a0 = a0; p.drag = drag; p.rise = rise;
    p.rot = Math.random() * 6.283;
    p.spin = (Math.random() - 0.5) * 0.9;
    this.smokeRot.setX(idx, p.rot);
  }

  // Weapon-Specific Muzzle Particle Signature (Sparks + Gun Smoke + Brass Shells + RPG Backblast!)
  emitWeaponMuzzleFX(def, origin, forwardDir) {
    let fx = def.muzzleFX;
    if (!fx) return;
    if (this.silencedNow) fx = { ...fx, count: Math.max(2, Math.round(fx.count * 0.25)), speed: fx.speed * 0.5, smoke: Math.max(1, fx.smoke), flashScale: fx.flashScale * 0.3 };

    this.rightVec.crossVectors(forwardDir, this.upVec).normalize();

    // 1. Directional Muzzle Flame Sparks
    const sparkN = Math.max(2, Math.round(fx.count * 0.55));
    for (let i = 0; i < sparkN; i++) {
      const spread = def.id === 'shotgun' ? 3.8 : def.id === 'sniper' ? 1.8 : 2.2;
      const spd = fx.speed * (0.55 + Math.random() * 0.75);
      this.spawnMuzzleParticle({
        x: origin.x, y: origin.y, z: origin.z,
        vx: forwardDir.x * spd + (Math.random() - 0.5) * spread,
        vy: forwardDir.y * spd + (Math.random() - 0.5) * spread,
        vz: forwardDir.z * spd + (Math.random() - 0.5) * spread,
        colorHex: i % 2 === 0 ? fx.color : 0xfff3c4,
        life: 0.08 + Math.random() * 0.10,
        startScale: 0.075 * fx.flashScale,
        endScale: 0.02,
        gravity: 3,
        drag: 0.05,
      });
    }

    // 2. Gunpowder smoke: a few thin, soft wisps (no hard blobs). RPG keeps a big backblast cloud.
    const isRpg = def.id === 'rpg';
    const puffs = isRpg ? 6 : Math.max(2, Math.ceil(fx.smoke * 0.7));
    for (let i = 0; i < puffs; i++) {
      const back = isRpg && i >= puffs * 0.5;
      const spd = (isRpg ? 4.5 : 1.4) * (0.4 + Math.random() * 0.8) * (back ? -1.2 : 1.0);
      const off = back ? -1.0 : 0.05 * i;
      this.spawnSmoke({
        x: origin.x + forwardDir.x * off,
        y: origin.y + forwardDir.y * off,
        z: origin.z + forwardDir.z * off,
        vx: forwardDir.x * spd + (Math.random() - 0.5) * 0.7,
        vy: forwardDir.y * spd * 0.6 + 0.35 + Math.random() * 0.5,
        vz: forwardDir.z * spd + (Math.random() - 0.5) * 0.7,
        life: isRpg ? 1.3 + Math.random() * 0.7 : 0.55 + Math.random() * 0.55,
        s0: isRpg ? 0.4 : 0.06 + Math.random() * 0.04,
        s1: isRpg ? 2.2 : 0.4 + Math.random() * 0.3,
        a0: isRpg ? 0.5 : 0.34 + Math.random() * 0.2,
        drag: 0.3,
        rise: 0.45,
      });
    }

    // 3. Ejecting Brass / Red Shotgun Shell Casing to the Right!
    if (fx.shellColor) {
      const ej = 2.6 + Math.random() * 1.4;
      this.spawnMuzzleParticle({
        x: origin.x - forwardDir.x * 0.25,
        y: origin.y + 0.05,
        z: origin.z - forwardDir.z * 0.25,
        vx: this.rightVec.x * ej + (Math.random() - 0.5) * 0.8,
        vy: 2.2 + Math.random() * 1.2,
        vz: this.rightVec.z * ej + (Math.random() - 0.5) * 0.8,
        colorHex: fx.shellColor,
        life: 0.65,
        startScale: 0.24,
        endScale: 0.22,
        gravity: 19,
        drag: 0.8,
      });
    }
  }

  igniteTarget(kind, ref, duration = 4.2) {
    const existing = this.burningTargets.get(ref);
    if (existing) {
      existing.timer = Math.max(existing.timer, duration);
    } else {
      this.burningTargets.set(ref, { kind, ref, timer: duration, tick: 0.2 });
    }
  }

  spawnBurst(x, y, z, count = 8) {
    for (let i = 0; i < count; i++) {
      const idx = this.sparkIdx;
      this.sparkIdx = (this.sparkIdx + 1) % this.maxSparks;
      const s = this.sparks[idx];
      s.active = true;
      s.pos.set(x, y, z);
      s.vel.set((Math.random() - 0.5) * 14, 2.5 + Math.random() * 8, (Math.random() - 0.5) * 14);
      s.maxLife = 0.22 + Math.random() * 0.18;
      s.life = s.maxLife;
    }
  }

  spawnBlood(x, y, z, dir = { x: 0, z: 0 }, count = 14) {
    BloodFX.groundBlood(x, y, z, dir, count > 14 ? 3 : 1 + (count > 8 ? 1 : 0), count > 14 ? 1.5 : 1.0);
    BloodFX.sprayWalls(x, y, z, dir, count); // walls / cars within reach get spatter too
    const total = Math.round(count * 1.6);
    const shades = [0x4a0404, 0x620606, 0x7a0a0a, 0x8c0d0d];
    for (let i = 0; i < total; i++) {
      const idx = this.bloodIdx;
      this.bloodIdx = (this.bloodIdx + 1) % this.maxBlood;
      const b = this.bloods[idx];
      const isMist = i % 3 === 0;
      const fwdSpd = isMist ? 1.5 + Math.random() * 3.5 : 4.5 + Math.random() * 8.5;
      const cone = isMist ? 4.8 : 2.6;

      b.active = true;
      b.pos.set(
        x + (Math.random() - 0.5) * 0.12,
        y + (Math.random() - 0.5) * 0.12,
        z + (Math.random() - 0.5) * 0.12
      );
      b.vel.set(
        (dir.x || 0) * fwdSpd + (Math.random() - 0.5) * cone,
        (isMist ? 1.8 : 0.8) + Math.random() * 3.8,
        (dir.z || 0) * fwdSpd + (Math.random() - 0.5) * cone
      );
      b.maxLife = isMist ? 0.22 + Math.random() * 0.14 : 0.30 + Math.random() * 0.22;
      b.life = b.maxLife;
      b.baseScale = isMist ? 0.45 + Math.random() * 0.4 : 0.65 + Math.random() * 0.55;

      this.color.setHex(shades[i % shades.length]);
      this.bloodMesh.setColorAt(idx, this.color);
    }
    if (this.bloodMesh.instanceColor) this.bloodMesh.instanceColor.needsUpdate = true;
  }

  // Ray vs. stacked spheres (legs/torso/head) for generic shootable entities (monsters, crime-scene actors)
  rayTestExtra(origin, dir, maxDist, e) {
    const levels = [0.22, 0.52, 0.86];
    const rad = Math.max(e.radius * 0.95, e.height * 0.15);
    let best = null;
    for (let i = 0; i < 3; i++) {
      const ox = e.pos.x - origin.x;
      const oy = e.pos.y + e.height * levels[i] - origin.y;
      const oz = e.pos.z - origin.z;
      const t = ox * dir.x + oy * dir.y + oz * dir.z;
      if (t < 0.3 || t > maxDist) continue;
      const d2 = ox * ox + oy * oy + oz * oz - t * t;
      if (d2 > rad * rad) continue;
      const tt = t - Math.sqrt(rad * rad - d2);
      if (!best || tt < best.dist) best = { dist: Math.max(0.3, tt), zone: i === 2 ? 'head' : 'torso' };
    }
    return best;
  }

  rayTestCharacter(origin, dir, maxDist, charPos, charHeading, isDowned) {
    const dx = charPos.x - origin.x;
    const dz = charPos.z - origin.z;
    const hLenSq = dir.x * dir.x + dir.z * dir.z;
    if (hLenSq < 1e-6) return null;
    // a NaN position would pass every comparison below and swallow all bullets as a phantom hit
    if (!Number.isFinite(dx + dz + charPos.y)) return null;

    const t = (dx * dir.x + dz * dir.z) / hLenSq;
    if (t < 0.7 || t > maxDist) return null;

    const hx = origin.x + dir.x * t;
    const hy = origin.y + dir.y * t;
    const hz = origin.z + dir.z * t;

    const localY = hy - charPos.y;
    const horizDist = Math.hypot(hx - charPos.x, hz - charPos.z);

    if (isDowned) {
      if (localY >= 0.04 && localY <= 1.15 && horizDist < 0.75) {
        return { dist: t, zone: localY > 0.72 ? 'head' : 'torso' };
      }
      return null;
    }

    if (localY < 0.05 || localY > 1.88 || horizDist > 0.46) return null;

    const rx = hx - charPos.x;
    const rz = hz - charPos.z;
    const localX = rx * Math.cos(charHeading) - rz * Math.sin(charHeading);

    if (localY >= 1.48) {
      if (horizDist <= 0.26) return { dist: t, zone: 'head' };
      return null;
    }
    if (localY < 0.86) {
      if (horizDist <= 0.34) return { dist: t, zone: localX < 0 ? 'lLeg' : 'rLeg' };
      return null;
    }
    if (Math.abs(localX) > 0.20) {
      return { dist: t, zone: localX < 0 ? 'lArm' : 'rArm' };
    }
    return { dist: t, zone: 'torso' };
  }

  tryShoot(
    player,
    npcManager,
    policeManager,
    chunkManager,
    carMeshes,
    pickupManager,
    onCrime,
    onCarHit = null,
    onExplosion = null
  ) {
    const def = player.getActiveWeaponDef();
    if (!def || !def.isGun) return null;
    const blindFire = player.inCover && !player.isPeeking;
    if (blindFire && player.coverApproach) return null;
    if (blindFire) player.blindT = 0.4; // fire over / around the cover without aiming (inaccurate)

    const now = performance.now();
    if (now - this.lastShot < def.fireRate) return null;
    if (!player.consumeAmmo()) return null;
    this.lastShot = now;

    player.triggerShootAnim(def.recoil);
    player.getMuzzleWorldPosition(this.muzzlePos);

    this.camera.getWorldPosition(this.rayOrigin);
    this.camera.getWorldDirection(this.baseDir);

    // Emit custom muzzle particles (flames, smoke, brass shells, RPG backblast!)
    this.silencedNow = player.isSilenced ? player.isSilenced(def.id) : false;
    this.emitWeaponMuzzleFX(def, this.muzzlePos, this.baseDir);

    // ==================== 1. RPG-7 ROCKET PROJECTILE ====================
    if (def.projectileType === 'rocket') {
      const r = this.rockets.find((item) => !item.active) || this.rockets[0];
      r.active = true;
      r.pos.copy(this.muzzlePos).addScaledVector(this.baseDir, 0.35);
      r.vel.copy(this.baseDir).multiplyScalar(def.rocketSpeed || 42);
      r.life = 4.2;
      r.trailTimer = 0;
      r.onExplode = onExplosion;
      r.mesh.position.copy(r.pos);
      r.mesh.lookAt(r.pos.x + r.vel.x, r.pos.y + r.vel.y, r.pos.z + r.vel.z);
      r.mesh.visible = true;
      if (onCrime) onCrime(25, 'kill');
      return def;
    }

    // ==================== 2. FLAMETHROWER VOLUMETRIC STREAM ====================
    if (def.projectileType === 'flame') {
      for (let f = 0; f < 3; f++) {
        const spd = 16 + Math.random() * 5;
        this.spawnMuzzleParticle({
          x: this.muzzlePos.x,
          y: this.muzzlePos.y,
          z: this.muzzlePos.z,
          vx: this.baseDir.x * spd + (Math.random() - 0.5) * 2.4,
          vy: this.baseDir.y * spd + (Math.random() - 0.5) * 1.6 + 0.6,
          vz: this.baseDir.z * spd + (Math.random() - 0.5) * 2.4,
          colorHex: f === 0 ? 0xffef5c : f === 1 ? 0xff7b00 : 0xff2e00,
          life: 0.62 + Math.random() * 0.24,
          startScale: 0.65,
          endScale: 3.1,
          gravity: -2.4, // Fire rises!
          drag: 0.35,
          jet: true, isFlameDmg: f === 0,
          damage: def.damage,
        });
      }
      if (onCrime) onCrime(6, 'minor');
      return def;
    }

    // ==================== 3. HITSCAN & .50 SNIPER VAPOR RAIL ====================
    const spreadMult = blindFire ? 2.8 : player.isCrouching || player.isPeeking ? 0.55 : 1.0;
    const isSniper = def.projectileType === 'sniper';
    let shotCrimeSev = 0;
    let shotCrimeType = 'minor';
    const remoteHits = new Map();

    for (let p = 0; p < def.pellets; p++) {
      this.rayDir.copy(this.baseDir);
      this.rayDir.x += (Math.random() - 0.5) * def.spread * spreadMult * 2;
      this.rayDir.y += (Math.random() - 0.5) * def.spread * spreadMult * 2;
      this.rayDir.z += (Math.random() - 0.5) * def.spread * spreadMult * 2;
      this.rayDir.normalize();

      const coverHit = CoverSystem.raycastCover(this.rayOrigin, this.rayDir, def.range, chunkManager, carMeshes);
      let hitDist = coverHit.dist;
      let hitType = coverHit.hit ? 'surface' : 'none';
      let hitZone = 'torso';
      let hitNpc = null;
      let hitOfficerUnit = null;

      let hitCorpseNpc = null;
      for (let i = 0; i < npcManager.npcs.length; i++) {
        const npc = npcManager.npcs[i];
        if (npc.corpse && npcManager.rayTestCorpse) {
          const cr = npcManager.rayTestCorpse(this.rayOrigin, this.rayDir, hitDist, npc);
          if (cr) { hitDist = cr.dist; hitZone = cr.zone; hitCorpseNpc = npc; hitNpc = null; hitOfficerUnit = null; hitType = 'corpse'; }
          continue;
        }
        if ((!npc.mesh.visible && !npc.liveRagdoll) || npc.state === 'respawning' || npc.state === 'dying' || npc.state === 'finisher_locked') continue;
        const isOnGround = npc.state === 'downed' || npc.state === 'knockdown';
        const res = this.rayTestCharacter(
          this.rayOrigin, this.rayDir, hitDist,
          npc.mesh.position, npc.mesh.rotation.y, isOnGround
        );
        if (res) {
          hitDist = res.dist;
          hitZone = res.zone;
          hitNpc = npc;
          hitOfficerUnit = null;
          hitCorpseNpc = null;
          hitType = 'npc';
        }
      }

      if (policeManager) {
        const officers = policeManager.getShootableOfficers();
        for (let i = 0; i < officers.length; i++) {
          const unit = officers[i];
          const isOnGround = unit.officerState === 'downed' || unit.officerState === 'knockdown';
          const res = this.rayTestCharacter(
            this.rayOrigin, this.rayDir, hitDist,
            unit.officer.position, unit.officer.rotation.y, isOnGround
          );
          if (res) {
            hitDist = res.dist;
            hitZone = res.zone;
            hitOfficerUnit = unit;
            hitNpc = null;
            hitType = 'cop';
          }
        }
      }

      // police / gang / crime-scene / bike-rider bodies lying on the ground are still shootable
      let hitDrivenR = null;
      if (npcManager.ragdollSystem && npcManager.ragdollSystem.rayTestDriven) {
        const dr = npcManager.ragdollSystem.rayTestDriven(this.rayOrigin, this.rayDir, hitDist);
        if (dr) {
          hitDist = dr.dist; hitZone = dr.zone; hitDrivenR = dr.r;
          hitNpc = null; hitOfficerUnit = null; hitCorpseNpc = null; hitType = 'driven';
        }
      }

      let hitExtra = null;
      if (this.lifeTargets) {
        const list = this.lifeTargets();
        for (let i = 0; i < list.length; i++) {
          const res = this.rayTestExtra(this.rayOrigin, this.rayDir, hitDist, list[i]);
          if (res) {
            hitDist = res.dist;
            hitZone = res.zone;
            hitExtra = list[i];
            hitNpc = null;
            hitOfficerUnit = null;
            hitType = 'extra';
          }
        }
      }

      let hitRemote = null;
      if (this.remoteTargets) {
        const rl = this.remoteTargets();
        for (let i = 0; i < rl.length; i++) {
          const res = this.rayTestCharacter(this.rayOrigin, this.rayDir, hitDist, rl[i].pos, rl[i].ry, false);
          if (res) {
            hitDist = res.dist;
            hitZone = res.zone;
            hitRemote = rl[i];
            hitNpc = null;
            hitOfficerUnit = null;
            hitType = 'remote';
          }
        }
      }

      this.hitPoint.copy(this.rayOrigin).addScaledVector(this.rayDir, hitDist);
      this.bulletDir.subVectors(this.hitPoint, this.muzzlePos);
      const travelDist = this.bulletDir.length() || 1;
      this.bulletDir.divideScalar(travelDist);

      const bIdx = this.bullets.findIndex((item) => !item.active);
      const slot = bIdx !== -1 ? bIdx : 0;
      const b = this.bullets[slot];
      b.active = true;

      if (isSniper) {
        // Persistent glowing .50 BMG supersonic vapor beam!
        b.pos.copy(this.muzzlePos).addScaledVector(this.bulletDir, travelDist * 0.5);
        b.vel.set(0, 0, 0);
        b.maxLife = 0.42;
        b.life = 0.42;
        b.scaleX = 0.85;
        b.scaleZ = travelDist / 1.35;
        this.color.setHex(def.tracerColor || 0xe0f2fe);
      } else {
        b.pos.copy(this.muzzlePos);
        b.vel.copy(this.bulletDir).multiplyScalar(170);
        b.maxLife = Math.min(travelDist / 170, 0.7);
        b.life = b.maxLife;
        b.scaleX = def.id === 'shotgun' ? 0.75 : 1.0;
        b.scaleZ = def.id === 'shotgun' ? 0.65 : 1.0;
        this.color.setHex(def.tracerColor || (def.id === 'smg' ? 0xfde047 : 0xffee66));
      }
      this.bulletMesh.setColorAt(slot, this.color);
      if (this.bulletMesh.instanceColor) this.bulletMesh.instanceColor.needsUpdate = true;

      this.dummy.position.copy(this.muzzlePos);
      this.dummy.lookAt(this.hitPoint);
      b.quat.copy(this.dummy.quaternion);

      const zoneMult = hitZone === 'head' ? 3.2 : (hitZone === 'torso' ? 1.0 : 0.75);
      const finalDamage = def.damage * zoneMult;
      const knockback = def.knockback || 10;
      const goreOpts = { sourceType: def.goreSource || player.activeWeapon, byPlayer: true };

      if (hitType === 'npc' && hitNpc) {
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, isSniper || hitZone === 'head' ? 18 : 9);
        const wasAlive = hitNpc.hp > 0;
        BloodFX.woundAt(hitNpc.rig, this.hitPoint, this.rayDir, finalDamage, isSniper ? 'sniper' : goreOpts.sourceType);
        hitNpc._woundHandled = true;
        npcManager.markPlayerHit(hitNpc);
        npcManager.damageNPC(
          hitNpc, finalDamage, this.rayDir, knockback, pickupManager, hitZone, null, isSniper ? 0.02 : 0.2, false, goreOpts
        );
        const killed = wasAlive && hitNpc.hp <= 0;
        shotCrimeSev = Math.max(shotCrimeSev, killed ? 28 : 12);
        if (killed && shotCrimeType !== 'cop') shotCrimeType = 'kill';
      } else if (hitType === 'corpse' && hitCorpseNpc) {
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, 10);
        BloodFX.woundAt(hitCorpseNpc.rig, this.hitPoint, this.rayDir, finalDamage, isSniper ? 'sniper' : goreOpts.sourceType);
        npcManager.hitCorpse(hitCorpseNpc, this.rayDir, knockback, hitZone, goreOpts, finalDamage);
      } else if (hitType === 'driven' && hitDrivenR) {
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, 10);
        BloodFX.woundAt(hitDrivenR.drive?.rig, this.hitPoint, this.rayDir, finalDamage, isSniper ? 'sniper' : goreOpts.sourceType);
        npcManager.ragdollSystem.hitDriven(hitDrivenR, this.rayDir, knockback, hitZone, goreOpts, finalDamage);
      } else if (hitType === 'cop' && hitOfficerUnit) {
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, isSniper || hitZone === 'head' ? 18 : 10);
        const wasAlive = hitOfficerUnit.hp > 0;
        BloodFX.woundAt(hitOfficerUnit.rig, this.hitPoint, this.rayDir, finalDamage, isSniper ? 'sniper' : goreOpts.sourceType);
        policeManager.damageOfficer(
          hitOfficerUnit, finalDamage, this.rayDir, knockback, pickupManager, hitZone, null, isSniper ? 0.02 : 0.2, goreOpts
        );
        const killed = wasAlive && hitOfficerUnit.hp <= 0;
        shotCrimeSev = Math.max(shotCrimeSev, killed ? 55 : 22);
        shotCrimeType = 'cop';
      } else if (hitType === 'extra' && hitExtra) {
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, hitExtra.kind === 'monster' ? 6 : (hitZone === 'head' ? 16 : 9));
        hitExtra.onHit(finalDamage, this.rayDir, hitZone);
        shotCrimeSev = Math.max(shotCrimeSev, hitExtra.kind === 'human' ? 10 : 0);
      } else if (hitType === 'remote' && hitRemote) {
        // another real player: show blood now, the SERVER decides the damage from the reported hit
        this.spawnBlood(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, this.rayDir, isSniper || hitZone === 'head' ? 16 : 8);
        let e = remoteHits.get(hitRemote.sid);
        if (!e) { e = { n: 0, zones: {} }; remoteHits.set(hitRemote.sid, e); }
        e.n++;
        e.zones[hitZone] = (e.zones[hitZone] || 0) + 1;
        shotCrimeSev = Math.max(shotCrimeSev, 8);
      } else if (hitType === 'surface') {
        let holeKind = coverHit.type === 'building' ? 'concrete' : coverHit.type === 'ground' ? 'ground' : 'metal';
        let holeNormal = coverHit.normal;
        let glassHit = false;
        if (coverHit.type === 'car' && coverHit.hitCar) {
          // the car's hit box is bigger than the car: find where the bullet really meets the bodywork / glass
          const ex = this.exactCarHit(coverHit.hitCar, this.rayOrigin, this.rayDir, hitDist + 12); // the windscreen is well behind the bumper where the box begins
          if (ex) { this.hitPoint.copy(ex.point); holeNormal = ex.normal; glassHit = ex.glass; holeKind = ex.glass ? 'glass' : 'metal'; }
          else holeNormal = null; // passed through the empty corner of the box: no mark floating in the air
        }
        this.onSurfaceHit?.(this.hitPoint, isSniper);
        this.spawnBurst(this.hitPoint.x, this.hitPoint.y, this.hitPoint.z, isSniper ? 14 : (p === 0 ? 8 : 3));
        if (holeNormal && this.onBulletHole) this.onBulletHole(this.hitPoint, holeNormal, holeKind, coverHit.type === 'car' ? coverHit.hitCar : null, this.rayDir);
        if (coverHit.type === 'car' && coverHit.hitCar && onCarHit) {
          onCarHit(coverHit.hitCar, def.damage * (isSniper ? 0.75 : 0.45), this.hitPoint, glassHit, this.rayDir, holeNormal);
        }
      }
    }

    if (remoteHits.size && this.onRemoteHit) {
      for (const [sid, e] of remoteHits) {
        let zone = 'legs', best = 0;
        for (const z in e.zones) if (e.zones[z] > best) { best = e.zones[z]; zone = z; }
        this.onRemoteHit(sid, player.activeWeapon, zone, e.n);
      }
    }
    if (onCrime) onCrime(shotCrimeSev > 0 ? shotCrimeSev : 3, shotCrimeType);
    return def;
  }

  // real ray vs the car's own meshes (the cover test only uses a box): { point, normal, glass } in world space, or null
  exactCarHit(car, origin, dir, maxDist) {
    const real = vehicleOf(car);
    if (real) return real.hit(origin, dir, maxDist);
    if (!this._rc) { this._rc = new THREE.Raycaster(); this._nm = new THREE.Matrix3(); }
    const rc = this._rc;
    rc.set(origin, dir); rc.near = 0.02; rc.far = maxDist;
    car.updateWorldMatrix(true, true);
    const hits = rc.intersectObject(car, true);
    const glass = car.userData && car.userData.glassMesh;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i], o = h.object;
      if (!o.isMesh || !o.visible || o.isInstancedMesh) continue;
      if (o.userData && o.userData.isBulletHole) continue;
      if (o.material && o.material.opacity !== undefined && o.material.opacity < 0.05) continue;
      const n = h.face ? h.face.normal.clone().transformDirection(o.matrixWorld) : dir.clone().negate();
      if (n.dot(dir) > 0) n.negate();
      let isGlass = false;
      if (glass) for (let p = o; p; p = p.parent) { if (p === glass) { isGlass = true; break; } if (p === car) break; }
      return { point: h.point.clone(), normal: n, glass: isGlass };
    }
    return null;
  }

  updateParticles(list, mesh, delta, gravity) {
    let dirty = false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (!s.active) continue;
      dirty = true;

      s.life -= delta;
      if (s.life <= 0) {
        s.active = false;
        this.hideInstance(mesh, i);
        continue;
      }

      s.vel.y -= gravity * delta;
      s.pos.addScaledVector(s.vel, delta);
      const floorY = groundAt(s.pos) + 0.04;
      if (s.pos.y < floorY) {
        s.pos.y = floorY;
        s.vel.y *= -0.25;
        s.vel.x *= 0.6;
        s.vel.z *= 0.6;
      }

      const scale = s.life / s.maxLife, sp = s.vel.length();
      this.dummy.position.copy(s.pos);
      this.dummy.quaternion.setFromUnitVectors(this._fwd || (this._fwd = new THREE.Vector3(0, 0, 1)), this._sv = (this._sv || new THREE.Vector3()).copy(s.vel).divideScalar(sp || 1));
      this.dummy.scale.set(0.4 + 0.6 * scale, 0.4 + 0.6 * scale, Math.max(0.03, Math.min(0.5, sp * 0.035)) * scale);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
    drawLive(mesh, list);
  }

  update(
    delta,
    {
      npcManager = null,
      policeManager = null,
      chunkManager = null,
      carMeshes = null,
      pickupManager = null,
      onCarHit = null,
      onExplosion = null,
    } = {}
  ) {
    // 1. Update Bullet & Sniper Vapor Trails
    let bulletsDirty = false;
    for (let i = 0; i < this.maxBullets; i++) {
      const b = this.bullets[i];
      if (!b.active) continue;
      bulletsDirty = true;

      b.life -= delta;
      if (b.life <= 0) {
        b.active = false;
        this.hideInstance(this.bulletMesh, i);
        continue;
      }

      b.pos.addScaledVector(b.vel, delta);
      const fade = b.vel.lengthSq() < 0.01 ? Math.max(0.05, b.life / b.maxLife) : 1.0;
      this.dummy.position.copy(b.pos);
      this.dummy.quaternion.copy(b.quat);
      this.dummy.scale.set(b.scaleX * fade, b.scaleX * fade, b.scaleZ);
      this.dummy.updateMatrix();
      this.bulletMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (bulletsDirty) this.bulletMesh.instanceMatrix.needsUpdate = true;
    drawLive(this.bulletMesh, this.bullets);

    // 2. Update Live RPG-7 Rockets
    for (let i = 0; i < this.rockets.length; i++) {
      const r = this.rockets[i];
      if (!r.active) continue;

      r.life -= delta;
      this.prevPos.copy(r.pos);
      r.vel.y -= 2.4 * delta; // Realistic rocket arc drop
      r.pos.addScaledVector(r.vel, delta);
      r.mesh.position.copy(r.pos);
      r.mesh.lookAt(r.pos.x + r.vel.x, r.pos.y + r.vel.y, r.pos.z + r.vel.z);

      // Smoke & Flame Exhaust Trail
      r.trailTimer -= delta;
      if (r.trailTimer <= 0) {
        r.trailTimer = 0.022;
        this.spawnMuzzleParticle({
          x: r.pos.x, y: r.pos.y, z: r.pos.z,
          vx: (Math.random() - 0.5) * 1.4, vy: 0.8, vz: (Math.random() - 0.5) * 1.4,
          colorHex: Math.random() > 0.4 ? 0x94a3b8 : 0xff7b00,
          life: 0.48, startScale: 0.55, endScale: 2.3, gravity: -1.5, drag: 0.2,
        });
      }

      let hit = r.life <= 0 || r.pos.y <= groundAt(r.pos) + 0.15;
      if (!hit && chunkManager && carMeshes) {
        const blk = CoverSystem.segmentBlocked(this.prevPos, r.pos, chunkManager, carMeshes);
        if (blk) {
          r.pos.copy(blk.point);
          hit = true;
        }
      }
      if (!hit && npcManager) {
        for (let n = 0; n < npcManager.npcs.length; n++) {
          const npc = npcManager.npcs[n];
          if (!npc.mesh.visible || npc.state === 'respawning') continue;
          const dx = npc.mesh.position.x - r.pos.x;
          const dz = npc.mesh.position.z - r.pos.z;
          const dy = npc.mesh.position.y + 1.0 - r.pos.y;
          if (dx * dx + dy * dy + dz * dz < 1.35) { hit = true; break; }
        }
      }

      if (hit) {
        r.active = false;
        r.mesh.visible = false;
        const cb = r.onExplode || onExplosion;
        if (cb) cb(r.pos.clone(), true); // true = rocket shockwave flips nearby cars!
      }
    }

    // 3. Update Multi-Effect Muzzle & Flamethrower Particles
    let mDirty = false;
    for (let i = 0; i < this.maxMuzzleParts; i++) {
      const p = this.muzzleParts[i];
      if (!p.active) continue;
      mDirty = true;

      p.life -= delta;
      if (p.life <= 0) {
        p.active = false;
        this.hideInstance(this.muzzlePartMesh, i);
        continue;
      }

      p.vel.y -= p.gravity * delta;
      const damp = Math.pow(p.drag, delta);
      p.vel.x *= damp;
      p.vel.z *= damp;
      p.pos.addScaledVector(p.vel, delta);

      const floorY = groundAt(p.pos) + 0.05;
      if (p.pos.y < floorY) {
        p.pos.y = floorY;
        p.vel.y *= -0.3;
        p.vel.x *= 0.55;
        p.vel.z *= 0.55;
      }

      // Flamethrower Fireball Collision & Ignition!
      if (p.isFlameDmg && this.remoteTargets && this.onRemoteHit) {
        // real players in the flames: report at most ~8 times a second per target, the server decides the damage
        const rl = this.remoteTargets();
        const now = performance.now();
        for (let r = 0; r < rl.length; r++) {
          const t = rl[r];
          const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, dy = t.pos.y + 1 - p.pos.y;
          if (dx * dx + dz * dz < 1.45 && Math.abs(dy) < 1.6) {
            this._flameAt = this._flameAt || new Map();
            if (now - (this._flameAt.get(t.sid) || 0) > 120) {
              this._flameAt.set(t.sid, now);
              this.onRemoteHit(t.sid, 'flamethrower', 'torso', 1);
            }
            p.isFlameDmg = false;
            break;
          }
        }
      }
      if (p.isFlameDmg) {
        if (npcManager) {
          for (let n = 0; n < npcManager.npcs.length; n++) {
            const npc = npcManager.npcs[n];
            if ((!npc.mesh.visible && !npc.liveRagdoll) || npc.state === 'respawning' || npc.state === 'dying') continue;
            const dx = npc.mesh.position.x - p.pos.x;
            const dz = npc.mesh.position.z - p.pos.z;
            if (dx * dx + dz * dz < 1.45) {
              npcManager.damageNPC(npc, p.damage, { x: p.vel.x * 0.05, z: p.vel.z * 0.05 }, 3, pickupManager, 'torso', null, 0.2, false, { sourceType: 'fire' });
              this.igniteTarget('npc', npc, 4.5);
              if (npc.state === 'walk' || npc.state === 'aggro') npc.state = 'flee';
              p.isFlameDmg = false;
              break;
            }
          }
        }
        if (p.isFlameDmg && policeManager) {
          const officers = policeManager.getShootableOfficers();
          for (let c = 0; c < officers.length; c++) {
            const u = officers[c];
            const dx = u.officer.position.x - p.pos.x;
            const dz = u.officer.position.z - p.pos.z;
            if (dx * dx + dz * dz < 1.45) {
              policeManager.damageOfficer(u, p.damage, { x: p.vel.x * 0.05, z: p.vel.z * 0.05 }, 3, pickupManager, 'torso', null, 0.2, { sourceType: 'fire' });
              this.igniteTarget('cop', u, 4.5);
              p.isFlameDmg = false;
              break;
            }
          }
        }
        if (p.isFlameDmg && carMeshes && onCarHit) {
          for (let c = 0; c < carMeshes.length; c++) {
            const cm = carMeshes[c];
            const dx = cm.position.x - p.pos.x;
            const dz = cm.position.z - p.pos.z;
            if (dx * dx + dz * dz < 5.2) {
              onCarHit(cm, p.damage * 1.4);
              p.isFlameDmg = false;
              break;
            }
          }
        }
      }

      const prog = 1 - p.life / p.maxLife;
      const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, prog) * (p.gravity > 10 || prog < 0.85 ? 1 : (1 - prog) / 0.15);
      this.partP.setX(i, prog);
      this.partP.setY(i, this.partP.getY(i) + p.spin * delta);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.01, sc));
      this.dummy.updateMatrix();
      this.muzzlePartMesh.setMatrixAt(i, this.dummy.matrix);
    }
    drawLive(this.muzzlePartMesh, this.muzzleParts);
    if (mDirty) { this.muzzlePartMesh.instanceMatrix.needsUpdate = true; this.partP.needsUpdate = true; }

    // 3b. Smoke wisps
    let sDirty = false;
    for (let i = 0; i < this.maxSmoke; i++) {
      const p = this.smokes[i];
      if (!p.active) continue;
      sDirty = true;
      p.life -= delta;
      if (p.life <= 0) {
        p.active = false;
        this.smokeAlpha.setX(i, 0);
        this.hideInstance(this.smokeMesh, i);
        continue;
      }
      const damp = Math.pow(p.drag, delta);
      p.vel.multiplyScalar(damp);
      p.vel.y += p.rise * delta;
      p.pos.addScaledVector(p.vel, delta);
      const prog = 1 - p.life / p.maxLife;
      const ease = 1 - (1 - prog) * (1 - prog);
      const sc = p.s0 + (p.s1 - p.s0) * ease;
      const fade = Math.min(1, prog / 0.12) * Math.pow(1 - prog, 1.4);
      this.smokeAlpha.setX(i, p.a0 * fade);
      this.smokeRot.setX(i, p.rot + p.spin * prog);
      this.dummy.position.copy(p.pos);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(sc);
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);
    }
    drawLive(this.smokeMesh, this.smokes);
    if (sDirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      this.smokeAlpha.needsUpdate = true;
      this.smokeRot.needsUpdate = true;
    }

    // 4. Burn DoT & Flame Particles on Ignited NPCs / Cops
    if (this.burningTargets.size > 0) {
      for (const [ref, entry] of this.burningTargets.entries()) {
        entry.timer -= delta;
        entry.tick -= delta;

        const isNpc = entry.kind === 'npc';
        const dead = isNpc
          ? (ref.hp <= 0 || ref.state === 'respawning')
          : (ref.hp <= 0 || ref.officerState === 'dead' || ref.officerState === 'in_car');

        if (dead || entry.timer <= 0) {
          this.burningTargets.delete(ref);
          continue;
        }

        const pos = isNpc ? ref.mesh.position : ref.officer.position;
        if (Math.random() < delta * 18) {
          this.spawnMuzzleParticle({
            x: pos.x + (Math.random() - 0.5) * 0.45,
            y: pos.y + 0.7 + Math.random() * 0.8,
            z: pos.z + (Math.random() - 0.5) * 0.45,
            vx: (Math.random() - 0.5) * 0.8,
            vy: 2.8 + Math.random() * 1.5,
            vz: (Math.random() - 0.5) * 0.8,
            colorHex: Math.random() > 0.45 ? 0xff6b00 : 0xffe066,
            life: 0.34, startScale: 0.45, endScale: 1.15, gravity: -2.0, drag: 0.5,
          });
        }

        if (entry.tick <= 0) {
          entry.tick = 0.35;
          if (isNpc && npcManager) {
            npcManager.damageNPC(ref, 10, { x: 0, z: 0 }, 1.5, pickupManager, 'torso', null, 0.1, false, { sourceType: 'fire' });
          } else if (!isNpc && policeManager) {
            policeManager.damageOfficer(ref, 10, { x: 0, z: 0 }, 1.5, pickupManager, 'torso', null, 0.1, { sourceType: 'fire' });
          }
        }
      }
    }

    this.updateParticles(this.sparks, this.sparkMesh, delta, 26);
    // Directional Velocity-Stretched Blood Spray Update
    let bloodDirty = false;
    for (let i = 0; i < this.maxBlood; i++) {
      const b = this.bloods[i];
      if (!b.active) continue;
      bloodDirty = true;
      b.life -= delta;
      if (b.life <= 0) {
        b.active = false;
        this.hideInstance(this.bloodMesh, i);
        continue;
      }

      b.vel.y -= 17 * delta;
      b.pos.addScaledVector(b.vel, delta);
      const floorY = groundAt(b.pos) + 0.03;
      if (b.pos.y < floorY) {
        b.pos.y = floorY;
        b.vel.multiplyScalar(0.2);
      }

      const spd = b.vel.length();
      const fade = b.life / b.maxLife;
      const sc = b.baseScale * fade;
      this.dummy.position.copy(b.pos);
      if (spd > 0.2) {
        this.dummy.lookAt(b.pos.x + b.vel.x, b.pos.y + b.vel.y, b.pos.z + b.vel.z);
      }
      this.dummy.scale.set(sc * 0.85, sc * 0.85, sc * Math.min(2.6, 0.6 + spd * 0.24));
      this.dummy.updateMatrix();
      this.bloodMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (bloodDirty) this.bloodMesh.instanceMatrix.needsUpdate = true;
    drawLive(this.bloodMesh, this.bloods);
  }

  destroy() {
    this.scene.remove(this.bulletMesh, this.sparkMesh, this.bloodMesh, this.muzzlePartMesh, this.smokeMesh);
    this.smokeMesh.geometry.dispose();
    this.smokeMesh.material.dispose();
    this.rockets.forEach((r) => this.scene.remove(r.mesh));
    this.rockets[0]?.mesh.geometry.dispose();
    this.rockets[0]?.mesh.material.dispose();
    this.bulletMesh.geometry.dispose();
    this.bulletMesh.material.dispose();
    this.sparkMesh.geometry.dispose();
    this.sparkMesh.material.dispose();
    this.bloodMesh.geometry.dispose();
    this.bloodMesh.material.dispose();
    this.muzzlePartMesh.geometry.dispose();
    this.muzzlePartMesh.material.dispose();
    this.burningTargets.clear();
  }
}