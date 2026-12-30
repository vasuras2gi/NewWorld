import { useEffect, useRef, useState } from "react";
import { STYLE_IDS, FIGHT_STYLES } from "../animation/FightStyles";
import { combos } from "../animation/Combos";
import { animLibrary } from "../animation/AnimationClips";
import { FACE_LIST } from "../animation/Faces";
import { ACTIONS, CAR_TYPES, DOORS, GOAL_KINDS, ROOM_KINDS, newGoal, newMedal, ITEM_KINDS, ORDERS, PLAYER_GUNS, SIDES, STEPS, WEAPONS, WEATHERS, WHENS, VIEWS, newAction, newBlock, newCond, newMission, newOrder, newRule, newShot, newStep, newVar, problems, uid } from "../missions/schema";
import { KINDS, generate } from "../missions/templates";
import { useEdit } from "../missions/MissionEditor";
import { download, gamePack, useMissions, withAssets } from "../missions/store";
import { TELEPORTS } from "../world/maps/BayMap";
import { drawGroundAndRoads, getMapArt, HALF } from "./mapArt";
import { Check, ClipField, Group, Labeled, Num, VoiceField, hex, unhex } from "./studioKit";
import "./studio.css";

const E = () => window.__MISSION_EDITOR__, change = (fn, tag) => useEdit.getState().change(fn, tag);
const LOCAL = import.meta.env.DEV;
const quiet = (e) => e.nativeEvent.stopPropagation(); // what is typed here is not for the game
const ACT_GROUPS = { "Log": ["order", "spawn", "wave", "gone", "put", "say", "anim", "duo", "face", "side", "kill"], "Heavy action": ["boom", "barrage", "carfx", "shake", "slow", "wanted", "gun", "heal"], "Film": ["cam", "fade", "title", "toast", "music", "quiet", "sound", "walk", "freeze", "tp"], "Duniya": ["alarm", "door", "world", "weather", "hour"], "Logic": ["if", "random", "repeat", "block", "setvar", "goal", "cash", "step", "win", "fail"] };
const STEP_GROUPS = { "Player ka goal": ["goals", "goto", "kill", "talk", "collect", "deliver", "open", "hide", "escort", "survive", "car", "stop", "wreck", "tail", "race", "escape", "cops", "until"], "Kahani aur logic": ["scene", "choice", "branch", "wait", "end"] };
const actOptions = Object.entries(ACT_GROUPS).map(([g, l]) => <optgroup key={g} label={g}>{l.map((k) => <option key={k} value={k}>{ACTIONS[k].label}</option>)}</optgroup>);
const move = (a, i, d) => { const j = i + d; if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]]; };

// ==================================================================== one field of a form
function Pick({ value, onChange, options, none }) {
  const groups = !Array.isArray(options[0]), lost = !groups && value && !options.some((o) => o[0] === value);
  return <select value={value || ""} onChange={(e) => onChange(e.target.value)}>{none !== undefined && <option value="">{none}</option>}{lost && <option value={value}>(delete ho chuka)</option>}{groups ? options : options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>;
}
function Many({ value = [], onChange, options, ordered }) {
  const left = ordered ? options : options.filter((o) => !value.includes(o[0]));
  return (
    <div className="wrap">
      {value.map((id, i) => <span className="chip" key={`${id}${i}`}>{ordered && <b>{i + 1}</b>}{options.find((o) => o[0] === id)?.[1] || "(delete ho chuka)"}<button aria-label="Hatao" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button></span>)}
      {left.length > 0 && <select value="" style={{ width: "auto", flex: "1 1 110px" }} onChange={(e) => onChange([...value, e.target.value])} aria-label="Jodo"><option value="">Jodo...</option>{left.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
    </div>
  );
}
const goalsOf = (m) => m.steps.flatMap((s, i) => (s.list || []).map((g) => [g.id, `Step ${i + 1}: ${g.text || STEPS[g.t].label}`]));
/** Puts a new place down with the next click on the ground and hands its id back. */
const placeByClick = (then, many) => useEdit.getState().setTool({ t: "place", then, many, say: many ? "Map par ek ek karke click karo, phir Esc dabao" : "Map par click karke jagah chuno" });

function Field({ f, o, set, m, path, say }) {
  const [k, label, type, , extra] = f, v = o[k], put = (x) => set((q) => { q[k] = x; }, `${path}.${k}`);
  const ppl = m.people.map((p) => [p.id, p.name]), who = [["player", "Player (Bhasma)"], ...ppl], places = m.places.map((p) => [p.id, p.name]);
  switch (type) {
    case "text": return <Labeled label={label}><input type="text" value={v || ""} onChange={(e) => put(e.target.value)} /></Labeled>;
    case "num": return <Labeled label={label}><Num value={v} step={k === "s" || k === "d" ? 0.5 : 1} onChange={put} /></Labeled>;
    case "bool": return <Check label={label} value={v} onChange={put} />;
    case "sel": return <Labeled label={label}><Pick value={v} onChange={put} options={extra} /></Labeled>;
    case "who": return <Labeled label={label}><Pick value={v} onChange={put} options={who} none={v === "player" ? undefined : "Chuno..."} /></Labeled>;
    case "whos": return <Group label={label}><Many value={v} onChange={put} options={ppl} /></Group>;
    case "car": return <Labeled label={label}><Pick value={v} onChange={put} options={m.cars.map((c) => [c.id, c.name])} none={/khaali/.test(label) ? "Koi nahi" : "Chuno..."} /></Labeled>;
    case "item": return <Labeled label={label}><Pick value={v} onChange={put} options={m.items.map((c) => [c.id, c.name])} none="Chuno..." /></Labeled>;
    case "items": return <Group label={label}><Many value={v} onChange={put} options={m.items.map((c) => [c.id, c.name])} /></Group>;
    case "cars": return <Group label={label}><Many value={v} onChange={put} options={m.cars.map((c) => [c.id, c.name])} /></Group>;
    case "things": return <Group label={label}><Many value={v} onChange={put} options={[...ppl, ...m.cars.map((c) => [c.id, `${c.name} (gaadi)`]), ...m.items.map((c) => [c.id, `${c.name} (saamaan)`])]} /></Group>;
    case "body": return <Labeled label={label}><Pick value={v} onChange={put} options={bodies(m)} none="Chuno..." /></Labeled>;
    case "var": return <Labeled label={label}><Pick value={v} onChange={put} options={m.vars.map((c) => [c.id, c.name])} none={m.vars.length ? "Chuno..." : "Logic tab me ginti banao"} /></Labeled>;
    case "block": return <Labeled label={label}><Pick value={v} onChange={put} options={m.blocks.map((c) => [c.id, c.name])} none={m.blocks.length ? "Chuno..." : "Logic tab me block banao"} /></Labeled>;
    case "room": return <Labeled label={label}><Pick value={v} onChange={put} options={m.rooms.map((c) => [c.id, c.name])} none={m.rooms.length ? "Chuno..." : "Neeche ki patti se kamra rakho"} /></Labeled>;
    case "goal": return <Labeled label={label}><Pick value={v} onChange={put} options={goalsOf(m)} none={goalsOf(m).length ? "Chuno..." : "Pehle \"Kai kaam ek saath\" wala step banao"} /></Labeled>;
    case "goals": return <Group label={label}><Goals list={v || []} edit={(fn, tag) => set((q) => fn((q[k] ||= [])), tag)} m={m} path={`${path}.${k}`} say={say} /></Group>;
    case "duo": return <Group label={label}><ClipField value={v} pair onChange={put} /></Group>;
    case "conds": return <Group label={label}><Conds list={v || []} edit={(fn, tag) => set((q) => fn((q[k] ||= [])), tag)} m={m} path={`${path}.${k}`} say={say} /></Group>;
    case "do": return <Group label={label}><Actions list={v || []} edit={(fn, tag) => set((q) => fn((q[k] ||= [])), tag)} m={m} path={`${path}.${k}`} say={say} /></Group>;
    case "sets": return <Group label={label}>{v.map((x, i) => <div className="act" key={i}><div className="row"><b className="grow">{i + 1}</b><button className="quiet danger" aria-label="Hatao" disabled={v.length < 2} onClick={() => set((q) => { q[k].splice(i, 1); })}>✕</button></div><Actions list={x.do} edit={(fn, tag) => set((q) => fn(q[k][i].do), tag)} m={m} path={`${path}.${k}${i}`} say={say} /></div>)}<button onClick={() => set((q) => { q[k].push({ do: [] }); })}>Ek aur mauka</button></Group>;
    case "step": return <Labeled label={label}><Pick value={v} onChange={put} options={m.steps.map((s, i) => [s.id, `${i + 1}. ${STEPS[s.t].label}`])} none="Chuno..." /></Labeled>;
    case "clip": return <Group label={label}><ClipField value={v} onChange={put} /></Group>;
    case "place": return <Group label={label}><div className="row"><Pick value={v} onChange={put} options={places} none={/khaali|Ya kis/.test(label) ? "Koi nahi" : "Chuno..."} /><button onClick={() => placeByClick(put)}>Map par</button></div></Group>;
    case "places": return <Group label={label}><Many value={v} onChange={put} options={places} ordered /><button style={{ marginTop: 5 }} onClick={() => placeByClick((id) => set((q) => { (q[k] ||= []).push(id); }), true)}>Map par click karke jodo</button></Group>;
    case "order": return <Group label={label}><OrderForm o={v} set={(fn, tag) => set((q) => fn(q[k]), tag)} replace={(n) => put(n)} m={m} path={`${path}.${k}`} say={say} /></Group>;
    case "audio": return <Group label={label}><Voice id={v} put={put} m={m} say={say} /></Group>;
    case "lines": return <Group label={label}><Lines v={v || []} put={put} m={m} who={who} say={say} /></Group>;
    case "shots": return <Group label={label}><Shots v={v || []} put={put} m={m} /></Group>;
    case "opts": return <Group label={label}>{(v || []).map((q, i) => (
      <div className="act" key={i}><div className="row"><input type="text" aria-label={`Jawab ${i + 1}`} value={q.text} onChange={(e) => put(v.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} /><button className="quiet danger" aria-label="Jawab hatao" disabled={v.length < 2} onClick={() => put(v.filter((_, j) => j !== i))}>✕</button></div>
        <div style={{ marginTop: 5 }}><Pick value={q.to} onChange={(to) => put(v.map((x, j) => (j === i ? { ...x, to } : x)))} options={m.steps.map((s, n) => [s.id, `Phir step ${n + 1}: ${s.text || STEPS[s.t].label}`])} none="Phir agla step" /></div></div>))}
      {(v || []).length < 4 && <button onClick={() => put([...(v || []), { text: "", to: "" }])}>Ek aur jawab</button>}</Group>;
    default: return null;
  }
}
/** Several goals of one step: any order, some of them only for a bonus. */
function Goals({ list, edit, m, path, say }) {
  const [open, setOpen] = useState(null);
  return <>{list.map((g, i) => { const on = open === g.id, set = (fn, tag) => edit((l) => fn(l[i]), tag); return (
    <div className="act" key={g.id}>
      <div className="row" style={{ marginBottom: 5 }}><button className="quiet grow cut" style={{ textAlign: "left" }} aria-expanded={on} onClick={() => setOpen(on ? null : g.id)}><b>{i + 1}. {g.text || STEPS[g.t].label}</b>{g.opt && <span className="soft"> bonus</span>}</button><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => edit((l) => move(l, i, -1))}>↑</button><button className="quiet danger" aria-label="Kaam hatao" onClick={() => edit((l) => { l.splice(i, 1); })}>✕</button></div>
      {on && <>
        <Labeled label="Kya karna hai"><Pick value={g.t} onChange={(t) => edit((l) => { l[i] = { ...newGoal(t), id: g.id, opt: g.opt, pay: g.pay, start: g.start, done: g.done }; })} options={GOAL_KINDS.map((k) => [k, STEPS[k].label])} /></Labeled>
        <Labeled label="Screen par likha aaye"><input type="text" value={g.text} onChange={(e) => set((q) => { q.text = e.target.value; }, `${g.id}text`)} /></Labeled>
        {STEPS[g.t].f.map((f) => <Field key={f[0]} f={f} o={g} set={set} m={m} path={`${path}${g.id}`} say={say} />)}
        <Check label="Bonus: na bhi ho to mission chalega" value={g.opt} onChange={(v) => set((q) => { q.opt = v; })} />
        <Labeled label="Iska alag inaam ($)"><Num value={g.pay} min={0} step={50} onChange={(v) => set((q) => { q.pay = v; }, `${g.id}pay`)} /></Labeled>
        <Group label="Ye kaam pura hote hi"><Actions list={g.done} edit={(fn, tag) => set((q) => fn(q.done), tag)} m={m} path={`${g.id}dn`} say={say} /></Group></>}
    </div>); })}
    <select value="" aria-label="Kaam jodo" onChange={(e) => { const g = newGoal(e.target.value); edit((l) => { l.push(g); }); setOpen(g.id); }}><option value="">+ Kaam jodo...</option>{GOAL_KINDS.map((k) => <option key={k} value={k}>{STEPS[k].label}</option>)}</select></>;
}
function Voice({ id, put, say }) {
  const m = useEdit((s) => s.m), snd = m.sounds?.[id];
  return <VoiceField has={!!snd} name={snd?.name} say={say} onClear={() => put("")} onSound={(x) => { const n = uid("a"); change((q) => { (q.sounds ||= {})[n] = x; }); put(n); }} />;
}
function Lines({ v, put, m, who, say }) {
  const up = (i, o) => put(v.map((x, j) => (j === i ? { ...x, ...o } : x)));
  return <>{v.map((l, i) => (
    <div className="act" key={i}>
      <div className="row" style={{ marginBottom: 5 }}><Pick value={l.who} onChange={(x) => up(i, { who: x })} options={who} none="Kaun bole?" /><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => { const a = [...v]; move(a, i, -1); put(a); }}>↑</button><button className="quiet danger" aria-label="Line hatao" onClick={() => put(v.filter((_, j) => j !== i))}>✕</button></div>
      <textarea rows={2} aria-label="Dialogue" placeholder="Kya bole..." value={l.text} onChange={(e) => up(i, { text: e.target.value })} />
      <div className="row"><span className="soft">Chehra</span><Pick value={l.face} onChange={(face) => up(i, { face })} options={FACE_LIST} none="Jaisa hai" /></div>
      <Voice id={l.audio} put={(a) => up(i, { audio: a })} m={m} say={say} />
    </div>))}<button onClick={() => put([...v, { who: v.length ? v[Math.max(0, v.length - 2)].who : "player", text: "" }])}>Dialogue jodo</button></>;
}
const bodies = (m) => [["player", "Player (Bhasma)"], ...m.people.map((p) => [p.id, p.name]), ...m.cars.map((c) => [c.id, `${c.name} (gaadi)`])];
function Shots({ v, put, m }) {
  const up = (i, o) => put(v.map((x, j) => (j === i ? { ...x, ...o } : x)));
  return <>{v.map((s, i) => { const free = (s.mode || "free") === "free"; return (
    <div className="act" key={i}>
      <div className="row"><b>Shot {i + 1}</b><span className="grow" />{free && <><button onClick={() => E()?.view(s)}>Dekho</button><button onClick={() => up(i, { p: E().shot().p, l: E().shot().l })}>View badlo</button></>}<button className="quiet" aria-label="Upar" disabled={!i} onClick={() => { const a = [...v]; move(a, i, -1); put(a); }}>↑</button><button className="quiet danger" aria-label="Shot hatao" onClick={() => put(v.filter((_, j) => j !== i))}>✕</button></div>
      <div className="row" style={{ marginTop: 6 }}><Pick value={s.mode || "free"} onChange={(mode) => up(i, { mode })} options={VIEWS} />{!free && <Pick value={s.who} onChange={(who) => up(i, { who })} options={bodies(m)} />}</div>
      <div className="row" style={{ marginTop: 6 }}><span className="soft">Second</span><div style={{ width: 70 }}><Num value={s.dur} step={0.5} min={0.2} max={60} onChange={(dur) => up(i, { dur })} aria-label="Kitne second" /></div><span className="soft">Zoom</span><input type="range" min={15} max={80} value={95 - s.fov} onChange={(e) => up(i, { fov: 95 - e.target.value })} aria-label="Zoom" /></div>
      <div style={{ marginTop: 6 }}>{free && <Check label={i < v.length - 1 ? "Agle shot tak camera ghoomte hue jaye" : "Dheere dheere paas jaye"} value={s.glide} onChange={(glide) => up(i, { glide })} />}
        <details><summary className="soft" style={{ cursor: "pointer" }}>Aur setting</summary><div style={{ paddingTop: 6 }}>
          {!free && <label className="row"><span className="soft" style={{ width: 120, flex: "none" }}>Doori</span><input type="range" min={0.4} max={4} step={0.1} value={s.dist || 1} onChange={(e) => up(i, { dist: +e.target.value })} /></label>}
          <label className="row"><span className="soft" style={{ width: 120, flex: "none" }}>Zoom ant tak</span><input type="range" min={15} max={80} value={95 - (s.fov2 || s.fov)} onChange={(e) => up(i, { fov2: 95 - e.target.value })} /></label>
          <label className="row"><span className="soft" style={{ width: 120, flex: "none" }}>Haath ka hilna</span><input type="range" min={0} max={10} step={0.5} value={s.shake || 0} onChange={(e) => up(i, { shake: +e.target.value })} /></label>
          <label className="row"><span className="soft" style={{ width: 120, flex: "none" }}>Tedha camera</span><input type="range" min={-40} max={40} value={s.roll || 0} onChange={(e) => up(i, { roll: +e.target.value })} /></label>
          <label className="row"><span className="soft" style={{ width: 120, flex: "none" }}>Raftaar {Math.round((s.slow || 1) * 100)}%</span><input type="range" min={0.1} max={1} step={0.05} value={s.slow || 1} onChange={(e) => up(i, { slow: +e.target.value })} /></label></div></details></div>
    </div>); })}<div className="wrap"><button onClick={() => put([...v, E().shot()])}>Abhi wala view lo</button><select value="" style={{ width: "auto" }} aria-label="Peecha karne wala camera" onChange={(e) => put([...v, newShot(e.target.value)])}><option value="">+ Saath chalne wala camera...</option>{VIEWS.slice(1).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></div></>;
}
function OrderForm({ o, set, replace, m, path, say }) {
  return <><Pick value={o.t} onChange={(t) => replace(newOrder(t))} options={Object.entries(ORDERS).map(([k, x]) => [k, x.label])} /><div style={{ marginTop: 7 }}>{ORDERS[o.t].f.map((f) => <Field key={f[0]} f={f} o={o} set={set} m={m} path={path} say={say} />)}</div></>;
}
/** Conditions: each can be turned round with "Ulta". */
function Conds({ list, edit, m, path, say }) {
  return <>{list.map((c, i) => <div className="act" key={i}><div className="row" style={{ marginBottom: 5 }}><Pick value={c.t} onChange={(t) => edit((l) => { l[i] = newCond(t); })} options={Object.entries(WHENS).map(([k, x]) => [k, x.label])} /><button className="quiet danger" aria-label="Shart hatao" onClick={() => edit((l) => { l.splice(i, 1); })}>✕</button></div>
    {WHENS[c.t].f.map((f) => <Field key={f[0]} f={f} o={c} set={(fn, tag) => edit((l) => { fn(l[i]); }, tag)} m={m} path={`${path}${i}`} say={say} />)}
    <Check label="Ulta: jab ye NA ho" value={c.not} onChange={(v) => edit((l) => { l[i].not = v; })} /></div>)}
    <select value="" aria-label="Shart jodo" onChange={(e) => { const t = e.target.value; edit((l) => { l.push(newCond(t)); }); }}><option value="">+ Shart jodo...</option>{Object.entries(WHENS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></>;
}
const inside = (at) => (fn, tag) => change((q) => fn(at(q)), tag);
/** A list of actions, each with its own delay. edit(fn) hands the list to fn for changing. */
function Actions({ list, edit, m, path, say }) {
  return <>{list.map((a, i) => (
    <div className="act" key={i}>
      <div className="row" style={{ marginBottom: 6 }}><Pick value={a.t} onChange={(t) => edit((l) => { l[i] = { ...newAction(t), at0: a.at0 }; })} options={actOptions} /><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => edit((l) => move(l, i, -1))}>↑</button><button className="quiet danger" aria-label="Hatao" onClick={() => edit((l) => { l.splice(i, 1); })}>✕</button></div>
      {ACTIONS[a.t].f.map((f) => <Field key={f[0]} f={f} o={a} set={(fn, tag) => edit((l) => { fn(l[i]); }, tag)} m={m} path={`${path}${i}`} say={say} />)}
      <div className="row"><span className="soft" style={{ whiteSpace: "nowrap" }}>Kitne second baad</span><div style={{ width: 74 }}><Num value={a.at0} step={0.5} min={0} onChange={(v) => edit((l) => { l[i].at0 = v; }, `${path}${i}at`)} aria-label="Kitne second baad" /></div></div>
    </div>))}
    <select value="" aria-label="Kuch hone do" onChange={(e) => { const t = e.target.value; edit((l) => { l.push(newAction(t)); }); }}><option value="">+ Kuch hone do...</option>{actOptions}</select></>;
}

// ==================================================================== tabs
function Story({ m, say, open, setOpen, test }) {
  const add = (t) => { const s = newStep(t); change((q) => { const i = q.steps.findIndex((x) => x.id === open), end = q.steps[q.steps.length - 1]?.t === "end" && t !== "end"; q.steps.splice(i >= 0 ? i + 1 : q.steps.length - (end ? 1 : 0), 0, s); }); setOpen(s.id); };
  return <>
    {!m.steps.length && <p>Mission steps se banta hai: pehle yahan jao, phir isse baat karo, phir unse lado. Neeche se pehla step chuno.</p>}
    {m.steps.map((s, i) => {
      const S = STEPS[s.t], on = open === s.id, set = (fn, tag) => change((q) => { fn(q.steps.find((x) => x.id === s.id)); }, tag);
      return <div className={`card${on ? " on" : ""}`} key={s.id} id={`go-${s.id}`}>
        <div className="head" role="button" tabIndex={0} aria-expanded={on} onClick={() => setOpen(on ? null : s.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(on ? null : s.id)}><span className="num">{i + 1}</span><div className="grow"><div className="cut"><b>{S.label}</b></div><div className="cut soft">{s.text || s.ask || s.why || (s.lines?.[0]?.text ?? "")}</div></div>{s.start.length + s.done.length > 0 && <span className="soft">+{s.start.length + s.done.length}</span>}</div>
        {on && <div className="body">
          <div className="row" style={{ margin: "4px 0 8px" }}><button onClick={() => test(i)}>Yahan se test</button><span className="grow" /><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => change((q) => move(q.steps, i, -1))}>↑</button><button className="quiet" aria-label="Neeche" disabled={i === m.steps.length - 1} onClick={() => change((q) => move(q.steps, i, 1))}>↓</button><button className="quiet" onClick={() => { const c = { ...structuredClone(s), id: uid("s") }; change((q) => { q.steps.splice(i + 1, 0, c); }); setOpen(c.id); }}>Copy</button><button className="quiet danger" onClick={() => change((q) => { q.steps.splice(i, 1); })}>Hatao</button></div>
          {!["end", "choice", "scene", "branch"].includes(s.t) && <Labeled label="Screen par goal"><input type="text" value={s.text} onChange={(e) => set((q) => { q.text = e.target.value; }, `${s.id}text`)} /></Labeled>}
          {S.f.map((f) => <Field key={f[0]} f={f} o={s} set={set} m={m} path={s.id} say={say} />)}
          {!["end", "choice", "scene", "wait", "survive", "branch"].includes(s.t) && <Labeled label="Time limit, second me (0 = koi nahi)"><Num value={s.limit} min={0} onChange={(v) => set((q) => { q.limit = v; }, `${s.id}lim`)} /></Labeled>}
          <h3>Step shuru hote hi</h3><Actions list={s.start} edit={inside((q) => q.steps.find((x) => x.id === s.id).start)} m={m} path={`${s.id}st`} say={say} />
          {s.t !== "end" && <><h3>Step pura hone par</h3><Actions list={s.done} edit={inside((q) => q.steps.find((x) => x.id === s.id).done)} m={m} path={`${s.id}dn`} say={say} />
            {s.t !== "choice" && s.t !== "branch" && <div style={{ marginTop: 12 }}><Labeled label="Iske baad"><Pick value={s.next} onChange={(v) => set((q) => { q.next = v; })} options={m.steps.filter((x) => x.id !== s.id).map((x) => [x.id, `Step ${m.steps.indexOf(x) + 1}: ${x.text || STEPS[x.t].label}`])} none="Agla step" /></Labeled></div>}</>}
        </div>}
      </div>;
    })}
    {Object.entries(STEP_GROUPS).map(([g, l]) => <div key={g}><h3>+ {g}</h3><div className="wrap">{l.map((k) => <button key={k} onClick={() => add(k)}>{STEPS[k].label}</button>)}</div></div>)}
  </>;
}
function Person({ p, m, say }) {
  const set = (fn, tag) => change((q) => { fn(q.people.find((x) => x.id === p.id)); }, tag), put = (k, tag = true) => (v) => set((q) => { q[k] = v; }, tag ? `${p.id}${k}` : "");
  const styles = [...STYLE_IDS.filter((s) => s !== "freestyle"), ...combos.list().map((c) => c.id)].map((k) => [k, FIGHT_STYLES[k].name]);
  return <>
    <div className="row"><div className="grow"><Labeled label="Naam"><input type="text" value={p.name} onChange={(e) => put("name")(e.target.value)} /></Labeled></div><div style={{ width: 150 }}><Labeled label="Kiski taraf"><Pick value={p.side} onChange={(v) => set((q) => { q.side = v; q.shirt = SIDES[v].shirt; q.pants = SIDES[v].pants; })} options={Object.entries(SIDES).map(([k, s]) => [k, s.label])} /></Labeled></div></div>
    <h3>Order: shuru me kya kare</h3><OrderForm o={p.order} replace={(o) => set((q) => { q.order = o; })} set={(fn, tag) => set((q) => fn(q.order), tag)} m={m} path={`${p.id}o`} say={say} />
    <h3>Ladai</h3>
    <div className="row"><div className="grow"><Labeled label="Hathiyar"><Pick value={p.weapon} onChange={put("weapon", false)} options={WEAPONS} /></Labeled></div><div className="grow"><Labeled label="Ladne ka style"><Pick value={p.style} onChange={put("style", false)} options={styles} none="Koi bhi" /></Labeled></div></div>
    <div className="row"><div className="grow"><Labeled label="Health"><Num value={p.hp} min={1} max={5000} step={10} onChange={put("hp")} /></Labeled></div><div className="grow"><Labeled label="Kitni door se dekhe (m)"><Num value={p.see} min={0} max={80} onChange={put("see")} /></Labeled></div></div>
    <Labeled label={`Kitna tez ladta hai: ${Math.round(p.aim * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={p.aim} onChange={(e) => put("aim")(+e.target.value)} /></Labeled>
    <Check label="Ye mar gaya to mission fail" value={p.must} onChange={put("must", false)} />
    <Check label="Shuru me nahi hai, baad me aayega" value={p.late} onChange={put("late", false)} />
    <h3>Dikhna</h3>
    <Labeled label="Chehra hamesha aisa rahe"><Pick value={p.mood} onChange={put("mood", false)} options={FACE_LIST} none="Apne aap (ladai me gussa, dar me dara hua)" /></Labeled>
    <div className="row" style={{ flexWrap: "wrap", gap: 10 }}><div style={{ width: 110 }}><Pick value={p.gender} onChange={put("gender", false)} options={[["male", "Aadmi"], ["female", "Aurat"]]} /></div>{[["shirt", "Kapde"], ["pants", "Pant"], ["skin", "Rang"], ["hair", "Baal"]].map(([k, n]) => <label key={k} className="row" style={{ gap: 4 }}><input type="color" value={hex(p[k])} onChange={(e) => put(k)(unhex(e.target.value))} /><span className="soft">{n}</span></label>)}</div>
    <div style={{ marginTop: 8 }}><Check label="Chashma" value={p.glasses} onChange={put("glasses", false)} /></div>
  </>;
}
const Row = ({ list, o, color, sub }) => { const sel = useEdit((s) => s.sel?.id === o.id); return <div className="head" role="button" tabIndex={0} aria-expanded={sel} onClick={() => useEdit.getState().select(sel ? null : { list, id: o.id })} onDoubleClick={() => E()?.flyTo(o)} onKeyDown={(e) => e.key === "Enter" && useEdit.getState().select(sel ? null : { list, id: o.id })}><span className="dot" style={{ background: color }} /><b className="cut">{o.name}</b><span className="soft cut grow">{sub}</span></div>; };
const Tools = ({ o }) => <div className="row" style={{ margin: "4px 0 8px" }}><button onClick={() => E()?.flyTo(o)}>Yahan jao</button><button onClick={() => E()?.copy()}>Copy</button><span className="grow" /><button className="quiet danger" onClick={() => E()?.erase()}>Hatao</button></div>;

function Cast({ m, say }) {
  const sel = useEdit((s) => s.sel);
  return <>{!m.people.length && <p>Abhi koi nahi hai. Neeche ki patti se Dushman, Saathi ya Aam aadmi chuno, phir zameen par click karo.</p>}
    {m.people.map((p) => <div className={`card${sel?.id === p.id ? " on" : ""}`} key={p.id} id={`go-${p.id}`}><Row list="people" o={p} color={SIDES[p.side].color} sub={ORDERS[p.order.t].label} />{sel?.id === p.id && <div className="body"><Tools o={p} /><Person p={p} m={m} say={say} /></div>}</div>)}</>;
}
function Things({ m }) {
  const sel = useEdit((s) => s.sel);
  const put = (list, id, k, tag = true) => (v) => change((q) => { q[list].find((x) => x.id === id)[k] = v; }, tag ? `${id}${k}` : "");
  const name = (list, o) => <Labeled label="Naam"><input type="text" value={o.name} onChange={(e) => put(list, o.id, "name")(e.target.value)} /></Labeled>;
  const card = (list, o, color, sub, body) => <div className={`card${sel?.id === o.id ? " on" : ""}`} key={o.id} id={`go-${o.id}`}><Row list={list} o={o} color={color} sub={sub} />{sel?.id === o.id && <div className="body"><Tools o={o} />{name(list, o)}{body}</div>}</div>;
  return <>
    <h3>Jagah</h3>{!m.places.length && <p>Jagah wo spot hai jahan player ya NPC ko jaana hota hai.</p>}{m.places.map((o) => card("places", o, "#f2a516", `${o.r} m`, <Labeled label={`Kitni badi: ${o.r} m`}><input type="range" min={1} max={60} value={o.r} onChange={(e) => put("places", o.id, "r")(+e.target.value)} /></Labeled>))}
    <h3>Kamre</h3>{!m.rooms.length && <p>Bank ki tijori, office, jail: neeche ki patti se &quot;Kamra&quot; chuno aur khaali zameen par rakho. Andar log aur saamaan bhi rakh sakte ho.</p>}{m.rooms.map((o) => { const set = (k, tag) => put("rooms", o.id, k, tag); return card("rooms", o, "#c79bf2", ROOM_KINDS.find((c) => c[0] === o.kind)?.[1], <>
      <Labeled label="Kaisa kamra"><Pick value={o.kind} onChange={set("kind", false)} options={ROOM_KINDS} /></Labeled>
      {[["w", "Chauda", 3.5, 40], ["d", "Lamba", 3.5, 40], ["ht", "Ooncha", 2.6, 12]].map(([k, n, a, b]) => <label key={k} className="row"><span className="soft" style={{ width: 110, flex: "none" }}>{n}: {o[k]} m</span><input type="range" min={a} max={b} step={0.5} value={o[k]} onChange={(e) => set(k)(+e.target.value)} /></label>)}
      <div className="row" style={{ margin: "8px 0" }}><button onClick={() => set("h", false)((((Math.round(o.h / (Math.PI / 2)) + 1) % 4) * Math.PI) / 2)}>90° ghumao</button><label className="row" style={{ gap: 4 }}><input type="color" value={hex(o.wall)} onChange={(e) => set("wall")(unhex(e.target.value))} /><span className="soft">Deewar</span></label><label className="row" style={{ gap: 4 }}><input type="color" value={hex(o.floor)} onChange={(e) => set("floor")(unhex(e.target.value))} /><span className="soft">Farsh</span></label></div>
      <Labeled label="Darwaza"><Pick value={o.door} onChange={(v) => change((q) => { const r = q.rooms.find((x) => x.id === o.id); r.door = v; if (v === "open") r.lock = false; })} options={DOORS} /></Labeled>
      {o.door !== "open" && <Check label="Lock hai" value={o.lock} onChange={set("lock", false)} />}
      {o.door !== "open" && o.lock && <Labeled label="Kis cheez se khulega (chaabi)"><Pick value={o.item} onChange={set("item", false)} options={m.items.map((c) => [c.id, c.name])} none="Sirf drill, ya mission ke kaam se" /></Labeled>}
      <Check label="Andar andhera" value={o.dark} onChange={set("dark", false)} /></>); })}
    <h3>Gaadiyan</h3>{m.cars.map((o) => card("cars", o, "#9fb3c8", CAR_TYPES.find((c) => c[0] === o.type)?.[1], <><div className="row"><div className="grow"><Labeled label="Kaunsi"><Pick value={o.type} onChange={put("cars", o.id, "type", false)} options={CAR_TYPES} /></Labeled></div><Labeled label="Rang"><input type="color" value={hex(o.color)} onChange={(e) => put("cars", o.id, "color")(unhex(e.target.value))} /></Labeled><div style={{ width: 84 }}><Labeled label="Health"><Num value={o.hp} min={10} step={10} onChange={put("cars", o.id, "hp")} /></Labeled></div></div><Check label="Lock hai: player nahi baith sakta" value={o.lock} onChange={put("cars", o.id, "lock", false)} /><Check label="Shuru me nahi hai, baad me aayegi" value={o.late} onChange={put("cars", o.id, "late", false)} /></>))}
    <h3>Saamaan</h3>{m.items.map((o) => card("items", o, "#7bd88f", ITEM_KINDS.find((c) => c[0] === o.kind)?.[1], <><Labeled label="Kya hai"><Pick value={o.kind} onChange={put("items", o.id, "kind", false)} options={ITEM_KINDS} /></Labeled><Check label="Shuru me nahi hai, baad me aayega" value={o.late} onChange={put("items", o.id, "late", false)} /></>))}
  </>;
}
function Rules({ m, say, open, setOpen }) {
  const ed = (list, id) => (fn, tag) => change((q) => fn(q[list].find((x) => x.id === id)), tag);
  return <>
    <h3>Ginti</h3><p>Number jo mission yaad rakhta hai, jaise kitne bacha liye. Text me {"{Ginti ka naam}"} likho to number dikhega.</p>
    {m.vars.map((v) => <div className="row" key={v.id} style={{ marginBottom: 6 }}><input type="text" aria-label="Ginti ka naam" value={v.name} onChange={(e) => ed("vars", v.id)((x) => { x.name = e.target.value; }, `${v.id}n`)} /><div style={{ width: 66, flex: "none" }}><Num value={v.v} aria-label="Shuru me kitni" onChange={(n) => ed("vars", v.id)((x) => { x.v = n; }, `${v.id}v`)} /></div><button className={v.show ? "on" : ""} title="Khelte hue screen par dikhe" onClick={() => ed("vars", v.id)((x) => { x.show = !x.show; })}>Dikhe</button><button className="quiet danger" aria-label="Hatao" onClick={() => change((q) => { q.vars = q.vars.filter((x) => x.id !== v.id); })}>✕</button></div>)}
    <button onClick={() => change((q) => { q.vars.push(newVar(q.vars.length + 1)); })}>+ Nayi ginti</button>
    <h3>Blocks</h3><p>Kaamon ka ek group jise kahin se bhi "Block chalao" se bulao.</p>
    {m.blocks.map((b) => <div className={`card${open === b.id ? " on" : ""}`} key={b.id} id={`go-${b.id}`}><div className="head" role="button" tabIndex={0} aria-expanded={open === b.id} onClick={() => setOpen(open === b.id ? null : b.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(open === b.id ? null : b.id)}><b className="grow cut">{b.name}</b><span className="soft">{b.do.length} kaam</span></div>
      {open === b.id && <div className="body"><div className="row" style={{ marginBottom: 8 }}><input type="text" aria-label="Block ka naam" value={b.name} onChange={(e) => ed("blocks", b.id)((x) => { x.name = e.target.value; }, `${b.id}n`)} /><button className="quiet danger" onClick={() => change((q) => { q.blocks = q.blocks.filter((x) => x.id !== b.id); })}>Hatao</button></div><Actions list={b.do} edit={(fn, tag) => ed("blocks", b.id)((x) => fn(x.do), tag)} m={m} path={b.id} say={say} /></div>}</div>)}
    <button onClick={() => { const b = newBlock(m.blocks.length + 1); change((q) => { q.blocks.push(b); }); setOpen(b.id); }}>+ Naya block</button>
    <h3>Rules</h3><p>Rule har waqt nazar rakhta hai: jab ye ho, to wo ho jaye.</p>
    {m.rules.map((r, i) => {
      const on = open === r.id, W = WHENS[r.t], set = (fn, tag) => change((q) => { fn(q.rules.find((x) => x.id === r.id)); }, tag);
      return <div className={`card${on ? " on" : ""}`} key={r.id} id={`go-${r.id}`}><div className="head" role="button" tabIndex={0} aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(on ? null : r.id)}><span className="num">{i + 1}</span><div className="grow"><div className="cut"><b>Jab: {W.label}</b></div><div className="cut soft">To: {r.do.map((a) => ACTIONS[a.t].label).join(", ") || "abhi kuch nahi"}</div></div></div>
        {on && <div className="body"><div className="row" style={{ margin: "4px 0 8px" }}><span className="grow" /><button className="quiet danger" onClick={() => change((q) => { q.rules.splice(i, 1); })}>Hatao</button></div>
          <Labeled label="Jab"><Pick value={r.t} onChange={(t) => change((q) => { q.rules[i] = { ...newRule(t), id: r.id, do: r.do, step: r.step, more: r.more, mode: r.mode, once: r.once, every: r.every }; })} options={Object.entries(WHENS).map(([k, x]) => [k, x.label])} /></Labeled>
          {W.f.map((f) => <Field key={f[0]} f={f} o={r} set={set} m={m} path={r.id} say={say} />)}
          <Check label="Ulta: jab ye NA ho" value={r.not} onChange={(v) => set((q) => { q.not = v; })} />
          <Group label="Aur shartein"><Conds list={r.more} edit={(fn, tag) => set((q) => fn(q.more), tag)} m={m} path={`${r.id}m`} say={say} /></Group>
          {r.more.length > 0 && <Labeled label="Kab chale"><Pick value={r.mode} onChange={(v) => set((q) => { q.mode = v; })} options={[["all", "Saari shartein sach hon"], ["any", "Koi ek bhi sach ho"]]} /></Labeled>}
          <Labeled label="Kab tak dekhna hai"><Pick value={r.step} onChange={(v) => set((q) => { q.step = v; })} options={m.steps.map((s, n) => [s.id, `Sirf step ${n + 1} me`])} none="Poore mission me" /></Labeled>
          <Check label="Sirf ek baar" value={r.once} onChange={(v) => set((q) => { q.once = v; })} />
          {!r.once && <Labeled label="Sach rahe to kitne second me phir se (0 = nahi)"><Num value={r.every} min={0} step={0.5} onChange={(v) => set((q) => { q.every = v; }, `${r.id}ev`)} /></Labeled>}
          <h3>To ye ho</h3><Actions list={r.do} edit={inside((q) => q.rules.find((x) => x.id === r.id).do)} m={m} path={`${r.id}do`} say={say} /></div>}</div>;
    })}
    <select value="" aria-label="Naya rule" onChange={(e) => { const r = newRule(e.target.value); change((q) => { q.rules.push(r); }); setOpen(r.id); }}><option value="">+ Naya rule: jab...</option>{Object.entries(WHENS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></>;
}
function Settings({ m, say }) {
  const put = (k, tag = true) => (v) => change((q) => { q[k] = v; }, tag ? `m${k}` : ""), others = useMissions((s) => s.missions).filter((x) => x.id !== m.id);
  return <>
    <Labeled label="Mission ka naam"><input type="text" value={m.title} onChange={(e) => put("title")(e.target.value)} /></Labeled>
    <Labeled label="Ek line me kahani"><textarea rows={2} value={m.desc} onChange={(e) => put("desc")(e.target.value)} /></Labeled>
    <Check label="Game me dikhao (map par M ka nishaan)" value={m.on} onChange={put("on", false)} />
    <div className="row" style={{ marginBottom: 10 }}><button onClick={() => useEdit.getState().setTool({ t: "start", say: "Map par click karo: mission yahan se shuru hoga" })}>Shuruaat ki jagah badlo</button><button onClick={() => E()?.flyTo(m.start)}>Wahan jao</button></div>
    <div className="row"><div className="grow"><Labeled label="Inaam ($)"><Num value={m.reward} min={0} step={100} onChange={put("reward")} /></Labeled></div><div className="grow"><Labeled label="Player ko shuru me hathiyar"><Pick value={m.gear} onChange={put("gear", false)} options={PLAYER_GUNS} none="Jo uske paas hai" /></Labeled></div></div>
    <div className="row"><div className="grow"><Labeled label="Time"><Pick value={m.hour >= 0 ? String(m.hour) : ""} onChange={(v) => put("hour", false)(v === "" ? -1 : +v)} none="Jaisa hai" options={[...Array(24)].map((_, h) => [String(h), `${h % 12 || 12} ${h < 12 ? "subah" : h < 16 ? "dopahar" : h < 20 ? "shaam" : "raat"}`])} /></Labeled></div><div className="grow"><Labeled label="Mausam"><Pick value={m.weather} onChange={put("weather", false)} options={WEATHERS.slice(1)} none="Jaisa hai" /></Labeled></div></div>
    <Labeled label="Kab khulega"><Pick value={m.after} onChange={put("after", false)} options={others.map((x) => [x.id, `"${x.title}" poora karne ke baad`])} none="Shuru se khula" /></Labeled>
    <Labeled label="Kaise shuru ho"><Pick value={m.auto} onChange={put("auto", false)} options={[["near", "Player paas aate hi khud"], ...(m.after ? [["next", "Pichla mission khatam hote hi khud (story)"]] : [])]} none="Player E dabaye" /></Labeled>
    <Check label="Alarm: kisi ne dekh liya to 4 second me sab dushman jaag jayenge" value={m.alarm} onChange={put("alarm", false)} />
    <Check label="Goli chalane par police aaye" value={m.police} onChange={put("police", false)} />
    <Check label="Dialogue screen par likhe bhi aayein" value={m.subs} onChange={put("subs", false)} />
    <h3>Medal</h3><p>Mission jeetne par dekha jata hai. Shart sach ho to medal aur uska paisa milta hai.</p>
    {m.medals.map((d, i) => { const set = (fn, tag) => change((q) => { fn(q.medals[i]); }, tag); return <div className="act" key={d.id}>
      <div className="row" style={{ marginBottom: 6 }}><input type="text" aria-label="Medal ka naam" value={d.text} onChange={(e) => set((q) => { q.text = e.target.value; }, `${d.id}t`)} /><button className="quiet danger" aria-label="Medal hatao" onClick={() => change((q) => { q.medals.splice(i, 1); })}>✕</button></div>
      <Conds list={d.conds} edit={(fn, tag) => set((q) => fn(q.conds), tag)} m={m} path={d.id} say={say} />
      <div style={{ marginTop: 7 }}><Labeled label="Bonus ($)"><Num value={d.cash} min={0} step={100} onChange={(v) => set((q) => { q.cash = v; }, `${d.id}c`)} /></Labeled></div></div>; })}
    <button onClick={() => change((q) => { q.medals.push(newMedal(...[["Kisi ne dekha nahi"], ["Laash kisi ko nahi mili", [{ ...newCond("body"), not: true }]], ["Bina zyada chot khaye", [{ ...newCond("dmg"), not: true }]]][q.medals.length % 3])); })}>+ Medal jodo</button>
  </>;
}

// ==================================================================== a scene, laid out in time
const actName = (a) => (a.t === "anim" ? animLibrary.clips[a.clip]?.name || "Animation" : a.t === "order" ? ORDERS[a.order.t].label : a.t === "say" ? a.text || "Dialogue" : a.t === "duo" ? animLibrary.clips[a.clip]?.name || "Do log" : a.t === "face" ? FACE_LIST.find((f) => f[0] === a.face)?.[1] || "Chehra" : ACTIONS[a.t].label);
function Film({ s, m }) {
  const [t, setT] = useState(0), [run, setRun] = useState(false), [cam, setCam] = useState(false), [pick, setPick] = useState(-1), [add, setAdd] = useState(null), ref = useRef(null), T = useRef(0);
  const talk = s.lines.map((l) => (l.audio ? 3.2 : 1.3 + (l.text || "").length * 0.062)), shotLen = s.shots.reduce((a, q) => a + q.dur, 0), talkLen = talk.reduce((a, b) => a + b, 0), long = (a) => (a.t === "anim" || a.t === "duo" ? animLibrary.clips[a.clip]?.duration || 1 : a.t === "face" ? a.s : a.t === "fade" || a.t === "slow" || a.t === "shake" || a.t === "cam" || a.t === "title" ? a.s : 0);
  const D = Math.max(3, shotLen, talkLen, ...s.start.map((a) => a.at0 + long(a))) * 1.04, at = (x) => `${(x / D) * 100}%`;
  const set = (fn, tag) => change((q) => { fn(q.steps.find((x) => x.id === s.id)); }, tag);
  const names = new Map([["player", "Bhasma"], ...m.people.map((p) => [p.id, p.name])]), lanes = new Map();
  s.start.forEach((a, i) => { const w = (a.t === "duo" ? [a.a] : typeof a.who === "string" ? [a.who] : a.t === "walk" ? ["player"] : a.who || []).filter((x) => names.has(x)); for (const k of w.length && a.t !== "cam" ? w : ["fx"]) { if (!lanes.has(k)) lanes.set(k, []); lanes.get(k).push([a, i]); } });
  T.current = t;
  useEffect(() => { const X = E(); if (cam) X?.setFilm({ shots: s.shots, t, acts: s.start.filter((a) => a.t === "anim" && animLibrary.clips[a.clip]).map((a) => ({ who: a.who, at: a.at0, clip: animLibrary.clips[a.clip] })) }); }, [cam, t, s]);
  useEffect(() => { const X = E(); if (X) X.onFilmEnd = () => { setRun(false); setCam(false); X.setFilm(null); }; return () => { X?.setFilm(null); if (X) X.onFilmEnd = null; }; }, []);
  useEffect(() => { if (!run) return undefined; let id = 0, last = performance.now(); const f = (n) => { const x = T.current + (n - last) / 1000; last = n; if (x >= D) { setT(0); setRun(false); return; } setT(x); id = requestAnimationFrame(f); }; id = requestAnimationFrame(f); return () => cancelAnimationFrame(id); }, [run, D]);
  const sec = (e) => { const r = ref.current.getBoundingClientRect(); return Math.max(0, Math.min(D, ((e.clientX - r.left) / r.width) * D)); };
  const drag = (e, fn) => { e.preventDefault(); e.stopPropagation(); const r = ref.current.getBoundingClientRect(), x0 = e.clientX, k = D / r.width; const mv = (q) => fn((q.clientX - x0) * k, q), up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); }; window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); };
  const seek = (e) => { setRun(false); setCam(true); setT(sec(e)); drag(e, (_, q) => setT(sec(q))); };
  let c = 0, l = 0;
  const now = <div className="now" style={{ left: at(Math.min(t, D)) }} />, gap = D > 24 ? 4 : D > 12 ? 2 : 1;
  return <div className="panel film">
    <div className="row" style={{ marginBottom: 6, flexWrap: "wrap" }}><button className="go" onClick={() => { setCam(true); setRun(!run); }}>{run ? "Roko" : "Scene dekho"}</button><span className="soft" style={{ width: 74 }}>{t.toFixed(1)} / {(D / 1.04).toFixed(1)}s</span>
      <select value="" style={{ width: 170 }} aria-label="Acting jodo" onChange={(e) => setAdd({ who: e.target.value })}><option value="">+ Kisi se acting karao...</option>{[...names].map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
      <select value="" style={{ width: 170 }} aria-label="Is pal kuch ho" onChange={(e) => { const a = { ...newAction(e.target.value), at0: +t.toFixed(1) }; set((q) => { q.start.push(a); }); setPick(s.start.length); }}><option value="">+ Is pal kuch aur ho...</option>{actOptions}</select>
      <button onClick={() => { const q = E().shot(); set((x) => { x.shots.push(q); }); }}>Camera view lo</button><span className="grow" />{pick >= 0 && s.start[pick] && <><span className="cut soft" style={{ maxWidth: 170 }}>{actName(s.start[pick])}</span><button className="quiet danger" onClick={() => { set((q) => { q.start.splice(pick, 1); }); setPick(-1); }}>Hatao</button></>}</div>
    {add && <div className="act"><div className="row" style={{ marginBottom: 5 }}><b className="grow">{names.get(add.who)} kya kare, {t.toFixed(1)}s par?</b><button className="quiet" onClick={() => window.dispatchEvent(new CustomEvent("open-studio"))}>Nayi animation banao</button><button className="quiet" onClick={() => setAdd(null)}>Rehne do</button></div><ClipField value="" onChange={(clip) => { set((q) => { q.start.push({ ...newAction("anim"), who: add.who, clip, at0: +t.toFixed(1) }); }); setAdd(null); }} /></div>}
    <div style={{ overflowY: "auto", minHeight: 0 }}>
      <div className="lane"><span /><div className="strip rule" ref={ref} onPointerDown={seek}>{Array.from({ length: Math.floor(D / gap) + 1 }, (_, i) => <span key={i} style={{ left: at(i * gap) }}>{i * gap}</span>)}{now}</div></div>
      <div className="lane"><span className="cut">Camera</span><div className="strip" onPointerDown={seek}>{s.shots.map((q, i) => { const x = c; c += q.dur; return <div key={i} className={`clip${cam && t >= x && t < x + q.dur ? " on" : ""}`} style={{ left: at(x), width: `calc(${at(q.dur)} - 2px)` }}>{i + 1}. {VIEWS.find((v) => v[0] === (q.mode || "free"))[1]}<i onPointerDown={(e) => { const d0 = q.dur; drag(e, (d) => set((y) => { y.shots[i].dur = Math.max(0.3, +(d0 + d).toFixed(1)); }, `dur${i}`)); }} /></div>; })}{now}</div></div>
      {s.lines.length > 0 && <div className="lane"><span className="cut">Dialogue</span><div className="strip" onPointerDown={seek}>{s.lines.map((q, i) => { const x = l; l += talk[i]; return <div key={i} className="clip say" style={{ left: at(x), width: `calc(${at(talk[i])} - 2px)` }}>{names.get(q.who)}: {q.text}</div>; })}{now}</div></div>}
      {[...lanes].map(([k, list]) => <div className="lane" key={k}><span className="cut">{names.get(k) || "Effects"}</span><div className="strip" onPointerDown={seek}>{list.map(([a, i]) => <div key={i} className={`clip do${pick === i ? " on" : ""}`} style={{ left: at(a.at0), width: long(a) ? `calc(${at(long(a))} - 1px)` : "auto" }} title={actName(a)} onPointerDown={(e) => { setPick(i); const t0 = a.at0; drag(e, (d) => set((q) => { q.start[i].at0 = Math.max(0, +(t0 + d).toFixed(1)); }, `at${i}`)); }}>{actName(a)}</div>)}{now}</div></div>)}
    </div></div>;
}

// ==================================================================== map to fly around with
function MapModal({ close }) {
  const ref = useRef(null), m = useEdit((s) => s.m), size = Math.min(window.innerHeight * 0.72, 680), k = size / (HALF * 2);
  useEffect(() => {
    const g = ref.current.getContext("2d"), art = getMapArt();
    g.fillStyle = "#14385a"; g.fillRect(0, 0, size, size);
    if (art) { g.save(); g.setTransform(k, 0, 0, k, size / 2, size / 2); drawGroundAndRoads(g, art, k); g.restore(); }
    const dot = (o, c, r) => { g.fillStyle = c; g.strokeStyle = "#000"; g.beginPath(); g.arc(o.x * k + size / 2, o.z * k + size / 2, r, 0, 7); g.fill(); g.stroke(); };
    m.places.forEach((o) => dot(o, "#f2a516", 4)); m.cars.forEach((o) => dot(o, "#9fb3c8", 3.5)); m.people.forEach((o) => dot(o, SIDES[o.side].color, 3.5)); dot(m.start, "#ffd23f", 6);
    const p = E().pos; dot(p, "#fff", 4);
  }, [m, size, k]);
  const go = (x, z) => { E().flyTo({ x, z }, 26); close(); };
  return <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && close()}><div role="dialog" aria-label="Map">
    <div className="row" style={{ marginBottom: 10 }}><h2 className="grow">Map par click karo, camera wahan pahuch jayega</h2><button onClick={close}>Band karo</button></div>
    <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}><canvas ref={ref} width={size} height={size} style={{ cursor: "crosshair", borderRadius: 6 }} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go((e.clientX - r.left - size / 2) / k, (e.clientY - r.top - size / 2) / k); }} />
      <div style={{ width: 190, maxHeight: size, overflowY: "auto" }}>{Object.values(TELEPORTS).map(([x, z, n]) => <button key={n} className="quiet" style={{ display: "block", width: "100%", textAlign: "left" }} onClick={() => go(x, z)}>{n}</button>)}</div></div></div></div>;
}
function MakeModal({ close, open }) {
  const [kind, setKind] = useState("any"), [level, setLevel] = useState(2), [where, setWhere] = useState(""), [bad, setBad] = useState("");
  const e = E().e, spot = () => { if (where) { const t = TELEPORTS[where]; return { x: t[0], z: t[1] }; } const p = E().active ? E().pos : E().home(); return { x: p.x, z: p.z }; };
  const make = () => {
    try {
      let { x, z } = spot(); const f = e.chunkManager.resolveCollision(x, z, 0.6, E().ground(x, z, 60) + 0.3).hit && e.chunkManager.freeNear(x, z, 0.6, 0.5); if (f) { x = f.x; z = f.z; }
      const y = E().ground(x, z, 60); if (y < -0.4) { setBad("Yahan paani hai. Koi aur jagah chuno."); return; }
      open(generate(kind, { at: { x: Math.round(x * 10) / 10, y, z: Math.round(z * 10) / 10 }, level, cm: e.chunkManager, nav: e.nav }));
    } catch (err) { console.error(err); setBad("Is jagah mission nahi bana. Doosri jagah chuno."); }
  };
  return <div className="modal" onPointerDown={(ev) => ev.target === ev.currentTarget && close()}><div role="dialog" aria-label="Mission generator" style={{ width: 760 }}>
    <h2 style={{ marginBottom: 12 }}>Kaisa mission chahiye?</h2>
    <div className="kinds">{[["any", "Kuch bhi", "Game khud chunega"], ...KINDS].map(([k, n, d]) => <button key={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{n}<span>{d}</span></button>)}</div>
    <div className="row" style={{ margin: "16px 0", gap: 14, alignItems: "flex-end" }}>
      <Group label="Kitna mushkil"><div className="row">{["Aasaan", "Theek", "Mushkil"].map((n, i) => <button key={n} className={level === i + 1 ? "on" : ""} onClick={() => setLevel(i + 1)}>{n}</button>)}</div></Group>
      <div className="grow"><Labeled label="Kahan"><Pick value={where} onChange={setWhere} options={Object.entries(TELEPORTS).map(([k, t]) => [k, t[2]])} none={E()?.active ? "Jahan camera hai" : "Jahan player khada hai"} /></Labeled></div></div>
    {bad && <div className="warn">{bad}</div>}
    <div className="row"><button className="go" onClick={make}>Mission banao</button><span className="soft grow">Banne ke baad sab kuch badla ja sakta hai.</span><button onClick={close}>Rehne do</button></div></div></div>;
}

// ==================================================================== the whole tool
export default function MissionMaker() {
  const { missions, pack, error, done } = useMissions(), { m, tool, tab, undo, redo, dirty } = useEdit();
  const [toast, setToast] = useState(""), [modal, setModal] = useState(""), [open, setOpen] = useState(null), [ask, setAsk] = useState(null), file = useRef(null), timer = useRef(0), last = useRef(null);
  const say = (t) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(""), 3200); };
  const close = () => useMissions.setState({ open: false });

  useEffect(() => { E()?.setActive(!!m); return () => E()?.setActive(false); }, [!m]); // eslint-disable-line
  // saved by itself a moment after every change
  useEffect(() => {
    if (!m || !dirty || last.current === m) return undefined;
    const t = setTimeout(() => { last.current = m; useMissions.getState().save(m).then((ok) => { if (ok && useEdit.getState().m === m) useEdit.setState({ dirty: false }); }); }, 700);
    return () => clearTimeout(t);
  }, [m, dirty]);
  const keep = async () => { const U = useEdit.getState(); if (U.m && U.dirty) { await useMissions.getState().save(U.m); useEdit.setState({ dirty: false }); } };
  const edit = (x) => { useEdit.getState().open(structuredClone(x)); useEdit.setState({ tab: "story" }); setModal(""); if (E()) { E().flown = true; E().flyTo(x.start, 16); } };
  const fresh = (x) => { edit(x); useEdit.setState({ dirty: true }); };
  const blank = () => { const p = E().home(); fresh(newMission({ x: Math.round(p.x * 10) / 10, y: p.y, z: Math.round(p.z * 10) / 10 })); };
  const list = async () => { await keep(); useEdit.setState({ m: null, sel: null, tool: null }); };
  const bad = m ? problems(m) : [];
  const [tried, setTried] = useState(false), [many, setMany] = useState(1);
  const go = (g) => { useEdit.setState({ tab: g.tab }); if (g.tab === "cast") useEdit.getState().select({ list: "people", id: g.id }); else setOpen(g.id); setTimeout(() => document.getElementById(`go-${g.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60); };
  const test = async (from = 0) => { if (bad.length) { setTried(true); say(`Pehle ${bad.length} cheez theek karo`); return; } await keep(); setTried(false); const x = useEdit.getState().m; close(); setTimeout(() => window.__MISSIONS__.start(x, { test: true, from }), 60); };
  const toGame = async () => {
    try { const p = gamePack(); if (!p.missions.length && !p.clips.length && !p.combos.length) { say("Pehle kisi mission me \"Game me dikhao\" on karo"); return; } const r = await fetch("/__gamepack", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }); say(r.ok ? `Game ki file me gaye: ${p.missions.length} mission, ${p.clips.length} animation, ${p.combos.length} combo` : "File me nahi likha gaya"); } catch { say("File me nahi likha gaya"); }
  };
  const bring = async (f) => { try { const l = await useMissions.getState().importText(await f.text()); say(l.length ? `${l.length} mission aa gaye` : "Is file me koi mission nahi mila"); } catch { say("Ye mission ki file nahi hai"); } };

  const css = <>{toast && <div className="toast" role="status">{toast}</div>}{modal === "make" && <MakeModal close={() => setModal("")} open={fresh} />}{modal === "map" && <MapModal close={() => setModal("")} />}</>;
  if (!m) return (
    <div className="stu" onKeyDown={quiet}>
      <div className="panel" style={{ inset: "5vh auto 5vh 50%", transform: "translateX(-50%)", width: "min(720px, 94vw)" }}>
        <div className="row" style={{ padding: "14px 16px", borderBottom: "1px solid var(--line)" }}><h2 className="grow">Mission Maker</h2><button onClick={close}>Band karo</button></div>
        <div className="scroll" style={{ padding: 16 }}>
          <div className="row" style={{ marginBottom: 16, flexWrap: "wrap" }}><button className="go" onClick={() => setModal("make")}>Mission generate karo</button><button onClick={blank}>Khaali se shuru karo</button><span className="grow" /><button onClick={() => file.current.click()}>File se laao</button>{missions.length > 0 && <button onClick={() => download("gangster_missions", { ...gamePack(), missions: missions.map(withAssets) })}>Sab ki file banao</button>}{LOCAL && <button onClick={toGame} title="client/public/gamepack.json me likhta hai. Agle deploy ke baad sabko dikhega.">Game me daalo</button>}</div>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files[0]; if (f) bring(f); e.target.value = ""; }} />
          {error && <div className="warn">{error}</div>}
          {!missions.length && !pack.length && <p style={{ padding: "18px 0" }}>Abhi koi mission nahi hai. "Mission generate karo" se ek poora mission turant ban jata hai; phir use apne hisaab se badal lo.</p>}
          {missions.map((x) => <div className="card" key={x.id}><div className="head" style={{ cursor: "default" }}><div className="grow"><div className="cut"><b>{x.title}</b></div><div className="cut soft">{x.steps.length} step, {x.people.length} log{done[x.id] ? `, ${done[x.id]} baar poora` : ""}</div></div>
            <label className="row" style={{ cursor: "pointer" }}><input type="checkbox" checked={x.on} onChange={(e) => useMissions.getState().save({ ...x, on: e.target.checked })} />Game me</label>
            <button onClick={() => edit(x)}>Kholo</button><button className="quiet" onClick={() => fresh({ ...structuredClone(x), id: uid("m"), title: `${x.title} (copy)`, on: false })}>Copy</button><button className="quiet" onClick={() => download(x.title, withAssets(x))}>File</button>
            {ask === x.id ? <button className="danger" style={{ color: "var(--bad)" }} onClick={() => { useMissions.getState().remove(x.id); setAsk(null); }}>Pakka delete?</button> : <button className="quiet danger" onClick={() => setAsk(x.id)}>Delete</button>}</div></div>)}
          {pack.filter((p) => !missions.some((x) => x.id === p.id)).map((x) => <div className="card" key={x.id}><div className="head" style={{ cursor: "default" }}><div className="grow"><b>{x.title}</b><div className="soft">Game ka apna mission</div></div><button onClick={() => fresh(structuredClone(x))}>Badlo</button></div></div>)}
        </div>
      </div>{css}
    </div>);

  const scene = tab === "story" && m.steps.find((s) => s.id === open && s.t === "scene");
  const T = tool && tool.t === "person" ? { ...tool, n: undefined } : tool, pick = (t) => useEdit.getState().setTool(T && JSON.stringify({ ...T, say: 0, then: 0 }) === JSON.stringify({ ...t, say: 0, then: 0 }) ? null : t);
  return (
    <div className="stu" onKeyDown={quiet}>
      <div className="panel" style={{ left: 12, top: 12, bottom: 12, width: 392 }}>
        <div className="row" style={{ padding: "10px 12px" }}><button className="quiet" onClick={list}>← Missions</button><b className="cut grow" style={{ fontSize: 15 }}>{m.title}</b><span className="soft" style={{ fontSize: 12 }}>{dirty ? "Save ho raha hai" : "Saved"}</span></div>
        <div className="tabs" role="tablist">{[["story", "Kahani"], ["cast", "Log"], ["things", "Cheezein"], ["rules", "Logic"], ["settings", "Mission"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => useEdit.setState({ tab: k })}>{n}</button>)}</div>
        <div className="scroll">
          {tried && bad.length > 0 && <div className="warn"><b>Ye theek karna baaki hai</b>{bad.slice(0, 6).map((b, i) => <button key={i} onClick={() => go(b.go)}>{b.msg}</button>)}{bad.length > 6 && <span className="soft">aur {bad.length - 6}</span>}</div>}
          {tab === "story" && <Story m={m} say={say} open={open} setOpen={setOpen} test={test} />}
          {tab === "cast" && <Cast m={m} say={say} />}
          {tab === "things" && <Things m={m} />}
          {tab === "rules" && <Rules m={m} say={say} open={open} setOpen={setOpen} />}
          {tab === "settings" && <Settings m={m} say={say} />}
        </div>
      </div>
      <div className="panel" style={{ right: 12, top: 12, flexDirection: "row", padding: 7, gap: 6 }}>
        <button disabled={!undo.length} onClick={() => useEdit.getState().back()} title="Ctrl+Z">Undo</button><button disabled={!redo.length} onClick={() => useEdit.getState().forth()} title="Ctrl+Y">Redo</button><button onClick={() => setModal("map")}>Map</button><button onClick={async () => { await keep(); close(); }}>Band karo</button><button className="go" onClick={() => test(0)}>Khel ke dekho</button>
      </div>
      {scene && !T && <Film key={scene.id} s={scene} m={m} />}
      {(!scene || T) && <div className="hint">{T ? T.say || "Zameen par click karo. Shift dabaye rakho to kai saare. Esc: rehne do" : "W A S D udo, Space upar, C neeche, right mouse se dekho. Click: chuno, kheench ke hilao, Q E se ghumao"}</div>}
      <div className="bar" role="toolbar" aria-label="Map par rakho">
        {Object.entries(SIDES).map(([k, s]) => <button key={k} className={T?.t === "person" && T.side === k ? "on" : ""} onClick={() => { pick({ t: "person", side: k }); const t = useEdit.getState().tool; if (t && many > 1) useEdit.getState().setTool({ ...t, n: many }); }}><span className="dot" style={{ background: s.color, display: "inline-block", marginRight: 6 }} />{s.label}</button>)}
        <select style={{ width: 66 }} value={many} aria-label="Ek click me kitne log" title="Ek click me kitne log" onChange={(e) => { const n = +e.target.value; e.target.blur(); setMany(n); if (tool?.t === "person") useEdit.getState().setTool({ ...tool, n }); }}>{[1, 2, 3, 5, 8, 12].map((n) => <option key={n} value={n}>x{n}</option>)}</select>
        <select style={{ width: 104 }} value={T?.t === "car" ? T.type : ""} aria-label="Gaadi rakho" onChange={(e) => { e.target.blur(); pick({ t: "car", type: e.target.value }); }}><option value="">Gaadi...</option>{CAR_TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select style={{ width: 112 }} value={T?.t === "item" ? T.kind : ""} aria-label="Saamaan rakho" onChange={(e) => { e.target.blur(); pick({ t: "item", kind: e.target.value }); }}><option value="">Saamaan...</option>{ITEM_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select style={{ width: 104 }} value={T?.t === "room" ? T.kind : ""} aria-label="Kamra rakho" onChange={(e) => { e.target.blur(); pick({ t: "room", kind: e.target.value, say: "Khaali zameen par click karo. Q E se ghumao, kheench ke hilao" }); }}><option value="">Kamra...</option>{ROOM_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <button className={T?.t === "place" ? "on" : ""} onClick={() => pick({ t: "place" })}>Jagah</button>
      </div>{css}
    </div>);
}
