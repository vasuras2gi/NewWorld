import { useEffect, useRef, useState } from "react";
import { WEAPON_SLOTS, WEAPON_DEFS } from "../entities/WeaponDefs";

// =====================================================================================
//  TouchControls — phone / tablet controls (GTA mobile / PUBG style).
//  Every control is translated into the same keyboard / mouse events the game already
//  understands, so combat, cover, cars, business, gang commands... all work with touch.
//   ON FOOT        left stick + right-side camera drag, FIRE / AIM / JUMP / CROUCH / ROLL / RELOAD,
//                  weapon bar (prev / next / full weapon grid), ENTER CAR
//   CAR (3rd)      brake + gas pedals on the left thumb, steer buttons on the right thumb
//   CAR (1st)      steering wheel (drag to turn) + brake & accelerator pedals  (doctor-driving style)
//   HELI / PLANE   stick + UP / DOWN / BOOST
//  Shown automatically on touch devices; open  ?touch=1  to test on a PC.
// =====================================================================================

const detectTouch = () => {
  try {
    if (new URLSearchParams(window.location.search).has("touch")) return true;
    return (navigator.maxTouchPoints || 0) > 0 && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
};

const WEAPON_KEYS = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal"];
const keyEvt = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true }));
const mouseEvt = (type, button) => window.dispatchEvent(new MouseEvent(type, { button, bubbles: true, cancelable: true }));
const tapKey = (code, ms = 90) => { keyEvt("keydown", code); setTimeout(() => keyEvt("keyup", code), ms); };

const CSS = `
body.touch .hud-info{display:none !important}
body.touch.show-info .hud-info{display:block !important;top:56px !important;left:10px !important;max-width:62vw;z-index:90 !important;font-size:10px !important}
body.touch .hud-minimap{bottom:auto !important;top:8px !important;left:8px !important;transform:scale(.6);transform-origin:top left}
body.touch .hud-health{bottom:auto !important;top:104px !important;left:8px !important;width:96px !important}
body.touch .hud-weapon{bottom:auto !important;left:auto !important;right:8px !important;top:128px !important;transform:none !important;padding:3px 8px !important;font-size:11px}
body.touch .hud-cash{top:96px !important;right:8px !important;font-size:12px !important;padding:2px 8px !important}
body.touch .hud-wanted{top:94px !important;right:92px !important;transform:scale(.6);transform-origin:top right}
body.touch .hud-prompt{bottom:auto !important;top:48px !important;left:112px !important;transform:none !important;font-size:10px !important;padding:3px 8px !important;max-width:40vw;white-space:normal !important;opacity:.92}
body.touch .hud-weapon div:nth-child(2){display:none}
`;

const base = {
  position: "absolute", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "50%",
  color: "#fff", fontFamily: "system-ui, sans-serif", fontWeight: 800, letterSpacing: 0.4, userSelect: "none",
  WebkitUserSelect: "none", touchAction: "none", border: "2px solid rgba(255,255,255,0.5)", textAlign: "center", lineHeight: 1.05,
};

// press-and-hold (down/up) or one-shot (tap) or toggle button; optional drag callback (used by FIRE to also look around)
function Btn({ label, size = 58, style, down, up, tap, toggle, active, onDrag, hot }) {
  const [on, setOn] = useState(false);
  const pid = useRef(null);
  const last = useRef({ x: 0, y: 0 });
  const press = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (pid.current !== null) release({ pointerId: pid.current });
    pid.current = e.pointerId;
    last.current = { x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    setOn(true);
    if (tap) tap(); else if (toggle) toggle(); else down?.();
  };
  const move = (e) => {
    if (pid.current !== e.pointerId || !onDrag) return;
    onDrag(e.clientX - last.current.x, e.clientY - last.current.y);
    last.current = { x: e.clientX, y: e.clientY };
  };
  const release = (e) => {
    if (pid.current !== e.pointerId) return;
    pid.current = null;
    setOn(false);
    if (!tap && !toggle) up?.();
  };
  useEffect(() => {
    const rel = () => { if (pid.current !== null) release({ pointerId: pid.current }); };
    const set = (window.__TC_RELEASE__ = window.__TC_RELEASE__ || new Set());
    set.add(rel);
    return () => set.delete(rel);
  });
  const lit = on || active;
  return (
    <div
      onPointerDown={press} onPointerMove={move} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release} onContextMenu={(e) => e.preventDefault()}
      style={{
        ...base, width: size, height: size, fontSize: size > 80 ? 16 : size >= 58 ? 12 : 10,
        background: lit ? "rgba(34,211,238,0.6)" : hot ? "rgba(185,28,28,0.45)" : "rgba(15,23,42,0.5)",
        borderColor: lit ? "#22d3ee" : hot ? "#f87171" : "rgba(255,255,255,0.5)", transform: lit ? "scale(0.93)" : "none", ...style,
      }}
    >{label}</div>
  );
}

// steering wheel: drag around the centre to turn, springs back to centre on release
function Wheel({ style }) {
  const ang = useRef(0);
  const [shown, setShown] = useState(0);
  const st = useRef({ id: null, cx: 0, cy: 0, a0: 0, base: 0 });
  const keys = useRef({ KeyA: false, KeyD: false });
  const setK = (c, v) => { if (keys.current[c] !== v) { keys.current[c] = v; keyEvt(v ? "keydown" : "keyup", c); } };

  useEffect(() => {
    let tick = 0;
    const iv = setInterval(() => {
      tick++;
      const a = ang.current;
      if (st.current.id === null && Math.abs(a) > 0.5) { ang.current = a * 0.8; setShown(ang.current); } // spring back
      const duty = Math.min(1, Math.max(0, (Math.abs(ang.current) - 7) / 38));
      const pulse = duty > 0 && ((tick % 5) / 5 < duty || duty > 0.9);
      setK("KeyA", pulse && ang.current < 0);
      setK("KeyD", pulse && ang.current > 0);
    }, 40);
    return () => { clearInterval(iv); setK("KeyA", false); setK("KeyD", false); };
  }, []);

  const angle = (e) => Math.atan2(e.clientY - st.current.cy, e.clientX - st.current.cx) * 180 / Math.PI;
  const down = (e) => {
    e.preventDefault(); e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    st.current = { id: e.pointerId, cx: r.left + r.width / 2, cy: r.top + r.height / 2, a0: 0, base: ang.current };
    st.current.a0 = angle(e);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const move = (e) => {
    if (st.current.id !== e.pointerId) return;
    let d = angle(e) - st.current.a0;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    ang.current = Math.max(-130, Math.min(130, st.current.base + d));
    setShown(ang.current);
  };
  const up = (e) => { if (st.current.id === e.pointerId) st.current.id = null; };
  return (
    <div onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      style={{ position: "absolute", width: 190, height: 190, borderRadius: "50%", touchAction: "none", ...style }}>
      <div style={{ width: "100%", height: "100%", borderRadius: "50%", border: "14px solid rgba(30,41,59,0.78)", boxShadow: "inset 0 0 0 3px rgba(255,255,255,0.35), 0 0 0 3px rgba(255,255,255,0.3)", transform: `rotate(${shown}deg)`, position: "relative", boxSizing: "border-box" }}>
        <div style={{ position: "absolute", left: "50%", top: 6, width: 10, height: 26, marginLeft: -5, background: "#facc15", borderRadius: 3 }} />
        <div style={{ position: "absolute", left: 14, right: 14, top: "50%", height: 14, marginTop: -7, background: "rgba(30,41,59,0.78)", borderRadius: 7 }} />
        <div style={{ position: "absolute", left: "50%", top: "50%", width: 54, height: 54, marginLeft: -27, marginTop: -27, borderRadius: "50%", background: "rgba(15,23,42,0.85)", border: "2px solid rgba(255,255,255,0.4)" }} />
      </div>
    </div>
  );
}

export default function TouchControls() {
  const [enabled] = useState(detectTouch);
  const [gs, setGs] = useState({ mode: "foot", fp: false, vehicle: "foot", weapon: "fists", prompt: "" });
  const [auto, setAuto] = useState(() => localStorage.getItem("touchAutoFire") === "1");
  const [gfx, setGfx] = useState(() => Number(localStorage.getItem("touchGfx") ?? 1));
  const autoRef = useRef(auto);
  const autoHeld = useRef(false);
  const [panel, setPanel] = useState(null); // 'crew' | 'weapons' | null
  const [sprintOn, setSprintOn] = useState(false);
  const [info, setInfo] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [sc, setSc] = useState(() => Math.max(0.58, Math.min(1, window.innerHeight / 560)));
  const [vp, setVp] = useState(() => [window.innerWidth, window.innerHeight]);
  const knob = useRef(null);
  const joy = useRef({ id: null, cx: 0, cy: 0, keys: { KeyW: false, KeyA: false, KeyS: false, KeyD: false }, sprint: false });
  const look = useRef({ id: null, x: 0, y: 0 });
  const sprintRef = useRef(false);
  const H = useRef({});
  const modeRef = useRef("foot");

  useEffect(() => {
    if (!enabled) return;
    document.body.classList.add("touch");
    document.documentElement.style.overscrollBehavior = "none";
    document.body.style.overscrollBehavior = "none";
    const t = setInterval(() => {
      if (window.__INPUT__ && !window.__INPUT__.touchMode) window.__INPUT__.setTouchMode(true); // engine may start after this effect
      const g = window.__GAME_STATE__ || {};
      if (g.gfx !== undefined) setGfx((o) => (o === g.gfx ? o : g.gfx));
      modeRef.current = g.mode === "car" ? "car" : "foot";
      setGs((o) => (o.mode === g.mode && o.fp === !!g.fp && o.vehicle === g.vehicle && o.weapon === g.weapon && o.prompt === (g.prompt || "") ? o : { mode: g.mode || "foot", fp: !!g.fp, vehicle: g.vehicle || "foot", weapon: g.weapon || "fists", prompt: g.prompt || "" }));
      setPortrait(window.innerHeight > window.innerWidth);
      setSc(Math.max(0.58, Math.min(1, window.innerHeight / 560)));
      setVp((o) => (o[0] === window.innerWidth && o[1] === window.innerHeight ? o : [window.innerWidth, window.innerHeight]));
    }, 300);
    // auto-fire: hold the trigger while a hostile is in front of the camera
    const af = setInterval(() => {
      const g = window.__GAME_STATE__ || {};
      const gun = WEAPON_DEFS[g.weapon]?.isGun;
      const want = autoRef.current && g.mode !== "car" && gun && g.enemyNear;
      if (want && !autoHeld.current) { autoHeld.current = true; mouseEvt("mousedown", 0); }
      else if (!want && autoHeld.current) { autoHeld.current = false; mouseEvt("mouseup", 0); }
    }, 100);
    window.__SETQUALITY__?.(Number(localStorage.getItem("touchGfx") ?? 1));
    // Raw TouchEvent handling for the stick + look pad: every event is reconciled against e.touches,
    // so a lost touchend / cancelled gesture can never leave the stick or camera "stuck".
    const zoneOf = (t) => t.target?.closest?.("[data-tc]")?.dataset.tc;
    const ts = (e) => {
      for (const t of e.changedTouches) {
        const z = zoneOf(t);
        if (z === "joy" && joy.current.id === null) {
          joy.current.id = "t"; joy.current.tid = t.identifier; joy.current.cx = t.clientX; joy.current.cy = t.clientY;
          H.current.joyXY(t.clientX, t.clientY); e.preventDefault();
        } else if (z === "look") {
          look.current = { id: "t", tid: t.identifier, x: t.clientX, y: t.clientY }; e.preventDefault();
        }
      }
    };
    const tm = (e) => {
      for (const t of e.changedTouches) {
        if (joy.current.id === "t" && joy.current.tid === t.identifier) { H.current.joyXY(t.clientX, t.clientY); e.preventDefault(); }
        const l = look.current;
        if (l.id === "t" && l.tid === t.identifier) {
          H.current.lookBy(t.clientX - l.x, t.clientY - l.y); l.x = t.clientX; l.y = t.clientY; e.preventDefault();
        }
      }
    };
    const allUp = (e) => {
      const ids = Array.from(e.touches || []).map((t) => t.identifier);
      if (joy.current.id === "t" && !ids.includes(joy.current.tid)) H.current.joyRelease();
      if (look.current.id === "t" && !ids.includes(look.current.tid)) look.current.id = null;
      if (!ids.length) window.__TC_RELEASE__?.forEach((f) => f());
    };
    const reset = () => { H.current.joyRelease(); look.current.id = null; window.__TC_RELEASE__?.forEach((f) => f()); };
    window.addEventListener("touchstart", ts, { passive: false });
    window.addEventListener("touchmove", tm, { passive: false });
    window.addEventListener("touchend", allUp);
    window.addEventListener("touchcancel", allUp);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", reset);
    const blockMenu = (e) => e.preventDefault();
    window.addEventListener("contextmenu", blockMenu);
    return () => { clearInterval(t); clearInterval(af); window.removeEventListener("touchstart", ts); window.removeEventListener("touchmove", tm); window.removeEventListener("touchend", allUp); window.removeEventListener("touchcancel", allUp); window.removeEventListener("blur", reset); document.removeEventListener("visibilitychange", reset); window.removeEventListener("contextmenu", blockMenu); document.body.classList.remove("touch"); window.__INPUT__?.setTouchMode(false); };
  }, [enabled]);

  useEffect(() => { document.body.classList.toggle("show-info", info); }, [info]);
  useEffect(() => { autoRef.current = auto; localStorage.setItem("touchAutoFire", auto ? "1" : "0"); }, [auto]);
  const cycleGfx = () => { const n = (gfx + 1) % 3; setGfx(n); localStorage.setItem("touchGfx", String(n)); window.__SETQUALITY__?.(n, true); };

  if (!enabled) return null;

  const inCar = gs.mode === "car";
  const air = inCar && gs.vehicle === "air";
  const driving = inCar && !air;
  const wheelMode = driving && gs.fp; // first-person driving = steering wheel (doctor driving style)

  // ---------------- left stick -> WASD ----------------
  const setKey = (code, v) => {
    const j = joy.current;
    if (j.keys[code] === v) return;
    j.keys[code] = v;
    keyEvt(v ? "keydown" : "keyup", code);
  };
  const setSprint = (v) => {
    const j = joy.current;
    if (j.sprint === v) return;
    j.sprint = v;
    keyEvt(v ? "keydown" : "keyup", "ShiftLeft");
  };
  // thumb-stick maths (shared by touch + mouse paths)
  const joyXY = (x, y) => {
    const j = joy.current;
    let dx = x - j.cx, dy = y - j.cy;
    const R = 62 * sc, len = Math.hypot(dx, dy);
    const nx = dx / R, ny = dy / R;
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    if (knob.current) knob.current.style.transform = `translate(${dx / sc}px, ${dy / sc}px)`;
    const m = Math.hypot(nx, ny);
    setKey("KeyW", ny < -0.32); setKey("KeyS", ny > 0.32);
    setKey("KeyA", nx < -0.32); setKey("KeyD", nx > 0.32);
    setSprint(sprintRef.current || (m > 1.05 && ny < -0.2 && modeRef.current === "foot"));
  };
  const joyRelease = () => {
    joy.current.id = null;
    if (knob.current) knob.current.style.transform = "translate(0,0)";
    for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) setKey(k, false);
    setSprint(sprintRef.current);
  };
  const lookBy = (dx, dy) => window.__INPUT__?.addLook(dx * 1.8, dy * 1.8);
  // mouse path only (PC testing with ?touch=1); real touches use the TouchEvent path in the effect
  const joyStart = (e) => {
    if (e.pointerType === "touch") return;
    e.preventDefault();
    joy.current.id = e.pointerId; joy.current.cx = e.clientX; joy.current.cy = e.clientY;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    joyXY(e.clientX, e.clientY);
  };
  const joyMove = (e) => { if (e.pointerType !== "touch" && joy.current.id === e.pointerId) joyXY(e.clientX, e.clientY); };
  const joyEnd = (e) => { if (e.pointerType !== "touch" && joy.current.id === e.pointerId) joyRelease(); };
  const lookStart = (e) => {
    if (e.pointerType === "touch") return;
    look.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const lookMove = (e) => {
    const l = look.current;
    if (e.pointerType === "touch" || l.id !== e.pointerId) return;
    lookBy(e.clientX - l.x, e.clientY - l.y);
    l.x = e.clientX; l.y = e.clientY;
  };
  const lookEnd = (e) => { if (e.pointerType !== "touch" && look.current.id === e.pointerId) look.current.id = null; };
  H.current = { joyXY, joyRelease, lookBy };

  const K = (code) => ({ down: () => keyEvt("keydown", code), up: () => keyEvt("keyup", code) });
  const T = (code) => ({ tap: () => tapKey(code) });
  const M = (b) => ({ down: () => mouseEvt("mousedown", b), up: () => mouseEvt("mouseup", b) });
  const closeAll = () => { tapKey("Escape"); window.__MAP__?.setOpen(false); setPanel(null); };
  const cmd = (d) => window.__GANG__?.quickCommand(d);

  // ---------------- weapons ----------------
  const inv = window.__GAME_STATE__?.inv || {};
  const owned = (id) => inv[id] === Infinity || (inv[id] || 0) > 0;
  const ownedIdx = WEAPON_SLOTS.map((id, i) => (owned(id) ? i : -1)).filter((i) => i >= 0);
  const curIdx = Math.max(0, WEAPON_SLOTS.indexOf(gs.weapon));
  const cycleWeapon = (dir) => {
    if (!ownedIdx.length) return;
    const pos = ownedIdx.indexOf(curIdx);
    const next = ownedIdx[((pos < 0 ? 0 : pos) + dir + ownedIdx.length) % ownedIdx.length];
    tapKey(WEAPON_KEYS[next]);
  };
  const wname = (id) => (WEAPON_DEFS[id]?.name || id).replace("9MM ", "");

  const joyLeft = 28;
  return (
    <div
      style={{ position: "fixed", left: 0, bottom: 0, width: vp[0] / sc, height: vp[1] / sc, transform: `scale(${sc})`, transformOrigin: "0 100%", zIndex: 30, pointerEvents: "none", touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <style>{CSS}</style>
      {portrait && (
        <div style={{ position: "absolute", top: 0, left: 0, right: 0, padding: "10px 14px", textAlign: "center", background: "rgba(0,0,0,0.78)", color: "#facc15", fontFamily: "system-ui", fontSize: 14, zIndex: 5 }}>
          Rotate your phone to landscape for the best view
        </div>
      )}

      {/* look pad (right 62%) */}
      <div data-tc="look"
        onPointerDown={lookStart} onPointerMove={lookMove} onPointerUp={lookEnd} onPointerCancel={lookEnd} onLostPointerCapture={lookEnd}
        style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: "62%", pointerEvents: "auto", touchAction: "none" }}
      />

      {/* ================= LEFT SIDE ================= */}
      {!driving && (
        <div data-tc="joy"
          onPointerDown={joyStart} onPointerMove={joyMove} onPointerUp={joyEnd} onPointerCancel={joyEnd} onLostPointerCapture={joyEnd}
          style={{ position: "absolute", left: 0, bottom: 0, width: 270, height: 250, pointerEvents: "auto", touchAction: "none" }}
        >
          <div style={{ position: "absolute", left: joyLeft, bottom: 28, width: 150, height: 150, borderRadius: "50%", background: "rgba(15,23,42,0.35)", border: "2px solid rgba(255,255,255,0.4)", pointerEvents: "none" }}>
            <div ref={knob} style={{ position: "absolute", left: 47, top: 47, width: 56, height: 56, borderRadius: "50%", background: "rgba(34,211,238,0.55)", border: "2px solid #22d3ee", pointerEvents: "none" }} />
          </div>
        </div>
      )}
      <div style={{ pointerEvents: "auto" }}>
        {!inCar && (
          <>
            <Btn label={sprintOn ? "RUN ON" : "RUN"} size={50} style={{ left: joyLeft + 4, bottom: 188 }} active={sprintOn}
              toggle={() => { sprintRef.current = !sprintRef.current; setSprintOn(sprintRef.current); setSprint(sprintRef.current); }} />
            <Btn label="CROUCH" size={50} style={{ left: joyLeft + 64, bottom: 196 }} {...T("KeyC")} />
          </>
        )}

        {/* car: pedals on the LEFT thumb, steering on the RIGHT thumb */}
        {driving && (
          <>
            <Btn label="BRAKE / REVERSE" size={96} style={{ left: 22, bottom: 24, width: 92, height: 116, borderRadius: 20, fontSize: 12, background: "rgba(185,28,28,0.5)", borderColor: "#f87171" }} {...K("KeyS")} />
            <Btn label="GAS" size={96} style={{ left: 122, bottom: 24, width: 96, height: 168, borderRadius: 20, fontSize: 15, background: "rgba(21,128,61,0.5)", borderColor: "#4ade80" }} {...K("KeyW")} />
            <Btn label="HAND BRAKE" size={52} style={{ left: 28, bottom: 154, fontSize: 9 }} {...K("Space")} />
            <Btn label="NITRO" size={52} style={{ left: 232, bottom: 40 }} {...K("ShiftLeft")} />
          </>
        )}
        {driving && !wheelMode && (
          <>
            <Btn label="◀" size={108} style={{ right: 142, bottom: 26, borderRadius: 22, fontSize: 34 }} {...K("KeyA")} />
            <Btn label="▶" size={108} style={{ right: 24, bottom: 26, borderRadius: 22, fontSize: 34 }} {...K("KeyD")} />
          </>
        )}
        {wheelMode && <Wheel style={{ right: 24, bottom: 14 }} />}
        {air && (
          <>
            <Btn label="BOOST" size={52} style={{ left: joyLeft + 4, bottom: 188 }} {...K("ShiftLeft")} />
            <Btn label="STRAFE L" size={46} style={{ left: joyLeft + 62, bottom: 196, fontSize: 9 }} {...K("KeyQ")} />
            <Btn label="STRAFE R" size={46} style={{ left: joyLeft + 114, bottom: 196, fontSize: 9 }} {...K("KeyE")} />
          </>
        )}

        {/* ================= RIGHT SIDE ================= */}
        {!inCar && (
          <>
            <Btn label="FIRE / PUNCH" size={96} hot style={{ right: 34, bottom: 34 }} {...M(0)} onDrag={lookBy} />
            <Btn label="AIM / KICK" size={64} style={{ right: 142, bottom: 118 }} {...M(2)} onDrag={lookBy} />
            <Btn label="JUMP" size={62} style={{ right: 30, bottom: 148 }} {...K("Space")} />
            <Btn label="ROLL" size={52} style={{ right: 142, bottom: 34 }} {...T("KeyX")} />
            <Btn label="RELOAD" size={46} style={{ right: 204, bottom: 84 }} {...T("KeyR")} />
            <Btn label="MELEE" size={46} style={{ right: 214, bottom: 140 }} {...K("KeyV")} />
            <Btn label="COVER" size={46} style={{ right: 28, bottom: 216 }} {...T("KeyQ")} />
            <Btn label="GUARD" size={46} style={{ right: 84, bottom: 224 }} {...K("KeyZ")} />
            <Btn label="DUCK" size={46} style={{ right: 208, bottom: 202 }} {...T("CombatDuck")} />
            {gs.prompt.startsWith("[E]") && <Btn label={gs.prompt.startsWith("[E] Buy") ? "BUY" : "PICK UP"} size={62} hot style={{ right: 140, bottom: 196, borderColor: "#facc15", background: "rgba(161,98,7,0.7)" }} {...T("KeyE")} />}
            {gs.prompt.startsWith("[F]") && <Btn label={/Steal/.test(gs.prompt) ? "STEAL CAR" : "GET IN CAR"} size={68} style={{ right: 262, bottom: 150, fontSize: 11, borderColor: "#4ade80", background: "rgba(21,128,61,0.7)" }} {...T("KeyF")} />}
            {gs.prompt.startsWith("[G]") && <Btn label="FINISH" size={62} hot style={{ right: 262, bottom: 224 }} {...T("KeyG")} />}
          </>
        )}

        {inCar && (
          <>
            {air && (
              <>
                <Btn label="UP" size={70} style={{ right: 30, bottom: 120 }} {...K("Space")} />
                <Btn label="DOWN" size={70} style={{ right: 30, bottom: 36 }} {...K("KeyC")} />
              </>
            )}
            {driving && (
              <>
                <Btn label="GEAR +" size={44} style={{ right: 24, bottom: wheelMode ? 214 : 148 }} {...T("KeyE")} />
                <Btn label="GEAR -" size={44} style={{ right: 76, bottom: wheelMode ? 214 : 148 }} {...T("KeyQ")} />
                <Btn label="GEARBOX" size={44} style={{ right: 128, bottom: wheelMode ? 214 : 148, fontSize: 8 }} {...T("KeyM")} />
              </>
            )}
            <Btn label="VIEW" size={50} style={{ right: air ? 120 : 246, bottom: 40 }} {...T("Tab")} />
            <Btn label="EXIT CAR" size={58} style={{ right: air ? 120 : 246, bottom: 100, fontSize: 10, borderColor: "#4ade80" }} {...T("KeyF")} />
          </>
        )}

        {/* ================= TOP BAR ================= */}
        {!inCar && (
          <div style={{ position: "absolute", top: 8, right: 8, display: "flex", gap: 6, alignItems: "center" }}>
            <div onPointerDown={(e) => { e.preventDefault(); cycleWeapon(-1); }} style={{ ...base, position: "relative", width: 34, height: 40, borderRadius: 8, fontSize: 18, background: "rgba(15,23,42,0.6)" }}>◀</div>
            <div onPointerDown={(e) => { e.preventDefault(); setPanel(panel === "weapons" ? null : "weapons"); }} style={{ ...base, position: "relative", minWidth: 88, height: 40, borderRadius: 10, padding: "0 8px", fontSize: 11, background: panel === "weapons" ? "rgba(34,211,238,0.55)" : "rgba(15,23,42,0.6)", borderColor: "#facc15" }}>{wname(gs.weapon)}</div>
            <div onPointerDown={(e) => { e.preventDefault(); cycleWeapon(1); }} style={{ ...base, position: "relative", width: 34, height: 40, borderRadius: 8, fontSize: 18, background: "rgba(15,23,42,0.6)" }}>▶</div>
          </div>
        )}
        <div style={{ position: "absolute", top: inCar ? 8 : 56, right: 8, display: "flex", gap: 6 }}>
          {[
            ["MAP", () => tapKey("KeyM")], ["BIZ", () => tapKey("KeyJ")], ["EMPIRE", () => tapKey("KeyP")],
            ["CREW", () => setPanel(panel === "crew" ? null : "crew")], ["RECRUIT", () => tapKey("KeyK")], ["SWORD", () => tapKey("KeyH")],
          ].map(([t, f]) => (
            <div key={t} onPointerDown={(e) => { e.preventDefault(); f(); }} style={{ ...base, position: "relative", width: 44, height: 36, borderRadius: 8, fontSize: 9, background: "rgba(15,23,42,0.6)" }}>{t}</div>
          ))}
        </div>
        {/* camera: distance in / out + cinematic follow */}
        <div style={{ position: "absolute", top: 142, left: 8, display: "flex", flexDirection: "column", gap: 6 }}>
          <div onPointerDown={(e) => { e.preventDefault(); window.__CAM__?.zoom(-0.14); }} style={{ ...base, position: "relative", width: 40, height: 34, borderRadius: 10, fontSize: 9, background: "rgba(15,23,42,0.6)" }}>CAM<br />NEAR</div>
          <div onPointerDown={(e) => { e.preventDefault(); window.__CAM__?.zoom(0.14); }} style={{ ...base, position: "relative", width: 40, height: 34, borderRadius: 10, fontSize: 9, background: "rgba(15,23,42,0.6)" }}>CAM<br />FAR</div>
          <div onPointerDown={(e) => { e.preventDefault(); window.__CAM__?.cine(); }} style={{ ...base, position: "relative", width: 40, height: 34, borderRadius: 10, fontSize: 9, background: window.__GAME_STATE__?.cine ? "rgba(34,211,238,0.6)" : "rgba(15,23,42,0.6)" }}>CINE<br />{window.__GAME_STATE__?.cine ? "ON" : "OFF"}</div>
        </div>
        <div style={{ position: "absolute", top: 8, left: 112, display: "flex", gap: 6 }}>
          <div onPointerDown={(e) => { e.preventDefault(); setInfo((v) => !v); }} style={{ ...base, position: "relative", width: 40, height: 36, borderRadius: 18, fontSize: 16, fontStyle: "italic", background: info ? "rgba(34,211,238,0.6)" : "rgba(15,23,42,0.6)" }}>i</div>
          <div onPointerDown={(e) => { e.preventDefault(); try { document.documentElement.requestFullscreen?.(); screen.orientation?.lock?.("landscape").catch(() => {}); } catch { /* ignore */ } }} style={{ ...base, position: "relative", width: 40, height: 36, borderRadius: 18, fontSize: 9, background: "rgba(15,23,42,0.6)" }}>FULL</div>
          <div onPointerDown={(e) => { e.preventDefault(); tapKey("Slash"); }} style={{ ...base, position: "relative", width: 46, height: 36, borderRadius: 18, fontSize: 9, background: "rgba(88,28,135,0.7)" }}>CHEAT</div>
          {!inCar && <div onPointerDown={(e) => { e.preventDefault(); setAuto((v) => !v); }} style={{ ...base, position: "relative", width: 58, height: 36, borderRadius: 18, fontSize: 9, background: auto ? "rgba(185,28,28,0.75)" : "rgba(15,23,42,0.6)", borderColor: auto ? "#f87171" : undefined }}>AUTO FIRE<br />{auto ? "ON" : "OFF"}</div>}
          <div onPointerDown={(e) => { e.preventDefault(); cycleGfx(); }} style={{ ...base, position: "relative", width: 50, height: 36, borderRadius: 18, fontSize: 9, background: "rgba(15,23,42,0.6)" }}>GFX<br />{["LITE", "MED", "HIGH"][gfx]}</div>
        </div>
      </div>

      {/* weapon grid */}
      {panel === "weapons" && !inCar && (
        <div style={{ position: "absolute", right: 8, top: 54, width: 330, padding: 8, background: "rgba(3,10,20,0.92)", border: "1px solid #facc15", borderRadius: 12, pointerEvents: "auto", display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
          {WEAPON_SLOTS.map((id, i) => {
            const has = owned(id);
            return (
              <div key={id} onPointerDown={(e) => { e.preventDefault(); if (has) { tapKey(WEAPON_KEYS[i]); setPanel(null); } }}
                style={{ padding: "8px 4px", textAlign: "center", fontFamily: "system-ui", fontSize: 11, fontWeight: 700, borderRadius: 8, touchAction: "none", userSelect: "none",
                  color: has ? "#fff" : "#64748b", background: gs.weapon === id ? "#0e7490" : has ? "#1e293b" : "#0b1220", border: "1px solid " + (gs.weapon === id ? "#22d3ee" : "#334155") }}>
                <div style={{ opacity: 0.6, fontSize: 9 }}>{i + 1}</div>{wname(id)}
                {has && Number.isFinite(inv[id]) && <div style={{ fontSize: 9, color: "#fde68a" }}>ammo {inv[id]}</div>}
              </div>
            );
          })}
        </div>
      )}

      {/* gang quick-command pad */}
      {panel === "crew" && (
        <div style={{ position: "absolute", right: 8, top: 100, width: 240, padding: 8, background: "rgba(3,10,20,0.9)", border: "1px solid #22d3ee", borderRadius: 12, pointerEvents: "auto", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {[["1", "FOLLOW"], ["2", "HOLD"], ["3", "GUARD"], ["4", "GET IN CAR"], ["5", "CONVOY"], ["6", "ATTACK"], ["7", "STEAL"], ["8", "RAID TURF"], ["9", "CEASEFIRE"], ["0", "TO WAYPOINT"]].map(([d, t]) => (
            <div key={d} onPointerDown={(e) => { e.preventDefault(); cmd(d); }}
              style={{ padding: "9px 4px", textAlign: "center", fontFamily: "system-ui", fontSize: 12, fontWeight: 700, color: "#e2f8ff", background: "#0e7490", borderRadius: 8, touchAction: "none", userSelect: "none" }}>{t}</div>
          ))}
          <div onPointerDown={(e) => { e.preventDefault(); tapKey("KeyU"); setPanel(null); }}
            style={{ gridColumn: "1 / span 2", padding: "9px 4px", textAlign: "center", fontFamily: "system-ui", fontSize: 12, fontWeight: 700, color: "#fff", background: "#1e293b", border: "1px solid #475569", borderRadius: 8 }}>FULL CREW MENU</div>
        </div>
      )}

      {/* always-available close / back */}
      <div
        onPointerDown={(e) => { e.preventDefault(); closeAll(); }}
        style={{ position: "fixed", left: "50%", bottom: 8, transform: "translateX(-50%)", zIndex: 80, pointerEvents: "auto", padding: "5px 16px", borderRadius: 16, background: "rgba(127,29,29,0.85)", color: "#fff", fontFamily: "system-ui", fontSize: 11, fontWeight: 700, border: "1px solid #fca5a5", touchAction: "none" }}
      >CLOSE MENU</div>
    </div>
  );
}
