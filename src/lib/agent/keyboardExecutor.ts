"use client";
import { isReachable } from "./a11yTree";
import type { Action } from "./types";

export type Execution = { ok: boolean; error?: string; detail: string };

// DOM-level simulation only. Focus, value assignment, click and requestSubmit
// do not generate trusted keyboard input or exercise the browser's Tab order.
// The exported Playwright test supplies actual browser keyboard input.
export function installFocusStyle(doc: Document) {
  if (doc.getElementById("curtain-focus-style")) return;
  const style = doc.createElement("style");
  style.id = "curtain-focus-style";
  style.textContent = ':focus{outline:3px solid #FACC15!important;outline-offset:3px!important;box-shadow:0 0 12px #FACC15!important}';
  doc.head.append(style);
}

export function execute(doc: Document, action: Exclude<Action, "declare_blocked">, id: string, value = "", restoreFocus?: () => void): Execution {
  try { return executeAction(doc, action, id, value); }
  finally { restoreFocus?.(); }
}

function executeAction(doc: Document, action: Exclude<Action, "declare_blocked">, id: string, value: string): Execution {
  const el = doc.querySelector<HTMLElement>('[data-curtain-id="' + id.replace(/[^a-zA-Z0-9-]/g, "") + '"]');
  if (!el || !isReachable(el)) return { ok: false, error: "KEYBOARD_UNREACHABLE", detail: "Target cannot receive keyboard focus." };
  el.focus({ preventScroll: true });
  if (doc.activeElement !== el) return { ok: false, error: "KEYBOARD_UNREACHABLE", detail: "Browser refused focus." };
  if (action === "focus") return { ok: true, detail: "Programmatic focus moved to " + id };
  if (action === "type") {
    if (!el.matches("input:not([type=checkbox]):not([type=radio]),textarea,select")) return { ok: false, detail: "Target does not accept text or a selection." };
    const field = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.dispatchEvent(new Event("change", { bubbles: true }));
    return { ok: true, detail: "Assigned a test value in " + id };
  }
  if (action === "toggle" && !el.matches('input[type="checkbox"],input[type="radio"]')) return { ok: false, detail: "Target is not a native toggle." };
  if (action === "activate" && el.matches('button[type="submit"],input[type="submit"],button:not([type])')) {
    const form = (el as HTMLButtonElement).form;
    if (form) {
      form.requestSubmit(el as HTMLButtonElement);
      return { ok: true, detail: "Requested native form submission." };
    }
  }
  el.click();
  return { ok: true, detail: action === "toggle" ? "Toggled " + id : "Activated " + id };
}
