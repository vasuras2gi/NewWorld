import { useEffect, useRef, useState } from "react";
import { STYLE_IDS, FIGHT_STYLES } from "../animation/FightStyles";
import { combos } from "../animation/Combos";
import { ACTIONS, CAR_TYPES, ITEM_KINDS, ORDERS, PLAYER_GUNS, SIDES, STEPS, WEAPONS, WEATHERS, WHENS, newAction, newMission, newOrder, newRule, newStep, problems, uid } from "../missions/schema";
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
const move = (a, i, d) => { const j = i + d; if (j >= 0 && j < a.length) [a[i], a[j]] = [a[j], a[i]]; };

// ==================================================================== one field of a form
function Pick({ value, onChange, options, none }) {
  const lost = value && !options.some((o) => o[0] === value);
  return <select value={value || ""} onChange={(e) => onChange(e.target.value)}>{none !== undefined && <option value="">{none}</option>}{lost && <option value={value}>(delete ho chuka)</option>}{options.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>;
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
    case "step": return <Labeled label={label}><Pick value={v} onChange={put} options={m.steps.map((s, i) => [s.id, `${i + 1}. ${STEPS[s.t].label}`])} none="Chuno..." /></Labeled>;
    case "clip": return <Group label={label}><ClipField value={v} onChange={put} /></Group>;
    case "place": return <Group label={label}><div className="row"><Pick value={v} onChange={put} options={places} none={/khaali|Ya kis/.test(label) ? "Koi nahi" : "Chuno..."} /><button onClick={() => placeByClick(put)}>Map par</button></div></Group>;
    case "places": return <Group label={label}><Many value={v} onChange={put} options={places} ordered /><button style={{ marginTop: 5 }} onClick={() => placeByClick((id) => set((q) => { (q[k] ||= []).push(id); }), true)}>Map par click karke jodo</button></Group>;
    case "order": return <Group label={label}><OrderForm o={v} set={(fn, tag) => set((q) => fn(q[k]), tag)} replace={(n) => put(n)} m={m} path={`${path}.${k}`} say={say} /></Group>;
    case "audio": return <Group label={label}><Voice id={v} put={put} m={m} say={say} /></Group>;
    case "lines": return <Group label={label}><Lines v={v || []} put={put} m={m} who={who} say={say} /></Group>;
    case "shots": return <Group label={label}><Shots v={v || []} put={put} /></Group>;
    case "opts": return <Group label={label}>{(v || []).map((q, i) => (
      <div className="act" key={i}><div className="row"><input type="text" aria-label={`Jawab ${i + 1}`} value={q.text} onChange={(e) => put(v.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} /><button className="quiet danger" aria-label="Jawab hatao" disabled={v.length < 2} onClick={() => put(v.filter((_, j) => j !== i))}>✕</button></div>
        <div style={{ marginTop: 5 }}><Pick value={q.to} onChange={(to) => put(v.map((x, j) => (j === i ? { ...x, to } : x)))} options={m.steps.map((s, n) => [s.id, `Phir step ${n + 1}: ${s.text || STEPS[s.t].label}`])} none="Phir agla step" /></div></div>))}
      {(v || []).length < 4 && <button onClick={() => put([...(v || []), { text: "", to: "" }])}>Ek aur jawab</button>}</Group>;
    default: return null;
  }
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
      <Voice id={l.audio} put={(a) => up(i, { audio: a })} m={m} say={say} />
    </div>))}<button onClick={() => put([...v, { who: v.length ? v[Math.max(0, v.length - 2)].who : "player", text: "" }])}>Dialogue jodo</button></>;
}
function Shots({ v, put }) {
  const up = (i, o) => put(v.map((x, j) => (j === i ? { ...x, ...o } : x)));
  return <><p style={{ fontSize: 12 }}>Camera ko udaakar sahi jagah le jao, phir view le lo.</p>{v.map((s, i) => (
    <div className="act" key={i}>
      <div className="row"><b>Shot {i + 1}</b><span className="grow" /><button onClick={() => E()?.view(s)}>Dekho</button><button onClick={() => up(i, { ...E().shot(), dur: s.dur, glide: s.glide })}>View badlo</button><button className="quiet danger" aria-label="Shot hatao" onClick={() => put(v.filter((_, j) => j !== i))}>✕</button></div>
      <div className="row" style={{ marginTop: 6 }}><span className="soft">Second</span><div style={{ width: 70 }}><Num value={s.dur} step={0.5} min={0.2} max={60} onChange={(dur) => up(i, { dur })} aria-label="Kitne second" /></div><span className="soft">Zoom</span><input type="range" min={15} max={80} value={95 - s.fov} onChange={(e) => up(i, { fov: 95 - e.target.value })} aria-label="Zoom" /></div>
      <div style={{ marginTop: 6 }}><Check label={i < v.length - 1 ? "Agle shot tak camera ghoomte hue jaye" : "Dheere dheere paas jaye"} value={s.glide} onChange={(glide) => up(i, { glide })} /></div>
    </div>))}<button onClick={() => put([...v, E().shot()])}>Abhi wala view lo</button></>;
}
function OrderForm({ o, set, replace, m, path, say }) {
  return <><Pick value={o.t} onChange={(t) => replace(newOrder(t))} options={Object.entries(ORDERS).map(([k, x]) => [k, x.label])} /><div style={{ marginTop: 7 }}>{ORDERS[o.t].f.map((f) => <Field key={f[0]} f={f} o={o} set={set} m={m} path={path} say={say} />)}</div></>;
}
/** A list of actions, each with its own delay. at(m) finds the list inside the mission. */
function Actions({ list, at, m, path, say }) {
  return <>{list.map((a, i) => (
    <div className="act" key={i}>
      <div className="row" style={{ marginBottom: 6 }}><Pick value={a.t} onChange={(t) => change((q) => { at(q)[i] = { ...newAction(t), at0: a.at0 }; })} options={Object.entries(ACTIONS).map(([k, x]) => [k, x.label])} /><button className="quiet" aria-label="Upar" disabled={!i} onClick={() => change((q) => move(at(q), i, -1))}>↑</button><button className="quiet danger" aria-label="Hatao" onClick={() => change((q) => { at(q).splice(i, 1); })}>✕</button></div>
      {ACTIONS[a.t].f.map((f) => <Field key={f[0]} f={f} o={a} set={(fn, tag) => change((q) => { fn(at(q)[i]); }, tag)} m={m} path={`${path}${i}`} say={say} />)}
      <div className="row"><span className="soft" style={{ whiteSpace: "nowrap" }}>Kitne second baad</span><div style={{ width: 74 }}><Num value={a.at0} step={0.5} min={0} onChange={(v) => change((q) => { at(q)[i].at0 = v; }, `${path}${i}at`)} aria-label="Kitne second baad" /></div></div>
    </div>))}
    <select value="" aria-label="Kuch hone do" onChange={(e) => { const t = e.target.value; change((q) => { at(q).push(newAction(t)); }); }}><option value="">+ Kuch hone do...</option>{Object.entries(ACTIONS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></>;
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
          {s.t !== "end" && s.t !== "choice" && <Labeled label="Screen par goal"><input type="text" value={s.text} onChange={(e) => set((q) => { q.text = e.target.value; }, `${s.id}text`)} /></Labeled>}
          {S.f.map((f) => <Field key={f[0]} f={f} o={s} set={set} m={m} path={s.id} say={say} />)}
          {!["end", "choice", "scene", "wait", "survive"].includes(s.t) && <Labeled label="Time limit, second me (0 = koi nahi)"><Num value={s.limit} min={0} onChange={(v) => set((q) => { q.limit = v; }, `${s.id}lim`)} /></Labeled>}
          <h3>Step shuru hote hi</h3><Actions list={s.start} at={(q) => q.steps.find((x) => x.id === s.id).start} m={m} path={`${s.id}st`} say={say} />
          {s.t !== "end" && <><h3>Step pura hone par</h3><Actions list={s.done} at={(q) => q.steps.find((x) => x.id === s.id).done} m={m} path={`${s.id}dn`} say={say} />
            {s.t !== "choice" && <div style={{ marginTop: 12 }}><Labeled label="Iske baad"><Pick value={s.next} onChange={(v) => set((q) => { q.next = v; })} options={m.steps.filter((x) => x.id !== s.id).map((x) => [x.id, `Step ${m.steps.indexOf(x) + 1}: ${x.text || STEPS[x.t].label}`])} none="Agla step" /></Labeled></div>}</>}
        </div>}
      </div>;
    })}
    <h3>Naya step</h3><div className="wrap">{Object.entries(STEPS).map(([k, x]) => <button key={k} onClick={() => add(k)}>{x.label}</button>)}</div>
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
    <h3>Gaadiyan</h3>{m.cars.map((o) => card("cars", o, "#9fb3c8", CAR_TYPES.find((c) => c[0] === o.type)?.[1], <><div className="row"><div className="grow"><Labeled label="Kaunsi"><Pick value={o.type} onChange={put("cars", o.id, "type", false)} options={CAR_TYPES} /></Labeled></div><Labeled label="Rang"><input type="color" value={hex(o.color)} onChange={(e) => put("cars", o.id, "color")(unhex(e.target.value))} /></Labeled><div style={{ width: 84 }}><Labeled label="Health"><Num value={o.hp} min={10} step={10} onChange={put("cars", o.id, "hp")} /></Labeled></div></div><Check label="Lock hai: player nahi baith sakta" value={o.lock} onChange={put("cars", o.id, "lock", false)} /><Check label="Shuru me nahi hai, baad me aayegi" value={o.late} onChange={put("cars", o.id, "late", false)} /></>))}
    <h3>Saamaan</h3>{m.items.map((o) => card("items", o, "#7bd88f", ITEM_KINDS.find((c) => c[0] === o.kind)?.[1], <><Labeled label="Kya hai"><Pick value={o.kind} onChange={put("items", o.id, "kind", false)} options={ITEM_KINDS} /></Labeled><Check label="Shuru me nahi hai, baad me aayega" value={o.late} onChange={put("items", o.id, "late", false)} /></>))}
  </>;
}
function Rules({ m, say, open, setOpen }) {
  return <><p>Rule har waqt nazar rakhta hai: jab ye ho, to wo ho jaye.</p>
    {m.rules.map((r, i) => {
      const on = open === r.id, W = WHENS[r.t], set = (fn, tag) => change((q) => { fn(q.rules.find((x) => x.id === r.id)); }, tag);
      return <div className={`card${on ? " on" : ""}`} key={r.id} id={`go-${r.id}`}><div className="head" role="button" tabIndex={0} aria-expanded={on} onClick={() => setOpen(on ? null : r.id)} onKeyDown={(e) => e.key === "Enter" && setOpen(on ? null : r.id)}><span className="num">{i + 1}</span><div className="grow"><div className="cut"><b>Jab: {W.label}</b></div><div className="cut soft">To: {r.do.map((a) => ACTIONS[a.t].label).join(", ") || "abhi kuch nahi"}</div></div></div>
        {on && <div className="body"><div className="row" style={{ margin: "4px 0 8px" }}><span className="grow" /><button className="quiet danger" onClick={() => change((q) => { q.rules.splice(i, 1); })}>Hatao</button></div>
          <Labeled label="Jab"><Pick value={r.t} onChange={(t) => change((q) => { q.rules[i] = { ...newRule(t), id: r.id, do: r.do, step: r.step }; })} options={Object.entries(WHENS).map(([k, x]) => [k, x.label])} /></Labeled>
          {W.f.map((f) => <Field key={f[0]} f={f} o={r} set={set} m={m} path={r.id} say={say} />)}
          <Labeled label="Kab tak dekhna hai"><Pick value={r.step} onChange={(v) => set((q) => { q.step = v; })} options={m.steps.map((s, n) => [s.id, `Sirf step ${n + 1} me`])} none="Poore mission me" /></Labeled>
          <Check label="Sirf ek baar" value={r.once} onChange={(v) => set((q) => { q.once = v; })} />
          <h3>To ye ho</h3><Actions list={r.do} at={(q) => q.rules.find((x) => x.id === r.id).do} m={m} path={`${r.id}do`} say={say} /></div>}</div>;
    })}
    <select value="" aria-label="Naya rule" onChange={(e) => { const r = newRule(e.target.value); change((q) => { q.rules.push(r); }); setOpen(r.id); }}><option value="">+ Naya rule: jab...</option>{Object.entries(WHENS).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select></>;
}
function Settings({ m }) {
  const put = (k, tag = true) => (v) => change((q) => { q[k] = v; }, tag ? `m${k}` : ""), others = useMissions((s) => s.missions).filter((x) => x.id !== m.id);
  return <>
    <Labeled label="Mission ka naam"><input type="text" value={m.title} onChange={(e) => put("title")(e.target.value)} /></Labeled>
    <Labeled label="Ek line me kahani"><textarea rows={2} value={m.desc} onChange={(e) => put("desc")(e.target.value)} /></Labeled>
    <Check label="Game me dikhao (map par M ka nishaan)" value={m.on} onChange={put("on", false)} />
    <div className="row" style={{ marginBottom: 10 }}><button onClick={() => useEdit.getState().setTool({ t: "start", say: "Map par click karo: mission yahan se shuru hoga" })}>Shuruaat ki jagah badlo</button><button onClick={() => E()?.flyTo(m.start)}>Wahan jao</button></div>
    <div className="row"><div className="grow"><Labeled label="Inaam ($)"><Num value={m.reward} min={0} step={100} onChange={put("reward")} /></Labeled></div><div className="grow"><Labeled label="Player ko shuru me hathiyar"><Pick value={m.gear} onChange={put("gear", false)} options={PLAYER_GUNS} none="Jo uske paas hai" /></Labeled></div></div>
    <div className="row"><div className="grow"><Labeled label="Time"><Pick value={m.hour >= 0 ? String(m.hour) : ""} onChange={(v) => put("hour", false)(v === "" ? -1 : +v)} none="Jaisa hai" options={[...Array(24)].map((_, h) => [String(h), `${h % 12 || 12} ${h < 12 ? "subah" : h < 16 ? "dopahar" : h < 20 ? "shaam" : "raat"}`])} /></Labeled></div><div className="grow"><Labeled label="Mausam"><Pick value={m.weather} onChange={put("weather", false)} options={WEATHERS.slice(1)} none="Jaisa hai" /></Labeled></div></div>
    <Labeled label="Kab khulega"><Pick value={m.after} onChange={put("after", false)} options={others.map((x) => [x.id, `"${x.title}" poora karne ke baad`])} none="Shuru se khula" /></Labeled>
    <Check label="Goli chalane par police aaye" value={m.police} onChange={put("police", false)} />
    <Check label="Dialogue screen par likhe bhi aayein" value={m.subs} onChange={put("subs", false)} />
  </>;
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
  const [tried, setTried] = useState(false);
  const go = (g) => { useEdit.setState({ tab: g.tab }); if (g.tab === "cast") useEdit.getState().select({ list: "people", id: g.id }); else setOpen(g.id); setTimeout(() => document.getElementById(`go-${g.id}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 60); };
  const test = async (from = 0) => { if (bad.length) { setTried(true); say(`Pehle ${bad.length} cheez theek karo`); return; } await keep(); setTried(false); const x = useEdit.getState().m; close(); setTimeout(() => window.__MISSIONS__.start(x, { test: true, from }), 60); };
  const toGame = async () => {
    try { const p = gamePack(); if (!p.missions.length) { say("Pehle kisi mission me \"Game me dikhao\" on karo"); return; } const r = await fetch("/__gamepack", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) }); say(r.ok ? `${p.missions.length} mission game ki file me aa gaye` : "File me nahi likha gaya"); } catch { say("File me nahi likha gaya"); }
  };
  const bring = async (f) => { try { const l = await useMissions.getState().importText(await f.text()); say(l.length ? `${l.length} mission aa gaye` : "Is file me koi mission nahi mila"); } catch { say("Ye mission ki file nahi hai"); } };

  const css = <>{toast && <div className="toast" role="status">{toast}</div>}{modal === "make" && <MakeModal close={() => setModal("")} open={fresh} />}{modal === "map" && <MapModal close={() => setModal("")} />}</>;
  if (!m) return (
    <div className="stu" onKeyDown={quiet}>
      <div className="panel" style={{ inset: "5vh auto 5vh 50%", transform: "translateX(-50%)", width: "min(720px, 94vw)" }}>
        <div className="row" style={{ padding: "14px 16px", borderBottom: "1px solid var(--line)" }}><h2 className="grow">Mission Maker</h2><button onClick={close}>Band karo</button></div>
        <div className="scroll" style={{ padding: 16 }}>
          <div className="row" style={{ marginBottom: 16, flexWrap: "wrap" }}><button className="go" onClick={() => setModal("make")}>Mission generate karo</button><button onClick={blank}>Khaali se shuru karo</button><span className="grow" /><button onClick={() => file.current.click()}>File se laao</button>{missions.length > 0 && <button onClick={() => download("gangster_missions", { ...gamePack(), missions: missions.map(withAssets) })}>Sab ki file banao</button>}{LOCAL && missions.length > 0 && <button onClick={toGame} title="client/public/gamepack.json me likhta hai. Agle deploy ke baad sabko dikhega.">Game me daalo</button>}</div>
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

  const T = tool, pick = (t) => useEdit.getState().setTool(T && JSON.stringify({ ...T, say: 0, then: 0 }) === JSON.stringify({ ...t, say: 0, then: 0 }) ? null : t);
  return (
    <div className="stu" onKeyDown={quiet}>
      <div className="panel" style={{ left: 12, top: 12, bottom: 12, width: 392 }}>
        <div className="row" style={{ padding: "10px 12px" }}><button className="quiet" onClick={list}>← Missions</button><b className="cut grow" style={{ fontSize: 15 }}>{m.title}</b><span className="soft" style={{ fontSize: 12 }}>{dirty ? "Save ho raha hai" : "Saved"}</span></div>
        <div className="tabs" role="tablist">{[["story", "Kahani"], ["cast", "Log"], ["things", "Cheezein"], ["rules", "Rules"], ["settings", "Mission"]].map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => useEdit.setState({ tab: k })}>{n}</button>)}</div>
        <div className="scroll">
          {tried && bad.length > 0 && <div className="warn"><b>Ye theek karna baaki hai</b>{bad.slice(0, 6).map((b, i) => <button key={i} onClick={() => go(b.go)}>{b.msg}</button>)}{bad.length > 6 && <span className="soft">aur {bad.length - 6}</span>}</div>}
          {tab === "story" && <Story m={m} say={say} open={open} setOpen={setOpen} test={test} />}
          {tab === "cast" && <Cast m={m} say={say} />}
          {tab === "things" && <Things m={m} />}
          {tab === "rules" && <Rules m={m} say={say} open={open} setOpen={setOpen} />}
          {tab === "settings" && <Settings m={m} />}
        </div>
      </div>
      <div className="panel" style={{ right: 12, top: 12, flexDirection: "row", padding: 7, gap: 6 }}>
        <button disabled={!undo.length} onClick={() => useEdit.getState().back()} title="Ctrl+Z">Undo</button><button disabled={!redo.length} onClick={() => useEdit.getState().forth()} title="Ctrl+Y">Redo</button><button onClick={() => setModal("map")}>Map</button><button onClick={async () => { await keep(); close(); }}>Band karo</button><button className="go" onClick={() => test(0)}>Khel ke dekho</button>
      </div>
      <div className="hint">{T ? T.say || "Zameen par click karo. Shift dabaye rakho to kai saare. Esc: rehne do" : "W A S D udo, Space upar, C neeche, right mouse se dekho. Click: chuno, kheench ke hilao, Q E se ghumao"}</div>
      <div className="bar" role="toolbar" aria-label="Map par rakho">
        {Object.entries(SIDES).map(([k, s]) => <button key={k} className={T?.t === "person" && T.side === k ? "on" : ""} onClick={() => pick({ t: "person", side: k })}><span className="dot" style={{ background: s.color, display: "inline-block", marginRight: 6 }} />{s.label}</button>)}
        <select style={{ width: 104 }} value={T?.t === "car" ? T.type : ""} aria-label="Gaadi rakho" onChange={(e) => { e.target.blur(); pick({ t: "car", type: e.target.value }); }}><option value="">Gaadi...</option>{CAR_TYPES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <select style={{ width: 112 }} value={T?.t === "item" ? T.kind : ""} aria-label="Saamaan rakho" onChange={(e) => { e.target.blur(); pick({ t: "item", kind: e.target.value }); }}><option value="">Saamaan...</option>{ITEM_KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <button className={T?.t === "place" ? "on" : ""} onClick={() => pick({ t: "place" })}>Jagah</button>
      </div>{css}
    </div>);
}
