import { useEffect, useRef } from 'react';
import { GameEngine } from './engine/GameEngine';
import HUD from './ui/HUD';

export default function App() {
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