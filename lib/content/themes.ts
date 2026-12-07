import type { LangCode, Theme } from "../types";

type Row = [string, string, string, string, string, string];

const build = (rows: Row[], stage1End: number): Theme[] =>
  rows.map(([zh, en, points, gzh, gen, level], i) => ({
    no: i + 1,
    title: { zh, en },
    points,
    goal: { zh: gzh, en: gen },
    level,
    stage: i + 1 <= stage1End ? 1 : 2,
  }));

const ja: Row[] = [
  ["名词句", "Noun sentences", "〜は〜です／じゃありません／ですか；の", "说出姓名、身份、来自哪里", "Say your name, role, where you're from", "N5"],
  ["指示词与索取", "Demonstratives & asking", "これ・それ・あれ；この・その・あの；ここ・そこ；〜をください", "指着东西买、问是什么", "Point and buy, ask what things are", "N5"],
  ["数字、时间、价格", "Numbers, time, prices", "数词；〜時〜分；いくら；〜から〜まで", "问价、说时间", "Ask prices, tell the time", "N5"],
  ["い形容词", "i-adjectives", "肯定、否定（〜くない）、修饰名词", "描述事物", "Describe things", "N5"],
  ["な形容词与好恶", "na-adjectives & likes", "〜な＋名词；〜が好き／嫌い／上手／下手", "说喜好和擅长", "Say what you like and are good at", "N5"],
  ["动词ます形", "Verbs: ます form", "〜ます／〜ません；を；で；へ／に", "说日常活动", "Talk about daily activities", "N5"],
  ["存在与位置", "Existence & location", "あります／います；上・下・中・前・後ろ", "描述东西在哪", "Say where things are", "N5"],
  ["过去", "Past tense", "〜ました／〜ませんでした；〜かったです", "说昨天和周末", "Talk about yesterday and weekends", "N5"],
  ["邀请与愿望", "Invitations & wishes", "〜ませんか；〜ましょう；〜たい", "约人、说想做什么", "Invite people, say what you want to do", "N5"],
  ["て形与请求", "te-form & requests", "动词三类；て形；〜てください", "提请求、按顺序叙述", "Make requests, narrate in order", "N5"],
  ["进行与状态", "Progressive & states", "〜ています", "说正在做什么、住在哪", "Say what you're doing, where you live", "N5"],
  ["许可与禁止", "Permission & prohibition", "〜てもいいですか；〜てはいけません", "问能不能", "Ask if something is OK", "N5"],
  ["ない形与义务", "nai-form & obligation", "〜ないでください；〜なければなりません", "说必须和不必", "Say must / need not", "N5"],
  ["辞书形", "Dictionary form", "〜ことができます；〜前に", "说能力和爱好", "Talk about abilities and hobbies", "N5"],
  ["た形与经历", "ta-form & experience", "〜たことがあります；〜たり〜たり", "说经历", "Talk about experiences", "N5"],
  ["普通体", "Plain style", "普通形；朋友间对话", "和朋友聊天", "Chat with friends", "N5"],
  ["比较", "Comparison", "〜より〜のほうが；〜がいちばん", "做比较", "Compare things", "N5"],
  ["引用与想法", "Quoting & opinions", "〜と思います；〜と言いました", "表达观点、转述", "Give opinions, report speech", "N5"],
  ["名词修饰从句", "Relative clauses", "普通形＋名词", "更具体地描述人和事", "Describe people and things precisely", "N5"],
  ["时间、理由、转折", "Time, reason, contrast", "〜とき；〜から；〜が／けど", "解释原因", "Explain reasons", "N5"],
  ["可能形", "Potential form", "〜られる／〜える", "说会不会、能不能", "Say what you can do", "N4"],
  ["意志形与计划", "Volitional & plans", "〜よう；〜つもりです", "说计划", "Talk about plans", "N4"],
  ["条件", "Conditionals", "〜たら；〜ば；〜と", "做假设", "Make hypotheses", "N4"],
  ["授受", "Giving & receiving", "あげる・もらう・くれる", "说帮忙和送礼", "Talk about favors and gifts", "N4"],
  ["推测与传闻", "Guessing & hearsay", "〜そうです；〜ようです；〜らしい", "表达推测", "Express guesses", "N4"],
  ["被动", "Passive", "〜られる", "叙述被动的事", "Describe things done to you", "N4"],
  ["使役", "Causative", "〜させる；〜させられる", "说让谁做什么", "Say who makes whom do what", "N4"],
  ["敬语入门", "Intro to keigo", "常用尊敬语、谦让语", "礼貌场合的基本应对", "Handle polite situations", "N4"],
];

const es: Row[] = [
  ["ser 与自我介绍", "ser & introductions", "ser；阴阳性；el/la/un/una", "说出姓名、国籍、职业", "Say name, nationality, job", "A1"],
  ["复数与形容词一致", "Plurals & agreement", "名词复数；形容词性数一致", "描述人和物", "Describe people and things", "A1"],
  ["estar 与位置、状态", "estar: place & state", "estar；ser 与 estar", "说在哪、感觉如何", "Say where you are, how you feel", "A1"],
  ["hay、数字与价格", "hay, numbers, prices", "hay；0–100；¿Cuánto cuesta?", "问价、说数量", "Ask prices, say quantities", "A1"],
  ["-ar 动词", "-ar verbs", "规则 -ar 动词现在时", "说日常活动", "Talk about daily activities", "A1"],
  ["-er、-ir 动词与疑问词", "-er/-ir verbs & questions", "-er/-ir 现在时；qué、dónde、cuándo", "提问", "Ask questions", "A1"],
  ["gustar 结构", "gustar", "me gusta / me gustan；encantar", "说喜好", "Say what you like", "A1"],
  ["常用不规则动词", "Common irregular verbs", "tener、ir、hacer、querer、poder", "说拥有、想要、能做", "Say have, want, can", "A1"],
  ["近将来与时间", "Near future & time", "ir a + 不定式", "说计划", "Talk about plans", "A1"],
  ["反身动词", "Reflexive verbs", "levantarse、ducharse", "说作息", "Describe your routine", "A1"],
  ["直接宾语代词", "Direct object pronouns", "lo、la、los、las", "避免重复名词", "Avoid repeating nouns", "A1"],
  ["现在进行时", "Present progressive", "estar + 现在分词", "说正在做什么", "Say what you're doing now", "A1"],
  ["比较", "Comparison", "más / menos … que；tan … como", "做比较", "Compare things", "A1"],
  ["简单过去时（规则）", "Preterite (regular)", "pretérito indefinido", "说昨天做了什么", "Say what you did yesterday", "A2"],
  ["简单过去时（不规则）", "Preterite (irregular)", "ser/ir、tener、hacer", "讲一次经历", "Tell about an experience", "A2"],
  ["未完成过去时", "Imperfect", "pretérito imperfecto", "描述过去的习惯", "Describe past habits", "A2"],
  ["两种过去时的对比", "Preterite vs imperfect", "indefinido + imperfecto", "讲一个故事", "Tell a story", "A2"],
  ["间接宾语代词", "Indirect object pronouns", "le、les；se lo", "说给谁、为谁", "Say to/for whom", "A2"],
  ["现在完成时", "Present perfect", "haber + 过去分词", "说经历过什么", "Talk about experiences", "A2"],
  ["命令式", "Imperative", "tú 的肯定和否定命令", "提请求、给建议", "Make requests, give advice", "A2"],
  ["将来时", "Future", "简单将来时", "说将来和推测", "Talk about the future", "B1-"],
  ["条件式", "Conditional", "简单条件式", "礼貌地提要求", "Make polite requests", "B1-"],
  ["虚拟式入门", "Intro to subjunctive", "quiero que、ojalá", "表达愿望和建议", "Express wishes", "B1-"],
  ["por 与 para", "por vs para", "两者的主要用法", "说原因、目的", "Say reasons and purposes", "B1-"],
];

const fr: Row[] = [
  ["être 与自我介绍", "être & introductions", "être；阴阳性；le/la/un/une", "说出姓名、国籍、职业", "Say name, nationality, job", "A1"],
  ["avoir 与否定", "avoir & negation", "avoir；ne … pas", "说拥有和否定", "Say what you have / don't", "A1"],
  ["形容词", "Adjectives", "性数一致与位置", "描述人和物", "Describe people and things", "A1"],
  ["-er 动词", "-er verbs", "规则 -er 动词现在时", "说日常活动", "Talk about daily activities", "A1"],
  ["疑问句", "Questions", "三种疑问形式；qui、où、quand", "提问", "Ask questions", "A1"],
  ["il y a、数字与价格", "il y a, numbers, prices", "il y a；0–100；ça coûte combien", "问价、说数量", "Ask prices, say quantities", "A1"],
  ["喜好与部分冠词", "Likes & partitive", "aimer / adorer；du、de la、des", "说喜好、点餐", "Say likes, order food", "A1"],
  ["常用不规则动词", "Common irregular verbs", "aller、faire、venir、prendre", "说去哪、想做什么", "Say where you go, what you want", "A1"],
  ["地点介词", "Place prepositions", "à、en、au、chez", "说去哪里、在哪里", "Say where to / where at", "A1"],
  ["近将来与时间", "Near future & time", "aller + 不定式", "说计划", "Talk about plans", "A1"],
  ["代词式动词", "Pronominal verbs", "se lever、s'appeler", "说作息", "Describe your routine", "A1"],
  ["主有与指示形容词", "Possessives & demonstratives", "mon/ma/mes；ce/cette/ces", "说\"我的\"\"这个\"", "Say \"my\" and \"this\"", "A1"],
  ["复合过去时（avoir）", "Passé composé (avoir)", "passé composé + avoir", "说昨天做了什么", "Say what you did yesterday", "A2"],
  ["复合过去时（être）", "Passé composé (être)", "être 动词；过去分词配合", "说去了哪里", "Say where you went", "A2"],
  ["直接宾语代词", "Direct object pronouns", "le、la、les", "避免重复名词", "Avoid repeating nouns", "A2"],
  ["未完成过去时", "Imperfect", "imparfait", "描述过去的习惯", "Describe past habits", "A2"],
  ["两种过去时的对比", "PC vs imparfait", "passé composé + imparfait", "讲一个故事", "Tell a story", "A2"],
  ["间接宾语代词与 y、en", "lui, leur, y, en", "lui、leur；y；en", "说给谁、去那里", "Say to whom, there, some", "A2"],
  ["比较", "Comparison", "plus / moins / aussi … que", "做比较", "Compare things", "A2"],
  ["命令式", "Imperative", "肯定和否定命令", "提请求、给建议", "Make requests, give advice", "A2"],
  ["简单将来时", "Simple future", "futur simple", "说将来", "Talk about the future", "B1-"],
  ["条件式", "Conditional", "conditionnel présent", "礼貌地提要求", "Make polite requests", "B1-"],
  ["关系代词", "Relative pronouns", "qui、que、où", "更具体地描述", "Describe precisely", "B1-"],
  ["虚拟式入门", "Intro to subjunctive", "il faut que、je veux que", "表达必要和愿望", "Express necessity and wishes", "B1-"],
];

export const THEMES: Record<LangCode, Theme[]> = {
  ja: build(ja, 20),
  es: build(es, 13),
  fr: build(fr, 12),
};

/** can-do tasks unlocked at a theme station */
export const CAN_DO: Record<LangCode, { theme: number; title: { zh: string; en: string } }[]> = {
  ja: [
    { theme: 1, title: { zh: "自我介绍 30 秒", en: "30-second self-intro" } },
    { theme: 3, title: { zh: "问价、说时间", en: "Ask prices, tell time" } },
    { theme: 5, title: { zh: "说爱好", en: "Talk about hobbies" } },
    { theme: 8, title: { zh: "描述周末", en: "Describe your weekend" } },
    { theme: 21, title: { zh: "点餐", en: "Order food" } },
    { theme: 23, title: { zh: "问路", en: "Ask for directions" } },
    { theme: 24, title: { zh: "约时间", en: "Make plans" } },
  ],
  es: [
    { theme: 1, title: { zh: "自我介绍 30 秒", en: "30-second self-intro" } },
    { theme: 4, title: { zh: "问价、说数量", en: "Ask prices" } },
    { theme: 7, title: { zh: "说爱好", en: "Talk about hobbies" } },
    { theme: 9, title: { zh: "说计划", en: "Talk about plans" } },
    { theme: 15, title: { zh: "点餐", en: "Order food" } },
    { theme: 20, title: { zh: "问路", en: "Ask for directions" } },
  ],
  fr: [
    { theme: 1, title: { zh: "自我介绍 30 秒", en: "30-second self-intro" } },
    { theme: 6, title: { zh: "问价、说数量", en: "Ask prices" } },
    { theme: 7, title: { zh: "点餐", en: "Order food" } },
    { theme: 10, title: { zh: "说计划", en: "Talk about plans" } },
    { theme: 17, title: { zh: "讲一段经历", en: "Tell an experience" } },
    { theme: 20, title: { zh: "问路", en: "Ask for directions" } },
  ],
};

export const CURRENT_THEME: Record<LangCode, number> = { ja: 6, es: 7, fr: 7 };
