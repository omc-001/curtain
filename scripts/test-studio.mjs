import { spawn } from "node:child_process";
const probe = process.argv[2] === "--probe";
const live = process.argv.includes("--live");
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", "3101"], { stdio: probe || live ? ["ignore", "ignore", "inherit"] : "ignore", windowsHide: true });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try { ready = (await fetch("http://127.0.0.1:3101")).ok; } catch { /* Wait for startup. */ }
    if (ready) break;
    await delay(500);
  }
  if (!ready) throw new Error("Production server did not start.");
  const args = probe ? ["scripts/probe-agent.mjs", "http://127.0.0.1:3101"] : ["scripts/smoke.mjs", "http://127.0.0.1:3101", ...process.argv.slice(2)];
  const test = spawn(process.execPath, args, { stdio: "inherit", windowsHide: true });
  const code = await new Promise(resolve => test.on("exit", resolve));
  if (code !== 0) process.exitCode = 1;
} finally {
  server.kill();
}
