import { useEffect, useState } from "react";

// Start screen: pick the world. Deliberately imports nothing from the game, so the world modules (which read the
// choice once, at load) are only evaluated after the player picked one.
const MAPS = [
  {
    id: "classic",
    name: "CLASSIC ISLAND",
    tag: "THE ORIGINAL",
    blurb: "The island you know: Metro Central, Neo-Vice, Sunstrip casino city, harbor, favela, jungle, frost and the mountain towns.",
    points: ["Metro Central + ring highway", "Aqua Verde river and harbor canal", "Sunstrip desert and casino strip", "Rangpur bazaar and six themed towns"],
    colors: ["#1f6feb", "#f59e0b", "#16a34a"],
  },
  {
    id: "bay",
    name: "BAYVIEW",
    tag: "NEW · PHASE 1",
    blurb: "A coastal megacity on Coral Bay. Bayview Central's skyline, a 1.4 km bay bridge, the Silver River and North Canal, a busy port, Favela Heights and the Silverpeak range.",
    points: ["Coral Bay with beaches and a 1.4 km bridge", "Silver River and North Canal with bridges", "Port, Neon Quarter, Southshore suburbs", "Airport and metro line: coming in phase 2"],
    colors: ["#0ea5e9", "#f97316", "#a855f7"],
  },
];

function MiniMap({ id, colors }) {
  // a tiny hand-drawn impression of each world (pure SVG, no game code)
  if (id === "bay") {
    return (
      <svg viewBox="0 0 100 100" style={{ width: "100%", height: "100%" }}>
        <rect width="100" height="100" fill="#0b3b5c" />
        <path d="M6 6 H94 V94 H70 C70 70 62 62 50 62 C38 62 30 72 30 94 H6 Z" fill="#2f4f3a" />
        <rect x="34" y="34" width="26" height="22" rx="5" fill="#475569" stroke="#fbbf24" strokeWidth="1.2" />
        <path d="M28 8 C26 30 32 40 30 58 C30 64 34 70 38 76" stroke="#38bdf8" strokeWidth="2.4" fill="none" />
        <path d="M29 30 C45 28 70 33 94 30" stroke="#38bdf8" strokeWidth="1.6" fill="none" />
        <path d="M24 78 H76" stroke="#e5e7eb" strokeWidth="1.6" strokeDasharray="3 1.5" />
        <rect x="8" y="70" width="18" height="16" fill="#64748b" />
        <rect x="6" y="6" width="88" height="16" fill="#cbd5e1" opacity="0.55" />
        <circle cx="74" cy="76" r="7" fill={colors[1]} opacity="0.8" />
        <rect x="12" y="34" width="16" height="24" fill={colors[2]} opacity="0.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 100 100" style={{ width: "100%", height: "100%" }}>
      <rect width="100" height="100" fill="#0b3b5c" />
      <rect x="6" y="6" width="88" height="88" fill="#2f4f3a" />
      <rect x="38" y="34" width="24" height="24" rx="5" fill="#475569" stroke="#fbbf24" strokeWidth="1.2" />
      <path d="M6 64 C30 60 50 70 94 62" stroke="#38bdf8" strokeWidth="2.4" fill="none" />
      <rect x="34" y="68" width="32" height="24" fill={colors[1]} opacity="0.75" />
      <rect x="8" y="30" width="22" height="30" fill="#7c3aed" opacity="0.75" />
      <rect x="6" y="6" width="88" height="16" fill="#cbd5e1" opacity="0.55" />
      <circle cx="80" cy="80" r="8" fill="#b45309" opacity="0.8" />
    </svg>
  );
}

export default function MapSelect({ onPlay }) {
  const last = (() => {
    try {
      return localStorage.getItem("ow_map") === "bay" ? "bay" : "classic";
    } catch {
      return "classic";
    }
  })();
  const [sel, setSel] = useState(last);

  useEffect(() => {
    const onKey = (e) => {
      if (e.code === "ArrowLeft" || e.code === "ArrowRight" || e.code === "KeyA" || e.code === "KeyD") setSel((s) => (s === "bay" ? "classic" : "bay"));
      if (e.code === "Enter" || e.code === "Space") onPlay(sel);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sel, onPlay]);

  return (
    <div style={{
      position: "fixed", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "safe center", overflowY: "auto",
      background: "radial-gradient(1200px 600px at 50% 20%, #12304a 0%, #070b12 60%)", color: "#e5e7eb",
      fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif", padding: 24, gap: 26,
    }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: 13, letterSpacing: 6, color: "#94a3b8" }}>CHOOSE YOUR WORLD</div>
        <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 2, marginTop: 6 }}>OPEN WORLD</div>
      </div>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", justifyContent: "center", maxWidth: 980 }}>
        {MAPS.map((m) => {
          const active = sel === m.id;
          return (
            <button
              key={m.id}
              onClick={() => (active ? onPlay(m.id) : setSel(m.id))}
              onDoubleClick={() => onPlay(m.id)}
              style={{
                width: 440, textAlign: "left", cursor: "pointer", borderRadius: 16, padding: 0, overflow: "hidden",
                border: active ? `2px solid ${m.colors[0]}` : "2px solid rgba(148,163,184,0.18)",
                background: "rgba(15,23,42,0.85)", color: "inherit",
                boxShadow: active ? `0 0 0 4px ${m.colors[0]}33, 0 20px 50px rgba(0,0,0,0.5)` : "0 10px 30px rgba(0,0,0,0.35)",
                transform: active ? "translateY(-4px)" : "none", transition: "all 160ms ease",
              }}
            >
              <div style={{ height: 190, position: "relative" }}>
                <MiniMap id={m.id} colors={m.colors} />
                <div style={{ position: "absolute", top: 12, left: 12, fontSize: 11, fontWeight: 700, letterSpacing: 2, padding: "4px 8px", borderRadius: 6, background: m.colors[0], color: "#fff" }}>{m.tag}</div>
                {last === m.id && <div style={{ position: "absolute", top: 12, right: 12, fontSize: 11, padding: "4px 8px", borderRadius: 6, background: "rgba(0,0,0,0.55)" }}>LAST PLAYED</div>}
              </div>
              <div style={{ padding: "16px 18px 18px" }}>
                <div style={{ fontSize: 24, fontWeight: 800, letterSpacing: 1 }}>{m.name}</div>
                <div style={{ fontSize: 13.5, color: "#cbd5e1", marginTop: 6, lineHeight: 1.45 }}>{m.blurb}</div>
                <ul style={{ margin: "12px 0 0", paddingLeft: 18, fontSize: 13, color: "#94a3b8", lineHeight: 1.6 }}>
                  {m.points.map((p) => <li key={p}>{p}</li>)}
                </ul>
              </div>
            </button>
          );
        })}
      </div>
      <button
        onClick={() => onPlay(sel)}
        style={{
          fontSize: 18, fontWeight: 800, letterSpacing: 3, padding: "14px 44px", borderRadius: 12, cursor: "pointer",
          border: "none", color: "#fff", background: sel === "bay" ? "linear-gradient(90deg,#0ea5e9,#6366f1)" : "linear-gradient(90deg,#1f6feb,#16a34a)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.45)",
        }}
      >
        PLAY {sel === "bay" ? "BAYVIEW" : "CLASSIC ISLAND"}
      </button>
      <div style={{ fontSize: 12, color: "#64748b" }}>← → to switch · Enter to play · change worlds later with the WORLD button in game</div>
    </div>
  );
}
