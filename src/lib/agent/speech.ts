"use client";

const pending = new Set<() => void>();

function shortPhrase(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentence = clean.match(/^.*?[.!?](?:\s|$)/)?.[0].trim() || clean;
  if (sentence.length <= 110) return sentence;
  return sentence.slice(0, 110).replace(/\s+\S*$/, "") + ".";
}

export async function speakText(
  text: string,
  options: { signal?: AbortSignal; onSpeaking?: (speaking: boolean) => void } = {},
): Promise<void> {
  if (typeof window === "undefined" || !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined" || options.signal?.aborted || !text.trim()) return Promise.resolve();

  return new Promise<void>(resolve => {
    const utterance = new SpeechSynthesisUtterance(shortPhrase(text));
    utterance.rate = 1.15;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      pending.delete(finish);
      options.signal?.removeEventListener("abort", finish);
      utterance.onstart = utterance.onend = utterance.onerror = null;
      options.onSpeaking?.(false);
      resolve();
    };
    const timer = setTimeout(finish, 3500);
    pending.add(finish);
    options.signal?.addEventListener("abort", finish, { once: true });
    utterance.onstart = () => { if (!finished) options.onSpeaking?.(true); };
    utterance.onend = utterance.onerror = finish;
    try { window.speechSynthesis.speak(utterance); } catch { finish(); }
  });
}

// Called only for explicit user actions that stop or change playback.
export function cancelSpeech() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  for (const finish of Array.from(pending)) finish();
}
