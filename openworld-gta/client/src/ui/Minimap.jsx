import { useEffect, useRef } from 'react';

export default function Minimap() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const size = 160;
    const half = size / 2;
    const scale = 1.1; // Zoom level
    let rafId;

    const render = () => {
      rafId = requestAnimationFrame(render);
      const state = window.__GAME_STATE__;
      if (!state) return;

      ctx.clearRect(0, 0, size, size);

      // Dark radar background
      ctx.fillStyle = '#181c22';
      ctx.fillRect(0, 0, size, size);

      ctx.save();
      // Center radar on player & rotate with car heading
      ctx.translate(half, half);
      ctx.rotate(state.heading);

      // Draw nearby buildings from ChunkManager
      ctx.fillStyle = '#47515e';
      ctx.strokeStyle = '#2a3038';
      ctx.lineWidth = 1;

      if (state.colliders) {
        for (const boxes of state.colliders.values()) {
          for (let i = 0; i < boxes.length; i++) {
            const b = boxes[i];
            const rx = (b.minX - state.x) * scale;
            const rz = (b.minZ - state.z) * scale;
            const rw = (b.maxX - b.minX) * scale;
            const rh = (b.maxZ - b.minZ) * scale;

            // Skip off-screen buildings
            if (Math.abs(rx) > size && Math.abs(rz) > size) continue;
            ctx.fillRect(rx, rz, rw, rh);
            ctx.strokeRect(rx, rz, rw, rh);
          }
        }
      }

      ctx.restore();

      // Player directional arrow (always pointing UP)
      ctx.save();
      ctx.translate(half, half);
      ctx.fillStyle = '#00ff88';
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    render();
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div style={{
      position: 'fixed',
      bottom: 20,
      left: 20,
      width: 160,
      height: 160,
      borderRadius: '10px',
      overflow: 'hidden',
      border: '2px solid rgba(255, 255, 255, 0.25)',
      boxShadow: '0 4px 16px rgba(0, 0, 0, 0.6)',
      pointerEvents: 'none',
    }}>
      <canvas ref={canvasRef} width={160} height={160} />
    </div>
  );
}