"use client";
import type { LangCode } from "./types";
import { supabase } from "./supabase";

const VOICE_LANG: Record<LangCode, string> = {
  ja: "ja-JP",
  es: "es-MX",
  fr: "fr-FR",
};
const LANGUAGE_CODE: Record<LangCode, string> = {
  ja: "ja",
  es: "es-MX",
  fr: "fr",
};
const AUDIO_LIMIT = 1.5 * 1024 * 1024;
const CACHE_MODEL = "doubao-seed-tts-3.0";
export type SpeechWord = { word: string; startTime: number; endTime: number };
export type SpeechWordRange = { start: number; end: number; time: number };

const CACHE_VOICES: Record<LangCode, string> = {
  ja: "multi_female_tuanzi_v3_uranus_bigtts",
  es: "multi_female_tuanzi_v3_uranus_bigtts",
  fr: "multi_female_tuanzi_v3_uranus_bigtts",
};

let sharedAudio: HTMLAudioElement | null = null;
let playbackId = 0;
export type SpeechPhase = "idle" | "loading" | "playing" | "error";
let activeFinish: ((notify: boolean) => void) | null = null;
let audioUnlocked = false;
const audioUrlCache = new Map<string, { url: string; words: SpeechWord[] }>();

function normalizeSpeechText(value: string): string {
  return value.replace(/’/g, "'").normalize("NFC").toLowerCase();
}

function normalizeSpeechTextWithStarts(value: string): {
  text: string;
  starts: number[];
  ends: number[];
} {
  const text: string[] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    for (const { segment, index } of segmenter.segment(value)) {
      const normalized = normalizeSpeechText(segment);
      text.push(normalized);
      for (let i = 0; i < normalized.length; i++) {
        starts.push(index);
        ends.push(index + segment.length);
      }
    }
  } else {
    let index = 0;
    for (const ch of value) {
      const normalized = normalizeSpeechText(ch);
      text.push(normalized);
      for (let i = 0; i < normalized.length; i++) {
        starts.push(index);
        ends.push(index + ch.length);
      }
      index += ch.length;
    }
  }
  return { text: text.join(""), starts, ends };
}

export function wordCharStarts(
  text: string,
  words: SpeechWord[],
): SpeechWordRange[] {
  const normalizedText = normalizeSpeechTextWithStarts(text);
  const result: SpeechWordRange[] = [];
  let cursor = 0;
  for (const word of words) {
    const normalizedWord = normalizeSpeechText(word.word);
    if (!normalizedWord || /^[\p{P}\s]+$/u.test(normalizedWord)) continue;
    const index = normalizedText.text.indexOf(normalizedWord, cursor);
    if (index < 0) continue;
    const lastIndex = index + normalizedWord.length - 1;
    result.push({
      start: normalizedText.starts[index] ?? index,
      end: normalizedText.ends[lastIndex] ?? index + normalizedWord.length,
      time: word.startTime,
    });
    cursor = index + normalizedWord.length;
  }
  return result;
}

function isSpeechWord(value: unknown): value is SpeechWord {
  return typeof value === "object" && value !== null &&
    typeof (value as SpeechWord).word === "string" &&
    typeof (value as SpeechWord).startTime === "number" &&
    typeof (value as SpeechWord).endTime === "number";
}

function parseSpeechWords(value: unknown): SpeechWord[] {
  return Array.isArray(value) ? value.filter(isSpeechWord) : [];
}

function boundedRate(rate: number): number {
  const clamped = Math.min(2, Math.max(0.5, rate));
  return Number((Math.round(clamped / 0.05) * 0.05).toFixed(2));
}

async function cacheKey(lang: LangCode, text: string, speed: number): Promise<string> {
  const value = [
    "v1",
    CACHE_MODEL,
    CACHE_VOICES[lang],
    LANGUAGE_CODE[lang],
    speed,
    text,
  ].join("|");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function getSharedAudio(): HTMLAudioElement {
  if (!sharedAudio) sharedAudio = new Audio();
  return sharedAudio;
}

function stopCurrentAudio(): void {
  if (!sharedAudio) return;
  sharedAudio.onplaying = null;
  sharedAudio.onended = null;
  sharedAudio.onerror = null;
  sharedAudio.pause();
  sharedAudio.removeAttribute("src");
  sharedAudio.load();
}

function stopPlayback(fireOnEnd: boolean): void {
  playbackId++;
  stopCurrentAudio();
  const finish = activeFinish;
  activeFinish = null;
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  finish?.(fireOnEnd);
}

function unlockSharedAudio(): void {
  if (audioUnlocked || typeof window === "undefined") return;
  try {
    const audio = getSharedAudio();
    audio.onended = null;
    audio.onerror = null;
    audio.src = `data:audio/wav;base64,${
      toBase64(encodeWav(new Float32Array([0]), 8_000))
    }`;
    audioUnlocked = true;
    try {
      void audio.play().catch(() => {});
    } catch {
      return;
    }
  } catch {
    return;
  }
}

export function stopSpeaking(): void {
  stopPlayback(true);
}

function speakInBrowser(
  text: string,
  lang: LangCode,
  rate: number,
  started: () => void,
  finish: () => void,
  fail: () => void,
  onChar?: (range: [number, number] | null) => void,
): void {
  if (
    typeof window === "undefined" ||
    !("speechSynthesis" in window) ||
    typeof SpeechSynthesisUtterance === "undefined"
  ) {
    fail();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = VOICE_LANG[lang];
  utterance.rate = boundedRate(rate);
  const voices = window.speechSynthesis.getVoices();
  const voice = voices.find((item) => item.lang === utterance.lang)
    ?? voices.find((item) => item.lang.split(/[-_]/)[0] === lang);
  if (voice) utterance.voice = voice;
  utterance.onstart = started;
  utterance.onend = finish;
  utterance.onerror = fail;
  utterance.onboundary = (event) => {
    if (!event.name || event.name === "word") {
      onChar?.([event.charIndex, event.charIndex + (event.charLength || 1)]);
    }
  };
  window.speechSynthesis.speak(utterance);
}

export function speak(
  text: string,
  lang: LangCode,
  rate = 1,
  onEnd?: (stopped: boolean) => void,
  onChar?: (range: [number, number] | null) => void,
  onPhase?: (phase: SpeechPhase) => void,
): boolean {
  stopPlayback(false);
  const id = playbackId;
  let finished = false;
  let animationFrameId: number | null = null;
  const stopWordTracking = () => {
    if (animationFrameId === null) return;
    if (typeof window !== "undefined") {
      window.cancelAnimationFrame(animationFrameId);
    }
    animationFrameId = null;
  };
  const controller = new AbortController();
  let browser = false;
  let started = false;
  let timer: ReturnType<typeof setTimeout>;
  const current = () => !finished && id === playbackId;
  const finish = (result: "ended" | "stopped" | "superseded" | "error") => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    controller.abort();
    stopWordTracking();
    activeFinish = null;
    onChar?.(null);
    onPhase?.(result === "error" ? "error" : "idle");
    if (result === "ended" || result === "stopped") onEnd?.(result === "stopped");
  };
  activeFinish = (notify) => finish(notify ? "stopped" : "superseded");
  const playing = () => {
    if (!current() || started) return;
    started = true;
    clearTimeout(timer);
    onPhase?.("playing");
  };
  const fail = () => {
    if (!current()) return;
    finish("error");
    stopCurrentAudio();
    if (browser) window.speechSynthesis?.cancel();
  };
  const fallback = () => {
    // A media error and a rejected play() can describe the same failure.
    if (!current() || browser) return;
    if (started) return fail();
    browser = true;
    clearTimeout(timer);
    controller.abort();
    stopWordTracking();
    stopCurrentAudio();
    timer = setTimeout(fail, 10_000);
    try {
      speakInBrowser(text, lang, rate, playing, () => {
        if (current()) finish("ended");
      }, fail, (range) => { if (current()) onChar?.(range); });
    } catch {
      fail();
    }
  };
  onPhase?.("loading");
  if (typeof window === "undefined") {
    finish("error");
    return false;
  }
  // Also bound a stalled auth lookup or media element with no error event.
  timer = setTimeout(fallback, 30_000);

  unlockSharedAudio();

  void (async () => {
    try {
      if (!supabase) {
        fallback();
        return;
      }
      const { data, error } = await supabase.auth.getSession();
      if (!current() || browser) return;
      if (error || !data.session) {
        fallback();
        return;
      }
      const speed = boundedRate(rate);
      const key = await cacheKey(lang, text, speed);
      if (!current() || browser) return;
      let cached = audioUrlCache.get(key);
      if (!cached) {
        const result = await supabase.functions.invoke<{
          url?: unknown;
          words?: unknown;
        }>(
          "speech",
          { body: { op: "tts", lang, text, speed }, timeout: 25_000, signal: controller.signal },
        );
        if (!current() || browser) return;
        if (result.error || typeof result.data?.url !== "string") {
          fallback();
          return;
        }
        cached = {
          url: result.data.url,
          words: parseSpeechWords(result.data.words),
        };
        audioUrlCache.set(key, cached);
      }
      if (!current() || browser) return;
      const audio = getSharedAudio();
      const { url, words } = cached;
      const wordRanges = onChar ? wordCharStarts(text, words) : [];
      audio.onplaying = () => { if (!browser) playing(); };
      audio.onended = () => { if (current() && !browser) finish("ended"); };
      audio.onerror = () => {
        if (!current() || browser) return;
        audioUrlCache.delete(key);
        fallback();
      };
      audio.src = url;
      try {
        await audio.play();
        if (!browser) playing();
      } catch {
        fallback();
        return;
      }
      if (!current() || browser) return;
      if (onChar && wordRanges.length > 0) {
        let lastRange: [number, number] | null = null;
        const updateChar = () => {
          if (!current() || browser) {
            stopWordTracking();
            return;
          }
          let active: SpeechWordRange | undefined;
          for (const item of wordRanges) {
            if (item.time > audio.currentTime) break;
            active = item;
          }
          if (
            active &&
            (active.start !== lastRange?.[0] || active.end !== lastRange?.[1])
          ) {
            lastRange = [active.start, active.end];
            onChar(lastRange);
          }
          animationFrameId = window.requestAnimationFrame(updateChar);
        };
        animationFrameId = window.requestAnimationFrame(updateChar);
      }
    } catch {
      fallback();
    }
  })();
  return true;
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(
      44 + i * 2,
      sample < 0 ? sample * 32768 : sample * 32767,
      true,
    );
  }
  return bytes;
}

async function blobToWav(blob: Blob): Promise<Uint8Array> {
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      const values = decoded.getChannelData(channel);
      for (let i = 0; i < samples.length; i++) {
        samples[i] += values[i]! / decoded.numberOfChannels;
      }
    }
    const sampleRate = 16_000;
    const outputLength = Math.ceil(samples.length * sampleRate / decoded.sampleRate);
    const offline = new OfflineAudioContext(1, outputLength, sampleRate);
    const mono = offline.createBuffer(1, samples.length, decoded.sampleRate);
    mono.copyToChannel(samples, 0);
    const source = offline.createBufferSource();
    source.buffer = mono;
    source.connect(offline.destination);
    source.start();
    const resampled = await offline.startRendering();
    return encodeWav(resampled.getChannelData(0), sampleRate);
  } finally {
    await context.close().catch(() => undefined);
  }
}

export async function transcribe(blob: Blob, lang: LangCode): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data.session) return null;
    const wav = await blobToWav(blob);
    if (wav.length > AUDIO_LIMIT) return null;
    const result = await supabase.functions.invoke<{ text?: unknown }>(
      "speech",
      { body: { op: "asr", lang, audio: toBase64(wav) }, timeout: 30_000 },
    );
    if (result.error || typeof result.data?.text !== "string") return null;
    return result.data.text;
  } catch {
    return null;
  }
}
