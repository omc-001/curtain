"use client";
import { perceive } from "./a11yTree";
import type { Finding } from "./types";

// axe maintains global run state. Serialize scans across the stage and studio.
let axeQueue: Promise<unknown> = Promise.resolve();
const documentAxe = new WeakMap<Document, typeof import("axe-core")>();
let axeSource: Promise<string> | undefined;
function getAxeSource() {
  if (!axeSource) axeSource = fetch("/vendor/axe.min.js").then(response => {
    if (!response.ok) throw new Error("Bundled axe source unavailable.");
    return response.text();
  }).catch(error => { axeSource = undefined; throw error; });
  return axeSource;
}
export function scanAxe(doc: Document, studio = false) {
  const run = axeQueue.then(async () => {
    const axe = (await import("axe-core")).default;
    let engine = axe;
    if (doc !== document) {
      const win = doc.defaultView as (Window & { axe?: typeof axe }) | null;
      if (!win) throw new Error("Document window unavailable.");
      let local = documentAxe.get(doc);
      if (!local) {
        // Execute only the bundled axe source in the parent realm, with the
        // target window bound explicitly. The form's scripts remain disabled.
        Function("window", "module", "define", await getAxeSource())(win, undefined, undefined);
        local = win.axe;
        if (!local) throw new Error("Iframe axe initialization failed.");
        documentAxe.set(doc, local);
      }
      engine = local;
    }
    return engine.run(doc.documentElement, studio
      ? { iframes: false, runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } }
      : { iframes: false });
  });
  axeQueue = run.catch(() => {});
  return run;
}

export function inspectBarriers(doc: Document): Finding[] {
  const nodes = perceive(doc);
  const findings: Finding[] = [];
  for (const n of nodes) {
    if (n.mouseOperable && !n.keyboardActivatable) findings.push({
      id: "keyboard-" + n.id, title: "Keyboard barrier",
      detail: "Mouse-operable control cannot be reached or activated by keyboard: " + (n.name || n.tag) + ".",
      nodeIds: [n.id], bucket: "blocker",
    });
    if (n.exposureLoss) findings.push({
      id: "exposure-" + n.id, title: "Exposure loss",
      detail: "Form field lacks a persistent accessible label; placeholder text may be its only cue.",
      nodeIds: [n.id], bucket: "warning",
    });
  }
  const order = nodes.filter(n => n.keyboardReachable)
    .sort((a, b) => (a.tabIndex > 0 ? a.tabIndex : Infinity) - (b.tabIndex > 0 ? b.tabIndex : Infinity));
  if (order.some(n => n.tabIndex > 0)) findings.push({
    id: "positive-tabindex", title: "Tab-order warning",
    detail: "Positive tabindex changes the resulting order: " + order.map(n => n.name || n.id).join(" → "),
    nodeIds: order.filter(n => n.tabIndex > 0).map(n => n.id), bucket: "warning",
  });
  return findings;
}

export async function audit(doc: Document): Promise<Finding[]> {
  const findings = inspectBarriers(doc);
  try {
    const result = await scanAxe(doc);
    for (const violation of result.violations) {
      const ids = violation.nodes.flatMap(n => {
        try { const id = doc.querySelector(n.target[0] as string)?.getAttribute("data-curtain-id"); return id ? [id] : []; } catch { return []; }
      });
      findings.push({ id: "axe-" + violation.id, title: violation.help, detail: violation.description,
        nodeIds: ids, bucket: violation.id === "label" ? "warning" : "cosmetic" });
    }
  } catch {
    findings.push({ id: "audit-limited", title: "Limited automated audit", detail: "The embedded document could not be scanned by axe.", nodeIds: [], bucket: "warning" });
  }
  return findings;
}

export async function selfAudit(): Promise<number> {
  return (await scanAxe(document, true)).violations.length;
}
