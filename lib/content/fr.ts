import type { SampleText, Word } from "../types.ts";
import { POS } from "./pos.ts";

export const FR_WORDS: Record<string, Word> = {
  etre: { id: "etre", lemma: "être", pos: POS.v, gloss: { zh: "是", en: "to be" }, status: "mastered" },
  adorer: { id: "adorer", lemma: "adorer", pos: POS.v, gloss: { zh: "非常喜欢", en: "to love, adore" }, status: "new" },
  cafe: { id: "cafe", lemma: "café", pos: POS.n, gender: "m", gloss: { zh: "咖啡；咖啡馆", en: "coffee; café" }, status: "mastered" },
  matin: { id: "matin", lemma: "matin", pos: POS.n, gender: "m", gloss: { zh: "早上", en: "morning" }, status: "learning" },
  commander: { id: "commander", lemma: "commander", pos: POS.v, gloss: { zh: "点（菜），订购", en: "to order" }, status: "new",
    transfer: { zh: "不是英语 command（命令）；在餐厅点东西就用它。", en: "Not \"to command\" — it's what you do when ordering food." } },
  pain: { id: "pain", lemma: "pain", pos: POS.n, gender: "m", gloss: { zh: "面包", en: "bread" }, status: "learning",
    transfer: { zh: "不是英语 pain（疼痛），是面包。", en: "Not \"pain\" — it means bread." } },
  ilya: { id: "ilya", lemma: "il y a", pos: POS.exp, gloss: { zh: "有（存在）", en: "there is / are" }, status: "mastered" },
  petit: { id: "petit", lemma: "petit", pos: POS.a, gloss: { zh: "小的", en: "small" }, status: "learning" },
  dans: { id: "dans", lemma: "dans", pos: POS.prep, gloss: { zh: "在…里", en: "in" }, status: "mastered" },
  rue: { id: "rue", lemma: "rue", pos: POS.n, gender: "f", gloss: { zh: "街道", en: "street" }, status: "learning" },
  aimer: { id: "aimer", lemma: "aimer", pos: POS.v, gloss: { zh: "喜欢；爱", en: "to like; to love" }, status: "learning" },
  beaucoup: { id: "beaucoup", lemma: "beaucoup", pos: POS.adv, gloss: { zh: "很，很多", en: "a lot" }, status: "learning" },
  croissant: { id: "croissant", lemma: "croissant", pos: POS.n, gender: "m", gloss: { zh: "牛角面包", en: "croissant" }, status: "mastered" },
  eclair: { id: "eclair", lemma: "éclair", pos: POS.n, gender: "m", gloss: { zh: "闪电泡芙", en: "éclair" }, status: "new" },
  the: { id: "the", lemma: "thé", pos: POS.n, gender: "m", gloss: { zh: "茶", en: "tea" }, status: "learning" },
  preferer: { id: "preferer", lemma: "préférer", pos: POS.v, gloss: { zh: "更喜欢", en: "to prefer" }, status: "new" },
  toi: { id: "toi", lemma: "toi", pos: POS.pron, gloss: { zh: "你（重读）", en: "you (stressed)" }, status: "mastered" },
  chat: { id: "chat", lemma: "chat", pos: POS.n, gender: "m", gloss: { zh: "猫", en: "cat" }, status: "learning",
    mnemonic: { zh: "chat 末尾 t 不发音，读“沙”：沙发上的猫", en: "Silent t: say \"sha\" — the cat on the sha-fa (sofa)" } },
  noir: { id: "noir", lemma: "noir", pos: POS.a, gloss: { zh: "黑色的", en: "black" }, status: "learning" },
  canape: { id: "canape", lemma: "canapé", pos: POS.n, gender: "m", gloss: { zh: "沙发", en: "sofa" }, status: "new" },
  soir: { id: "soir", lemma: "soir", pos: POS.n, gender: "m", gloss: { zh: "晚上", en: "evening" }, status: "learning" },
  manger: { id: "manger", lemma: "manger", pos: POS.v, gloss: { zh: "吃", en: "to eat" }, status: "learning" },
  poisson: { id: "poisson", lemma: "poisson", pos: POS.n, gender: "m", gloss: { zh: "鱼", en: "fish" }, status: "learning",
    transfer: { zh: "poisson（鱼，双 s 读 s）≠ poison（毒药，单 s 读 z）。", en: "poisson (fish, ss = s) ≠ poison (poison, s = z)." } },
  eau: { id: "eau", lemma: "eau", pos: POS.n, gender: "f", gloss: { zh: "水", en: "water" }, status: "new" },
  moi: { id: "moi", lemma: "moi", pos: POS.pron, gloss: { zh: "我（重读）", en: "me (stressed)" }, status: "mastered" },
};

const focusBase = {
  themeNo: 7,
  title: { zh: "喜好表达与部分冠词", en: "Expressing likes & the partitive" },
  tags: {
    aimer: { zh: "aimer / adorer / préférer", en: "aimer / adorer / préférer" },
    part: { zh: "部分冠词", en: "partitive" },
  },
  explanation: {
    zh: "说喜好用 aimer（喜欢）、adorer（非常喜欢）、préférer（更喜欢），后面接带定冠词的名词：j'aime le café。说“吃/点一些”不可数的东西用部分冠词：du（阳性）、de la（阴性）、des（复数）：du pain。元音前 je 变 j'：j'adore。",
    en: "Use aimer (like), adorer (love), préférer (prefer) + definite article: j'aime le café. For \"some\" of something, use the partitive: du (m), de la (f), des (pl): du pain. Before a vowel, je becomes j': j'adore.",
  },
  mnemonic: {
    zh: "喜欢用 le，“来点”用 du；阳 du 阴 de la，复数用 des",
    en: "Liking takes le; \"some\" takes du — du (m), de la (f), des (pl)",
  },
  outputTask: { zh: "用 aimer 或 adorer 写一句：你喜欢喝什么？", en: "Write one sentence with aimer or adorer: what do you like to drink?" },
  outputMarker: ["aime", "adore", "préfère"],
  qa: [
    {
      q: { zh: "为什么是 J'aime le café，不是 J'aime du café？", en: "Why J'aime le café and not du café?" },
      a: { zh: "aimer、adorer、préférer 说的是“喜欢这一类东西”，用定冠词 le/la/les。吃喝“一些”时才用 du/de la：Je bois du café（我喝点咖啡）。", en: "aimer/adorer/préférer talk about a thing in general, so they take le/la/les. Use du/de la for \"some\": Je bois du café." },
      keys: ["du café", "du ", "aime le", "partitive"],
    },
    {
      q: { zh: "否定句里冠词要变吗？", en: "Does the article change in the negative?" },
      a: { zh: "喜欢类动词不变：Je n'aime pas le café。但“吃/喝一些”的 du 在否定时变 de：Je ne bois pas de café。", en: "Not with liking verbs: Je n'aime pas le café. But partitive du becomes de: Je ne bois pas de café." },
      keys: ["否定", "pas", "negative", "ne"],
    },
    {
      q: { zh: "J' 为什么有撇号？", en: "Why the apostrophe in J'?" },
      a: { zh: "je 后面接元音开头的词时省掉 e：je + aime → j'aime。le/la 也一样：l'eau。", en: "je drops its e before a vowel: je + aime → j'aime. Same for le/la: l'eau." },
      keys: ["j'", "撇号", "apostrophe", "elision"],
    },
  ],
};

export const FR_TEXTS: SampleText[] = [
  {
    id: "fr-coffee",
    lang: "fr",
    keywords: ["咖啡", "coffee", "café", "cafe"],
    topic: { zh: "咖啡", en: "Coffee" },
    genre: "diary",
    sentences: [
      { tokens: [{ s: "Je" }, { s: "suis", w: "etre", sil: [3] }, { s: "Léa" }, { s: "et", sil: [1] }, { s: "j'", join: true }, { s: "adore", w: "adorer", g: "aimer", sil: [4] }, { s: "le" }, { s: "café", w: "cafe" }, { s: ".", p: true }],
        tr: { zh: "我是莉娅，我超爱咖啡。", en: "I'm Léa and I love coffee." } },
      { tokens: [{ s: "Le" }, { s: "matin", w: "matin" }, { s: ",", p: true }, { s: "je" }, { s: "commande", w: "commander", sil: [7] }, { s: "un" }, { s: "café", w: "cafe" }, { s: "et", sil: [1] }, { s: "du", g: "part" }, { s: "pain", w: "pain" }, { s: ".", p: true }],
        tr: { zh: "早上，我点一杯咖啡和一些面包。", en: "In the morning, I order a coffee and some bread." } },
      { tokens: [{ s: "Il" }, { s: "y" }, { s: "a", w: "ilya" }, { s: "un" }, { s: "petit", w: "petit", sil: [4] }, { s: "café", w: "cafe" }, { s: "dans", w: "dans", sil: [3] }, { s: "la" }, { s: "rue", w: "rue", sil: [2] }, { s: ".", p: true }],
        tr: { zh: "街上有一家小咖啡馆。", en: "There's a little café on the street." } },
      { tokens: [{ s: "J'", join: true }, { s: "aime", w: "aimer", g: "aimer", sil: [3] }, { s: "beaucoup", w: "beaucoup", sil: [7] }, { s: "les", sil: [2] }, { s: "croissants", w: "croissant", sil: [8, 9] }, { s: "et", sil: [1] }, { s: "les", li: true }, { s: "éclairs", w: "eclair", sil: [6] }, { s: "du" }, { s: "café", w: "cafe" }, { s: ".", p: true }],
        tr: { zh: "我很喜欢这家咖啡馆的牛角面包和闪电泡芙。", en: "I really like the café's croissants and éclairs." } },
      { tokens: [{ s: "Paul" }, { s: "n'", join: true }, { s: "aime", w: "aimer", g: "aimer", sil: [3] }, { s: "pas", sil: [2] }, { s: "le" }, { s: "café", w: "cafe" }, { s: ",", p: true }, { s: "il" }, { s: "préfère", w: "preferer", g: "aimer", sil: [6] }, { s: "le" }, { s: "thé", w: "the" }, { s: ".", p: true }],
        tr: { zh: "保罗不喜欢咖啡，他更喜欢茶。", en: "Paul doesn't like coffee; he prefers tea." } },
      { tokens: [{ s: "Et", sil: [1] }, { s: "toi", w: "toi" }, { s: ",", p: true }, { s: "tu" }, { s: "aimes", w: "aimer", g: "aimer", sil: [3, 4] }, { s: "le" }, { s: "café", w: "cafe" }, { s: "?" }],
        tr: { zh: "你呢，你喜欢咖啡吗？", en: "And you, do you like coffee?" } },
    ],
    focus: {
      ...focusBase,
      exampleIdx: 1,
      exercises: [
        { kind: "cloze", prompt: "Je commande ___ pain.", options: ["du", "de la", "des"], answer: "du" },
        { kind: "cloze", prompt: "Tu ___ le café ?", options: ["aimes", "aime", "aiment"], answer: "aimes" },
        { kind: "order", parts: ["thé", "Il", "le", "préfère"], answer: ["Il", "préfère", "le", "thé"], joiner: " " },
        { kind: "transform", from: "J'aime le café.", instruction: { zh: "改成否定句", en: "Make it negative" }, answer: "Je n'aime pas le café." },
      ],
      outputSample: "J'adore le thé.",
    },
  },
  {
    id: "fr-cat",
    lang: "fr",
    keywords: ["猫", "cat", "chat", "宠物", "pet"],
    topic: { zh: "我的猫", en: "My cat" },
    genre: "intro",
    sentences: [
      { tokens: [{ s: "Minou" }, { s: "est", w: "etre", sil: [1, 2] }, { s: "un" }, { s: "chat", w: "chat", sil: [3] }, { s: "noir", w: "noir" }, { s: ".", p: true }],
        tr: { zh: "米努是一只黑猫。", en: "Minou is a black cat." } },
      { tokens: [{ s: "Il" }, { s: "adore", w: "adorer", g: "aimer", sil: [4] }, { s: "le" }, { s: "canapé", w: "canape" }, { s: ".", p: true }],
        tr: { zh: "它超爱沙发。", en: "He loves the sofa." } },
      { tokens: [{ s: "Le" }, { s: "soir", w: "soir" }, { s: ",", p: true }, { s: "il" }, { s: "mange", w: "manger", sil: [4] }, { s: "du", g: "part" }, { s: "poisson", w: "poisson" }, { s: ".", p: true }],
        tr: { zh: "晚上，它吃一些鱼。", en: "In the evening, he eats some fish." } },
      { tokens: [{ s: "Il" }, { s: "n'", join: true }, { s: "aime", w: "aimer", g: "aimer", sil: [3] }, { s: "pas", sil: [2] }, { s: "l'", join: true }, { s: "eau", w: "eau" }, { s: ".", p: true }],
        tr: { zh: "它不喜欢水。", en: "He doesn't like water." } },
      { tokens: [{ s: "Et", sil: [1] }, { s: "moi", w: "moi" }, { s: ",", p: true }, { s: "j'", join: true }, { s: "adore", w: "adorer", g: "aimer", sil: [4] }, { s: "les", sil: [2] }, { s: "chats", w: "chat", sil: [3, 4] }, { s: "!" }],
        tr: { zh: "而我呢，我超爱猫！", en: "And me, I love cats!" } },
    ],
    focus: {
      ...focusBase,
      exampleIdx: 2,
      exercises: [
        { kind: "cloze", prompt: "Il mange ___ poisson.", options: ["du", "de la", "des"], answer: "du" },
        { kind: "cloze", prompt: "Il n'aime pas ___ eau.", options: ["l'", "le", "la"], answer: "l'" },
        { kind: "transform", from: "Il aime le lait.", instruction: { zh: "改成否定句", en: "Make it negative" }, answer: "Il n'aime pas le lait." },
      ],
      outputSample: "J'aime le thé.",
    },
  },
];
