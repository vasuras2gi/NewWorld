import test from "node:test";
import assert from "node:assert/strict";
import { TimeTrial, raceTime } from "../src/world/TimeTrials.js";

function lap(mode, storage, seconds) {
  const run = new TimeTrial(mode, storage);
  let now = 100;
  for (const [x,z] of run.course.gates) {
    run.update({ x,y:0,z },now);
    now = 100 + run.index * seconds * 1000 / (run.course.gates.length - 1);
  }
  assert.equal(run.done, true);
  assert.equal(run.elapsed, seconds);
  return run;
}

test("overpass and out-of-order gates do not advance the timer", () => {
  const run = new TimeTrial("car");
  run.update({x:0,y:9,z:15}, 100);
  assert.equal(run.index,0);
  run.update({x:0,y:0,z:15}, 300);
  run.update({x:120,y:0,z:-120}, 3300);
  assert.equal(run.index,1);
  assert.equal(run.elapsed,3);
  run.update({x:0,y:0,z:0}, 3400);
  assert.ok(run.invalid);
});

test("records are separate, compare splits and keep only faster laps", () => {
  const data = new Map();
  const store = { getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v) };
  const first = lap("car",store,48);
  assert.equal(first.medal,"Silver");
  const slow = lap("car",store,60);
  assert.equal(slow.gap,12);
  assert.equal(slow.personalBest,false);
  const fast = lap("car",store,30);
  assert.equal(fast.gap,-18);
  assert.equal(fast.medal,"Gold");
  assert.equal(lap("foot",store,42).personalBest,true);
  assert.equal(new TimeTrial("car",store).best,30);
});

test("bad data or denied storage does not prevent a finish", () => {
  const run = lap("foot",{ getItem:()=>"[1,2,3,4,5,0]" },72);
  assert.equal(run.unsaved,true);
  assert.equal(run.medal,"Finished");
  assert.equal(raceTime(59.999),"1:00.00");
});
