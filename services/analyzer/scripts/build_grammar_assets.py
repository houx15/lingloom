import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
THEMES_PATH = ROOT / "lib" / "content" / "themes.ts"
OUT_ROOT = ROOT / "content"


def surface(values: str | list[str], pos: str | None = None) -> dict:
    matcher = {"s": values.split("|") if isinstance(values, str) else values}
    if pos:
        matcher["pos"] = pos
    return {"any": [[matcher]]}


def lemma(values: str | list[str], pos: str | None = None) -> dict:
    matcher = {"lemma": values.split("|") if isinstance(values, str) else values}
    if pos:
        matcher["pos"] = pos
    return {"any": [[matcher]]}


def morphology(key: str, value: str, pos: str) -> dict:
    return {"any": [[{"pos": pos, "morph": {key: value}}]]}


_ES_PRETERITE_RE = (
    r".*(?:é|aste|ó|aron|í|iste|ió|ieron|fui|fuiste|fue|fuimos|fueron|viajamos|"
    r"tuve|tuviste|tuvo|tuvimos|tuvieron|hice|hiciste|hizo|hicimos|hicieron)$"
)
_ES_IMPERFECT_RE = (
    r".*(?:aba|abas|ábamos|abais|aban|ía|ías|íamos|íais|ían|"
    r"era|eras|éramos|eran|iba|ibas|íbamos|iban)$"
)
_FR_IMPERFECT_RE = r".*(?:ais|ait|ions|iez|aient)$"
_FR_FUTURE_RE = (
    r".*(?:erai|irai|rai|eras|iras|ras|era|ira|ra|"
    r"erons|irons|rons|erez|irez|rez|eront|iront|ront)$"
)
_FR_CONDITIONAL_RE = (
    r".*(?:erais|irais|rais|erait|irait|rait|erions|irions|rions|"
    r"eriez|iriez|riez|eraient|iraient|raient)$"
)
_FR_PARTICIPLE_RE = (
    r".*(?:é|ée|és|ées|i|ie|is|ies|u|ue|us|ues|"
    r"venu|venue|venus|venues|né|née|nés|nées|"
    r"parti|partie|partis|parties|allé|allée|allés|allées|"
    r"écrit|écrite|écrits|écrites|fait|faits|faite|faites|"
    r"mis|mise|mises|pris|prise|prises|lu|lue|lus|lues|vu|vue|vus|vues)$"
)


RULES = {
    "ja": {
        "copula": (surface(["です", "でした", "じゃありません", "ではありません"]), False),
        "no": (surface("の", "ADP"), False),
        "demo": (surface(["これ", "それ", "あれ"]), False),
        "demo_det": (surface(["この", "その", "あの"]), False),
        "place": (surface(["ここ", "そこ", "あそこ"]), False),
        "request": (
            {"any": [[{"s": "を"}, {"s": "ください", "gap": 2}]]},
            False,
        ),
        "number": ({"any": [[{"pos": "NUM"}]]}, True),
        "time": (
            {"any": [[{"s_re": ".*時|.*分"}]]},
            False,
        ),
        "price": (surface("いくら"), False),
        "range": (
            {"any": [[{"s": "から"}, {"s": "まで", "gap": 8}]]},
            False,
        ),
        "iadj": ({"any": [[{"pos": "ADJ"}]]}, True),
        "iadj_neg": ({"any": [[{"s_re": ".*く"}], [{"s": "く"}, {"s": "ない"}]]}, True),
        "iadj_mod": (
            {"any": [[{"pos": "ADJ"}, {"pos": "NOUN", "gap": 1}]]},
            True,
        ),
        "na_adj": (
            {"any": [[{"s": "な"}, {"pos": "NOUN", "gap": 1}]]},
            True,
        ),
        "likes": (lemma(["好き", "嫌い", "上手", "下手"]), False),
        "masu": ({"any": [[{"lemma": "ます", "pos": "AUX"}]]}, False),
        "particle_wo": (surface("を", "ADP"), False),
        "particle_de": (surface("で", "ADP"), False),
        "particle_dir": (surface(["へ", "に"], "ADP"), False),
        "exist": (lemma(["ある", "いる"], "VERB"), False),
        "location": (surface(["上", "下", "中", "前", "後ろ"]), False),
        "past": ({"any": [[{"lemma": "た", "pos": "AUX"}]]}, False),
        "adj_past": (
            {
                "any": [
                    [
                        {"pos": "ADJ", "conj": "連用形"},
                        {"lemma": "た", "pos": "AUX", "gap": 1},
                    ]
                ]
            },
            True,
        ),
        "invite": (
            {
                "any": [
                    [
                        {"lemma": "ます", "pos": "AUX", "conj": "未然形"},
                        {"s": "か", "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "volitional": (surface(["ましょう", "よう"]), False),
        "desire": (surface("たい"), True),
        "verb": ({"any": [[{"pos": "VERB"}]]}, True),
        "te": ({"any": [[{"s_re": ".*(?:て|で)"}]]}, True),
        "te_request": (surface("ください"), False),
        "progressive": (
            {"any": [[{"s": ["て", "で"]}, {"lemma": ["いる", "居る"], "gap": 2}]]},
            True,
        ),
        "permission": (
            {"any": [[{"s": "も"}, {"s": "いい", "gap": 2}]]},
            False,
        ),
        "prohibition": (
            {
                "any": [
                    [
                        {"s": ["て", "で"]},
                        {"s": "は", "gap": 1},
                        {"lemma": "いける", "gap": 2},
                        {"lemma": "ます", "pos": "AUX", "conj": "未然形", "gap": 2},
                    ],
                    [
                        {"s": ["て", "で"]},
                        {"s": "は", "gap": 1},
                        {"lemma": "いける", "gap": 2},
                        {"lemma": "ない", "gap": 2},
                    ],
                ]
            },
            True,
        ),
        "obligation": (
            {
                "any": [
                    [
                        {"lemma": "ない", "conj": "仮定形"},
                        {"s": "ば", "gap": 1},
                        {"lemma": "なる", "gap": 1},
                        {"lemma": "ます", "pos": "AUX", "conj": "未然形", "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "ability": (
            {
                "any": [
                    [
                        {"s": "こと"},
                        {"s": "が", "gap": 1},
                        {"lemma": "できる", "pos": "VERB", "gap": 2},
                    ]
                ]
            },
            False,
        ),
        "before": (
            {"any": [[{"s": "前"}, {"s": "に", "gap": 1}]]},
            False,
        ),
        "experience": (
            {"any": [[{"s": "こと"}, {"lemma": "ある", "gap": 2}]]},
            True,
        ),
        "listing": (surface("たり"), True),
        "plain": (
            {
                "any": [[{"pos": ["VERB", "ADJ"]}]],
                "not": [
                    [{"pos": ["VERB", "ADJ"]}, {"lemma": "です", "gap": 1}],
                    [{"pos": ["VERB", "ADJ"]}, {"lemma": "ます", "gap": 1}],
                ],
            },
            True,
        ),
        "casual": (surface(["だ", "よ", "ね"]), True),
        "comparison": (
            {"any": [[{"s": "より"}, {"s": "ほう", "gap": 5}]]},
            False,
        ),
        "superlative": (surface(["いちばん", "一番"]), False),
        "opinion": (
            {"any": [[{"s": "と"}, {"lemma": "思う", "gap": 2}]]},
            False,
        ),
        "quote": (
            {"any": [[{"s": "と"}, {"lemma": "言う", "gap": 2}]]},
            False,
        ),
        "relative": (
            {"any": [[{"pos": "VERB"}, {"pos": "NOUN", "gap": 3}]]},
            True,
        ),
        "time_clause": (surface("とき"), False),
        "reason": (surface("から"), True),
        "contrast": (surface(["けど", "けれど", "が"]), True),
        "potential": (
            {
                "any": [
                    [{"s": ["話せ", "行け", "読め", "買え", "来られ"]}],
                    [{"lemma": "られる", "pos": "AUX"}],
                ]
            },
            True,
        ),
        "plan": (surface("つもり"), False),
        "cond_tara": (surface("たら"), False),
        "cond_ba": (surface("ば"), True),
        "cond_to": (surface("と"), True),
        "giving": (lemma(["あげる", "もらう", "くれる", "いただく"]), False),
        "hearsay": (
            {"any": [[{"s": "そう"}, {"lemma": "です", "gap": 2}]]},
            True,
        ),
        "appearance": (surface("よう"), True),
        "likely": (surface("らしい"), False),
        "passive": (lemma(["られる", "れる"]), True),
        "causative": (lemma(["せる", "させる"]), True),
        "causative_passive": (
            {
                "any": [
                    [
                        {"lemma": ["せる", "させる"], "pos": "AUX"},
                        {"lemma": "られる", "pos": "AUX", "gap": 1},
                    ]
                ]
            },
            True,
        ),
        "honorific": (lemma(["くださる", "いらっしゃる", "おっしゃる", "れる"]), True),
        "humble": (
            lemma(
                [
                    "いただく",
                    "申す",
                    "申し上げる",
                    "参る",
                    "おります",
                    "おる",
                    "いたす",
                ]
            ),
            True,
        ),
    },
    "es": {
        "ser": (lemma("ser"), False),
        "gender": ({"any": [[{"pos": "ADJ", "morph": {"Gender": ["Masc", "Fem"]}}]]}, True),
        "article": (surface(["el", "la", "un", "una", "los", "las", "unos", "unas"], "DET"), False),
        "plural": (morphology("Number", "Plur", "NOUN"), False),
        "agreement": (
            {"any": [[{"pos": "ADJ", "morph": {"Number": "Plur"}}]]},
            True,
        ),
        "estar": (lemma("estar"), False),
        "ser_vs_estar": (lemma(["ser", "estar"]), False),
        "hay": (surface("hay"), False),
        "number": ({"any": [[{"pos": "NUM"}]]}, False),
        "price": (lemma("costar"), False),
        "ar_present": (
            surface(
                [
                    f"{stem}{ending}"
                    for stem in ("habl", "trabaj", "estudi", "compr")
                    for ending in ("o", "as", "a", "amos", "áis", "an")
                ]
            ),
            True,
        ),
        "er_ir_present": (
            surface(
                [
                    f"{stem}{ending}"
                    for stem in ("com", "beb")
                    for ending in ("o", "es", "e", "emos", "éis", "en")
                ]
                + [
                    f"{stem}{ending}"
                    for stem in ("viv", "escrib")
                    for ending in ("o", "es", "e", "imos", "ís", "en")
                ]
                + [
                    "quiero",
                    "quieres",
                    "quiere",
                    "queremos",
                    "queréis",
                    "quieren",
                ]
            ),
            True,
        ),
        "question_words": (surface(["qué", "dónde", "cuándo"]), False),
        "gustar": (lemma("gustar"), False),
        "encantar": (lemma("encantar"), False),
        "tener": (surface(["tengo", "tienes", "tiene", "tenemos", "tenéis", "tienen"]), True),
        "ir": (surface(["voy", "vas", "va", "vamos", "vais", "van", "fui", "fue", "fuimos", "fueron"]), True),
        "hacer": (
            surface(
                [
                    "hago", "haces", "hace", "hacemos", "hacéis", "hacen",
                    "hice", "hiciste", "hizo", "hicimos", "hicieron",
                ]
            ),
            True,
        ),
        "querer": (surface(["quiero", "quieres", "quiere", "queremos", "queréis", "quieren"]), True),
        "poder": (surface(["puedo", "puedes", "puede", "podemos", "podéis", "pueden"]), True),
        "ir_a": (
            {
                "any": [
                    [
                        {"s": ["voy", "vas", "va", "vamos", "vais", "van"]},
                        {"s": "a"},
                        {"morph": {"VerbForm": "Inf"}, "pos": "VERB", "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "reflexive": (
            {
                "any": [
                    [
                        {"s": ["me", "te", "se", "nos", "os"]},
                        {
                            "s": [
                                "levanto", "levantas", "levanta", "levantamos", "levantáis", "levantan",
                                "ducho", "duchas", "ducha", "duchamos", "ducháis", "duchan",
                                "llamo", "llamas", "llama", "llamamos", "llamáis", "llaman",
                                "lavo", "lavas", "lava", "lavamos", "laváis", "lavan",
                                "acuesto", "acuestas", "acuesta", "acostamos", "acostáis", "acuestan",
                            ],
                            "gap": 1,
                        },
                    ]
                ]
            },
            True,
        ),
        "direct_object": (surface(["lo", "la", "los", "las"]), False),
        "gerund": (morphology("VerbForm", "Ger", "VERB"), False),
        "comparison": (surface(["más", "menos", "tan"]), False),
        "preterite": (
            {"any": [[{"s_re": _ES_PRETERITE_RE, "pos": ["VERB", "AUX"]}]]},
            True,
        ),
        "ser_ir_past": (
            surface(
                [
                    "fui", "fuiste", "fue", "fuimos", "fueron",
                    "era", "eras", "éramos", "eran",
                    "iba", "ibas", "íbamos", "iban",
                ]
            ),
            True,
        ),
        "imperfect": (
            {"any": [[{"s_re": _ES_IMPERFECT_RE, "pos": ["VERB", "AUX"]}]]},
            True,
        ),
        "mixed_past": (
            {
                "any": [
                    [{"s_re": _ES_PRETERITE_RE, "pos": ["VERB", "AUX"]}],
                    [{"s_re": _ES_IMPERFECT_RE, "pos": ["VERB", "AUX"]}],
                ]
            },
            True,
        ),
        "indirect_object": (surface(["le", "les"]), False),
        "double_object": (surface("se"), True),
        "perfect": (
            {
                "any": [
                    [
                        {"s": ["he", "has", "ha", "hemos", "habéis", "han"]},
                        {"s_re": r".*(?:ado|ido|to|cho|so)$", "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "imperative": (
            {"any": [[{"s": ["habla", "come", "escribe", "ven", "dime"]}]]},
            True,
        ),
        "future": (
            {
                "any": [
                    [
                        {
                            "s_re": (
                                r".*(?:aré|eré|iré|arás|erás|irás|ará|erá|irá|"
                                r"aremos|eremos|iremos|aréis|eréis|iréis|arán|erán|irán|"
                                r"tendré|tendrás|tendrá|tendremos|tendrán|"
                                r"haré|harás|hará|haremos|harán|"
                                r"vendré|vendrás|vendrá|vendremos|vendrán)$"
                            )
                        }
                    ]
                ]
            },
            True,
        ),
        "conditional": (
            {
                "any": [
                    [
                        {
                            "s_re": (
                                r".*(?:ría|rías|ríamos|ríais|rían|"
                                r"tendría|tendrías|tendría|tendríamos|tendrían)$"
                            )
                        }
                    ]
                ]
            },
            True,
        ),
        "subjunctive": (
            {
                "any": [
                    [
                        {
                            "s": [
                                "vengas", "venga", "vengamos", "vengan",
                                "llueva", "lluevas", "llueva", "lluevan",
                                "estés", "esté", "estemos", "estén",
                                "llegue", "llegues", "lleguemos", "lleguen",
                                "estudies", "estudie", "estudiemos", "estudien",
                            ]
                        }
                    ]
                ]
            },
            True,
        ),
        "por_para": (surface(["por", "para"], "ADP"), False),
    },
    "fr": {
        "etre": (
            surface(
                [
                    "suis", "es", "est", "sommes", "êtes", "sont",
                    "étais", "était", "étions", "étiez", "étaient",
                    "serai", "seras", "sera", "serons", "serez", "seront",
                ]
            ),
            True,
        ),
        "gender": (
            {
                "any": [
                    [{"pos": "ADJ", "morph": {"Gender": ["Masc", "Fem"]}}],
                    [
                        {
                            "s": [
                                "jolie", "nouveau", "fatiguée", "petit", "propre",
                            ]
                        }
                    ],
                ]
            },
            True,
        ),
        "article": (surface(["le", "la", "un", "une", "les", "des"], "DET"), False),
        "avoir": (
            surface(["ai", "as", "a", "avons", "avez", "ont", "avais", "avait", "avaient"]),
            True,
        ),
        "negation": (surface(["ne", "pas"]), True),
        "agreement": (
            {
                "any": [
                    [{"pos": "ADJ", "morph": {"Number": ["Sing", "Plur"]}}],
                    [
                        {
                            "s": [
                                "grandes", "fatiguées", "petit", "intéressants", "calme",
                            ]
                        }
                    ],
                ]
            },
            True,
        ),
        "adjective_position": (
            {
                "any": [
                    [
                        {"s": ["petit", "grande", "bon", "jolie", "vieux"]},
                        {"s": ["café", "maison", "livre", "rue", "chat"], "gap": 1},
                    ]
                ]
            },
            True,
        ),
        "er_present": (
            surface(
                [
                    "parle", "parles", "parlons", "parlez", "parlent",
                    "aime", "aimes", "aimons", "aimez", "aiment",
                    "commande", "commandes", "commandons", "commandez", "commandent",
                    "mange", "manges", "mangeons", "mangez", "mangent",
                    "regarde", "regardes", "regardons", "regardez", "regardent",
                ]
            ),
            True,
        ),
        "question_forms": (
            {
                "any": [
                    [{"s": ["qui", "où", "quand"]}],
                    [{"s": "est"}, {"s": "-ce", "gap": 1}],
                ]
            },
            True,
        ),
        "question_words": (surface(["qui", "où", "quand"]), False),
        "il_y_a": (surface(["il", "y", "a"]), True),
        "number": ({"any": [[{"pos": "NUM"}]]}, False),
        "price": (lemma("coûter"), False),
        "aimer": (lemma(["aimer", "adorer", "préférer"]), False),
        "partitive": (
            {
                "any": [
                    [{"s": ["du", "des"]}],
                    [{"s": "de"}, {"s": "la", "gap": 1}],
                    [{"s": "de"}, {"s": "l'", "gap": 1}],
                ]
            },
            True,
        ),
        "aller": (
            surface(["vais", "vas", "va", "allons", "allez", "vont", "allé", "allée", "allés", "allées"]),
            True,
        ),
        "faire": (
            surface(["fais", "fait", "faisons", "faites", "font", "faisait", "fera", "feront"]),
            True,
        ),
        "venir": (
            surface(["viens", "vient", "venons", "venez", "viennent", "venu", "venue", "venus", "venues"]),
            True,
        ),
        "prendre": (
            surface(["prends", "prend", "prenons", "prenez", "prennent", "pris", "prise", "prises"]),
            True,
        ),
        "preposition_a": (surface("à", "ADP"), False),
        "preposition_en": (surface("en", "ADP"), False),
        "preposition_au": (surface("au", "ADP"), False),
        "preposition_chez": (surface("chez", "ADP"), False),
        "near_future": (
            {
                "any": [
                    [
                        {"s": ["vais", "vas", "va", "allons", "allez", "vont"]},
                        {"s_re": r".*(?:er|ir|re)$", "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "reflexive": (
            {
                "any": [
                    [
                        {"s": ["me", "te", "se", "m'", "t'", "s'"]},
                        {
                            "s": [
                                "lève", "lèves", "levons", "levez", "lèvent",
                                "douche", "douches", "douchons", "douchez", "douchent",
                                "appelle", "appelles", "appelons", "appelez", "appellent",
                                "lave", "laves", "lavons", "lavez", "lavent",
                                "couche", "couches", "couchons", "couchez", "couchent",
                            ],
                            "gap": 1,
                        },
                    ],
                    [
                        {"s": ["nous", "vous"]},
                        {"s": ["nous", "vous"]},
                        {
                            "s": [
                                "appelle", "appelles", "appelons", "appelez", "appellent",
                                "lève", "lèves", "levons", "levez", "lèvent",
                                "douche", "douches", "douchons", "douchez", "douchent",
                            ],
                            "gap": 1,
                        },
                    ],
                ]
            },
            True,
        ),
        "possessive": (surface(["mon", "ma", "mes"], "DET"), False),
        "demonstrative": (surface(["ce", "cette", "ces"], "DET"), False),
        "perfect_avoir": (
            {
                "any": [
                    [
                        {"s": ["ai", "as", "a", "avons", "avez", "ont"]},
                        {"s_re": _FR_PARTICIPLE_RE, "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "etre_aux": (
            {
                "any": [
                    [
                        {"s": ["suis", "es", "est", "sommes", "êtes", "sont"]},
                        {"s_re": _FR_PARTICIPLE_RE, "gap": 2},
                    ]
                ]
            },
            True,
        ),
        "direct_object": (
            {
                "any": [
                    [
                        {"s": ["le", "la", "les"]},
                        {
                            "s": [
                                "vois", "voit", "voient",
                                "prends", "prend", "prenons", "prenez", "prennent",
                                "aimons", "aime", "aimes", "aiment",
                                "connais", "connaît", "connaissent",
                                "cherche", "cherches", "cherchons", "cherchez", "cherchent",
                            ],
                            "gap": 1,
                        },
                    ]
                ]
            },
            True,
        ),
        "imperfect": (
            {
                "any": [[{"s_re": _FR_IMPERFECT_RE}]],
                "not": [[{"s": ["fait", "fais", "faisons", "faites", "font"]}]],
            },
            True,
        ),
        "mixed_past": (
            {"any": [[{"s_re": _FR_IMPERFECT_RE}]]},
            True,
        ),
        "indirect_lui": (surface("lui"), False),
        "indirect_leur": (surface("leur"), False),
        "y_pronoun": (surface("y"), False),
        "en_pronoun": (surface("en"), False),
        "comparison": (surface(["plus", "moins", "aussi"]), False),
        "imperative": (
            {"any": [[{"s": ["parle", "mange", "écris", "viens", "prends"]}]]},
            True,
        ),
        "future": (
            {"any": [[{"s_re": _FR_FUTURE_RE}]]},
            True,
        ),
        "conditional": (
            {"any": [[{"s_re": _FR_CONDITIONAL_RE}]]},
            True,
        ),
        "relative": (surface(["qui", "que", "où"]), False),
        "subjunctive": (
            {
                "any": [
                    [
                        {
                            "s": [
                                "viennes", "sois", "partions", "réussisse", "fassent",
                            ]
                        }
                    ]
                ]
            },
            True,
        ),
    },
}


GROUP_FAMILIES = {
    "ja": [
        ["copula", "no"],
        ["demo", "demo_det", "place", "request"],
        ["number", "time", "price", "range"],
        ["iadj", "iadj_neg", "iadj_mod"],
        ["na_adj", "likes"],
        ["masu", "particle_wo", "particle_de", "particle_dir"],
        ["exist", "location"],
        ["past", "adj_past"],
        ["invite", "volitional", "desire"],
        ["verb", "te", "te_request"],
        ["progressive"],
        ["permission", "prohibition"],
        ["prohibition", "obligation"],
        ["ability", "before"],
        ["experience", "listing"],
        ["plain", "casual"],
        ["comparison", "superlative"],
        ["opinion", "quote"],
        ["relative"],
        ["time_clause", "reason", "contrast"],
        ["potential"],
        ["volitional", "plan"],
        ["cond_tara", "cond_ba", "cond_to"],
        ["giving"],
        ["hearsay", "appearance", "likely"],
        ["passive"],
        ["causative", "causative_passive"],
        ["honorific", "humble"],
    ],
    "es": [
        ["ser", "gender", "article"],
        ["plural", "agreement"],
        ["estar", "ser_vs_estar"],
        ["hay", "number", "price"],
        ["ar_present"],
        ["er_ir_present", "question_words"],
        ["gustar", "encantar"],
        ["tener", "ir", "hacer", "querer", "poder"],
        ["ir_a"],
        ["reflexive", "reflexive"],
        ["direct_object"],
        ["gerund"],
        ["comparison", "comparison"],
        ["preterite"],
        ["ser_ir_past", "tener", "hacer"],
        ["imperfect"],
        ["mixed_past"],
        ["indirect_object", "double_object"],
        ["perfect"],
        ["imperative"],
        ["future"],
        ["conditional"],
        ["subjunctive"],
        ["por_para"],
    ],
    "fr": [
        ["etre", "gender", "article"],
        ["avoir", "negation"],
        ["agreement", "adjective_position"],
        ["er_present"],
        ["question_forms", "question_words"],
        ["il_y_a", "number", "price"],
        ["aimer", "partitive"],
        ["aller", "faire", "venir", "prendre"],
        ["preposition_a", "preposition_en", "preposition_au", "preposition_chez"],
        ["near_future"],
        ["reflexive", "reflexive"],
        ["possessive", "demonstrative"],
        ["perfect_avoir"],
        ["etre_aux", "agreement"],
        ["direct_object"],
        ["imperfect"],
        ["mixed_past"],
        ["indirect_lui", "indirect_leur", "y_pronoun", "en_pronoun"],
        ["comparison", "comparison", "comparison"],
        ["imperative"],
        ["future"],
        ["conditional"],
        ["relative"],
        ["subjunctive", "subjunctive"],
    ],
}


EXAMPLES = {
    "ja": {
        "copula": ("私は学生です。|彼は先生です。|田中さんは医者です。|ここは駅です。|あれは本です。", "今日は晴れだ。|猫が寝る。|水を飲む。|花が咲く。|春が来る。"),
        "no": ("私の本です。|田中さんの車です。|日本語の先生です。|母のかばんです。|駅の前です。", "私は学生です。|水を飲みます。|猫がいます。|学校へ行きます。|ここは駅です。"),
        "demo": ("これは本です。|それは水です。|あれは駅です。|これは私の傘です。|それはコーヒーです。", "私は学生です。|猫が寝ています。|水を飲みます。|今日は晴れです。|駅へ行きます。"),
        "demo_det": ("この本は新しいです。|その店は近いです。|あの人は先生です。|このコーヒーはおいしいです。|その猫はかわいいです。", "私は学生です。|猫が寝ています。|水を飲みます。|今日は晴れです。|駅へ行きます。"),
        "place": ("ここは駅です。|そこに店があります。|あそこは学校です。|ここで本を読みます。|そこは静かです。", "私は学生です。|猫が寝ています。|水を飲みます。|今日は晴れです。|本を読みます。"),
        "request": ("水をください。|コーヒーをください。|この本をください。|りんごをください。|切符をください。", "水を飲みます。|コーヒーを買います。|本を読みます。|りんごを食べます。|切符を見ます。"),
        "number": ("三人で行きます。|二つください。|五冊読みます。|一万円です。|三時に会います。", "今日は晴れです。|猫が寝ています。|水を飲みます。|春が来ます。|花が咲きます。"),
        "time": ("三時に会います。|五分待ちます。|七時に起きます。|十時です。|二十五分です。", "今日は晴れです。|猫が寝ています。|水を飲みます。|春が来ます。|花が咲きます。"),
        "price": ("これはいくらですか。|コーヒーはいくらですか。|その本はいくらですか。|切符はいくらですか。|一ついくらですか。", "今日は晴れです。|猫が寝ています。|水を飲みます。|春が来ます。|花が咲きます。"),
        "range": ("東京から大阪まで行きます。|九時から五時まで働きます。|駅から家まで歩きます。|月曜日から金曜日までです。|ここから店まで近いです。", "今日は晴れです。|猫が寝ています。|水を飲みます。|春が来ます。|花が咲きます。"),
        "iadj": ("この本は高いです。|今日は暑いです。|水がおいしいです。|猫はかわいいです。|道が広いです。", "猫が寝ます。|水を飲みます。|花が咲きます。|春が来ます。|駅へ行きます。"),
        "iadj_neg": ("この本は高くないです。|今日は暑くないです。|水は冷たくないです。|道は広くないです。|猫は大きくないです。", "この本は高いです。|今日は暑いです。|水がおいしいです。|猫が寝ます。|駅へ行きます。"),
        "iadj_mod": ("大きい犬です。|新しい本です。|おいしい水です。|高い店です。|かわいい猫です。", "犬が寝ます。|本を読みます。|水を飲みます。|店へ行きます。|猫がいます。"),
        "na_adj": ("静かな店です。|きれいな町です。|便利な駅です。|元気な人です。|好きな本です。", "犬が寝ます。|本を読みます。|水を飲みます。|店へ行きます。|猫がいます。"),
        "likes": ("コーヒーが好きです。|魚が嫌いです。|料理が上手です。|歌が下手です。|日本語が好きです。", "犬が寝ます。|本を読みます。|水を飲みます。|店へ行きます。|猫がいます。"),
        "masu": ("毎朝コーヒーを飲みます。|学校へ行きます。|本を読みます。|水を買います。|今日は働きません。", "毎朝コーヒーを飲む。|学校へ行く。|本を読む。|水を買う。|今日は休む。"),
        "particle_wo": ("水を飲みます。|本を読みます。|パンを食べます。|映画を見ます。|コーヒーを買います。", "猫が寝ます。|駅へ行きます。|家で休みます。|春が来ます。|花が咲きます。"),
        "particle_de": ("店で買います。|家で食べます。|図書館で読みます。|駅で会います。|学校で勉強します。", "水を飲みます。|本を読みます。|駅へ行きます。|春が来ます。|花が咲きます。"),
        "particle_dir": ("駅へ行きます。|学校に行きます。|家に帰ります。|店へ歩きます。|東京に住みます。", "水を飲みます。|本を読みます。|家で食べます。|春が来ます。|花が咲きます。"),
        "exist": ("机の上に本があります。|駅に猫がいます。|家に犬がいます。|店があります。|公園に人がいます。", "水を飲みます。|本を読みます。|駅へ行きます。|春が来ます。|花が咲きます。"),
        "location": ("本は机の上です。|猫は椅子の下です。|店は駅の前です。|かばんの中に本があります。|後ろに人がいます。", "水を飲みます。|本を読みます。|駅へ行きます。|春が来ます。|花が咲きます。"),
        "past": ("昨日コーヒーを飲みました。|先週旅行しました。|本を読みました。|買い物をしませんでした。|家で休みました。", "毎朝コーヒーを飲みます。|学校へ行きます。|本を読みます。|水を買います。|今日は働きます。"),
        "adj_past": ("昨日は暑かったです。|旅行は楽しかったです。|店は安かったです。|道は広かったです。|料理はおいしかったです。", "今日は暑いです。|旅行は楽しいです。|店は安いです。|道は広いです。|料理はおいしいです。"),
        "invite": ("一緒に行きませんか。|コーヒーを飲みませんか。|映画を見ませんか。|公園で会いませんか。|明日話しませんか。", "私は行きます。|コーヒーを飲みます。|映画を見ます。|公園で会います。|明日話します。"),
        "volitional": ("一緒に行きましょう。|コーヒーを飲みましょう。|映画を見ましょう。|ここで休みましょう。|日本語を勉強しましょう。", "私は行きます。|コーヒーを飲みます。|映画を見ます。|ここで休みます。|日本語を勉強します。"),
        "desire": ("日本へ行きたいです。|コーヒーを飲みたいです。|本を読みたいです。|猫を飼いたいです。|休みたいです。", "日本へ行きます。|コーヒーを飲みます。|本を読みます。|猫がいます。|休みます。"),
        "verb": ("毎日歩きます。|本を読みます。|水を飲みます。|家へ帰ります。|友達と話します。", "これは本です。|あれは駅です。|学生です。|静かです。|きれいです。"),
        "te": ("家へ帰って休みます。|水を飲んで寝ます。|本を読んでいます。|店へ行って買います。|朝起きて食べます。", "家へ帰ります。|水を飲みます。|本を読みます。|店へ行きます。|朝起きます。"),
        "te_request": ("ちょっと待ってください。|ここを見てください。|名前を書いてください。|ゆっくり話してください。|水を飲んでください。", "ちょっと待ちます。|ここを見ます。|名前を書きます。|ゆっくり話します。|水を飲みます。"),
        "progressive": ("今本を読んでいます。|東京に住んでいます。|毎日働いています。|雨が降っています。|猫が寝ています。", "本を読みます。|東京へ行きます。|毎日働きます。|雨が降ります。|猫が寝ます。"),
        "permission": ("ここで写真を撮ってもいいですか。|入ってもいいですか。|食べてもいいですか。|座ってもいいですか。|使ってもいいですか。", "ここで写真を撮ります。|入ります。|食べます。|座ります。|使います。"),
        "prohibition": ("ここで写真を撮ってはいけません。|入ってはいけません。|食べてはいけません。|走ってはいけません。|使ってはいけません。", "ここで写真を撮ります。|入ります。|食べます。|走ります。|使います。"),
        "obligation": ("毎日勉強しなければなりません。|早く帰らなければなりません。|薬を飲まなければなりません。|宿題をしなければなりません。|水を飲まなければなりません。", "毎日勉強します。|早く帰ります。|薬を飲みます。|宿題をします。|水を飲みます。"),
        "ability": ("日本語を話すことができます。|泳ぐことができます。|料理を作ることができます。|漢字を読むことができます。|一人で行くことができます。", "日本語を話します。|泳ぎます。|料理を作ります。|漢字を読みます。|一人で行きます。"),
        "before": ("寝る前に本を読みます。|食べる前に手を洗います。|行く前に電話します。|帰る前に買います。|寝る前に水を飲みます。", "寝た後に本を読みます。|食べてから手を洗います。|行ってから電話します。|帰ってから買います。|水を飲みます。"),
        "experience": ("日本へ行ったことがあります。|寿司を食べたことがあります。|富士山を見たことがあります。|一人で旅行したことがあります。|この本を読んだことがあります。", "日本へ行きます。|寿司を食べます。|富士山を見ます。|一人で旅行します。|この本を読みます。"),
        "listing": ("週末は買い物したり料理したりします。|本を読んだり音楽を聞いたりします。|歩いたり走ったりします。|映画を見たり食べたりします。|歌ったり踊ったりします。", "週末は買い物をします。|本を読みます。|歩きます。|映画を見ます。|歌います。"),
        "plain": ("猫が寝る。|水を飲む。|本を読む。|今日は暑い。|家へ帰る。", "これは本です。|あれは駅です。|私は学生です。|静かです。|きれいです。"),
        "casual": ("今日は暑いね。|明日行くよ。|それは本だ。|もう食べたよ。|元気だね。", "今日は暑いです。|明日行きます。|それは本です。|もう食べました。|元気です。"),
        "comparison": ("犬より猫のほうが好きです。|電車よりバスのほうが安いです。|夏より春のほうが好きです。|コーヒーよりお茶のほうが好きです。|東京より京都のほうが静かです。", "猫が好きです。|バスは安いです。|春は好きです。|お茶を飲みます。|京都は静かです。"),
        "superlative": ("これがいちばん好きです。|春がいちばん好きです。|この店がいちばん安いです。|猫がいちばんかわいいです。|今日は一番暑いです。", "これが好きです。|春が好きです。|この店は安いです。|猫はかわいいです。|今日は暑いです。"),
        "opinion": ("明日は雨だと思います。|この店は安いと思います。|彼は来ると思います。|日本語は楽しいと思います。|猫が好きだと思います。", "明日は雨です。|この店は安いです。|彼は来ます。|日本語は楽しいです。|猫が好きです。"),
        "quote": ("先生は行くと言いました。|彼は大丈夫だと言いました。|友達は買うと言いました。|母は来ると言いました。|田中さんは休むと言いました。", "先生は行きます。|彼は大丈夫です。|友達は買います。|母は来ます。|田中さんは休みます。"),
        "relative": ("昨日買った本です。|駅で会った人です。|私が読んだ本です。|友達が作ったケーキです。|母が撮った写真です。", "これは本です。|駅へ行きます。|私は学生です。|猫が寝ます。|水を飲みます。"),
        "time_clause": ("子どものとき日本に住みました。|暇なとき本を読みます。|帰るとき電話します。|学生のとき東京にいました。|雨のとき家にいます。", "日本に住みました。|本を読みます。|帰ります。|東京にいました。|家にいます。"),
        "reason": ("雨だから家にいます。|時間がないから急ぎます。|疲れたから休みます。|安いから買います。|忙しいから行きません。", "雨です。|時間があります。|元気です。|高いです。|暇です。"),
        "contrast": ("高いけど買います。|忙しいけれど行きます。|小さいが便利です。|雨ですが出かけます。|難しいけど楽しいです。", "高いです。|忙しいです。|小さいです。|雨です。|難しいです。"),
        "potential": ("日本語が話せます。|一人で行けます。|漢字が読めます。|ここで買えます。|明日来られます。", "日本語を話します。|一人で行きます。|漢字を読みます。|ここで買います。|明日来ます。"),
        "plan": ("来年日本へ行くつもりです。|週末は勉強するつもりです。|今日は早く寝るつもりです。|駅で友達に会うつもりです。|新しい本を買うつもりです。", "来年日本へ行きます。|週末は勉強します。|今日は早く寝ます。|駅で友達に会います。|新しい本を買います。"),
        "cond_tara": ("雨が降ったら家にいます。|時間があったら行きます。|安かったら買います。|駅に着いたら電話します。|暇だったら手伝います。", "雨が降ります。|時間があります。|安いです。|駅に着きます。|暇です。"),
        "cond_ba": ("時間があれば行きます。|安ければ買います。|春になれば暖かいです。|練習すれば上手になります。|早く寝れば元気です。", "時間があります。|安いです。|春になります。|練習します。|早く寝ます。"),
        "cond_to": ("春になると花が咲きます。|右に曲がると駅があります。|押すと開きます。|雨が降ると寒いです。|ここを出ると店があります。", "春になります。|花が咲きます。|駅があります。|押します。|雨が降ります。"),
        "giving": ("友達に本をあげました。|母に花をもらいました。|妹が手伝ってくれました。|先生に本をいただきました。|友達がケーキをくれました。", "友達に本を見せました。|母に花を買いました。|妹が手伝いました。|先生に話しました。|友達がケーキを食べました。"),
        "hearsay": ("明日は雨だそうです。|彼は来るそうです。|この店は安いそうです。|先生は休みだそうです。|あの映画は面白いそうです。", "明日は雨です。|彼は来ます。|この店は安いです。|先生は休みです。|あの映画は面白いです。"),
        "appearance": ("雨が降るようです。|彼は元気なようです。|この店は安いようです。|猫は眠いようです。|もう終わったようです。", "雨が降ります。|彼は元気です。|この店は安いです。|猫は眠いです。|もう終わりました。"),
        "likely": ("明日は晴れるらしいです。|彼は学生らしいです。|この店は安いらしいです。|猫が来るらしいです。|駅は近いらしいです。", "明日は晴れます。|彼は学生です。|この店は安いです。|猫が来ます。|駅は近いです。"),
        "passive": ("友達にほめられました。|先生に呼ばれました。|雨に降られました。|犬にかまれました。|この本はよく読まれます。", "友達をほめました。|先生を呼びました。|雨が降りました。|犬を見ました。|この本を読みます。"),
        "causative": ("先生は学生を立たせました。|母は子どもに野菜を食べさせました。|先生は学生に本を読ませました。|父は弟を勉強させました。|友達を待たせました。", "学生が立ちました。|子どもは野菜を食べました。|学生は本を読みました。|弟は勉強しました。|友達を待ちました。"),
        "causative_passive": ("私は母に野菜を食べさせられました。|学生は先生に走らせられました。|子どもは勉強させられました。|私は長く待たせられました。|弟は掃除をさせられました。", "母が野菜を食べました。|学生が走りました。|子どもは勉強しました。|私は待ちました。|弟は掃除をしました。"),
        "honorific": ("先生がいらっしゃいました。|社長がおっしゃいました。|先生が本をくださいました。|先生はもう帰られました。|どうぞお入りください。", "先生が来ました。|社長が言いました。|先生が本をくれました。|先生は帰りました。|中に入ります。"),
        "humble": ("私が資料をいただきます。|後ほど参ります。|私が説明いたします。|先生に申し上げます。|こちらで待っております。", "資料をもらいます。|後で行きます。|説明します。|先生に言います。|ここで待ちます。"),
    },
    "es": {
        "ser": ("Soy estudiante. |Eres mi amigo. |Ella es médica. |Somos de Chile. |Son profesores.".replace(" |", "|"), "Tengo una casa.|Vivo en Madrid.|Hay café.|Voy al parque.|Mi perro duerme."),
        "gender": ("La casa es bonita.|El libro es nuevo.|La niña está cansada.|El gato es pequeño.|La mesa está limpia.", "Corro rápidamente.|Come aquí.|Viven bien.|Hablamos ahora.|Viaja mucho."),
        "article": ("El gato duerme.|La casa es grande.|Un niño juega.|Una amiga canta.|Los libros son nuevos.", "Ana canta.|Pedro corre.|Vivo aquí.|Comemos fuera.|Llegan mañana."),
        "plural": ("Los gatos duermen.|Tengo libros nuevos.|Mis amigos llegan.|Las casas son grandes.|Comemos manzanas.", "El gato duerme.|Tengo un libro.|Mi amigo llega.|La casa es grande.|Como una manzana."),
        "agreement": ("Las casas son bonitas.|Los libros son nuevos.|Mis amigas están cansadas.|Los gatos negros duermen.|Unas niñas pequeñas cantan.", "Corro rápidamente.|Come aquí.|Viven bien.|Hablamos ahora.|Viaja mucho."),
        "estar": ("Estoy en casa.|Ella está feliz.|Estamos aquí.|Los niños están cansados.|Estás cerca.", "Soy Ana.|Es médico.|Somos amigos.|Son de Chile.|Eres estudiante."),
        "ser_vs_estar": ("Soy de Chile.|Estoy en casa.|Ella es médica.|Él está cansado.|Somos amigos.", "Tengo una casa.|Hay café.|Voy al parque.|Como pan.|Duermo bien."),
        "hay": ("Hay una mesa.|Hay dos cafés.|Hay un gato aquí.|No hay leche.|Hay muchas casas.", "Tengo una mesa.|Veo dos cafés.|El gato está aquí.|Compro leche.|Las casas son grandes."),
        "number": ("Tengo dos gatos.|Hay tres cafés.|Son veinte euros.|Vivo en el número cinco.|Comemos cuatro panes.", "Tengo gatos.|Hay café.|Son estudiantes.|Vivo cerca.|Comemos pan."),
        "price": ("¿Cuánto cuesta el café?|La casa cuesta cien euros.|¿Cuánto cuesta?|Estos zapatos cuestan mucho.|El libro cuesta diez euros.", "El café está rico.|La casa es grande.|¿Dónde está?|Los zapatos son nuevos.|El libro es interesante."),
        "ar_present": ("Hablo español.|Trabajo en casa.|Estudio cada día.|Compramos café.|Ella habla con Ana.", "Ayer comí pan.|Quiero dormir.|La casa es grande.|Vive en Madrid.|Hay una mesa."),
        "er_ir_present": ("Como pan.|Bebemos agua.|Vivo en Madrid.|Escriben cartas.|¿Quieres café?", "Hablo español.|Trabaja en casa.|Estudio cada día.|Compramos café.|Ella habla con Ana."),
        "question_words": ("¿Qué quieres?|¿Dónde vive Ana?|¿Cuándo llega el tren?|¿Qué lees?|¿Dónde está la casa?", "Quiero café.|Ana vive aquí.|El tren llega mañana.|Leo un libro.|La casa está cerca."),
        "gustar": ("Me gusta el café.|Te gustan los gatos.|A Ana le gusta bailar.|Nos gusta la música.|No me gustan las cebollas.", "Quiero café.|Tienes gatos.|Ana baila.|Escuchamos música.|No como cebollas."),
        "encantar": ("Me encanta el café.|Te encantan los libros.|A Ana le encanta bailar.|Nos encantan los gatos.|Les encanta viajar.", "Me gusta el café.|Lees libros.|Ana baila.|Tenemos gatos.|Quiero viajar."),
        "tener": ("Tengo una casa.|Tienes dos hermanos.|Ella tiene café.|Tenemos tiempo.|Tienen un perro.", "Soy Ana.|Estás aquí.|Voy al parque.|Hago café.|Quiero dormir."),
        "ir": ("Voy a casa.|Vamos al parque.|Ella va a Madrid.|Van en tren.|Fui al mercado.", "Tengo una casa.|Soy Ana.|Hago café.|Quiero dormir.|Puedo ayudar."),
        "hacer": ("Hago café.|Ella hace la cena.|Hacemos ejercicio.|¿Qué haces?|Hicieron una fiesta.", "Tengo una casa.|Voy al parque.|Soy Ana.|Quiero dormir.|Puedo ayudar."),
        "querer": ("Quiero café.|Ella quiere viajar.|Queremos aprender.|¿Quieres agua?|Quieren descansar.", "Tengo una casa.|Voy al parque.|Soy Ana.|Hago café.|Puedo ayudar."),
        "poder": ("Puedo ayudarte.|Ella puede venir.|Podemos caminar.|¿Puedes abrir la puerta?|Pueden estudiar aquí.", "Tengo una casa.|Voy al parque.|Soy Ana.|Hago café.|Quiero dormir."),
        "ir_a": ("Voy a estudiar.|Ella va a comer.|Vamos a viajar.|Van a comprar pan.|Vas a dormir.", "Estudio ahora.|Ella come pan.|Viajamos mañana.|Compran café.|Duermes bien."),
        "reflexive": ("Me levanto temprano.|Se ducha por la mañana.|Nos llamamos Ana y Luis.|Te lavas las manos.|Se acuestan tarde.", "Me gusta el café.|Ella come pan.|Nosotros vivimos aquí.|Tú compras leche.|Ellos estudian español."),
        "direct_object": ("Lo veo cada día.|La compro mañana.|Los conozco bien.|Las quiero mucho.|¿Lo tienes?", "Veo a Ana.|Compro pan.|Conozco a Pedro.|Quiero café.|Tienes una casa."),
        "gerund": ("Estoy comiendo.|Sigue lloviendo.|Estamos hablando.|Está escribiendo una carta.|Están viviendo aquí.", "Como pan.|Lloverá mañana.|Hablamos español.|Escribe una carta.|Viven aquí."),
        "comparison": ("Tengo más tiempo que Ana.|Hay menos café que ayer.|Es tan alto como su padre.|María corre más que Luis.|Este libro es menos caro que aquel.", "Tengo tiempo.|Hay café.|Es alto.|María corre.|Este libro es caro."),
        "preterite": ("Ayer compré pan.|Viajamos el lunes.|Ella llegó temprano.|Comieron en casa.|Fui al mercado.", "Hoy compro pan.|Ahora viajo a casa.|Ella llega temprano.|Comemos en casa.|Voy al mercado."),
        "ser_ir_past": ("Ayer fui al parque.|Ella fue profesora.|Fuimos a casa.|Eran amigos.|Fueron al cine.", "Voy al parque.|Ella es profesora.|Vamos a casa.|Son amigos.|Van al cine."),
        "imperfect": ("Cuando era niño, jugaba aquí.|Antes vivíamos en Madrid.|Llovía mucho.|Ella estudiaba por la noche.|Tenía diez años.", "Ayer jugué aquí.|Ahora vivimos en Madrid.|Llueve mucho.|Ella estudia por la noche.|Tengo diez años."),
        "mixed_past": ("Ayer llovía cuando salí.|Comía mientras ella estudiaba.|Cuando era niño, fui a México.|Vivíamos allí y luego nos mudamos.|Ella cocinaba cuando llegué.", "Hoy llueve y salgo.|Como mientras ella estudia.|Soy niño.|Viven allí.|Ella cocina."),
        "indirect_object": ("Le doy un libro.|Les escribimos una carta.|A Ana le gusta el café.|Les cuento la historia.|Le mando un mensaje.", "Veo un libro.|Escribo una carta.|Ana compra café.|Cuento la historia.|Mando el mensaje."),
        "double_object": ("Se lo doy ahora.|Se la compré ayer.|Se los enviamos.|Se las voy a mostrar.|Se lo conté.", "Lo doy ahora.|La compré ayer.|Los enviamos.|Las voy a mostrar.|Lo conté."),
        "perfect": ("He comido pan.|Hemos viajado mucho.|Ella ha escrito una carta.|Han llegado tarde.|¿Has visto la película?", "Comí pan.|Viajamos mucho.|Ella escribió una carta.|Llegan tarde.|¿Ves la película?"),
        "imperative": ("Habla más despacio.|Come la fruta.|Escribe tu nombre.|Ven aquí.|Dime la verdad.", "Hablas despacio.|Comes fruta.|Escribes tu nombre.|Vienes aquí.|Me dices la verdad."),
        "future": ("Mañana viajaré.|Ella tendrá tiempo.|Comeremos en casa.|Lloverá esta tarde.|Vendrán pronto.", "Ayer viajé.|Ella tiene tiempo.|Comemos en casa.|Llueve hoy.|Vienen pronto."),
        "conditional": ("Me gustaría un café.|Ella viajaría mañana.|Comeríamos aquí.|Podrías ayudarme.|Tendrían más tiempo.", "Me gusta el café.|Ella viaja mañana.|Comemos aquí.|Puedes ayudarme.|Tienen más tiempo."),
        "subjunctive": ("Quiero que vengas.|Ojalá llueva mañana.|Espero que estés bien.|Es posible que llegue tarde.|Quiero que estudies.", "Vienes mañana.|Llueve hoy.|Estás bien.|Llega tarde.|Estudias mucho."),
        "por_para": ("Este regalo es para Ana.|Caminamos por el parque.|Salgo para Madrid.|Lo hice por ti.|Estudia para el examen.", "Este regalo es de Ana.|Caminamos en el parque.|Vivo en Madrid.|Lo hice contigo.|Estudia mucho."),
    },
    "fr": {
        "etre": ("Je suis étudiant.|Tu es mon ami.|Elle est médecin.|Nous sommes à Paris.|Ils sont français.", "J'ai une maison.|Il va au parc.|Je fais du café.|Elle aime lire.|Nous partons demain."),
        "gender": ("La maison est jolie.|Le livre est nouveau.|La fille est fatiguée.|Le chat est petit.|La table est propre.", "Je cours vite.|Il mange ici.|Nous parlons bien.|Ils arrivent demain.|Elle dort beaucoup."),
        "article": ("Le chat dort.|La maison est grande.|Un enfant joue.|Une amie chante.|Les livres sont nouveaux.", "Marie chante.|Paul court.|Je vis ici.|Nous mangeons dehors.|Ils arrivent demain."),
        "avoir": ("J'ai un chat.|Elle a une maison.|Nous avons du pain.|Tu as le livre.|Ils ont deux enfants.", "Je suis étudiant.|Elle est ici.|Nous allons au parc.|Tu fais du café.|Ils aiment lire."),
        "negation": ("Je ne parle pas.|Il n'aime pas le café.|Nous ne sommes pas prêts.|Elle ne mange pas ici.|Tu ne viens pas demain.", "Je parle français.|Il aime le café.|Nous sommes prêts.|Elle mange ici.|Tu viens demain."),
        "agreement": ("Les maisons sont grandes.|Les filles sont fatiguées.|Un petit chat dort.|Des livres intéressants.|La rue est calme.", "Je cours vite.|Il mange ici.|Nous parlons bien.|Ils arrivent demain.|Elle dort beaucoup."),
        "adjective_position": ("Un petit café ouvre.|Une grande maison est ici.|Un bon livre est utile.|Une jolie rue existe.|Un vieux chat dort.", "Le café ouvre.|La maison est ici.|Le livre est utile.|La rue existe.|Le chat dort."),
        "er_present": ("Je parle français.|Tu aimes le café.|Elle commande un thé.|Nous mangeons ici.|Ils regardent un film.", "Je finis mon livre.|Tu prends le train.|Elle vient demain.|Nous sommes prêts.|Ils ont faim."),
        "question_forms": ("Est-ce que tu viens?|Qui parle français?|Où est la gare?|Quand arrive le train?|Est-ce qu'elle travaille?", "Tu viens demain.|Marie parle français.|La gare est ici.|Le train arrive tôt.|Elle travaille ici."),
        "question_words": ("Qui vient demain?|Où est le café?|Quand part le train?|Qui parle?|Où habites-tu?", "Paul vient demain.|Le café est ici.|Le train part tôt.|Marie parle.|J'habite ici."),
        "il_y_a": ("Il y a un café.|Il y a deux livres.|Il n'y a pas de lait.|Il y a une gare ici.|Il y a beaucoup de monde.", "J'ai un café.|Deux livres sont là.|Le lait est frais.|La gare est près.|Beaucoup de gens arrivent."),
        "number": ("J'ai deux chats.|Il y a trois cafés.|Ça coûte vingt euros.|Nous avons quatre livres.|Elle a dix ans.", "J'ai des chats.|Il y a du café.|C'est cher.|Nous avons des livres.|Elle est jeune."),
        "price": ("Ça coûte combien?|Le café coûte trois euros.|Combien coûte ce livre?|Ces chaussures coûtent cher.|La chambre coûte cent euros.", "Le café est bon.|Le livre est intéressant.|Où est la gare?|Ces chaussures sont belles.|La chambre est grande."),
        "aimer": ("J'aime le café.|Elle adore les livres.|Nous préférons le thé.|Tu aimes danser.|Ils adorent voyager.", "Je bois du café.|Elle lit un livre.|Nous prenons le thé.|Tu danses bien.|Ils voyagent souvent."),
        "partitive": ("Je bois du café.|Elle mange de la soupe.|Nous achetons des pommes.|Il veut du pain.|Tu prends de l'eau.", "J'aime le café.|Elle lit un livre.|Nous prenons le train.|Il veut le pain.|Tu regardes la télé."),
        "aller": ("Je vais au marché.|Elle va à Paris.|Nous allons bien.|Ils vont à l'école.|Tu vas chez Paul.", "Je fais du café.|Elle vient demain.|Nous prenons le train.|Ils parlent français.|Tu manges ici."),
        "faire": ("Je fais du café.|Elle fait la cuisine.|Nous faisons du sport.|Qu'est-ce que tu fais?|Ils font un gâteau.", "Je vais au marché.|Elle vient demain.|Nous prenons le train.|Ils parlent français.|Tu manges ici."),
        "venir": ("Je viens demain.|Elle vient de Paris.|Nous venons en train.|Ils viennent souvent.|Tu viens avec nous?", "Je vais au marché.|Elle fait du café.|Nous prenons le train.|Ils parlent français.|Tu manges ici."),
        "prendre": ("Je prends le train.|Elle prend un café.|Nous prenons le bus.|Ils prennent le déjeuner.|Tu prends ce livre.", "Je vais au marché.|Elle fait du café.|Nous venons demain.|Ils parlent français.|Tu manges ici."),
        "preposition_a": ("Je vais à Paris.|Elle parle à Paul.|Nous sommes à la gare.|Il pense à son ami.|Tu habites à Lyon.", "Je suis en France.|Elle vient de Paris.|Nous sommes chez Paul.|Il marche dans la rue.|Tu pars demain."),
        "preposition_en": ("Je vis en France.|Elle voyage en train.|Nous partons en été.|Il travaille en ville.|Tu vas en Espagne.", "Je vais à Paris.|Elle parle à Paul.|Nous sommes chez Paul.|Il marche dans la rue.|Tu pars demain."),
        "preposition_au": ("Je vais au marché.|Elle travaille au café.|Nous allons au cinéma.|Il habite au Canada.|Tu joues au tennis.", "Je vais à Paris.|Elle est en France.|Nous sommes chez Paul.|Il marche dans la rue.|Tu pars demain."),
        "preposition_chez": ("Je vais chez Paul.|Elle mange chez sa mère.|Nous dormons chez eux.|Il travaille chez lui.|Tu viens chez moi.", "Je vais à Paris.|Elle est en France.|Nous sommes au café.|Il marche dans la rue.|Tu pars demain."),
        "near_future": ("Je vais manger.|Elle va partir.|Nous allons voyager.|Ils vont acheter du pain.|Tu vas dormir.", "Je mange maintenant.|Elle part demain.|Nous voyageons souvent.|Ils achètent du pain.|Tu dors bien."),
        "reflexive": ("Je me lève tôt.|Elle se douche le matin.|Nous nous appelons Léa et Paul.|Tu te laves les mains.|Ils se couchent tard.", "J'aime le café.|Elle mange du pain.|Nous vivons ici.|Tu achètes du lait.|Ils étudient le français."),
        "possessive": ("Mon livre est ici.|Ma maison est grande.|Mes amis arrivent.|Mon chat dort.|Mes chaussures sont neuves.", "Le livre est ici.|La maison est grande.|Les amis arrivent.|Un chat dort.|Ces chaussures sont neuves."),
        "demonstrative": ("Ce livre est utile.|Cette maison est grande.|Ces amis arrivent.|Ce café est bon.|Cette rue est calme.", "Le livre est utile.|La maison est grande.|Les amis arrivent.|Un café est bon.|La rue est calme."),
        "perfect_avoir": ("J'ai mangé du pain.|Elle a écrit une lettre.|Nous avons visité Paris.|Ils ont fini le travail.|Tu as vu le film.", "Je mange du pain.|Elle écrit une lettre.|Nous visitons Paris.|Ils finissent le travail.|Tu vois le film."),
        "etre_aux": ("Elle est partie tôt.|Ils sont arrivés hier.|Nous sommes venus en train.|Il est né à Lyon.|Elles sont allées au marché.", "Elle part tôt.|Ils arrivent demain.|Nous venons en train.|Il naît à Lyon.|Elles vont au marché."),
        "direct_object": ("Je le vois.|Elle la prend.|Nous les aimons.|Tu les connais.|Il la cherche.", "Je vois Paul.|Elle prend le train.|Nous aimons le café.|Tu connais Marie.|Il cherche son livre."),
        "imperfect": ("Quand j'étais petit, je jouais ici.|Il faisait froid.|Nous habitions à Lyon.|Elle travaillait le soir.|Tu avais dix ans.", "Hier, j'ai joué ici.|Il fait froid.|Nous habitons à Lyon.|Elle travaille le soir.|Tu as dix ans."),
        "mixed_past": ("Il pleuvait quand je suis sorti.|Je lisais quand elle est arrivée.|Nous habitions ici puis nous sommes partis.|Elle cuisinait quand il a appelé.|Quand j'étais petit, je suis allé à Paris.", "Il pleut quand je sors.|Je lis quand elle arrive.|Nous habitons ici.|Elle cuisine maintenant.|Je suis petit."),
        "indirect_lui": ("Je lui parle.|Elle lui donne un livre.|Nous lui écrivons.|Tu lui téléphones.|Il lui répond.", "Je le vois.|Elle la connaît.|Nous aimons le café.|Tu les prends.|Il cherche son livre."),
        "indirect_leur": ("Je leur parle.|Elle leur donne un livre.|Nous leur écrivons.|Tu leur téléphones.|Il leur répond.", "Je les vois.|Elle la connaît.|Nous aimons le café.|Tu le prends.|Il cherche son livre."),
        "y_pronoun": ("J'y vais demain.|Elle y pense souvent.|Nous y habitons.|Tu y retournes.|Il y travaille.", "Je vais demain.|Elle pense souvent.|Nous habitons ici.|Tu retournes chez toi.|Il travaille au café."),
        "en_pronoun": ("J'en veux un.|Elle en parle souvent.|Nous en avons trois.|Tu en prends?|Il en achète.", "Je veux un livre.|Elle parle souvent.|Nous avons trois chats.|Tu prends le train?|Il achète du pain."),
        "comparison": ("Il est plus grand que moi.|Elle est moins chère que ça.|C'est aussi bon que le thé.|Paul court plus vite que Léa.|Le train est moins rapide que l'avion.", "Il est grand.|Elle est chère.|C'est bon.|Paul court vite.|Le train est rapide."),
        "imperative": ("Parle plus lentement.|Mange ta soupe.|Écris ton nom.|Viens ici.|Prends le train.", "Tu regardes un film.|Tu finis ta soupe.|Tu lis le journal.|Tu arrives demain.|Tu comprends le texte."),
        "future": ("Je voyagerai demain.|Elle aura le temps.|Nous mangerons ici.|Il fera beau.|Ils viendront bientôt.", "J'ai voyagé hier.|Elle a le temps.|Nous mangeons ici.|Il fait beau.|Ils viennent bientôt."),
        "conditional": ("Je voudrais un café.|Elle voyagerait demain.|Nous mangerions ici.|Tu pourrais m'aider.|Ils auraient plus de temps.", "Je veux un café.|Elle voyage demain.|Nous mangeons ici.|Tu peux m'aider.|Ils ont du temps."),
        "relative": ("La femme qui parle est ma sœur.|Le livre que je lis est bon.|La ville où j'habite est calme.|Le café qui ouvre est petit.|Le film que tu aimes est français.", "La femme parle.|Je lis un livre.|J'habite en ville.|Le café ouvre.|Tu aimes le film."),
        "subjunctive": ("Il faut que tu viennes.|Je veux que tu sois heureux.|Il faut que nous partions.|Je souhaite qu'elle réussisse.|Je veux qu'ils fassent attention.", "Tu viens demain.|Tu es heureux.|Nous partons.|Elle réussit.|Ils font attention."),
    },
}


def read_theme_rows() -> dict[str, list[list[str]]]:
    source = THEMES_PATH.read_text(encoding="utf-8")
    result: dict[str, list[list[str]]] = {}
    for lang in ("ja", "es", "fr"):
        start = source.index(f"const {lang}: Row[] = [")
        end = source.index("\n];", start)
        rows = []
        for line in source[start:end].splitlines()[1:]:
            line = line.strip()
            if line.startswith('["'):
                rows.append(json.loads(line.rstrip(",")))
        result[lang] = rows
    return result


def split_points(lang: str, theme_no: int, value: str) -> list[str]:
    parts = [part.strip() for part in value.split("；")]
    extra_comma_themes = {
        "ja": {4, 28},
        "es": {8, 10, 15},
        "fr": {8, 9, 11, 18, 24},
    }
    if theme_no in extra_comma_themes.get(lang, set()):
        return [
            sub.strip()
            for part in parts
            for sub in part.split("、")
            if sub.strip()
        ]
    if lang == "fr" and theme_no == 3:
        return [sub.strip() for sub in parts[0].split("与") if sub.strip()]
    if lang == "fr" and theme_no == 19:
        return [sub.strip() for sub in parts[0].split("/") if sub.strip()]
    return [part for part in parts if part]


def slugify(value: str) -> str:
    value = value.lower().replace("〜", "").replace("／", "-").replace("/", "-")
    value = re.sub(r"[^a-z0-9]+", "-", value).strip("-")
    return value or "form"


def build() -> dict[str, int]:
    themes = read_theme_rows()
    counts = {}
    for lang, rows in themes.items():
        points = []
        fixtures = {}
        for theme_no, row in enumerate(rows, start=1):
            zh_title, en_title, forms = row[:3]
            groups = split_points(lang, theme_no, forms)
            families = GROUP_FAMILIES[lang][theme_no - 1]
            if len(groups) != len(families):
                raise ValueError(
                    f"{lang} theme {theme_no}: {len(groups)} forms, "
                    f"{len(families)} detector families"
                )
            slug_counts: dict[str, int] = {}
            for raw, family in zip(groups, families):
                slug = slugify(family)
                slug_counts[slug] = slug_counts.get(slug, 0) + 1
                if slug_counts[slug] > 1:
                    slug = f"{slug}-{slug_counts[slug]}"
                point_id = f"{lang}-{theme_no:02}-{slug}"
                detector, approx = RULES[lang][family]
                points.append(
                    {
                        "id": point_id,
                        "theme": theme_no,
                        "name": {
                            "zh": f"{zh_title}：{raw}",
                            "en": f"{en_title}: {family.replace('_', ' ').title()}",
                        },
                        "pattern": raw,
                        "prerequisites": [],
                        "detector": detector,
                        **({"approx": True} if approx else {}),
                    }
                )
                positive, negative = EXAMPLES[lang][family]
                fixtures[point_id] = {
                    "pos": [sentence.strip() for sentence in positive.split("|")],
                    "neg": [sentence.strip() for sentence in negative.split("|")],
                }
        (OUT_ROOT / lang).mkdir(parents=True, exist_ok=True)
        (OUT_ROOT / lang / "grammar_points.json").write_text(
            json.dumps(points, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        (OUT_ROOT / lang / "grammar_tests.json").write_text(
            json.dumps(fixtures, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        (OUT_ROOT / lang / "README.md").write_text(
            "# Grammar fixtures\n\n"
            "These level-appropriate fixture sentences are prototypes and all need "
            "native-speaker review before they are used as learning content.\n",
            encoding="utf-8",
        )
        counts[lang] = len(points)
    return counts


if __name__ == "__main__":
    print(json.dumps(build(), ensure_ascii=False, sort_keys=True))
