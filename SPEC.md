# CURTAIN — Master Build Specification (AI Agent Hackathon 2026)

## 1. Product Vision
**Curtain** is an autonomous accessibility-testing and self-healing AI agent. It blacks out the screen ("drops the curtain"), attempts to complete a web form strictly by "ear" (Accessibility Tree + keyboard-only navigation), detects where a blind user gets trapped, diagnoses the blocker with `axe-core`, writes a minimal HTML patch, applies it, re-runs from scratch, and proves the fix by triggering the real form `submit` event.

## 2. Visual Design System (Target: Best UI/UX Prize)
- **Typography:** Load `Atkinson Hyperlegible` (headings & UI, designed for low-vision readers) and `JetBrains Mono` (code, diffs, A11y tree, telemetry) via `next/font/google`.
- **Color Palette (High-Contrast Theater Aesthetic):**
  - Background: `#09090B` (Stage Black)
  - Surface / Cards: `#121216` with `#27272A` borders
  - Primary Text: `#F5F2EB` (Warm Off-White)
  - Curtain Accent: `#B91C1C` (Theater Crimson)
  - Focus Ring / Active Agent Highlight: `#FACC15` (High-Contrast Yellow, 3px solid)
  - Verified / Success: `#10B981` (Emerald)
- **Self-Accessibility Rule:** Curtain's own UI must have proper semantic landmarks, ARIA labels, keyboard navigation, and contrast ratios so it passes `axe-core` cleanly.

## 3. Layout & Interactive "Wow" Features
Use a **Split-Stage Layout** (`grid-cols-1 lg:grid-cols-12`, full viewport height with clean top bar):
- **Top Control Bar:**
  - Logo: **CURTAIN** with a subtle crimson stage-curtain icon + live status pill (`IDLE` | `BLIND RUN` | `BLOCKED` | `PATCHING` | `VERIFIED`).
  - **Scenario Selector Tabs:**
    1. `Scholarship Form` (Pre-loaded Sample 1 — 1-click demo)
    2. `Exam Registration` (Pre-loaded Sample 2 — 1-click demo)
    3. `Paste HTML` (Modal/drawer where user pastes any HTML form; strip all `<script>` tags and `on*` inline handlers before rendering).
  - **Primary Controls:**
    - `Run Agent` button (starts the autonomous loop).
    - `Drop the Curtain` toggle (ON by default during runs): smoothly lowers an animated matte-black/crimson-trimmed curtain overlay over the left iframe. While down, display:
      - Large live **Screen Reader Caption** bar showing exactly what the agent "hears" (e.g., `"Edit text, unlabeled — Focusable"`).
      - **Web Speech API (`window.speechSynthesis`)** toggle (with Mute/Unmute button) that speaks what the agent hears in real time.
      - When the agent verifies the fix and submits the form, **the curtain automatically rises** with a smooth transition to reveal the submitted form state ("Application Submitted").

- **Left Stage (7 columns) — The Target Form:**
  - Sandboxed `<iframe ref={iframeRef} />` rendering the target form HTML.
  - Overlay with the Curtain animation + live captions + subtle audio waveform indicator when speaking.
  - Bottom bar under the stage: **Before / After Diff Viewer** (tabbed: `Live Form` | `HTML Patch Diff` | `Accessibility Tree`). Include a `Copy Patch` button and a `Download Fixed HTML` button.

- **Right Stage (5 columns) — Agent Brain & Telemetry:**
  - Live vertical timeline of agent steps, auto-scrolling, with color-coded phase badges:
    - `PERCEIVE` (A11y tree snapshot count)
    - `PLAN` (Model's reasoning in 1 concise sentence)
    - `ACT` (Keyboard action: `focus`, `type`, `activate`)
    - `BLOCKED` (Tool refusal reason, e.g., `KEYBOARD_UNREACHABLE: <div> submit button has no tabindex or role`)
    - `DIAGNOSE` (`axe-core` violations found, ranked: **Task Blockers** above **Cosmetic Issues**)
    - `PATCH` (Minimal HTML fix generated)
    - `RE-RUN` (Re-testing from scratch after patch)
    - `VERIFIED` (Real DOM `submit` event captured with form payload)

## 4. Real Agentic Architecture (Zero Fakes)
Build the agent loop in `src/lib/agent/`:
1. **`a11yTree.ts` (Perceive):**
   - Inspects `iframe.contentDocument`.
   - Uses `computeAccessibleName` from `dom-accessibility-api` + semantic role mapping.
   - Extracts ONLY accessible nodes (`id`, `role`, `name`, `tag`, `focusable`, `value`, `required`, `disabled`).
   - **Strict Rule:** During the blind attempt phase, the LLM NEVER receives raw HTML or screenshots—only this A11y tree JSON.
2. **`keyboardExecutor.ts` (Act):**
   - Executes actions requested by the LLM: `focus(nodeId)`, `type(nodeId, text)`, `activate(nodeId)`.
   - **Strict Enforcement:** If the target element is not natively focusable and lacks `tabindex="0"`, `focus`/`activate` MUST fail and return `{ ok: false, error: "KEYBOARD_UNREACHABLE" }`. If an input has no accessible name, flag it clearly in the observation.
   - Highlights the focused element inside the iframe with a thick `#FACC15` yellow outline so if the user lifts the curtain mid-run, they see the exact keyboard focus.
3. **`auditor.ts` (Diagnose):**
   - Runs `axe-core` directly on `iframe.contentDocument`.
   - Separates **Task Blockers** (missing labels, unreachable controls, focus traps) from **Cosmetic Issues** (color contrast, minor landmark issues).
4. **`/api/agent/route.ts` (LLM Brain with Fallback):**
   - Supports two modes: `mode: "act"` (takes A11y tree + goal + history → returns next JSON action `{ thought, speech, action, targetId, value, status }`) and `mode: "patch"` (takes current HTML + blocker reason + `axe-core` report → returns `{ explanation, patchedHtml }`).
   - **Primary LLM:** `@google/genai` using `gemini-2.5-flash-lite` (structured JSON output).
   - **Fallback LLM:** `groq-sdk` using `llama-3.3-70b-versatile` if Gemini fails or rate-limits.
   - **Safety Cap:** Max 8 model calls per full run. If both APIs fail (e.g., missing keys), return a clear `{ fallback: true }` flag so the UI can offer a clearly labeled **"Demo Replay Mode"** without crashing.
5. **Verification:**
   - Attach a real `submit` event listener inside the iframe.
   - A run is ONLY marked `VERIFIED` when the agent's keyboard actions trigger the actual `submit` event and all required fields have values.

## 5. Pre-Loaded Sample Forms (`src/lib/samples.ts`)
1. **National Scholarship Portal Form (`scholarship`):**
   - Realistic clean form (Full Name, Aadhaar/Student ID, Annual Income, Course, Submit).
   - **Planted Traps:**
     - Name & Income inputs use placeholder-only (no `<label>` or `aria-label`).
     - The "Submit Application" button is a styled `<div class="btn-submit">` with no `role="button"`, no `tabindex`, and not a `<button type="submit">`.
2. **College Exam Registration (`exam`):**
   - Realistic form (Roll Number, Semester, Subject Checkbox, Agree to Rules, Register).
   - **Planted Traps:**
     - Unlabeled custom checkbox (`<span>` instead of `<input type="checkbox">`).
     - A submit button with `tabindex="-1"` making it unreachable by keyboard.

## 6. Deliverables & Quality
- Clean, modular TypeScript files under `src/app/`, `src/components/`, and `src/lib/`.
- Include a polished `README.md` explaining the overlooked problem, agent architecture diagram (Mermaid), tech stack, and local setup.
- Verify `npm run build` succeeds cleanly.
