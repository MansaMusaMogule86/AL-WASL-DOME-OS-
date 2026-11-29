"use client";

/**
 * Browser Web Speech API wrapper for Al Wasl Guide optional narration.
 * - Never auto-enables sound without user interaction.
 * - Stops immediately when a step changes or the tour closes.
 * - Falls back silently when speechSynthesis or the requested voice is unavailable.
 */

export interface NarrationOptions {
  locale: "en" | "ar";
  rate?: number;
  voiceName?: string | null;
  onEnd?: () => void;
}

export function isNarrationSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

export function getAvailableVoices(locale: "en" | "ar"): SpeechSynthesisVoice[] {
  if (!isNarrationSupported()) return [];
  try {
    const all = window.speechSynthesis.getVoices();
    const prefix = locale === "ar" ? "ar" : "en";
    const matching = all.filter((v) => v.lang.toLowerCase().startsWith(prefix));
    return matching.length > 0 ? matching : all;
  } catch {
    return [];
  }
}

export function stopNarration(): void {
  if (!isNarrationSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore speech API failures */
  }
}

export function pauseNarration(): void {
  if (!isNarrationSupported()) return;
  try {
    window.speechSynthesis.pause();
  } catch {
    /* ignore */
  }
}

export function resumeNarration(): void {
  if (!isNarrationSupported()) return;
  try {
    window.speechSynthesis.resume();
  } catch {
    /* ignore */
  }
}

export function speakNarration(text: string, opts: NarrationOptions): boolean {
  if (!isNarrationSupported() || !text.trim()) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = opts.locale === "ar" ? "ar-AE" : "en-US";
    utterance.rate = Math.min(2, Math.max(0.5, opts.rate ?? 1));

    const voices = getAvailableVoices(opts.locale);
    if (opts.voiceName) {
      const chosen = voices.find((v) => v.name === opts.voiceName);
      if (chosen) utterance.voice = chosen;
    } else if (voices[0]) {
      utterance.voice = voices[0];
    }

    if (opts.onEnd) {
      utterance.onend = opts.onEnd;
    }
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
