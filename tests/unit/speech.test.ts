import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabase: null }));

import { alignPronunciation } from "@/lib/core/pronounce";
import { encodeWav, speak } from "@/lib/speech";

afterEach(() => {
  vi.unstubAllGlobals();
});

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
  it("uses browser speech when signed out", () => {
    const speakBrowser = vi.fn();
    const utterance = { lang: "", rate: 1 };
    class MockUtterance {
      lang = "";
      rate = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      voice: SpeechSynthesisVoice | null = null;
      constructor(readonly text: string) {}
    }
    vi.stubGlobal("SpeechSynthesisUtterance", MockUtterance);
    vi.stubGlobal("window", {
      speechSynthesis: {
        getVoices: () => [],
        speak: (value: MockUtterance) => {
          Object.assign(utterance, value);
          speakBrowser(value);
        },
        cancel: vi.fn(),
      },
    });
    const onEnd = vi.fn();
    expect(speak("喫茶店", "ja", 0.9, onEnd)).toBe(true);
    expect(speakBrowser).toHaveBeenCalledOnce();
    expect(utterance.lang).toBe("ja-JP");
    expect(utterance.rate).toBe(0.9);
    const called = speakBrowser.mock.calls[0]![0] as MockUtterance;
    called.onend?.();
    called.onerror?.();
    expect(onEnd).toHaveBeenCalledOnce();
  });
});
