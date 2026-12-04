import { useEffect, useRef, useState } from "react";
import { animLibrary, BONE_LIST, CURVE_PRESETS, POSE_TEMPLATES } from "../animation/AnimationClips";

const BONE_LABELS = {
  pelvis: "Pelvis", spine: "Spine", head: "Head",
  leftArm: "L Arm", lElbow: "L Elbow", rightArm: "R Arm", rElbow: "R Elbow",
  leftLeg: "L Leg", lKnee: "L Knee", rightLeg: "R Leg", rKnee: "R Knee",
};

const IK_PARTS = [
  { id: "pelvis", label: "Pelvis" },
  { id: "lHand", label: "L Hand" }, { id: "rHand", label: "R Hand" },
  { id: "lFoot", label: "L Foot" }, { id: "rFoot", label: "R Foot" },
];

function mirrorPose(pose) {
  const m = structuredClone(pose);
  const flipY = (v) => (v ? [v[0], -v[1], -v[2]] : [0, 0, 0]);
  const swap = (a, b) => {
    const tmp = flipY(m[a]);
    m[a] = flipY(m[b]);
    m[b] = tmp;
  };
  m.pelvisX = -(m.pelvisX || 0);
  m.pelvis = flipY(m.pelvis);
  m.spine = flipY(m.spine);
  m.head = flipY(m.head);
  swap("leftArm", "rightArm");
  swap("lElbow", "rElbow");
  swap("leftLeg", "rightLeg");
  swap("lKnee", "rKnee");
  return m;
}

function BezierCurveEditor({ curve, onChange }) {
  const svgRef = useRef(null);
  const [dragPt, setDragPt] = useState(null);
  const pts = curve || CURVE_PRESETS.smooth.pts;
  const [x1, y1, x2, y2] = pts;

  const W = 280, H = 82, padX = 14, padY = 14;
  const innerW = W - padX * 2, innerH = H - padY * 2;
  const toX = (nx) => padX + nx * innerW;
  const toY = (ny) => padY + (1 - ny) * innerH;

  const updateFromPointer = (clientX, clientY, idx) => {
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (clientX - rect.left - padX) / innerW));
    const ny = Math.min(1.5, Math.max(-0.5, 1 - (clientY - rect.top - padY) / innerH));
    const next = [...pts];
    if (idx === 1) { next[0] = Math.round(nx * 100) / 100; next[1] = Math.round(ny * 100) / 100; }
    else { next[2] = Math.round(nx * 100) / 100; next[3] = Math.round(ny * 100) / 100; }
    onChange(next);
  };

  useEffect(() => {
    if (!dragPt) return;
    const onMove = (e) => updateFromPointer(e.clientX, e.clientY, dragPt);
    const onUp = () => setDragPt(null);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
  }, [dragPt, pts]);

  return (
    <div style={{ background: "#0b1120", borderRadius: 6, padding: 6, border: "1px solid #1e293b" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 3, marginBottom: 4 }}>
        <span style={{ fontSize: 10, color: "#94a3b8", marginRight: 4 }}>Speed Curve:</span>
        {Object.entries(CURVE_PRESETS).map(([key, preset]) => (
          <button key={key} onClick={() => onChange([...preset.pts])} style={{ padding: "1px 5px", fontSize: 9.5, border: "none", borderRadius: 3, background: "#1e293b", color: "#cbd5e1", cursor: "pointer" }}>
            {preset.label}
          </button>
        ))}
      </div>
      <svg ref={svgRef} width={W} height={H} style={{ display: "block", width: "100%", background: "#060913", borderRadius: 4 }}>
        <rect x={padX} y={padY} width={innerW} height={innerH} fill="none" stroke="#1e293b" strokeDasharray="3,3" />
        <line x1={toX(0)} y1={toY(0)} x2={toX(x1)} y2={toY(y1)} stroke="#38bdf8" strokeWidth="1" opacity="0.6" />
        <line x1={toX(1)} y1={toY(1)} x2={toX(x2)} y2={toY(y2)} stroke="#f472b6" strokeWidth="1" opacity="0.6" />
        <path d={`M ${toX(0)} ${toY(0)} C ${toX(x1)} ${toY(y1)}, ${toX(x2)} ${toY(y2)}, ${toX(1)} ${toY(1)}`} fill="none" stroke="#facc15" strokeWidth="2.2" />
        <circle cx={toX(x1)} cy={toY(y1)} r="5.5" fill="#38bdf8" style={{ cursor: "grab" }} onPointerDown={() => setDragPt(1)} />
        <circle cx={toX(x2)} cy={toY(y2)} r="5.5" fill="#f472b6" style={{ cursor: "grab" }} onPointerDown={() => setDragPt(2)} />
      </svg>
    </div>
  );
}

export default function AnimationStudio({ open, onClose }) {
  const [clips, setClips] = useState(() => animLibrary.listClips());
  const [bindings, setBindings] = useState(() => structuredClone(animLibrary.bindings));
  const [tab, setTab] = useState("edit"); // 'edit' | 'triggers' | 'blend'

  // Dual-Character Paired Editor State
  const [editTarget, setEditTarget] = useState("player"); // 'player' | 'dummy'
  const [playerClipId, setPlayerClipId] = useState("punch_uppercut");
  const [impactClipId, setImpactClipId] = useState("impact_heavy_launch");
  const [clip, setClip] = useState(() => structuredClone(animLibrary.getClip("punch_uppercut")));
  const [keyIdx, setKeyIdx] = useState(1);
  const [copiedPose, setCopiedPose] = useState(null);

  // Playback & Ragdoll Handoff Test
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [testRagdoll, setTestRagdoll] = useState(true);
  const [playSpeed, setPlaySpeed] = useState(1.0);
  const [scrubT, setScrubT] = useState(null);

  // Gizmo State
  const [kinematics, setKinematics] = useState("fk");
  const [gizmoMode, setGizmoMode] = useState("rotate");
  const [axisLock, setAxisLock] = useState({ x: true, y: true, z: true });
  const [pinFeet, setPinFeet] = useState(true);
  const [selectedPart, setSelectedPart] = useState("rightArm");
  const [lockedBones, setLockedBones] = useState([]);

  // Creation & Binding UX State
  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState("combat");
  const [bindClipId, setBindClipId] = useState("backflip");
  const [listeningKey, setListeningKey] = useState(false);
  const [status, setStatus] = useState("");

  // Multi-Layer Blend Tab State
  const [baseId, setBaseId] = useState("jump");
  const [actionId, setActionId] = useState("punch_uppercut");
  const [blendImpactId, setBlendImpactId] = useState("");
  const [actionWeight, setActionWeight] = useState(1.0);

  const keyIdxRef = useRef(keyIdx);
  keyIdxRef.current = keyIdx;

  const activeClipId = editTarget === "player" ? playerClipId : impactClipId;

  const flashStatus = (msg) => {
    setStatus(msg);
    setTimeout(() => setStatus(""), 2400);
  };

  // Load clip whenever target or selected clip changes
  useEffect(() => {
    if (!open) return;
    const loaded = structuredClone(animLibrary.getClip(activeClipId));
    setClip(loaded);
    setKeyIdx(Math.min(1, loaded.keys.length - 1));
    setIsPreviewing(false);
    setScrubT(null);
    if (editTarget === "player" && loaded.impactClip) {
      setImpactClipId(loaded.impactClip);
    }
    window.__ANIM_STUDIO__?.setEditTarget(editTarget);
  }, [activeClipId, editTarget, open]);

  // Listen for 3D Gizmo Pose Drags
  useEffect(() => {
    if (!open || !window.__ANIM_STUDIO__) return;
    window.__ANIM_STUDIO__.setCallbacks({
      onPoseDrag: (newPose) => {
        setScrubT(null);
        setClip((prev) => {
          const next = structuredClone(prev);
          const idx = Math.min(keyIdxRef.current, next.keys.length - 1);
          next.keys[idx].pose = { ...next.keys[idx].pose, ...newPose };
          return next;
        });
      },
      onSelectPart: (partName, activeGizmoMode) => {
        setSelectedPart(partName);
        if (activeGizmoMode) setGizmoMode(activeGizmoMode);
      },
    });
  }, [open]);

  // Listen for "Press any key to bind"
  useEffect(() => {
    if (!listeningKey) return;
    const onKey = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") { setListeningKey(false); return; }
      animLibrary.bindKey(e.code, bindClipId);
      setBindings(structuredClone(animLibrary.bindings));
      setListeningKey(false);
      flashStatus(`Bound ${e.code} -> ${animLibrary.getClip(bindClipId).name}!`);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [listeningKey, bindClipId]);

  // Sync Manual Pose / Scrubber / Blend to 3D Engine
  useEffect(() => {
    if (!open || !window.__ANIM_STUDIO__) return;
    if (tab === "edit") {
      if (scrubT !== null) {
        window.__ANIM_STUDIO__.setPreviewHidden(true);
        const pClip = editTarget === "player" ? clip : animLibrary.getClip(playerClipId);
        const iClip = editTarget === "dummy" ? clip : animLibrary.getClip(impactClipId);
        window.__ANIM_STUDIO__.scrubPair(scrubT, pClip, iClip);
      } else if (!isPreviewing) {
        const k = clip.keys[keyIdx];
        window.__ANIM_STUDIO__.setPreviewHidden(false);
        if (k) window.__ANIM_STUDIO__.setManualPose(k.pose, editTarget);
      }
    } else if (tab === "blend") {
      window.__ANIM_STUDIO__.setPreviewHidden(true);
      window.__ANIM_STUDIO__.playBlend(baseId, actionId, blendImpactId, actionWeight);
    }
  }, [open, tab, editTarget, isPreviewing, scrubT, clip, keyIdx, playerClipId, impactClipId, baseId, actionId, blendImpactId, actionWeight]);

  if (!open) return null;

  const currentKey = clip.keys[keyIdx] || clip.keys[0];
  const activeSliderBone = BONE_LIST.includes(selectedPart) ? selectedPart : "pelvis";
  const isRootBone = activeSliderBone === "pelvis" || activeSliderBone === "spine";
  const rotRange = isRootBone ? 6.28 : 2.8; // Full 360° flip support on pelvis & spine!

  const updateBone = (bone, axis, val) => {
    if (lockedBones.includes(bone)) return;
    setIsPreviewing(false);
    setScrubT(null);
    const next = structuredClone(clip);
    const pose = next.keys[keyIdx].pose;
    if (bone === "pelvisX" || bone === "pelvisY" || bone === "pelvisZ") pose[bone] = val;
    else {
      if (!pose[bone]) pose[bone] = [0, 0, 0];
      pose[bone][axis] = val;
    }
    setClip(next);
  };

  const applyTemplate = (poseObj) => {
    setIsPreviewing(false);
    setScrubT(null);
    const next = structuredClone(clip);
    next.keys[keyIdx].pose = structuredClone(poseObj);
    setClip(next);
  };

  const handleSave = () => {
    const toSave = structuredClone(clip);
    if (editTarget === "player" && toSave.category === "combat") {
      toSave.impactClip = impactClipId;
    }
    animLibrary.saveClip(toSave);
    setClips(animLibrary.listClips());
    flashStatus(`Saved "${toSave.name}"!`);
    return toSave;
  };

  const handleCreate = () => {
    const label = newName.trim() || (newCategory === "impact" ? "Custom Impact" : newCategory === "action" ? "Custom Flip" : "Custom Strike");
    const created = animLibrary.createClip(label, newCategory);
    setClips(animLibrary.listClips());
    setNewName("");
    if (newCategory === "impact") {
      setEditTarget("dummy");
      setImpactClipId(created.id);
    } else {
      setEditTarget("player");
      setPlayerClipId(created.id);
      setBindClipId(created.id);
    }
    setTab("edit");
    flashStatus(`Created "${created.name}" — sculpt & bind in Triggers tab!`);
  };

  const handlePreviewPair = () => {
    const saved = handleSave();
    const pId = editTarget === "player" ? saved.id : playerClipId;
    const iId = editTarget === "dummy" ? saved.id : impactClipId;
    setScrubT(null);
    setIsPreviewing(true);
    window.__ANIM_STUDIO__?.setPreviewHidden(true);
    window.__ANIM_STUDIO__?.previewPairedCombat(pId, iId, testRagdoll, playSpeed);
  };

  const refreshBindings = () => setBindings(structuredClone(animLibrary.bindings));

  return (
    <div style={{
      position: "fixed", top: 10, right: 10, bottom: 10, width: 390,
      background: "rgba(9, 13, 22, 0.95)", color: "#e2e8f0",
      border: "1px solid rgba(56, 189, 248, 0.45)", borderRadius: 10,
      padding: 12, fontFamily: "monospace", fontSize: 11.5,
      display: "flex", flexDirection: "column", gap: 8, zIndex: 50,
      overflowY: "auto", backdropFilter: "blur(8px)",
    }}>
      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: "bold", color: "#38bdf8" }}>COMBAT & IMPACT STUDIO [B]</div>
          <div style={{ fontSize: 10, color: "#94a3b8" }}>Click limb • RMB Orbit • Wheel Zoom • R/G/I Gizmo</div>
        </div>
        <button onClick={onClose} style={{ background: "#ef4444", color: "#fff", border: "none", borderRadius: 4, padding: "4px 9px", cursor: "pointer" }}>Close</button>
      </div>

      {/* Main Tabs */}
      <div style={{ display: "flex", gap: 4 }}>
        {[
          { id: "edit", label: "Pose & Impact" },
          { id: "triggers", label: "Triggers & Keys" },
          { id: "blend", label: "Layer Blend" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => { setTab(t.id); setIsPreviewing(false); setScrubT(null); }}
            style={{
              flex: 1, padding: "6px 4px", border: "none", borderRadius: 5, cursor: "pointer",
              background: tab === t.id ? "#0284c7" : "#1e293b", color: "#fff", fontWeight: "bold", fontSize: 11,
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {status && (
        <div style={{ background: "rgba(34,197,94,0.2)", color: "#4ade80", padding: "5px 8px", borderRadius: 4 }}>
          {status}
        </div>
      )}

      {/* ==================== TAB 1: PAIRED POSE & ENEMY IMPACT STUDIO ==================== */}
      {tab === "edit" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
          {/* Create New Clip Bar */}
          <div style={{ display: "flex", gap: 4 }}>
            <input
              placeholder="Name (e.g. Backflip, Gut Kick)..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              style={{ flex: 1, padding: 5, background: "#0f172a", color: "#fff", border: "1px solid #334155", borderRadius: 4 }}
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              style={{ padding: 4, background: "#0f172a", color: "#facc15", border: "1px solid #334155", borderRadius: 4 }}
            >
              <option value="combat">Attack</option>
              <option value="action">Flip/Move</option>
              <option value="impact">Enemy Impact</option>
            </select>
            <button onClick={handleCreate} style={{ background: "#38bdf8", color: "#082f49", fontWeight: "bold", border: "none", borderRadius: 4, padding: "0 9px", cursor: "pointer" }}>
              + New
            </button>
          </div>

          {/* DUAL CHARACTER SWITCHER: Design Player Attack & Enemy Impact Side-by-Side! */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5, background: "#0f172a", padding: 6, borderRadius: 6, border: "1px solid #1e293b" }}>
            <div>
              <button
                onClick={() => setEditTarget("player")}
                style={{
                  width: "100%", padding: 5, border: "none", borderRadius: 4, cursor: "pointer", fontWeight: "bold", marginBottom: 4,
                  background: editTarget === "player" ? "#0ea5e9" : "#1e293b", color: "#fff",
                }}
              >
                {editTarget === "player" ? "● Editing: PLAYER" : "Edit PLAYER"}
              </button>
              <select
                value={playerClipId}
                onChange={(e) => { setEditTarget("player"); setPlayerClipId(e.target.value); }}
                style={{ width: "100%", padding: 4, background: "#020617", color: "#7dd3fc", border: "1px solid #334155", fontSize: 10.5 }}
              >
                {clips.filter((c) => c.category !== "impact").map((c) => (
                  <option key={c.id} value={c.id}>[{c.category.slice(0, 3).toUpperCase()}] {c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <button
                onClick={() => setEditTarget("dummy")}
                style={{
                  width: "100%", padding: 5, border: "none", borderRadius: 4, cursor: "pointer", fontWeight: "bold", marginBottom: 4,
                  background: editTarget === "dummy" ? "#ef4444" : "#1e293b", color: "#fff",
                }}
              >
                {editTarget === "dummy" ? "● Editing: ENEMY" : "Edit ENEMY Impact"}
              </button>
              <select
                value={impactClipId}
                onChange={(e) => { setImpactClipId(e.target.value); }}
                style={{ width: "100%", padding: 4, background: "#020617", color: "#fca5a5", border: "1px solid #334155", fontSize: 10.5 }}
              >
                {clips.filter((c) => c.category === "impact").map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* LIVE PAIRED PREVIEW + RAGDOLL HANDOFF BAR */}
          <div style={{ background: "#0b1120", padding: 7, borderRadius: 6, border: "1px solid #334155", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
              <button onClick={handlePreviewPair} style={{ flex: 1, background: "#22c55e", color: "#052e16", fontWeight: "bold", padding: "6px 8px", border: "none", borderRadius: 4, cursor: "pointer" }}>
                ▶ Play Attack + Impact
              </button>
              <label style={{ display: "flex", alignItems: "center", gap: 3, fontSize: 10.5, color: "#facc15", cursor: "pointer" }}>
                <input type="checkbox" checked={testRagdoll} onChange={(e) => setTestRagdoll(e.target.checked)} />
                Ragdoll
              </label>
              <select value={playSpeed} onChange={(e) => setPlaySpeed(parseFloat(e.target.value))} style={{ padding: 4, background: "#1e293b", color: "#fff", border: "none", borderRadius: 4, fontSize: 10 }}>
                <option value={0.25}>0.25x</option>
                <option value={0.5}>0.5x</option>
                <option value={1}>1.0x</option>
              </select>
            </div>

            {/* Live Timeline Scrubber */}
            <label style={{ fontSize: 10, color: "#94a3b8" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Live Scrub (Player + Enemy Sync):</span>
                <span style={{ color: "#38bdf8" }}>{scrubT !== null ? `${Math.round(scrubT * 100)}%` : "Edit Key"}</span>
              </div>
              <input
                type="range" min="0" max="1" step="0.01" value={scrubT ?? currentKey.t}
                onChange={(e) => { setIsPreviewing(false); setScrubT(parseFloat(e.target.value)); }}
                style={{ width: "100%" }}
              />
            </label>
          </div>

          {/* 3D GIZMO + EASY POSE TEMPLATES */}
          <div style={{ background: "#0f172a", padding: 6, borderRadius: 6, border: "1px solid #1e293b", display: "flex", flexDirection: "column", gap: 5 }}>
            <div style={{ display: "flex", gap: 4 }}>
              <button onClick={() => { setKinematics("fk"); setGizmoMode("rotate"); window.__ANIM_STUDIO__?.setKinematics("fk"); }} style={{ flex: 1, padding: 4, border: "none", borderRadius: 4, cursor: "pointer", fontWeight: "bold", background: kinematics === "fk" ? "#f59e0b" : "#1e293b", color: kinematics === "fk" ? "#000" : "#cbd5e1" }}>FK [I]</button>
              <button onClick={() => { setKinematics("ik"); setGizmoMode("translate"); window.__ANIM_STUDIO__?.setKinematics("ik"); }} style={{ flex: 1, padding: 4, border: "none", borderRadius: 4, cursor: "pointer", fontWeight: "bold", background: kinematics === "ik" ? "#22c55e" : "#1e293b", color: kinematics === "ik" ? "#000" : "#cbd5e1" }}>IK [I]</button>
              <button onClick={() => { setGizmoMode("rotate"); window.__ANIM_STUDIO__?.setGizmoMode("rotate"); }} disabled={kinematics === "ik"} style={{ padding: "4px 7px", border: "none", borderRadius: 4, cursor: "pointer", background: gizmoMode === "rotate" ? "#38bdf8" : "#1e293b", color: gizmoMode === "rotate" ? "#000" : "#94a3b8" }}>Rot [R]</button>
              <button onClick={() => { setGizmoMode("translate"); window.__ANIM_STUDIO__?.setGizmoMode("translate"); }} style={{ padding: "4px 7px", border: "none", borderRadius: 4, cursor: "pointer", background: gizmoMode === "translate" ? "#38bdf8" : "#1e293b", color: gizmoMode === "translate" ? "#000" : "#94a3b8" }}>Move [G]</button>
            </div>

            {/* Axis Locks + Pin Feet */}
            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
              {[{ k: "x", c: "#ef4444" }, { k: "y", c: "#22c55e" }, { k: "z", c: "#3b82f6" }].map(({ k, c }) => (
                <button
                  key={k}
                  onClick={() => { const next = { ...axisLock, [k]: !axisLock[k] }; setAxisLock(next); window.__ANIM_STUDIO__?.setAxisLock(k, next[k]); }}
                  style={{ padding: "1px 7px", borderRadius: 3, cursor: "pointer", fontWeight: "bold", fontSize: 10, border: `1px solid ${c}`, background: axisLock[k] ? c : "transparent", color: axisLock[k] ? "#fff" : c }}
                >
                  {k.toUpperCase()}{axisLock[k] ? "" : "🔒"}
                </button>
              ))}
              {kinematics === "ik" && (
                <label style={{ marginLeft: "auto", fontSize: 10, color: "#4ade80", display: "flex", alignItems: "center", gap: 3 }}>
                  <input type="checkbox" checked={pinFeet} onChange={(e) => { setPinFeet(e.target.checked); window.__ANIM_STUDIO__?.setPinFeet(e.target.checked); }} />
                  Pin Feet
                </label>
              )}
            </div>

            {/* 1-Click Pose Presets + Mirror + Copy/Paste */}
            <div style={{ display: "flex", gap: 3, flexWrap: "wrap", borderTop: "1px solid #1e293b", paddingTop: 4 }}>
              {Object.entries(POSE_TEMPLATES).map(([k, tpl]) => (
                <button key={k} onClick={() => applyTemplate(tpl.pose)} style={{ padding: "2px 5px", fontSize: 9.5, background: "#1e293b", color: "#e2e8f0", border: "none", borderRadius: 3, cursor: "pointer" }}>
                  {tpl.label}
                </button>
              ))}
              <button onClick={() => applyTemplate(mirrorPose(currentKey.pose))} style={{ padding: "2px 5px", fontSize: 9.5, background: "#6366f1", color: "#fff", border: "none", borderRadius: 3, cursor: "pointer" }}>Mirror L↔R</button>
              <button onClick={() => { setCopiedPose(structuredClone(currentKey.pose)); flashStatus("Pose copied!"); }} style={{ padding: "2px 5px", fontSize: 9.5, background: "#475569", color: "#fff", border: "none", borderRadius: 3, cursor: "pointer" }}>Copy</button>
              {copiedPose && (
                <button onClick={() => applyTemplate(copiedPose)} style={{ padding: "2px 5px", fontSize: 9.5, background: "#10b981", color: "#000", border: "none", borderRadius: 3, cursor: "pointer" }}>Paste</button>
              )}
            </div>

            {/* Quick Part Selector */}
            <div style={{ display: "flex", gap: 3, flexWrap: "wrap" }}>
              {(kinematics === "ik" ? IK_PARTS : BONE_LIST.map((b) => ({ id: b, label: BONE_LABELS[b] }))).map((p) => (
                <button
                  key={p.id}
                  onClick={() => { setSelectedPart(p.id); window.__ANIM_STUDIO__?.selectPart(p.id); }}
                  style={{
                    padding: "2px 5px", fontSize: 9.5, borderRadius: 3, border: "none", cursor: "pointer",
                    background: lockedBones.includes(p.id) ? "#7f1d1d" : (selectedPart === p.id ? "#facc15" : "#1e293b"),
                    color: selectedPart === p.id ? "#000" : "#cbd5e1",
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* KEYFRAME BAR */}
          <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
            <span style={{ color: "#94a3b8" }}>Keys:</span>
            {clip.keys.map((k, idx) => (
              <button
                key={idx}
                onClick={() => { setKeyIdx(idx); setIsPreviewing(false); setScrubT(null); }}
                style={{
                  padding: "3px 7px", border: "none", borderRadius: 4, cursor: "pointer", fontWeight: "bold",
                  background: idx === keyIdx && !isPreviewing && scrubT === null ? "#facc15" : "#334155",
                  color: idx === keyIdx && !isPreviewing && scrubT === null ? "#000" : "#fff",
                }}
              >
                {Math.round(k.t * 100)}%
              </button>
            ))}
            <button onClick={() => {
              const next = structuredClone(clip);
              const prev = next.keys[keyIdx];
              const newT = Math.min(0.95, Number(((prev.t + 0.18) % 0.96).toFixed(2)));
              next.keys.push({ t: newT, curve: prev.curve ? [...prev.curve] : [...CURVE_PRESETS.smooth.pts], pose: structuredClone(prev.pose) });
              next.keys.sort((a, b) => a.t - b.t);
              setClip(next);
              setKeyIdx(next.keys.findIndex((k) => k.t === newT));
              setScrubT(null);
            }} style={{ padding: "3px 7px", background: "#10b981", color: "#000", border: "none", borderRadius: 4, cursor: "pointer" }}>+Key</button>
            {clip.keys.length > 2 && (
              <button onClick={() => {
                const next = structuredClone(clip);
                next.keys.splice(keyIdx, 1);
                setClip(next);
                setKeyIdx(Math.max(0, keyIdx - 1));
              }} style={{ padding: "3px 6px", background: "#7f1d1d", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}>✕</button>
            )}
          </div>

          {/* Timing & Ragdoll Handoff Delay */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <label style={{ fontSize: 10 }}>
              <div>Key Time: {Math.round(currentKey.t * 100)}%</div>
              <input type="range" min="0" max="1" step="0.01" value={currentKey.t} onChange={(e) => {
                const tVal = parseFloat(e.target.value);
                const next = structuredClone(clip);
                next.keys[keyIdx].t = tVal;
                next.keys.sort((a, b) => a.t - b.t);
                setClip(next);
                setKeyIdx(next.keys.findIndex((k) => k.t === tVal));
              }} style={{ width: "100%" }} />
            </label>
            <label style={{ fontSize: 10 }}>
              <div>Duration: {clip.duration}s</div>
              <input type="range" min="0.18" max="1.8" step="0.04" value={clip.duration} onChange={(e) => setClip({ ...clip, duration: parseFloat(e.target.value) })} style={{ width: "100%" }} />
            </label>
          </div>

          {clip.category === "combat" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              <label style={{ fontSize: 10 }}>
                <div>Hit Frame: {Math.round((clip.hitTime ?? 0.45) * 100)}%</div>
                <input type="range" min="0.1" max="0.9" step="0.02" value={clip.hitTime ?? 0.45} onChange={(e) => setClip({ ...clip, hitTime: parseFloat(e.target.value) })} style={{ width: "100%" }} />
              </label>
              <label style={{ fontSize: 10 }}>
                <div>Impact→Ragdoll: {(clip.ragdollDelay ?? 0.22).toFixed(2)}s</div>
                <input type="range" min="0" max="0.45" step="0.02" value={clip.ragdollDelay ?? 0.22} onChange={(e) => setClip({ ...clip, ragdollDelay: parseFloat(e.target.value) })} style={{ width: "100%" }} />
              </label>
            </div>
          )}

          <BezierCurveEditor curve={currentKey.curve} onChange={(pts) => {
            const next = structuredClone(clip);
            next.keys[keyIdx].curve = pts;
            setClip(next);
          }} />

          {/* SELECTED BONE PRECISION SLIDERS (360° flip ready!) */}
          <div style={{ background: "rgba(30,41,59,0.55)", padding: 6, borderRadius: 6, border: "1px solid #334155" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <span style={{ color: "#facc15", fontWeight: "bold" }}>
                {BONE_LABELS[activeSliderBone]} {isRootBone ? "(±360° Flip)" : ""}
              </span>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  onClick={() => {
                    window.__ANIM_STUDIO__?.toggleBoneLock(activeSliderBone);
                    setLockedBones((prev) => (prev.includes(activeSliderBone) ? prev.filter((b) => b !== activeSliderBone) : [...prev, activeSliderBone]));
                  }}
                  style={{ padding: "2px 6px", fontSize: 9.5, border: "none", borderRadius: 3, cursor: "pointer", background: lockedBones.includes(activeSliderBone) ? "#ef4444" : "#334155", color: "#fff" }}
                >
                  {lockedBones.includes(activeSliderBone) ? "Unlock" : "Lock"}
                </button>
                <button
                  onClick={() => { updateBone(activeSliderBone, 0, 0); updateBone(activeSliderBone, 1, 0); updateBone(activeSliderBone, 2, 0); }}
                  style={{ padding: "2px 6px", fontSize: 9.5, border: "none", borderRadius: 3, cursor: "pointer", background: "#475569", color: "#fff" }}
                >
                  Reset
                </button>
              </div>
            </div>

            {activeSliderBone === "pelvis" && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4, marginBottom: 4 }}>
                <label style={{ fontSize: 9.5 }}>PosX:{(currentKey.pose.pelvisX ?? 0).toFixed(2)}<input type="range" min="-0.6" max="0.6" step="0.02" value={currentKey.pose.pelvisX ?? 0} onChange={(e) => updateBone("pelvisX", 0, parseFloat(e.target.value))} style={{ width: "100%" }} /></label>
                <label style={{ fontSize: 9.5 }}>PosY:{(currentKey.pose.pelvisY ?? 0.84).toFixed(2)}<input type="range" min="0.2" max="1.4" step="0.02" value={currentKey.pose.pelvisY ?? 0.84} onChange={(e) => updateBone("pelvisY", 0, parseFloat(e.target.value))} style={{ width: "100%" }} /></label>
                <label style={{ fontSize: 9.5 }}>PosZ:{(currentKey.pose.pelvisZ ?? 0).toFixed(2)}<input type="range" min="-0.6" max="0.6" step="0.02" value={currentKey.pose.pelvisZ ?? 0} onChange={(e) => updateBone("pelvisZ", 0, parseFloat(e.target.value))} style={{ width: "100%" }} /></label>
              </div>
            )}

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 4 }}>
              {["RotX", "RotY", "RotZ"].map((ax, ai) => {
                const rot = currentKey.pose[activeSliderBone] || [0, 0, 0];
                return (
                  <label key={ax} style={{ fontSize: 9.5 }}>
                    {ax}:{rot[ai].toFixed(2)}
                    <input type="range" min={-rotRange} max={rotRange} step="0.04" value={rot[ai]} onChange={(e) => updateBone(activeSliderBone, ai, parseFloat(e.target.value))} style={{ width: "100%" }} />
                  </label>
                );
              })}
            </div>
          </div>

          {/* Mask + Jump Hop + Save */}
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <select value={clip.mask} onChange={(e) => setClip({ ...clip, mask: e.target.value })} style={{ flex: 1, padding: 5, background: "#0f172a", color: "#fff", border: "1px solid #334155" }}>
              <option value="full">Full Body</option>
              <option value="upper">Upper (Mix w/ Walk/Jump)</option>
              <option value="lower">Lower Only</option>
              <option value="rightArm">Right Arm Only</option>
            </select>
            {clip.category === "action" && (
              <label style={{ fontSize: 10, color: "#38bdf8", display: "flex", alignItems: "center", gap: 3 }}>
                <input type="checkbox" checked={!!clip.addJumpHop} onChange={(e) => setClip({ ...clip, addJumpHop: e.target.checked })} />
                Air Hop
              </label>
            )}
            <button onClick={handleSave} style={{ background: "#38bdf8", color: "#082f49", fontWeight: "bold", padding: "6px 14px", border: "none", borderRadius: 5, cursor: "pointer" }}>
              Save
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: TRIGGERS, KEYS, COMBOS & EVENTS ==================== */}
      {tab === "triggers" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ color: "#94a3b8", fontSize: 10.5 }}>
            Decide exactly how each custom move triggers in-game: Combo chain, Any Keyboard Key, or Jump/Land Event!
          </div>

          {/* Pick animation to bind */}
          <div style={{ background: "#0f172a", padding: 8, borderRadius: 6, border: "1px solid #334155", display: "flex", flexDirection: "column", gap: 6 }}>
            <label>
              <div style={{ color: "#38bdf8", marginBottom: 3 }}>Select Move to Bind:</div>
              <select value={bindClipId} onChange={(e) => setBindClipId(e.target.value)} style={{ width: "100%", padding: 5, background: "#020617", color: "#fff", border: "1px solid #334155" }}>
                {clips.filter((c) => c.category !== "impact").map((c) => (
                  <option key={c.id} value={c.id}>[{c.category.toUpperCase()}] {c.name}</option>
                ))}
              </select>
            </label>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5 }}>
              <button
                onClick={() => setListeningKey(true)}
                style={{
                  gridColumn: "1 / -1", padding: 7, border: "none", borderRadius: 5, cursor: "pointer", fontWeight: "bold",
                  background: listeningKey ? "#facc15" : "#22c55e", color: "#052e16",
                }}
              >
                {listeningKey ? "⌨ PRESS ANY KEY NOW (Esc to cancel)..." : "⌨ Bind to Any Keyboard Key"}
              </button>
              <button onClick={() => { animLibrary.addToCombo("lmb", bindClipId); refreshBindings(); flashStatus("Added to LMB Light Combo!"); }} style={{ padding: 5, background: "#1e293b", color: "#fff", border: "1px solid #475569", borderRadius: 4, cursor: "pointer" }}>+ Add to LMB Combo</button>
              <button onClick={() => { animLibrary.addToCombo("rmb", bindClipId); refreshBindings(); flashStatus("Added to RMB Heavy Combo!"); }} style={{ padding: 5, background: "#1e293b", color: "#fff", border: "1px solid #475569", borderRadius: 4, cursor: "pointer" }}>+ Add to RMB Combo</button>
              <button onClick={() => { animLibrary.addToCombo("air", bindClipId); refreshBindings(); flashStatus("Set as Jump+Click move!"); }} style={{ padding: 5, background: "#1e293b", color: "#fff", border: "1px solid #475569", borderRadius: 4, cursor: "pointer" }}>Set Jump+Click (Air)</button>
              <button onClick={() => { animLibrary.removeFromCombo("air"); refreshBindings(); flashStatus("Cleared Jump+Click slot!"); }} style={{ padding: 5, background: "#7f1d1d", color: "#fff", border: "none", borderRadius: 4, cursor: "pointer" }}>Clear Jump+Click</button>
            </div>
          </div>

          {/* Active Keyboard Bindings */}
          <div style={{ background: "#0b1120", padding: 8, borderRadius: 6, border: "1px solid #1e293b" }}>
            <div style={{ color: "#facc15", fontWeight: "bold", marginBottom: 5 }}>CUSTOM KEYBOARD KEYS</div>
            {Object.keys(bindings.keys).length === 0 && <div style={{ color: "#64748b" }}>No keys bound yet.</div>}
            {Object.entries(bindings.keys).map(([code, cid]) => (
              <div key={code} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "3px 0", borderBottom: "1px solid #1e293b" }}>
                <span><b style={{ color: "#38bdf8" }}>[{code.replace("Key", "")}]</b> → {animLibrary.getClip(cid).name}</span>
                <button onClick={() => { animLibrary.unbindKey(code); refreshBindings(); }} style={{ background: "#7f1d1d", color: "#fff", border: "none", borderRadius: 3, padding: "1px 6px", cursor: "pointer" }}>✕</button>
              </div>
            ))}
          </div>

          {/* Game Event Bindings */}
          <div style={{ background: "#0b1120", padding: 8, borderRadius: 6, border: "1px solid #1e293b", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ color: "#facc15", fontWeight: "bold" }}>GAME EVENTS</div>
            {[
              { key: "onJump", label: "On Jump (Space):" },
              { key: "onLand", label: "On Landing:" },
            ].map(({ key, label }) => (
              <label key={key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                <span>{label}</span>
                <select
                  value={bindings.events[key] || ""}
                  onChange={(e) => { animLibrary.bindEvent(key, e.target.value); refreshBindings(); }}
                  style={{ width: 175, padding: 3, background: "#020617", color: "#fff", border: "1px solid #334155" }}
                >
                  <option value="">-- Default --</option>
                  {clips.filter((c) => c.category !== "impact").map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          {/* Active Combat Chains */}
          <div style={{ background: "#0b1120", padding: 8, borderRadius: 6, border: "1px solid #1e293b", display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ color: "#facc15", fontWeight: "bold" }}>COMBAT COMBO CHAINS</div>
            <div style={{ fontSize: 10.5 }}>
              <div style={{ color: "#7dd3fc" }}>LMB Light Chain:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
                {bindings.lmb.map((cid) => (
                  <span key={cid} style={{ background: "#1e293b", padding: "2px 6px", borderRadius: 4 }}>
                    {animLibrary.getClip(cid).name}{" "}
                    <button onClick={() => { animLibrary.removeFromCombo("lmb", cid); refreshBindings(); }} style={{ background: "none", color: "#f87171", border: "none", cursor: "pointer", padding: 0 }}>✕</button>
                  </span>
                ))}
              </div>
            </div>
            <div style={{ fontSize: 10.5 }}>
              <div style={{ color: "#7dd3fc" }}>RMB Heavy Chain:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
                {bindings.rmb.map((cid) => (
                  <span key={cid} style={{ background: "#1e293b", padding: "2px 6px", borderRadius: 4 }}>
                    {animLibrary.getClip(cid).name}{" "}
                    <button onClick={() => { animLibrary.removeFromCombo("rmb", cid); refreshBindings(); }} style={{ background: "none", color: "#f87171", border: "none", cursor: "pointer", padding: 0 }}>✕</button>
                  </span>
                ))}
              </div>
            </div>
            <div style={{ fontSize: 10.5 }}>
              <span style={{ color: "#7dd3fc" }}>Jump + Click (Air): </span>
              <b>{bindings.air ? animLibrary.getClip(bindings.air).name : "None (Uses Light Punch)"}</b>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: MULTI-LAYER BLEND ==================== */}
      {tab === "blend" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ color: "#94a3b8", fontSize: 11 }}>Mix Base (Jump/Run) + Action (Punch/Flip) + Impact live:</div>
          <label>
            <div>Layer 1 — Base:</div>
            <select value={baseId} onChange={(e) => setBaseId(e.target.value)} style={{ width: "100%", padding: 5, marginTop: 3, background: "#0f172a", color: "#fff", border: "1px solid #334155" }}>
              {clips.filter((c) => c.category === "locomotion").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>
            <div>Layer 2 — Action:</div>
            <select value={actionId} onChange={(e) => setActionId(e.target.value)} style={{ width: "100%", padding: 5, marginTop: 3, background: "#0f172a", color: "#fff", border: "1px solid #334155" }}>
              <option value="">-- None --</option>
              {clips.filter((c) => c.category !== "locomotion").map((c) => <option key={c.id} value={c.id}>{c.name} [{c.mask}]</option>)}
            </select>
          </label>
          <label>
            <div>Action Blend Weight: {Math.round(actionWeight * 100)}%</div>
            <input type="range" min="0" max="1" step="0.05" value={actionWeight} onChange={(e) => setActionWeight(parseFloat(e.target.value))} style={{ width: "100%" }} />
          </label>
          <label>
            <div>Layer 3 — Impact Overlay:</div>
            <select value={blendImpactId} onChange={(e) => setBlendImpactId(e.target.value)} style={{ width: "100%", padding: 5, marginTop: 3, background: "#0f172a", color: "#fff", border: "1px solid #334155" }}>
              <option value="">-- None --</option>
              {clips.filter((c) => c.category === "impact").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button onClick={() => window.__ANIM_STUDIO__?.playBlend(baseId, actionId, blendImpactId, actionWeight)} style={{ background: "#22c55e", color: "#052e16", fontWeight: "bold", padding: 8, border: "none", borderRadius: 5, cursor: "pointer" }}>
            ▶ Replay Mixed Blend
          </button>
        </div>
      )}
    </div>
  );
}