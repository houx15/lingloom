# 阅读标注评测

从仓库根目录运行全部语言的评测：

```bash
python evals/run_readings.py
```

| 数据集 | 内容 | `format` | 指标与通过阈值 |
| --- | --- | --- | --- |
| `ja/readings.json` | 300 个日语句子的读音标注 | `reading: hiragana for the whole sentence without punctuation; alternatives allowed` | mora accuracy ≥ 0.99 |
| `es/stress.json` | 345 个西班牙语单词的重音标注 | `one uppercase letter marks the stressed vowel` | word accuracy ≥ 0.995 |
| `fr/silent_liaison.json` | 201 个法语句子的静音字母与连诵标注 | `[x] marks silent letters; ‿ after a word marks a mandatory liaison into the next word` | word accuracy ≥ 0.97 |

三个数据集均为 `reviewed: false`。标注由 AI 起草，尚未经过母语者审核，因此不是母语者金标准。遇到分歧时先保留数据，留待之后的母语者 review sheets 审核。

## 语法点检测评测

从仓库根目录运行全部语言的评测：

```bash
python evals/run_grammar.py --no-fail
```

| 数据集 | 内容 | Precision | Recall | 结果 |
| --- | --- | ---: | ---: | --- |
| `ja/grammar.json` | 300 个日语句子中的语法点 | 0.9788 | 0.9637 | 达标 |
| `es/grammar.json` | 300 个西班牙语句子中的语法点 | 0.9616 | 0.9188 | 达标 |
| `fr/grammar.json` | 300 个法语句子中的语法点 | 0.9600 | 0.8356 | Recall 未达标 |

指标按（句子，语法点）对进行 micro-average；SPEC 阈值为 precision ≥ 0.95、recall ≥ 0.90。日语和西班牙语达标；法语 recall 低于阈值，因此 CI 当前以 `--no-fail` 报告结果，不阻断构建。所有语言达标后再切换为阻断式评测。

三个数据集均为 `reviewed: false`，表示由 AI 起草，尚未经过母语者审核，不是母语者金标准。标签格式为 `points: every gated (non-approx) grammar point id from content/<lang>/grammar_points.json that occurs in the sentence`；标签按语法点定义标出句中所有符合条件的 gated、non-approx 语法点。
