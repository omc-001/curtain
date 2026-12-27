export type A11yNode = {
  id: string; role: string; name: string; tag: string;
  focusable: boolean; keyboardReachable: boolean; inputType: string;
  value: string; checked: boolean; required: boolean; disabled: boolean; hasLabel: boolean;
  mouseOperable: boolean; keyboardActivatable: boolean; tabIndex: number; exposureLoss: boolean;
};
export type Action = "focus" | "type" | "toggle" | "activate" | "declare_blocked";
export type Decision = { thought: string; speech: string; action: Action; targetId: string; value: string; blockerReason: string };
export type Finding = { id: string; title: string; detail: string; nodeIds: string[]; bucket: "blocker" | "warning" | "cosmetic" };
export type Verification = { ok: boolean; reasons: string[]; domSimulationSubmitted: boolean; mouseSimulationSubmitted: boolean };
export type Receipt = { fields: [string, string][]; time: string };
export type PatchResult = { explanation: string; fixedBlockers: string[]; patchedHtml: string };
export type Phase = "IDLE" | "BLIND RUN" | "BLOCKED" | "DIAGNOSING" | "PATCHING" | "RE-RUN" | "VERIFIED";
export type TracePhase = "PERCEIVE" | "PLAN" | "ACT" | "BLOCKED" | "DIAGNOSE" | "PATCH" | "RE-RUN" | "VERIFIED";
export type Trace = { phase: TracePhase; time: string; summary: string; tool?: string; output?: string };
export const GOAL = "Complete the form using only keyboard-accessible controls and submit it with realistic synthetic student data.";
