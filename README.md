# CURTAIN

An autonomous accessibility-testing studio for keyboard navigation and form repair.

## Problem statement

Forms can look complete while leaving keyboard and screen-reader users unable to finish. Curtain inspects DOM accessibility semantics, simulates interaction with reachable controls, proposes a repair, and checks for a local form submission.

## How Curtain works

```mermaid
flowchart LR
  A[Sandboxed form] --> B[Accessibility tree]
  B --> I[Initial AI suggestion]
  I --> C[Deterministic DOM traversal]
  C -->|Blocked| D[axe-core and DOM audit]
  D --> E[Gemini or Groq repair]
  E --> F[Sanitize and reload]
  F --> G[DOM reachability and mouse-action simulations]
  G --> J[Reload and repeat traversal]
  J --> H[Real submit event]
  C -->|Already accessible| H
```

## Key features

- Two intentionally inaccessible student forms and a sanitized HTML paste mode.
- A sandboxed stage, animated curtain, live captions and optional browser speech.
- DOM focusability checks, accessibility representation inspection, and automated auditing.
- Gemini primary and Groq secondary providers, with clearly marked offline rules when they are unavailable.
- Patch diff, fixed HTML download, execution trace, and real DOM submission proof.
- An automated axe scan of the visible studio document using WCAG 2 A/AA and 2.1 A/AA tags, excluding embedded forms.
- Semantic and mouse-behavior barrier detection, exposure and tab-order warnings.
- Deterministic patch verification with fresh DOM reachability and mouse-action simulations, plus a stress test.
- **Try it yourself** lets visitors navigate the original form with their own keyboard while the curtain captions focused controls.
- The verified **Tab-Stop Map** compares before and after focus order, including red ghost boxes for skipped controls.
- **Download Playwright Test** exports a keyboard-only regression test for the verified HTML.

## Tech stack

Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, axe-core, dom-accessibility-api, diff, Lucide, Google Gen AI SDK and Groq SDK. Atkinson Hyperlegible and JetBrains Mono are self-hosted with next/font/local so production builds work without Google Fonts access. Their licenses are in src/app/fonts.

## Local setup

1. Install Node.js 20.9 or newer and run `npm install` from the project directory.
2. Optionally create `.env.local` with `GEMINI_API_KEY` and `GROQ_API_KEY` set to your own provider keys. Keep this file private and out of version control.
3. Run `npm run dev` and open http://localhost:3000.
4. Select a scenario and choose **Run Agent**. Inspect the stage, trace, tree, and patch after verification.

Optional server-side overrides are `CURTAIN_NAV_MODEL` and `CURTAIN_REPAIR_MODEL` for Gemini, and `CURTAIN_GROQ_MODEL` for Groq. Available models are discovered automatically when preferred models fail. The in-memory IP limit is 30 requests per minute per server instance. Configure a trusted proxy to overwrite forwarding headers in production.

The bundled `public/vendor/axe.min.js` is the licensed axe-core distribution used to audit each sandbox document in its own window. Refresh it from `node_modules/axe-core/axe.min.js` after upgrading axe-core. The document audit initializes the bundled engine in the parent realm and requires a CSP that permits dynamic function construction.

For production verification, run `npx tsc --noEmit` and `npm run build`, then `npm start` to serve the build.

## Honest scope and simulation

Curtain operates on a local, script-disabled sandboxed document. Its compact tree is derived from DOM accessibility semantics and approximates the platform accessibility tree. The studio axe scan covers the visible parent document with WCAG 2 A/AA and 2.1 A/AA rule tags. It excludes iframes and does not establish WCAG conformance. Stage audits run separately.

During each attempt, the model receives the projected tree, goal and compact history. The initial suggestion can supply a value for a matching field; local code determines traversal order and actions. HTML and audit findings are sent to the provider during repair. Provider failures trigger labeled offline rules. These rules use declared mouse actions and native semantics and may not repair arbitrary pasted forms. Rejected patches receive exact verifier reasons for up to three repair attempts.

The in-app executor and verifier use programmatic focus, value assignment, synthetic input/change events, clicks and form submission APIs. These operations do not send trusted keyboard or pointer events and cannot prove actual browser Tab order. The tab-stop map is also a DOM-based estimate. The downloadable Playwright test sends browser keyboard input and checks for a submit event. Run it in a browser to validate keyboard behavior for the repaired form.

Submission proof in the studio confirms that the local form emitted a submit event after browser validation. No application is sent to an institution. External resources, scripts and event handlers are removed from pasted HTML. Complex forms and custom widgets may require manual repair. Review generated patches and test with assistive technology before deploying them.
