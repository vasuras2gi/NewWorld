// Ground-level routes. Repeating the first gate makes the finish a rolling start for retries.
export const COURSES = {
  car: {
    name: "Central Circuit", radius: 9, medals: [35, 48, 65],
    gates: [[0, 22], [0, 0], [120, 0], [240, 0], [240, 120], [120, 120], [0, 120], [0, 22]],
  },
  foot: {
    name: "Alley Sprint", radius: 4, medals: [37, 46, 60],
    gates: [[-8, 24], [-8, 8], [-60, 8], [-60, 62], [-60, 111], [-8, 111], [-8, 24]],
  },
};

export function raceTime(seconds) {
  const hundredths = Math.round(seconds * 100);
  const two = n => String(n).padStart(2, "0");
  return Math.floor(hundredths / 6000) + ":" + two(Math.floor(hundredths / 100) % 60) + "." + two(hundredths % 100);
}

export class TimeTrial {
  constructor(mode, storage) {
    this.mode = mode;
    this.course = COURSES[mode];
    this.key = "bayview.trials.v1." + mode;
    this.index = 0;
    this.splits = [];
    this.elapsed = 0;
    this.record = [];
    this.storage = storage;
    try {
      const saved = JSON.parse(storage.getItem(this.key));
      if (Array.isArray(saved) && saved.length === this.course.gates.length - 1 &&
          saved.every((v,i) => Number.isFinite(v) && v > (saved[i-1] || 0))) this.record = saved;
    } catch { /* Local records are optional in private browsing. */ }
  }

  get target() { return this.course.gates[this.index]; }
  get best() { return this.record.at(-1); }
  get turn() {
    if (!this.index) return "Start";
    const [x,z] = this.target, [px,pz] = this.course.gates[this.index-1];
    const next = this.course.gates[this.index+1];
    if (!next) return "Finish";
    const cross = (x-px)*(next[1]-z) - (z-pz)*(next[0]-x);
    return cross > 0 ? "Right" : cross < 0 ? "Left" : "Straight";
  }

  update(pos, now) {
    if (this.done) return;
    const [x,z] = this.target;
    this.distance = Math.hypot(pos.x-x, pos.z-z);
    if (this.index) {
      this.elapsed = (now-this.start)/1000;
      // Reject a warp between gates, but allow a long frame at driving speed.
      const maxStep = (this.mode === "car" ? 105 : 20) * (now-this.lastTime)/1000 + 5;
      if (Math.hypot(pos.x-this.x, pos.z-this.z) > maxStep) {
        this.invalid = true;
        return;
      }
    }
    this.x = pos.x;
    this.z = pos.z;
    this.lastTime = now;
    if (this.distance > this.course.radius || pos.y < -1 || pos.y > 3.5) return;
    if (!this.index) {
      this.start = now;
    } else {
      this.splits.push(this.elapsed);
      const old = this.record[this.index-1];
      this.gap = old ? this.elapsed-old : null;
      this.splitAt = now;
    }
    this.index++;
    if (this.target) {
      this.distance = Math.hypot(pos.x-this.target[0],pos.z-this.target[1]);
      return;
    }
    this.done = true;
    const medal = this.course.medals.findIndex(t => this.elapsed <= t);
    this.medal = ["Gold", "Silver", "Bronze"][medal] || "Finished";
    this.personalBest = !this.best || this.elapsed < this.best;
    if (this.personalBest) {
      this.record = this.splits.slice();
      try { this.storage.setItem(this.key, JSON.stringify(this.record)); }
      catch { this.unsaved = true; }
    }
  }
}
