# Lingloom

兴趣驱动的多语言学习 Web App（日语 / 西班牙语 / 法语）。学习者说出感兴趣的话题，系统生成严格匹配当前水平的文本，围绕文本学习词汇、语法和读音，用口诀记住难点，用间隔重复长期积累。

> **当前阶段：可交互前端原型。** 全部界面可点击，数据为示例数据；生成流水线、批改、对话由本地模拟代替（接口形状与规格一致）。TTS 暂用浏览器语音合成。

## 运行

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # 单元测试（推荐规则、休息日额度、主题推进、FSRS、罗马字、重音判分、i18n 键一致、token 守卫）
pnpm build        # 静态导出到 out/
```

合并到 `main` 后，`.github/workflows/pages.yml` 会把原型发布到 GitHub Pages。

## 原型覆盖的界面

| 区域 | 路由 | 对应规格 |
|---|---|---|
| 新手流程 | `/onboarding` | §8 |
| 今日首页 | `/today` | F2、§4.2 |
| 兴趣输入 | `/learn` | F3 |
| 学习段 A：生成 → 读和听 → 语法 → 生词 → 输出 → 完成 | `/session` | F4–F7、F9、§11.4 |
| 复习概览 / 复习段 B | `/review`、`/review/run` | F7（R1/R2/R3/K/G/E 卡、ts-fsrs、顽固卡口诀） |
| 输出段 C：写作批改、跟读、最小对立对 | `/practice` | F8、F9 |
| AI 情景对话与报告 | `/conversation` | F10、F13 |
| 旅程图 / 打卡格子 / 数据 | `/journey` | F12 |
| 文本库与重读对比 | `/library` | F11 |
| 入门模块 | `/intro` | §5.2 |
| 分级测试 | `/placement` | §5.2 |
| 我的 / 设置 | `/me` | F1、F17、F19 |
| 管理视图 | `/admin` | F15、§1.2 |

## 结构

```
app/            页面
components/     UI 组件、阅读器、IP 形象 Loomi（SVG）
lib/core/       与语言无关的规则：推荐、段长、休息日额度、主题推进、FSRS 封装、判分
lib/content/    三门语言的主题序列、示例文本、词典、入门项、最小对立对、场景
messages/       界面翻译（zh.json / en.json）
app/globals.css 设计 tokens（唯一允许出现色值的地方）
tests/unit/     Vitest
```

`services/analyzer/` contains the Python 3.12 FastAPI analysis service and grammar-point detector library for Japanese, Spanish, and French; see its README for local setup and test instructions.
