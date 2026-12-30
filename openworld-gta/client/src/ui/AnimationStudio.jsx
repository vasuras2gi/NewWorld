import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { animLibrary, CURVE_PRESETS, POSE_TEMPLATES } from "../animation/AnimationClips";
import { combos } from "../animation/Combos";
import { FIGHT_STYLES } from "../animation/FightStyles";
import { blank, closeLoop, full, keyAt, length, LIMBS, mirrored, moveKey, newId, onFloor, stretch, toClip, toEdit } from "../animation/clipEdit";
import { download, takeAssets } from "../missions/store";
import { Check, ClipField, ClipList, Group, Labeled, Num } from "./studioKit";
import "./studio.css";

const A = () => window.__ANIM_STUDIO__, own = (id) => id.startsWith("custom_"), DEG = 180 / Math.PI;
const POSES = "openworld_poses_v1", readPoses = () => { try { return JSON.parse(localStorage.getItem(POSES) || "[]"); } catch { return []; } };
const PARTS = { pelvis: "Kamar", spine: "Peeth", head: "Sir", leftArm: "Ulta kandha", rightArm: "Seedha kandha", lElbow: "Ulti kohni", rElbow: "Seedhi kohni", leftLeg: "Ulti jaangh", rightLeg: "Seedhi jaangh", lKnee: "Ulta ghutna", rKnee: "Seedha ghutna" };
const PULL = { pelvis: "Kamar", lHand: "Ulta haath", rHand: "Seedha haath", lFoot: "Ulta pair", rFoot: "Seedha pair" }, HOLDS = { lHand: "leftArm", rHand: "rightArm", lFoot: "leftLeg", rFoot: "rightLeg" };
const KINDS = [["scene", "Scene / ishaara"], ["combat", "Maar (punch, kick)"], ["action", "Action (flip, dodge)"], ["impact", "Chot khaane wali"]];
const SPEEDS = { linear: "Ek jaisi", smooth: "Aaram se", fastOut: "Jhatke se", fastIn: "Dheere shuru", overshoot: "Aage nikal ke", anticipate: "Peeche khinch ke" };
const TAKEN = { KeyW: "chalna", KeyA: "chalna", KeyS: "chalna", KeyD: "chalna", Space: "jump", ShiftLeft: "daudna", KeyC: "jhukna", KeyX: "roll", KeyE: "uthana", KeyQ: "cover", KeyF: "gaadi", KeyV: "maarna", KeyZ: "guard", KeyH: "talwar", KeyI: "scope", KeyL: "red dot", KeyR: "reload", KeyM: "map", KeyJ: "business", KeyP: "empire", KeyY: "fighting style", KeyU: "crew", KeyG: "finisher", KeyK: "recruit", KeyT: "game", KeyO: "game", KeyB: "ye studio", Tab: "camera", Slash: "cheats", Backquote: "online", Semicolon: "silencer" };
const keyName = (c) => c.replace(/^Key|^Digit/, "").replace("Numpad", "Num ");
const isStrike = (E) => E.category === "combat";
const HITTERS = ["mine", "combat"];

/** Waits for the next key and hands its code over. */
function KeyPick({ value, onPick, onClear, say }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const f = (e) => {
      e.preventDefault(); e.stopImmediatePropagation(); setOn(false);
      if (e.code === "Escape") return;
      if (TAKEN[e.code] || /^(F\d|Digit|Arrow|Enter|Control|Meta)/.test(e.code)) { say(`${keyName(e.code)} game me pehle se lagi hai (${TAKEN[e.code] || "game"}). Khaali keys: N  ,  .  '  -  =  aur Numpad`); return; }
      onPick(e.code);
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [on]); // eslint-disable-line
  return <div className="row"><button className={on ? "on grow" : "grow"} onClick={() => setOn(!on)}>{on ? "Koi key dabao (Esc: rehne do)" : value ? `Game me key: ${keyName(value)}` : "Game me key lagao"}</button>{value && !on && <button className="quiet danger" aria-label="Key hatao" onClick={onClear}>✕</button>}</div>;
}
/** One key, one job. */
function giveKey(code, { clip, combo }) {
  for (const c of combos.list()) if (c.key === code && c.id !== combo?.id) combos.add({ ...c, key: "" });
  for (const [k, id] of Object.entries(animLibrary.bindings.keys)) if (k === code || (clip && id === clip)) animLibrary.unbindKey(k);
  if (clip) animLibrary.bindKey(code, clip); else combos.add({ ...combo, key: code });
}

// ==================================================================== timeline
function Timeline({ E, sel, headRef, onScrub, onSel, onKey, onHit }) {
  const ref = useRef(null), D = length(E), W = useRef(1), held = useRef(null);
  if (!held.current) W.current = Math.max(1, D * 1.18);
  const span = W.current, at = (s) => `${(s / span) * 100}%`, sec = (e) => { const r = ref.current.getBoundingClientRect(); return Math.max(0, Math.min(span, ((e.clientX - r.left) / r.width) * span)); };
  const drag = (e, fn) => {
    e.preventDefault(); e.stopPropagation(); held.current = true;
    const mv = (x) => fn(sec(x)), up = () => { held.current = null; window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); onScrub(null); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up);
  };
  const step = span <= 1.6 ? 0.1 : span <= 4 ? 0.25 : span <= 8 ? 0.5 : 1;
  return (
    <div className="track" ref={ref} onPointerDown={(e) => { const go = (s) => onScrub(Math.min(s, D)); go(sec(e)); drag(e, go); }}>
      {Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => <div key={i} className="tick" style={{ left: at(i * step) }}><span>{+(i * step).toFixed(2)}</span></div>)}
      <div className="past" style={{ left: at(D) }} />
      {E.hits.map((h, i) => <div key={`h${i}`} className="hit" style={{ left: at(h) }} title="Yahan maar lagti hai. Kheench ke badlo" onPointerDown={(e) => drag(e, (s) => onHit(i, Math.min(D - 0.02, s)))} />)}
      <div className="head" ref={headRef} />
      {E.keys.map((k, i) => <button key={i} className={`k${i === sel ? " on" : ""}`} style={{ left: at(k.s) }} aria-label={`Pose ${i + 1}, ${k.s.toFixed(2)} second`} onPointerDown={(e) => { onSel(i); drag(e, (s) => onKey(i, s)); }} />)}
    </div>
  );
}

// ==================================================================== combos
function Combos({ say, run, busy, stamp, bump }) {
  const list = combos.list(), [id, setId] = useState(list[0]?.id || null), c = list.find((x) => x.id === id);
  const save = (o) => { if (!combos.add({ ...c, ...o })) say("Save nahi hua: browser ka storage band hai"); bump(); };
  const make = () => { const n = { id: `combo_${Date.now().toString(36)}`, name: `Combo ${list.length + 1}`, moves: ["punch_jab", "punch_cross", "kick_roundhouse"], key: "" }; combos.add(n); setId(n.id); bump(); };
  const move = (i, d) => { const m = [...c.moves]; [m[i], m[i + d]] = [m[i + d], m[i]]; save({ moves: m }); };
  const use = () => { const p = window.__MISSIONS__?.e.player; if (p?.setFightStyle(c.id, false)) say(`Ab mouse se "${c.name}" ke move chalenge. Y dabane par purane style wapas`); };
  return <>
    <div className="wrap" style={{ marginBottom: 10 }}>{list.map((x) => <button key={x.id} className={x.id === id ? "on" : ""} onClick={() => setId(x.id)}>{x.name}</button>)}<button onClick={make}>+ Naya combo</button></div>
    {!c && <p>Combo matlab ek ke baad ek lagne wale moves. Banao, dummy par test karo, phir ek key laga do: har baar dabane par agla move lagega.</p>}
    {c && <>
      <Labeled label="Naam"><input type="text" value={c.name} onChange={(e) => save({ name: e.target.value })} /></Labeled>
      {c.moves.map((m, i) => <div className="row" key={i} style={{ marginBottom: 4 }}><span className="num">{i + 1}</span><span className="grow cut">{animLibrary.clips[m]?.name || "(delete ho chuka)"}</span><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => move(i, -1)}>↑</button><button className="quiet" aria-label="Neeche" disabled={i === c.moves.length - 1} onClick={() => move(i, 1)}>↓</button><button className="quiet danger" aria-label="Hatao" disabled={c.moves.length < 2} onClick={() => save({ moves: c.moves.filter((_, j) => j !== i) })}>✕</button></div>)}
      <div className="row" style={{ margin: "10px 0" }}><button className="go grow" disabled={busy} onClick={() => run(c.moves)}>Dummy par chalao</button></div>
      <KeyPick value={c.key} say={say} onPick={(k) => { giveKey(k, { combo: c }); bump(); say(`Game me ${keyName(k)} dabate raho: har baar agla move`); }} onClear={() => save({ key: "" })} />
      <div className="row" style={{ margin: "6px 0 4px" }}><button className="grow" onClick={use}>Isi style se lado</button><button className="quiet danger" onClick={() => { combos.remove(c.id); if (window.__MISSIONS__?.e.player.fightStyle === c.id) window.__MISSIONS__.e.player.setFightStyle("freestyle", false); setId(null); bump(); }}>Combo delete</button></div>
      <p style={{ fontSize: 12 }}>Mission Maker me bhi ye style kisi bhi aadmi ko de sakte ho.</p>
      <h3>Move jodo {c.moves.length >= 12 && "(12 poore ho gaye)"}</h3><ClipList only={HITTERS} stamp={stamp} height={230} onPick={(m) => c.moves.length < 12 && save({ moves: [...c.moves, m] })} />
    </>}
  </>;
}

// ==================================================================== pose of one moment
function Sliders({ part, pose, set }) {
  const bone = HOLDS[part] || part, bend = /Elbow|Knee/.test(bone), R = bone === "pelvis" || bone === "spine" ? 360 : 170;
  const names = bend ? ["Mudna"] : bone === "head" ? ["Upar / neeche", "Dayen / bayen", "Jhukana"] : ["Aage / peeche", "Ghumana", "Side me"];
  const line = (k, label, v, min, max, step, fn, unit) => <label key={k} className="row" style={{ marginBottom: 5 }}><span className="soft" style={{ width: 92, flex: "none" }}>{label}</span><input type="range" min={min} max={max} step={step} value={v} onChange={(e) => fn(+e.target.value)} /><span style={{ width: 44, textAlign: "right", flex: "none" }}>{unit === "°" ? Math.round(v) : v.toFixed(2)}{unit}</span></label>;
  return <>
    {bone === "pelvis" && [["pelvisY", "Oonchai", 0.1, 2.4], ["pelvisZ", "Aage / peeche", -1.5, 1.5], ["pelvisX", "Dayen / bayen", -1.5, 1.5]].map(([k, n, a, b]) => line(k, n, pose[k], a, b, 0.01, (v) => set((p) => { p[k] = v; }), "m"))}
    {names.map((n, i) => line(i, n, pose[bone][i] * DEG, -R, R, 1, (v) => set((p) => { p[bone][i] = v / DEG; }), "°"))}
  </>;
}

export default function AnimationStudio({ open, onClose }) {
  const [E, setE] = useState(() => toEdit(animLibrary.getClip("punch_uppercut"), (c, t) => A().sample(c, t)));
  const [time, setTime] = useState(0), [playing, setPlaying] = useState(false), [again, setAgain] = useState(true), [speed, setSpeed] = useState(1), [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("clips"), [part, setPart] = useState("rHand"), [ik, setIk] = useState(true), [pin, setPin] = useState(true), [toast, setToast] = useState(""), [stamp, setStamp] = useState(0), [ask, setAsk] = useState(false), [poses, setPoses] = useState(readPoses), [held, setHeld] = useState(null);
  const S = useRef({ undo: [], redo: [], tag: "", tagT: 0, dirty: false }), headRef = useRef(null), clockRef = useRef(null), spanRef = useRef(1), toastT = useRef(0), file = useRef(null), alive = useRef(true);
  const clip = useMemo(() => toClip(E), [E]), D = length(E), target = E.category === "impact" ? "dummy" : "player";
  const sel = E.keys.findIndex((k) => Math.abs(k.s - time) < 0.012);
  Object.assign(S.current, { E, clip, time, target });
  spanRef.current = Math.max(1, D * 1.18);
  const bump = () => setStamp((n) => n + 1);
  const say = useCallback((t) => { setToast(t); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(""), 4200); }, []);

  const poseAt = (s) => { const { E: q, clip: c } = S.current, k = q.keys.find((x) => Math.abs(x.s - s) < 0.012); return k ? k.pose : full(A().sample(c, s / length(q))); };
  const show = (s) => {
    A().setManualPose(poseAt(s), S.current.target);
    if (headRef.current) headRef.current.style.left = `${(s / spanRef.current) * 100}%`;
    if (clockRef.current) clockRef.current.textContent = s.toFixed(2);
  };

  /** Every change goes through here: it can be undone, and the game's own animations are copied first. */
  const edit = (fn, tag = "") => {
    const X = S.current, now = performance.now(), n = structuredClone(X.E);
    fn(n);
    if (!own(n.id)) { n.id = newId(n.name); n.name = `${n.name} (meri)`.slice(0, 40); say("Game wali animation waisi hi hai. Ye tumhari apni copy ban gayi."); }
    if (!(tag && tag === X.tag && now - X.tagT < 900)) { X.undo.push(X.E); if (X.undo.length > 80) X.undo.shift(); }
    X.tag = tag; X.tagT = now; X.redo = []; X.dirty = true; X.E = n; X.clip = toClip(n);
    setE(n); setPlaying(false); setAsk(false);
  };
  const step = (from, to) => { const X = S.current, p = X[from].pop(); if (!p) return; X[to].push(X.E); X.tag = ""; X.dirty = own(p.id); X.E = p; X.clip = toClip(p); setE(p); setPlaying(false); setTime((t) => Math.min(t, length(p))); };
  const flush = () => { const X = S.current; if (!X.dirty || !own(X.E.id)) return; X.dirty = false; if (!animLibrary.saveClip(X.clip)) say("Save nahi hua: browser ka storage bhar gaya. File bana ke rakh lo."); bump(); };
  const load = (q) => { flush(); Object.assign(S.current, { undo: [], redo: [], tag: "", E: q, clip: toClip(q) }); setE(q); setTime(0); setBusy(false); setAsk(false); };
  const openClip = (id) => { load(toEdit(animLibrary.getClip(id), (c, t) => A().sample(c, t))); setPlaying(true); };
  const setPose = (fn, tag) => edit((q) => { const s = S.current.time, i = keyAt(q, s, poseAt(s)); fn(q.keys[i].pose, q.keys[i]); closeLoop(q, i); }, tag);
  const goTo = (s) => { setPlaying(false); setBusy(false); setTime(Math.max(0, Math.min(length(S.current.E), s))); };
  const fresh = (kind) => { const q = blank(kind, { scene: "Naya scene", combat: "Naya maar", action: "Naya action", impact: "Nayi chot" }[kind]); load(q); S.current.dirty = true; setE({ ...q }); setTab("clips"); say("Pehla aur aakhri pose ban gaya. Timeline par beech me click karo, phir haath-pair kheencho."); };

  useEffect(() => { alive.current = true; return () => { alive.current = false; flush(); }; }, []); // eslint-disable-line
  useEffect(() => { if (!S.current.dirty) return undefined; const t = setTimeout(flush, 600); return () => clearTimeout(t); }, [E]); // eslint-disable-line
  useEffect(() => { A().setEditTarget(target); A().showDummy(E.category === "combat" || E.category === "impact" || tab === "combos"); if (target === "dummy") A().setManualPose(null, "player"); else A().setManualPose(null, "dummy"); }, [target, E.category, tab]);
  useEffect(() => { A().setKinematics(ik ? "ik" : "fk"); A().setPinFeet(pin); }, [ik, pin, target]);
  useEffect(() => { A().setPreviewHidden(playing || busy); }, [playing, busy, target]);
  useEffect(() => { if (!playing && !busy) show(Math.min(time, D)); }, [E, time, playing, busy, target]); // eslint-disable-line
  useEffect(() => {
    if (!playing) return undefined;
    let id = 0, last = performance.now(), s = S.current.time >= length(S.current.E) - 0.02 ? 0 : S.current.time;
    const f = (now) => {
      const L = length(S.current.E);
      s += Math.min(0.1, (now - last) / 1000) * speed; last = now;
      if (s >= L) { if (again || S.current.E.loop) s %= L; else { show(L); setTime(L); setPlaying(false); return; } }
      S.current.at = s; show(s); id = requestAnimationFrame(f);
    };
    id = requestAnimationFrame(f);
    return () => { cancelAnimationFrame(id); setTime(Math.min(S.current.at ?? s, length(S.current.E))); };
  }, [playing, again, speed]); // eslint-disable-line
  useEffect(() => {
    A().setCallbacks({
      onPoseDrag: (np) => setPose((p, k) => { k.pose = full(np, p); }, "drag"),
      onSelectPart: (n) => setPart(n),
    });
  });

  /** The real thing: the hero throws it, the dummy takes it. */
  const run = async (ids) => {
    flush(); setPlaying(false); setBusy(true);
    const wait = () => new Promise((r) => requestAnimationFrame(r));
    A().showDummy(true); A().setManualPose(null, "player"); A().setManualPose(null, "dummy");
    for (let i = 0; i < ids.length && alive.current; i++) {
      A().previewMove(ids[i], { chain: i > 0, last: i === ids.length - 1, speed });
      await wait();
      for (let t = performance.now(); alive.current && !A().free() && performance.now() - t < 14000;) await wait();
    }
    for (const t = performance.now(); alive.current && performance.now() - t < 1500;) await wait();
    if (alive.current) { setBusy(false); A().showDummy(tab === "combos" || E.category === "combat" || E.category === "impact"); }
  };

  const doc = useRef(null);
  doc.current = (e) => {
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") && !["range", "checkbox"].includes(document.activeElement.type)) return;
    const c = e.code, ctrl = e.ctrlKey || e.metaKey, X = S.current; let used = true;
    if (ctrl && c === "KeyZ") step("undo", "redo");
    else if (ctrl && c === "KeyY") step("redo", "undo");
    else if (ctrl && c === "KeyC") { setHeld(poseAt(X.time)); say("Pose copy ho gaya"); } else if (ctrl && c === "KeyV") { if (held) setPose((_, k) => { k.pose = structuredClone(held); }); } else if (ctrl) used = false;
    else if (c === "Space") { setBusy(false); setPlaying((p) => !p); } else if (c === "ArrowLeft" || c === "ArrowRight") goTo(X.time + (c === "ArrowLeft" ? -1 : 1) / 30);
    else if (c === "KeyK") setPose(() => {}); else if (c === "Delete" || c === "Backspace") dropKey(); else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); if (document.activeElement?.tagName === "BUTTON") document.activeElement.blur(); }
  };
  useEffect(() => { const f = (e) => doc.current(e); window.addEventListener("keydown", f, true); return () => window.removeEventListener("keydown", f, true); }, []);
  const dropKey = () => { const i = S.current.E.keys.findIndex((k) => Math.abs(k.s - S.current.time) < 0.012); if (i <= 0 || S.current.E.keys.length < 3) { say(i < 0 ? "Pehle timeline par koi pose chuno" : "Pehla pose nahi hat sakta, aur kam se kam do pose chahiye"); return; } edit((q) => { q.keys.splice(i, 1); closeLoop(q); q.hits = q.hits.map((h) => Math.min(h, length(q) - 0.02)); }); setTime((t) => Math.min(t, length(S.current.E))); };
  const jump = (d) => { const l = E.keys, k = d > 0 ? l.find((x) => x.s > time + 0.012) : [...l].reverse().find((x) => x.s < time - 0.012); if (k) goTo(k.s); };
  const keepPose = () => { const l = [{ name: `Pose ${poses.length + 1}`, pose: poseAt(time) }, ...poses].slice(0, 24); setPoses(l); try { localStorage.setItem(POSES, JSON.stringify(l)); say("Pose yaad rakh liya: neeche \"Tayyar pose\" me hai"); } catch { say("Pose save nahi hua"); } };
  const bring = async (f) => { try { const j = JSON.parse(await f.text()); const n = Object.keys(animLibrary.clips).length; takeAssets(j, true); bump(); const got = Object.keys(animLibrary.clips).length - n; say(got ? `${got} animation aa gayi` : "Is file me koi nayi animation nahi mili"); } catch { say("Ye animation ki file nahi hai"); } };
  const mine = () => Object.values(animLibrary.clips).filter((c) => own(c.id));
  const remove = () => { const id = E.id; S.current.dirty = false; animLibrary.removeClip(id); for (const c of combos.list()) if (c.moves.includes(id)) { const m = c.moves.filter((x) => x !== id); if (m.length) combos.add({ ...c, moves: m }); else combos.remove(c.id); } bump(); openClip("mission_talk"); say("Delete ho gayi"); };

  if (!open) return null;
  const pose = poseAt(Math.min(time, D)), boundKey = Object.entries(animLibrary.bindings.keys).find(([, id]) => id === E.id)?.[0];
  const meta = (k, tag = true) => (v) => edit((q) => { q[k] = v; }, tag ? k : "");
  return (
    <div className="stu">
      <div className="panel" style={{ left: 12, top: 12, bottom: 158, width: 312 }}>
        <div className="row" style={{ padding: "11px 13px 4px" }}><h2 className="grow">Anim Studio</h2><button className="quiet" onClick={onClose}>Band karo [B]</button></div>
        <div className="tabs" role="tablist">{[["clips", "Animation"], ["combos", "Combo"], ["keys", "Keys"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{n}</button>)}</div>
        <div className="scroll">
          {tab === "clips" && <>
            <h3>Nayi banao</h3><div className="wrap" style={{ marginBottom: 12 }}>{KINDS.map(([k, n]) => <button key={k} onClick={() => fresh(k)}>{n}</button>)}</div>
            <h3>Ya kisi ko kholo aur badlo</h3><ClipList value={E.id} onPick={openClip} stamp={stamp} height="calc(100vh - 500px)" />
            <div className="wrap" style={{ marginTop: 10 }}><button className="quiet" onClick={() => file.current.click()}>File se laao</button>{mine().length > 0 && <button className="quiet" onClick={() => { flush(); download("gangster_animations", { v: 1, clips: mine(), combos: combos.list() }); }}>Meri sab ki file banao</button>}</div>
            <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files[0]; if (f) bring(f); e.target.value = ""; }} />
          </>}
          {tab === "combos" && <Combos say={say} run={run} busy={busy} stamp={stamp} bump={bump} />}
          {tab === "keys" && <>
            <p>Game me kaunsi key kya chalati hai.</p>
            {Object.entries(animLibrary.bindings.keys).map(([k, id]) => <div className="row" key={k} style={{ marginBottom: 5 }}><span className="num" style={{ padding: "0 6px" }}>{keyName(k)}</span><span className="grow cut">{animLibrary.clips[id]?.name || id}</span><button className="quiet danger" aria-label="Hatao" onClick={() => { animLibrary.unbindKey(k); bump(); }}>✕</button></div>)}
            {combos.byKey().map((c) => <div className="row" key={c.id} style={{ marginBottom: 5 }}><span className="num" style={{ padding: "0 6px" }}>{keyName(c.key)}</span><span className="grow cut">{c.name} <span className="soft">combo</span></span><button className="quiet danger" aria-label="Hatao" onClick={() => { giveKey(c.key, { combo: { ...c, key: "" } }); combos.add({ ...c, key: "" }); bump(); }}>✕</button></div>)}
            <div style={{ marginTop: 14 }}><Group label="Jump karte waqt ye animation chale"><ClipField value={animLibrary.bindings.events.onJump} onChange={(id) => { animLibrary.bindEvent("onJump", id); bump(); }} />{animLibrary.bindings.events.onJump && <button className="quiet" onClick={() => { animLibrary.bindEvent("onJump", ""); bump(); }}>Hatao, normal jump rakho</button>}</Group></div>
          </>}
        </div>
      </div>

      <div className="panel" style={{ right: 12, top: 12, bottom: 158, width: 316 }}>
        <div className="scroll">
          <h3>{sel >= 0 ? `Pose ${sel + 1} / ${E.keys.length}` : "Beech ka pal"}</h3>
          {sel < 0 && <p>Yahan pose badloge to naya pose khud ban jayega.</p>}
          <div className="row" style={{ marginBottom: 7 }}><button className={ik ? "on grow" : "grow"} onClick={() => { setIk(true); setPart("rHand"); }}>Kheench ke</button><button className={ik ? "grow" : "on grow"} onClick={() => { setIk(false); setPart("rightArm"); }}>Jod ghuma ke</button></div>
          <div className="wrap" style={{ marginBottom: 9 }}>{Object.entries(ik ? PULL : PARTS).map(([k, n]) => <button key={k} className={part === k ? "on" : ""} style={{ padding: "5px 7px" }} onClick={() => { setPart(k); A().selectPart(k); }}>{n}</button>)}</div>
          {ik && part === "pelvis" && <Check label="Kamar hile to pair wahin jame rahein" value={pin} onChange={setPin} />}
          <Sliders part={part} pose={pose} set={(fn) => setPose(fn, `s${part}`)} />
          <div className="wrap" style={{ margin: "8px 0" }}>
            <button onClick={() => { setHeld(pose); say("Pose copy ho gaya. Kisi aur pal ya animation me paste karo"); }}>Copy</button><button disabled={!held} onClick={() => setPose((_, k) => { k.pose = structuredClone(held); })}>Paste</button>
            <button onClick={() => setPose((p, k) => { k.pose = mirrored(p); })}>Ulta-seedha</button><button onClick={() => setPose((p, k) => { k.pose = onFloor(p); })}>Pair zameen par</button><button onClick={keepPose}>Yaad rakho</button>
          </div>
          <details><summary style={{ cursor: "pointer", marginBottom: 6 }}>Tayyar pose</summary><div className="wrap">{Object.entries(POSE_TEMPLATES).map(([k, t]) => <button key={k} onClick={() => setPose((_, q) => { q.pose = full(t.pose); })}>{t.label}</button>)}{poses.map((p, i) => <span className="chip" key={i}><button style={{ color: "var(--text)" }} onClick={() => setPose((_, q) => { q.pose = full(p.pose); })}>{p.name}</button><button aria-label="Bhool jao" onClick={() => { const l = poses.filter((_, j) => j !== i); setPoses(l); localStorage.setItem(POSES, JSON.stringify(l)); }}>✕</button></span>)}</div></details>
          {!E.smooth && sel >= 0 && sel < E.keys.length - 1 && <Group label="Yahan se agle pose tak ki raftaar"><div className="wrap">{Object.entries(CURVE_PRESETS).map(([k, c]) => <button key={k} className={String(E.keys[sel].curve) === String(c.pts) ? "on" : ""} style={{ padding: "5px 7px" }} onClick={() => edit((q) => { q.keys[sel].curve = [...c.pts]; })}>{SPEEDS[k]}</button>)}</div></Group>}

          <h3>Poori animation</h3>
          {!own(E.id) && <p>Ye game ki apni animation hai. Kuch bhi badloge to tumhari copy ban jayegi.</p>}
          <Labeled label="Naam"><input type="text" value={E.name} onChange={(e) => meta("name")(e.target.value)} /></Labeled>
          <div className="row"><div className="grow"><Labeled label="Kis kaam ki"><select value={E.category} onChange={(e) => { const v = e.target.value; edit((q) => { q.category = v; if (v === "combat") { if (!q.hits.length) q.hits = [+(length(q) * 0.45).toFixed(2)]; q.damage ||= 30; } else q.hits = []; }); }}>{!KINDS.some((k) => k[0] === E.category) && <option value={E.category}>{E.category}</option>}{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Labeled></div><div style={{ width: 92 }}><Labeled label="Lambai (s)"><Num value={+D.toFixed(2)} step={0.1} min={0.15} max={12} onChange={(v) => { edit((q) => stretch(q, v), "len"); setTime((t) => Math.min(t, v)); }} /></Labeled></div></div>
          <Check label="Pose ke beech ruke bina behti chale" value={E.smooth} onChange={meta("smooth", false)} />
          <Check label="Lagataar chalti rahe (loop)" value={E.loop} onChange={(v) => edit((q) => { q.loop = v; if (v && q.keys.length < 3) q.keys.splice(1, 0, { ...structuredClone(q.keys[0]), s: +(length(q) / 2).toFixed(2) }); closeLoop(q); })} />
          {E.category === "action" && <Check label="Saath me hawa me uchhle" value={E.addJumpHop} onChange={meta("addJumpHop", false)} />}
          <Labeled label="Shareer ka kaunsa hissa"><select value={E.mask} onChange={(e) => meta("mask")(e.target.value)}><option value="full">Poora shareer</option><option value="upper">Sirf upar ka (chalte hue bhi)</option><option value="lower">Sirf pair</option><option value="rightArm">Sirf seedha haath</option></select></Labeled>
          {isStrike(E) && <>
            <div className="row"><div className="grow"><Labeled label="Nuksaan"><Num value={E.damage} min={0} max={200} onChange={meta("damage")} /></Labeled></div><div className="grow"><Labeled label="Dhakka"><Num value={E.knockback} min={0} max={40} onChange={meta("knockback")} /></Labeled></div></div>
            <div className="row"><div className="grow"><Labeled label="Kahan lage"><select value={E.hitZone} onChange={(e) => meta("hitZone")(e.target.value)}><option value="head">Sir</option><option value="torso">Pet / seena</option><option value="legs">Pair</option></select></Labeled></div><div className="grow"><Labeled label="Kis se maare"><select value={E.limb} onChange={(e) => meta("limb")(e.target.value)}>{!LIMBS.some((l) => l[0] === E.limb) && <option value={E.limb}>Jaisa hai</option>}{LIMBS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Labeled></div></div>
            <Group label="Dushman kaise chot khaye"><ClipField value={E.impactClip} onChange={meta("impactClip", false)} /></Group>
            <div className="row" style={{ marginBottom: 9 }}><button className="grow" disabled={E.hits.length > 5} onClick={() => edit((q) => { q.hits = [...q.hits, Math.min(+time.toFixed(2), +(D - 0.02).toFixed(2))].sort((a, b) => a - b); })}>Yahan ek aur HIT</button><button className="quiet danger" disabled={E.hits.length < 2} onClick={() => edit((q) => { q.hits.pop(); })}>Aakhri HIT hatao</button></div>
          </>}
          {own(E.id) && <><KeyPick value={boundKey} say={say} onPick={(k) => { flush(); giveKey(k, { clip: E.id }); bump(); say(`Game me ${keyName(k)} dabao`); }} onClear={() => { animLibrary.unbindKey(boundKey); bump(); }} />
            <div className="row" style={{ marginTop: 6 }}><button className="quiet" onClick={() => { const q = structuredClone(E); q.id = newId(q.name); q.name = `${q.name} 2`.slice(0, 40); load(q); S.current.dirty = true; setE({ ...q }); }}>Copy banao</button><button className="quiet" onClick={() => edit((q) => { q.keys.forEach((k) => { k.pose = mirrored(k.pose); }); const f = { RW: "LW", LW: "RW", RA: "LA", LA: "RA" }; q.limb = f[q.limb] || q.limb; })}>Poori ulti karo</button><span className="grow" />{ask ? <button className="danger" style={{ color: "var(--bad)" }} onClick={remove}>Pakka?</button> : <button className="quiet danger" onClick={() => setAsk(true)}>Delete</button>}</div></>}
        </div>
      </div>

      <div className="panel" style={{ left: 12, right: 12, bottom: 12, height: 134, padding: "9px 12px" }}>
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="go" style={{ width: 74 }} onClick={() => { setBusy(false); setPlaying(!playing); }}>{playing ? "Roko" : "Chalao"}</button>
          <button className={again ? "on" : ""} aria-pressed={again} onClick={() => setAgain(!again)}>Baar baar</button>
          <select style={{ width: 86 }} value={speed} aria-label="Raftaar" onChange={(e) => { setSpeed(+e.target.value); e.target.blur(); }}>{[0.1, 0.25, 0.5, 1, 1.5].map((v) => <option key={v} value={v}>{v}x</option>)}</select>
          <span style={{ width: 92, fontVariantNumeric: "tabular-nums" }}><b ref={clockRef}>{time.toFixed(2)}</b> <span className="soft">/ {D.toFixed(2)}s</span></span>
          <button aria-label="Pichla pose" onClick={() => jump(-1)}>◀</button><button aria-label="Agla pose" onClick={() => jump(1)}>▶</button>
          <button disabled={sel >= 0} onClick={() => setPose(() => {})}>Yahan pose jodo</button><button disabled={sel <= 0 || E.keys.length < 3} onClick={dropKey}>Pose hatao</button>
          <button onClick={() => { const s = +(D + 0.4).toFixed(2); edit((q) => { q.keys.push({ ...structuredClone(q.keys[q.keys.length - 1]), s }); closeLoop(q); }); setTime(s); }}>Aage badhao</button>
          <span className="grow" />
          <button disabled={!S.current.undo.length} title="Ctrl+Z" onClick={() => step("undo", "redo")}>Undo</button><button disabled={!S.current.redo.length} title="Ctrl+Y" onClick={() => step("redo", "undo")}>Redo</button>
          <button className="go" disabled={busy} onClick={() => run([E.id])}>{isStrike(E) ? "Dummy par maaro" : "Game jaisa dekho"}</button>
        </div>
        <Timeline E={E} sel={sel} headRef={headRef} onScrub={(s) => s !== null && goTo(s)} onSel={(i) => goTo(E.keys[i].s)}
          onKey={(i, s) => { if (!i) return; edit((q) => moveKey(q, i, s), `k${i}`); setTime(S.current.E.keys[i].s); }} onHit={(i, s) => edit((q) => { q.hits[i] = Math.max(0.02, +s.toFixed(2)); }, `h${i}`)} />
      </div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
