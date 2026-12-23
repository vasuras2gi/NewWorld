import { useState, useRef, useEffect } from "react";
import { useOnline } from "../entities/store/useOnline";
import { tagCss } from "../network/tagColor";

const panel = { position: "fixed", inset: 0, zIndex: 70, background: "rgba(3,6,12,0.82)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", color: "#e5e7eb" };
const card = { width: "min(940px, 95vw)", maxHeight: "88vh", overflow: "auto", background: "#0f1520", border: "1px solid #6d28d9", borderRadius: 12, padding: 18 };
const btn = (disabled, hot) => ({
  padding: "7px 12px", margin: "3px", background: disabled ? "#161d2a" : hot ? "#6d28d9" : "#1e293b", color: disabled ? "#64748b" : "#f1f5f9",
  border: "1px solid " + (disabled ? "#1f2937" : hot ? "#a78bfa" : "#475569"), borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer", fontSize: 13,
});
const input = { padding: "7px 10px", background: "#0b1220", color: "#f1f5f9", border: "1px solid #334155", borderRadius: 8, fontSize: 13, margin: "3px" };
const ERR = {
  bad_username: "Username: 3-16 letters, numbers or _", bad_password: "Password: at least 6 characters", username_taken: "That username is taken",
  wrong_credentials: "Wrong username or password", server_unreachable: "Cannot reach the game server", no_server: "No online server configured",
  too_many_requests: "Too many attempts, wait a minute", session_expired: "Session expired, log in again", logged_in_elsewhere: "Logged in from another place",
  disconnected: "Disconnected from the server", world_full: "This world is full", bad_name: "Gang name: 3-20 letters/numbers", bad_tag: "Tag: 2-4 capital letters/numbers",
  name_or_tag_taken: "Gang name or tag already taken", already_in_gang: "You are already in a gang", no_gang: "You are not in a gang", no_permission: "Your rank cannot do that",
  no_such_player: "No player with that name", not_enough_money: "Gang treasury is too small", already_has_business: "That district already has a business", not_your_district: "Your gang does not own that district", bad_business: "Unknown business", target_in_gang: "That player is already in a gang", gang_full: "Gang is full (20)", invite_invalid: "That invite is no longer valid",
  slow_down: "Slow down", self: "You cannot invite yourself", offline: "Not connected", timeout: "Server did not answer",
};
const msg = (e) => ERR[e] || e || "";
const ROLE_COL = { boss: "#facc15", underboss: "#fb923c", captain: "#38bdf8", member: "#e5e7eb", recruit: "#94a3b8" };
const CAN_INVITE = ["boss", "underboss", "captain"];
const BIZ = { shop: ["Shop", 3000, "+50%"], club: ["Night club", 8000, "+120%"], lab: ["Lab", 15000, "+250%"] };

// top-centre strip: which district you are in, who owns it, and the capture bar
function DistrictHUD() {
  const here = useOnline((s) => s.here);
  const owners = useOnline((s) => s.owners);
  const capture = useOnline((s) => s.capture);
  const gang = useOnline((s) => s.gang);
  const raid = useOnline((s) => s.raid);
  const [now, setNow] = useState(0);
  useEffect(() => { const i = setInterval(() => setNow(performance.now()), 500); return () => clearInterval(i); }, []);
  if (!here) return null;
  const owner = owners[here.id];
  const live = capture && capture.d === here.id && now - capture.t < 2500 ? capture : null;
  const col = owner ? tagCss(owner[1]) : "#94a3b8";
  return (
    <div style={{ position: "fixed", top: 132, left: "50%", transform: "translateX(-50%)", zIndex: 17, minWidth: 260, background: "rgba(0,0,0,0.55)", border: `1px solid ${col}`, borderRadius: 8, padding: "5px 12px", fontFamily: "system-ui", fontSize: 12, color: "#e5e7eb", textAlign: "center", pointerEvents: "none" }}>
      <b>{here.name}</b> <span style={{ color: "#64748b" }}>· worth {here.value}</span>
      <div style={{ color: col }}>{owner ? `[${owner[1]}] ${owner[2]}${gang && owner[0] === gang.id ? " (yours)" : ""}` : "Neutral"}{owner && owner[3] && BIZ[owner[3]] ? ` · ${BIZ[owner[3]][0]}` : ""}</div>
      {!owner && !gang && <div style={{ color: "#64748b" }}>join a gang to capture</div>}
      {raid && raid.d === here.id && now - raid.t < 2500 && <div style={{ color: "#f87171", marginTop: 3 }}>RAIDING {raid.p}%</div>}
      {live && (
        <>
          <div style={{ height: 6, background: "#1f2937", borderRadius: 3, marginTop: 4 }}>
            <div style={{ width: `${live.p}%`, height: 6, borderRadius: 3, background: live.x ? "#f97316" : tagCss(live.c), transition: "width 0.5s linear" }} />
          </div>
          <div style={{ color: live.x ? "#fb923c" : live.b ? "#f87171" : "#e5e7eb" }}>
            {live.x ? "CONTESTED - rival gang inside" : live.b ? "TERRITORY CAP REACHED" : `CAPTURING ${Math.floor(live.p)}%`}
          </div>
        </>
      )}
    </div>
  );
}

// top-right: kills / deaths and the latest eliminations in this world
function KillFeed() {
  const feed = useOnline((s) => s.feed);
  const combat = useOnline((s) => s.combat);
  const [now, setNow] = useState(0);
  useEffect(() => { const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, []);
  const rows = feed.filter((f) => now - f.t < 9000 || now === 0);
  return (
    <div style={{ position: "fixed", top: 96, right: 12, zIndex: 17, fontFamily: "system-ui", fontSize: 12, color: "#e5e7eb", textAlign: "right", pointerEvents: "none" }}>
      {combat && <div style={{ color: "#94a3b8", marginBottom: 2 }}>K {combat.kills} / D {combat.deaths}</div>}
      {rows.map((f, i) => (
        <div key={f.t + "_" + i} style={{ background: "rgba(0,0,0,0.5)", borderRadius: 4, padding: "2px 8px", marginTop: 2 }}>
          <b style={{ color: f.kt ? tagCss(f.kt) : "#e5e7eb" }}>{f.k ? `${f.kt ? `[${f.kt}] ` : ""}${f.k}` : "world"}</b>
          <span style={{ color: "#f87171" }}> {f.w ? `» ${f.w} »` : "killed"} </span>
          <b style={{ color: f.vt ? tagCss(f.vt) : "#e5e7eb" }}>{f.vt ? `[${f.vt}] ` : ""}{f.v}</b>
        </div>
      ))}
    </div>
  );
}

export default function OnlinePanel() {
  const O = useOnline();
  const net = () => window.__NET__;
  const [name, setName] = useState(localStorage.getItem("openworld_online_name") || "");
  const [pass, setPass] = useState("");
  const [gName, setGName] = useState("");
  const [gTag, setGTag] = useState("");
  const [invName, setInvName] = useState("");
  const [chatText, setChatText] = useState("");
  const [scope, setScope] = useState("world");
  const [note, setNote] = useState("");
  const logRef = useRef(null);
  useEffect(() => { if (O.open && O.enabled) window.__NET__?.wake(); }, [O.open, O.enabled]);
  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [O.chat.length]);

  const act = async (event, arg, okMsg) => {
    const r = await net().call(event, arg);
    setNote(r.ok ? okMsg || "" : msg(r.error));
    if (r.ok && r.gang) O.patch({ gang: r.gang });
    return r;
  };
  const submitAuth = (register) => {
    localStorage.setItem("openworld_online_name", name);
    net().login(name.trim(), pass, register);
  };
  const sendChat = async () => {
    const text = chatText.trim();
    if (!text) return;
    setChatText("");
    const r = await net().call("chat", { scope, text });
    if (!r.ok) setNote(msg(r.error));
  };
  const me = O.gang && O.you ? O.gang.members.find((m) => m.id === O.you.id) : null;
  const myRole = me ? me.role : null;

  return (
    <>
      {O.status === "online" && <DistrictHUD />}
      {O.status === "online" && <KillFeed />}
      {O.status === "online" && !O.open && O.chat.length > 0 && (
        <div style={{ position: "fixed", left: 12, bottom: 12, zIndex: 18, maxWidth: 380, background: "rgba(0,0,0,0.45)", borderRadius: 8, padding: "6px 10px", fontFamily: "system-ui", fontSize: 12, color: "#e5e7eb", pointerEvents: "none" }}>
          {O.chat.slice(-4).map((m, i) => (
            <div key={m.t + "_" + i}><b style={{ color: m.scope === "gang" ? "#38bdf8" : "#c4b5fd" }}>{m.tag ? `[${m.tag}] ` : ""}{m.from}</b>: {m.text}</div>
          ))}
        </div>
      )}
      {O.open && (
        <div style={panel} onMouseDown={(e) => e.stopPropagation()}>
          <div style={card}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
              <h2 style={{ margin: 0, color: "#a78bfa" }}>ONLINE</h2>
              <span style={{ color: O.status === "online" ? "#4ade80" : O.status === "connecting" ? "#facc15" : "#94a3b8", fontSize: 13 }}>
                {O.status === "online" ? `● ${O.you.username} · World ${O.world.id.toUpperCase()} · ${O.world.players}/${O.world.cap}` : O.status === "connecting" ? "connecting (a sleeping server can take up to a minute)..." : "offline (story mode)"}
              </span>
              <span style={{ flex: 1 }} />
              {O.status === "online" && <button style={btn(false)} onClick={() => net().logout()}>Log out</button>}
              <button style={btn(false)} onClick={() => O.setOpen(false)}>Close [`]</button>
            </div>

            {!O.enabled && <p style={{ color: "#fca5a5" }}>No online server is configured for this build. Story mode works as usual.</p>}

            {O.enabled && O.status !== "online" && (
              <div>
                <p style={{ color: "#94a3b8", margin: "4px 0 10px" }}>Join a persistent world with your own gang. Story mode is unaffected.</p>
                <input style={input} placeholder="username" value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
                <input style={input} placeholder="password" type="password" value={pass} onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submitAuth(false)} />
                <div>
                  <button style={btn(O.status === "connecting", true)} disabled={O.status === "connecting"} onClick={() => submitAuth(false)}>Log in</button>
                  <button style={btn(O.status === "connecting")} disabled={O.status === "connecting"} onClick={() => submitAuth(true)}>Create account</button>
                  {net()?.hasSavedLogin() && <button style={btn(false)} onClick={() => net().resume()}>Continue as saved</button>}
                </div>
                {O.error && <p style={{ color: "#fca5a5" }}>{msg(O.error)}</p>}
              </div>
            )}

            {O.status === "online" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div>
                  <h3 style={{ margin: "0 0 6px", color: "#c4b5fd" }}>{O.gang ? `${O.gang.name} [${O.gang.tag}]` : "Gang"}</h3>
                  {!O.gang && (
                    <>
                      <div style={{ color: "#94a3b8", fontSize: 12 }}>You are a free agent. Found a gang (max 20 members) or accept an invite.</div>
                      <input style={input} placeholder="gang name" value={gName} maxLength={20} onChange={(e) => setGName(e.target.value)} />
                      <input style={{ ...input, width: 70 }} placeholder="TAG" value={gTag} maxLength={4} onChange={(e) => setGTag(e.target.value.toUpperCase())} />
                      <button style={btn(!gName || !gTag, true)} disabled={!gName || !gTag} onClick={() => act("gang:create", { name: gName, tag: gTag }, "Gang founded")}>Found gang</button>
                      <h4 style={{ margin: "12px 0 4px" }}>Invites</h4>
                      {O.invites.length === 0 && <div style={{ color: "#64748b", fontSize: 13 }}>none</div>}
                      {O.invites.map((i) => (
                        <div key={i.id} style={{ fontSize: 13 }}>
                          <b>{i.gang}</b> [{i.tag}] from {i.from}
                          <button style={btn(false, true)} onClick={async () => { await act("gang:accept", { inviteId: i.id }, "Joined"); }}>Accept</button>
                          <button style={btn(false)} onClick={async () => { const r = await net().call("gang:decline", { inviteId: i.id }); if (r.ok) O.patch({ invites: r.invites }); }}>Decline</button>
                        </div>
                      ))}
                    </>
                  )}
                  {O.gang && (
                    <>
                      <div style={{ color: "#94a3b8", fontSize: 12 }}>{O.gang.members.length}/{O.gang.max} members · treasury ${O.gang.treasury.toLocaleString()} · world {O.gang.worldId.toUpperCase()}</div>
                      <div style={{ color: "#94a3b8", fontSize: 12 }}>territory {O.gang.districts ?? 0}/{O.gang.districtCap ?? 0} districts · income ${(O.gang.income ?? 0).toLocaleString()}/min</div>
                      {O.districts.filter((d) => O.owners[d.id] && O.owners[d.id][0] === O.gang.id).length > 0 && (
                        <div style={{ color: "#c4b5fd", fontSize: 12, margin: "2px 0 6px" }}>
                          {O.districts.filter((d) => O.owners[d.id] && O.owners[d.id][0] === O.gang.id).map((d) => d.name).join(" · ")}
                        </div>
                      )}
                      {O.gang.members.map((m) => (
                        <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, padding: "2px 0" }}>
                          <span style={{ color: m.online ? "#4ade80" : "#475569" }}>●</span>
                          <span style={{ width: 120 }}>{m.username}</span>
                          <span style={{ color: ROLE_COL[m.role], width: 80 }}>{m.role}</span>
                          {myRole === "boss" && m.role !== "boss" && (
                            <select style={{ ...input, margin: 0, padding: "2px 4px" }} value={m.role} onChange={(e) => act("gang:role", { accountId: m.id, role: e.target.value })}>
                              {["underboss", "captain", "member", "recruit"].map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                          )}
                          {(myRole === "boss" || myRole === "underboss") && m.role !== "boss" && m.id !== O.you.id && (
                            <button style={btn(false)} onClick={() => act("gang:kick", { accountId: m.id }, "Kicked")}>Kick</button>
                          )}
                        </div>
                      ))}
                      {CAN_INVITE.includes(myRole) && (
                        <div style={{ marginTop: 8 }}>
                          <input style={input} placeholder="invite username" value={invName} maxLength={16} onChange={(e) => setInvName(e.target.value)} />
                          <button style={btn(!invName, true)} disabled={!invName} onClick={async () => { const r = await act("gang:invite", { username: invName }, "Invite sent"); if (r.ok) setInvName(""); }}>Invite</button>
                        </div>
                      )}
                      {(myRole === "boss" || myRole === "underboss") && (
                        <div style={{ marginTop: 8, borderTop: "1px solid #334155", paddingTop: 6 }}>
                          <div style={{ color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>Businesses (raidable by rivals when nobody defends)</div>
                          {Object.entries(O.owners).filter(([, v]) => v[0] === O.gang.id).map(([did, v]) => {
                            const d = O.districts.find((x) => x.id === did);
                            return (
                              <div key={did} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginTop: 2 }}>
                                <span style={{ flex: 1 }}>{d ? d.name : did}{v[3] && BIZ[v[3]] ? ` · ${BIZ[v[3]][0]}` : ""}</span>
                                {!v[3] && Object.entries(BIZ).map(([t, [nm, cost]]) => (
                                  <button key={t} style={btn(O.gang.treasury < cost)} disabled={O.gang.treasury < cost} onClick={() => act("business:buy", { district: did, type: t }, nm + " built")}>{nm} ${cost}</button>
                                ))}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <button style={btn(false)} onClick={() => act("gang:leave", {}, "You left the gang")}>Leave gang</button>
                    </>
                  )}
                </div>

                <div>
                  <h3 style={{ margin: "0 0 6px", color: "#c4b5fd" }}>Chat</h3>
                  <div ref={logRef} style={{ height: 220, overflow: "auto", background: "#0b1220", border: "1px solid #1f2937", borderRadius: 8, padding: 8, fontSize: 13 }}>
                    {O.chat.length === 0 && <div style={{ color: "#64748b" }}>no messages yet</div>}
                    {O.chat.map((m, i) => (
                      <div key={m.t + "_" + i}><b style={{ color: m.scope === "gang" ? "#38bdf8" : "#c4b5fd" }}>{m.scope === "gang" ? "(gang) " : ""}{m.tag ? `[${m.tag}] ` : ""}{m.from}</b>: {m.text}</div>
                    ))}
                  </div>
                  <div style={{ display: "flex", marginTop: 6 }}>
                    <select style={{ ...input, margin: "3px 3px 3px 0" }} value={scope} onChange={(e) => setScope(e.target.value)}>
                      <option value="world">World</option>
                      <option value="gang" disabled={!O.gang}>Gang</option>
                    </select>
                    <input style={{ ...input, flex: 1 }} placeholder="message, Enter to send" value={chatText} maxLength={200} onChange={(e) => setChatText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && sendChat()} />
                  </div>
                </div>
              </div>
            )}
            {note && <div style={{ marginTop: 10, color: "#fde68a", fontSize: 13 }}>{note}</div>}
          </div>
        </div>
      )}
    </>
  );
}
