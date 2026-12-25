// Where it snows: the Silverpeak range (north band) and Frostvale (north-west shelf).
// Pure maths, shared by the terrain colouring, tree tinting, snowfall and vehicle tracks.
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function snowZone(x, z) {
  const north = ss(-900, -985, z);
  const frost = ss(-610, -700, x) * ss(-540, -600, z);
  return Math.max(north, frost);
}
