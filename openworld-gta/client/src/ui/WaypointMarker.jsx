// The map pin on the game screen: it sits over the marked place with the distance to it, and slides to the edge of the
// screen with an arrow when the place is out of view. The engine puts the projected point in __GAME_STATE__.wp.
import { useEffect, useRef } from 'react';

export default function WaypointMarker() {
  const box = useRef(null), arrow = useRef(null), text = useRef(null);

  useEffect(() => {
    let raf;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const wp = window.__GAME_STATE__?.wp, el = box.current;
      if (!wp) { el.style.display = 'none'; return; }
      const W = window.innerWidth, H = window.innerHeight, mx = 46, top = 90, bottom = 130;
      let x = ((wp.x + 1) / 2) * W, y = ((1 - wp.y) / 2) * H;
      const out = wp.behind || x < mx || x > W - mx || y < top || y > H - bottom;
      if (out) { // along the line from the middle of the screen, as far as the edge
        let dx = x - W / 2, dy = y - H / 2;
        if (wp.behind) dy = Math.abs(dy) + H; // behind the camera: point down
        const k = Math.min((W / 2 - mx) / Math.max(1, Math.abs(dx)), (dy > 0 ? H / 2 - bottom : H / 2 - top) / Math.max(1, Math.abs(dy)));
        x = W / 2 + dx * k; y = H / 2 + dy * k;
        arrow.current.style.transform = `rotate(${Math.atan2(dy, dx) - Math.PI / 2}rad)`;
      } else arrow.current.style.transform = 'none';
      el.style.display = 'flex';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      text.current.textContent = wp.dist >= 1000 ? `${(wp.dist / 1000).toFixed(1)} km` : `${Math.round(wp.dist)} m`;
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div ref={box} data-waypoint style={{ position: 'fixed', left: 0, top: 0, zIndex: 20, display: 'none', flexDirection: 'column', alignItems: 'center', pointerEvents: 'none', willChange: 'transform' }}>
      <div ref={text} style={{ font: '700 13px system-ui, sans-serif', color: '#fff', background: 'rgba(10,12,18,.72)', border: '1px solid #e11d48', borderRadius: 6, padding: '2px 7px', marginBottom: 3, fontVariantNumeric: 'tabular-nums' }} />
      <svg ref={arrow} width="26" height="30" viewBox="0 0 26 30">
        <path d="M13 29 L3 14 A11 11 0 1 1 23 14 Z" fill="#e11d48" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="13" cy="10" r="4" fill="#fff" />
      </svg>
    </div>
  );
}
