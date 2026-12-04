import * as THREE from 'three';

const GEAR_SHIFTER_POS = {
  R: [-0.075, -0.075],
  N: [0.0, 0.0],
  1: [-0.075, 0.075],
  2: [-0.075, -0.075],
  3: [0.0, 0.075],
  4: [0.0, -0.075],
  5: [0.075, 0.075],
};

export class CockpitInterior {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;

    this.dashTimer = 0;
    this.blinkerPhase = 0;
    this.shifterX = 0;
    this.shifterZ = 0;
    this.wheelAngle = 0;

    this.buildDashboardCanvas();
    this.buildGeometry();
  }

  buildDashboardCanvas() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 192;
    this.ctx = this.canvas.getContext('2d');
    this.dashTex = new THREE.CanvasTexture(this.canvas);
    this.dashTex.colorSpace = THREE.SRGBColorSpace;
    this.redrawDashboard({
      speedKmh: 0,
      rpm: 850,
      gear: '1',
      manualMode: false,
      hpRatio: 1,
      steer: 0,
      headlightsOn: false,
      isAir: false,
    });
  }

  buildGeometry() {
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x14171e,
      roughness: 0.80,
      metalness: 0.10,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x252b36,
      roughness: 0.45,
      metalness: 0.40,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      roughness: 0.18,
      metalness: 0.92,
    });
    const accentRed = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.35,
      metalness: 0.30,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xe6b48a,
      flatShading: true,
      roughness: 0.68,
    });
    const knuckleMat = new THREE.MeshStandardMaterial({
      color: 0xd9a276,
      flatShading: true,
      roughness: 0.72,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: 0x1f7a8c,
      flatShading: true,
      roughness: 0.74,
    });
    const cuffMat = new THREE.MeshStandardMaterial({
      color: 0x155a68,
      flatShading: true,
      roughness: 0.80,
    });
    const watchMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      flatShading: true,
      roughness: 0.35,
      metalness: 0.70,
    });
    const sideMirrorMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbe4ff,
      roughness: 0.06,
      metalness: 0.96,
      clearcoat: 1.0,
    });

    // Dedicated FP Exterior Hood Paint Material
    this.hoodMat = new THREE.MeshPhysicalMaterial({
      color: 0xe63946,
      roughness: 0.22,
      metalness: 0.50,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });

    const addMesh = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = this.group) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      parent.add(m);
      return m;
    };

    const upVec = new THREE.Vector3(0, 1, 0);
    const addBeam = (ax, ay, az, bx, by, bz, width, depth, mat) => {
      const a = new THREE.Vector3(ax, ay, az);
      const b = new THREE.Vector3(bx, by, bz);
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      const m = new THREE.Mesh(new THREE.BoxGeometry(width, len, depth), mat);
      m.position.copy(a).addScaledVector(dir, 0.5);
      m.quaternion.setFromUnitVectors(upVec, dir.normalize());
      this.group.add(m);
      return m;
    };

    // 1. Sleek Exterior Painted Hood / Bonnet Visible Ahead Through Windshield
    this.fpHoodGroup = new THREE.Group();
    addMesh(new THREE.BoxGeometry(1.78, 0.12, 1.48), this.hoodMat, 0, 0.25, -1.62, 0.05, 0, 0, this.fpHoodGroup);
    addMesh(new THREE.BoxGeometry(0.14, 0.14, 1.44), this.hoodMat, -0.84, 0.27, -1.60, 0.05, 0, 0, this.fpHoodGroup);
    addMesh(new THREE.BoxGeometry(0.14, 0.14, 1.44), this.hoodMat, 0.84, 0.27, -1.60, 0.05, 0, 0, this.fpHoodGroup);
    this.group.add(this.fpHoodGroup);

    // 2. Sealed Cabin Floor, Inner Door Sills & High Roof Liner
    addMesh(new THREE.BoxGeometry(1.88, 0.06, 1.80), leatherMat, 0, -0.06, -0.10);
    addMesh(new THREE.BoxGeometry(0.08, 0.44, 1.68), leatherMat, -0.92, 0.16, -0.06);
    addMesh(new THREE.BoxGeometry(0.08, 0.44, 1.68), leatherMat, 0.92, 0.16, -0.06);
    addMesh(new THREE.BoxGeometry(1.74, 0.05, 1.42), leatherMat, 0, 1.07, 0.24);

    // 3. Low-Profile Sculpted Dashboard Deck & Center Console
    addMesh(new THREE.BoxGeometry(1.84, 0.24, 0.48), leatherMat, 0, 0.27, -0.72);
    addMesh(new THREE.BoxGeometry(1.80, 0.020, 0.024), accentRed, 0, 0.37, -0.475);
    addMesh(new THREE.BoxGeometry(0.42, 0.30, 0.72), leatherMat, 0.08, 0.10, -0.34);

    // Center Infotainment Screen
    addMesh(new THREE.BoxGeometry(0.32, 0.16, 0.03), trimMat, 0.16, 0.37, -0.52, -0.18);
    addMesh(
      new THREE.PlaneGeometry(0.28, 0.125),
      new THREE.MeshBasicMaterial({ color: 0x0c4a6e }),
      0.16, 0.37, -0.502, -0.18
    );

    // 4. Right-Side Angled Speedometer, RPM & Gear Cluster (Cleanly Above Gear Stick!)
    this.dashMat = new THREE.MeshBasicMaterial({
      map: this.dashTex,
      toneMapped: false,
    });

    const clusterGroup = new THREE.Group();
    clusterGroup.position.set(0.18, 0.465, -0.56);
    clusterGroup.rotation.set(-0.14, -0.32, 0); // Slight ergonomic tilt toward driver!
    this.group.add(clusterGroup);

    addMesh(new THREE.BoxGeometry(0.54, 0.19, 0.036), trimMat, 0, 0, -0.020, 0, 0, 0, clusterGroup);
    addMesh(new THREE.BoxGeometry(0.56, 0.022, 0.13), leatherMat, 0, 0.102, -0.042, 0.10, 0, 0, clusterGroup);
    addMesh(new THREE.PlaneGeometry(0.50, 0.168), this.dashMat, 0, 0, 0.002, 0, 0, 0, clusterGroup);

    // 5. Slim Windshield A-Pillars & Upper Header
    addBeam(-0.89, 0.34, -0.84, -0.81, 1.05, -0.45, 0.06, 0.075, leatherMat);
    addBeam(0.89, 0.34, -0.84, 0.81, 1.05, -0.45, 0.06, 0.075, leatherMat);
    addMesh(new THREE.BoxGeometry(1.68, 0.055, 0.11), leatherMat, 0, 1.05, -0.45);

    // 6. Live Rearview Mirror
    const mirrorHousing = new THREE.Group();
    mirrorHousing.position.set(0.06, 0.935, -0.49);
    mirrorHousing.rotation.y = -0.14;
    addMesh(new THREE.BoxGeometry(0.030, 0.10, 0.030), trimMat, 0, 0.075, -0.01, 0, 0, 0, mirrorHousing);
    addMesh(new THREE.BoxGeometry(0.38, 0.11, 0.026), leatherMat, 0, 0, -0.012, 0, 0, 0, mirrorHousing);

    this.rearMirrorMat = new THREE.MeshBasicMaterial({
      color: 0xdbeafe,
      side: THREE.DoubleSide,
    });
    this.rearMirrorMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.35, 0.090), this.rearMirrorMat);
    this.rearMirrorMesh.position.set(0, 0, 0.005);
    this.rearMirrorMesh.scale.x = -1;
    mirrorHousing.add(this.rearMirrorMesh);
    this.group.add(mirrorHousing);

    // 7. Left & Right Side Wing Mirrors
    const buildSideMirror = (sideSign) => {
      const g = new THREE.Group();
      g.position.set(sideSign * 1.02, 0.45, -0.58);
      addMesh(new THREE.BoxGeometry(0.16, 0.045, 0.055), leatherMat, -sideSign * 0.07, -0.02, 0, 0, 0, 0, g);
      addMesh(new THREE.BoxGeometry(0.22, 0.125, 0.045), leatherMat, sideSign * 0.04, 0.02, -0.02, 0, -sideSign * 0.25, 0, g);
      addMesh(new THREE.PlaneGeometry(0.19, 0.10), sideMirrorMat, sideSign * 0.04, 0.02, 0.006, 0, -sideSign * 0.25, 0, g);
      this.group.add(g);
    };
    buildSideMirror(-1);
    buildSideMirror(1);

    // 8. Animated Steering Wheel + Sculpted Low-Poly Driver Hands
    this.wheelMount = new THREE.Group();
    this.wheelMount.position.set(-0.34, 0.365, -0.36);
    this.wheelMount.rotation.x = 0.28;
    this.group.add(this.wheelMount);

    addMesh(new THREE.CylinderGeometry(0.036, 0.044, 0.26, 10), trimMat, 0, 0, -0.15, Math.PI / 2, 0, 0, this.wheelMount);

    this.wheelSpin = new THREE.Group();
    this.wheelMount.add(this.wheelSpin);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.018, 10, 28), leatherMat);
    const topMarker = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.036, 0.038), accentRed);
    topMarker.position.set(0, 0.135, 0);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.036, 14), trimMat);
    hub.rotation.x = Math.PI / 2;
    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.040, 10), accentRed);
    emblem.rotation.x = Math.PI / 2;

    const spokeL = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.016), chromeMat);
    spokeL.position.set(-0.075, -0.008, -0.004);
    const spokeR = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.022, 0.016), chromeMat);
    spokeR.position.set(0.075, -0.008, -0.004);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.10, 0.016), chromeMat);
    spokeB.position.set(0, -0.075, -0.004);

    const buildSteeringHand = (sideSign) => {
      const hg = new THREE.Group();
      hg.position.set(sideSign * 0.136, 0.010, 0.012);
      hg.rotation.z = -sideSign * 0.14;

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.068, 0.044), skinMat);
      palm.position.set(sideSign * 0.010, 0, 0.008);
      hg.add(palm);

      for (let f = 0; f < 4; f++) {
        const fy = 0.024 - f * 0.016;
        const fingerLen = f === 1 || f === 2 ? 0.044 : 0.038;
        const knuckle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.013, fingerLen), knuckleMat);
        knuckle.position.set(-sideSign * 0.006, fy, -0.016);
        knuckle.rotation.y = sideSign * 0.22;
        const tip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.024), skinMat);
        tip.position.set(-sideSign * 0.018, fy, -0.030);
        tip.rotation.y = sideSign * 0.85;
        hg.add(knuckle, tip);
      }

      const thumb = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.040, 0.018), skinMat);
      thumb.position.set(-sideSign * 0.014, 0.034, 0.008);
      thumb.rotation.set(-0.25, 0, sideSign * 0.42);
      hg.add(thumb);

      const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.024, 0.055, 6), skinMat);
      wrist.position.set(sideSign * 0.016, -0.012, 0.048);
      wrist.rotation.set(Math.PI / 2 - 0.15, 0, -sideSign * 0.18);
      hg.add(wrist);

      if (sideSign === -1) {
        const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.020, 8), watchMat);
        watch.position.set(sideSign * 0.017, -0.014, 0.056);
        watch.rotation.set(Math.PI / 2 - 0.15, 0, -sideSign * 0.18);
        hg.add(watch);
      }

      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.031, 0.042, 6), cuffMat);
      cuff.position.set(sideSign * 0.024, -0.022, 0.082);
      cuff.rotation.set(Math.PI / 2 - 0.16, 0, -sideSign * 0.22);
      hg.add(cuff);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.038, 0.22, 6), sleeveMat);
      forearm.position.set(sideSign * 0.052, -0.048, 0.185);
      forearm.rotation.set(Math.PI / 2 - 0.18, 0, -sideSign * 0.24);
      hg.add(forearm);

      return hg;
    };

    const leftDriverHand = buildSteeringHand(-1);
    const rightDriverHand = buildSteeringHand(1);
    this.wheelSpin.add(rim, topMarker, hub, emblem, spokeL, spokeR, spokeB, leftDriverHand, rightDriverHand);

    // 9. Animated H-Pattern 3D Gear Shifter
    const shifterBase = new THREE.Group();
    shifterBase.position.set(0.06, 0.25, -0.35);
    addMesh(new THREE.BoxGeometry(0.16, 0.02, 0.20), trimMat, 0, 0, 0, 0, 0, 0, shifterBase);
    addMesh(new THREE.ConeGeometry(0.055, 0.07, 8), leatherMat, 0, 0.035, 0, 0, 0, 0, shifterBase);

    this.shifterPivot = new THREE.Group();
    this.shifterPivot.position.set(0, 0.02, 0);
    addMesh(new THREE.CylinderGeometry(0.010, 0.012, 0.16, 8), chromeMat, 0, 0.085, 0, 0, 0, 0, this.shifterPivot);
    addMesh(new THREE.SphereGeometry(0.028, 10, 10), leatherMat, 0, 0.17, 0, 0, 0, 0, this.shifterPivot);
    addMesh(new THREE.CylinderGeometry(0.017, 0.017, 0.01, 10), accentRed, 0, 0.196, 0, 0, 0, 0, this.shifterPivot);
    shifterBase.add(this.shifterPivot);
    this.group.add(shifterBase);

    // 10. Animated Gas & Brake Pedals
    this.brakePedal = addMesh(new THREE.BoxGeometry(0.08, 0.07, 0.02), chromeMat, -0.40, 0.02, -0.74, -0.35);
    this.gasPedal = addMesh(new THREE.BoxGeometry(0.055, 0.11, 0.02), chromeMat, -0.26, 0.02, -0.74, -0.35);
  }

  setPaintColor(colorHex, showHood = true) {
    this.hoodMat.color.setHex(colorHex ?? 0xe63946);
    this.fpHoodGroup.visible = showHood;
  }

  setMirrorTexture(tex) {
    if (this.rearMirrorMat.map === tex) return;
    this.rearMirrorMat.map = tex;
    this.rearMirrorMat.color.setHex(tex ? 0xffffff : 0xdbeafe);
    this.rearMirrorMat.needsUpdate = true;
  }

  redrawDashboard({ speedKmh, rpm, gear, manualMode, hpRatio, steer, headlightsOn, isAir }) {
    const ctx = this.ctx;
    const W = 512;
    const H = 192;

    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, W, 6);

    const drawDial = (cx, cy, r, ratio, label, valueText, redZoneStart = 0.8) => {
      const startA = Math.PI * 0.78;
      const endA = Math.PI * 2.22;
      const span = endA - startA;

      ctx.beginPath();
      ctx.arc(cx, cy, r, startA, endA);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 10;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r, startA + span * redZoneStart, endA);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 10;
      ctx.stroke();

      const clamped = Math.max(0, Math.min(1, ratio));
      ctx.beginPath();
      ctx.arc(cx, cy, r, startA, startA + span * clamped);
      ctx.strokeStyle = clamped > redZoneStart ? '#ef4444' : '#38bdf8';
      ctx.lineWidth = 10;
      ctx.stroke();

      const ang = startA + span * clamped;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(ang) * (r - 12), cy + Math.sin(ang) * (r - 12));
      ctx.strokeStyle = '#ff453a';
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, cx, cy + 32);
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(valueText, cx, cy + 54);
    };

    drawDial(98, 102, 66, rpm / 8000, 'RPM x1000', (rpm / 1000).toFixed(1), 0.8);
    drawDial(414, 102, 66, speedKmh / 220, 'KM/H', String(Math.round(speedKmh)), 0.85);

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(194, 18, 124, 156);
    ctx.strokeStyle = manualMode ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 2;
    ctx.strokeRect(194, 18, 124, 156);

    ctx.fillStyle = manualMode ? '#fbbf24' : '#38bdf8';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isAir ? 'FLIGHT' : manualMode ? 'MANUAL [M]' : 'AUTO [M]', 256, 38);

    ctx.fillStyle = gear === 'R' ? '#ef4444' : gear === 'N' ? '#94a3b8' : '#22c55e';
    ctx.font = 'bold 68px monospace';
    ctx.fillText(String(gear), 256, 106);

    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('[Q] DN   UP [E]', 256, 128);

    const hpW = Math.max(0, Math.min(1, hpRatio)) * 96;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(208, 144, 96, 12);
    ctx.fillStyle = hpRatio > 0.5 ? '#22c55e' : hpRatio > 0.25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(208, 144, hpW, 12);

    const blink = Math.sin(this.blinkerPhase * 8) > 0;
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = steer > 0.12 && blink ? '#22c55e' : '#1e293b';
    ctx.fillText('◀', 176, 36);
    ctx.fillStyle = steer < -0.12 && blink ? '#22c55e' : '#1e293b';
    ctx.fillText('▶', 336, 36);

    if (headlightsOn) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('LIGHTS', 256, 170);
    }

    this.dashTex.needsUpdate = true;
  }

  update(delta, state) {
    if (!this.group.visible) return;
    this.blinkerPhase += delta;

    const targetWheel = (state.steer || 0) * 6.2;
    this.wheelAngle = THREE.MathUtils.lerp(
      this.wheelAngle,
      targetWheel,
      1 - Math.exp(-14 * delta)
    );
    this.wheelSpin.rotation.z = this.wheelAngle;

    const targetPos = GEAR_SHIFTER_POS[state.gear] || GEAR_SHIFTER_POS.N;
    const sk = 1 - Math.exp(-16 * delta);
    this.shifterX = THREE.MathUtils.lerp(this.shifterX, targetPos[0], sk);
    this.shifterZ = THREE.MathUtils.lerp(this.shifterZ, targetPos[1], sk);
    this.shifterPivot.rotation.z = -this.shifterX * 2.6;
    this.shifterPivot.rotation.x = -this.shifterZ * 2.6;

    this.gasPedal.rotation.x = -0.35 - (state.gas ? 0.35 : 0);
    this.brakePedal.rotation.x = -0.35 - (state.brake ? 0.35 : 0);

    this.dashTimer -= delta;
    if (this.dashTimer <= 0) {
      this.dashTimer = 0.05;
      this.redrawDashboard(state);
    }
  }

  destroy() {
    this.dashTex.dispose();
    this.dashMat.dispose();
    this.rearMirrorMat.dispose();
    this.hoodMat.dispose();
  }
}