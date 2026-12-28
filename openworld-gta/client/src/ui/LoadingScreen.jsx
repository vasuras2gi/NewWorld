// Shown until the engine has built the city, compiled its shaders and drawn the first frame.
import { useState } from 'react';

const STAGES = {
  characters: { from: 0, to: 0.12, text: 'Loading characters' },
  world: { from: 0.12, to: 0.22, text: 'Building the city' },
  shaders: { from: 0.22, to: 0.98, text: 'Preparing graphics' },
  ready: { from: 1, to: 1, text: 'Ready' },
};

// The poster art behind the progress bar: the animated one first, then the pictures in a new order every time.
// The slideshow is pure CSS so that it keeps moving while the city is being built and the page's script is busy.
const BASE = `${import.meta.env?.BASE_URL || '/'}posters/`;
const SHOW = 3.2, FADE = 0.7; // seconds per picture and for the cross-fade
const PICS = Array.from({ length: 12 }, (_, i) => `slide${String(i + 1).padStart(2, '0')}.webp`);
const COUNT = PICS.length + 1, TOTAL = COUNT * SHOW;
const pct = (t) => `${((t / TOTAL) * 100).toFixed(3)}%`;
const CSS = `@keyframes gslide { 0% { opacity: 0 } ${pct(FADE)} { opacity: 1 } ${pct(SHOW)} { opacity: 1 } ${pct(SHOW + FADE)} { opacity: 0 } 100% { opacity: 0 } }`;
const shuffled = () => {
  const a = [...PICS];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return ['intro.webp', ...a];
};

export default function LoadingScreen({ stage, progress }) {
  const [order] = useState(shuffled);
  const s = STAGES[stage] || STAGES.characters;
  const k = s.from + (s.to - s.from) * Math.min(1, Math.max(0, progress));
  const done = stage === 'ready';
  return (
    <div
      role="status"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
        padding: 'clamp(20px, 4vw, 56px)', color: '#e8edf4', fontFamily: 'system-ui, sans-serif', background: '#070b12',
        opacity: done ? 0 : 1, transition: 'opacity .6s ease', pointerEvents: done ? 'none' : 'auto', overflow: 'hidden',
      }}
    >
      <style>{CSS}</style>
      {order.map((name, i) => (
        <img
          key={name} src={BASE + name} alt="" decoding="async"
          style={{
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center 30%',
            opacity: 0, animation: `gslide ${TOTAL}s linear ${(i * SHOW - FADE).toFixed(2)}s infinite`,
          }}
        />
      ))}
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgba(5,8,13,.92) 0%, rgba(5,8,13,.6) 18%, rgba(5,8,13,0) 45%)' }} />
      <div style={{ position: 'relative', textShadow: '0 2px 12px rgba(0,0,0,.85)' }}>
        <div style={{ fontSize: 'clamp(34px, 6vw, 84px)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 0.95 }}>Gangster</div>
        <div style={{ marginTop: 8, fontSize: 'clamp(12px, 1.5vw, 17px)', fontWeight: 700, letterSpacing: '0.32em', color: '#f2b84b' }}>BHASMA · RAAKH</div>
        <div style={{ margin: '14px 0 8px', fontSize: 14, color: '#cbd6e4', fontVariantNumeric: 'tabular-nums' }}>
          {s.text} {Math.round(k * 100)}%
          {stage === 'shaders' && <span style={{ color: '#9fb0c4' }}> · the first start after an update takes longer</span>}
        </div>
        <div style={{ height: 3, background: 'rgba(255,255,255,.18)', borderRadius: 2, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: '100%', background: '#f2b84b', transformOrigin: 'left', transform: `scaleX(${k})`, transition: 'transform .25s linear' }} />
        </div>
      </div>
    </div>
  );
}
