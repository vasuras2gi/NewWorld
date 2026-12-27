import { useEffect, useRef, useState } from 'react';
import { GameEngine } from './engine/GameEngine';
import { loadHumans } from './engine/HumanBatch';
import { CharacterFactory } from './entities/CharacterFactory';
import HUD from './ui/HUD';
import LoadingScreen from './ui/LoadingScreen';

// Bodies, clothes and faces (about 5 MB) download while React mounts. If they fail or take too long the game starts
// with its simple built-in characters instead of making the player wait.
let report = () => {};
const phone = window.matchMedia('(pointer: coarse)').matches || new URLSearchParams(window.location.search).has('touch');
const ready = Promise.race([
  loadHumans({ size: phone ? 256 : 512, onProgress: (k) => report('characters', k) }).catch((e) => { console.warn('realistic bodies are not available:', e.message); return null; }),
  new Promise((r) => setTimeout(() => r(null), 45000)),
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
    ready.then((data) => {
      if (gone || !containerRef.current) return;
      CharacterFactory.humanData = data;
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
