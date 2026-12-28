import { useEffect, useRef } from 'react';

export default function Minimap() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const size = 160;
    const half = size / 2;
    const scale = 1.1; // Zoom level
    const reach = half * 1.42; // the square turns, so its corners count
    let rafId;

    const touch = document.body.classList.contains('touch');
    let lastDraw = 0;
    const render = (now) => {
      rafId = requestAnimationFrame(render);
      if (now - lastDraw < (touch ? 66 : 30)) return; // ~15 fps radar on phones, ~30 elsewhere
      lastDraw = now;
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
            if (rx > reach || rz > reach || rx + rw < -reach || rz + rh < -reach) continue;
            ctx.fillRect(rx, rz, rw, rh);
            ctx.strokeRect(rx, rz, rw, rh);
          }
        }
      }

      // navigation route + waypoint (world space, rotated with the radar)
      if (state.route && state.route.length > 1) {
        ctx.strokeStyle = '#f0abfc';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < state.route.length; i++) {
          const p = state.route[i];
          const rx = (p.x - state.x) * scale;
          const rz = (p.z - state.z) * scale;
          if (i === 0) ctx.moveTo(rx, rz); else ctx.lineTo(rx, rz);
        }
        ctx.stroke();
      }
      if (state.waypoint) {
        let rx = (state.waypoint.x - state.x) * scale;
        let rz = (state.waypoint.z - state.z) * scale;
        const m = Math.hypot(rx, rz), lim = half - 8;
        if (m > lim) { rx = (rx / m) * lim; rz = (rz / m) * lim; }
        ctx.fillStyle = '#f43f5e';
        ctx.beginPath();
        ctx.arc(rx, rz, 5, 0, 7);
        ctx.fill();
      }

      // gang crew + turfs
      const gg = window.__GANG__;
      if (gg) {
        for (const t of gg.turfs) {
          const rx = (t.x - state.x) * scale, rz = (t.z - state.z) * scale, rad = t.r * scale;
          if (Math.hypot(rx, rz) > size + rad) continue;
          ctx.strokeStyle = t.owner === 'player' ? '#22d3ee' : ({ crimson: '#ef4444', azure: '#3b82f6', viper: '#22c55e', violet: '#a855f7', gold: '#facc15' }[t.gang] || '#f87171');
          ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
          ctx.beginPath(); ctx.arc(rx, rz, rad, 0, 7); ctx.stroke(); ctx.setLineDash([]);
        }
        for (const m of gg.crew) {
          const pos = m.inCar && m.inCar !== 'player' ? m.inCar.mesh.position : m.group.position;
          let rx = (pos.x - state.x) * scale, rz = (pos.z - state.z) * scale;
          const mm = Math.hypot(rx, rz), lim = half - 6;
          if (mm > lim) { rx = (rx / mm) * lim; rz = (rz / mm) * lim; }
          ctx.fillStyle = m.dead ? '#64748b' : '#22d3ee';
          ctx.strokeStyle = '#04141a'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(rx, rz, 4, 0, 7); ctx.fill(); ctx.stroke();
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
    <div className="hud-minimap" style={{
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