import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import { loadHumans } from './engine/HumanBatch';
import { loadVehicles } from './engine/VehicleBatch';
import { CharacterFactory } from './entities/CharacterFactory';
import { VehicleFactory } from './entities/VehicleFactory';
import HUD from './ui/HUD';
import LoadingScreen from './ui/LoadingScreen';

// Bodies, clothes, faces and vehicles (about 7 MB) download while React mounts. Whatever fails or takes too long is
// replaced by the simple built-in models instead of making the player wait.
let report = () => {};
const phone = window.matchMedia('(pointer: coarse)').matches || new URLSearchParams(window.location.search).has('touch');
const part = [0, 0], step = (i) => (k) => { part[i] = k; report('characters', part[0] * 0.7 + part[1] * 0.3); };
const orNull = (what, job) => Promise.race([
  job.catch((e) => { console.warn(`${what} are not available:`, e.message); return null; }),
  new Promise((r) => setTimeout(() => r(null), 45000)),
]);
const ready = Promise.all([
  orNull('realistic bodies', loadHumans({ size: phone ? 256 : 512, onProgress: step(0) })),
  orNull('modelled vehicles', loadVehicles({ decalSize: phone ? 1024 : 2048, onProgress: step(1) })),
]);

// The game itself. Loaded lazily by App.jsx only after a world was chosen, because the world modules read that
// choice once when they are first evaluated.
export default function GameRoot() {
  const containerRef = useRef(null);
  const [load, setLoad] = useState({ stage: 'characters', progress: 0 });
  const [covered, setCovered] = useState(true);

  useEffect(() => {
    let engine = null, gone = false, timer = 0;
    const onProgress = (stage, progress) => {
      if (gone) return;
      setLoad({ stage, progress });
      if (stage === 'ready') timer = setTimeout(() => setCovered(false), 700); // after the fade
    };
    report = onProgress;
    ready.then(([humans, vehicles]) => {
      if (gone || !containerRef.current) return;
      CharacterFactory.humanData = humans;
      VehicleFactory.vehicleData = vehicles;
      engine = new GameEngine(containerRef.current);
      engine.start(onProgress);
    });
    return () => { gone = true; clearTimeout(timer); engine?.destroy(); };
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', position: 'relative' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <HUD />
      {covered && <LoadingScreen {...load} />}
    </div>
  );
}
