const base = process.argv[2] || "http://127.0.0.1:3101";
const response = await fetch(base + "/api/agent", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    mode: "act",
    a11yTree: [{ id: "node-1", role: "textbox", name: "Student name", tag: "input", focusable: true, keyboardReachable: true, inputType: "text", value: "", checked: false, required: true, disabled: false, hasLabel: true }],
    goal: "Complete the form using synthetic student data.",
    history: [],
  }),
  signal: AbortSignal.timeout(90000),
});
const result = await response.json();
console.log("Agent probe:", JSON.stringify({ status: response.status, provider: result.provider || null, fallback: !!result.fallback }));
if (!response.ok || result.fallback) process.exitCode = 1;
