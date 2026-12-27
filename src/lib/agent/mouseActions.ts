"use client";
import type { Receipt } from "./types";

export function installMouseActions(doc: Document) {
  if (doc.documentElement.hasAttribute("data-curtain-mouse-installed")) return;
  doc.documentElement.setAttribute("data-curtain-mouse-installed", "");
  doc.querySelectorAll<HTMLElement>("[data-mouse-action]").forEach(el => {
    const action = el.dataset.mouseAction;
    if (el.matches("input,select,textarea,button,a[href]")) return;
    el.addEventListener("click", event => {
      event.preventDefault();
      if (action === "toggle") {
        el.dataset.mouseChecked = String(el.dataset.mouseChecked !== "true");
      } else if (action === "submit") {
        el.closest("form")?.requestSubmit();
      } else if (action === "activate") {
        // Original inline code is never executed. Expose the simulated activation.
        el.dispatchEvent(new CustomEvent("curtain:activate", { bubbles: true }));
      }
    });
  });
  doc.querySelectorAll("form").forEach(form => {
    form.addEventListener("submit", event => {
      const required = form.querySelector('[data-mouse-action="toggle"][data-mouse-required="true"]:not([data-mouse-checked="true"])');
      if (required) {
        event.preventDefault();
        event.stopImmediatePropagation();
        let message = form.querySelector<HTMLElement>("[data-curtain-mouse-message]");
        if (!message) {
          message = doc.createElement("p");
          message.setAttribute("data-curtain-internal", "");
          message.setAttribute("data-curtain-mouse-message", "");
          message.setAttribute("role", "status");
          form.append(message);
        }
        message.textContent = "Confirm the required selection before submitting.";
        return;
      }
      event.preventDefault();
      if (!form.checkValidity()) return;
      form.querySelector("[data-curtain-mouse-message]")?.remove();
      const receipt: Receipt = { time: new Date().toLocaleTimeString(), fields: Array.from(new FormData(form).entries(), ([key, value]) => [key, String(value)]) };
      doc.querySelector("[data-curtain-receipt]")?.remove();
      const banner = doc.createElement("div");
      banner.setAttribute("data-curtain-internal", "");
      banner.setAttribute("data-curtain-receipt", "");
      banner.setAttribute("role", "status");
      banner.style.cssText = "margin:20px 0;padding:16px;border:1px solid #059669;border-radius:8px;background:#ecfdf5;color:#065f46;font:15px Arial,sans-serif";
      banner.textContent = "✓ Application Submitted Successfully";
      form.after(banner);
      doc.dispatchEvent(new CustomEvent<Receipt>("curtain:submitted", { detail: receipt }));
    }, true);
  });
}
