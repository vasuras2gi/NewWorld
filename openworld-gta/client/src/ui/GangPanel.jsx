import { useState } from "react";
import { useGang } from "../entities/store/useGang";
import { useBiz } from "../entities/store/useBiz";

const money = (n) => `$${Math.round(n).toLocaleString()}`;
const panel = { position: "fixed", inset: 0, zIndex: 60, background: "rgba(3,6,12,0.82)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", color: "#e5e7eb" };
const card = { width: "min(900px, 94vw)", maxHeight: "86vh", overflow: "auto", background: "#0f1520", border: "1px solid #155e75", borderRadius: 12, padding: 18 };
const btn = (disabled, hot) => ({
  padding: "7px 12px", margin: "3px", background: disabled ? "#161d2a" : hot ? "#0e7490" : "#1e293b", color: disabled ? "#64748b" : "#f1f5f9",
  border: "1px solid " + (disabled ? "#1f2937" : hot ? "#22d3ee" : "#475569"), borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer", fontSize: 13,
});
const GUN_COST = { fists: 0, pistol: 300, smg: 900, shotgun: 1100, rifle: 1500 };
const ORDERS = [
  ["FOLLOW", "Come with me and fight for me", 1],
  ["HOLD", "Stay exactly here and wait for my order", 2],
  ["GUARD", "Stand guard (watch the area, face outward, defend the post)", 3],
  ["KILL", "Attack - hunt down anyone nearby (heat!)", 6],
  ["STEAL", "Mug pedestrians & rob shops (cash comes to you)", 7],
  ["RAID", "Attack the nearest rival turf", 8],
];
const GANG_COL = { crimson: "#ef4444", azure: "#3b82f6", viper: "#22c55e", violet: "#a855f7", gold: "#facc15", player: "#22d3ee" };

export default function GangPanel() {
  const G = useGang();
  const cash = useBiz((s) => s.cash);
  const [nameDraft, setNameDraft] = useState(null);
  const sys = window.__GANG__;
  const close = () => { useGang.getState().setOpen(false); window.__MAP__?.setOpen(false); };
  const alive = G.members.filter((m) => !m.dead).length;

  return (
    <>
      {G.members.length > 0 && !G.open && (
        <div style={{ position: "fixed", left: 12, bottom: 220, zIndex: 18, background: "rgba(0,0,0,0.6)", border: "1px solid #155e75", borderRadius: 8, padding: "6px 10px", color: "#a5f3fc", fontFamily: "system-ui", fontSize: 12 }}>
          <b>{G.name}</b> · {alive}/{G.members.length} · {G.order}{G.ride === "STAY" ? "" : " · " + G.ride}{G.immunity === "IMMORTAL" ? " · IMMORTAL" : ""} <span style={{ color: "#64748b" }}>[U]</span>
          {G.members.map((m) => (
            <div key={m.id} style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 3 }}>
              <span style={{ width: 52 }}>{m.name}</span>
              <div style={{ width: 54, height: 5, background: "#1f2937", borderRadius: 3 }}>
                <div style={{ width: `${Math.max(0, m.hp)}%`, height: 5, background: m.dead ? "#475569" : m.hp > 50 ? "#22d3ee" : "#f97316", borderRadius: 3 }} />
              </div>
            </div>
          ))}
        </div>
      )}
      {G.cmdHold && (
        <div style={{ position: "fixed", right: 24, top: "22%", zIndex: 40, background: "rgba(3,10,20,0.88)", border: "1px solid #22d3ee", borderRadius: 12, padding: "12px 16px", color: "#e2f8ff", fontFamily: "system-ui", fontSize: 14, lineHeight: 1.7 }}>
          <div style={{ color: "#22d3ee", fontWeight: 800, marginBottom: 4 }}>{G.name} COMMANDS (hold U + number)</div>
          {[["1", "Follow me"], ["2", "Hold here / wait"], ["3", "Guard this place"], ["4", "Get in my car"], ["5", "Convoy (own cars)"], ["6", "Attack nearby"], ["7", "Steal / mug"], ["8", "Raid rival turf"], ["9", G.passive ? "Weapons free" : "Ceasefire"], ["0", "Go to my waypoint"]].map(([k, t]) => (
            <div key={k}><b style={{ color: "#facc15", display: "inline-block", width: 22 }}>{k}</b>{t}</div>
          ))}
        </div>
      )}
      {G.open && (
        <div style={panel} onMouseDown={(e) => e.stopPropagation()}>
          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
              {nameDraft === null ? (
                <h2 style={{ margin: 0, color: "#22d3ee", cursor: "pointer" }} title="click to rename" onClick={() => setNameDraft(G.name)}>{G.name}</h2>
              ) : (
                <input autoFocus value={nameDraft} maxLength={18} onChange={(e) => setNameDraft(e.target.value)} onBlur={() => { if (nameDraft.trim()) G.setName(nameDraft.trim()); setNameDraft(null); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); e.stopPropagation(); }} style={{ fontSize: 20, background: "#111827", color: "#22d3ee", border: "1px solid #155e75", borderRadius: 6, padding: "2px 8px" }} />
              )}
              <span style={{ color: "#94a3b8" }}>BOSS BHASMA · RESPECT {G.rep} · TURFS {G.turfs.filter((t) => t.owner === "player").length} · CASH {money(cash)}</span>
              <button style={{ ...btn(false), marginLeft: "auto" }} onClick={close}>CLOSE [U]</button>
            </div>
            <div style={{ marginBottom: 8 }}>
              {["crew", "orders", "turf"].map((t) => (
                <button key={t} style={btn(false, G.tab === t)} onClick={() => G.setTab(t)}>{t.toUpperCase()}</button>
              ))}
            </div>

            {G.tab === "crew" && (
              <div>
                <div style={{ margin: "0 0 8px" }}>
                  <span style={{ color: "#94a3b8", fontSize: 13 }}>CREW TOUGHNESS: </span>
                  {[["MORTAL", "Mortal (full damage)"], ["AVERAGE", "Average"], ["GOOD", "Tough"], ["IMMORTAL", "Immortal"]].map(([k, t]) => (
                    <button key={k} style={btn(false, G.immunity === k)} onClick={() => sys?.setImmunity(k)}>{t}</button>
                  ))}
                  <button style={btn(cash < 300)} onClick={() => sys?.healAll()}>HEAL / REVIVE ALL $300</button>
                </div>
                <div style={{ color: "#94a3b8", fontSize: 13, marginBottom: 6 }}>Walk up to a pedestrian and press <b>[K]</b> to recruit ($250). Max 8 members. Arm them so they hit harder.</div>
                {G.members.length === 0 && <div style={{ color: "#64748b" }}>No members yet.</div>}
                {G.members.map((m) => (
                  <div key={m.id} style={{ background: "#111a27", border: "1px solid #1f2937", borderRadius: 8, padding: 8, margin: "6px 0" }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      <b style={{ color: "#a5f3fc", width: 70 }}>{m.name}</b>
                      <div style={{ width: 120, height: 8, background: "#1f2937", borderRadius: 4 }}><div style={{ width: `${Math.max(0, m.hp)}%`, height: 8, background: m.dead ? "#475569" : "#22d3ee", borderRadius: 4 }} /></div>
                      <span style={{ color: "#94a3b8", fontSize: 12 }}>{m.dead ? "DOWN" : m.cover === "inCover" ? "IN COVER" : m.state} · {m.style}</span>
                      <span style={{ color: "#64748b", fontSize: 12 }}>{m.hp}/{m.maxHp}</span>
                      <button style={{ ...btn(false), marginLeft: "auto" }} onClick={() => sys?.dismiss(m.id)}>Dismiss</button>
                    </div>
                    <div>
                      {["FOLLOW", "HOLD", "GUARD", "KILL", "STEAL"].map((o) => (
                        <button key={o} style={btn(false, m.order === o)} onClick={() => sys?.setOrder(o, sys.crew.find((c) => c.name === m.id))}>{o}</button>
                      ))}
                    </div>
                    <div>
                      {Object.keys(GUN_COST).map((w) => (
                        <button key={w} style={btn(cash < GUN_COST[w] && m.weapon !== w, m.weapon === w)} onClick={() => sys?.arm(m.id, w)}>
                          {w.toUpperCase()}{GUN_COST[w] ? ` ${money(GUN_COST[w])}` : ""}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {G.tab === "orders" && (
              <div>
                <div style={{ color: "#94a3b8", fontSize: 13, marginBottom: 6 }}>
                  Quick commands while playing: <b>hold [U] and press a number</b> (the number never switches your weapon). Tap [U] to open this menu.
                </div>
                {ORDERS.map(([o, d, k]) => (
                  <button key={o} style={{ ...btn(false, G.order === o), display: "block", width: "100%", textAlign: "left" }} onClick={() => sys?.setOrder(o)}>
                    <b style={{ color: "#22d3ee" }}>[U+{k}]</b> <b>{o}</b> <span style={{ color: "#94a3b8" }}>- {d}</span>
                  </button>
                ))}
                <div style={{ marginTop: 8 }}>
                  <button style={btn(false, G.ride === "PASSENGER")} onClick={() => sys?.setRide("PASSENGER")}>[U+4] GET IN MY CAR (fill seats, rest follow in own cars)</button>
                  <button style={btn(false, G.ride === "CONVOY")} onClick={() => sys?.setRide("CONVOY")}>[U+5] CONVOY (everyone in their own cars)</button>
                  <button style={btn(false, G.ride === "STAY")} onClick={() => sys?.setRide("STAY")}>NEVER BOARD</button>
                </div>
                <div>
                  <button style={btn(false, G.passive)} onClick={() => sys?.setPassive(!G.passive)}>[U+9] CEASEFIRE: {G.passive ? "ON (only fight if attacked)" : "OFF (weapons free)"}</button>
                  <button style={btn(false)} onClick={() => sys?.gotoWaypoint()}>[U+0] GO TO MY MAP WAYPOINT AND HOLD</button>
                </div>
                <div>
                  <button style={btn(cash < 1500 || G.members.length >= 8)} onClick={() => sys?.callBackup()}>CALL BACKUP - 3 armed members arrive ($1,500)</button>
                </div>
                <div style={{ color: "#94a3b8", fontSize: 12, marginTop: 8 }}>If anyone hits you, your crew shoots back automatically (unless ceasefire). STEAL / KILL attract police heat.</div>
              </div>
            )}

            {G.tab === "turf" && (
              <div>
                <div style={{ color: "#94a3b8", fontSize: 13, marginBottom: 6 }}>Capture a rival turf by killing every defender (your crew helps - use RAID). Owned turf pays income every minute, takes over businesses inside it, and rivals will raid it.</div>
                <button style={btn(cash < 3000 || G.members.length < 2, true)} onClick={() => sys?.claimTurf()}>CLAIM A NEW TURF HERE - $3,000 (needs 2+ crew)</button>
                {G.turfs.map((t) => (
                  <div key={t.id} style={{ display: "flex", gap: 10, alignItems: "center", background: "#111a27", border: "1px solid #1f2937", borderRadius: 8, padding: "6px 10px", margin: "5px 0" }}>
                    <span style={{ width: 10, height: 10, borderRadius: 5, background: GANG_COL[t.owner === "player" ? "player" : t.gang] }} />
                    <b style={{ width: 300 }}>{t.name}</b>
                    <span style={{ color: t.owner === "player" ? "#22d3ee" : "#f87171", width: 90 }}>{t.owner === "player" ? "YOURS" : "RIVAL"}</span>
                    <span style={{ color: "#94a3b8", fontSize: 12 }}>{t.dist} m{t.owner === "rival" && t.defenders ? ` · ${t.defenders} defenders` : ""}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
