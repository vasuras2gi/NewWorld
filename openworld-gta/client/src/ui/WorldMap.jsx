import { useEffect, useRef, useState } from "react";
import { useOnline } from "../entities/store/useOnline";
import { tagCss } from "../network/tagColor";
import { MIX_CITIES, cityAt } from "../world/maps/BayMap";
import { getDistrict, DISTRICT_NAMES, MOUNTAIN_TOWNS, TOWNS, ROAD_CONFIG } from "../world/Terrain";
import { getMapArt, drawGroundAndRoads, drawPin, drawMission, HALF } from "./mapArt";

function buildLabels() {
  const acc = new Map();
  const cs = ROAD_CONFIG.chunkSize;
  const n = Math.floor(HALF / cs);
  for (let cz = -n; cz < n; cz++) {
    for (let cx = -n; cx < n; cx++) {
      const d = getDistrict(cx, cz);
      if (d === "ocean" || d === "coast" || d === "alptown" || d === "town" || MIX_CITIES.includes(cityAt((cx + 0.5) * cs, (cz + 0.5) * cs))) continue;
      const a = acc.get(d) || { x: 0, z: 0, c: 0 };
      a.x += (cx + 0.5) * cs; a.z += (cz + 0.5) * cs; a.c++;
      acc.set(d, a);
    }
  }
  const out = [];
  for (const [d, a] of acc) if (a.c > 6) out.push({ text: DISTRICT_NAMES[d] || d, x: a.x / a.c, z: a.z / a.c, big: true });
  return out;
}

export default function WorldMap() {
  const [open, setOpen] = useState(false);
  const canvasRef = useRef(null);
  const view = useRef({ cx: 0, cz: 0, s: 0.4 });
  const cache = useRef(null);

  useEffect(() => {
    const onKey = (e) => {
      if (document.activeElement?.tagName === "INPUT") return;
      if (e.code === "KeyM") {
        setOpen((p) => {
          const v = !p;
          if (v) { const gs = window.__GAME_STATE__; if (gs) view.current = { cx: gs.x, cz: gs.z, s: 0.4 }; }
          window.__MAP__?.setOpen(v);
          return v;
        });
      } else if (e.code === "Escape") {
        setOpen((p) => { if (p) window.__MAP__?.setOpen(false); return false; });
      } else if (e.code === "KeyC" && open) {
        window.__NAV__?.clear();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!cache.current) cache.current = { labels: buildLabels() };
    const { labels } = cache.current;
    let raf;
    const resize = () => { canvas.width = window.innerWidth; canvas.height = window.innerHeight; };
    resize();
    window.addEventListener("resize", resize);

    const toScreen = (x, z) => [(x - view.current.cx) * view.current.s + canvas.width / 2, (z - view.current.cz) * view.current.s + canvas.height / 2];
    const toWorld = (px, py) => [(px - canvas.width / 2) / view.current.s + view.current.cx, (py - canvas.height / 2) / view.current.s + view.current.cz];

    const draw = () => {
      raf = requestAnimationFrame(draw);
      const gs = window.__GAME_STATE__ || { x: 0, z: 0, heading: 0 };
      const nav = window.__NAV__;
      ctx.fillStyle = "#14385a";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const art = getMapArt(), v = view.current;
      if (art) {
        ctx.save();
        ctx.setTransform(v.s, 0, 0, v.s, canvas.width / 2 - v.cx * v.s, canvas.height / 2 - v.cz * v.s);
        ctx.imageSmoothingEnabled = true;
        drawGroundAndRoads(ctx, art, v.s);
        ctx.restore();
      }

      // labels
      ctx.textAlign = "center";
      ctx.font = `700 ${Math.max(10, Math.min(15, 11 + view.current.s * 6))}px system-ui, sans-serif`;
      ctx.letterSpacing = "2px";
      for (const l of labels) {
        const [lx, ly] = toScreen(l.x, l.z);
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.strokeStyle = "rgba(0,0,0,0.7)";
        ctx.lineWidth = 3;
        ctx.strokeText(l.text.toUpperCase(), lx, ly);
        ctx.fillText(l.text.toUpperCase(), lx, ly);
      }
      ctx.letterSpacing = "0px";
      ctx.font = "bold 11px system-ui, sans-serif";
      for (const t of MOUNTAIN_TOWNS) {
        const [lx, ly] = toScreen(t.x, t.z);
        ctx.fillStyle = "#38bdf8";
        ctx.beginPath(); ctx.arc(lx, ly, 5, 0, 7); ctx.fill();
        if (view.current.s > 0.22) {
          ctx.strokeStyle = "rgba(0,0,0,0.8)"; ctx.lineWidth = 3;
          ctx.strokeText(t.name, lx, ly - 9); ctx.fillStyle = "#e0f2fe"; ctx.fillText(t.name, lx, ly - 9);
        }
      }

      for (const t of [...TOWNS, ...MIX_CITIES]) {
        const [lx, ly] = toScreen(t.x, t.z);
        ctx.fillStyle = "#f59e0b"; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(lx, ly - 7); ctx.lineTo(lx + 6, ly + 4); ctx.lineTo(lx - 6, ly + 4); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (view.current.s > 0.12) {
          ctx.strokeStyle = "rgba(0,0,0,0.8)"; ctx.lineWidth = 3;
          ctx.strokeText(t.name, lx, ly - 11); ctx.fillStyle = "#fef3c7"; ctx.fillText(t.name, lx, ly - 11);
        }
      }

      // businesses
      const bz = window.__BIZ__;
      if (bz && view.current.s > 0.18) {
        ctx.font = "bold 10px system-ui, sans-serif";
        for (const m of bz.markers) {
          const [bx, by] = toScreen(m.x, m.z);
          ctx.fillStyle = bz.colorOf(m);
          ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
          ctx.fillRect(bx - 4, by - 4, 8, 8); ctx.strokeRect(bx - 4, by - 4, 8, 8);
          if (view.current.s > 0.9) { ctx.fillStyle = "#fff"; ctx.strokeText(m.name, bx, by - 8); ctx.fillText(m.name, bx, by - 8); }
        }
      }
      // online gang-world territory (64 districts, coloured by the owning gang)
      {
        const on = useOnline.getState();
        if (on.status === "online" && on.districts.length) {
          ctx.font = "bold 11px system-ui, sans-serif";
          ctx.textAlign = "center";
          for (const d of on.districts) {
            const [x0, y0] = toScreen(d.x, d.z);
            const sz = d.size * view.current.s;
            const own = on.owners[d.id];
            if (own) { ctx.fillStyle = tagCss(own[1]) + "55"; ctx.fillRect(x0, y0, sz, sz); }
            ctx.strokeStyle = own ? tagCss(own[1]) : "rgba(148,163,184,0.35)";
            ctx.lineWidth = own ? 2 : 1;
            ctx.strokeRect(x0, y0, sz, sz);
            if (sz > 46) {
              ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 3;
              ctx.strokeText(own ? `[${own[1]}]` : d.name, x0 + sz / 2, y0 + sz / 2);
              ctx.fillText(own ? `[${own[1]}]` : d.name, x0 + sz / 2, y0 + sz / 2);
            }
          }
        }
      }
      // gang turfs
      const gg = window.__GANG__;
      if (gg) {
        ctx.font = "bold 10px system-ui, sans-serif";
        for (const t of gg.turfs) {
          const [tx, ty] = toScreen(t.x, t.z);
          const rad = Math.max(6, t.r * view.current.s);
          ctx.strokeStyle = t.owner === "player" ? "#22d3ee" : ({ crimson: "#ef4444", azure: "#3b82f6", viper: "#22c55e", violet: "#a855f7", gold: "#facc15" }[t.gang] || "#f87171");
          ctx.fillStyle = ctx.strokeStyle + "33";
          ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
          ctx.beginPath(); ctx.arc(tx, ty, rad, 0, 7); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
          if (view.current.s > 0.25) { ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 3; ctx.strokeText(t.name, tx, ty); ctx.fillText(t.name, tx, ty); }
        }
        for (const m of gg.crew) {
          const pos = m.inCar && m.inCar !== "player" ? m.inCar.mesh.position : m.group.position;
          const [mx, my] = toScreen(pos.x, pos.z);
          ctx.fillStyle = m.dead ? "#64748b" : "#22d3ee"; ctx.strokeStyle = "#000"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(mx, my, 5, 0, 7); ctx.fill(); ctx.stroke();
          if (view.current.s > 0.5) { ctx.fillStyle = "#a5f3fc"; ctx.strokeText(m.name, mx, my - 8); ctx.fillText(m.name, mx, my - 8); }
        }
      }
      // route
      const route = nav?.route, mark = nav?.waypoint;
      if (route && route.length > 1) {
        ctx.lineJoin = ctx.lineCap = "round";
        ctx.beginPath();
        route.forEach((p, i) => { const [a, b] = toScreen(p.x, p.z); if (i) ctx.lineTo(a, b); else ctx.moveTo(a, b); });
        ctx.strokeStyle = "#4a044e"; ctx.lineWidth = 8; ctx.stroke();
        ctx.strokeStyle = "#e879f9"; ctx.lineWidth = 4.5; ctx.stroke();
      }
      const trial = gs.trial?.run;
      if (trial?.target) {
        ctx.save();
        const points = trial.course.gates.map(([x,z]) => toScreen(x,z));
        ctx.lineJoin = "round";
        ctx.beginPath();
        for (const [x,y] of points) ctx.lineTo(x,y);
        ctx.strokeStyle = "#072832"; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = "#43ecd4"; ctx.lineWidth = 3; ctx.stroke();
        const [x,y] = points[trial.index];
        ctx.beginPath(); ctx.arc(x,y,7,0,Math.PI*2);
        ctx.fillStyle = "#122332"; ctx.fill();
        ctx.strokeStyle = trial.turn === "Finish" ? "#ffc76a" : "#43ecd4"; ctx.stroke();
        ctx.textAlign = "center"; ctx.font = "bold 13px system-ui";
        ctx.strokeStyle = "#091c26"; ctx.fillStyle = "#fff";
        const label = trial.course.name + (trial.index ? " · Gate " + trial.index : " · Start");
        ctx.strokeText(label,x,y-14); ctx.fillText(label,x,y-14);
        ctx.restore();
      }
      for (const m of window.__MISSIONS__?.marks || []) {
        const [a, b] = toScreen(m.x, m.z), big = m.kind === "goal" || m.kind === "car" || m.kind === "start";
        drawMission(ctx, a, b, m.kind, big ? 9 : 5);
        if (m.title && v.s > 0.16) { ctx.font = "700 12px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.strokeStyle = "rgba(0,0,0,0.85)"; ctx.lineWidth = 3; ctx.fillStyle = "#ffe9a8"; ctx.strokeText(m.title, a, b - 16); ctx.fillText(m.title, a, b - 16); }
      }
      if (mark && !window.__MISSIONS__?.mine) {
        const [wx, wy] = toScreen(mark.x, mark.z);
        const pulse = (performance.now() / 1200) % 1;
        ctx.strokeStyle = `rgba(244,63,94,${1 - pulse})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(wx, wy, 6 + pulse * 22, 0, 7); ctx.stroke();
        drawPin(ctx, wx, wy, 11);
        const m = Math.hypot(mark.x - gs.x, mark.z - gs.z), label = m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
        ctx.font = "700 12px system-ui, sans-serif"; ctx.textAlign = "center";
        ctx.strokeStyle = "rgba(0,0,0,0.85)"; ctx.lineWidth = 3; ctx.fillStyle = "#fff";
        ctx.strokeText(label, wx, wy + 18); ctx.fillText(label, wx, wy + 18);
      }
      // player
      const [px, py] = toScreen(gs.x, gs.z);
      ctx.save(); ctx.translate(px, py); ctx.rotate(-(gs.heading || 0));
      ctx.fillStyle = "#22ff99"; ctx.strokeStyle = "#04210f"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 5); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();

      // darkened edges, north arrow and a scale bar, as on a printed map
      const W = canvas.width, H = canvas.height;
      const shade = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
      shade.addColorStop(0, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,0.45)");
      ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
      const nx = W - 48, ny = H - 70;
      ctx.fillStyle = "rgba(10,12,18,0.7)"; ctx.beginPath(); ctx.arc(nx, ny, 28, 0, 7); ctx.fill();
      ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.moveTo(nx, ny - 14); ctx.lineTo(nx + 7, ny + 4); ctx.lineTo(nx - 7, ny + 4); ctx.fill();
      ctx.fillStyle = "#e5e7eb"; ctx.beginPath(); ctx.moveTo(nx, ny + 20); ctx.lineTo(nx + 7, ny + 4); ctx.lineTo(nx - 7, ny + 4); ctx.fill();
      ctx.font = "800 11px system-ui, sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.fillText("N", nx, ny - 17);
      const metres = [500, 200, 100, 50, 20].find((d) => d * view.current.s <= 160) || 20, len = metres * view.current.s;
      ctx.fillStyle = "#fff"; ctx.strokeStyle = "#000"; ctx.lineWidth = 3;
      const sx = W - 100 - len;
      ctx.strokeRect(sx, H - 34, len, 4); ctx.fillRect(sx, H - 34, len, 4);
      ctx.strokeText(`${metres} m`, sx + len / 2, H - 40); ctx.fillText(`${metres} m`, sx + len / 2, H - 40);
    };
    draw();

    let drag = null;
    let touching = false;
    const down = (e) => { if (touching) return; drag = { x: e.clientX, y: e.clientY, moved: 0 }; };
    const move = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      drag.x = e.clientX; drag.y = e.clientY;
      view.current.cx -= dx / view.current.s;
      view.current.cz -= dy / view.current.s;
    };
    const up = (e) => {
      if (touching) { drag = null; return; }
      if (drag && drag.moved < 5) {
        const [wx, wz] = toWorld(e.clientX, e.clientY);
        const gs = window.__GAME_STATE__;
        window.__NAV__?.setWaypoint(wx, wz, gs ? { x: gs.x, z: gs.z } : null);
      }
      drag = null;
    };
    const wheel = (e) => {
      e.preventDefault();
      const [wx, wz] = toWorld(e.clientX, e.clientY);
      view.current.s = Math.max(0.12, Math.min(3.2, view.current.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
      const [nx, nz] = toWorld(e.clientX, e.clientY);
      view.current.cx += wx - nx; view.current.cz += wz - nz;
    };
    const ctxm = (e) => { e.preventDefault(); if (!touching) window.__NAV__?.clear(); };
    // touch: 1 finger = pan / tap to set waypoint, 2 fingers = pinch zoom
    let tdrag = null, pinch = 0;
    const tdist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const ts = (e) => {
      e.preventDefault(); touching = true;
      if (e.touches.length === 2) { pinch = tdist(e.touches); tdrag = null; }
      else tdrag = { x: e.touches[0].clientX, y: e.touches[0].clientY, moved: 0 };
    };
    const tm = (e) => {
      e.preventDefault();
      if (e.touches.length === 2 && pinch) {
        const d = tdist(e.touches);
        view.current.s = Math.max(0.12, Math.min(3.2, view.current.s * (d / pinch)));
        pinch = d;
      } else if (tdrag && e.touches.length === 1) {
        const t = e.touches[0];
        const dx = t.clientX - tdrag.x, dy = t.clientY - tdrag.y;
        tdrag.moved += Math.abs(dx) + Math.abs(dy);
        tdrag.x = t.clientX; tdrag.y = t.clientY;
        view.current.cx -= dx / view.current.s;
        view.current.cz -= dy / view.current.s;
      }
    };
    const te = (e) => {
      e.preventDefault();
      if (tdrag && tdrag.moved < 8 && e.touches.length === 0) {
        const [wx, wz] = toWorld(tdrag.x, tdrag.y);
        const gs = window.__GAME_STATE__;
        window.__NAV__?.setWaypoint(wx, wz, gs ? { x: gs.x, z: gs.z } : null);
      }
      if (e.touches.length === 0) { tdrag = null; pinch = 0; setTimeout(() => { touching = false; }, 400); }
    };
    canvas.addEventListener("touchstart", ts, { passive: false });
    canvas.addEventListener("touchmove", tm, { passive: false });
    canvas.addEventListener("touchend", te, { passive: false });
    canvas.addEventListener("mousedown", down);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    canvas.addEventListener("contextmenu", ctxm);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("touchstart", ts);
      canvas.removeEventListener("touchmove", tm);
      canvas.removeEventListener("touchend", te);
      canvas.removeEventListener("mousedown", down);
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("contextmenu", ctxm);
    };
  }, [open]);

  if (!open) return null;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 50, background: "#000" }}>
      <canvas ref={canvasRef} style={{ display: "block", cursor: "crosshair" }} />
      <div style={{ position: "fixed", top: 14, left: 16, color: "#fff", fontFamily: "system-ui", fontSize: 13, background: "rgba(0,0,0,0.6)", padding: "8px 12px", borderRadius: 8, lineHeight: 1.6 }}>
        <b>WORLD MAP</b><br />
        Click: set waypoint &nbsp;|&nbsp; Right-click / C: clear &nbsp;|&nbsp; Drag: pan &nbsp;|&nbsp; Wheel: zoom &nbsp;|&nbsp; M / Esc: close
      </div>
      <div style={{ position: "fixed", top: 10, right: 10, display: "flex", gap: 8, zIndex: 3 }}>
        <div onPointerDown={(e) => { e.preventDefault(); window.__NAV__?.clear(); }}
          style={{ padding: "12px 14px", borderRadius: 10, background: "rgba(30,41,59,0.9)", color: "#fff", font: "700 13px system-ui", border: "1px solid #64748b", touchAction: "none" }}>CLEAR PIN</div>
        <div onPointerDown={(e) => { e.preventDefault(); window.__MAP__?.setOpen(false); setOpen(false); }}
          style={{ padding: "12px 18px", borderRadius: 10, background: "rgba(185,28,28,0.95)", color: "#fff", font: "800 14px system-ui", border: "1px solid #fca5a5", touchAction: "none" }}>✕ CLOSE</div>
      </div>
      <div style={{ position: "fixed", bottom: 14, left: 16, color: "#fff", fontFamily: "system-ui", fontSize: 12, background: "rgba(0,0,0,0.6)", padding: "8px 12px", borderRadius: 8, display: "flex", gap: 14 }}>
        <span style={{ color: "#fbbf24" }}>━ Highway</span><span style={{ color: "#e5e7eb" }}>━ Avenue</span>
        <span style={{ color: "#9ca3af" }}>━ Alley</span><span style={{ color: "#a16207" }}>━ Trail</span>
        <span style={{ color: "#f0abfc" }}>━ Route</span><span style={{ color: "#38bdf8" }}>● Mountain town</span><span style={{ color: "#facc15" }}>■ Business (zoom in)</span>
      </div>
    </div>
  );
}
