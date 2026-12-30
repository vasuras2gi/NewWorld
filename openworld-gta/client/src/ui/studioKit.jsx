import { useMemo, useRef, useState } from "react";
import { animLibrary } from "../animation/AnimationClips";

export const hex = (n) => `#${(n >>> 0).toString(16).padStart(6, "0")}`, unhex = (s) => parseInt(s.slice(1), 16);

const GROUPS = [["mine", "Mere"], ["scene", "Scene"], ["combat", "Ladai"], ["gesture", "Ishaare"], ["action", "Action"], ["parkour", "Parkour"], ["duo", "Do log"], ["impact", "Chot"], ["locomotion", "Chalna"]];
const NAMES = Object.fromEntries(GROUPS);
export const groupOf = (c) => (c.id.startsWith("custom_") ? "mine" : c.category === "reaction" ? "impact" : NAMES[c.category] ? c.category : "action");

/** Every animation of the game with a search box. only: limits it to some groups. pair: true = only those of two people, false = none of them. */
export function ClipList({ value, onPick, only = null, pair, height = 250, stamp = 0 }) {
  const [q, setQ] = useState(""), [g, setG] = useState("");
  const all = useMemo(() => { void stamp; return Object.values(animLibrary.clips).filter((c) => c?.id && (c.keys?.length > 1 || c.dense) && (pair === undefined || !!c.pair === pair)).map((c) => ({ id: c.id, name: c.name || c.id, g: groupOf(c), d: c.duration })).filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i && (!only || only.includes(c.g))).sort((a, b) => GROUPS.findIndex((x) => x[0] === a.g) - GROUPS.findIndex((x) => x[0] === b.g) || a.name.localeCompare(b.name)); }, [stamp, only, pair]);
  const list = all.filter((c) => (!g || c.g === g) && (!q || `${c.name} ${c.id}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <input type="search" placeholder={`${all.length} animation me dhoondho`} aria-label="Animation dhoondho" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="wrap" style={{ margin: "6px 0" }}>{GROUPS.filter(([k]) => all.some((c) => c.g === k)).map(([k, n]) => <button key={k} className={g === k ? "on" : "quiet"} onClick={() => setG(g === k ? "" : k)}>{n}</button>)}</div>
      <div style={{ maxHeight: height, overflowY: "auto", scrollbarWidth: "thin", border: "1px solid var(--line)", borderRadius: 5 }}>
        {list.slice(0, 300).map((c) => (
          <button key={c.id} className={value === c.id ? "on" : "quiet"} onClick={() => onPick(c.id)} style={{ display: "flex", width: "100%", gap: 8, borderRadius: 0, textAlign: "left" }}>
            <span className="grow cut">{c.name}</span><span style={{ opacity: 0.65 }}>{(c.d || 0).toFixed(1)}s</span>
          </button>
        ))}
        {!list.length && <p style={{ padding: 10, margin: 0 }}>Is naam ki koi animation nahi mili.</p>}
      </div>
    </div>
  );
}

export function ClipField({ value, onChange, pair = false }) {
  const [open, setOpen] = useState(false), c = animLibrary.clips[value];
  return (
    <div>
      <button className="grow" style={{ width: "100%", textAlign: "left" }} onClick={() => setOpen(!open)} aria-expanded={open}>{c ? c.name : "Animation chuno"}</button>
      {open && <div style={{ marginTop: 6 }}><ClipList value={value} pair={pair} onPick={(id) => { onChange(id); setOpen(false); }} height={190} /></div>}
    </div>
  );
}

/** A number box that lets go of what is being typed: "", "-" and "1." are fine on the way to a number. */
export function Num({ value, onChange, step = 1, min, max, ...rest }) {
  const [raw, setRaw] = useState(null);
  return <input type="number" step={step} min={min} max={max} value={raw ?? value ?? 0} onChange={(e) => { setRaw(e.target.value); const v = parseFloat(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min ?? -1e9, Math.min(max ?? 1e9, v))); }} onBlur={() => setRaw(null)} {...rest} />;
}

export function Labeled({ label, children }) { return <label className="f"><span>{label}</span>{children}</label>; }
export function Group({ label, children }) { return <div className="f" role="group" aria-label={label} style={{ marginBottom: 9 }}><span className="soft" style={{ display: "block", fontSize: 12, marginBottom: 3 }}>{label}</span>{children}</div>; }
export function Check({ label, value, onChange }) { return <label className="c"><input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />{label}</label>; }

const read = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
/** A voice for a line: a sound file, or straight from the microphone. */
export function VoiceField({ has, name, onSound, onClear, say }) {
  const file = useRef(null), rec = useRef(null), [on, setOn] = useState(false);
  const take = async (blob, label) => { if (blob.size > 8e6) { say("Awaaz ki file 8 MB se chhoti honi chahiye"); return; } onSound({ name: label, data: await read(blob) }); };
  const record = async () => {
    if (rec.current) { rec.current.stop(); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }), parts = [], r = (rec.current = new MediaRecorder(s));
      r.ondataavailable = (e) => parts.push(e.data);
      r.onstop = () => { s.getTracks().forEach((t) => t.stop()); rec.current = null; setOn(false); take(new Blob(parts, { type: r.mimeType }), "Mic se"); };
      r.start(); setOn(true); setTimeout(() => rec.current === r && r.stop(), 20000);
    } catch { say("Mic nahi mila, ya browser ne ijaazat nahi di"); }
  };
  return (
    <div className="wrap" style={{ marginTop: 5, alignItems: "center" }}>
      {has ? <span className="chip"><span className="cut" style={{ maxWidth: 170 }}>{name}</span><button aria-label="Awaaz hatao" onClick={onClear}>✕</button></span> : <>
        <button className="quiet" onClick={() => file.current.click()}>Awaaz ki file</button>
        <button className={on ? "on" : "quiet"} onClick={record}>{on ? "Record band karo" : "Mic se record"}</button></>}
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files[0]; if (f) take(f, f.name); e.target.value = ""; }} />
    </div>
  );
}
