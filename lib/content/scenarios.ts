import type { L10n, LangCode } from "../types";

export type Turn = { ai: string; tr: L10n; hint: string; newWord?: { w: string; gloss: L10n } };

export const SCENARIOS: { id: string; title: L10n; emoji: string; unlock: number }[] = [
  { id: "intro", title: { zh: "自我介绍", en: "Introduce yourself" }, emoji: "👋", unlock: 0 },
  { id: "hobby", title: { zh: "聊爱好", en: "Hobbies" }, emoji: "🎨", unlock: 0 },
  { id: "order", title: { zh: "点餐", en: "Ordering food" }, emoji: "☕", unlock: 0 },
  { id: "way", title: { zh: "问路", en: "Asking the way" }, emoji: "🧭", unlock: 0 },
  { id: "plan", title: { zh: "约时间", en: "Making plans" }, emoji: "📅", unlock: 0 },
  { id: "weekend", title: { zh: "聊周末", en: "Your weekend" }, emoji: "🌤", unlock: 0 },
];

export const SCRIPTS: Record<LangCode, Turn[]> = {
  ja: [
    { ai: "こんにちは！私はユキです。お名前は？", tr: { zh: "你好！我是由纪。你叫什么名字？", en: "Hi! I'm Yuki. What's your name?" }, hint: "私はウェイです。" },
    { ai: "ウェイさん、どこから来ましたか。", tr: { zh: "小伟，你是从哪里来的？", en: "Where are you from?" }, hint: "中国から来ました。", newWord: { w: "どこ", gloss: { zh: "哪里", en: "where" } } },
    { ai: "そうですか。何が好きですか。", tr: { zh: "这样啊。你喜欢什么？", en: "I see. What do you like?" }, hint: "コーヒーが好きです。" },
    { ai: "いいですね！私もコーヒーが大好きです。", tr: { zh: "真好！我也非常喜欢咖啡。", en: "Nice! I love coffee too." }, hint: "" },
  ],
  es: [
    { ai: "¡Hola! Soy Lucía. ¿Y tú?", tr: { zh: "你好！我是露西娅。你呢？", en: "Hi! I'm Lucía. And you?" }, hint: "Soy Wei." },
    { ai: "Encantada, Wei. ¿De dónde eres?", tr: { zh: "很高兴认识你，小伟。你是哪里人？", en: "Nice to meet you, Wei. Where are you from?" }, hint: "Soy de China.", newWord: { w: "encantada", gloss: { zh: "很高兴认识你（女性说）", en: "pleased to meet you (said by a woman)" } } },
    { ai: "¡Qué interesante! ¿Qué te gusta?", tr: { zh: "真有意思！你喜欢什么？", en: "How interesting! What do you like?" }, hint: "Me gusta mucho el café." },
    { ai: "¡A mí también me gusta el café!", tr: { zh: "我也喜欢咖啡！", en: "I like coffee too!" }, hint: "" },
  ],
  fr: [
    { ai: "Bonjour ! Je suis Camille. Et toi ?", tr: { zh: "你好！我是卡米尔。你呢？", en: "Hello! I'm Camille. And you?" }, hint: "Je suis Wei." },
    { ai: "Enchantée, Wei ! Tu es de quel pays ?", tr: { zh: "很高兴认识你，小伟！你是哪个国家的？", en: "Nice to meet you, Wei! Which country are you from?" }, hint: "Je suis de Chine.", newWord: { w: "pays", gloss: { zh: "国家", en: "country" } } },
    { ai: "Super ! Qu'est-ce que tu aimes ?", tr: { zh: "太好了！你喜欢什么？", en: "Great! What do you like?" }, hint: "J'aime le thé." },
    { ai: "Moi aussi, j'adore le thé !", tr: { zh: "我也超爱茶！", en: "Me too, I love tea!" }, hint: "" },
  ],
};
