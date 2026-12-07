export const POS = {
  n: { zh: "名词", en: "noun" },
  nAdv: { zh: "名词；副词", en: "noun; adverb" },
  v: { zh: "动词", en: "verb" },
  a: { zh: "形容词", en: "adjective" },
  adv: { zh: "副词", en: "adverb" },
  pron: { zh: "代词", en: "pronoun" },
  exp: { zh: "表达", en: "expression" },
  prep: { zh: "介词", en: "preposition" },
};

export type CoarsePosClass = "noun" | "verb" | "adjective" | "adverb" | "other";

const POS_LABEL_CLASSES: Record<string, CoarsePosClass> = {
  noun: "noun",
  nouns: "noun",
  n: "noun",
  名词: "noun",
  动词: "verb",
  verb: "verb",
  verbs: "verb",
  v: "verb",
  形容词: "adjective",
  adjective: "adjective",
  adjectives: "adjective",
  adj: "adjective",
  副词: "adverb",
  adverb: "adverb",
  adverbs: "adverb",
  adv: "adverb",
  代词: "other",
  pronoun: "other",
  pronouns: "other",
  pron: "other",
  介词: "other",
  preposition: "other",
  prepositions: "other",
  prep: "other",
  表达: "other",
  expression: "other",
  expressions: "other",
  助词: "other",
  particle: "other",
  particles: "other",
  限定词: "other",
  determiner: "other",
  determiners: "other",
  连词: "other",
  conjunction: "other",
  conjunctions: "other",
  从属连词: "other",
  "subordinating conjunction": "other",
};

function splitPosLabel(label: string): string[] {
  return label
    .split(/[,，;；\/／、|＋+&]|\s+and\s+|\s+or\s+|[和与及]/iu)
    .map((part) =>
      part.trim().toLowerCase()
        .replace(/^[()\[\]{}（）【】]+|[()\[\]{}（）【】]+$/gu, "")
        .trim()
        .replace(/\.$/u, "")
    )
    .filter(Boolean);
}

export function coarsePosFromAnalyzer(pos: string): CoarsePosClass {
  if (pos === "NOUN" || pos === "PROPN") return "noun";
  if (pos === "VERB" || pos === "AUX") return "verb";
  if (pos === "ADJ") return "adjective";
  if (pos === "ADV") return "adverb";
  return "other";
}

export function posLabelClasses(pos?: { zh?: string; en?: string }): {
  classes: CoarsePosClass[];
  fullyMapped: boolean;
} {
  const labels = [pos?.en, pos?.zh].filter((label): label is string => Boolean(label?.trim()));
  const classes = new Set<CoarsePosClass>();
  let fullyMapped = labels.length > 0;
  for (const label of labels) {
    const parts = splitPosLabel(label);
    if (parts.length === 0) {
      fullyMapped = false;
      continue;
    }
    for (const part of parts) {
      const posClass = POS_LABEL_CLASSES[part];
      if (posClass) classes.add(posClass);
      else fullyMapped = false;
    }
  }
  return { classes: [...classes], fullyMapped: fullyMapped && classes.size > 0 };
}

export function dictionaryPosMatches(
  pos: { zh?: string; en?: string } | undefined,
  tokenPosClass: CoarsePosClass | undefined,
): boolean {
  if (!tokenPosClass) return true;
  const mapped = posLabelClasses(pos);
  return !mapped.fullyMapped || mapped.classes.includes(tokenPosClass);
}

export function posLabelsOverlap(
  left: { zh?: string; en?: string } | undefined,
  right: { zh?: string; en?: string } | undefined,
): boolean {
  const leftClasses = posLabelClasses(left).classes;
  const rightClasses = posLabelClasses(right).classes;
  return leftClasses.some((posClass) => rightClasses.includes(posClass));
}
