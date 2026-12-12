import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));

import { alignPronunciation } from "@/lib/core/pronounce";
import { encodeWav } from "@/lib/speech";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function freshSpeech() {
  vi.resetModules();
  return await import("@/lib/speech");
}

function stubSpeechApis() {
  const utterances: MockUtterance[] = [];
  const playCalls: {
    src: string;
    synchronous: boolean;
    onended: (() => void) | null;
    onerror: (() => void) | null;
  }[] = [];
  let inSpeakCall = false;
  class MockAudio {
    src = "";
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    pause() {}
    load() {}
    removeAttribute(name: string) {
      if (name === "src") this.src = "";
    }
    play() {
      playCalls.push({
        src: this.src,
        synchronous: inSpeakCall,
        onended: this.onended,
        onerror: this.onerror,
      });
      return Promise.resolve();
    }
  }
  class MockUtterance {
    lang = "";
    rate = 1;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    voice: SpeechSynthesisVoice | null = null;
    constructor(readonly text: string) {}
  }
  const speakBrowser = vi.fn((utterance: MockUtterance) => {
    utterances.push(utterance);
  });
  const cancel = vi.fn(() => utterances.at(-1)?.onerror?.());
  vi.stubGlobal("Audio", MockAudio);
  vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
  vi.stubGlobal("window", {
    speechSynthesis: {
      getVoices: () => [],
      speak: speakBrowser,
      cancel,
    },
  });
  return {
    utterances,
    playCalls,
    speakBrowser,
    cancel,
    setInSpeakCall(value: boolean) {
      inSpeakCall = value;
    },
  };
}

describe("pronunciation alignment", () => {
  it("scores an exact match as 100", () => {
    expect(alignPronunciation("Me gusta el café.", "Me gusta el café", "es").score)
      .toBe(100);
  });

  it("marks a missing leading word", () => {
    expect(alignPronunciation("Me gusta la cerámica", "¿Gusta la cerámica?", "es").units)
      .toEqual([
        { text: "Me", ok: false },
        { text: "gusta", ok: true },
        { text: "la", ok: true },
        { text: "cerámica", ok: true },
      ]);
  });

  it("ignores Spanish and French accents", () => {
    expect(alignPronunciation("cerámica", "ceramica", "es").score).toBe(100);
    expect(alignPronunciation("J'aime le café", "J'aime le cafe", "fr").score)
      .toBe(100);
  });

  it("folds Japanese katakana to hiragana", () => {
    expect(alignPronunciation("こんにちは", "コンニチハ", "ja").score).toBe(100);
  });

  it("ignores punctuation", () => {
    expect(alignPronunciation("¿Hola, mundo!", "Hola mundo.", "es").score)
      .toBe(100);
  });
});

describe("WAV encoding", () => {
  it("writes a mono PCM header and sample data", () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -1]), 16_000);
    const view = new DataView(wav.buffer);
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder().decode(wav.subarray(8, 12))).toBe("WAVE");
    expect(view.getUint32(4, true)).toBe(42);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(6);
    expect(wav.length).toBe(50);
  });
});

describe("speech fallback", () => {
  it("does not finish superseded speech and finishes the current speech once", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const onEndA = vi.fn();
    const onEndB = vi.fn();
    speak("A", "ja", 1, onEndA);
    const utteranceA = api.utterances[0]!;
    speak("B", "ja", 1, onEndB);
    expect(onEndA).not.toHaveBeenCalled();
    utteranceA.onerror?.();
    expect(onEndA).not.toHaveBeenCalled();
    const utteranceB = api.utterances[1]!;
    utteranceB.onend?.();
    utteranceB.onerror?.();
    expect(onEndB).toHaveBeenCalledOnce();
  });

  it("keeps stopSpeaking's explicit onEnd behavior", async () => {
    const api = stubSpeechApis();
    const { speak, stopSpeaking } = await freshSpeech();
    const onEnd = vi.fn();
    speak("喫茶店", "ja", 0.9, onEnd);
    expect(api.speakBrowser).toHaveBeenCalledOnce();
    expect(api.utterances[0]!.lang).toBe("ja-JP");
    expect(api.utterances[0]!.rate).toBe(0.9);
    stopSpeaking();
    api.utterances[0]!.onend?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("unlocks the shared audio synchronously once with silent WAV", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const onEnd = vi.fn();
    api.setInSpeakCall(true);
    speak("喫茶店", "ja", 1, onEnd);
    api.setInSpeakCall(false);
    expect(api.playCalls).toHaveLength(1);
    expect(api.playCalls[0]!.synchronous).toBe(true);
    expect(api.playCalls[0]!.src).toMatch(/^data:audio\/wav;base64,/);
    expect(api.playCalls[0]!.onended).toBeNull();
    expect(api.playCalls[0]!.onerror).toBeNull();
    expect(onEnd).not.toHaveBeenCalled();
    speak("コーヒー", "ja", 1);
    expect(api.playCalls).toHaveLength(1);
  });

  it("uses browser speech when signed out", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const onEnd = vi.fn();
    expect(speak("喫茶店", "ja", 0.9, onEnd)).toBe(true);
    expect(api.speakBrowser).toHaveBeenCalledOnce();
    const called = api.utterances[0]!;
    called.onend?.();
    called.onerror?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });
});
