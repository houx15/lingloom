import type { GrammarQA } from "./types";

export function answerFor(qa: GrammarQA[] | undefined, question: string): GrammarQA | null {
  const normalized = question.toLocaleLowerCase();
  let best: GrammarQA | null = null;
  let bestScore = 0;
  for (const item of qa ?? []) {
    const score = item.keys.filter((key) => normalized.includes(key.toLocaleLowerCase())).length;
    if (score > bestScore) {
      best = item;
      bestScore = score;
    }
  }
  return best;
}
