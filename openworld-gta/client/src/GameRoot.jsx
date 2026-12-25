import { useEffect, useRef } from 'react';
import { GameEngine } from './engine/GameEngine';
import HUD from './ui/HUD';

// The game itself. Loaded lazily by App.jsx only after a world was chosen, because the world modules read that
// choice once when they are first evaluated.
export default function GameRoot() {
  const containerRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const engine = new GameEngine(containerRef.current);
    engine.start();

    return () => engine.destroy();
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', overflow: 'hidden', position: 'relative' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <HUD />
    </div>
  );
}
