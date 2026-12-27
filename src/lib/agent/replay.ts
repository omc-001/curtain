"use client";
import { sanitizeUserHtml } from "../samples";
import type { Finding, PatchResult } from "./types";

// Offline repairs use semantics and declared mouse behavior.
export function replayPatch(html: string, findings: Finding[]): PatchResult {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let index = 0;
  doc.querySelectorAll('[data-mouse-action="submit"]').forEach(el => {
    const button = doc.createElement("button");
    button.type = "submit"; button.className = el.className; button.textContent = el.textContent;
    if (el.id) button.id = el.id;
    el.replaceWith(button);
  });
  doc.querySelectorAll('[data-mouse-action="toggle"]').forEach(el => {
    const label = doc.createElement("label");
    const input = doc.createElement("input");
    const sibling = el.nextElementSibling;
    const labelText = el.getAttribute("aria-label") || el.textContent?.trim() || sibling?.textContent?.trim() || "Confirm";
    input.type = "checkbox"; input.name = el.getAttribute("name") || labelText.toLowerCase().replace(/[^a-z0-9]+/g, "_");
    input.required = el.getAttribute("data-mouse-required") === "true";
    label.append(input, " " + labelText);
    if (!el.textContent?.trim() && sibling?.tagName === "SPAN" && !sibling.querySelector("input,button,select,textarea")) sibling.remove();
    el.replaceWith(label);
  });
  doc.querySelectorAll('[data-mouse-action="activate"]').forEach(el => {
    const button = doc.createElement("button");
    button.type = "button"; button.textContent = el.textContent || el.getAttribute("aria-label") || "Activate";
    if (el.id) button.id = el.id;
    el.replaceWith(button);
  });
  doc.querySelectorAll("input:not([type=hidden]),select,textarea").forEach(el => {
    const field = el as HTMLInputElement;
    if (["submit", "button"].includes(field.type) || field.labels?.length || field.getAttribute("aria-label") || field.getAttribute("aria-labelledby")) return;
    const label = doc.createElement("label");
    const id = field.id || "curtain-field-" + (++index);
    field.id = id; label.htmlFor = id;
    label.textContent = field.placeholder || field.getAttribute("title") || "Field " + index;
    field.before(label);
  });
  doc.querySelectorAll('[tabindex="-1"]').forEach(el => el.removeAttribute("tabindex"));
  doc.querySelectorAll("[data-curtain-id]").forEach(el => el.removeAttribute("data-curtain-id"));
  return { explanation: "Restored native controls and persistent labels.", fixedBlockers: findings.filter(f => f.bucket === "blocker").map(f => f.title), patchedHtml: sanitizeUserHtml(doc.documentElement.outerHTML) };
}
