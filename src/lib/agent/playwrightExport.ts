"use client";

// Browser keyboard input is sent through Playwright. DOM evaluation is used
// for observation and to install the submission listener, not to fill fields.
export function playwrightTest(html: string): string {
  return [
    "// Install with: npm install -D @playwright/test",
    "// Install Chromium with: npx playwright install chromium",
    "// Run with: npx playwright test curtain-a11y.spec.ts",
    'import { test, expect } from "@playwright/test";',
    "const html = " + JSON.stringify(html) + ";",
    `
test("repaired form submits using only the keyboard", async ({ page }) => {
  await page.setContent(html);
  await page.evaluate(() => {
    document.documentElement.removeAttribute("data-curtain-submitted");
    document.querySelectorAll("[autofocus]").forEach(el => el.removeAttribute("autofocus"));
    document.addEventListener("submit", event => {
      event.preventDefault();
      document.documentElement.dataset.curtainSubmitted = String(event.isTrusted);
    }, true);
  });

  for (let step = 0; step < 200; step++) {
    await page.keyboard.press("Tab");
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement | null;
      if (!el) return null;
      const select = el instanceof HTMLSelectElement ? el : null;
      return {
        tag: el.tagName.toLowerCase(), type: el.type || "", name: el.name || "",
        checked: el instanceof HTMLInputElement && el.checked,
        readOnly: (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.readOnly,
        value: "value" in el ? el.value : "",
        min: el.getAttribute("min") || "",
        option: select ? Array.from(select.options).find(o => o.value && !o.disabled)?.text || "" : "",
        inForm: !!el.closest("form"),
      };
    });
    if (!focused?.inForm || focused.readOnly) continue;
    if (focused.type === "submit" || focused.type === "image") {
      await page.keyboard.press("Enter");
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.curtainSubmitted)).toBe("true");
      return;
    }
    if (focused.type === "checkbox" || focused.type === "radio") {
      if (!focused.checked) await page.keyboard.press("Space");
    } else if (focused.tag === "select") {
      if (focused.option) {
        await page.keyboard.press("Space");
        await page.keyboard.type(focused.option);
        await page.keyboard.press("Enter");
      }
    } else if (focused.tag === "textarea" || focused.tag === "input" &&
      !["button", "reset", "hidden", "file"].includes(focused.type)) {
      const value = focused.value || (
        focused.type === "email" ? "student@example.com" :
        focused.type === "number" || focused.type === "range" ? focused.min || "1" :
        focused.type === "date" ? "2000-01-01" :
        focused.type === "time" ? "12:00" :
        focused.type === "url" ? "https://example.com" :
        focused.type === "tel" ? "5550101234" : "Alex Morgan"
      );
      if (!focused.value) await page.keyboard.type(value);
    }
  }
  throw new Error("No keyboard-reachable submit control completed the form.");
});
`,
  ].join("\n");
}
