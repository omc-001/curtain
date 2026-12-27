"use client";
import { perceive, nodeCaption } from "./a11yTree";
import { execute, installFocusStyle } from "./keyboardExecutor";
import { audit, inspectBarriers } from "./auditor";
import { replayPatch } from "./replay";
import { speakText } from "./speech";
import { installMouseActions } from "./mouseActions";
import { verifyPatch } from "./verifier";
import { sanitizeUserHtml } from "../samples";
import { GOAL, type A11yNode, type Decision, type Finding, type PatchResult, type Phase, type Trace, type Verification } from "./types";

export type RunEvent =
  | { type: "phase"; value: Phase }
  | { type: "caption"; value: string }
  | { type: "tree"; value: A11yNode[] }
  | { type: "trace"; value: Trace }
  | { type: "calls" | "attempt"; value: number }
  | { type: "findings"; value: Finding[] }
  | { type: "patch"; value: PatchResult }
  | { type: "verification"; value: Verification }
  | { type: "replay" | "verified"; value: boolean };

const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'; base-uri \'none\'">';
export function frameDocument(html: string) {
  const clean = sanitizeUserHtml(html);
  return clean.replace(/<head([^>]*)>/i, "<head$1>" + csp);
}

export function loadFrame(frame: HTMLIFrameElement, html: string, signal?: AbortSignal): Promise<Document> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Stopped")); return; }
    const cleanup = () => { clearTimeout(timer); frame.removeEventListener("load", loaded); signal?.removeEventListener("abort", aborted); };
    const loaded = () => { cleanup(); const doc = frame.contentDocument; if (doc) { installMouseActions(doc); resolve(doc); } else reject(new Error("Stage unavailable")); };
    const aborted = () => { cleanup(); reject(new Error("Stopped")); };
    const timer = setTimeout(() => { cleanup(); reject(new Error("Stage load timed out")); }, 10000);
    frame.addEventListener("load", loaded);
    signal?.addEventListener("abort", aborted, { once: true });
    frame.srcdoc = frameDocument(html);
  });
}

function pause(signal: AbortSignal, ms = 600) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Stopped")); return; }
    const abort = () => { clearTimeout(timer); reject(new Error("Stopped")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function synthetic(node: A11yNode): string {
  const name = node.name.toLowerCase();
  if (node.inputType === "email" || name.includes("email")) return "student@example.com";
  if (node.inputType === "number" || /income|amount/.test(name)) return "45000";
  if (/\bid\b|roll|number/.test(name)) return "STU1024";
  if (node.tag === "select") return "";
  return "Alex Morgan";
}

function attachProof(doc: Document, onSubmit: () => void) {
  const form = doc.querySelector("form");
  if (!form) throw new Error("No form found in the stage.");
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!form.checkValidity()) return;
    onSubmit();
  }, { once: true });
}

export async function runAgent(
  frame: HTMLIFrameElement, original: string, signal: AbortSignal, emit: (event: RunEvent) => void,
  speech?: { enabled: () => boolean; onSpeaking: (speaking: boolean) => void; restoreFocus?: () => void },
) {
  let calls = 0;
  let replay = false;
  const trace = (phase: Trace["phase"], summary: string, tool?: string, output?: string) =>
    emit({ type: "trace", value: { phase, summary, tool, output, time: new Date().toLocaleTimeString([], { hour12: false }) } });
  const caption = async (value: string) => {
    emit({ type: "caption", value });
    if (speech?.enabled()) await speakText(value, { signal, onSpeaking: speech.onSpeaking });
    if (signal.aborted) throw new Error("Stopped");
  };
  const phase = (value: Phase) => emit({ type: "phase", value });
  async function ask(mode: "act" | "patch", data: Record<string, unknown>): Promise<Decision | PatchResult | null> {
    if (replay) return null;
    if (calls >= 8) throw new Error("LLM call budget exhausted.");
    emit({ type: "calls", value: ++calls });
    const res = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, ...data }), signal });
    if (!res.ok) throw new Error("Agent API returned an error.");
    const json = await res.json();
    if (json.fallback === true) {
      replay = true;
      emit({ type: "replay", value: true });
      trace("PLAN", "Provider unavailable. Switching to deterministic local repair rules.", "offline_rules", "Offline rules enabled");
      return null;
    }
    if (!json.result) throw new Error("Agent API returned an invalid response.");
    trace("PLAN", "Model decision received from " + String(json.provider), mode === "act" ? "plan" : "generate_patch");
    return json.result as Decision | PatchResult;
  }
  let html = original;
  for (let attempt = 1; attempt <= 2; attempt++) {
    emit({ type: "attempt", value: attempt });
    phase(attempt === 1 ? "BLIND RUN" : "RE-RUN");
    if (attempt === 2) trace("RE-RUN", "Reloading the repaired form from a clean state.");
    const doc = await loadFrame(frame, html, signal);
    installFocusStyle(doc);
    let submitted = false;
    attachProof(doc, () => { submitted = true; });
    let nodes = perceive(doc);
    emit({ type: "tree", value: nodes });
    trace("PERCEIVE", "Read " + nodes.length + " DOM-derived accessibility nodes. HTML is withheld from the model.", "perceive", nodes.length + " nodes");
    await caption("Accessibility tree acquired.");
    await pause(signal);
    const decision = await ask("act", { a11yTree: nodes, goal: GOAL, history: [{ attempt, action: "perceive" }] }) as Decision | null;
    trace("PLAN", "Local traversal checks controls in DOM order. The initial model suggestion can supply a matching field value.", "traverse", "DOM simulation");
    if (decision?.speech) await caption(decision.speech);
    const observations = inspectBarriers(doc);
    if (attempt === 1) emit({ type: "findings", value: observations });
    let blocker = observations.filter(f => f.bucket === "blocker").map(f => f.detail).join(" ");
    const candidates = nodes.filter(n => n.mouseOperable || ["input", "select", "textarea", "button"].includes(n.tag));
    for (const node of candidates) {
      if (node.disabled) continue;
      const el = doc.querySelector('[data-curtain-id="' + node.id + '"]') as HTMLInputElement | null;
      const field = ["input", "select", "textarea"].includes(node.tag) && !["submit", "button", "reset"].includes(node.inputType);
      if (!node.keyboardActivatable) {
        const detail = "Mouse-operable control cannot be reached or activated: " + (node.name || node.tag) + ".";
        const refused = execute(doc, "focus", node.id, "", speech?.restoreFocus);
        trace("BLOCKED", detail, "focus(" + node.id + ")", refused.error || "KEYBOARD_UNACTIVATABLE");
        if (!blocker) blocker = detail;
        continue;
      }
      await caption(nodeCaption(node));
      const focus = execute(doc, "focus", node.id, "", speech?.restoreFocus);
      trace("ACT", "Check programmatic focus on " + (node.name || node.role) + ".", "focus(" + node.id + ")", focus.detail);
      await pause(signal);
      if (!focus.ok) { blocker = focus.detail; break; }
      let result;
      if (field && ["checkbox", "radio"].includes(node.inputType)) {
        result = node.checked ? { ok: true, detail: "Already selected." } : execute(doc, "toggle", node.id, "", speech?.restoreFocus);
        trace("ACT", "Confirm the required selection.", "toggle(" + node.id + ")", result.detail);
      } else if (field) {
        let value = decision?.action === "type" && decision.targetId === node.id && typeof decision.value === "string" ? decision.value : synthetic(node);
        if (node.tag === "select") {
          const select = el as unknown as HTMLSelectElement;
          if (!value || !Array.from(select.options).some(o => o.value === value && !o.disabled)) value = Array.from(select.options).find(o => o.value && !o.disabled)?.value || "";
        }
        result = execute(doc, "type", node.id, value, speech?.restoreFocus);
        trace("ACT", "Enter synthetic test data.", "type(" + node.id + ")", result.detail);
      } else if (node.inputType === "submit" || (node.tag === "button" && (!el?.getAttribute("type") || el?.type === "submit"))) {
        result = execute(doc, "activate", node.id, "", speech?.restoreFocus);
        trace("ACT", "Activate the native submit control.", "activate(" + node.id + ")", result.detail);
      } else {
        continue;
      }
      if (!result.ok) { blocker = result.detail; break; }
      nodes = perceive(doc);
      emit({ type: "tree", value: nodes });
      await pause(signal);
      if (submitted) break;
    }
    if (submitted) {
      phase("VERIFIED");
      await caption("Application submitted successfully.");
      emit({ type: "verified", value: true });
      trace("VERIFIED", "DOM submit event received after simulated interaction and browser validation.", "submit", "Submission event confirmed");
      return;
    }
    if (!blocker) blocker = "No reachable submit control produced a valid submit event.";
    phase("BLOCKED");
    trace("BLOCKED", blocker, "activate", "Submission not verified");
    if (attempt === 2) throw new Error("Re-run remains blocked: " + blocker);
    phase("DIAGNOSING");
    await caption("Diagnosing accessibility blockers.");
    await pause(signal);
    const findings = await audit(doc);
    emit({ type: "findings", value: findings });
    trace("DIAGNOSE", "Accessibility audit completed.", "axe_audit", findings.filter(f => f.bucket === "blocker").length + " blocker findings");
    phase("PATCHING");
    await caption("Repairing keyboard controls.");
    await pause(signal);
    let rejections: string[] = [];
    let accepted = false;
    for (let repairAttempt = 1; repairAttempt <= 3; repairAttempt++) {
      if (signal.aborted) throw new Error("Stopped");
      const modelPatch = await ask("patch", { currentHtml: original, blockerReason: blocker + (rejections.length ? "\nVerifier rejection reasons:\n" + rejections.join("\n") : ""), auditReport: findings }) as PatchResult | null;
      const patch = modelPatch || replayPatch(original, findings);
      patch.patchedHtml = sanitizeUserHtml(patch.patchedHtml);
      const verification = await verifyPatch(original, patch.patchedHtml, speech?.restoreFocus);
      speech?.restoreFocus?.();
      emit({ type: "verification", value: verification });
      trace(verification.ok ? "PATCH" : "BLOCKED", "Repair attempt " + repairAttempt + (verification.ok ? " passed verification." : " rejected."), "verify_patch", verification.reasons.join("; ") || "All checks passed");
      if (!verification.ok) { rejections = verification.reasons; continue; }
      html = patch.patchedHtml;
      emit({ type: "patch", value: patch });
      trace("PATCH", patch.explanation || "Applied accessibility repair.", "apply_patch", "Verified HTML loaded");
      accepted = true;
      break;
    }
    if (!accepted) throw new Error("Patch rejected after 3 attempts: " + rejections.join(" "));
    await pause(signal);
  }
}
