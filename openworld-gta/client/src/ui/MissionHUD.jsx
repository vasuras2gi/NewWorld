import { useEffect } from "react";
import { useRun } from "../missions/store";
import { SIDES } from "../missions/schema";
import "./studio.css";

const HEAD = { start: null, win: "Mission poora", fail: "Mission fail" };

/** What a running mission writes on the screen: the goal, the clock, subtitles, questions, how it ended. */
export default function MissionHUD() {
  const r = useRun(), M = window.__MISSIONS__, c = r.card;
  useEffect(() => { document.body.classList.toggle("scene", r.bars); return () => document.body.classList.remove("scene"); }, [r.bars]);
  if (!r.active && !c) return null;
  const F = r.fade;
  return (
    <div className="mis">
      {F && <div key={`${F.to}${F.was || ""}`} className={`veil ${F.to ? "in" : "out"}`} style={{ background: F.to || F.was, color: (F.to || F.was) === "white" ? "#111" : "#fff", animationDuration: `${Math.max(0.05, F.s)}s` }}>{F.text}</div>}
      {r.big && !c && <div className="big" key={r.big}>{r.big}</div>}
      {r.bars && <div className="bars" />}
      {(r.text || r.count || r.time || r.vars) && !r.bars && (
        <div className="goal">
          {(r.time || r.count) && <div>{r.time && <span className={`n${r.hot ? " hot" : ""}`}>{r.time}</span>}{r.count && <span className="n">{r.count}</span>}</div>}
          <b>{r.text}</b>
          {r.vars && <span className="v">{r.vars}</span>}
        </div>
      )}
      {r.line && <div className="line">{r.line.name && <b style={{ color: r.line.side === "ally" ? SIDES.ally.color : r.line.side === "enemy" ? SIDES.enemy.color : "#ffd23f" }}>{r.line.name}</b>}{r.line.text}</div>}
      {r.bars && <div className="skip">Space: aage</div>}
      {r.choice && (
        <div className="ask" role="dialog" aria-label={r.choice.ask}>
          <p>{r.choice.ask}</p>
          {r.choice.opts.map((o, i) => <button key={i} onClick={() => M?.answer(i)}><b>{i + 1}</b>{o}</button>)}
        </div>
      )}
      {c && !r.bars && !r.choice && (
        <div className={`card ${c.kind}`}>
          <h1>{HEAD[c.kind] || c.title}</h1>
          <div className="t">{c.kind === "start" ? c.text : c.text || c.title}</div>
          {c.pay ? <div className="p">+${c.pay.toLocaleString()}</div> : null}
          {c.kind === "fail" && <div className="btns"><button onClick={() => M?.retry()}>R: dobara, isi step se</button><button onClick={() => M?.quit()}>X: chhodo</button></div>}
        </div>
      )}
    </div>
  );
}
