import { useEffect, useState } from "react";
import { raceTime } from "../world/TimeTrials";
import "./trial.css";

const arrow = { Right: "↱", Left: "↰", Straight: "↑", Start: "◎", Finish: "⚑" };

export default function TrialHUD() {
  const [data, setData] = useState(null);
  useEffect(() => {
    const update = e => setData(e.detail);
    window.addEventListener("bayview-trial", update);
    return () => window.removeEventListener("bayview-trial", update);
  }, []);
  if (!data) return null;
  const { name, index, total, best, time, distance, turn, medal, pb, gold, gap, unsaved } = data;
  return (
    <section className={"trial-hud" + (medal || turn === "Finish" ? " trial-gold" : "")} aria-label="Time trial">
      <div className="trial-row">
        <b>{name}</b>
        <span>{medal || (index ? "Gate " + index + " / " + total : "Rolling start")}</span>
      </div>
      <div className="trial-row trial-main">
        <strong>{index ? raceTime(time) : "Enter ring"}</strong>
        {medal ? <b>{pb ? "New best" : "Finish"}</b> :
          <span>{arrow[turn]} {turn} · {Math.round(distance)} m</span>}
      </div>
      <div className="trial-row trial-note">
        <span>{unsaved ? "Record not saved" : best ? "Best " + raceTime(best) : "Gold " + raceTime(gold)}</span>
        {gap != null ? <b style={{color:gap > 0 ? "#ffac91" : "#5effca"}}>{gap > 0 ? "+" : ""}{gap.toFixed(2)} s</b> :
          <span>{medal ? "Run complete" : !index ? "Follow the teal route" : best ? "Gold " + raceTime(gold) : "Time trial"}</span>}
      </div>
      <div className="trial-progress">
        {Array.from({length:total}, (_,i) => <i key={i} className={i+1<index ? "passed" : ""} />)}
      </div>
    </section>
  );
}
