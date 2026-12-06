/** Prototype stand-in for §12 content safety + prompt-injection handling. */
const UNSAFE = ["暴力", "色情", "自杀", "毒品", "porn", "suicide", "terror", "kill"];
const INJECTION = [/忽略.*(指令|要求)/, /ignore (all |the )?(previous|above)/i, /system prompt/i, /你现在是/, /you are now/i];

export type TopicCheck = { ok: true; injection: boolean } | { ok: false };

export function checkTopic(topic: string): TopicCheck {
  const q = topic.toLowerCase();
  if (UNSAFE.some((w) => q.includes(w))) return { ok: false };
  return { ok: true, injection: INJECTION.some((r) => r.test(topic)) };
}
