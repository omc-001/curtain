"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Check, CheckCircle2, ChevronDown, CircleDot, Clipboard, Code2, Download, FileCode2, FileText, Focus, Layers3, ListTree, Play, RotateCcw, ScanLine, ShieldCheck, Square, Terminal, Volume2, VolumeX, WandSparkles, X, Zap, Keyboard, ListOrdered, FileDown, BookOpen, ClipboardList, PanelTop, Radio, FileDiff, SlidersHorizontal, ArrowRight, CircleCheck, AudioLines } from "lucide-react";
import { createTwoFilesPatch, diffLines } from "diff";
import { samples, sanitizeUserHtml, type Scenario } from "@/lib/samples";
import { loadFrame, runAgent, type RunEvent } from "@/lib/agent/orchestrator";
import { selfAudit } from "@/lib/agent/auditor";
import { cancelSpeech, speakText } from "@/lib/agent/speech";
import { describeFocus } from "@/lib/agent/a11yTree";
import { getTabMarks, type MapMark } from "@/lib/agent/tabStops";
import { playwrightTest } from "@/lib/agent/playwrightExport";
import { verifyPatch } from "@/lib/agent/verifier";
import type { A11yNode, Finding, PatchResult, Phase, Receipt, Trace, TracePhase, Verification } from "@/lib/agent/types";
import { CurtainMark, StageCurtain } from "./StageCurtain";
import { TabStopMap, type MapVersion } from "./TabStopMap";

type View = "stage" | "diff" | "tree";
const initialCaption = "Ready for a blind run";
const steps: { phase: TracePhase; title: string; description: string; icon: typeof ScanLine }[] = [
  { phase: "PERCEIVE", title: "Perceive the form", description: "Read the accessibility tree", icon: ScanLine },
  { phase: "ACT", title: "Simulate navigation", description: "Check focus and exercise controls via DOM", icon: Focus },
  { phase: "DIAGNOSE", title: "Diagnose blockers", description: "Audit accessibility failures", icon: Activity },
  { phase: "PATCH", title: "Repair and verify", description: "Apply a fix and prove submission", icon: ShieldCheck },
];
const phaseIcons: Record<TracePhase, typeof ScanLine> = {
  PERCEIVE: ScanLine, PLAN: WandSparkles, ACT: Focus, BLOCKED: Square, DIAGNOSE: Activity,
  PATCH: WandSparkles, "RE-RUN": RotateCcw, VERIFIED: CheckCircle2,
};

export default function CurtainStudio() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const traceRef = useRef<HTMLDivElement>(null);
  const runButtonRef = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  const speechEnabled = useRef(false);
  const tryModeRef = useRef(false);
  const trySpeechVersion = useRef(0);
  const trySpeechQueue = useRef<Promise<void>>(Promise.resolve());
  const tryButtonRef = useRef<HTMLButtonElement>(null);
  const mapButtonRef = useRef<HTMLButtonElement>(null);
  const activeRun = useRef(0);
  const [scenario, setScenario] = useState<Scenario>("scholarship");
  const [custom, setCustom] = useState("");
  const [draft, setDraft] = useState("");
  const [modalError, setModalError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [view, setView] = useState<View>("stage");
  const [phase, setPhase] = useState<Phase>("IDLE");
  const [caption, setCaption] = useState(initialCaption);
  const [dropped, setDropped] = useState(true);
  const [tryMode, setTryMode] = useState(false);
  const [mapEnabled, setMapEnabled] = useState(false);
  const [mapVersion, setMapVersion] = useState<MapVersion>("after");
  const [marks, setMarks] = useState<MapMark[]>([]);
  const [speech, setSpeech] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [running, setRunning] = useState(false);
  const [calls, setCalls] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [tree, setTree] = useState<A11yNode[]>([]);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [trace, setTrace] = useState<Trace[]>([]);
  const [patch, setPatch] = useState<PatchResult | null>(null);
  const [replay, setReplay] = useState(false);
  const [verified, setVerified] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [stressing, setStressing] = useState(false);
  const [auditCount, setAuditCount] = useState<number | "unavailable" | null>(null);
  const [auditOpen, setAuditOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const html = scenario === "custom" ? custom : samples[scenario];
  const blockers = findings.filter(f => f.bucket === "blocker").length;
  const workflowStep = phase === "VERIFIED" ? 4 : phase === "RE-RUN" ? 3 : phase === "PATCHING" ? 2 :
    phase === "DIAGNOSING" || phase === "BLOCKED" ? 1 : phase === "BLIND RUN" ? 0 : -1;

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const bound = new WeakSet<Document>();
    const bindDocument = () => {
      const doc = frame.contentDocument;
      if (!doc || bound.has(doc)) return;
      bound.add(doc);
      doc.addEventListener("curtain:submitted", event => {
        setReceipt((event as CustomEvent<Receipt>).detail);
        if (!tryModeRef.current) setDropped(false);
      });
      const focused = (event: Event) => {
        if (!tryModeRef.current || !event.target || (event.target as Node).nodeType !== 1) return;
        const description = describeFocus(event.target as Element);
        setCaption(description);
        const version = ++trySpeechVersion.current;
        if (!speechEnabled.current) return;
        trySpeechQueue.current = trySpeechQueue.current.then(async () => {
          if (version !== trySpeechVersion.current || !tryModeRef.current || !speechEnabled.current) return;
          await speakText(description, { onSpeaking: setSpeaking });
        });
      };
      doc.addEventListener("focusin", focused);
      doc.addEventListener("change", event => { if (doc.activeElement === event.target) focused(event); });
    };
    frame.addEventListener("load", bindDocument);
    bindDocument();
    return () => frame.removeEventListener("load", bindDocument);
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const abort = new AbortController();
    void loadFrame(frame, html, abort.signal).catch(() => {});
    return () => abort.abort();
  }, [html]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setAuditCount(null);
      void selfAudit().then(count => { if (active) setAuditCount(count); })
        .catch(() => { if (active) setAuditCount("unavailable"); });
    }, 900);
    return () => { active = false; clearTimeout(timer); };
  }, [phase, view, running, replay, dropped, speech, modalOpen, trace.length, tryMode, mapEnabled, mapVersion, marks.length, auditOpen]);

  useEffect(() => {
    if (traceRef.current && trace.length) traceRef.current.scrollTop = traceRef.current.scrollHeight;
  }, [trace]);

  useEffect(() => {
    if (!mapEnabled || view !== "stage") return;
    const frame = frameRef.current;
    if (!frame) return;
    let doc: Document | null = null;
    const update = () => {
      if (!doc?.defaultView || doc !== frame.contentDocument) return;
      setMarks(getTabMarks(doc));
    };
    const detach = () => { doc?.removeEventListener("scroll", update, true); };
    const attach = () => {
      detach(); doc = frame.contentDocument;
      doc?.addEventListener("scroll", update, true); update();
    };
    attach();
    frame.addEventListener("load", attach);
    window.addEventListener("resize", update);
    const observer = new ResizeObserver(update);
    observer.observe(frame);
    return () => { detach(); observer.disconnect(); frame.removeEventListener("load", attach); window.removeEventListener("resize", update); };
  }, [mapEnabled, mapVersion, view]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const resetState = useCallback(() => {
    activeRun.current++;
    controller.current?.abort();
    controller.current = null;
    setRunning(false); setPhase("IDLE"); setCaption(initialCaption); setDropped(true);
    tryModeRef.current = false; trySpeechVersion.current++;
    setTryMode(false); setMapEnabled(false); setMapVersion("after"); setMarks([]);
    setCalls(0); setAttempt(0); setTree([]); setFindings([]); setTrace([]); setPatch(null);
    setReplay(false); setVerified(false); setVerification(null); setReceipt(null); setView("stage"); setNotice("");
  }, []);

  function enterTry() {
    if (running) return;
    tryModeRef.current = true;
    setTryMode(true); setDropped(true); setMapEnabled(false); setView("stage");
    setCaption("Tab into the form to explore its controls.");
    if (frameRef.current) void loadFrame(frameRef.current, html).catch(() => setNotice("Could not load the form."));
  }
  function exitTry(restore = true) {
    tryModeRef.current = false; trySpeechVersion.current++;
    setTryMode(false); setDropped(true); setCaption(initialCaption);
    if (restore && frameRef.current) {
      void loadFrame(frameRef.current, verified && patch ? patch.patchedHtml : html).catch(() => setNotice("Could not restore the stage."));
      tryButtonRef.current?.focus({ preventScroll: true });
    }
  }
  function changeMap(version: MapVersion) {
    setMapVersion(version); setMarks([]);
    if (frameRef.current) void loadFrame(frameRef.current, version === "after" && patch ? patch.patchedHtml : html)
      .catch(() => setNotice("Could not load the tab-stop map."));
  }
  function toggleMap() {
    if (mapEnabled) {
      setMapEnabled(false); setMarks([]);
      if (mapVersion === "before" && frameRef.current) void loadFrame(frameRef.current, patch?.patchedHtml || html).catch(() => {});
      mapButtonRef.current?.focus({ preventScroll: true });
    } else {
      setDropped(false); setView("stage"); setMapEnabled(true); changeMap("after");
    }
  }

  function reset() {
    cancelSpeech();
    resetState();
    if (frameRef.current) void loadFrame(frameRef.current, html).catch(() => setNotice("Could not reload the stage."));
  }
  function selectScenario(next: Scenario) {
    if (next === "custom") {
      setDraft(custom); setModalError(""); dialogRef.current?.showModal(); setModalOpen(true); return;
    }
    cancelSpeech();
    resetState();
    if (next === scenario && frameRef.current) void loadFrame(frameRef.current, samples[next]).catch(() => {});
    setScenario(next);
  }
  function acceptCustom() {
    if (!/<form[\s>]/i.test(draft) || draft.length > 100000) {
      setModalError("Paste an HTML form under 100,000 characters."); return;
    }
    const clean = sanitizeUserHtml(draft);
    cancelSpeech();
    resetState(); setCustom(clean); setScenario("custom"); dialogRef.current?.close();
    if (scenario === "custom" && frameRef.current) void loadFrame(frameRef.current, clean).catch(() => {});
  }
  function receive(event: RunEvent) {
    switch (event.type) {
      case "phase": setPhase(event.value); break;
      case "caption": setCaption(event.value); break;
      case "tree": setTree(event.value); break;
      case "trace": setTrace(prev => [...prev, event.value]); break;
      case "calls": setCalls(event.value); break;
      case "attempt": setAttempt(event.value); break;
      case "findings": setFindings(event.value); break;
      case "patch": setPatch(event.value); break;
      case "verification": setVerification(event.value); break;
      case "replay": setReplay(event.value); break;
      case "verified": setVerified(event.value); setDropped(false); break;
    }
  }
  async function run() {
    if (running) {
      activeRun.current++; controller.current?.abort(); cancelSpeech(); setSpeaking(false); setRunning(false); setPhase("IDLE");
      setCaption("Run stopped"); setNotice("Agent stopped."); return;
    }
    const frame = frameRef.current;
    if (!frame) return;
    if (tryModeRef.current) { exitTry(false); runButtonRef.current?.focus({ preventScroll: true }); }
    resetState();
    const id = ++activeRun.current;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true); setPhase("BLIND RUN"); setCaption("Acquiring accessibility tree…");
    try {
      await trySpeechQueue.current;
      if (abort.signal.aborted) return;
      await runAgent(frame, html, abort.signal, event => { if (activeRun.current === id) receive(event); }, {
        enabled: () => speechEnabled.current,
        onSpeaking: value => { if (activeRun.current === id) setSpeaking(value); },
        restoreFocus: () => { if (activeRun.current === id) runButtonRef.current?.focus({ preventScroll: true }); },
      });
    } catch (error) {
      if (activeRun.current === id && !abort.signal.aborted) {
        const message = error instanceof Error ? error.message : "Agent could not complete the run.";
        setPhase("BLOCKED"); setCaption(message); setNotice(message);
        setTrace(prev => [...prev, { phase: "BLOCKED", time: new Date().toLocaleTimeString(), summary: message }]);
      }
    } finally {
      if (activeRun.current === id) { setRunning(false); controller.current = null; }
    }
  }
  async function stressVerifier() {
    const id = activeRun.current;
    setStressing(true);
    try {
      const bad = new DOMParser().parseFromString(html, "text/html");
      bad.querySelectorAll("input,select,textarea,button,[data-mouse-action]").forEach(el => el.remove());
      const result = await verifyPatch(html, bad.documentElement.outerHTML, () => runButtonRef.current?.focus({ preventScroll: true }));
      if (id === activeRun.current) setVerification(result);
    } finally {
      setStressing(false);
      runButtonRef.current?.focus({ preventScroll: true });
    }
  }
  const diff = useMemo(() => {
    if (!patch) return [];
    let oldLine = 1, newLine = 1;
    return diffLines(html, patch.patchedHtml).flatMap(part => {
      const lines = part.value.replace(/\n$/, "").split("\n");
      return lines.map(line => ({
        line, kind: part.added ? "add" : part.removed ? "remove" : "same",
        old: part.added ? "" : oldLine++, next: part.removed ? "" : newLine++,
      }));
    });
  }, [html, patch]);
  async function copyPatch() {
    if (!patch) return;
    try { await navigator.clipboard.writeText(createTwoFilesPatch("original.html", "fixed.html", html, patch.patchedHtml)); setNotice("Unified patch copied to clipboard."); }
    catch { setNotice("Clipboard unavailable. Download the fixed HTML instead."); }
  }
  function download() {
    if (!patch) return;
    const url = URL.createObjectURL(new Blob([patch.patchedHtml], { type: "text/html" }));
    const a = document.createElement("a"); a.href = url; a.download = "curtain-fixed.html"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Fixed HTML downloaded.");
  }
  function downloadTest() {
    if (!verified) return;
    const source = playwrightTest(patch?.patchedHtml || html);
    const url = URL.createObjectURL(new Blob([source], { type: "text/typescript" }));
    const link = document.createElement("a"); link.href = url; link.download = "curtain-a11y.spec.ts"; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Playwright test downloaded.");
  }
  const statusClass = phase === "VERIFIED" ? "verified" : phase === "BLOCKED" ? "blocked" : phase === "IDLE" ? "idle" : "active";

  return <div className="app-shell">
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand"><span className="brand-mark"><CurtainMark/></span><span>CURTAIN</span></div>
        <span className="brand-divider"/>
        <span className="top-label">Testing studio</span>
        <div className="top-actions">
          <span className={"phase-pill " + statusClass} role="status" aria-live="polite"><i/>{phase}</span>
          <details className="audit-details" onToggle={event => setAuditOpen(event.currentTarget.open)}>
            <summary className={"self-audit " + (auditCount === "unavailable" || typeof auditCount === "number" && auditCount > 0 ? "audit-warning" : "")}>
              <ShieldCheck size={15}/>{auditCount === null ? "Studio axe scan: checking" : auditCount === "unavailable" ? "Studio axe scan: unavailable" : `Studio axe scan: ${auditCount} ${auditCount === 1 ? "violation" : "violations"}`}<ChevronDown size={12} aria-hidden="true"/>
            </summary>
            <div className="audit-scope">Checks the visible studio document with axe WCAG 2 A/AA and 2.1 A/AA rules. Embedded forms are excluded. Automated scans cannot establish WCAG conformance.</div>
          </details>
          <button className="icon-button speech-button" title="Read agent captions aloud using browser speech synthesis" aria-label={speech ? "Speech on, mute speech" : "Speech off, unmute speech"} aria-pressed={speech} onClick={() => {
            if (!speech && !("speechSynthesis" in window)) { setNotice("Speech is unavailable in this browser."); return; }
            speechEnabled.current = !speech;
            if (speech) { cancelSpeech(); setSpeaking(false); }
            setSpeech(!speech);
          }}>{speech ? <Volume2 size={17}/> : <VolumeX size={17}/>}<span>Speech {speech ? "on" : "off"}</span></button>
        </div>
      </div>
    </header>
    <main className="workspace">
      <section className="intro" aria-labelledby="page-title">
        <div className="intro-copy">
          <div className="eyebrow"><span className="eyebrow-line"/> ACCESSIBILITY LAB <span className="eyebrow-slash">/</span> WORKSPACE</div>
          <h1 id="page-title">Accessibility testing studio<span className="title-dot">.</span></h1>
          <p>Simulate keyboard reachability, repair barriers, and inspect submission proof.</p>
        </div>
        <div className="workflow-guide">
          <span className="guide-label"><Radio size={13}/> AGENT WORKFLOW</span>
          <span className="workflow-status">{running ? "In progress" : verified ? "Proof confirmed" : phase === "BLOCKED" ? "Run blocked" : "Awaiting run"}</span>
          <ol aria-label="Agent workflow">
            {["Test", "Diagnose", "Repair", "Verify", "Proof"].map((label, i) => <li key={label}
              className={workflowStep === i ? "current" : workflowStep > i ? "complete" : ""}
              aria-current={workflowStep === i ? "step" : undefined}>
              <span>{workflowStep > i ? <Check size={11}/> : String(i + 1).padStart(2, "0")}</span>{label}
            </li>)}
          </ol>
        </div>
      </section>
      <section className="control-panel" aria-label="Agent controls">
        <div className="scenario-control">
          <span className="control-label"><Layers3 size={14}/> Form selector</span>
          <div className="scenario-options">
            <button disabled={running} aria-pressed={scenario === "scholarship"} onClick={() => selectScenario("scholarship")}><BookOpen size={15}/> Scholarship Form</button>
            <button disabled={running} aria-pressed={scenario === "exam"} onClick={() => selectScenario("exam")}><ClipboardList size={15}/> Exam Registration</button>
            <button disabled={running} aria-pressed={scenario === "custom"} onClick={() => selectScenario("custom")}><Code2 size={15}/> Paste HTML <ChevronDown size={12}/></button>
          </div>
        </div>
        <div className="control-actions">
          <span className="control-label"><SlidersHorizontal size={14}/> Stage controls</span>
        <div className="run-controls">
          <button className="toggle-control" role="switch" aria-checked={dropped} disabled={tryMode || mapEnabled} onClick={() => setDropped(!dropped)}><span className={"switch-track " + (dropped ? "on" : "")}><i/></span>Drop the Curtain</button>
          <button ref={tryButtonRef} className="reset-button" aria-pressed={tryMode} disabled={running} onClick={() => tryMode ? exitTry() : enterTry()}>
            <Keyboard size={16}/> Try it yourself
          </button>
          <button className="reset-button" onClick={reset} title="Restore the original form and clear this run"><RotateCcw size={16}/> Reset</button>
          <button ref={runButtonRef} className={"run-button " + (running ? "is-running" : "")} onClick={() => void run()}>{running ? <Square size={14} fill="currentColor"/> : <Play size={15} fill="currentColor"/>}{running ? "Stop" : "Run Agent"}{!running && <ArrowRight size={15} className="run-arrow"/>}</button>
        </div>
        </div>
      </section>
      {replay && <div className="replay-banner" role="status"><Zap size={16}/> Offline rules (no AI)</div>}
      <div className="stage-grid">
        <section className="panel stage-panel" aria-labelledby="stage-title">
          <div className="panel-heading">
            <div className="heading-icon"><Layers3 size={19}/></div>
            <div><div className="section-kicker">01 / ARTIFACTS</div><h2 id="stage-title">Interactive stage</h2></div>
            <span className="panel-tag"><PanelTop size={13}/> Sandbox</span>
          </div>
          <div className="stage-toolbar">
            <div className="view-tabs" role="group" aria-label="Stage views">
              {([["stage", "Live Stage"], ["diff", "HTML Patch Diff"], ["tree", "Accessibility Tree"]] as const).map(([key, label]) =>
                <button key={key} disabled={running && key !== "stage"} aria-pressed={view === key} onClick={() => {
                  if (tryMode && key !== "stage") exitTry();
                  setView(key);
                }}>{key === "stage" ? <PanelTop size={15}/> : key === "diff" ? <FileDiff size={15}/> : <ListTree size={15}/>} {label}</button>)}
            </div>
          </div>
          <div className="stage-body">
            <div className={"live-view" + (tryMode ? " try-mode" : "") + (mapEnabled ? " map-active" : "")} hidden={view !== "stage"}>
              <iframe ref={frameRef} title="Form testing stage" sandbox="allow-same-origin allow-forms" srcDoc={frameDocumentForInitial()} tabIndex={dropped && !tryMode ? -1 : 0}/>
              <StageCurtain dropped={dropped} caption={caption} speaking={speaking} idle={phase === "IDLE" && caption === initialCaption}
                onPeek={() => setDropped(false)} tryMode={tryMode} onExitTry={() => exitTry()} onRun={() => void run()}/>
              {mapEnabled && <TabStopMap marks={marks} version={mapVersion} onVersion={changeMap} onClose={toggleMap}/>}
            </div>
            {view === "diff" && <div className="artifact-view" role="region" aria-label="HTML patch diff" tabIndex={0}>
              {!patch ? <EmptyArtifact icon={FileCode2} title="No patch yet" text="Run the agent on a blocked form to compare the original HTML with its accepted repair."/> : <>
                <div className="artifact-summary"><strong>Repair summary</strong><span>{patch.fixedBlockers.length} proposed blocker fixes · {findings.filter(f => f.bucket === "cosmetic").length} cosmetic issues</span></div>
                <div className="diff-lines">{diff.map((line, i) => <div key={i} className={"diff-line " + line.kind}><span>{line.old}</span><span>{line.next}</span><b>{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : " "}</b><code>{line.line}</code></div>)}</div>
              </>}
            </div>}
            {view === "tree" && <div className="artifact-view" role="region" aria-label="Accessibility tree results" tabIndex={0}>
              {!tree.length ? <EmptyArtifact icon={ListTree} title="No accessibility tree yet" text="Run the agent to inspect its DOM-derived roles, names, and reachability estimates."/> :
                <div className="tree-list">{tree.map(n => <details key={n.id} className={"tree-detail " + ((!n.hasLabel && n.focusable) || n.role === "suspected control" ? "warning" : "")}>
                  <summary className="tree-node"><span>{n.id}</span><strong>{n.role}</strong><code>{n.name || "(unlabeled)"}</code><small>{n.keyboardReachable ? "estimated reachable" : "not reachable"}</small></summary>
                  <pre>{JSON.stringify(n, null, 2)}</pre>
                </details>)}</div>}
            </div>}
          </div>
          <div className="stage-footer">
            <span className="stage-indicator"><i/> {scenario === "scholarship" ? "National Scholarship Portal" : scenario === "exam" ? "College Exam Registration" : "Custom HTML"}</span>
            <div className="artifact-actions">
              {verified && <button ref={mapButtonRef} aria-pressed={mapEnabled} onClick={toggleMap}><ListOrdered size={14}/> Tab-Stop Map</button>}
              <button title="Copy repaired HTML to the clipboard" disabled={!patch} onClick={() => void copyPatch()}><Clipboard size={14}/> Copy Patch</button>
              <button title="Download the repaired HTML file" disabled={!patch} onClick={download}><Download size={14}/> Download</button>
              <button title="Export a keyboard-only regression test" disabled={!verified} onClick={downloadTest}><FileDown size={14}/> Download Playwright Test</button>
            </div>
          </div>
          {receipt && !dropped && <section className="receipt-panel" aria-label="Submission receipt" role="status">
            <strong><CheckCircle2 size={17}/> Submission receipt</strong><span>Received at {receipt.time}</span>
            {receipt.fields.length ? <dl>{receipt.fields.map(([key, value], i) => <div key={i}><dt>{key || "Field"}</dt><dd>{value}</dd></div>)}</dl> : <p>Form submitted without named fields.</p>}
          </section>}
        </section>
        <section className="panel telemetry-panel" aria-labelledby="telemetry-title">
          <div className="panel-heading">
            <div className="heading-icon"><Activity size={19}/></div>
            <div><div className="section-kicker">02 / TELEMETRY</div><h2 id="telemetry-title">Agent execution</h2></div>
            <span className={"panel-tag " + (running ? "live-tag" : "")}><Radio size={13}/> {running ? "Live" : verified ? "Verified" : "Standby"}</span>
          </div>
          <div className="kpi-grid">
            <Kpi label="AI requests" value={calls + " / 8"} icon={AudioLines}/>
            <Kpi label="Attempt" value={attempt ? "#" + attempt + " / 2" : "—"} icon={RotateCcw}/>
            <Kpi label="Task blockers" value={findings.length ? String(blockers) : "—"} icon={Activity}/>
            <Kpi label="DOM submission" value={verified ? "Confirmed" : "Pending"} good={verified} icon={CircleCheck}/>
          </div>
          <div className="trace-heading"><div><Terminal size={16}/><h3>Execution trace</h3></div><span className="trace-status"><i className={running ? "pulse" : ""}/>{running ? "Live" : trace.length ? "Complete" : "Awaiting run"}</span></div>
          <div className="trace-scroll" ref={traceRef} role="region" aria-label="Execution trace" tabIndex={0}>
            {!trace.length ? <div className="planned-steps">{steps.map(({ phase: p, title, description, icon: Icon }, i) =>
              <div className="planned-step" key={p}><span className="step-icon"><Icon size={16}/></span><div><strong>{title}</strong><p>{description}</p></div><span className="step-number">0{i+1}</span></div>)}
            </div> : <div className="trace-list">{trace.map((item, i) => {
              const Icon = phaseIcons[item.phase];
              return <article className={"trace-item trace-" + item.phase.toLowerCase()} key={i}>
                <span className="trace-icon"><Icon size={15}/></span>
                <div className="trace-content"><div className="trace-meta"><span>{item.phase}</span><time>{item.time}</time></div>
                  <p>{item.summary}</p>{item.tool && <code>{item.tool}</code>}{item.output && <div className="trace-output">{item.output}</div>}
                </div>
              </article>;
            })}</div>}
          </div>
          <div className="telemetry-footer"><CircleDot size={14}/><span>{verified ? "DOM submit event confirmed · browser keyboard test available in export" : "DOM reachability simulation · no physical key input"}</span></div>
          <section className="verifier-panel" aria-label="Patch verifier">
            <div className="verifier-control"><div><strong>Verifier tools</strong><p>Challenge the repair checks.</p></div>
            <button className="reset-button" disabled={running || stressing} onClick={() => void stressVerifier()}><ShieldCheck size={15}/> {stressing ? "Verifying…" : "Stress-test Verifier"}</button></div>
            {verification && <div className="verification-result" role="status">
              <strong>{verification.ok ? "Patch accepted" : "Patch rejected"}</strong>
              <p>Reachability simulation: {verification.domSimulationSubmitted ? "submitted" : "failed"} · Mouse-action simulation: {verification.mouseSimulationSubmitted ? "submitted" : "failed"}</p>
              {!!verification.reasons.length && <ul>{verification.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul>}
            </div>}
          </section>
          {!!findings.length && <section className="verifier-panel" aria-label="Accessibility findings">
            <details><summary>Accessibility findings ({findings.length})</summary>
              <ul className="finding-list">{findings.map((finding, i) => <li key={finding.id + i}>
                <strong>{finding.bucket === "warning" ? "Warning" : finding.bucket === "blocker" ? "Barrier" : "Audit"} · {finding.title}</strong>
                <p>{finding.detail}</p>
              </li>)}</ul>
            </details>
          </section>}
        </section>
      </div>
      <footer className="workspace-footer"><span><ShieldCheck size={14}/> Accessibility testing workspace</span><span>CURTAIN / TESTING STUDIO</span></footer>
    </main>
    <dialog ref={dialogRef} className="html-dialog" aria-labelledby="dialog-title" onClose={() => setModalOpen(false)} onClick={e => { if (e.target === e.currentTarget) dialogRef.current?.close(); }}>
      <div className="dialog-heading"><div className="heading-icon"><Code2 size={19}/></div><h2 id="dialog-title">Paste a form</h2><button className="icon-button" aria-label="Close dialog" onClick={() => dialogRef.current?.close()}><X size={18}/></button></div>
      <p>Paste an HTML form to test. Scripts, embedded content and event handlers are removed before rendering.</p>
      <label htmlFor="html-draft">HTML source</label>
      <textarea id="html-draft" value={draft} onChange={e => setDraft(e.target.value)} placeholder="<form>...</form>" spellCheck={false}/>
      {modalError && <p className="form-error" role="alert">{modalError}</p>}
      <div className="dialog-actions"><button className="reset-button" onClick={() => dialogRef.current?.close()}>Cancel</button><button className="run-button" onClick={acceptCustom}><Check size={16}/> Load form</button></div>
    </dialog>
    <div className="toast" role="status" aria-live="polite">{notice}</div>
  </div>;
}

// A static initial document avoids browser-only sanitization during server rendering.
function frameDocumentForInitial() { return "<!doctype html><html lang=\"en\"><head><title>Form stage</title></head><body></body></html>"; }
function Kpi({ label, value, good, icon: Icon }: { label: string; value: string; good?: boolean; icon: typeof ScanLine }) {
  return <div className="kpi"><span>{label}</span><strong className={good ? "good" : ""}>{value}</strong><Icon size={16} aria-hidden="true"/></div>;
}
function EmptyArtifact({ icon: Icon, title, text }: { icon: typeof FileText; title: string; text: string }) {
  return <div className="empty-artifact"><span className="empty-artifact-icon"><Icon size={24}/></span><span className="empty-artifact-label">STAGE ARTIFACT</span><strong>{title}</strong><p>{text}</p></div>;
}
