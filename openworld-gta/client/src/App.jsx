import { lazy, Suspense } from 'react';

const GameRoot = lazy(() => import('./GameRoot'));

export default function App() {
  return (
    <Suspense fallback={<div style={{ position: 'fixed', inset: 0, background: '#070b12', color: '#94a3b8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'system-ui', letterSpacing: 4 }}>LOADING GANGSTER...</div>}>
      <GameRoot />
    </Suspense>
  );
}
