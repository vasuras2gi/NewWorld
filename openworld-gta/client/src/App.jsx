import { lazy, Suspense, useState } from 'react';
import MapSelect from './ui/MapSelect';

const GameRoot = lazy(() => import('./GameRoot'));

// ?map=bay|classic skips the start screen (links, tests)
const urlMap = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('map');
    return q === 'bay' || q === 'classic' ? q : null;
  } catch {
    return null;
  }
})();

export default function App() {
  const [chosen, setChosen] = useState(urlMap);

  if (!chosen) {
    return (
      <MapSelect
        onPlay={(id) => {
          try { localStorage.setItem('ow_map', id); } catch { /* ignore */ }
          setChosen(id);
        }}
      />
    );
  }
  return (
    <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#070b12', color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui', letterSpacing: 4 }}>LOADING {chosen === 'bay' ? 'BAYVIEW' : 'CLASSIC ISLAND'}…</div>}>
      <GameRoot />
    </Suspense>
  );
}
