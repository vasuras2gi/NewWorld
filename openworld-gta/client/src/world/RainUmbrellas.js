import * as THREE from "three";

const colors = [0x295371, 0xac3736, 0xe39e39, 0x263445, 0x247775, 0x745183].map(c => new THREE.Color(c));

// Local origin at the gripping hand. Tilt the shaft back over the shoulder.
function canopy() {
  const positions = [], shades = [];
  function triangle(a, b, c, shade) {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 9; i++) shades.push(shade);
  }
  function cloth(i, r) {
    const a = i * Math.PI / 16, fold = Math.abs(Math.cos(a * 4));
    const radius = r * (.67 + fold * .05);
    return [-.18 + radius * Math.cos(a), 1.19 - r*r*(.24 + fold*.06), .29 + radius*Math.sin(a)];
  }
  for (let i = 0; i < 32; i++) {
    const shade = (i >> 2) % 2 ? .76 : 1;
    for (let j = 0; j < 3; j++) {
      const a = cloth(i,j/3), b = cloth(i+1,j/3);
      const c = cloth(i,(j+1)/3), d = cloth(i+1,(j+1)/3);
      if (j) triangle(a,b,c,shade);
      triangle(b,d,c,shade);
    }
    const a = cloth(i,1), b = cloth(i+1,1);
    const c = [a[0],a[1]-.018,a[2]], d = [b[0],b[1]-.018,b[2]];
    triangle(a,b,c,.35);
    triangle(c,b,d,.35);
  }
  function shaft(i,h) {
    const a = i * Math.PI / 3;
    return [.012*Math.cos(a)-.18*h, 1.19*h, .012*Math.sin(a)+.29*h];
  }
  for (let i = 0; i < 6; i++) {
    const a = shaft(i,-.09), b = shaft(i+1,-.09), c = shaft(i,1.04), d = shaft(i+1,1.04);
    triangle(a,c,b,.23);
    triangle(b,c,d,.23);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(shades,3));
  geometry.computeVertexNormals();
  return geometry;
}

export class RainUmbrellas {
  constructor(scene) {
    this.scene = scene;
    this.pose = new THREE.Object3D();
  }

  update(npcs, player, cm, rain, time) {
    if (rain < .23) {
      if (this.batch) this.batch.visible = false;
      return;
    }
    if (!this.batch) {
      this.batch = new THREE.InstancedMesh(canopy(), new THREE.MeshStandardMaterial({
        vertexColors: true, side: THREE.DoubleSide, roughness: .55,
      }), 24);
      this.batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.batch.frustumCulled = false;
      this.scene.add(this.batch);
    }
    const batch = this.batch;
    let count = 0;
    for (let i = 0; i < npcs.length && count < batch.instanceMatrix.count; i++) {
      const n = npcs[i];
      if (!n.mesh.visible || n.gang || n.cast || n.rArmDisabled || n.gunMesh?.visible ||
          (n.state !== "walk" && n.state !== "go_activity")) continue;
      const p = n.mesh.position;
      if ((p.x-player.x)**2 + (p.z-player.z)**2 > 48*48) continue;
      if (!(time < n.nextShelterCheck)) {
        n.nextShelterCheck = time + .35 + (i % 5) * .05;
        n.sheltered = !!cm?.roomAt(p.x,p.z) || cm?.roadNetwork?.getDeckHeight(p.x,p.z,100) > p.y + 2;
      }
      if (n.sheltered) continue;
      const rig = n.rig;
      rig.rightArm.rotation.set(.35,0,.08);
      rig.rElbow.rotation.set(1.65,0,0);
      rig.rHandSocket.getWorldPosition(this.pose.position);
      this.pose.rotation.y = n.mesh.rotation.y;
      this.pose.updateMatrix();
      batch.setMatrixAt(count,this.pose.matrix);
      batch.setColorAt(count,colors[i % colors.length]);
      count++;
    }
    batch.visible = count > 0;
    batch.count = count;
    if (count) {
      batch.instanceMatrix.needsUpdate = true;
      batch.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    if (!this.batch) return;
    this.scene.remove(this.batch);
    this.batch.geometry.dispose();
    this.batch.material.dispose();
    this.batch.dispose();
  }
}
