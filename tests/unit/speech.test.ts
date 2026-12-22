import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));

import { alignPronunciation } from "@/lib/core/pronounce";
import { encodeWav, type SpeechWord, wordCharStarts } from "@/lib/speech";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function freshSpeech() {
  vi.resetModules();
  vi.doMock("@/lib/supabase", () => ({ supabase: null }));
  return await import("@/lib/speech");
}

async function freshSpeechWithSupabase(supabase: unknown) {
  vi.resetModules();
  vi.doMock("@/lib/supabase", () => ({ supabase }));
  return await import("@/lib/speech");
}

function stubSpeechApis() {
  const utterances: MockUtterance[] = [];
  const audios: MockAudio[] = [];
  const frameCallbacks: FrameRequestCallback[] = [];
  const requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
    frameCallbacks.push(callback);
    return frameCallbacks.length;
  });
  const cancelAnimationFrame = vi.fn();
  const playCalls: {
    src: string;
    synchronous: boolean;
    onended: (() => void) | null;
    onerror: (() => void) | null;
  }[] = [];
  let inSpeakCall = false;
  class MockAudio {
    src = "";
    currentTime = 0;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      audios.push(this);
    }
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
    onstart: (() => void) | null = null;
    lang = "";
    rate = 1;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onboundary: ((event: { name?: string; charIndex: number; charLength?: number }) => void) | null = null;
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
    requestAnimationFrame,
    cancelAnimationFrame,
  });
  return {
    utterances,
    audios,
    frameCallbacks,
    requestAnimationFrame,
    cancelAnimationFrame,
    playCalls,
    speakBrowser,
    cancel,
    setInSpeakCall(value: boolean) {
      inSpeakCall = value;
    },
  };
}

function stubAudioDecoding() {
  const samples = new Float32Array([0]);
  class MockAudioContext {
    async decodeAudioData() {
      return {
        length: samples.length,
        numberOfChannels: 1,
        sampleRate: 16_000,
        getChannelData: () => samples,
      };
    }
    async close() {}
  }
  class MockOfflineAudioContext {
    destination = {};
    createBuffer() {
      return { copyToChannel() {} };
    }
    createBufferSource() {
      return { buffer: null as unknown, connect() {}, start() {} };
    }
    async startRendering() {
      return { getChannelData: () => samples };
    }
  }
  vi.stubGlobal("AudioContext", MockAudioContext);
  vi.stubGlobal("OfflineAudioContext", MockOfflineAudioContext);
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

describe("TTS word offsets", () => {
  it("maps Japanese per-character timing", () => {
    const text = "喫茶店でコーヒーを飲みます。";
    const chars = [...text];
    const words: SpeechWord[] = chars.map((word, i) => ({
      word,
      startTime: i === 0 ? 0.16 : 0.16 + i * 0.1,
      endTime: 0.16 + (i + 1) * 0.1,
    }));
    expect(wordCharStarts(text, words)).toEqual(
      chars.slice(0, -1).map((_, start) => ({
        start,
        end: start + 1,
        time: words[start]!.startTime,
      })),
    );
  });

  it("maps Spanish word timing and skips punctuation", () => {
    const text = "Hoy estudio una palabra nueva.";
    const words: SpeechWord[] = [
      { word: "Hoy", startTime: 0, endTime: 0.24 },
      { word: "estudio", startTime: 0.28, endTime: 0.76 },
      { word: "una", startTime: 0.8, endTime: 0.92 },
      { word: "palabra", startTime: 0.96, endTime: 1.24 },
      { word: "nueva", startTime: 1.28, endTime: 1.44 },
      { word: ".", startTime: 1.48, endTime: 1.52 },
    ];
    expect(wordCharStarts(text, words)).toEqual([
      { start: 0, end: 3, time: 0 },
      { start: 4, end: 11, time: 0.28 },
      { start: 12, end: 15, time: 0.8 },
      { start: 16, end: 23, time: 0.96 },
      { start: 24, end: 29, time: 1.28 },
    ]);
  });

  it("matches French apostrophes after normalizing punctuation entries", () => {
    const text = "Aujourd’hui, j’apprends un nouveau mot.";
    const words: SpeechWord[] = [
      { word: "Aujourd'hui", startTime: 0, endTime: 0.28 },
      { word: ",", startTime: 0.28, endTime: 0.32 },
      { word: "j'apprends", startTime: 0.36, endTime: 0.68 },
      { word: "un", startTime: 0.72, endTime: 0.8 },
      { word: "nouveau", startTime: 0.84, endTime: 1.12 },
      { word: "mot", startTime: 1.16, endTime: 1.32 },
      { word: ".", startTime: 1.36, endTime: 1.4 },
    ];
    expect(wordCharStarts(text, words)).toEqual([
      { start: 0, end: 11, time: 0 },
      { start: 13, end: 23, time: 0.36 },
      { start: 24, end: 26, time: 0.72 },
      { start: 27, end: 34, time: 0.84 },
      { start: 35, end: 38, time: 1.16 },
    ]);
    expect(wordCharStarts("J’aime le café.", [
      { word: "J'aime", startTime: 0, endTime: 0.32 },
    ])).toEqual([{ start: 0, end: 6, time: 0 }]);
  });

  it("skips missing words without blocking later matches", () => {
    const words: SpeechWord[] = [
      { word: "Hola", startTime: 0, endTime: 0.2 },
      { word: "inexistente", startTime: 0.24, endTime: 0.5 },
      { word: "mundo", startTime: 0.56, endTime: 0.84 },
    ];
    expect(wordCharStarts("Hola mundo.", words)).toEqual([
      { start: 0, end: 4, time: 0 },
      { start: 5, end: 10, time: 0.56 },
    ]);
  });

  it("keeps original offsets when NFC combines source characters", () => {
    expect(wordCharStarts("cafe\u0301 nuevo", [
      { word: "café", startTime: 0, endTime: 0.2 },
      { word: "nuevo", startTime: 0.24, endTime: 0.5 },
    ])).toEqual([
      { start: 0, end: 5, time: 0 },
      { start: 6, end: 11, time: 0.24 },
    ]);
  });

  it("maps Spanish and French offsets without Intl.Segmenter", () => {
    vi.stubGlobal("Intl", { Segmenter: undefined });
    expect(wordCharStarts("Hoy estudio una palabra nueva.", [
      { word: "Hoy", startTime: 0, endTime: 0.24 },
      { word: "estudio", startTime: 0.28, endTime: 0.76 },
      { word: "una", startTime: 0.8, endTime: 0.92 },
      { word: "palabra", startTime: 0.96, endTime: 1.24 },
      { word: "nueva", startTime: 1.28, endTime: 1.44 },
    ])).toEqual([
      { start: 0, end: 3, time: 0 },
      { start: 4, end: 11, time: 0.28 },
      { start: 12, end: 15, time: 0.8 },
      { start: 16, end: 23, time: 0.96 },
      { start: 24, end: 29, time: 1.28 },
    ]);
    expect(wordCharStarts("Aujourd’hui, j’apprends un nouveau mot.", [
      { word: "Aujourd'hui", startTime: 0, endTime: 0.28 },
      { word: ",", startTime: 0.28, endTime: 0.32 },
      { word: "j'apprends", startTime: 0.36, endTime: 0.68 },
      { word: "un", startTime: 0.72, endTime: 0.8 },
      { word: "nouveau", startTime: 0.84, endTime: 1.12 },
      { word: "mot", startTime: 1.16, endTime: 1.32 },
      { word: ".", startTime: 1.36, endTime: 1.4 },
    ])).toEqual([
      { start: 0, end: 11, time: 0 },
      { start: 13, end: 23, time: 0.36 },
      { start: 24, end: 26, time: 0.72 },
      { start: 27, end: 34, time: 0.84 },
      { start: 35, end: 38, time: 1.16 },
    ]);
  });
});

describe("speech fallback", () => {
  it("does not finish superseded speech and finishes the current speech once", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const onEndA = vi.fn();
    const onEndB = vi.fn();
    const onCharA = vi.fn();
    const onCharB = vi.fn();
    speak("A", "ja", 1, onEndA, onCharA);
    const utteranceA = api.utterances[0]!;
    speak("B", "ja", 1, onEndB, onCharB);
    expect(onEndA).not.toHaveBeenCalled();
    expect(onCharA).toHaveBeenCalledOnce();
    expect(onCharA).toHaveBeenCalledWith(null);
    utteranceA.onerror?.();
    expect(onEndA).not.toHaveBeenCalled();
    const utteranceB = api.utterances[1]!;
    utteranceB.onend?.();
    utteranceB.onerror?.();
    expect(onEndB).toHaveBeenCalledOnce();
    expect(onCharB.mock.calls.filter(([char]) => char === null)).toHaveLength(1);
  });

  it("keeps stopSpeaking's explicit onEnd behavior", async () => {
    const api = stubSpeechApis();
    const { speak, stopSpeaking } = await freshSpeech();
    const onEnd = vi.fn();
    const onChar = vi.fn();
    speak("喫茶店", "ja", 0.9, onEnd, onChar);
    expect(api.speakBrowser).toHaveBeenCalledOnce();
    expect(api.utterances[0]!.lang).toBe("ja-JP");
    expect(api.utterances[0]!.rate).toBe(0.9);
    stopSpeaking();
    api.utterances[0]!.onend?.();
    expect(onEnd).toHaveBeenCalledOnce();
    expect(onChar.mock.calls.filter(([char]) => char === null)).toHaveLength(1);
  });

  it("reports browser word boundaries and clears the character on finish", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const onChar = vi.fn();
    speak("喫茶店", "ja", 1, undefined, onChar);
    const utterance = api.utterances[0]!;
    utterance.onboundary?.({ name: "sentence", charIndex: 0 });
    utterance.onboundary?.({ name: "word", charIndex: 2, charLength: 2 });
    utterance.onboundary?.({ charIndex: 4, charLength: 0 });
    expect(onChar.mock.calls).toEqual([[[2, 4]], [[4, 5]]]);
    utterance.onend?.();
    utterance.onerror?.();
    expect(onChar.mock.calls.filter(([char]) => char === null)).toHaveLength(1);
  });

  it("tracks cloud TTS word starts against audio time", async () => {
    const api = stubSpeechApis();
    const words: SpeechWord[] = [
      { word: "Hoy", startTime: 0, endTime: 0.24 },
      { word: "estudio", startTime: 0.28, endTime: 0.76 },
      { word: "una", startTime: 0.8, endTime: 0.92 },
      { word: "palabra", startTime: 0.96, endTime: 1.24 },
      { word: "nueva", startTime: 1.28, endTime: 1.44 },
    ];
    const invoke = vi.fn(async () => ({
      data: { url: "https://speech.example/audio.mp3", words },
      error: null,
    }));
    const { speak } = await freshSpeechWithSupabase({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: "test-user" } } },
          error: null,
        }),
      },
      functions: { invoke },
    });
    const onChar = vi.fn();
    speak("Hoy estudio una palabra nueva.", "es", 1, undefined, onChar);
    await vi.waitFor(() => expect(api.requestAnimationFrame).toHaveBeenCalledOnce());
    const audio = api.audios[0]!;
    audio.currentTime = 0.4;
    api.frameCallbacks.shift()?.(16);
    expect(onChar).toHaveBeenCalledWith([4, 11]);
    audio.currentTime = 1;
    api.frameCallbacks.shift()?.(32);
    expect(onChar).toHaveBeenLastCalledWith([16, 23]);
    audio.onended?.();
    expect(onChar.mock.calls.filter(([char]) => char === null)).toHaveLength(1);
    expect(api.cancelAnimationFrame).toHaveBeenCalledOnce();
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

  it("falls back once when the TTS function invocation times out", async () => {
    const api = stubSpeechApis();
    let invokedTimeout: number | undefined;
    const invoke = vi.fn(
      async (name: string, options: { timeout: number }) => {
        expect(name).toBe("speech");
        invokedTimeout = options.timeout;
        return { data: null, error: new Error("Function request timeout") };
      },
    );
    const { speak } = await freshSpeechWithSupabase({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: "test-user" } } },
          error: null,
        }),
      },
      functions: { invoke },
    });
    const onEnd = vi.fn();
    speak("喫茶店", "ja", 1, onEnd);
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    await vi.waitFor(() => expect(api.speakBrowser).toHaveBeenCalledOnce());
    expect(invokedTimeout).toBe(25_000);
    api.utterances[0]!.onend?.();
    api.utterances[0]!.onerror?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it("returns null when the ASR function invocation times out", async () => {
    stubAudioDecoding();
    let invokedTimeout: number | undefined;
    const invoke = vi.fn(
      async (name: string, options: { timeout: number }) => {
        expect(name).toBe("speech");
        invokedTimeout = options.timeout;
        return { data: null, error: new Error("Function request timeout") };
      },
    );
    const { transcribe } = await freshSpeechWithSupabase({
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: "test-user" } } },
          error: null,
        }),
      },
      functions: { invoke },
    });
    await expect(transcribe(new Blob(["audio"]), "ja")).resolves.toBeNull();
    expect(invoke).toHaveBeenCalledOnce();
    expect(invokedTimeout).toBe(30_000);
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

describe("speech playback lifecycle", () => {
  it("waits for the browser start, reports errors separately and ignores late events", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    const phases: string[] = [];
    const ended = vi.fn();
    const range = vi.fn();
    speak("きょう", "ja", 1, ended, range, (phase) => phases.push(phase));
    expect(phases).toEqual(["loading"]);
    const first = api.utterances[0];
    first.onstart?.();
    first.onerror?.();
    first.onend?.();
    first.onboundary?.({ charIndex: 0 });
    expect(phases).toEqual(["loading", "playing", "error"]);
    expect(ended).not.toHaveBeenCalled();
    expect(range.mock.calls).toEqual([[null]]);
    speak("きょう", "ja", 1, ended, undefined, (phase) => phases.push(phase));
    api.utterances[1].onstart?.();
    api.utterances[1].onend?.();
    expect(phases.slice(-3)).toEqual(["loading", "playing", "idle"]);
    expect(ended).toHaveBeenCalledOnce();
  });

  it("cancels before native speech starts without advancing or reporting a timeout", async () => {
    const api = stubSpeechApis();
    const { speak, stopSpeaking } = await freshSpeech();
    vi.useFakeTimers();
    const phases: string[] = [];
    const ended = vi.fn();
    speak("いえ", "ja", 1, ended, undefined, (phase) => phases.push(phase));
    api.cancel.mockClear();
    stopSpeaking();
    expect(api.cancel).toHaveBeenCalledOnce();
    api.utterances[0].onstart?.();
    api.utterances[0].onend?.();
    vi.advanceTimersByTime(40_000);
    expect(phases).toEqual(["loading", "idle"]);
    expect(ended.mock.calls).toEqual([[true]]);
  });

  it("reports silent engine startup failure instead of spinning forever", async () => {
    const api = stubSpeechApis();
    const { speak } = await freshSpeech();
    vi.useFakeTimers();
    const phases: string[] = [];
    speak("いえ", "ja", 1, undefined, undefined, (phase) => phases.push(phase));
    vi.advanceTimersByTime(10_000);
    api.utterances[0].onstart?.();
    expect(phases).toEqual(["loading", "error"]);
  });

  it("aborts an interrupted cloud load and ignores a late response", async () => {
    const api = stubSpeechApis();
    let resolve!: (value: unknown) => void;
    const invoke = vi.fn<(name: string, options: { signal: AbortSignal }) => Promise<unknown>>(() =>
      new Promise((done) => { resolve = done; }));
    const { speak, stopSpeaking } = await freshSpeechWithSupabase({
      auth: { getSession: async () => ({ data: { session: {} } }) }, functions: { invoke },
    });
    const phases: string[] = [];
    speak("まいあさ", "ja", 1, undefined, undefined, (phase) => phases.push(phase));
    await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(phases).toEqual(["loading"]);
    stopSpeaking();
    expect(invoke.mock.calls[0][1].signal.aborted).toBe(true);
    resolve({ data: { url: "https://speech.example/late.mp3" } });
    await Promise.resolve();
    expect(api.playCalls).toHaveLength(1); // unlock only
    expect(phases).toEqual(["loading", "idle"]);
  });
});

it("only starts browser fallback once if the media element errors and play rejects", async () => {
  const api = stubSpeechApis();
  const { speak } = await freshSpeechWithSupabase({
    auth: { getSession: async () => ({ data: { session: {} } }) },
    functions: { invoke: async () => ({ data: { url: "https://speech.example/broken.mp3" } }) },
  });
  const phases: string[] = [];
  speak("わたし", "ja", 1, undefined, undefined, (phase) => phases.push(phase));
  api.audios[0].play = () => {
    api.audios[0].onerror?.();
    return Promise.reject(new Error("unplayable"));
  };
  await vi.waitFor(() => expect(api.speakBrowser).toHaveBeenCalledOnce());
  expect(phases).toEqual(["loading"]);
  api.utterances[0].onstart?.();
  api.utterances[0].onend?.();
  expect(phases).toEqual(["loading", "playing", "idle"]);
});
