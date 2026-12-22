import { useEffect, useRef, useState } from "react";
import { useGameStore } from "../entities/store/useGameStore";
import { CHEAT_LIST } from "../engine/CheatManager";
import Minimap from "./Minimap.jsx";
import WorldMap from "./WorldMap.jsx";
import BusinessPanel from "./BusinessPanel.jsx";
import GangPanel from "./GangPanel";
import OnlinePanel from "./OnlinePanel";
import { useOnline } from "../entities/store/useOnline";
import TouchControls from "./TouchControls";
import { lazy, Suspense } from "react";
// Animation Studio is a PC-only dev tool: on phones it is never loaded or mounted (saves memory + CPU)
const IS_TOUCH = (() => {
  try {
    return new URLSearchParams(window.location.search).has("touch") || ((navigator.maxTouchPoints || 0) > 0 && window.matchMedia("(pointer: coarse)").matches);
  } catch { return false; }
})();
const AnimationStudio = IS_TOUCH ? null : lazy(() => import("./AnimationStudio.jsx"));

export default function HUD() {
  const fps = useGameStore((s) => s.fps);
  const drawCalls = useGameStore((s) => s.drawCalls);
  const speed = useGameStore((s) => s.speed);
  const wantedLevel = useGameStore((s) => s.wantedLevel);
  const crimeHeat = useGameStore((s) => s.crimeHeat);
  const mode = useGameStore((s) => s.mode);
  const health = useGameStore((s) => s.health);
  const isWasted = useGameStore((s) => s.isWasted);
  const damageFlash = useGameStore((s) => s.damageFlash);
  const weaponName = useGameStore((s) => s.weaponName);
  const ammo = useGameStore((s) => s.ammo);
  const combo = useGameStore((s) => s.combo);
  const promptText = useGameStore((s) => s.promptText);
  const weatherLabel = useGameStore((s) => s.weatherLabel);
  const clockText = useGameStore((s) => s.clockText);
  const cheatToast = useGameStore((s) => s.cheatToast);

  const [studioOpen, setStudioOpen] = useState(false);
  const [cheatOpen, setCheatOpen] = useState(false);
  // PC graphics: "auto" (adaptive) or a fixed preset 0 / 1 / 2
  const [gfxMode, setGfxMode] = useState(() => {
    const v = localStorage.getItem("pcGfx");
    return v === "0" || v === "1" || v === "2" ? Number(v) : "auto";
  });
  const [gfxNow, setGfxNow] = useState(2);
  useEffect(() => {
    if (IS_TOUCH) return undefined;
    let applied = false;
    const iv = setInterval(() => {
      if (!applied && window.__GFXMODE__) { window.__GFXMODE__(gfxMode); applied = true; }
      const g = window.__GAME_STATE__?.gfx;
      if (typeof g === "number") setGfxNow(g);
    }, 500);
    return () => clearInterval(iv);
  }, [gfxMode]);
  const cycleGfx = () => {
    const next = gfxMode === "auto" ? 0 : gfxMode === 2 ? "auto" : gfxMode + 1;
    setGfxMode(next);
    localStorage.setItem("pcGfx", String(next));
    window.__GFXMODE__?.(next);
  };
  const [cheatInput, setCheatInput] = useState("");
  const cheatInputRef = useRef(null);

  const toggleStudio = (nextState) => {
    if (IS_TOUCH) return;
    setStudioOpen((prev) => {
      const val = typeof nextState === "boolean" ? nextState : !prev;
      if (val) setCheatOpen(false);
      window.__ANIM_STUDIO__?.setOpen(val);
      return val;
    });
  };

  useEffect(() => {
    const onKey = (e) => {
      const inInput = document.activeElement?.tagName === "INPUT";
      if (e.code === "KeyB" && !inInput) {
        toggleStudio();
      } else if ((e.code === "Slash" || e.code === "Enter") && !inInput && !studioOpen) {
        e.preventDefault();
        document.exitPointerLock?.();
        setCheatOpen(true);
        setTimeout(() => cheatInputRef.current?.focus(), 20);
      } else if (e.code === "Escape" && cheatOpen) {
        setCheatOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [studioOpen, cheatOpen]);

  const submitCheat = (e) => {
    e.preventDefault();
    if (cheatInput.trim()) {
      window.__CHEATS__?.execute(cheatInput);
    }
    setCheatInput("");
    setCheatOpen(false);
  };

  return (
    <>
      {/* Top-Left Debug + Controls */}
      <div className="hud-info" style={{
        position: "fixed", top: 12, left: 12, padding: "8px 12px",
        background: "rgba(0, 0, 0, 0.65)", color: "#00ff88",
        fontFamily: "monospace", fontSize: "12px", borderRadius: "6px",
        userSelect: "none", lineHeight: 1.45,
      }}>
        <div>FPS: {fps} | Calls: {drawCalls} | {clockText} | {weatherLabel}</div>
        <div style={{ color: "#bbb", marginTop: 2 }}>
          F: Car | Space: Jump | V: Melee | Z: Guard | X: Roll | C: Crouch | Q: Cover | E: Pickup | 1-0: Guns (2/4/5 again = more guns) | I: Scope on/off | L: Red dot on/off | H: Sword | PARKOUR: run into walls/crates (vault, climb) • jump at ledge = grab • jump twice = flip • sprint + C = slide • Jump while climbing = leap (A/D = sideways) • sprint-jump beside wall = wall-run • Jump+Back on wall = kick • C = drop | M: Map | J: Business | P: Empire | Y: Rob | `: Online | /: Cheats
        </div>
        <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
          {!IS_TOUCH && <button
            onClick={() => toggleStudio()}
            style={{
              padding: "3px 8px", background: "#0284c7",
              color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 11,
            }}
          >
            {studioOpen ? "Close Anim Studio [B]" : "Anim Studio [B]"}
          </button>}
          {!IS_TOUCH && <button
            onClick={cycleGfx}
            title="Graphics: AUTO adapts to your FPS; LOW / MED / HIGH are fixed"
            style={{
              padding: "3px 8px", background: gfxMode === "auto" ? "#15803d" : "#b45309",
              color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 11,
            }}
          >
            GFX: {gfxMode === "auto" ? "AUTO" : ["LOW", "MED", "HIGH"][gfxMode]}{gfxMode === "auto" ? ` (${["LOW", "MED", "HIGH"][gfxNow]})` : ""}
          </button>}
          <button
            onClick={() => {
              document.exitPointerLock?.();
              setCheatOpen((p) => !p);
              setTimeout(() => cheatInputRef.current?.focus(), 20);
            }}
            style={{
              padding: "3px 8px", background: "#7c3aed",
              color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 11,
            }}
          >
            Cheats [/]
          </button>
          <button
            onClick={() => {
              document.exitPointerLock?.();
              useOnline.getState().toggle();
            }}
            style={{
              padding: "3px 8px", background: "#4c1d95",
              color: "#fff", border: "none", borderRadius: 4, cursor: "pointer", fontSize: 11,
            }}
          >
            Online [`]
          </button>
        </div>
      </div>

      {/* GTA Classic Cheat Activated Toast Banner */}
      {cheatToast && (
        <div style={{
          position: "fixed", top: 96, left: 12, padding: "8px 14px",
          background: "rgba(0, 0, 0, 0.85)", color: "#facc15",
          borderLeft: "4px solid #facc15", borderRadius: 4,
          fontFamily: "monospace", fontSize: 13, fontWeight: "bold",
          pointerEvents: "none", letterSpacing: "0.5px",
          boxShadow: "0 4px 16px rgba(0,0,0,0.6)",
        }}>
          {cheatToast}
        </div>
      )}

      {/* Interactive Cheat Code Console [/ or Enter] */}
      {cheatOpen && (
        <div style={{
          position: "fixed", ...(window.innerHeight < 600 ? { top: 8 } : { bottom: 110 }), left: "50%", transform: "translateX(-50%)",
          maxHeight: "78vh", overflowY: "auto", width: 460, maxWidth: "92vw", background: "rgba(9, 13, 22, 0.94)",
          border: "1px solid rgba(167, 139, 250, 0.5)", borderRadius: 10,
          padding: 12, fontFamily: "monospace", color: "#e2e8f0", zIndex: 60,
          backdropFilter: "blur(8px)",
        }}>
          <form onSubmit={submitCheat} style={{ display: "flex", gap: 6 }}>
            <input
              ref={cheatInputRef}
              value={cheatInput}
              onChange={(e) => setCheatInput(e.target.value)}
              placeholder="Type cheat (e.g. TOOFAN, BARISH, HESOYAM, GUNS, NOCOPS)..."
              style={{
                flex: 1, padding: "7px 10px", background: "#020617", color: "#facc15",
                border: "1px solid #475569", borderRadius: 5, fontFamily: "monospace",
                textTransform: "uppercase", outline: "none",
              }}
            />
            <button type="submit" style={{ padding: "0 14px", background: "#22c55e", color: "#052e16", fontWeight: "bold", border: "none", borderRadius: 5, cursor: "pointer" }}>
              Apply
            </button>
            <button type="button" onClick={() => setCheatOpen(false)} style={{ padding: "0 10px", background: "#ef4444", color: "#fff", border: "none", borderRadius: 5, cursor: "pointer" }}>
              ✕
            </button>
          </form>

          <button type="button" onClick={() => setCheatOpen(false)}
            style={{ position: "absolute", top: 4, right: 4, width: 30, height: 26, background: "#7f1d1d", color: "#fff", border: "1px solid #fca5a5", borderRadius: 6, cursor: "pointer", zIndex: 2 }}>✕</button>
          {/* 1-Click Quick Cheat Chips */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }}>
            {CHEAT_LIST.map((c) => (
              <button
                key={c.code}
                type="button"
                title={c.desc}
                onClick={() => { window.__CHEATS__?.execute(c.code); setCheatOpen(false); }}
                style={{
                  padding: "6px 9px", fontSize: 11, background: "#1e293b", color: "#cbd5e1",
                  border: "1px solid #334155", borderRadius: 4, cursor: "pointer",
                }}
              >
                {c.code}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Top-Right Wanted Stars / Crime Heat */}
      {!studioOpen && (
        <div className="hud-wanted" style={{
          position: "fixed", top: 16, right: 24, textAlign: "right",
          pointerEvents: "none", userSelect: "none",
        }}>
          {wantedLevel > 0 ? (
            <div style={{ fontSize: "26px", letterSpacing: "4px", textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}>
              {[1, 2, 3, 4, 5].map((star) => (
                <span key={star} style={{ color: star <= wantedLevel ? "#ffcc00" : "rgba(255,255,255,0.2)" }}>★</span>
              ))}
            </div>
          ) : crimeHeat > 1 ? (
            <div style={{ background: "rgba(0,0,0,0.65)", padding: "5px 10px", borderRadius: 6 }}>
              <div style={{ color: "#f59e0b", fontFamily: "monospace", fontSize: 11, marginBottom: 3 }}>
                CRIME HEAT
              </div>
              <div style={{ width: 110, height: 6, background: "#333", borderRadius: 3, overflow: "hidden" }}>
                <div style={{ width: `${Math.min(100, (crimeHeat / 55) * 100)}%`, height: "100%", background: "#f59e0b" }} />
              </div>
            </div>
          ) : null}
        </div>
      )}

      {combo >= 2 && mode === "foot" && !studioOpen && (
        <div style={{
          position: "fixed", top: "24%", right: 32, pointerEvents: "none",
          fontFamily: "Impact, sans-serif", color: "#38bdf8",
          textShadow: "0 3px 12px rgba(0,0,0,0.9)", textAlign: "right",
        }}>
          <div style={{ fontSize: "42px", lineHeight: 1 }}>{combo}x</div>
          <div style={{ fontSize: "13px", letterSpacing: "2px", color: "#e0f2fe" }}>FREE-FLOW COMBO</div>
        </div>
      )}

      {promptText && mode === "foot" && !studioOpen && !cheatOpen && (
        <div className="hud-prompt" style={{
          position: "fixed", bottom: 90, left: "50%", transform: "translateX(-50%)",
          padding: "7px 16px", background: "rgba(0,0,0,0.75)", color: "#fde047",
          fontFamily: "monospace", fontSize: "13px", borderRadius: "6px",
          border: "1px solid rgba(253,224,71,0.4)", pointerEvents: "none",
        }}>
          {promptText}
        </div>
      )}

      {!studioOpen && (
        <div className="hud-weapon" style={{
          position: "fixed", bottom: 20, right: 24, padding: "10px 18px",
          background: "rgba(0, 0, 0, 0.72)", color: "#ffffff",
          fontFamily: "monospace", borderRadius: "8px", textAlign: "right",
          pointerEvents: "none", userSelect: "none",
          border: "1px solid rgba(255,255,255,0.15)",
        }}>
          {mode === "car" ? (
            <>
              <div style={{ fontSize: "28px", fontWeight: "bold", lineHeight: 1 }}>{speed}</div>
              <div style={{ fontSize: "11px", color: "#aaa" }}>KM/H</div>
            </>
          ) : (
            <>
              <div style={{ fontSize: "14px", fontWeight: "bold", color: "#38bdf8" }}>{weaponName}</div>
              <div style={{ fontSize: "12px", color: "#ddd", marginTop: 2 }}>
                {weaponName === "FREE HANDS" ? "LMB: Punch | RMB: Kick | Space+LMB: Jump Punch" : (weaponName === "KATANA" || weaponName === "BLADE OF THE GODS") ? "LMB: Slash combo | RMB: Heavy | Hold RMB: Slam | Z: Parry | H: Swap" : `AMMO: ${ammo} | R: Reload | I: Scope | L: Red dot | V: Melee`}
              </div>
            </>
          )}
        </div>
      )}

      {mode === "foot" && weaponName !== "FREE HANDS" && !studioOpen && (
        <div id="hud-crosshair" style={{
          position: "fixed", top: "50%", left: "50%",
          transform: "translate(-50%, -50%)",
          color: "rgba(255, 255, 255, 0.9)", fontSize: "22px",
          fontWeight: "bold", pointerEvents: "none", userSelect: "none",
        }}>+</div>
      )}

      <div className="hud-health" style={{
        position: "fixed", bottom: 188, left: 20, width: 160, height: 10,
        background: "rgba(0,0,0,0.65)", borderRadius: "4px", overflow: "hidden",
        border: "1px solid rgba(255,255,255,0.25)", pointerEvents: "none",
      }}>
        <div style={{
          width: `${Math.max(0, health)}%`, height: "100%",
          background: health > 35 ? "#2ecc71" : "#e74c3c",
          transition: "width 0.15s ease",
        }} />
      </div>

      {damageFlash > 0 && (
        <div style={{
          position: "fixed", inset: 0, pointerEvents: "none",
          boxShadow: `inset 0 0 90px rgba(255, 20, 20, ${damageFlash * 0.7})`,
        }} />
      )}

      {isWasted && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)",
          display: "flex", flexDirection: "column", alignItems: "center",
          justifyContent: "center", pointerEvents: "none", userSelect: "none",
        }}>
          <div style={{
            fontSize: "76px", fontWeight: 900, letterSpacing: "8px",
            color: "#e63946", textShadow: "0 6px 24px rgba(0,0,0,0.9)",
            fontFamily: "Impact, sans-serif",
          }}>WASTED</div>
          <div style={{ color: "#ccc", fontFamily: "monospace", marginTop: 8 }}>Respawning...</div>
        </div>
      )}

      {AnimationStudio && studioOpen && (
        <Suspense fallback={null}>
          <AnimationStudio open={studioOpen} onClose={() => toggleStudio(false)} />
        </Suspense>
      )}
      <Minimap />
      <WorldMap />
      <BusinessPanel />
      <GangPanel />
      <OnlinePanel />
      <TouchControls />
    </>
  );
}