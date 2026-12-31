import * as THREE from 'three';
import { PropKit, streetVehicleBody } from '../world/Props';

const bodies = new Map();
const tyres = new Map();
const paint = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.58, metalness:.14});
const glass = new THREE.MeshStandardMaterial({color:0xaacddd, transparent:true, opacity:.17, depthWrite:false, side:THREE.DoubleSide});
const windshield = new THREE.BoxGeometry(1,.5,.012);

function wheel(radius) {
  if (!tyres.has(radius)) {
    const k = new PropKit(0);
    const axis = {rz:Math.PI/2, seg:16};
    k.cyl('rubber',0x15161a,0,0,0,radius,radius,.135,axis);
    k.cyl('steel',0x91989f,0,0,0,.13,.13,.145,axis);
    k.cyl('iron',0x2d313a,0,0,0,.085,.085,.15,axis);
    for (let i=0;i<5;i++) {
      const a = i*Math.PI*.4;
      k.box('steel',0xb6bec5,0,.06*Math.cos(a),.06*Math.sin(a),.156,.1,.026,{rx:a});
    }
    tyres.set(radius,k.build());
  }
  return new THREE.Mesh(tyres.get(radius),paint);
}

export function streetVehicle(auto, color, driver) {
  const root = new THREE.Group();
  const key = auto ? 'auto' : 'scooter'+color;
  if (!bodies.has(key)) bodies.set(key,streetVehicleBody(auto?'auto':'scooter',color));
  const body = new THREE.Mesh(bodies.get(key),paint);
  body.castShadow = body.receiveShadow = true;
  root.add(body);
  if (auto) {
    const pane = new THREE.Mesh(windshield,glass);
    pane.rotation.x = .5;
    pane.position.set(0,1.34,-.78);
    root.add(pane);
    if (driver) root.add(driver);
  }
  const radius = auto ? .22 : .24;
  const wheels = [], frontWheelPivots = [];
  for (const [x,z] of auto ? [[0,-.92],[-.52,.82],[.52,.82]] : [[0,-.6],[0,.55]]) {
    const pivot = new THREE.Group(), tyre = wheel(radius);
    pivot.position.set(x,radius,z);
    pivot.add(tyre);
    root.add(pivot);
    wheels.push(tyre);
    if (z<0) frontWheelPivots.push(pivot);
  }
  Object.assign(root.userData,{type:auto?'auto':'bike',variant:auto?'auto':'scooter',
    driver, wheels, frontWheelPivots, wheelRadius:radius, bodyMesh:body, baseBodyMat:paint});
  return root;
}
