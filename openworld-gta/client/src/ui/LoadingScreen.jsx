// Shown until the engine has built the city, compiled its shaders and drawn the first frame.
const STAGES = {
  characters: { from: 0, to: 0.12, text: 'Loading characters' },
  world: { from: 0.12, to: 0.22, text: 'Building the city' },
  shaders: { from: 0.22, to: 0.98, text: 'Preparing graphics' },
  ready: { from: 1, to: 1, text: 'Ready' },
};

export default function LoadingScreen({ stage, progress }) {
  const s = STAGES[stage] || STAGES.characters;
  const k = s.from + (s.to - s.from) * Math.min(1, Math.max(0, progress));
  const done = stage === 'ready';
  return (
    <div
      role="status"
      style={{
        position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
        padding: 'clamp(20px, 6vw, 72px)', color: '#e8edf4', fontFamily: 'system-ui, sans-serif',
        background: 'radial-gradient(120% 90% at 75% 15%, #27405c 0%, #121d2b 45%, #070b12 100%)',
        opacity: done ? 0 : 1, transition: 'opacity .6s ease', pointerEvents: done ? 'none' : 'auto',
      }}
    >
      <div style={{ fontSize: 'clamp(40px, 9vw, 120px)', fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 0.95 }}>Gangster</div>
      <div style={{ marginTop: 12, fontSize: 'clamp(13px, 2vw, 20px)', fontWeight: 700, letterSpacing: '0.32em', color: '#f2b84b' }}>BHASMA · RAAKH</div>
      <div style={{ margin: '22px 0 10px', fontSize: 15, color: '#a9b8ca', fontVariantNumeric: 'tabular-nums' }}>
        {s.text} {Math.round(k * 100)}%
        {stage === 'shaders' && <span style={{ color: '#7f90a5' }}> · the first start after an update takes longer</span>}
      </div>
      <div style={{ height: 3, background: 'rgba(255,255,255,.14)', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{ height: '100%', width: '100%', background: '#f2b84b', transformOrigin: 'left', transform: `scaleX(${k})`, transition: 'transform .25s linear' }} />
      </div>
    </div>
  );
}
