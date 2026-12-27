"use client";
import type { MapMark } from "@/lib/agent/tabStops";

export type MapVersion = "before" | "after";
export function TabStopMap({ marks, version, onVersion, onClose }: {
  marks: MapMark[]; version: MapVersion; onVersion: (version: MapVersion) => void; onClose: () => void;
}) {
  const stops = marks.filter(m => !m.ghost);
  const ghosts = marks.filter(m => m.ghost);
  return <>
    <div className="map-toolbar" role="group" aria-label="Tab-stop map controls">
      <strong title="Estimated from DOM focusability and tabindex">Tab-Stop Map</strong>
      <button aria-pressed={version === "before"} onClick={() => onVersion("before")}>Before</button>
      <button aria-pressed={version === "after"} onClick={() => onVersion("after")}>After</button>
      <button className="map-close" onClick={onClose} aria-label="Close tab-stop map">Close</button>
    </div>
    <div className="tab-map-layer" aria-hidden="true">
      {marks.map(mark => <div key={mark.key} className={mark.ghost ? "map-ghost" : "map-stop"}
        style={{ left: mark.x, top: mark.y, width: mark.width, height: mark.height }}>
        <span>{mark.ghost ? "SKIPPED (unreachable)" : mark.number}</span>
      </div>)}
    </div>
    <div className="sr-only" aria-live="polite">
      {version} map. Estimated {stops.length} tab stops, {ghosts.length} skipped controls.
      <ol>{stops.map(mark => <li key={mark.key}>{mark.label}</li>)}</ol>
      {ghosts.map(mark => <p key={mark.key}>Skipped, unreachable. {mark.label}</p>)}
    </div>
  </>;
}
