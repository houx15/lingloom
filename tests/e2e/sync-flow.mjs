#!/usr/bin/env node
// Replays the account scenarios from the PR #14 review against a local stand-in for Supabase, driving
// the real UI at iPhone size. Each scenario prints PASS/FAIL lines; the exit code is non-zero on failure.
//
// The app build must point at the stand-in:
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4390 NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key \
//   NEXT_PUBLIC_GENERATE_URL=http://127.0.0.1:4390/functions/v1/generate pnpm build
//   pnpm serve --host 127.0.0.1 --port 3211 --dir out &
//   node tests/e2e/sync-flow.mjs            # WebKit; BROWSER=chromium for the other engine
//
// Env: BASE (default http://127.0.0.1:3211), DOUBLE_PORT (default 4390), OUT (screenshot directory).
import { webkit, chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDouble } from "./supabase-double.mjs";
import { PHONE, answerCard, bodyText, click, dayKey, onboard, readSample, reviewAll, signIn, store, until } from "./ui-helpers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE ?? "http://127.0.0.1:3211";
const DOUBLE_PORT = Number(process.env.DOUBLE_PORT ?? 4390);
const BROWSER = process.env.BROWSER ?? "webkit";
const OUT = process.env.OUT ?? path.join(here, "../../.e2e-sync-shots");
const OWNER = "owner@example.com";
const PASSWORD = "secret-pass-123";
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const double = await startDouble({ port: DOUBLE_PORT });
const browser = await ({ webkit, chromium })[BROWSER].launch();
const problems = [];
const report = (text) => { problems.push(text); console.log(`  ERROR  ${text}`); };
const check = (ok, message) => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${message}`); if (!ok) problems.push(`check failed: ${message}`); };
const watch = (page, label) => {
  page.on("pageerror", (error) => report(`${label} pageerror: ${error.message}`));
  page.on("console", (message) => {
    const text = message.text();
    if (message.type() === "error" && !/Failed to load resource|scripted failure/.test(text)) report(`${label} console.error: ${text.slice(0, 200)}`);
  });
};
let shotNo = 0;
async function shot(page, name) {
  await page.waitForTimeout(400);
  const file = `${String(++shotNo).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`  screenshot ${file}`);
}
const db = async (email = OWNER) => double.control("/__control/db", { email });
const cloudWrites = async () => (await double.control("/__control/log")).filter((entry) => entry.kind === "rest" && entry.method !== "GET");
const openApp = async (context, url = "/", time = new Date(2026, 11, 21, 9, 0, 0)) => {
  const page = await context.newPage();
  await page.clock.setFixedTime(time);
  await page.goto(`${BASE}${url}`, { waitUntil: "load" });
  return page;
};

// A. Guest progress must survive signing in to an account that already exists.
async function guestSignsIn() {
  console.log("A. Guest with one text, five cards and ten minutes signs in to a set-up account with no activity");
  await double.control("/__control/user", { email: OWNER, password: PASSWORD, onboarded: true });
  const context = await browser.newContext(PHONE);
  const page = await openApp(context);
  watch(page, "A");
  const day = dayKey(new Date(2026, 11, 21));
  const minute = 60_000;
  const start = new Date(2026, 11, 21, 9, 0, 0).getTime();
  await onboard(page);
  // Seven minutes of reading and three of review, on the clock, so "ten minutes" is literal.
  await readSample(page, "咖啡", { beforeFinish: () => page.clock.setFixedTime(new Date(start + 7 * minute)) });
  await reviewAll(page, "记得", { viaStart: true, beforeAnswer: () => page.clock.setFixedTime(new Date(start + 10 * minute)) });
  const guest = await store(page);
  check(guest.library.length === 1 && guest.cards.length === 5 && guest.doneByDate[day]?.minutes === 10, "guest has one text, five cards and exactly ten minutes before signing in");
  await shot(page, "guest-progress");

  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByRole("link", { name: "登录", exact: true }).click();
  await page.waitForURL(/\/login/);
  await page.getByRole("button", { name: "密码", exact: true }).click();
  await page.locator("#login-email").fill(OWNER);
  await page.locator("#login-password").fill(PASSWORD);
  await click(page, "登录", true);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await until(async () => { const cloud = await db(); return cloud.texts.length === 1 && cloud.user_cards.length === 5 && cloud.user_words.length === 5; }, { label: "guest work written to the account" });
  const after = await store(page);
  check(after.ownerId !== null && after.library.length === 1 && after.cards.length === 5 && after.doneByDate[day]?.minutes === 10, "after signing in, the text, the five cards and the ten minutes are still on the device");
  const cloud = await db();
  check(cloud.texts.length === 1 && cloud.user_cards.length === 5 && cloud.user_words.length === 5 && cloud.daily_activity.length === 1 && cloud.daily_activity[0].minutes === 10, "the account now holds the guest's text, words, cards and ten minutes");
  const snapshots = await page.evaluate(() => JSON.parse(window.localStorage.getItem("lingloom-owner-snapshots") ?? "{}"));
  check(snapshots.guest?.state?.library?.length === 1, "a safety copy of the guest data is kept on the device");
  await shot(page, "signed-in-progress-kept");
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByText("进度已同步").waitFor({ timeout: 30_000 });
  await shot(page, "me-synced");
  return { context, page };
}

// B. Writes fail, the page is killed, the app reopens while reads succeed: nothing is erased, then it syncs.
async function failedWritesRelaunch({ context, page }) {
  console.log("B. Cloud rejects writes for words, texts and activity; page killed; reopened with reads working");
  await double.control("/__control/fail", { labels: ["POST texts", "POST user_words", "POST daily_activity", "PATCH daily_activity", "PATCH profiles"], times: 100_000 });
  await page.getByRole("link", { name: "学习" }).click();
  await page.waitForURL(/\/learn/);
  await readSample(page, "我的猫");
  check(/已完成文本 2\/3/.test(await bodyText(page)), "Today shows the second text while the cloud rejects the writes");
  const pending = await store(page);
  // The journal is kept per account, so it stays with the account across a sign-out.
  check(["library", "wordStatus", "doneByDate"].every((slice) => Object.values(pending.outbox).some((journal) => journal[slice])), "the unsent words, text and activity are recorded on the device");
  let cloud = await db();
  check(cloud.texts.length === 1 && cloud.user_words.length === 5, "the cloud really is behind (one text, five words)");
  await shot(page, "today-unsynced");
  // Another change whose write fails: the notice appears and the unsynced status stays until acknowledged.
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByRole("switch", { name: "静音模式" }).click();
  await page.getByText("同步失败").first().waitFor({ timeout: 30_000 });
  await page.getByText(/项更改还没同步/).waitFor({ timeout: 30_000 });
  check(true, "a failed write shows a notice and the unsynced status stays on the account card");
  await page.getByRole("switch", { name: "静音模式" }).click();
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "me-unsynced");

  const saved = await context.storageState();
  await context.close();
  const relaunched = await browser.newContext({ ...PHONE, storageState: saved });
  const again = await openApp(relaunched);
  watch(again, "B");
  await again.getByText(/已完成文本 2\/3/).waitFor({ timeout: 60_000 });
  const kept = await store(again);
  check(kept.library.length === 2 && Object.keys(kept.wordStatus).length === 9 && kept.cards.length === 5, "after kill and relaunch, with reads succeeding, the text and the four more words are still there");
  cloud = await db();
  check(cloud.texts.length === 1, "the stale cloud copy did not overwrite the device");
  await shot(again, "relaunched-progress-kept");

  await double.control("/__control/clear-fail", {});
  await again.evaluate(() => window.dispatchEvent(new Event("online")));
  await until(async () => { const c = await db(); return c.texts.length === 2 && c.user_words.length === 9 && c.daily_activity.length === 1 && c.daily_activity[0].new_words === 9; }, { label: "pending writes retried", timeout: 60_000 });
  check(true, "once the cloud accepts writes again, everything pending is written");
  await again.getByRole("link", { name: "我的" }).click();
  await again.waitForURL(/\/me/);
  await again.getByText("进度已同步").waitFor({ timeout: 30_000 });
  await shot(again, "me-synced-after-retry");
  return { context: relaunched, page: again };
}

// C. Signing out while a write keeps failing must not lose that change.
async function signOutWithPending({ context, page }) {
  console.log("C. A setting cannot reach the cloud, the user signs out, then signs back in");
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await double.control("/__control/fail", { labels: ["PATCH profiles"], times: 100_000 });
  await page.getByRole("switch", { name: "静音模式" }).click();
  await page.getByText(/项更改还没同步/).waitFor({ timeout: 30_000 });
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL(/\/onboarding/, { timeout: 60_000 });
  check((await db()).profiles[0]?.silent_default === false, "the setting never reached the cloud before sign-out");
  await shot(page, "signed-out");
  await double.control("/__control/clear-fail", {});
  await signIn(page, BASE, OWNER, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await until(async () => (await db()).profiles[0]?.silent_default === true, { label: "signed-out setting written after signing back in" });
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  check(await page.getByRole("switch", { name: "静音模式" }).getAttribute("aria-checked") === "true", "the setting is back on the device");
  await page.getByText("进度已同步").waitFor({ timeout: 30_000 });
  await shot(page, "back-in-setting-restored");
  return { context, page };
}

// D. A device holding older data must receive newer work and never push its stale copy.
async function olderDevice({ context }) {
  console.log("D. Second device with older data opens the app after the account moved on");
  const older = await context.storageState();
  await context.close();
  const cloudNow = await db();
  const third = crypto.randomUUID();
  const texts = [...cloudNow.texts, { ...cloudNow.texts[0], id: third, topic: "週末の予定", created_at: "2026-12-21T10:00:00.000Z" }];
  const later = new Date(Date.now() + 86_400_000).toISOString();
  const cards = cloudNow.user_cards.map((row, index) => index === 0
    ? { ...row, fsrs_state: { ...row.fsrs_state, reps: Number(row.fsrs_state.reps ?? 0) + 1, stability: 12, last_review: later, due: later }, due_at: later, updated_at: later }
    : row);
  await double.control("/__control/rows", { email: OWNER, table: "texts", rows: texts });
  await double.control("/__control/rows", { email: OWNER, table: "user_cards", rows: cards });
  await double.control("/__control/reset-log", {});

  const stale = await browser.newContext({ ...PHONE, storageState: older });
  const pageB = await openApp(stale);
  watch(pageB, "D");
  await pageB.getByText(/已完成文本 3\/3/).waitFor({ timeout: 60_000 });
  const state = await store(pageB);
  check(state.library.length === 3, "the older device receives the third text");
  const first = state.cards.find((card) => card.wordId === cloudNow.user_cards[0].word_id && card.type === cloudNow.user_cards[0].card_type);
  check(new Date(first.card.last_review).toISOString() === later && first.card.reps === Number(cloudNow.user_cards[0].fsrs_state.reps ?? 0) + 1, "the older device receives the newer review of the card");
  const writes = await cloudWrites();
  check(writes.length === 0, `the older device wrote nothing to the cloud (${writes.length} writes)`);
  await shot(pageB, "older-device-updated");
  return { context: stale, page: pageB };
}

// E. Setting a password when the project insists on a fresh proof of identity.
async function reauthentication(page) {
  console.log("E. Set a password while the cloud requires an emailed code");
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByRole("button", { name: "设置密码" }).click();
  await page.locator("#pw-new").fill("brand-new-pass-1");
  await page.locator("#pw-confirm").fill("brand-new-pass-1");
  await double.control("/__control/reauth", { requireNonce: true, fail: true, nonce: "135790" });
  await click(page, "保存密码");
  await page.getByText(/验证码发送失败/).waitFor({ timeout: 30_000 });
  check(true, "a failed code delivery is reported instead of promising a link");
  await shot(page, "code-delivery-failed");
  await double.control("/__control/reauth", { requireNonce: true, fail: false, nonce: "135790" });
  await click(page, "重发验证码");
  await page.locator("#pw-code").waitFor({ timeout: 30_000 });
  await page.locator("#pw-code").fill("000000");
  await click(page, "保存密码");
  await page.getByText(/验证码不正确或已过期/).waitFor({ timeout: 30_000 });
  check(true, "a wrong code is rejected with a clear message");
  await shot(page, "wrong-code");
  await page.locator("#pw-code").fill("135790");
  await click(page, "保存密码");
  await page.getByText("密码已设置。").waitFor({ timeout: 30_000 });
  const log = await double.control("/__control/log");
  const updates = log.filter((entry) => entry.kind === "auth" && entry.method === "PUT" && entry.path === "/user");
  const sends = log.filter((entry) => entry.kind === "reauthenticate");
  check(updates.length === 3 && sends.length === 1, `password update sent ${updates.length} times (once without a code, twice with one) and the code delivered ${sends.length} time(s) on request`);
  await shot(page, "password-set");
  const fresh = await browser.newContext(PHONE);
  const pageC = await openApp(fresh, "/login/");
  watch(pageC, "E");
  await pageC.getByRole("button", { name: "密码", exact: true }).click();
  await pageC.locator("#login-email").fill(OWNER);
  await pageC.locator("#login-password").fill("brand-new-pass-1");
  await click(pageC, "登录", true);
  await pageC.waitForURL(/\/today/, { timeout: 60_000 });
  await pageC.getByText(/已完成文本 3\/3/).waitFor({ timeout: 60_000 });
  check(true, "the new password signs in on a fresh device and receives the account");
  await fresh.close();
}

// F. Backgrounding the app during generation must not start another request.
async function generationRestarts(page) {
  console.log("F. Generate, then the app goes to the background and back twice while the model writes");
  await double.control("/__control/generate", { mode: "ok", delayMs: 3000, calls: 0, topics: [] });
  await page.getByRole("link", { name: "学习" }).click();
  await page.waitForURL(/\/learn/);
  await page.getByPlaceholder(/比如/).fill("公園");
  await click(page, "生成文本");
  await page.waitForURL(/\/session/, { timeout: 30_000 });
  await page.waitForTimeout(600);
  for (let round = 0; round < 2; round += 1) {
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    await page.waitForTimeout(300);
    await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); });
    await page.waitForTimeout(300);
  }
  await page.getByRole("button", { name: "开始阅读" }).waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  check(double.state.generate.calls === 1, `one Generate with two background rounds made ${double.state.generate.calls} request(s): ${JSON.stringify(double.state.generate.topics)}`);
  await shot(page, "generated-once");
  await click(page, "开始阅读");
  check((await bodyText(page)).includes("公園"), "the generated text is on screen");
  await page.getByRole("button", { name: "暂停并退出（进度已保存）" }).click();
  await page.waitForURL(/\/today/, { timeout: 30_000 });
}

// G. Midnight on a page that stays open, and a card rated after midnight that was shown before it.
async function midnight() {
  console.log("G1. The home page stays open over midnight");
  const context = await browser.newContext(PHONE);
  const page = await openApp(context, "/", new Date(2026, 11, 21, 23, 50, 0));
  watch(page, "G1");
  await onboard(page);
  await readSample(page, "咖啡");
  await reviewAll(page, "记得", { viaStart: true });
  const before = await bodyText(page);
  check(/2\/10/.test(before) && before.includes("今天的复习做完了"), "23:50: the day's session shows 2/10 with reviews finished");
  await shot(page, "before-midnight");
  await page.clock.setFixedTime(new Date(2026, 11, 22, 0, 0, 1));
  await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("pageshow")); });
  await until(async () => /0\/10/.test(await bodyText(page)), { label: "home rolled over to the new day" });
  const after = await bodyText(page);
  check(/张卡片到期/.test(after) && !after.includes("今天的复习做完了"), "00:00: without reloading, the home shows 0/10 and yesterday's five cards due");
  await shot(page, "after-midnight");
  await context.close();

  console.log("G2. A card shown at 23:59 and rated at 00:05");
  const late = await browser.newContext(PHONE);
  const pageB = await openApp(late, "/", new Date(2026, 11, 21, 23, 59, 0));
  watch(pageB, "G2");
  await onboard(pageB);
  await readSample(pageB, "咖啡");
  await click(pageB, "开始");
  await pageB.waitForURL(/\/review\/run/, { timeout: 30_000 });
  await pageB.locator("span.rounded-chip").first().waitFor({ timeout: 30_000 });
  await pageB.clock.setFixedTime(new Date(2026, 11, 22, 0, 5, 1));
  for (let index = 0; index < 60 && !(await pageB.getByText("复习完成").count()); index += 1) await answerCard(pageB, "记得");
  await click(pageB, "回到今日");
  await pageB.waitForURL(/\/today/, { timeout: 30_000 });
  const state = await store(pageB);
  const firstDay = dayKey(new Date(2026, 11, 21));
  const secondDay = dayKey(new Date(2026, 11, 22));
  check(state.cards.length === 5 && state.cards.every((card) => dayKey(new Date(card.card.last_review)) === secondDay), "every card carries the day it was rated, not the day it was shown");
  check(state.doneByDate[firstDay]?.A?.includes("ja") && !state.doneByDate[firstDay]?.B && state.doneByDate[secondDay]?.B?.includes("ja") && state.doneByDate[secondDay]?.reviewsByLang?.ja === 5, "the reading counts on the first day and the review on the second");
  await shot(pageB, "rated-after-midnight");
  await late.close();
}

try {
  const a = await guestSignsIn();
  const b = await failedWritesRelaunch(a);
  const c = await signOutWithPending(b);
  const d = await olderDevice(c);
  await reauthentication(d.page);
  await generationRestarts(d.page);
  await midnight();
} catch (error) {
  report(`script stopped: ${String(error.message).split("\n")[0]}`);
}
await browser.close();
await double.close();
fs.writeFileSync(path.join(OUT, "summary.txt"), `browser: ${BROWSER}\nproblems: ${problems.length}\n${problems.map((p) => `- ${p}`).join("\n")}\n`);
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join("\n")}` : "\nAll checks passed.");
process.exit(problems.length ? 1 : 0);
