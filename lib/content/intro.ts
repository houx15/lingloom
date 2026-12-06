import type { IntroItem, LangCode, MinimalPair } from "../types";

const KANA: [string, string, string][] = [
  ["あ", "a", "安"], ["い", "i", "以"], ["う", "u", "宇"], ["え", "e", "衣"], ["お", "o", "於"],
  ["か", "ka", "加"], ["き", "ki", "幾"], ["く", "ku", "久"], ["け", "ke", "計"], ["こ", "ko", "己"],
  ["さ", "sa", "左"], ["し", "shi", "之"], ["す", "su", "寸"], ["せ", "se", "世"], ["そ", "so", "曽"],
  ["た", "ta", "太"], ["ち", "chi", "知"], ["つ", "tsu", "川"], ["て", "te", "天"], ["と", "to", "止"],
  ["な", "na", "奈"], ["に", "ni", "仁"], ["ぬ", "nu", "奴"], ["ね", "ne", "祢"], ["の", "no", "乃"],
  ["は", "ha", "波"], ["ひ", "hi", "比"], ["ふ", "fu", "不"], ["へ", "he", "部"], ["ほ", "ho", "保"],
  ["ま", "ma", "末"], ["み", "mi", "美"], ["む", "mu", "武"], ["め", "me", "女"], ["も", "mo", "毛"],
  ["や", "ya", "也"], ["ゆ", "yu", "由"], ["よ", "yo", "与"],
  ["ら", "ra", "良"], ["り", "ri", "利"], ["る", "ru", "留"], ["れ", "re", "礼"], ["ろ", "ro", "呂"],
  ["わ", "wa", "和"], ["を", "wo", "遠"], ["ん", "n", "无"],
];

const ROWS = ["あ行", "か行", "さ行", "た行", "な行", "は行", "ま行", "や行", "ら行", "わ行"];
const rowOf = (i: number) => (i < 35 ? Math.floor(i / 5) : i < 38 ? 7 : i < 43 ? 8 : 9);

export const INTRO: Record<LangCode, IntroItem[]> = {
  ja: KANA.map(([g, r, k], i) => ({
    id: `ja-${r}`,
    glyph: g,
    reading: r,
    mnemonic: { zh: `源自汉字「${k}」的草书`, en: `From the cursive form of the kanji ${k}` },
    group: { zh: `平假名 · ${ROWS[rowOf(i)]}`, en: `Hiragana · ${ROWS[rowOf(i)]}` },
  })),
  es: [
    { id: "es-n", glyph: "ñ", reading: "ny", mnemonic: { zh: "n 戴帽子 ~，读“尼”：año 年、niño 孩子", en: "n with a hat ~ says \"ny\": año, niño" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-rr", glyph: "r / rr", reading: "r", mnemonic: { zh: "单 r 舌尖弹一下，双 rr 舌尖连续打颤：pero 但是、perro 狗", en: "One r taps once, rr trills: pero (but), perro (dog)" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-j", glyph: "j / ge / gi", reading: "h", mnemonic: { zh: "j 和 ge、gi 都读喉音“赫”：jamón、gente", en: "j, ge, gi all sound like a throaty h: jamón, gente" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-ll", glyph: "ll / y", reading: "y", mnemonic: { zh: "拉美多数地区 ll 和 y 读音相同：llamar、yo", en: "In most of Latin America ll and y sound alike: llamar, yo" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-cz", glyph: "c / z", reading: "s / θ", mnemonic: { zh: "ce、ci、z：拉美读 s，西班牙读咬舌音 θ", en: "ce, ci, z: \"s\" in Latin America, \"th\" in Spain" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-h", glyph: "h", reading: "—", mnemonic: { zh: "h 是哑巴，永远不发音：hola 读“欧拉”", en: "h is always silent: hola = \"ola\"" }, group: { zh: "字母与读音", en: "Letters & sounds" } },
    { id: "es-acc", glyph: "á é í ó ú", reading: "stress", mnemonic: { zh: "元音、n、s 结尾重读倒数第二音节，其他重读最后一个；不按规则就加重音符号", en: "Ends in vowel/n/s → stress 2nd-to-last; else last; exceptions get an accent" }, group: { zh: "重音", en: "Stress" } },
    { id: "es-u", glyph: "ü", reading: "gw", mnemonic: { zh: "ü 上两点让 u 发音：pingüino 企鹅", en: "Two dots make the u heard: pingüino" }, group: { zh: "重音", en: "Stress" } },
  ],
  fr: [
    { id: "fr-final", glyph: "-s -t -d -x", reading: "—", mnemonic: { zh: "词尾辅音大多不发音；但 c、r、f、l 常发音（记 CaReFuL）", en: "Final consonants are usually silent — except c, r, f, l (CaReFuL)" }, group: { zh: "不发音的字母", en: "Silent letters" } },
    { id: "fr-emuet", glyph: "e muet", reading: "—", mnemonic: { zh: "词尾的 e 不发音，但让前面的辅音发出来：petit / petite", en: "Final e is silent but lets the consonant before it sound: petit / petite" }, group: { zh: "不发音的字母", en: "Silent letters" } },
    { id: "fr-nasal", glyph: "an on in un", reading: "ɑ̃ ɔ̃ ɛ̃ œ̃", mnemonic: { zh: "元音 + n/m 变鼻音，n 本身不读出来：vin、vent、bon", en: "Vowel + n/m turns nasal; the n itself isn't said: vin, vent, bon" }, group: { zh: "元音", en: "Vowels" } },
    { id: "fr-ou", glyph: "ou / u", reading: "u / y", mnemonic: { zh: "ou 读“乌”，u 读“迂”（嘴型像吹口哨）：vous / vu", en: "ou = \"oo\"; u = \"ee\" with rounded lips: vous / vu" }, group: { zh: "元音", en: "Vowels" } },
    { id: "fr-r", glyph: "r", reading: "ʁ", mnemonic: { zh: "小舌音 r：像轻轻漱口，舌尖抵下齿", en: "Uvular r: like a gentle gargle, tongue tip behind lower teeth" }, group: { zh: "辅音", en: "Consonants" } },
    { id: "fr-liaison", glyph: "les‿amis", reading: "z", mnemonic: { zh: "连诵：不发音的词尾辅音遇到元音开头的词会“复活”：les‿amis 读 lez-ami", en: "Liaison: a silent final consonant comes alive before a vowel: les‿amis" }, group: { zh: "连诵与省音", en: "Liaison & elision" } },
    { id: "fr-elision", glyph: "j' l' n'", reading: "'", mnemonic: { zh: "省音：je、le、ne 遇到元音开头的词丢掉 e，用撇号：j'aime", en: "Elision: je, le, ne drop their e before a vowel: j'aime" }, group: { zh: "连诵与省音", en: "Liaison & elision" } },
  ],
};

export const MINIMAL_PAIRS: Record<LangCode, MinimalPair[]> = {
  ja: [
    { category: { zh: "长音", en: "Long vowels" }, a: "おばさん", b: "おばあさん", ga: { zh: "阿姨", en: "aunt" }, gb: { zh: "奶奶", en: "grandmother" } },
    { category: { zh: "促音", en: "Small っ" }, a: "きて", b: "きって", ga: { zh: "来吧", en: "come" }, gb: { zh: "邮票", en: "stamp" } },
    { category: { zh: "长音", en: "Long vowels" }, a: "ここ", b: "こうこう", ga: { zh: "这里", en: "here" }, gb: { zh: "高中", en: "high school" } },
    { category: { zh: "浊音", en: "Voicing" }, a: "てんき", b: "でんき", ga: { zh: "天气", en: "weather" }, gb: { zh: "电灯", en: "electricity" } },
  ],
  es: [
    { category: { zh: "r 与 rr", en: "r vs rr" }, a: "pero", b: "perro", ga: { zh: "但是", en: "but" }, gb: { zh: "狗", en: "dog" } },
    { category: { zh: "r 与 rr", en: "r vs rr" }, a: "caro", b: "carro", ga: { zh: "贵的", en: "expensive" }, gb: { zh: "汽车", en: "car" } },
    { category: { zh: "重读位置", en: "Stress" }, a: "papa", b: "papá", ga: { zh: "土豆", en: "potato" }, gb: { zh: "爸爸", en: "dad" } },
    { category: { zh: "重读位置", en: "Stress" }, a: "hablo", b: "habló", ga: { zh: "我说", en: "I speak" }, gb: { zh: "他说了", en: "he spoke" } },
  ],
  fr: [
    { category: { zh: "u 与 ou", en: "u vs ou" }, a: "vu", b: "vous", ga: { zh: "看见了", en: "seen" }, gb: { zh: "您", en: "you" } },
    { category: { zh: "鼻化元音", en: "Nasal vowels" }, a: "vin", b: "vent", ga: { zh: "葡萄酒", en: "wine" }, gb: { zh: "风", en: "wind" } },
    { category: { zh: "u 与 ou", en: "u vs ou" }, a: "rue", b: "roue", ga: { zh: "街道", en: "street" }, gb: { zh: "轮子", en: "wheel" } },
    { category: { zh: "鼻化元音", en: "Nasal vowels" }, a: "bon", b: "banc", ga: { zh: "好的", en: "good" }, gb: { zh: "长椅", en: "bench" } },
  ],
};
