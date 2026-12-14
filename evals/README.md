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
