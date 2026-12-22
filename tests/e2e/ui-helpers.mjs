// Shared steps for the browser walk-throughs: only real UI interaction, no state seeding.
import { devices } from "playwright";
import { WORDS } from "../../lib/content/index.ts";
import { JA_TEXTS } from "../../lib/content/ja.ts";

export const PHONE = { ...devices["iPhone 13"], deviceScaleFactor: 2, locale: "zh-CN" };
export const TYPE_LABEL = { 识义: "R1", 听义: "R2", 产出: "R3", 读音: "K", 阴阳性: "G", 纠错: "E" };
export const SAMPLE_FOR = { 咖啡: JA_TEXTS[0], 我的猫: JA_TEXTS[1] };

export const bodyText = (page) => page.locator("body").innerText().then((text) => text.replace(/\s+/g, " "));
export const store = (page) => page.evaluate(() => JSON.parse(window.localStorage.getItem("lingloom-v1") ?? "null")?.state ?? null);
export const dayKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export async function click(page, name, exact = false) {
  const target = page.getByRole("button", { name, exact }).last();
  await target.scrollIntoViewIfNeeded();
  await target.click();
}

/** Polls until `condition` holds (default 15 s). */
export async function until(condition, { timeout = 15_000, interval = 250, label = "condition" } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await condition();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

/** From a fresh /onboarding to /learn with Japanese, "studied a little", 10 minutes a day. */
export async function onboard(page) {
  await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
  await click(page, "下一步");
  await click(page, "下一步");
  await click(page, "学过一点，从第一个主题开始");
  await click(page, "下一步");
  await click(page, "下一步");
  await click(page, "输入第一个话题");
  await page.waitForURL(/\/learn/, { timeout: 30_000 });
}

async function doExercises(page, sampleText) {
  for (const exercise of sampleText.focus.exercises) {
    if (exercise.kind === "cloze") {
      await page.getByRole("button", { name: exercise.answer, exact: true }).click();
    } else if (exercise.kind === "order") {
      for (const part of exercise.answer) await page.getByRole("button", { name: part, exact: true }).last().click();
    } else {
      await page.locator("textarea").first().fill(exercise.answer === "飲みません" ? "nomimasen" : "nemasen");
    }
    await click(page, "检查", true);
    await page.getByRole("button", { name: "继续", exact: true }).waitFor();
    await click(page, "继续", true);
  }
}

/**
 * From /learn: read a sample text to the end (words added, output skipped) and land back on /today.
 * `beforeFinish` runs just before the last step, e.g. to move a fixed clock so the minutes are real.
 */
export async function readSample(page, topic, { beforeFinish } = {}) {
  await page.getByPlaceholder(/比如/).fill(topic);
  await click(page, "生成文本");
  await page.waitForURL(/\/session/, { timeout: 30_000 });
  await page.getByRole("button", { name: "开始阅读" }).waitFor({ timeout: 60_000 });
  await click(page, "开始阅读");
  await page.getByRole("button", { name: "下一步：语法" }).waitFor();
  await click(page, "下一步：语法");
  await page.getByRole("button", { name: /道小练习/ }).waitFor();
  await click(page, /道小练习/);
  await doExercises(page, SAMPLE_FOR[topic]);
  await page.getByRole("button", { name: /加入复习/ }).click();
  if (beforeFinish) await beforeFinish();
  await click(page, "这次先跳过");
  await page.getByText("这一段完成了").waitFor();
  await click(page, "回到今日");
  await page.waitForURL(/\/today/, { timeout: 30_000 });
}

/** Answers one review card, reveals it and rates it. `beforeGrade` runs while the answer and the grade buttons are on screen. */
export async function answerCard(page, grade, { beforeGrade } = {}) {
  const type = TYPE_LABEL[(await page.locator("span.rounded-chip").first().innerText()).trim()];
  const typed = type === "R3" || type === "K" || type === "E";
  if (typed) {
    const shown = (await page.locator("p.text-4xl, p.text-2xl").first().innerText()).trim();
    const answer = type === "K"
      ? Object.values(WORDS.ja).find((item) => item.lemma === shown)?.reading
      : type === "R3"
        ? Object.values(WORDS.ja).find((item) => item.gloss.zh === shown)?.lemma
        : (await page.locator("textarea").first().inputValue()).replace("で行きます", "へ行きます");
    await page.locator("textarea").first().fill(answer ?? "わからない");
  }
  if (type !== "G") await click(page, typed ? "检查" : "显示答案", true);
  if (beforeGrade) await beforeGrade();
  await click(page, grade);
  return type;
}

/** On /today with cards due: opens the review through the due card and answers everything. */
export async function reviewAll(page, grade = "记得", { viaStart = false, beforeAnswer } = {}) {
  if (viaStart) await click(page, "开始");
  else await page.getByText(/张卡片到期/).click();
  await page.waitForURL(/\/review/, { timeout: 30_000 });
  if (!/review\/run/.test(page.url())) {
    await page.getByRole("button", { name: "开始复习" }).waitFor({ timeout: 30_000 });
    await click(page, "开始复习");
  }
  await page.waitForURL(/\/review\/run/, { timeout: 30_000 });
  await page.locator("span.rounded-chip").first().waitFor({ timeout: 30_000 });
  let answers = 0;
  for (let index = 0; index < 60 && !(await page.getByText("复习完成").count()); index += 1) {
    if (beforeAnswer) await beforeAnswer(index);
    await answerCard(page, grade);
    answers += 1;
  }
  await page.getByText("复习完成").waitFor();
  await click(page, "回到今日");
  await page.waitForURL(/\/today/, { timeout: 30_000 });
  return answers;
}

/** Signs in with the password tab of /login from any page; resolves once a page is shown (the account may still be connecting). */
export async function signIn(page, base, email, password) {
  await page.goto(`${base}/login/`, { waitUntil: "load" });
  await page.getByRole("button", { name: "密码", exact: true }).click();
  await page.locator("#login-email").fill(email);
  await page.locator("#login-password").fill(password);
  await click(page, "登录", true);
  await page.waitForURL(/\/(today|learn|me|review|onboarding)/, { timeout: 60_000 });
}

/** Opens the Me page and returns the account status text and its data-phase attribute. */
export async function accountStatus(page) {
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/, { timeout: 30_000 });
  const status = page.locator('[role="status"][data-phase]');
  await status.waitFor({ timeout: 30_000 });
  return { phase: await status.getAttribute("data-phase"), text: (await status.innerText()).trim() };
}

/** Pauses a reading in progress (closes the session) and lands on /today, where the resume card shows. */
export async function pauseReading(page) {
  await page.getByRole("button", { name: "暂停并退出（进度已保存）" }).click();
  await page.waitForURL(/\/today/, { timeout: 30_000 });
}
