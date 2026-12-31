import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { streetSpots, isServing, routineWeight, nearbyCounter, orderAt } from "../src/world/StreetRoutine.js";
import { RainUmbrellas } from "../src/world/RainUmbrellas.js";

function counter(name, yaw = 0) {
  const counters = [];
  streetSpots(name, 1, 2, 3, yaw, [], counters);
  return counters[0];
}

test("overnight food service and daytime routines follow local time", () => {
  const shop = counter("lunch");
  for (const h of [11,23.9,0,1.99]) assert.ok(isServing(shop,h));
  for (const h of [2,6,10.99]) assert.equal(isServing(shop,h),false);
  assert.equal(routineWeight("lunch",10,0),-Infinity);
  assert.ok(routineWeight("transit",8,0) > routineWeight("transit",12,0));
  assert.ok(routineWeight("lunch",13,0) > routineWeight("lunch",16,0));
  assert.equal(routineWeight("garden",15,.75),-Infinity);
  assert.equal(routineWeight(undefined,15,.75),0);
});

test("rotated shop is accessible only from the front and at street level", () => {
  const shop = counter("corner",Math.PI/2);
  const cm = { chunkSize:80, chunkMeta:new Map([["0,0",{counters:[shop]}]]), cleared:()=>false };
  assert.equal(nearbyCounter(cm,shop),shop);
  assert.equal(nearbyCounter(cm,{...shop,x:1.5}),null);
  assert.equal(nearbyCounter(cm,{...shop,y:6}),null);
  cm.cleared = () => true;
  assert.equal(nearbyCounter(cm,shop),null);
});

test("buying requires an open shop, player input, money and missing health", () => {
  const shop = counter("coffee");
  let spent = 0, cash = 0;
  const e = {dayNight:{time:0}, playerHealth:95, syncCombatHUD(){}, showToast(){},
    biz:{spend(price,done){ if(cash >= price){spent += price; done();} }}};
  assert.match(orderAt(e,shop,true),/Opens at 06:00/);
  e.dayNight.time = .4;
  orderAt(e,shop,true);
  assert.equal(e.playerHealth,95);
  cash = 50;
  assert.match(orderAt(e,shop,false),/Buy Masala chai/);
  assert.equal(spent,0);
  orderAt(e,shop,true);
  assert.equal(e.playerHealth,100);
  orderAt(e,shop,true);
  assert.equal(spent,shop.price);
});

test("rain gear is bounded, respects shelter and leaves the scene on disposal", () => {
  const scene = new THREE.Scene(), rain = new RainUmbrellas(scene);
  const cm = {roomAt:x=>x===2, roadNetwork:{getDeckHeight:x=>x===3?8:-Infinity}};
  const npcs = Array.from({length:30},(_,i)=>{
    const mesh = new THREE.Group();
    mesh.position.x = i;
    return {mesh,state:"walk",rig:{rightArm:new THREE.Group(),rElbow:new THREE.Group(),rHandSocket:new THREE.Group()}};
  });
  rain.update(npcs,scene.position,cm,0,0);
  assert.equal(scene.children.length,0);
  rain.update(npcs.slice(0,4),scene.position,cm,.7,1);
  assert.equal(rain.batch.count,2);
  rain.update(npcs,scene.position,cm,.8,2);
  assert.equal(rain.batch.count,24);
  rain.update(npcs,scene.position,cm,0,3);
  assert.equal(rain.batch.visible,false);
  rain.dispose();
  assert.equal(scene.children.length,0);
});
