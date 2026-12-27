import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const base = process.argv[2] || "http://localhost:3100";
const chrome = process.argv[3] || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const live = process.argv.includes("--live");
const profile = await mkdtemp(join(tmpdir(), "curtain-smoke-"));
const port = 19333;
const browser = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-first-run", ...process.argv.slice(5).filter(arg => arg === "--no-sandbox"), "--remote-debugging-port=" + port, "--user-data-dir=" + profile, "about:blank"], { windowsHide: true, stdio: "ignore" });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 30000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value; } catch { /* Page may still be loading. */ }
    await delay(200);
  }
  throw new Error("Timed out waiting for browser state.");
}
let socket;
const browserErrors = [];
const repairedDocuments = [];
try {
  await until(() => fetch("http://127.0.0.1:" + port + "/json/version").then(r => r.ok));
  const tab = await fetch("http://127.0.0.1:" + port + "/json/new?about:blank", { method: "PUT" }).then(r => r.json());
  socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const pending = new Map();
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      pending.set(key, { resolve, reject });
      socket.send(JSON.stringify({ id: key, method, params }));
    });
  }
  socket.onmessage = event => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); if (msg.error) p.reject(msg.error); else p.resolve(msg.result); }
    } else if (msg.method === "Runtime.exceptionThrown") {
      browserErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    } else if (msg.method === "Log.entryAdded" && msg.params.entry.level === "error") {
      console.log("Browser error:", msg.params.entry.text);
    } else if (msg.method === "Fetch.requestPaused") {
      void send("Fetch.fulfillRequest", { requestId: msg.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }],
        body: Buffer.from(JSON.stringify({ fallback: true })).toString("base64") });
    }
  };
  const evaluate = async expression => {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    return result.result.value;
  };
  const click = text => evaluate("Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes(" + JSON.stringify(text) + ")).click()");
  await send("Page.enable");
  await send("Page.bringToFront");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Runtime.enable");
  const speechTest = process.argv.includes("--speech-test");
  if (speechTest) {
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.speechStats = { spoken: 0, ended: 0, cancels: 0, overlap: 0, rates: [] };
      let active = false;
      Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class {
        constructor(text) { this.text = text; }
      } });
      Object.defineProperty(window, "speechSynthesis", { value: {
        speak(u) {
          if (active) window.speechStats.overlap++;
          active = true;
          window.speechStats.spoken++;
          window.speechStats.rates.push(u.rate);
          u.onstart?.();
          setTimeout(() => { active = false; window.speechStats.ended++; u.onend?.(); }, 120);
        },
        cancel() { window.speechStats.cancels++; active = false; }
      } });
    ` });
  }
  await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  if (!live) await send("Fetch.enable", { patterns: [{ urlPattern: "*/api/agent" }] });
  await send("Page.navigate", { url: base });
  await until(() => evaluate("!!document.querySelector('.self-audit') && document.querySelector('iframe')?.contentDocument?.querySelector('form')"));
  await delay(2000);
  const axeSource = await readFile("node_modules/axe-core/axe.min.js", "utf8");
  await send("Runtime.evaluate", { expression: axeSource });
  const audit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v => ({id:v.id,targets:v.nodes.map(n=>n.target)})))()");
  console.log("Studio audit:", JSON.stringify(audit));
  assert.deepEqual(audit, [], "Studio must pass the automated accessibility audit");
  await evaluate("document.querySelector('.audit-details').open = true");
  await until(() => evaluate("!!document.querySelector('.audit-details[open] .audit-scope')"));
  assert.ok((await evaluate("document.querySelector('.audit-scope').textContent")).includes("Embedded forms are excluded"));
  const scopeAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))()");
  assert.deepEqual(scopeAudit, [], "Audit scope disclosure must be accessible");
  await evaluate("document.querySelector('.audit-details').open = false");
  if (process.argv[4]) {
    const shot = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(process.argv[4], Buffer.from(shot.data, "base64"));
  }
  for (const width of [1280, 1024, 768, 390, 360]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await delay(150);
    const dimensions = await evaluate("({width: innerWidth, content: document.documentElement.scrollWidth})");
    assert.ok(dimensions.content <= dimensions.width, `Horizontal overflow at ${width}: ${JSON.stringify(dimensions)}`);
    const responsiveAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))()");
    assert.deepEqual(responsiveAudit, [], `Accessibility audit at ${width}px`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  console.log("Responsive widths and automated accessibility audits verified");
  await evaluate("document.activeElement?.blur()");
  const tabStops = [];
  for (let i = 0; i < 18; i++) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    tabStops.push(await evaluate("document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.trim()"));
  }
  for (const label of ["Run Agent", "Try it yourself", "Accessibility Tree", "Stress-test Verifier"]) {
    assert.ok(tabStops.some(stop => stop?.includes(label)), `Keyboard could not reach ${label}`);
  }
  await evaluate("document.activeElement?.blur()");
  console.log("Keyboard navigation verified");
  const bundledAxeSource = await evaluate("fetch('/vendor/axe.min.js').then(r => r.text())");
  const frameAudit = await evaluate(`(async () => {
    const doc = document.querySelector('iframe').contentDocument;
    const button = doc.createElement('button'); doc.body.append(button);
    try {
      const win = doc.defaultView;
      Function('window', 'module', 'define', ${JSON.stringify(bundledAxeSource)})(win, undefined, undefined);
      const result = await win.axe.run(doc.documentElement, {iframes:false, runOnly:['button-name']});
      return result.violations.map(v => v.id);
    } finally { button.remove(); }
  })()`);
  assert.ok(frameAudit.includes("button-name"), "Iframe audit must inspect the iframe document");
  if (process.argv.includes("--stress-only")) {
    await click("Stress-test Verifier");
    await until(() => evaluate("!!document.querySelector('.verification-result')"));
    console.log("Stress result:", await evaluate("document.querySelector('.verification-result').textContent"));
    const result = await evaluate("document.querySelector('.verification-result').textContent");
    assert.ok(result.includes("Original field missing"));
    assert.ok(!result.includes("Axe verification could not complete"));
  }
  if (!process.argv.includes("--stress-only")) {
  await evaluate("document.querySelector('iframe').contentDocument.documentElement.dataset.oldDocument = 'true'");
  await click("Try it yourself");
  await until(() => evaluate("!!document.querySelector('.try-mode iframe')?.contentDocument?.querySelector('input') && !document.querySelector('.try-mode iframe').contentDocument.documentElement.dataset.oldDocument"));
  await evaluate("(() => { const f=document.querySelector('.try-mode iframe'); f.contentDocument.addEventListener('focusin',()=>window.testFocusEvent=true); f.focus(); f.contentDocument.querySelector('input').focus(); })()");
  await until(() => evaluate("document.querySelector('.caption-text')?.textContent.includes('textbox')"));
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  const tryAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))()");
  assert.deepEqual(tryAudit, []);
  await click("Exit Try Mode");
  assert.equal(await evaluate("!!document.querySelector('.try-mode')"), false);
  console.log("Try Mode focus captions and audit verified");
  await click("Exam Registration");
  await until(() => evaluate("!!document.querySelector('iframe')?.contentDocument?.querySelector('[data-mouse-action=toggle]')"));
  await evaluate(`(() => {
    const doc = document.querySelector('iframe').contentDocument;
    doc.querySelector('input').value = 'UNI2048';
    doc.querySelector('select').selectedIndex = 1;
    doc.querySelector('button[type=submit]').click();
  })()`);
  assert.equal(await evaluate("!!document.querySelector('.receipt-panel')"), false);
  await evaluate(`(() => {
    const doc = document.querySelector('iframe').contentDocument;
    doc.querySelector('[data-mouse-action=toggle]').click();
    doc.querySelector('button[type=submit]').click();
  })()`);
  await until(() => evaluate("!!document.querySelector('.receipt-panel')"));
  console.log("Original exam mouse submission and required toggle verified");
  for (const scenario of live ? ["Scholarship Form"] : ["Scholarship Form", "Exam Registration"]) {
    await click(scenario);
    if (speechTest && scenario === "Scholarship Form") {
      await click("Speech off");
      await evaluate("Object.assign(window.speechStats, {spoken:0,ended:0,cancels:0,overlap:0,rates:[]})");
    }
    if (scenario === "Scholarship Form" && !speechTest) {
      await click("Try it yourself");
      await click("run the agent");
    } else await click("Run Agent");
    try {
      await until(() => evaluate("document.querySelector('.phase-pill')?.textContent === 'VERIFIED'"), live ? 180000 : 25000);
    } catch (error) {
      console.log("Run state:", await evaluate("document.querySelector('.phase-pill')?.textContent + ' | ' + document.querySelector('.trace-scroll')?.textContent"));
      console.log("Form state:", await evaluate("JSON.stringify(Array.from(document.querySelector('iframe').contentDocument.querySelectorAll('input,select,button')).map(e=>({tag:e.tagName,type:e.type,value:e.value,valid:e.validity?.valid,message:e.validationMessage})))"));
      throw error;
    }
    assert.equal(await evaluate("!!document.querySelector('iframe').contentDocument.querySelector('[role=status]')"), true);
    repairedDocuments.push({ scenario, html: await evaluate("document.querySelector('.live-view iframe').srcdoc") });
    assert.equal(await evaluate("!!document.querySelector('.replay-banner')"), !live);
    await until(() => evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent.includes('Tab-Stop Map'))"));
    await click("Tab-Stop Map");
    await until(() => evaluate("document.querySelectorAll('.map-stop').length > 0"));
    await click("Before");
    await until(() => evaluate("document.querySelectorAll('.map-ghost').length > 0"));
    await click("After");
    await until(() => evaluate("document.querySelectorAll('.map-stop').length > 0 && document.querySelectorAll('.map-ghost').length === 0"));
    const mapAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))()");
    assert.deepEqual(mapAudit, []);
    await click("Close");
    await evaluate(`(() => {
      const original = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        if (this.download === 'curtain-a11y.spec.ts') {
          window.exportedTest = fetch(this.href).then(r => r.text());
          HTMLAnchorElement.prototype.click = original;
        } else original.call(this);
      };
    })()`);
    await click("Download Playwright Test");
    const exported = await evaluate("window.exportedTest");
    assert.ok(exported.includes("page.keyboard.press") && exported.includes('addEventListener("submit"'));
    const exportDir = process.argv.find(arg => arg.startsWith("--export-dir="))?.slice("--export-dir=".length);
    if (exportDir && scenario === "Scholarship Form") await writeFile(join(exportDir, "curtain-a11y.spec.ts"), exported);
    if (process.argv.includes("--export-only")) break;
    if (speechTest && scenario === "Scholarship Form") {
      await until(() => evaluate("window.speechStats.spoken > 3 && window.speechStats.ended === window.speechStats.spoken && !Array.from(document.querySelectorAll('button')).some(b => b.textContent === 'Stop')"));
      const stats = await evaluate("window.speechStats");
      assert.ok(stats.spoken > 3);
      assert.equal(stats.ended, stats.spoken);
      assert.equal(stats.overlap, 0);
      assert.equal(stats.cancels, 0);
      assert.ok(stats.rates.every(rate => rate === 1.15));
      await click("Speech on");
      assert.equal(await evaluate("window.speechStats.cancels"), 1);
      console.log("Speech sequencing and explicit cancellation verified");
    }
    await click("Accessibility Tree");
    const treeAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})))()");
    console.log("Tree audit:", JSON.stringify(treeAudit));
    assert.deepEqual(treeAudit, []);
    await evaluate("document.querySelectorAll('.tree-detail').forEach(d => d.open = true)");
    const expandedAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})))()");
    assert.deepEqual(expandedAudit, []);
    await click("HTML Patch Diff");
    const diffAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)})))()");
    assert.deepEqual(diffAudit, []);
    await click("Live Stage");
    console.log(scenario + ": real submit verified in " + (live ? "live mode" : "replay mode"));
  }
  if (!live && !process.argv.includes("--export-only")) {
  await click("Paste HTML");
  assert.equal(await evaluate("document.querySelector('dialog').open"), true);
  const modalAudit = await evaluate("(async () => (await axe.run(document, {iframes:false,runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>v.id))()");
  assert.deepEqual(modalAudit, []);
  await evaluate(`(() => {
    const field = document.querySelector('#html-draft');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(field, '<form><label for="n">Name</label><input id="n" name="name" required onfocus="alert(1)"><button type="submit">Submit</button><script>alert(1)</script></form>');
    field.dispatchEvent(new Event('input', {bubbles:true}));
  })()`);
  await click("Load form");
  await until(() => evaluate("!!document.querySelector('iframe')?.contentDocument?.querySelector('input#n')"));
  assert.equal(await evaluate("!!document.querySelector('iframe').contentDocument.querySelector('script,[onfocus]')"), false);
  await click("Run Agent");
  await until(() => evaluate("document.querySelector('.phase-pill')?.textContent === 'VERIFIED'"), 20000);
  console.log("Paste dialog, sanitization, and accessible custom submission verified");
  }
  console.log("Self audit: " + await evaluate("document.querySelector('.self-audit').textContent"));
  }
  for (const { scenario, html } of repairedDocuments) {
    const url = "data:text/html;base64," + Buffer.from(html).toString("base64");
    await send("Page.navigate", { url });
    await until(() => evaluate("location.protocol === 'data:' && !!document.querySelector('form')"));
    await evaluate(`document.addEventListener("submit", event => {
      event.preventDefault();
      document.documentElement.dataset.keyboardSubmitted = String(event.isTrusted);
    }, true)`);
    const key = async (key, code, virtualKey, text) => {
      await send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode: virtualKey, ...(text ? { text } : {}) });
      await send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: virtualKey });
    };
    for (let step = 0; step < 40; step++) {
      await key("Tab", "Tab", 9);
      const field = await evaluate(`(() => {
        const el = document.activeElement;
        return { tag: el?.tagName, type: el?.type, value: el?.value, checked: el?.checked,
          selectedIndex: el?.selectedIndex, required: el?.required };
      })()`);
      if (field.type === "submit") { await key("Enter", "Enter", 13, String.fromCharCode(13)); break; }
      if (field.type === "checkbox" || field.type === "radio") {
        if (!field.checked) await key(" ", "Space", 32, " ");
      } else if (field.tag === "SELECT") {
        if (!field.value) await key("ArrowDown", "ArrowDown", 40);
      } else if ((field.tag === "INPUT" || field.tag === "TEXTAREA") && !field.value) {
        const value = field.type === "number" ? "45000" : field.type === "email" ? "student@example.com" : "Alex Morgan";
        for (const char of value) await key(char, "", 0, char);
      }
    }
    assert.equal(await evaluate("document.documentElement.dataset.keyboardSubmitted"), "true", scenario + " must submit through trusted browser keyboard input");
    console.log(scenario + ": browser keyboard submission verified");
  }
  assert.deepEqual(browserErrors, [], "Browser should not report uncaught errors");
} finally {
  socket?.close();
  browser.kill();
}
