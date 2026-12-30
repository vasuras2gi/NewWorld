import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { BONE_LIST } from './AnimationClips';

export class StudioGizmo {
  constructor(scene, camera, domElement, playerRig, onPoseUpdate, onSelectChange) {
    this.scene = scene;
    this.camera = camera;
    this.domElement = domElement;
    this.rig = playerRig;
    this.onPoseUpdate = onPoseUpdate;
    this.onSelectChange = onSelectChange;

    this.active = false;
    this.kinematics = 'fk'; // 'fk' | 'ik'
    this.gizmoMode = 'rotate'; // 'rotate' | 'translate'
    this.axisLock = { x: true, y: true, z: true };
    this.pinFeet = true;
    this.lockedBones = new Set();
    this.selectedName = 'rightArm';

    this.isDraggingGizmo = false;
    this.isOrbiting = false;
    this.lastMouse = { x: 0, y: 0 };
    this.orbitYaw = 0.55;
    this.orbitPitch = 0.22;
    this.orbitDist = 3.1;

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.tempVec = new THREE.Vector3();
    this.tempMat = new THREE.Matrix4();
    this.tempEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    // Saved foot world positions when Pin Feet is enabled
    this.pinnedFeet = {
      lFoot: new THREE.Vector3(),
      rFoot: new THREE.Vector3(),
    };

    // Map each rig joint Object3D -> bone key name
    this.jointToName = new Map();
    BONE_LIST.forEach((name) => {
      if (this.rig[name]) this.jointToName.set(this.rig[name], name);
    });

    // Visual containers
    this.overlayGroup = new THREE.Group();
    this.overlayGroup.visible = false;
    this.scene.add(this.overlayGroup);

    this.fkMarkers = new Map();
    this.ikHandles = new Map();
    this.buildMarkers();
    this.initTransformControls();
    this.bindEvents();
  }

  // StudioGizmo.js ke constructor ke baad ye method add karo (ya pura method paste kar lo):
  setTargetRig(newRig) {
    if (!newRig || newRig === this.rig) return;
    this.transform.detach();

    // Move FK markers cleanly onto the newly targeted rig (Player <-> Enemy Dummy)
    this.jointToName.clear();
    BONE_LIST.forEach((name) => {
      const dot = this.fkMarkers.get(name);
      if (dot && newRig[name]) {
        dot.parent?.remove(dot);
        newRig[name].add(dot);
        this.jointToName.set(newRig[name], name);
      }
    });

    this.rig = newRig;
    if (this.active) {
      this.syncHandlesFromRig();
      this.selectPart(this.selectedName);
    }
  }

  buildMarkers() {
    // 1. Subtle glowing FK joint dots attached to each joint
    const fkGeo = new THREE.SphereGeometry(0.055, 10, 10);
    BONE_LIST.forEach((name) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        depthTest: false,
        transparent: true,
        opacity: 0.78,
      });
      const dot = new THREE.Mesh(fkGeo, mat);
      dot.renderOrder = 999;
      dot.userData.fkBone = name;
      dot.visible = false;
      this.rig[name].add(dot);
      this.fkMarkers.set(name, dot);
    });

    // 2. Interactive IK Effector Handles (Hands, Feet, Pelvis) in world space
    const ikDefs = [
      { id: 'pelvis', color: 0xfacc15, size: 0.11 },
      { id: 'lHand', color: 0x38bdf8, size: 0.095 },
      { id: 'rHand', color: 0x38bdf8, size: 0.095 },
      { id: 'lFoot', color: 0x4ade80, size: 0.095 },
      { id: 'rFoot', color: 0x4ade80, size: 0.095 },
    ];
    const ikGeo = new THREE.OctahedronGeometry(1, 0);

    ikDefs.forEach(({ id, color, size }) => {
      const mat = new THREE.MeshBasicMaterial({
        color,
        wireframe: false,
        depthTest: false,
        transparent: true,
        opacity: 0.9,
      });
      const handle = new THREE.Mesh(ikGeo, mat);
      handle.scale.setScalar(size);
      handle.renderOrder = 1000;
      handle.userData.ikHandle = id;
      this.overlayGroup.add(handle);
      this.ikHandles.set(id, handle);
    });
  }

  initTransformControls() {
    this.transform = new TransformControls(this.camera, this.domElement);
    this.transform.setSize(0.75);
    this.transform.setSpace('local');

    // Three.js r169+ uses getHelper(); older versions add TransformControls directly
    this.transformHelper =
      typeof this.transform.getHelper === 'function'
        ? this.transform.getHelper()
        : this.transform;
    this.transformHelper.visible = false;
    this.scene.add(this.transformHelper);

    this.transform.addEventListener('dragging-changed', (e) => {
      this.isDraggingGizmo = e.value;
      if (e.value && this.kinematics === 'ik' && this.selectedName === 'pelvis') {
        // Snapshot feet world positions right before dragging pelvis
        this.captureFeetWorldPositions();
      }
    });

    this.transform.addEventListener('objectChange', () => {
      if (!this.active || !this.isDraggingGizmo) return;

      if (this.kinematics === 'fk') {
        this.handleFKChange();
      } else {
        this.handleIKChange();
      }
      this.emitCurrentPose();
    });
  }

  setActive(isActive) {
    this.active = isActive;
    this.overlayGroup.visible = isActive && this.kinematics === 'ik';
    this.transformHelper.visible = isActive;
    this.fkMarkers.forEach((dot) => {
      dot.visible = isActive && this.kinematics === 'fk';
    });

    if (isActive) {
      this.syncHandlesFromRig();
      this.selectPart(this.selectedName);
    } else {
      this.transform.detach();
    }
  }

  setPreviewHidden(hidden) {
    if (!this.active) return;
    this.transformHelper.visible = !hidden;
    this.overlayGroup.visible = !hidden && this.kinematics === 'ik';
    this.fkMarkers.forEach((dot) => {
      dot.visible = !hidden && this.kinematics === 'fk';
    });
    if (hidden) this.transform.detach();
    else {
      this.syncHandlesFromRig();
      this.selectPart(this.selectedName);
    }
  }

  setKinematics(mode) {
    this.kinematics = mode; // 'fk' | 'ik'
    if (mode === 'ik') {
      this.gizmoMode = 'translate';
      this.transform.setMode('translate');
      this.transform.setSpace('world');
      this.syncHandlesFromRig();
      this.selectedName = 'rHand';
    } else {
      this.gizmoMode = 'rotate';
      this.transform.setMode('rotate');
      this.transform.setSpace('local');
      this.selectedName = 'rightArm';
    }

    if (this.active) {
      this.overlayGroup.visible = mode === 'ik';
      this.fkMarkers.forEach((dot) => {
        dot.visible = mode === 'fk';
      });
      this.selectPart(this.selectedName);
    }
  }

  setGizmoMode(mode) {
    // Only pelvis & IK handles can translate; limb FK joints rotate
    if (this.kinematics === 'fk' && mode === 'translate' && this.selectedName !== 'pelvis') {
      this.selectedName = 'pelvis';
    }
    this.gizmoMode = mode;
    this.transform.setMode(mode);
    this.transform.setSpace(mode === 'translate' ? 'world' : 'local');
    if (this.active) this.selectPart(this.selectedName);
  }

  setAxisLock(axis, enabled) {
    this.axisLock[axis] = enabled;
    this.transform.showX = this.axisLock.x;
    this.transform.showY = this.axisLock.y;
    this.transform.showZ = this.axisLock.z;
  }

  setPinFeet(pin) {
    this.pinFeet = pin;
  }

  toggleBoneLock(boneName) {
    if (this.lockedBones.has(boneName)) this.lockedBones.delete(boneName);
    else this.lockedBones.add(boneName);
    this.updateMarkerColors();
    if (this.selectedName === boneName) this.selectPart(boneName);
  }

  updateMarkerColors() {
    this.fkMarkers.forEach((dot, name) => {
      if (this.lockedBones.has(name)) dot.material.color.setHex(0xef4444);
      else if (name === this.selectedName) dot.material.color.setHex(0xfacc15);
      else dot.material.color.setHex(0x38bdf8);
    });
    this.ikHandles.forEach((h, id) => {
      if (id === this.selectedName) h.material.color.setHex(0xffffff);
      else if (id === 'pelvis') h.material.color.setHex(0xfacc15);
      else if (id.includes('Hand')) h.material.color.setHex(0x38bdf8);
      else h.material.color.setHex(0x4ade80);
    });
  }

  selectPart(name) {
    this.selectedName = name;
    this.updateMarkerColors();

    if (!this.active) return;

    if (this.kinematics === 'fk') {
      const joint = this.rig[name];
      if (!joint || this.lockedBones.has(name)) {
        this.transform.detach();
      } else {
        // Non-pelvis bones must use rotate mode
        if (name !== 'pelvis' && this.gizmoMode === 'translate') {
          this.gizmoMode = 'rotate';
          this.transform.setMode('rotate');
          this.transform.setSpace('local');
        }
        this.transform.attach(joint);
      }
    } else {
      const handle = this.ikHandles.get(name) || this.ikHandles.get('rHand');
      this.selectedName = handle.userData.ikHandle;
      this.transform.setMode('translate');
      this.transform.setSpace('world');
      this.transform.attach(handle);
    }

    this.transform.showX = this.axisLock.x;
    this.transform.showY = this.axisLock.y;
    this.transform.showZ = this.axisLock.z;

    if (this.onSelectChange) this.onSelectChange(this.selectedName, this.gizmoMode);
  }

  getJointEndWorldPos(joint, localOffsetY, outVec) {
    this.rig.group.updateMatrixWorld(true);
    outVec.set(0, localOffsetY, 0);
    return joint.localToWorld(outVec);
  }

  captureFeetWorldPositions() {
    this.getJointEndWorldPos(this.rig.lKnee, -0.41, this.pinnedFeet.lFoot);
    this.getJointEndWorldPos(this.rig.rKnee, -0.41, this.pinnedFeet.rFoot);
  }

  syncHandlesFromRig() {
    this.rig.group.updateMatrixWorld(true);
    this.rig.pelvis.getWorldPosition(this.ikHandles.get('pelvis').position);
    this.getJointEndWorldPos(this.rig.lElbow, -0.27, this.ikHandles.get('lHand').position);
    this.getJointEndWorldPos(this.rig.rElbow, -0.27, this.ikHandles.get('rHand').position);
    this.getJointEndWorldPos(this.rig.lKnee, -0.41, this.ikHandles.get('lFoot').position);
    this.getJointEndWorldPos(this.rig.rKnee, -0.41, this.ikHandles.get('rFoot').position);
  }

  handleFKChange() {
    // Clamp pelvis translation inside reasonable bounds
    if (this.selectedName === 'pelvis' && this.gizmoMode === 'translate') {
      this.rig.pelvis.position.y = THREE.MathUtils.clamp(this.rig.pelvis.position.y, 0.1, 2.4);
      this.rig.pelvis.position.x = THREE.MathUtils.clamp(this.rig.pelvis.position.x, -1.5, 1.5);
      this.rig.pelvis.position.z = THREE.MathUtils.clamp(this.rig.pelvis.position.z, -1.5, 1.5);
    }
    this.syncHandlesFromRig();
  }

  handleIKChange() {
    const id = this.selectedName;
    const handle = this.ikHandles.get(id);
    if (!handle) return;

    if (id === 'pelvis') {
      if (this.lockedBones.has('pelvis')) return;
      // Move pelvis in character local space
      const localPos = this.rig.group.worldToLocal(handle.position.clone());
      this.rig.pelvis.position.set(
        THREE.MathUtils.clamp(localPos.x, -1.5, 1.5),
        THREE.MathUtils.clamp(localPos.y, 0.1, 2.4),
        THREE.MathUtils.clamp(localPos.z, -1.5, 1.5)
      );
      this.rig.group.updateMatrixWorld(true);

      // Cascadeur-style Pin Feet: keep both feet planted on the ground while pelvis moves!
      if (this.pinFeet) {
        this.solveTwoBoneIK('lLeg', this.pinnedFeet.lFoot);
        this.solveTwoBoneIK('rLeg', this.pinnedFeet.rFoot);
        this.syncHandlesFromRig();
      }
      return;
    }

    if (id === 'lHand') this.solveTwoBoneIK('lArm', handle.position);
    else if (id === 'rHand') this.solveTwoBoneIK('rArm', handle.position);
    else if (id === 'lFoot') this.solveTwoBoneIK('lLeg', handle.position);
    else if (id === 'rFoot') this.solveTwoBoneIK('rLeg', handle.position);
  }

  // Exact Analytical 2-Bone IK Solver (Law of Cosines) in Parent Local Space
  solveTwoBoneIK(limb, targetWorldPos) {
    const config = {
      lArm: {
        parent: this.rig.spine, upper: this.rig.leftArm, lower: this.rig.lElbow,
        uName: 'leftArm', lName: 'lElbow', L1: 0.28, L2: 0.27,
        pole: new THREE.Vector3(-0.35, -0.15, 1.0), bendSign: 1, // Elbow bends forward (+X) -> sticks out +Z
      },
      rArm: {
        parent: this.rig.spine, upper: this.rig.rightArm, lower: this.rig.rElbow,
        uName: 'rightArm', lName: 'rElbow', L1: 0.28, L2: 0.27,
        pole: new THREE.Vector3(0.35, -0.15, 1.0), bendSign: 1,
      },
      lLeg: {
        parent: this.rig.pelvis, upper: this.rig.leftLeg, lower: this.rig.lKnee,
        uName: 'leftLeg', lName: 'lKnee', L1: 0.37, L2: 0.41,
        pole: new THREE.Vector3(-0.1, 0.05, -1.0), bendSign: -1, // Knee bends back (-X) -> sticks out -Z
      },
      rLeg: {
        parent: this.rig.pelvis, upper: this.rig.rightLeg, lower: this.rig.rKnee,
        uName: 'rightLeg', lName: 'rKnee', L1: 0.37, L2: 0.41,
        pole: new THREE.Vector3(0.1, 0.05, -1.0), bendSign: -1,
      },
    }[limb];

    if (!config) return;
    if (this.lockedBones.has(config.uName) && this.lockedBones.has(config.lName)) return;

    this.rig.group.updateMatrixWorld(true);
    const targetLocal = config.parent.worldToLocal(targetWorldPos.clone());
    const rootLocal = config.upper.position;

    const D = new THREE.Vector3().subVectors(targetLocal, rootLocal);
    const maxReach = config.L1 + config.L2 - 0.005;
    const minReach = Math.abs(config.L1 - config.L2) + 0.01;
    const d = THREE.MathUtils.clamp(D.length(), minReach, maxReach);
    if (D.lengthSq() < 1e-6) return;

    const u = D.clone().normalize();

    // Project pole vector perpendicular to root->target axis
    const p = config.pole.clone().addScaledVector(u, -config.pole.dot(u));
    if (p.lengthSq() < 1e-5) p.set(0, 0, config.bendSign);
    p.normalize();

    // Law of Cosines
    const cosAlpha = THREE.MathUtils.clamp(
      (config.L1 * config.L1 + d * d - config.L2 * config.L2) / (2 * config.L1 * d),
      -1, 1
    );
    const alpha = Math.acos(cosAlpha);

    const cosGamma = THREE.MathUtils.clamp(
      (config.L1 * config.L1 + config.L2 * config.L2 - d * d) / (2 * config.L1 * config.L2),
      -1, 1
    );
    const bendAngle = Math.PI - Math.acos(cosGamma); // 0 = straight, PI = folded

    // Upper bone direction (extends along local -Y)
    const v1 = u.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(p, Math.sin(alpha)).normalize();

    // Orthonormal basis for upper bone
    const yAxis = v1.clone().negate();
    const pPerp = p.clone().addScaledVector(v1, -p.dot(v1)).normalize();
    const zHint = config.bendSign > 0 ? pPerp : pPerp.clone().negate();
    const xAxis = new THREE.Vector3().crossVectors(yAxis, zHint).normalize();
    const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();

    this.tempMat.makeBasis(xAxis, yAxis, zAxis);
    this.tempEuler.setFromRotationMatrix(this.tempMat, 'YXZ');

    if (!this.lockedBones.has(config.uName)) {
      config.upper.rotation.set(this.tempEuler.x, this.tempEuler.y, this.tempEuler.z, 'YXZ');
    }
    if (!this.lockedBones.has(config.lName)) {
      config.lower.rotation.set(config.bendSign * bendAngle, 0, 0);
    }
  }

  // Extract clean serializable pose object from current Three.js rig
  extractPose() {
    const round = (v) => Math.round(v * 100) / 100;
    const pose = {
      pelvisX: round(this.rig.pelvis.position.x),
      pelvisY: round(this.rig.pelvis.position.y),
      pelvisZ: round(this.rig.pelvis.position.z),
    };
    BONE_LIST.forEach((name) => {
      const r = this.rig[name].rotation;
      pose[name] = [round(r.x), round(r.y), round(r.z)];
    });
    return pose;
  }

  emitCurrentPose() {
    if (this.onPoseUpdate) this.onPoseUpdate(this.extractPose());
  }

  bindEvents() {
    this.onPointerDown = (e) => {
      if (!this.active || this.isDraggingGizmo) return;
      // Ignore clicks on UI overlay
      if (e.target !== this.domElement) return;

      // Right-click or Middle-click drags Studio Orbit Camera
      if (e.button === 2 || e.button === 1) {
        this.isOrbiting = true;
        this.lastMouse.x = e.clientX;
        this.lastMouse.y = e.clientY;
        return;
      }

      if (e.button !== 0) return;

      // Raycast direct click selection on 3D character or IK handles!
      const rect = this.domElement.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointer, this.camera);

      if (this.kinematics === 'ik') {
        const handleMeshes = Array.from(this.ikHandles.values());
        const hits = this.raycaster.intersectObjects(handleMeshes, false);
        if (hits.length > 0) {
          this.selectPart(hits[0].object.userData.ikHandle);
          return;
        }
      } else {
        // Check FK joint dots first, then body part meshes
        const fkDots = Array.from(this.fkMarkers.values());
        const dotHits = this.raycaster.intersectObjects(fkDots, false);
        if (dotHits.length > 0) {
          this.selectPart(dotHits[0].object.userData.fkBone);
          return;
        }

        const bodyHits = this.raycaster.intersectObjects(this.rig.group.children, true);
        if (bodyHits.length > 0) {
          let obj = bodyHits[0].object;
          while (obj) {
            if (this.jointToName.has(obj)) {
              this.selectPart(this.jointToName.get(obj));
              return;
            }
            obj = obj.parent;
          }
        }
      }

      // Left-drag on empty background also orbits smoothly
      this.isOrbiting = true;
      this.lastMouse.x = e.clientX;
      this.lastMouse.y = e.clientY;
    };

    this.onPointerMove = (e) => {
      if (!this.active || !this.isOrbiting || this.isDraggingGizmo) return;
      const dx = e.clientX - this.lastMouse.x;
      const dy = e.clientY - this.lastMouse.y;
      this.lastMouse.x = e.clientX;
      this.lastMouse.y = e.clientY;

      this.orbitYaw -= dx * 0.008;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.008, -0.35, 1.25);
    };

    this.onPointerUp = () => {
      this.isOrbiting = false;
    };

    this.onWheel = (e) => {
      if (!this.active || e.target !== this.domElement) return;
      this.orbitDist = THREE.MathUtils.clamp(this.orbitDist + e.deltaY * 0.0025, 1.4, 6.5);
    };

    this.onKeyDown = (e) => {
      if (!this.active || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) return;
      if (e.code === 'KeyR') this.setGizmoMode('rotate');
      if (e.code === 'KeyG') this.setGizmoMode('translate');
      if (e.code === 'KeyI') this.setKinematics(this.kinematics === 'fk' ? 'ik' : 'fk');
      if (e.code === 'KeyX') this.setAxisLock('x', !this.axisLock.x);
      if (e.code === 'KeyY') this.setAxisLock('y', !this.axisLock.y);
      if (e.code === 'KeyZ') this.setAxisLock('z', !this.axisLock.z);
    };

    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
  }

  updateCamera(delta, playerPos, playerHeading) {
    const yaw = playerHeading + this.orbitYaw;
    this.tempVec.set(
      playerPos.x - Math.sin(yaw) * Math.cos(this.orbitPitch) * this.orbitDist,
      Math.max(0.35, playerPos.y + 1.05 + Math.sin(this.orbitPitch) * this.orbitDist),
      playerPos.z - Math.cos(yaw) * Math.cos(this.orbitPitch) * this.orbitDist
    );
    this.camera.position.lerp(this.tempVec, 1 - Math.exp(-14 * delta));
    this.camera.lookAt(playerPos.x, playerPos.y + 1.0, playerPos.z);
  }

  destroy() {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);

    this.transform.detach();
    this.transform.dispose();
    this.scene.remove(this.transformHelper);
    this.scene.remove(this.overlayGroup);
    this.fkMarkers.forEach((dot) => {
      dot.parent?.remove(dot);
      dot.material.dispose();
    });
    this.ikHandles.forEach((h) => h.material.dispose());
  }
}