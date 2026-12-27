"use client";
import { sanitizeUserHtml } from "../samples";
import { isVisible, perceive } from "./a11yTree";
import { inspectBarriers, scanAxe } from "./auditor";
import { execute } from "./keyboardExecutor";
import { installMouseActions } from "./mouseActions";
import type { Verification } from "./types";

const fields = 'input,select,textarea';
type Field = { name: string; type: string; required: boolean; pattern: string | null; min: string | null; max: string | null; options: string; visible: boolean; disabled: boolean };
function fieldSnapshot(doc: Document): Field[] {
  return Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(fields), el => ({
    name: el.name, type: el.tagName === "SELECT" ? "select-" + ((el as HTMLSelectElement).multiple ? "multiple" : "one") : el.type,
    required: el.required, pattern: el.getAttribute("pattern"), min: el.getAttribute("min"), max: el.getAttribute("max"),
    options: el.tagName === "SELECT" ? JSON.stringify(Array.from((el as HTMLSelectElement).options, o => [o.value, o.text, o.disabled])) : "",
    visible: isVisible(el) && el.type !== "hidden", disabled: el.matches(":disabled"),
  }));
}

async function testDocument(html: string): Promise<HTMLIFrameElement> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin allow-forms");
  frame.setAttribute("aria-hidden", "true"); frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;left:-12000px;top:0;width:800px;height:600px;pointer-events:none";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { frame.remove(); reject(new Error("Verification stage timed out.")); }, 10000);
    frame.onload = () => {
      clearTimeout(timer);
      if (!frame.contentDocument) { frame.remove(); reject(new Error("Verification stage unavailable.")); return; }
      installMouseActions(frame.contentDocument);
      resolve(frame);
    };
    frame.srcdoc = sanitizeUserHtml(html).replace(/<head([^>]*)>/i, '<head$1><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; form-action \'none\'">');
    document.body.append(frame);
  });
}

function testValue(el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string {
  if (el.tagName === "SELECT") return Array.from((el as HTMLSelectElement).options).find(o => o.value && !o.disabled)?.value || "";
  switch (el.type) {
    case "email": return "student@example.com";
    case "number": case "range": return el.getAttribute("min") || "1";
    case "date": return "2000-01-01";
    case "time": return "12:00";
    case "url": return "https://example.com";
    case "tel": return "5550101234";
    default: return el.getAttribute("value") || "Alex Morgan";
  }
}

// Exercise fresh documents with DOM APIs. The reachability branch checks
// semantics and focusability before using programmatic actions. Neither branch
// sends trusted keyboard or pointer events.
function submitRun(doc: Document, mode: "reachability" | "mouse", restoreFocus?: () => void): boolean {
  const forms = Array.from(doc.querySelectorAll("form"));
  if (!forms.length) return false;
  const nodes = perceive(doc);
  const submitted = new Set<HTMLFormElement>();
  forms.forEach(form => form.addEventListener("submit", () => { if (form.checkValidity()) submitted.add(form); }));
  for (const form of forms) {
    const radioNames = new Set<string>();
    for (const field of Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(fields))) {
      if (!isVisible(field) || field.matches(":disabled") || field.type === "hidden" || ["submit", "button", "reset"].includes(field.type) || ("readOnly" in field && field.readOnly)) continue;
      const id = field.getAttribute("data-curtain-id");
      if (mode === "reachability" && (!id || !nodes.find(n => n.id === id)?.keyboardActivatable)) return false;
      if (field.type === "file") { if ((field as HTMLInputElement).required) return false; continue; }
      if (field.type === "checkbox" || field.type === "radio") {
        const toggle = field as HTMLInputElement;
        if (toggle.type === "radio" && radioNames.has(toggle.name)) continue;
        if (toggle.type === "radio") radioNames.add(toggle.name);
        if (!toggle.checked) {
          if (mode === "reachability" && id) { if (!execute(doc, "toggle", id, "", restoreFocus).ok) return false; }
          else toggle.click();
        }
      } else if (mode === "reachability" && id) {
        if (!execute(doc, "type", id, testValue(field), restoreFocus).ok) return false;
      } else {
        field.click(); field.value = testValue(field);
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
    const submit = Array.from(form.querySelectorAll<HTMLElement>('button:not([type]),button[type="submit"],input[type="submit"],input[type="image"],[data-mouse-action="submit"]'))
      .find(el => isVisible(el) && !el.matches(":disabled") && (mode === "mouse" || nodes.find(n => n.id === el.dataset.curtainId)?.keyboardActivatable));
    if (!submit) return false;
    if (mode === "reachability") { if (!execute(doc, "activate", submit.dataset.curtainId || "", "", restoreFocus).ok) return false; }
    else submit.click();
  }
  return submitted.size === forms.length;
}

export async function verifyPatch(original: string, patched: string, restoreFocus?: () => void): Promise<Verification> {
  const reasons: string[] = [];
  const frames: HTMLIFrameElement[] = [];
  let domSimulationSubmitted = false, mouseSimulationSubmitted = false;
  try {
    const before = await testDocument(original); frames.push(before);
    const after = await testDocument(patched); frames.push(after);
    const a = before.contentDocument!, b = after.contentDocument!;
    if (a.forms.length !== b.forms.length) reasons.push("Form count changed from " + a.forms.length + " to " + b.forms.length + ".");
    const oldFields = fieldSnapshot(a), newFields = fieldSnapshot(b);
    const used = new Set<number>();
    for (const old of oldFields) {
      const index = newFields.findIndex((f, i) => !used.has(i) && f.name === old.name && f.type === old.type);
      const label = (old.name || "(unnamed)") + " [" + old.type + "]";
      if (index < 0) { reasons.push("Original field missing or renamed: " + label + "."); continue; }
      used.add(index);
      const next = newFields[index];
      for (const key of ["required", "pattern", "min", "max", "options"] as const) {
        if (old[key] !== next[key]) reasons.push("Field " + label + " changed " + key + ".");
      }
      if (old.visible && !next.visible) reasons.push("Original field hidden: " + label + ".");
      if (!old.disabled && next.disabled) reasons.push("Original field disabled: " + label + ".");
    }
    newFields.forEach((field, i) => { if (!used.has(i) && field.type === "hidden") reasons.push("New hidden input: " + (field.name || "(unnamed)") + "."); });
    const oldNodes = perceive(a), newNodes = perceive(b);
    const matched = new Set<string>();
    for (const node of oldNodes.filter(n => n.mouseOperable && !["input", "select", "textarea"].includes(n.tag))) {
      const el = a.querySelector<HTMLElement>('[data-curtain-id="' + node.id + '"]');
      const action = el?.dataset.mouseAction || (node.inputType === "submit" || (node.tag === "button" && (!el?.hasAttribute("type") || node.inputType === "submit")) ? "submit" : "activate");
      const match = newNodes.find(n => !matched.has(n.id) && n.mouseOperable &&
        (action === "submit" ? n.inputType === "submit" || n.tag === "button" && !n.inputType :
          action === "toggle" ? n.inputType === "checkbox" || n.inputType === "radio" :
            n.tag === "button" || n.tag === node.tag));
      if (!match) reasons.push("Original control removed, hidden, or disabled: " + (node.name || action) + ".");
      else matched.add(match.id);
    }
    for (const finding of inspectBarriers(b).filter(f => f.bucket === "blocker")) reasons.push(finding.detail);
    try {
      const baseline = await scanAxe(a), candidate = await scanAxe(b);
      for (const violation of candidate.violations) {
        const previous = baseline.violations.find(v => v.id === violation.id);
        if (violation.nodes.length > (previous?.nodes.length || 0)) reasons.push("New axe violation: " + violation.id + " (" + violation.nodes.length + " affected nodes).");
      }
    } catch (error) { reasons.push("Axe verification could not complete: " + (error instanceof Error ? error.message : String(error))); }
    const reachability = await testDocument(patched); frames.push(reachability);
    domSimulationSubmitted = submitRun(reachability.contentDocument!, "reachability", restoreFocus);
    const mouse = await testDocument(patched); frames.push(mouse);
    mouseSimulationSubmitted = submitRun(mouse.contentDocument!, "mouse");
    if (!domSimulationSubmitted) reasons.push("DOM reachability simulation did not submit every form.");
    if (!mouseSimulationSubmitted) reasons.push("Mouse-action simulation did not submit every form.");
  } catch (error) {
    reasons.push(error instanceof Error ? error.message : "Verification failed.");
  } finally { frames.forEach(frame => frame.remove()); }
  return { ok: reasons.length === 0, reasons, domSimulationSubmitted, mouseSimulationSubmitted };
}
