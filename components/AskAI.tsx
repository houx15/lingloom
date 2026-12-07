"use client";
import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import type {
  GrammarFocus,
  GrammarQA,
  LangCode,
  L10n,
  Sentence,
} from "@/lib/types";
import { answerFor } from "@/lib/askai";
import { askAI, type AiExample } from "@/lib/ai";
import { useL } from "@/lib/l10n";
import { useApp } from "@/lib/store";
import { Mascot } from "./Mascot";
import { Button, Sheet } from "./ui";

type Message = { id: number; from: "user" | "assistant"; text: string; live?: boolean; examples?: AiExample[] };

export function AskAI({
  open,
  onClose,
  focus,
  lang,
  sentences,
  prefill,
}: {
  open: boolean;
  onClose: () => void;
  focus: GrammarFocus;
  lang: LangCode;
  sentences: Sentence[];
  prefill?: string;
}) {
  const t = useTranslations("askai");
  const common = useTranslations("common");
  const L = useL();
  const uiLang = useApp((state) => state.uiLang);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [thinking, setThinking] = useState(false);
  const nextId = useRef(0);
  const autoSent = useRef<string | undefined>(undefined);
  const timer = useRef<number | undefined>(undefined);
  const generation = useRef(0);

  useEffect(() => {
    if (!open) {
      generation.current += 1;
      if (timer.current !== undefined) window.clearTimeout(timer.current);
      timer.current = undefined;
      setInput("");
      setMessages([]);
      setThinking(false);
      autoSent.current = undefined;
      return;
    }
    if (prefill && autoSent.current !== prefill) {
      autoSent.current = prefill;
      ask(prefill);
    }
  // ask is intentionally excluded so an opened panel sends a prefill only once.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill]);

  const ask = async (question: string, preset?: GrammarQA) => {
    const clean = question.trim();
    if (!clean || thinking || !open) return;
    const currentGeneration = generation.current;
    const id = nextId.current++;
    setMessages((items) => [...items, { id, from: "user", text: clean }]);
    setInput("");
    setThinking(true);

    const live = preset
      ? null
      : await askAI(lang, uiLang, focus, clean, sentences);
    if (currentGeneration !== generation.current) return;
    if (live) {
      setMessages((items) => [...items, {
        id: nextId.current++,
        from: "assistant",
        text: live.answer,
        live: true,
        examples: live.examples,
      }]);
      setThinking(false);
      return;
    }

    timer.current = window.setTimeout(() => {
      if (currentGeneration !== generation.current) return;
      const match = preset ?? answerFor(focus.qa, clean);
      const fallback: L10n = {
        zh: "原型阶段还没接入模型；正式版会结合当前句子实时回答。可以先试试上面的常见问题。",
        en: "The prototype isn't connected to a model yet. The full version will answer using the current sentence; try one of the suggested questions for now.",
      };
      setMessages((items) => [...items, { id: nextId.current++, from: "assistant", text: match ? L(match.a) : L(fallback) }]);
      setThinking(false);
      timer.current = undefined;
    }, 600);
  };

  return (
    <Sheet open={open} onClose={onClose}>
      <div className="flex items-center gap-3">
        <Mascot mood="thinking" size={40} />
        <div>
          <h3 className="text-lg font-semibold">{t("title")}</h3>
          {(!messages.some((message) => message.live) || messages.some((message) => message.from === "assistant" && !message.live)) && (
            <p className="text-xs text-ink-3">{t("caption")}</p>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {(focus.qa ?? []).map((item, i) => (
          <button key={`${i}-${item.keys[0]}`} onClick={() => ask(L(item.q), item)} disabled={thinking} className="min-h-11 rounded-2xl bg-grammar-soft px-3 text-left text-sm text-grammar-ink disabled:opacity-50">
            {L(item.q)}
          </button>
        ))}
      </div>
      <div className="mt-4 max-h-56 space-y-2 overflow-y-auto">
        {messages.map((message) => (
          message.from === "user" ? (
            <p key={message.id} className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-2xl bg-ink px-3 py-2 text-sm text-surface">
              {message.text}
            </p>
          ) : (
            <div key={message.id} className="max-w-[90%] rounded-2xl bg-surface-2 px-3 py-2 text-sm text-ink">
              <span className="mb-1 inline-flex rounded-chip bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                {common(message.live ? "aiBadge" : "exampleBadge")}
              </span>
              <p className="whitespace-pre-wrap">{message.text}</p>
              {message.examples && message.examples.length > 0 && (
                <div className="mt-2 border-t border-line pt-2">
                  <p className="mb-1 text-xs font-semibold text-ink-2">{t("examples")}</p>
                  {message.examples.map((example, index) => (
                    <p key={`${message.id}-${index}`} className="mt-1 whitespace-pre-wrap">
                      <span className="font-medium">{example.s}</span>
                      <span className="text-ink-2"> — {example.tr}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          )
        ))}
        {thinking && (
          <div className="flex items-center gap-2 text-sm text-ink-3">
            <Mascot mood="thinking" size={24} />
            <span>{t("thinking")}</span>
          </div>
        )}
      </div>
      <form className="mt-3 flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); ask(input); }}>
        <textarea value={input} onChange={(event) => setInput(event.target.value)} rows={2} placeholder={t("placeholder")} className="min-h-11 flex-1 resize-none rounded-2xl border border-line bg-surface p-3 text-sm outline-none focus:border-grammar-ink" />
        <Button type="submit" tone="grammar" className="h-11 min-h-11 w-12 px-0" disabled={!input.trim() || thinking} aria-label={t("send")}><Send size={18} /></Button>
      </form>
    </Sheet>
  );
}
