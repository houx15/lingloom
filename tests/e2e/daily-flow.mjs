#!/usr/bin/env node
// Walks "today's 10 minutes" on a phone-sized screen across two simulated days and saves a
// screenshot of every step. It drives the real UI only (no state seeding); day 2 is reached by
// moving the browser clock forward, so day boundaries and card due dates are exercised for real.
//
//   pnpm build && pnpm serve --host 127.0.0.1 --port 3210
//   node tests/e2e/daily-flow.mjs
//
// Env: BASE (default http://127.0.0.1:3210), BROWSER=webkit|chromium (default webkit, closest to iOS Safari),
//      OUT (screenshot directory), START (ISO timestamp for day 1, default: 08:00 today).
import { webkit, chromium, devices } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WORDS } from "../../lib/content/index.ts";
import { JA_TEXTS } from "../../lib/content/ja.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE ?? "http://127.0.0.1:3210";
const OUT = process.env.OUT ?? path.join(here, "../../.e2e-shots");
const BROWSER = process.env.BROWSER ?? "webkit";
const START = process.env.START ? new Date(process.env.START) : (() => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 8, 0, 0, 0);
})();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const launcher = { webkit, chromium }[BROWSER];
if (!launcher) throw new Error(`Unknown browser ${BROWSER}`);
const browser = await launcher.launch();
const PHONE = { ...devices["iPhone 13"], deviceScaleFactor: 2, locale: "zh-CN" };
let context = await browser.newContext(PHONE);
let page = await context.newPage();
const problems = [];
const report = (text) => { problems.push(text); console.log(`  ERROR  ${text}`); };
const watch = (target) => {
  target.on("pageerror", (error) => report(`pageerror: ${error.message}`));
  target.on("console", (message) => { if (message.type() === "error") report(`console.error: ${message.text()}`); });
};
watch(page);


let shotNo = 0;
async function shot(name) {
  await page.waitForTimeout(450);
  const file = `${String(++shotNo).padStart(2, "0")}-${name.replace(/^\d+-/, "")}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`  screenshot ${file}  ${new URL(page.url()).pathname}`);
}
function check(ok, message) {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${message}`);
  if (!ok) problems.push(`check failed: ${message}`);
}
const bodyText = () => page.locator("body").innerText().then((text) => text.replace(/\s+/g, " "));
async function click(name, exact = false) {
  const target = page.getByRole("button", { name, exact }).last();
  await target.scrollIntoViewIfNeeded();
  await target.click();
}
const store = () => page.evaluate(() => JSON.parse(window.localStorage.getItem("lingloom-v1") ?? "null")?.state ?? null);
const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const findWord = (predicate) => Object.values(WORDS.ja).find(predicate);

const TYPE_LABEL = { 识义: "R1", 听义: "R2", 产出: "R3", 读音: "K", 阴阳性: "G", 纠错: "E" };

/** Answers the grammar exercises of a sample text correctly, like a learner who read the explanation. */
async function doExercises(sampleText, firstShot) {
  for (let index = 0; index < sampleText.focus.exercises.length; index += 1) {
    const exercise = sampleText.focus.exercises[index];
    if (index === 0 && firstShot) await shot(firstShot);
    if (exercise.kind === "cloze") {
      await page.getByRole("button", { name: exercise.answer, exact: true }).click();
    } else if (exercise.kind === "order") {
      for (const part of exercise.answer) await page.getByRole("button", { name: part, exact: true }).last().click();
    } else {
      // Type romaji: the input aid converts it to kana.
      await page.locator("textarea").first().fill(exercise.answer === "飲みません" ? "nomimasen" : "nemasen");
    }
    await click("检查", true);
    await page.getByRole("button", { name: "继续", exact: true }).waitFor();
    if (index === 0 && firstShot) await shot(firstShot.replace("exercise", "exercise-feedback"));
    await click("继续", true);
  }
}

/** Answers one review card, reveals it and rates it. Returns the card type. */
async function answerCard(grade) {
  const type = TYPE_LABEL[(await page.locator("span.rounded-chip").first().innerText()).trim()];
  const typed = type === "R3" || type === "K" || type === "E";
  if (typed) {
    const shown = (await page.locator("p.text-4xl, p.text-2xl").first().innerText()).trim();
    const answer = type === "K"
      ? findWord((item) => item.lemma === shown)?.reading
      : type === "R3"
        ? findWord((item) => item.gloss.zh === shown)?.lemma
        : (await page.locator("textarea").first().inputValue()).replace("で行きます", "へ行きます");
    await page.locator("textarea").first().fill(answer ?? "わからない");
  }
  if (type !== "G") await click(typed ? "检查" : "显示答案", true);
  await click(grade);
  return type;
}

const day1 = START;
const day2 = new Date(day1.getTime() + 24 * 3600 * 1000);
const graded = [];
const day2Types = [];

try {
// ---------- Day 1: first open ----------
await page.clock.setFixedTime(day1);
console.log(`Day 1 (${dayKey(day1)} 08:00): first open`);
await page.goto(`${BASE}/`);
await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
check(await page.evaluate(() => window.localStorage.getItem("lingloom-v1") === null), "fresh visitor starts with no saved state");
await shot("01-first-open");
await click("下一步");
await shot("02-onboarding-language");
await click("下一步");
await click("学过一点，从第一个主题开始");
await click("下一步");
await shot("03-onboarding-minutes");
await click("下一步");
await click("输入第一个话题");
await page.waitForURL(/\/learn/, { timeout: 30_000 });
await shot("04-learn-topic");
check(/未登录时读的是内置示例文本|没有连接生成服务/.test(await bodyText()), "signed-out visitor is told the text will be a sample");

// ---------- Day 1: read a short text ----------
await page.getByPlaceholder(/比如/).fill("咖啡");
await click("生成文本");
await page.waitForURL(/\/session/, { timeout: 30_000 });
await page.getByRole("button", { name: "开始阅读" }).waitFor({ timeout: 30_000 });
await shot("05-session-sample-text");
await click("开始阅读");
await page.getByRole("button", { name: "下一步：语法" }).waitFor();
await shot("06-session-reading");
await click("下一步：语法");
await page.getByRole("button", { name: /道小练习/ }).waitFor();
await shot("07-session-grammar");
await click(/道小练习/);
await doExercises(JA_TEXTS[0], "08-session-exercise");
await page.getByRole("button", { name: /加入复习/ }).waitFor();
await shot("10-session-new-words");
const wordsButton = (await bodyText()).match(/加入复习（(\d+)）/);
check(Boolean(wordsButton), `new words step offers words to add (${wordsButton?.[1]})`);
await click(/加入复习/);

await page.getByRole("button", { name: "提交批改" }).waitFor();
await page.locator("textarea").first().fill("私は毎朝コーヒーを飲みます。");
await shot("11-session-output");
await click("提交批改");
await page.getByRole("button", { name: "完成本段" }).waitFor({ timeout: 15_000 });
await shot("12-session-output-feedback");
await click("完成本段");
await page.getByText("这一段完成了").waitFor();
await shot("13-session-done");
let state = await store();
check(state.doneByDate[dayKey(day1)]?.A?.includes("ja"), "day 1: reading session saved as done");
const learning = Object.values(state.wordStatus).filter((status) => status === "learning").length;
check(learning >= 3, `day 1: ${learning} words added to review`);
check(state.library.length === 1, "day 1: text stored in the library");
await click("回到今日");
await page.waitForURL(/\/today/);
await shot("14-today-after-reading");

// ---------- Day 1: review the words just learned ----------
state = await store();
check(state.cards.length === 0, "day 1: nothing has been reviewed yet");
check((await bodyText()).includes("先复习，记得更牢"), "day 1: home now recommends the review");
await click("开始");
await page.waitForURL(/\/review\/run/, { timeout: 30_000 });
await shot("15-review-first-card");

for (let index = 0; index < 60 && !(await page.getByText("复习完成").count()); index += 1) {
  const grade = index === 0 ? "忘了" : index === 1 ? "有点难" : "记得";
  const type = await answerCard(grade);
  if (index === 0) await shot("16-review-rated");
  graded.push(`${type}:${grade}`);
}
await page.getByText("复习完成").waitFor();
await shot("18-review-done");
state = await store();
check(state.doneByDate[dayKey(day1)]?.B?.includes("ja"), "day 1: review session saved as done (nothing pressed on the done screen)");
check(state.cards.length >= 3, `day 1: ${state.cards.length} cards scheduled`);
check(graded.length > state.cards.length, `day 1: the card rated "forgot" came back in the same run (${graded.length} answers for ${state.cards.length} cards)`);
await click("回到今日");
await page.waitForURL(/\/today/);
await page.getByText("今天的复习做完了").waitFor({ timeout: 30_000 });
await shot("19-today-end-of-day-1");
const ringText = (await page.locator("header").first().innerText()).replace(/\s+/g, "");
check(/\d+\/\d+/.test(ringText), `day 1: home shows the day's minutes (${ringText})`);
check(true, "day 1: home says today's review is finished (new cards come back tomorrow, not in 10 minutes)");

// ---------- Reopen the same day: the saved state is still there ----------
await page.reload();
await page.waitForURL(/\/today/);
state = await store();
check(state.doneByDate[dayKey(day1)]?.A?.includes("ja") && state.doneByDate[dayKey(day1)]?.B?.includes("ja"), "day 1: progress still there after reopening the app");

// ---------- Day 2: come back the next morning (a fresh browser session with the same saved storage) ----------
const saved = await context.storageState();
await context.close();
context = await browser.newContext({ ...PHONE, storageState: saved });
page = await context.newPage();
watch(page);
await page.clock.setFixedTime(day2);
await page.goto(`${BASE}/`);
await page.waitForURL(/\/today/, { timeout: 30_000 });
await page.getByText(/张卡片到期/).waitFor({ timeout: 30_000 });
await shot("20-day2-today-due");
const dueText = (await bodyText()).match(/(\d+) 张卡片到期/);
check(Boolean(dueText) && Number(dueText[1]) >= 1, `day 2: home shows due reviews (${dueText?.[1]})`);

// ---------- Day 2: pick up where you left off ----------
await page.getByRole("link", { name: "学习" }).click();
await page.waitForURL(/\/learn/);
await page.getByPlaceholder(/比如/).fill("我的猫");
await click("生成文本");
await page.waitForURL(/\/session/, { timeout: 30_000 });
await page.getByRole("button", { name: "开始阅读" }).waitFor({ timeout: 30_000 });
check((await bodyText()).includes("猫です"), "day 2: a second, different sample text is offered");
await click("开始阅读");
await page.getByRole("button", { name: "下一步：语法" }).waitFor();
await page.getByRole("button", { name: "暂停并退出（进度已保存）" }).click();
await page.waitForURL(/\/today/);
await page.getByText("继续上次的学习段").waitFor();
await shot("21-day2-resume-offered");
await page.getByText("继续上次的学习段").click();
await page.waitForURL(/\/session/, { timeout: 30_000 });
await page.getByRole("button", { name: "下一步：语法" }).waitFor();
check(true, "day 2: interrupted session resumes at the step where it stopped");
await shot("22-day2-resumed-reading");
await click("下一步：语法");
await click(/道小练习/);
await doExercises(JA_TEXTS[1]);
await page.getByRole("button", { name: /加入复习/ }).click();
await click("这次先跳过");
await page.getByText("这一段完成了").waitFor({ timeout: 15_000 });
await shot("23-day2-second-text-done");
await click("回到今日");
await page.waitForURL(/\/today/);
await shot("24-day2-today-after-reading");

// ---------- Day 2: the due review ----------
// Nine cards are due (yesterday's five plus today's four new words) and one run serves eight,
// so the home keeps pointing at the review until everything is cleared.
let day2Answers = 0;
let day2Runs = 0;
while (day2Runs < 4 && /\d+ 张卡片到期/.test(await bodyText())) {
  await click("开始");
  await page.waitForURL(/\/review\/run/, { timeout: 30_000 });
  await page.locator("span.rounded-chip").first().waitFor({ timeout: 30_000 });
  if (day2Runs === 0) await shot("25-day2-review-due-card");
  for (let index = 0; index < 60 && !(await page.getByText("复习完成").count()); index += 1) {
    day2Types.push(await answerCard("记得"));
    day2Answers += 1;
  }
  await page.getByText("复习完成").waitFor();
  if (day2Runs === 0) await shot("26-day2-review-done");
  await click("回到今日");
  await page.waitForURL(/\/today/, { timeout: 30_000 });
  day2Runs += 1;
}
check(day2Answers >= 9 && day2Runs === 2, `day 2: all ${day2Answers} due cards reviewed in ${day2Runs} runs`);
await page.getByText("今天的复习做完了").waitFor({ timeout: 30_000 });
check((await bodyText()).includes("用学过的说几句"), "day 2: with nothing due, home moves on to the output practice");
await shot("27-day2-today-finished");
state = await store();
check(state.doneByDate[dayKey(day2)]?.B?.includes("ja"), "day 2: review saved under day 2's date");
check(Object.keys(state.doneByDate).length === 2, `day 2: activity stored for exactly two days (${Object.keys(state.doneByDate).join(", ")})`);
} catch (error) {
  report(`script stopped: ${error.message.split("\n")[0]}`);
}
const finalState = (await store()) ?? {};
const day3Noon = day2.getTime() + 36 * 3600 * 1000;
const cards = finalState.cards ?? [];
const dueDay3 = cards.filter((card) => new Date(card.card.due).getTime() <= day3Noon).length;
const lastPage = (await bodyText().catch(() => "")).slice(0, 300);
console.log(`  info  cards: ${cards.length}, due again by day 3 noon: ${dueDay3}`);
await browser.close();
fs.writeFileSync(path.join(OUT, "summary.txt"), [
  `browser: ${BROWSER} (${devices["iPhone 13"].viewport.width}x${devices["iPhone 13"].viewport.height})`,
  `day 1 = ${dayKey(day1)}, day 2 = ${dayKey(day2)}`,
  `day 1 grades: ${graded.join(", ")}`,
  `day 2 cards answered: ${day2Types.join(", ") || "none"}`,
  `cards scheduled: ${cards.length}, due again by day 3 noon: ${dueDay3}`,
  `activity: ${JSON.stringify(finalState.doneByDate ?? {})}`,
  `card due dates: ${cards.map((card) => `${card.wordId}=${new Date(card.card.due).toISOString().slice(0, 16)}`).join(", ")}`,
  `last page text: ${lastPage}`,
  `problems: ${problems.length}`,
  "",
].join("\n"));
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join("\n")}` : "\nAll checks passed.");
process.exit(problems.length ? 1 : 0);
