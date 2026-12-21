import { useEffect, useState } from "react";
import { useBiz } from "../entities/store/useBiz";

const money = (n) => `$${Math.round(n).toLocaleString()}`;
const panel = { position: "fixed", inset: 0, zIndex: 60, background: "rgba(3,6,12,0.82)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", color: "#e5e7eb" };
const card = { width: "min(900px, 94vw)", maxHeight: "86vh", overflow: "auto", background: "#0f1520", border: "1px solid #334155", borderRadius: 12, padding: 18 };
const btn = (disabled, hot) => ({
  display: "flex", justifyContent: "space-between", gap: 12, width: "100%", textAlign: "left", padding: "9px 12px", margin: "4px 0",
  background: disabled ? "#161d2a" : hot ? "#14532d" : "#1e293b", color: disabled ? "#64748b" : "#f1f5f9",
  border: "1px solid " + (disabled ? "#1f2937" : "#475569"), borderRadius: 8, cursor: disabled ? "not-allowed" : "pointer", fontSize: 13,
});

export default function BusinessPanel() {
  const open = useBiz((s) => s.open);
  const tab = useBiz((s) => s.tab);
  const cash = useBiz((s) => s.cash);
  const goods = useBiz((s) => s.goods);
  const props = useBiz((s) => s.props);
  const nearId = useBiz((s) => s.nearId);
  const robbery = useBiz((s) => s.robbery);
  const [, force] = useState(0);

  useEffect(() => {
    const onKey = (e) => {
      if (document.activeElement?.tagName === "INPUT") return;
      const B = useBiz.getState();
      if (e.code === "KeyP" || e.code === "KeyJ") {
        const wantTab = e.code === "KeyJ" && B.nearId ? "nearby" : "props";
        const next = !(B.open && B.tab === wantTab);
        B.setOpen(next, wantTab);
        window.__MAP__?.setOpen(next);
      } else if (e.code === "Escape" && B.open) {
        B.setOpen(false);
        window.__MAP__?.setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => force((x) => x + 1), 700);
    return () => clearInterval(t);
  }, [open]);

  const biz = window.__BIZ__;
  const marker = biz && nearId ? biz.marker(nearId) : null;
  const owned = biz ? biz.markers.filter((m) => props[m.id]?.owner === "player") : [];
  const close = () => { useBiz.getState().setOpen(false); window.__MAP__?.setOpen(false); };

  return (
    <>
      <div className="hud-cash" style={{ position: "fixed", top: 12, right: 12, background: "rgba(0,0,0,0.65)", color: "#4ade80", fontFamily: "system-ui", fontWeight: 700, fontSize: 18, padding: "6px 14px", borderRadius: 8, zIndex: 20 }}>
        {money(cash)}
      </div>
      {robbery && (
        <div style={{ position: "fixed", top: "18%", left: "50%", transform: "translateX(-50%)", zIndex: 25, background: "rgba(0,0,0,0.7)", padding: "10px 18px", borderRadius: 10, color: "#fff", fontFamily: "system-ui", textAlign: "center" }}>
          <div style={{ fontWeight: 700 }}>ROBBING {robbery.name}</div>
          <div style={{ width: 280, height: 10, background: "#334155", borderRadius: 6, marginTop: 6 }}>
            <div style={{ width: `${robbery.pct}%`, height: "100%", background: "#ef4444", borderRadius: 6 }} />
          </div>
        </div>
      )}
      {open && (
        <div style={panel} onMouseDown={(e) => e.stopPropagation()}>
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontSize: 20, fontWeight: 800 }}>EMPIRE <span style={{ color: "#4ade80" }}>{money(cash)}</span></div>
              <div style={{ fontSize: 13, color: "#94a3b8" }}>Drugs: {goods.drugs} | Stolen goods: {goods.stolen}</div>
              <button onClick={close} style={{ background: "#ef4444", color: "#fff", border: "none", borderRadius: 6, padding: "4px 12px", cursor: "pointer" }}>Close (Esc)</button>
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              {[["nearby", marker ? `HERE: ${biz.displayName(marker)}` : "HERE (no business nearby)"], ["props", `MY PROPERTIES (${owned.length})`]].map(([k, label]) => (
                <button key={k} onClick={() => useBiz.getState().setTab(k)} style={{ ...btn(false, tab === k), width: "auto" }}>{label}</button>
              ))}
            </div>
            {tab === "nearby" && (marker ? (
              <div>
                <div style={{ color: "#94a3b8", fontSize: 12, marginBottom: 4 }}>{marker.kind.toUpperCase()}</div>
                {biz.getActions(marker.id).map((a, i) => (
                  <button key={i} disabled={a.disabled} onClick={() => { biz.act(marker.id, i); force((x) => x + 1); }} style={btn(a.disabled)}>
                    <span>{a.label}</span><span style={{ color: a.disabled ? "#475569" : "#4ade80" }}>{a.note}</span>
                  </button>
                ))}
              </div>
            ) : <div style={{ color: "#94a3b8" }}>Walk up to a glowing marker (houses, shops, banks, dealers, gun shops, auto dealers) and press J.</div>)}
            {tab === "props" && (
              <div>
                {owned.length === 0 && <div style={{ color: "#94a3b8" }}>You own nothing yet. Buy a house, shop, hotel, club or warehouse at a FOR SALE marker, then rent it, open a hotel/shop, or sell it on.</div>}
                {owned.map((m) => {
                  const s = props[m.id];
                  return (
                    <div key={m.id} style={{ border: "1px solid #334155", borderRadius: 8, padding: 8, margin: "6px 0" }}>
                      <div style={{ display: "flex", justifyContent: "space-between" }}>
                        <b>{m.name}</b>
                        <span style={{ color: "#4ade80" }}>{s.use} | {money(biz.income(m))}/min | waiting {money(s.earned || 0)}</span>
                      </div>
                      {biz.getActions(m.id).map((a, i) => (
                        <button key={i} disabled={a.disabled} onClick={() => { biz.act(m.id, i); force((x) => x + 1); }} style={{ ...btn(a.disabled), display: "inline-flex", width: "auto", marginRight: 6 }}>
                          {a.label} {a.note && <span style={{ color: "#4ade80" }}>&nbsp;{a.note}</span>}
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
