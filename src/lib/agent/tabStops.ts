"use client";
import { isReachable, perceive } from "./a11yTree";

export type TabStop = { element: HTMLElement; name: string; index: number };
export type MapMark = { key: string; label: string; number?: number; ghost: boolean; x: number; y: number; width: number; height: number };

export function getTabStops(doc: Document): TabStop[] {
  const nodes = perceive(doc);
  const ordered = nodes.filter(n => n.keyboardReachable)
    .sort((a, b) => (a.tabIndex > 0 ? a.tabIndex : Infinity) - (b.tabIndex > 0 ? b.tabIndex : Infinity));
  const radios = new Map<HTMLFormElement | Document, Set<string>>();
  const stops: TabStop[] = [];
  for (const node of ordered) {
    const el = doc.querySelector<HTMLElement>('[data-curtain-id="' + node.id + '"]');
    if (!el || !isReachable(el)) continue;
    if (el.matches('input[type="radio"]') && (el as HTMLInputElement).name) {
      const radio = el as HTMLInputElement;
      const group = radio.form || doc;
      const peers = Array.from(doc.querySelectorAll<HTMLInputElement>('input[type="radio"]'))
        .filter(r => r.name === radio.name && r.form === radio.form && isReachable(r));
      const chosen = peers.find(r => r.checked) || peers[0];
      if (radio !== chosen) continue;
      const seen = radios.get(group) || new Set<string>();
      if (seen.has(radio.name)) continue;
      seen.add(radio.name); radios.set(group, seen);
    }
    stops.push({ element: el, name: node.name || node.role, index: stops.length + 1 });
  }
  return stops;
}

export function getTabMarks(doc: Document): MapMark[] {
  const stops = getTabStops(doc);
  const nodes = perceive(doc);
  const marks: MapMark[] = [];
  const add = (el: Element, key: string, label: string, ghost: boolean, number?: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    marks.push({ key, label, ghost, number, x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  };
  for (const stop of stops) add(stop.element, "stop-" + stop.index, stop.name, false, stop.index);
  for (const node of nodes.filter(n => n.mouseOperable && !n.keyboardActivatable)) {
    const el = doc.querySelector('[data-curtain-id="' + node.id + '"]');
    if (el) add(el, "ghost-" + node.id, node.name || node.tag, true);
  }
  return marks;
}
