import type { Breakdown, BreakdownPart, GrammarQA } from "../types.ts";

const P = {
  wa: { s: "は", reading: "wa", role: "particle", label: { zh: "は：主题", en: "は: topic" }, note: { zh: "写作 は，读作 wa。标出“这句话说的是…”，可以理解成“至于…”。", en: "Written は, read wa. Marks what the sentence is about — \"as for…\"." } },
  wo: { s: "を", reading: "o", role: "particle", label: { zh: "を：对象", en: "を: object" }, note: { zh: "读作 o。前面是动作直接作用的东西：喝什么？买什么？", en: "Read o. What comes before it is what the action is done to: drink what? buy what?" } },
  de: { s: "で", role: "particle", label: { zh: "で：动作场所", en: "で: place of action" }, note: { zh: "在哪里做这个动作。后面接的是“做事”的动词（买、吃、读），不接“去、来”。", en: "Where the action happens. Followed by doing-verbs (buy, eat, read), not by go/come." } },
  he: { s: "へ", reading: "e", role: "particle", label: { zh: "へ：方向", en: "へ: direction" }, note: { zh: "写作 へ，读作 e。朝着某处移动，只配 行く・来る・帰る 这类移动动词。", en: "Written へ, read e. Movement toward a place; only with motion verbs like 行く・来る・帰る." } },
  no: { s: "の", role: "particle", label: { zh: "の：的", en: "の: 's / of" }, note: { zh: "名词＋の＋名词＝“…的…”，前面修饰后面。", en: "Noun + の + noun = \"noun's noun\"; the first describes the second." } },
} satisfies Record<string, BreakdownPart>;

export const JA_COFFEE_BREAKDOWNS: Breakdown[] = [
  {
    sentenceIdx: 0,
    parts: [
      { s: "私", reading: "わたし", role: "topic", label: { zh: "主题：我", en: "Topic: I" }, note: { zh: "这句话在说谁。", en: "Who the sentence is about." } },
      P.wa,
      { s: "毎朝", reading: "まいあさ", role: "time", label: { zh: "时间：每天早上", en: "Time: every morning" }, note: { zh: "毎朝、毎日 这类时间词后面不加助词。", en: "Time words like 毎朝・毎日 take no particle." } },
      { s: "コーヒー", role: "object", label: { zh: "对象：咖啡", en: "Object: coffee" }, note: { zh: "被喝的东西。", en: "The thing being drunk." } },
      P.wo,
      { s: "飲みます", reading: "のみます", role: "verb", label: { zh: "动词：喝（ます形）", en: "Verb: drink (ます form)" }, note: { zh: "飲む → 飲みます：词尾 む 换成 み，再加 ます。表示礼貌的现在或习惯。", en: "飲む → 飲みます: change the final む to み and add ます. Polite present / habit." } },
    ],
    pattern: { zh: "〔主题〕は ＋〔时间〕＋〔对象〕を ＋〔动词〕ます", en: "[topic] は + [time] + [object] を + [verb]ます" },
    steps: [
      { zh: "先看句尾：飲みます（喝）。日语的动词总在最后。", en: "Start at the end: 飲みます (drink). The verb always comes last." },
      { zh: "往前找 を：を 前面的 コーヒー 就是“喝”的对象。", en: "Find を: コーヒー right before it is what gets drunk." },
      { zh: "再看 は：私 是这句话的主题；毎朝 是时间，放在主题之后。", en: "Then は: 私 is the topic; 毎朝 is the time, placed after the topic." },
      { zh: "按中文语序重排：我 / 每天早上 / 喝 / 咖啡。", en: "Rearrange into English order: I / drink / coffee / every morning." },
    ],
    examples: [
      { s: "私は毎晩お茶を飲みます。", tr: { zh: "我每天晚上喝茶。", en: "I drink tea every night." }, hi: "を" },
      { s: "兄は毎日新聞を読みます。", tr: { zh: "哥哥每天看报纸。", en: "My brother reads the newspaper every day." }, hi: "を" },
      { s: "母は毎朝パンを食べます。", tr: { zh: "妈妈每天早上吃面包。", en: "My mother eats bread every morning." }, hi: "を" },
    ],
  },
  {
    sentenceIdx: 1,
    parts: [
      { s: "家", reading: "いえ", role: "modifier", label: { zh: "修饰：家", en: "Modifier: home" }, note: { zh: "“家附近的店”里的“家”。", en: "\"home\" in \"the shop near home\"." } },
      P.no,
      { s: "近く", reading: "ちかく", role: "modifier", label: { zh: "修饰：附近", en: "Modifier: nearby" }, note: { zh: "家の近く＝家的附近。", en: "家の近く = the vicinity of home." } },
      P.no,
      { s: "店", reading: "みせ", role: "place", label: { zh: "场所：店", en: "Place: shop" }, note: { zh: "整块 家の近くの店 ＝ 家附近的店，是动作发生的地方。", en: "The whole 家の近くの店 = the shop near home: where it happens." } },
      P.de,
      { s: "コーヒー", role: "object", label: { zh: "对象：咖啡", en: "Object: coffee" }, note: { zh: "被买的东西。", en: "The thing being bought." } },
      P.wo,
      { s: "買います", reading: "かいます", role: "verb", label: { zh: "动词：买（ます形）", en: "Verb: buy (ます form)" }, note: { zh: "買う → 買います：う 换成 い，再加 ます。", en: "買う → 買います: change う to い and add ます." } },
    ],
    pattern: { zh: "〔场所〕で ＋〔对象〕を ＋〔动词〕ます", en: "[place] で + [object] を + [verb]ます" },
    steps: [
      { zh: "句尾动词：買います（买）。", en: "Verb at the end: 買います (buy)." },
      { zh: "を 前：买什么？コーヒー。", en: "Before を: buy what? コーヒー." },
      { zh: "で 前：在哪儿买？店。", en: "Before で: buy where? 店." },
      { zh: "店 前有两个 の：家 → の → 近く → の → 店，从左往右就是“家附近的店”。", en: "Two の before 店: 家 → の → 近く → の → 店 reads \"the shop near home\"." },
      { zh: "“我”没出现：上下文清楚时，日语常省略主语。", en: "No \"I\": Japanese drops the subject when context makes it clear." },
    ],
    examples: [
      { s: "スーパーで野菜を買います。", tr: { zh: "在超市买蔬菜。", en: "I buy vegetables at the supermarket." }, hi: "で" },
      { s: "図書館で本を読みます。", tr: { zh: "在图书馆看书。", en: "I read books at the library." }, hi: "で" },
      { s: "公園で写真を撮ります。", tr: { zh: "在公园拍照。", en: "I take photos in the park." }, hi: "で" },
    ],
  },
  {
    sentenceIdx: 3,
    parts: [
      { s: "日曜日", reading: "にちようび", role: "topic", label: { zh: "主题：星期天", en: "Topic: Sunday" }, note: { zh: "时间词放在 は 前面当主题：“说到星期天…”，带一点和平日对比的感觉。", en: "A time word as topic: \"as for Sundays…\", hinting at a contrast with other days." } },
      P.wa,
      { s: "喫茶店", reading: "きっさてん", role: "direction", label: { zh: "目的地：咖啡馆", en: "Destination: café" }, note: { zh: "要去的地方。", en: "Where you are going." } },
      P.he,
      { s: "行きます", reading: "いきます", role: "verb", label: { zh: "动词：去（ます形）", en: "Verb: go (ます form)" }, note: { zh: "行く → 行きます。是移动动词，所以前面用 へ。", en: "行く → 行きます. A motion verb, so the place takes へ." } },
    ],
    pattern: { zh: "〔时间〕は ＋〔目的地〕へ ＋ 行きます／来ます／帰ります", en: "[time] は + [destination] へ + 行きます / 来ます / 帰ります" },
    steps: [
      { zh: "句尾动词：行きます（去）——移动动词。", en: "Verb at the end: 行きます (go) — a motion verb." },
      { zh: "へ 前：去哪儿？喫茶店。", en: "Before へ: go where? 喫茶店." },
      { zh: "日曜日は：把星期天当主题。", en: "日曜日は: Sunday is the topic." },
      { zh: "和 で 对比：喫茶店へ行きます（往咖啡馆去）↔ 喫茶店で本を読みます（在咖啡馆里看书）。", en: "Compare with で: 喫茶店へ行きます (go to the café) ↔ 喫茶店で本を読みます (read at the café)." },
    ],
    examples: [
      { s: "週末は海へ行きます。", tr: { zh: "周末去海边。", en: "On weekends I go to the sea." }, hi: "へ" },
      { s: "明日は学校へ来ます。", tr: { zh: "明天来学校。", en: "Tomorrow I'll come to school." }, hi: "へ" },
      { s: "夜は家へ帰ります。", tr: { zh: "晚上回家。", en: "In the evening I go home." }, hi: "へ" },
    ],
  },
];

export const JA_CAT_BREAKDOWNS: Breakdown[] = [
  {
    sentenceIdx: 2,
    parts: [
      { s: "モモ", role: "topic", label: { zh: "主题：桃桃", en: "Topic: Momo" }, note: { zh: "猫的名字，片假名写外来或可爱的名字很常见。", en: "The cat's name; katakana is common for such names." } },
      P.wa,
      { s: "毎日", reading: "まいにち", role: "time", label: { zh: "时间：每天", en: "Time: every day" }, note: { zh: "时间词，后面不加助词。", en: "Time word, no particle." } },
      { s: "たくさん", role: "modifier", label: { zh: "副词：很多", en: "Adverb: a lot" }, note: { zh: "副词直接放在动词前面修饰动词。", en: "Adverbs sit right before the verb they modify." } },
      { s: "寝ます", reading: "ねます", role: "verb", label: { zh: "动词：睡觉（ます形）", en: "Verb: sleep (ます form)" }, note: { zh: "寝る → 寝ます：る 结尾的这类动词，去掉 る 加 ます。", en: "寝る → 寝ます: for this kind of る-verb, drop る and add ます." } },
    ],
    pattern: { zh: "〔主题〕は ＋〔时间〕＋〔副词〕＋〔动词〕ます", en: "[topic] は + [time] + [adverb] + [verb]ます" },
    steps: [
      { zh: "句尾动词：寝ます（睡）。", en: "Verb at the end: 寝ます (sleep)." },
      { zh: "睡觉不需要对象，所以没有 を。", en: "Sleeping takes no object, so there's no を." },
      { zh: "たくさん 紧挨着动词，说明睡得多。", en: "たくさん right before the verb: sleeps a lot." },
    ],
    examples: [
      { s: "弟は毎日たくさん食べます。", tr: { zh: "弟弟每天吃很多。", en: "My little brother eats a lot every day." }, hi: "たくさん" },
      { s: "猫はよく遊びます。", tr: { zh: "猫经常玩。", en: "Cats play often." }, hi: "よく" },
    ],
  },
  {
    sentenceIdx: 3,
    parts: [
      { s: "朝", reading: "あさ", role: "time", label: { zh: "时间：早上", en: "Time: morning" }, note: { zh: "后面的逗号只是停顿。", en: "The comma is just a pause." } },
      { s: "台所", reading: "だいどころ", role: "place", label: { zh: "场所：厨房", en: "Place: kitchen" }, note: { zh: "吃饭发生的地方。", en: "Where the eating happens." } },
      P.de,
      { s: "ごはん", role: "object", label: { zh: "对象：饭", en: "Object: food" }, note: { zh: "被吃的东西。", en: "The thing being eaten." } },
      P.wo,
      { s: "食べます", reading: "たべます", role: "verb", label: { zh: "动词：吃（ます形）", en: "Verb: eat (ます form)" }, note: { zh: "食べる → 食べます：去掉 る 加 ます。", en: "食べる → 食べます: drop る, add ます." } },
    ],
    pattern: { zh: "〔时间〕、〔场所〕で ＋〔对象〕を ＋〔动词〕ます", en: "[time], [place] で + [object] を + [verb]ます" },
    steps: [
      { zh: "句尾动词：食べます（吃）。", en: "Verb at the end: 食べます (eat)." },
      { zh: "を 前：吃什么？ごはん。で 前：在哪儿吃？台所。", en: "Before を: eat what? ごはん. Before で: where? 台所." },
      { zh: "で 和 を 各管一块，顺序可以对调：ごはんを台所で食べます 也对。", en: "で and を each tag a chunk, so the order can swap: ごはんを台所で食べます also works." },
    ],
    examples: [
      { s: "夜、部屋で音楽を聞きます。", tr: { zh: "晚上在房间听音乐。", en: "At night I listen to music in my room." }, hi: "で" },
      { s: "昼、会社で弁当を食べます。", tr: { zh: "中午在公司吃便当。", en: "At noon I eat a bento at the office." }, hi: "で" },
    ],
  },
  {
    sentenceIdx: 4,
    parts: [
      { s: "夜", reading: "よる", role: "topic", label: { zh: "主题：晚上", en: "Topic: night" }, note: { zh: "说到晚上…（白天不一定）。", en: "As for nights… (maybe not daytime)." } },
      P.wa,
      { s: "私", reading: "わたし", role: "modifier", label: { zh: "修饰：我", en: "Modifier: my" }, note: { zh: "私の部屋＝我的房间。", en: "私の部屋 = my room." } },
      P.no,
      { s: "部屋", reading: "へや", role: "direction", label: { zh: "目的地：房间", en: "Destination: room" }, note: { zh: "来到的地方。", en: "Where she comes to." } },
      P.he,
      { s: "来ます", reading: "きます", role: "verb", label: { zh: "动词：来（ます形）", en: "Verb: come (ます form)" }, note: { zh: "来る → 来ます，读 きます，是不规则变化，要单独记。", en: "来る → 来ます, read きます: irregular, memorize it." } },
    ],
    pattern: { zh: "〔时间〕は ＋〔谁〕の〔地方〕へ ＋ 来ます", en: "[time] は + [whose] の [place] へ + 来ます" },
    steps: [
      { zh: "句尾动词：来ます（来），移动动词。", en: "Verb at the end: 来ます (come), a motion verb." },
      { zh: "へ 前：来哪儿？私の部屋（我的房间）。", en: "Before へ: come where? 私の部屋 (my room)." },
      { zh: "主语 モモ 上一句说过，这里省略了。", en: "The subject モモ was mentioned earlier, so it's dropped." },
    ],
    examples: [
      { s: "友だちは私の家へ来ます。", tr: { zh: "朋友来我家。", en: "My friend comes to my house." }, hi: "へ" },
      { s: "先生は教室へ来ます。", tr: { zh: "老师来教室。", en: "The teacher comes to the classroom." }, hi: "へ" },
    ],
  },
];

export const JA_GRAMMAR_QA: GrammarQA[] = [
  {
    q: { zh: "で 和 へ 有什么区别？", en: "What's the difference between で and へ?" },
    a: { zh: "看动词。で＝在某处“做事”：喫茶店で本を読みます（在咖啡馆看书）。へ＝往某处“移动”：喫茶店へ行きます（去咖啡馆）。口诀：做事用で，走路用へ。", en: "Look at the verb. で = doing something at a place: 喫茶店で本を読みます (read at the café). へ = moving toward a place: 喫茶店へ行きます (go to the café). Doing → で, going → へ." },
    keys: ["で", "へ", "区别", "different", "difference"],
  },
  {
    q: { zh: "为什么 は 读 wa、へ 读 e、を 读 o？", en: "Why is は read wa, へ read e, を read o?" },
    a: { zh: "这是旧假名用法留下来的：做助词时保留旧写法，但按现在的音读。只有当它们是助词时才这样读，は在“はな（花）”里仍读 ha。", en: "A leftover of historical spelling: as particles they keep the old letters but use modern sounds. Only as particles — in はな (flower) は is still ha." },
    keys: ["读", "发音", "wa", "pronounce", "read"],
  },
  {
    q: { zh: "ます形 怎么变？", en: "How do I make the ます form?" },
    a: { zh: "三类：① う段结尾的动词把最后一个假名换成い段再加ます：飲む→飲みます、買う→買います、行く→行きます。② 很多 る 结尾的动词去掉る加ます：食べる→食べます、寝る→寝ます。③ 不规则：来る→来ます（きます）、する→します。否定把 ます 换成 ません。", en: "Three groups: ① u-ending verbs change the last kana to the i-row + ます: 飲む→飲みます, 買う→買います. ② Many る-verbs drop る + ます: 食べる→食べます. ③ Irregular: 来る→来ます (きます), する→します. Negative: ます → ません." },
    keys: ["ます", "变", "活用", "form", "conjugat", "ません"],
  },
  {
    q: { zh: "を 可以省略吗？", en: "Can I drop を?" },
    a: { zh: "朋友聊天时常省略：コーヒー飲む？（喝咖啡吗？）。但写作和礼貌的ます体里最好保留：コーヒーを飲みます。", en: "In casual speech, often: コーヒー飲む？ But keep it in writing and polite ます speech: コーヒーを飲みます." },
    keys: ["を", "省略", "omit", "drop"],
  },
  {
    q: { zh: "毎朝 后面为什么没有 に？", en: "Why no に after 毎朝?" },
    a: { zh: "毎朝、毎日、今日、明日 这类相对时间词不加 に；具体时间点才加：7時に起きます（7点起床）、日曜日に行きます 也可以。", en: "Relative time words (毎朝, 毎日, 今日, 明日) take no に; specific points do: 7時に起きます. 日曜日に is also fine." },
    keys: ["に", "毎朝", "时间", "time"],
  },
  {
    q: { zh: "句子里的“我”去哪儿了？", en: "Where did \"I\" go?" },
    a: { zh: "日语上下文清楚时会省略主语。店でコーヒーを買います 前面已经说过“我”，所以不再重复。说太多“私は”反而显得生硬。", en: "Japanese drops the subject when context is clear. After \"I\" has been established, 店でコーヒーを買います doesn't repeat it; too many 私は sounds stiff." },
    keys: ["主语", "我", "省略", "subject", "I"],
  },
];
