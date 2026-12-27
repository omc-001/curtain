"use client";
import { computeAccessibleName, getRole } from "dom-accessibility-api";
import type { A11yNode } from "./types";

const native = 'input:not([type="hidden"]),select,textarea,button,a[href],summary';

export function isVisible(el: Element): boolean {
  if (el.closest("[hidden],[inert]")) return false;
  const win = el.ownerDocument.defaultView;
  for (let parent: Element | null = el; parent; parent = parent.parentElement) {
    const css = win?.getComputedStyle(parent);
    if (css?.display === "none" || css?.visibility === "hidden" || css?.visibility === "collapse") return false;
  }
  return true;
}

export function isReachable(el: Element): boolean {
  const node = el as HTMLElement;
  return node.tabIndex >= 0 && !node.matches(":disabled") && isVisible(el) &&
    node.matches(native + ',[tabindex="0"]');
}

export function hasPersistentLabel(el: Element): boolean {
  const field = el as HTMLInputElement;
  return !!(field.labels?.length || el.getAttribute("aria-label")?.trim() ||
    el.getAttribute("aria-labelledby")?.trim() || el.getAttribute("title")?.trim());
}

export function perceive(doc: Document): A11yNode[] {
  const win = doc.defaultView;
  const elements = Array.from(doc.body.querySelectorAll("*")).filter(el => {
    if (el.hasAttribute("data-curtain-internal") || !isVisible(el)) return false;
    if (el.matches(native + ",h1,h2,h3,h4,h5,h6,[role],[tabindex],[data-mouse-action]")) return true;
    // Pointer inherited from a parent does not create a second control.
    return win?.getComputedStyle(el).cursor === "pointer" &&
      (!el.parentElement || win.getComputedStyle(el.parentElement).cursor !== "pointer");
  });
  return elements.map((el, i) => {
    const id = "node-" + (i + 1);
    el.setAttribute("data-curtain-id", id);
    const input = el as HTMLInputElement;
    const tag = el.tagName.toLowerCase();
    const mouseOperable = !el.matches(":disabled") && (el.matches(native + ",[data-mouse-action]") ||
      win?.getComputedStyle(el).cursor === "pointer");
    const focusable = isReachable(el);
    const keyboardActivatable = focusable && el.matches(native);
    const name = computeAccessibleName(el).trim();
    const role = getRole(el) || (mouseOperable ? "suspected control" : tag);
    return {
      id, role, name, tag, focusable, keyboardReachable: focusable,
      mouseOperable: !!mouseOperable, keyboardActivatable, tabIndex: (el as HTMLElement).tabIndex,
      exposureLoss: el.matches("input:not([type=submit]):not([type=button]),textarea,select") && !hasPersistentLabel(el),
      inputType: input.type || "", value: typeof input.value === "string" ? input.value : "",
      checked: !!input.checked, required: !!input.required, disabled: !!input.disabled, hasLabel: !!name,
    };
  });
}

export function nodeCaption(node: A11yNode): string {
  const label = node.name || (node.role === "suspected control" ? "Unrecognized control" : "Unlabeled " + node.role);
  return label + " — " + (node.keyboardReachable ? "estimated focusable" : "estimated unreachable");
}

export function describeFocus(el: Element): string {
  const name = computeAccessibleName(el).trim() || "Unlabeled";
  const role = getRole(el) || el.tagName.toLowerCase();
  const states: string[] = [];
  if (el.matches(":disabled") || el.getAttribute("aria-disabled") === "true") states.push("disabled");
  if ((el as HTMLInputElement).required || el.getAttribute("aria-required") === "true") states.push("required");
  if (el.matches('input[type="checkbox"],input[type="radio"]')) states.push((el as HTMLInputElement).checked ? "checked" : "not checked");
  else if (el.hasAttribute("aria-checked")) states.push(el.getAttribute("aria-checked") === "true" ? "checked" : "not checked");
  for (const attr of ["aria-expanded", "aria-pressed", "aria-selected"]) {
    if (el.hasAttribute(attr)) states.push(attr.slice(5) + " " + el.getAttribute(attr));
  }
  return [name, role, ...states].join(" — ");
}
