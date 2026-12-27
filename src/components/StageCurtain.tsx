"use client";
import { AudioLines, Eye, Play, X } from "lucide-react";

export function CurtainMark() {
  return <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M3 5h34v5H3z" fill="#EF4444"/>
    <path d="M5 10h13c-1 10-5 15-11 19l4 5H4V10zm30 0H22c1 10 5 15 11 19l-4 5h7V10z" fill="#B91C1C"/>
    <path d="M9 10c0 9-1 14-4 19m9-19c-1 8-3 13-7 17m24-17c0 9 1 14 4 19m-9-19c1 8 3 13 7 17" stroke="#FB7185" strokeOpacity=".7" strokeWidth="1.4"/>
    <path d="M4 29h5m22 0h5" stroke="#FCA5A5" strokeWidth="2"/>
  </svg>;
}

// The folds are drawn in stage coordinates so the drapery stays crisp at any size.
function VelvetWing() {
  return <g clipPath="url(#wing-cut)">
    <path d="M0 0H200C170 110 108 248 69 332C80 385 117 439 139 480H0Z" fill="#360c17"/>
    {Array.from({ length: 13 }, (_, i) => {
      const x = i * 17 - 20;
      const waist = x * .34;
      const hem = x * .72;
      return <path key={i} d={`M${x} 0h24 C${x+20} 125 ${waist+17} 264 ${waist+16} 332 C${waist+23} 382 ${hem+25} 438 ${hem+29} 480 h-27 C${hem-2} 433 ${waist-5} 378 ${waist-3} 332 C${waist-3} 254 ${x-7} 115 ${x} 0Z`} fill="url(#velvet-fold)"/>;
    })}
    <path d="M0 325 Q36 348 73 327 L76 337 Q40 359 0 337Z" fill="#470e1a" stroke="#a14a49" strokeWidth="1.5"/>
    <path d="M0 333 Q37 355 74 334" fill="none" stroke="#d49a69" strokeOpacity=".8" strokeWidth="2"/>
    <path d="M68 337 Q82 353 76 374" fill="none" stroke="#bd8459" strokeWidth="2"/>
    <path d="M72 372 Q77 368 81 373 L84 391 Q77 396 69 391Z" fill="#8f563c" stroke="#bd8459" strokeWidth="1"/>
  </g>;
}

export function StageCurtain({ dropped, caption, speaking, onPeek, idle, tryMode = false, onExitTry, onRun }: {
  dropped: boolean; caption: string; speaking: boolean; onPeek: () => void; idle: boolean;
  tryMode?: boolean; onExitTry?: () => void; onRun?: () => void;
}) {
  return <div className={"curtain-overlay " + (dropped ? "curtain-down" : "curtain-up") + (tryMode ? " curtain-try" : "")} aria-hidden={!dropped} inert={!dropped}>
    <div className="velvet-backdrop"/>
    <svg className="drapery" viewBox="0 0 800 480" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <clipPath id="wing-cut"><path d="M0 0H200C170 110 108 248 69 332C80 385 117 439 139 480H0Z"/></clipPath>
        <linearGradient id="velvet-fold">
          <stop stopColor="#260a12"/><stop offset=".18" stopColor="#521020"/>
          <stop offset=".38" stopColor="#92243a"/><stop offset=".52" stopColor="#a32a40"/>
          <stop offset=".72" stopColor="#5c1224"/><stop offset="1" stopColor="#230910"/>
        </linearGradient>
        <linearGradient id="velvet-swag" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#360b16"/><stop offset=".22" stopColor="#851b30"/>
          <stop offset=".43" stopColor="#4a0e1c"/><stop offset=".65" stopColor="#94243a"/>
          <stop offset=".83" stopColor="#591020"/><stop offset="1" stopColor="#260910"/>
        </linearGradient>
      </defs>
      <VelvetWing/>
      <g transform="translate(800 0) scale(-1 1)">
        <VelvetWing/>
      </g>
      <path d="M0 0H800V27 C690 83 563 88 400 24 C237 88 110 83 0 27Z" fill="url(#velvet-swag)"/>
      <path d="M0 23 C110 76 237 82 400 21 C563 82 690 76 800 23" fill="none" stroke="#b34758" strokeOpacity=".65" strokeWidth="1.5"/>
      <path d="M0 12 C125 55 247 64 400 13 C553 64 675 55 800 12" fill="none" stroke="#b34758" strokeOpacity=".3" strokeWidth="2"/>
      <path d="M0 0H800V7 Q600 21 400 6 Q200 21 0 7Z" fill="#300b16" opacity=".85"/>
    </svg>
    <div className="caption-area">
      <div className={"waveform " + (speaking ? "wave-active" : "")} aria-hidden="true"><i/><i/><i/><i/><i/></div>
      <span className="caption-kicker"><AudioLines size={14}/> AGENT LIVE CAPTION</span>
      <div className="caption-text" aria-live="polite">{caption}</div>
      {idle && !tryMode && <p className="caption-description">Run the agent to uncover keyboard barriers and verify a repair.</p>}
    </div>
    {tryMode ? <div className="try-actions">
      <button className="peek-button" onClick={onExitTry}><X size={15}/> Exit Try Mode</button>
      <button className="try-run-button" onClick={onRun}><Play size={14} fill="currentColor"/> I&apos;m stuck — run the agent</button>
    </div> : <button className="peek-button" onClick={onPeek}><Eye size={15}/> Peek under curtain</button>}
  </div>;
}
