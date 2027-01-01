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
import MissionHUD from "./MissionHUD.jsx";
import TrialHUD from "./TrialHUD.jsx";
import { useMissions } from "../missions/store";
import { lazy, Suspense } from "react";
// Animation Studio is a PC-only dev tool: on phones it is never loaded or mounted (saves memory + CPU)
const IS_TOUCH = (() => {
  try {
    return new URLSearchParams(window.location.search).has("touch") || ((navigator.maxTouchPoints || 0) > 0 && window.matchMedia("(pointer: coarse)").matches);
  } catch { return false; }
})();
const AnimationStudio = IS_TOUCH ? null : lazy(() => import("./AnimationStudio.jsx"));
const MissionMaker = IS_TOUCH ? null : lazy(() => import("./MissionMaker.jsx"));

const BTN = { padding: "3px 9px", background: "rgba(15,23,42,0.72)", color: "#e2e8f0", border: "1px solid rgba(148,163,184,0.35)", borderRadius: 999, cursor: "pointer", fontSize: 11, fontFamily: "system-ui, sans-serif", backdropFilter: "blur(4px)" };
const HELP = [
  ["STREET FOOD", [["Cup on radar", "Walk up to a café, food truck or drink machine. Cafés open 06:00–21:00, trucks 11:00–02:00."], ["E", "Buy food or a drink to restore health. Stop aiming to order."]]],
  ["TIME TRIALS", [["F4", "Start or cancel in free roam. Drive for Central Circuit or go on foot for Alley Sprint."], ["Teal ring", "Enter to start the clock. Follow the radar through each gate. Gold marks the finish."], ["Personal best", "Beat your saved splits. Switching travel mode ends the run. The clock keeps running on the map."]]],
  ["DRIVING", [["W / S", "Gas / brake, reverse"], ["Space + turn", "Handbrake drift. Keep gas and steering to hold it, let go of steering to straighten"], ["W + Space", "Burnout from standstill (steer: donuts)"], ["Shift (bike)", "Wheelie"], ["S at speed (bike)", "Front brake lifts the back wheel"], ["Q / E", "Gear down / up"], ["N", "Automatic / manual"]]],
  ["ANIMALS", [["E", "Pet a street dog. Shy and angry ones want a biscuit first ($5)"], [",", "Your dog: stay / come. Looking at an enemy: attack"], ["\\", "Next to your dog: let it go (it stays a street dog)"], ["Growling dog", "Walk away in time and it leaves you alone"], ["Bull", "It paws the ground, then charges: roll or side-step"]]],
  ["ON FOOT", [["W A S D", "Move"], ["Shift", "Sprint"], ["Space", "Jump"], ["C", "Crouch / slide"], ["X", "Roll"], ["Q / E", "Peek left / right (Q next to cover = take cover)"], ["E", "Pick up (near item)"], ["F", "Enter / steal car"]]],
  ["COMBAT", [["LMB", "Shoot / punch"], ["RMB", "Aim / kick"], ["Y", "Next fighting style"], ["W/S/A D + click", "Cross, uppercut, hook / straight, spinning, side kick"], ["Shift or Jump + RMB", "Flying kick"], ["V", "Melee"], ["Z", "Guard"], ["Z + C", "Duck under a high strike"], ["1 - 0", "Weapons (press again for more)"], ["H", "Sword"], ["I", "Scope on / off"], ["L", "Red dot on / off"], [";", "Silencer on / off"], ["R", "Reload"]]],
  ["PARKOUR", [["Run at wall", "Vault / climb"], ["Jump at ledge", "Grab"], ["Jump x2", "Flip"], ["Sprint + C", "Slide"], ["Sprint-jump by wall", "Wall-run"], ["Jump + Back", "Wall kick"]]],
  ["WORLD", [["M", "Map"], ["J", "Business"], ["F2", "Bag on / off"], ["P", "Empire"], ["Y", "Rob"], ["U", "Crew"], ["Tab", "1st / 3rd person"], ["`", "Online (gang world)"], ["/", "Cheats"], ["F8", "Mission Maker"], ["B", "Anim Studio"], ["F9", "Mute / unmute ALL sound"], ["F10", "Hindi dialogues on / off (other sounds stay)"]]],
];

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
  const styleName = useGameStore((s) => s.styleName);
  const moveName = useGameStore((s) => s.moveName);
  const promptText = useGameStore((s) => s.promptText);
  const weatherLabel = useGameStore((s) => s.weatherLabel);
  const clockText = useGameStore((s) => s.clockText);
  const cheatToast = useGameStore((s) => s.cheatToast);

  const [studioOpen, setStudioOpen] = useState(false);
  const makerOpen = useMissions((s) => s.open);
  const toggleMaker = () => { document.exitPointerLock?.(); useMissions.setState((s) => ({ open: !s.open })); };
  const [cheatOpen, setCheatOpen] = useState(false);
  // PC graphics: "auto" (adaptive) or a fixed preset 0 / 1 / 2
  const [gfxMode, setGfxMode] = useState(() => {
    const v = localStorage.getItem("pcGfx");
    return v === "0" || v === "1" || v === "2" ? Number(v) : v === "hd" ? "hd" : "auto";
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
    const next = gfxMode === "auto" ? 0 : gfxMode === 2 ? "hd" : gfxMode === "hd" ? "auto" : gfxMode + 1;
    setGfxMode(next);
    localStorage.setItem("pcGfx", String(next));
    window.__GFXMODE__?.(next);
  };
  const [cheatInput, setCheatInput] = useState("");
  const [hindiOn, setHindiOn] = useState(() => localStorage.getItem("hindiLines") !== "0");
  const toggleHindi = () => { const v = !hindiOn; setHindiOn(v); localStorage.setItem("hindiLines", v ? "1" : "0"); window.__VOICE__?.setHindi(v); };
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== "F10" || e.repeat || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) return;
      e.preventDefault();
      setHindiOn((cur) => { const v = !cur; localStorage.setItem("hindiLines", v ? "1" : "0"); window.__VOICE__?.setHindi(v); return v; });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // controls sheet: shown once on the very first visit, then only on F1
  const [showHelp, setShowHelp] = useState(() => !localStorage.getItem("seenControls"));
  const [showStats, setShowStats] = useState(() => localStorage.getItem("showStats") === "1");
  useEffect(() => { localStorage.setItem("seenControls", "1"); }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === "F8" && !IS_TOUCH) { e.preventDefault(); if (!window.__MISSION_EDITOR__?.e.studioOpen) toggleMaker(); }
      else if (e.code === "F1") { e.preventDefault(); setShowHelp((v) => !v); }
      else if (e.code === "F3") { e.preventDefault(); setShowStats((v) => { localStorage.setItem("showStats", v ? "0" : "1"); return !v; }); }
      else if (e.code === "Escape") setShowHelp(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const cheatInputRef = useRef(null);
  const [monstersOn, setMonstersOn] = useState(() => localStorage.getItem("monsters") === "1");
  const toggleMonsters = () => {
    const on = !monstersOn;
    if (window.__LIFE__) window.__LIFE__.setAmbientMonsters(on); else localStorage.setItem("monsters", on ? "1" : "0");
    setMonstersOn(on);
  };

  // the Mission Maker sends him to the studio for a new animation, and gets him back afterwards
  const backTo = useRef(false), studioRef = useRef(false);
  useEffect(() => { const f = () => { backTo.current = true; toggleStudio(true); }; window.addEventListener("open-studio", f); return () => window.removeEventListener("open-studio", f); }, []); // eslint-disable-line
  useEffect(() => { if (!studioOpen && backTo.current) { backTo.current = false; useMissions.setState({ open: true }); } }, [studioOpen]);
  const toggleStudio = (nextState) => {
    if (IS_TOUCH) return;
    const val = typeof nextState === "boolean" ? nextState : !studioRef.current;
    studioRef.current = val;
    if (val) { setCheatOpen(false); useMissions.setState({ open: false }); window.__MISSIONS__?.run && window.__MISSIONS__.stop(); }
    window.__ANIM_STUDIO__?.setOpen(val);
    setStudioOpen(val);
  };

  useEffect(() => {
    const onKey = (e) => {
      const inInput = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "");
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
      window.__CHEATS__?.relock();
    }
    setCheatInput("");
    setCheatOpen(false);
  };

  return (
    <>
      {/* Top-left: clean clock / weather line, small pill buttons. Controls live behind F1, stats behind F3. */}
      <div className="hud-info" style={{ position: "fixed", top: 12, left: 12, userSelect: "none", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ color: "#f8fafc", fontSize: 15, fontWeight: 600, letterSpacing: 0.5, textShadow: "0 1px 3px rgba(0,0,0,0.8)" }}>
          {clockText} <span style={{ color: "#cbd5e1", fontWeight: 400, fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase" }}>· {weatherLabel}</span>
        </div>
        {showStats && <div style={{ color: "#86efac", fontFamily: "monospace", fontSize: 11, marginTop: 2, textShadow: "0 1px 2px #000" }}>FPS {fps} · draw calls {drawCalls}</div>}
        <div style={{ display: "flex", gap: 5, marginTop: 6, flexWrap: "wrap" }}>
          <button onClick={() => setShowHelp((v) => !v)} style={BTN}>Controls [F1]</button>
          <button style={BTN} title="Start or cancel a driving or running time trial" onClick={e => { window.__GAME_STATE__?.trial?.toggle(); e.currentTarget.blur(); }}>Time trial{!IS_TOUCH && " [F4]"}</button>
          <button onClick={(e) => { window.__BAG__?.toggle(); e.currentTarget.blur(); }} style={BTN} title="Wear or put away the side bag">Bag [F2]</button>
          {!IS_TOUCH && <button onClick={() => toggleStudio()} style={BTN}>{studioOpen ? "Close Studio [B]" : "Anim Studio [B]"}</button>}
          {!IS_TOUCH && <button onClick={(e) => { toggleMaker(); e.currentTarget.blur(); }} style={BTN}>Mission Maker [F8]</button>}
          {!IS_TOUCH && <button onClick={cycleGfx} title="Graphics: AUTO adapts to your FPS; LOW / MED / HIGH are fixed; HD keeps full resolution (sharpest, lower FPS)" style={BTN}>
            GFX {gfxMode === "auto" ? "AUTO" : gfxMode === "hd" ? "HD" : ["LOW", "MED", "HIGH"][gfxMode]}{gfxMode === "auto" ? ` · ${["LOW", "MED", "HIGH"][gfxNow]}` : ""}
          </button>}
          <button onClick={() => { document.exitPointerLock?.(); setCheatOpen((p) => !p); setTimeout(() => cheatInputRef.current?.focus(), 20); }} style={BTN}>Cheats [/]</button>
          <button onClick={toggleHindi} style={{ ...BTN, borderColor: hindiOn ? "rgba(74,222,128,0.6)" : "rgba(248,113,113,0.6)" }}>Hindi dialogues [F10]: {hindiOn ? "ON" : "OFF"}</button>
          <button onClick={() => { document.exitPointerLock?.(); useOnline.getState().toggle(); }} style={{ ...BTN, borderColor: "rgba(167,139,250,0.6)" }}>Online [`]</button>
        </div>
      </div>

      {showHelp && (
        <div onClick={() => setShowHelp(false)} style={{ position: "fixed", inset: 0, zIndex: 40, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(2,6,23,0.55)", backdropFilter: "blur(3px)", fontFamily: "system-ui, sans-serif" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(860px, 92vw)", maxHeight: "86vh", overflow: "auto", background: "rgba(15,23,42,0.92)", border: "1px solid rgba(148,163,184,0.25)", borderRadius: 14, padding: "18px 22px", color: "#e2e8f0", boxShadow: "0 20px 60px rgba(0,0,0,0.5)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
              <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1 }}>CONTROLS</div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>F1 / click outside to close · F3 shows FPS</div>
            </div>
            <button onClick={toggleHindi} style={{ ...BTN, marginBottom: 12 }}>NPC Hindi dialogues: {hindiOn ? "ON" : "OFF"} (click to toggle)</button>
            <button onClick={toggleMonsters} style={{ ...BTN, marginBottom: 12, marginLeft: 8 }} title="Cheat codes (DEMON, HORDE...) call them either way">Monsters on their own: {monstersOn ? "ON" : "OFF"} (click to toggle)</button>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: "14px 22px" }}>
              {HELP.map(([title, rows]) => (
                <div key={title}>
                  <div style={{ fontSize: 11, color: "#fbbf24", letterSpacing: 2, marginBottom: 4 }}>{title}</div>
                  {rows.map(([k, d]) => (
                    <div key={k + d} style={{ display: "flex", gap: 8, fontSize: 13, padding: "2px 0" }}>
                      <span style={{ minWidth: 92, color: "#f8fafc", fontFamily: "monospace", fontSize: 12, background: "rgba(148,163,184,0.15)", borderRadius: 4, padding: "0 6px", textAlign: "center" }}>{k}</span>
                      <span style={{ color: "#cbd5e1" }}>{d}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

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
              placeholder="Type cheat (e.g. KUNGFU, BOXING, KARATE, GUNS, NOCOPS)..."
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
                onClick={() => { window.__CHEATS__?.execute(c.code); window.__CHEATS__?.relock(); setCheatOpen(false); }}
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
          position: "fixed", top: 52, right: 16, textAlign: "right",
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

      {moveName && mode === "foot" && !studioOpen && (
        <div className="hud-move" style={{
          position: "fixed", top: "calc(24% + 66px)", right: 32, pointerEvents: "none", textAlign: "right",
          fontFamily: "system-ui, sans-serif", textShadow: "0 2px 8px rgba(0,0,0,0.95)",
        }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: "#f8fafc" }}>{moveName}</div>
          <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: "#7dd3fc" }}>{styleName}</div>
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
              <div style={{ fontSize: "14px", fontWeight: "bold", color: "#38bdf8" }}>{weaponName === "FREE HANDS" && styleName ? `FREE HANDS · ${styleName.toUpperCase()}` : weaponName}</div>
              <div style={{ fontSize: "12px", color: "#ddd", marginTop: 2 }}>
                {weaponName === "FREE HANDS" ? "LMB: Hands | RMB: Kicks | W / A D / S + click: straight / side / uppercut, spin | Shift or Jump + RMB: Flying kick | Y: Next style" : (weaponName === "KATANA" || weaponName === "BLADE OF THE GODS") ? "LMB: Cuts | RMB: Heavy | W / A D / S + click: thrust / side / low, rising | Shift + click: Dash cut | Z: Parry | H: Swap" : `AMMO: ${ammo} | R: Reload | I: Scope | L: Red dot | ; Silencer | V: Melee`}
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
      {MissionMaker && makerOpen && !studioOpen && <Suspense fallback={null}><MissionMaker /></Suspense>}
      <MissionHUD />
      <TrialHUD />
      <Minimap />
      <WorldMap />
      <BusinessPanel />
      <GangPanel />
      <OnlinePanel />
      <TouchControls />
    </>
  );
}
