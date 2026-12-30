import { useEffect, useRef } from 'react';
import { getMapArt, drawGroundAndRoads, drawPin, drawMission } from './mapArt';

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

      // the same aerial ground and roads as the big map, under the real outlines of what is loaded nearby
      const art = getMapArt();
      if (art) {
        ctx.save();
        ctx.scale(scale, scale);
        ctx.translate(-state.x, -state.z);
        drawGroundAndRoads(ctx, art, scale);
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(205,198,184,0.85)';
      ctx.strokeStyle = 'rgba(40,36,30,0.8)';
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

      // navigation route (world space, turned with the radar)
      const route = window.__NAV__?.route, mark = window.__NAV__?.waypoint;
      if (route && route.length > 1) {
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < route.length; i++) {
          const rx = (route[i].x - state.x) * scale, rz = (route[i].z - state.z) * scale;
          if (i === 0) ctx.moveTo(rx, rz); else ctx.lineTo(rx, rz);
        }
        ctx.strokeStyle = '#4a044e'; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = '#e879f9'; ctx.lineWidth = 3.5; ctx.stroke();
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

      // the pin stays upright while the radar turns under it, and keeps to the rim when far away; so does north
      const cos = Math.cos(state.heading), sin = Math.sin(state.heading);
      const onRim = (rx, rz, lim) => { const k = Math.min(1, lim / Math.max(Math.abs(rx), Math.abs(rz), 1e-6)); return [half + rx * k, half + rz * k]; };
      // businesses close by: the maps are the only place they are marked
      const bz = window.__BIZ__;
      if (bz) {
        ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
        for (const m of bz.markers) {
          const dx = (m.x - state.x) * scale, dz = (m.z - state.z) * scale;
          const rx = dx * cos - dz * sin, ry = dx * sin + dz * cos;
          if (Math.abs(rx) > half - 6 || Math.abs(ry) > half - 6) continue;
          ctx.fillStyle = bz.colorOf(m);
          ctx.fillRect(half + rx - 4, half + ry - 4, 8, 8); ctx.strokeRect(half + rx - 4, half + ry - 4, 8, 8);
        }
      }
      // the mission: where to go, who is against and who is with him; missions waiting to be started
      const ms = window.__MISSIONS__?.marks;
      if (ms) {
        for (const m of ms) {
          const dx = (m.x - state.x) * scale, dz = (m.z - state.z) * scale;
          const rx = dx * cos - dz * sin, ry = dx * sin + dz * cos, big = m.kind === 'goal' || m.kind === 'car' || m.kind === 'start';
          if (!big && (Math.abs(rx) > half - 5 || Math.abs(ry) > half - 5)) continue;
          if (m.kind === 'start' && Math.hypot(m.x - state.x, m.z - state.z) > 450) continue;
          const [px, py] = onRim(rx, ry, half - 10);
          drawMission(ctx, px, py, m.kind, big ? 6.5 : 4);
        }
      }
      if (mark && !window.__MISSIONS__?.mine) {
        const dx = (mark.x - state.x) * scale, dz = (mark.z - state.z) * scale;
        const [mx, my] = onRim(dx * cos - dz * sin, dx * sin + dz * cos, half - 10);
        drawPin(ctx, mx, Math.max(22, my), 7);
      }
      const [ax, ay] = onRim(sin * 1000, -cos * 1000, half - 11);
      ctx.fillStyle = 'rgba(10,12,18,0.75)'; ctx.beginPath(); ctx.arc(ax, ay, 8, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = '800 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('N', ax, ay + 0.5);

      // Player directional arrow (always pointing UP)
      ctx.save();
      ctx.translate(half, half);
      ctx.fillStyle = '#00ff88';
      ctx.strokeStyle = '#04210f';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-5, 6);
      ctx.closePath();
      ctx.stroke();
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