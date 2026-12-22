# Lingloom

兴趣驱动的多语言学习 Web App（日语 / 西班牙语 / 法语）。学习者说出感兴趣的话题，系统生成严格匹配当前水平的文本，围绕文本学习词汇、语法和读音，用口诀记住难点，用间隔重复长期积累。

> **当前阶段：可每日使用。** 界面、学习段和间隔复习都已可用，进度先存本机；登录后同步到 Supabase，并可用 AI 生成文本、批改和对话（需要函数里的模型密钥和 analyzer 服务）。未登录时生成、批改、对话由本地示例代替，TTS 用浏览器语音合成。现状、真假与待办见 [`docs/takeover.md`](docs/takeover.md)。

## 运行

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # 单元测试（推荐规则、休息日额度、主题推进、FSRS、罗马字、重音判分、i18n 键一致、token 守卫）
pnpm build        # 静态导出到 out/
```

合并到 `main` 后，`.github/workflows/pages.yml` 会自动发布到 GitHub Pages（<https://houx15.github.io/lingloom/>）。iPhone 上在 Safari 里“分享 → 添加到主屏幕”即可当 App 用。

### 手机上先试本机构建

```bash
pnpm build
pnpm serve --host 0.0.0.0 --port 3210   # 同一网络（或 Tailscale）里的手机打开 http://<本机 IP>:3210/
```

### 每日流程走查（两个模拟日期，手机尺寸，真实浏览器）

```bash
pnpm build && pnpm serve --host 127.0.0.1 --port 3210 &
node tests/e2e/daily-flow.mjs            # WebKit；BROWSER=chromium 换内核
```

脚本只操作真实界面，把浏览器时钟拨到第二天，每一步截图到 `.e2e-shots/`，并检查进度是否保存、第二天是否有到期复习。

### 账号与同步场景（本地 Supabase 替身）

```bash
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4390 NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key \
NEXT_PUBLIC_GENERATE_URL=http://127.0.0.1:4390/functions/v1/generate pnpm build
pnpm serve --host 127.0.0.1 --port 3211 &
node tests/e2e/sync-flow.mjs        # 自己在 4390 端口起一个 Supabase 替身
```

复现评审里报告的几条路径：访客进度登录后是否还在、云端写入失败后杀掉页面再打开、同步失败时退出登录、旧数据的第二台设备、设置密码需要邮箱验证码、生成途中切到后台、跨过午夜。截图在 `.e2e-sync-shots/`。

```bash
node tests/e2e/sync-flow-2.mjs        # 第二轮：首次拉取很慢时继续学习、拉取途中退出登录、账号连不上、访客并入已设置的账号、旧卡片对新卡片、暂停的学习段跨退出登录
```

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
