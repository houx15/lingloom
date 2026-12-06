import type { LangCode } from "../types";

export type PQ = { theme: number; prompt: string; options: string[]; answer: string };

export const PLACEMENT: Record<LangCode, PQ[]> = {
  ja: [
    { theme: 1, prompt: "私＿学生です。", options: ["は", "を", "で"], answer: "は" },
    { theme: 2, prompt: "すみません、これ＿ください。", options: ["を", "は", "で"], answer: "を" },
    { theme: 3, prompt: "このコーヒーは＿ですか。（多少钱 / how much）", options: ["いくら", "いつ", "どこ"], answer: "いくら" },
    { theme: 4, prompt: "このケーキは＿。（不好吃 / not tasty）", options: ["おいしくないです", "おいしいじゃないです", "おいしくです"], answer: "おいしくないです" },
    { theme: 5, prompt: "私は音楽＿好きです。", options: ["が", "を", "で"], answer: "が" },
    { theme: 6, prompt: "毎朝パン＿食べます。", options: ["を", "が", "へ"], answer: "を" },
    { theme: 7, prompt: "机の上に本＿あります。", options: ["が", "を", "で"], answer: "が" },
    { theme: 8, prompt: "昨日、映画を＿。", options: ["見ました", "見ます", "見ません"], answer: "見ました" },
  ],
  es: [
    { theme: 1, prompt: "Yo ___ estudiante.", options: ["soy", "estoy", "es"], answer: "soy" },
    { theme: 2, prompt: "Las casas son ___.", options: ["blancas", "blanco", "blancos"], answer: "blancas" },
    { theme: 3, prompt: "Madrid ___ en España.", options: ["está", "es", "hay"], answer: "está" },
    { theme: 4, prompt: "___ un café cerca de aquí.", options: ["Hay", "Está", "Es"], answer: "Hay" },
    { theme: 5, prompt: "Yo ___ español.", options: ["hablo", "habla", "hablar"], answer: "hablo" },
    { theme: 6, prompt: "¿Dónde ___ tú?", options: ["vives", "vive", "vivo"], answer: "vives" },
    { theme: 7, prompt: "Me ___ los gatos.", options: ["gustan", "gusta", "gusto"], answer: "gustan" },
    { theme: 8, prompt: "Yo ___ dos hermanos.", options: ["tengo", "tiene", "tener"], answer: "tengo" },
  ],
  fr: [
    { theme: 1, prompt: "Je ___ étudiant.", options: ["suis", "es", "est"], answer: "suis" },
    { theme: 2, prompt: "Je n'ai ___ de voiture.", options: ["pas", "ne", "non"], answer: "pas" },
    { theme: 3, prompt: "Une maison ___.", options: ["blanche", "blanc", "blancs"], answer: "blanche" },
    { theme: 4, prompt: "Nous ___ français.", options: ["parlons", "parlez", "parle"], answer: "parlons" },
    { theme: 5, prompt: "___ habites-tu ?", options: ["Où", "Qui", "Que"], answer: "Où" },
    { theme: 6, prompt: "Il y ___ un café ici.", options: ["a", "est", "as"], answer: "a" },
    { theme: 7, prompt: "Je voudrais ___ eau.", options: ["de l'", "du", "des"], answer: "de l'" },
    { theme: 8, prompt: "Demain, je ___ à Paris.", options: ["vais", "va", "allons"], answer: "vais" },
  ],
};

/** §5.2 — adaptive: stop after two consecutive wrong themes; start at the first wrong one. */
export function placementStart(results: { theme: number; ok: boolean }[]): { start: number; stop: boolean } {
  for (let i = 1; i < results.length; i++) {
    if (!results[i].ok && !results[i - 1].ok) return { start: results[i - 1].theme, stop: true };
  }
  const firstWrong = results.find((r) => !r.ok);
  return { start: firstWrong ? firstWrong.theme : (results.at(-1)?.theme ?? 0) + 1, stop: false };
}
