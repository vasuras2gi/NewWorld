import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// build stamp: changing it forces a new asset hash (used to bypass a stale cached 404 on an immutable asset URL)
window.__BUILD__ = '2026-12-24b'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
