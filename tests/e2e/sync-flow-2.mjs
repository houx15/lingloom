#!/usr/bin/env node
// Round-2 repros from the Codex review, replayed through the real UI at iPhone size against the local
// Supabase stand-in (tests/e2e/supabase-double.mjs): a slow first pull, signing out while a pull waits,
// a session whose account cannot be reached, guest data joining a set-up account, an older pending card
// against a newer cloud card, work paused across sign-out, and a signed-in review with its logs.
//
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:4390 NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key \
//   NEXT_PUBLIC_GENERATE_URL=http://127.0.0.1:4390/functions/v1/generate pnpm build
//   pnpm serve --host 127.0.0.1 --port 3211 --dir out &
//   node tests/e2e/sync-flow-2.mjs
import { webkit, chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startDouble } from "./supabase-double.mjs";
import { PHONE, accountStatus, answerCard, click, dayKey, onboard, pauseReading, readSample, reviewAll, signIn, store, until } from "./ui-helpers.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE ?? "http://127.0.0.1:3211";
const DOUBLE_PORT = Number(process.env.DOUBLE_PORT ?? 4390);
const BROWSER = process.env.BROWSER ?? "webkit";
const OUT = process.env.OUT ?? path.join(here, "../../.e2e-sync-shots-2");
const OWNER = "owner@example.com";
const ESTABLISHED = "established@example.com";
const PASSWORD = "secret-pass-123";
const MINUTE = 60_000;
const DAY1 = new Date(2026, 11, 21, 9, 0, 0).getTime();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const double = await startDouble({ port: DOUBLE_PORT });
const browser = await ({ webkit, chromium })[BROWSER].launch();
const problems = [];
const report = (text) => { problems.push(text); console.log(`  ERROR  ${text}`); };
const check = (ok, message) => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${message}`); if (!ok) problems.push(`check failed: ${message}`); };
const watch = (page, label) => {
  page.on("pageerror", (error) => { if (!/index\.txt/.test(error.message)) report(`${label} pageerror: ${error.message}`); });
  page.on("console", (message) => {
    const text = message.text();
    if (process.env.SYNC_TRACE && /Supabase sync failed/.test(text)) console.log(`  trace  ${label}: ${text.slice(0, 600)}`);
    // Aborted Next.js prefetches ("RSC payload") happen whenever the test navigates on; they are not app errors.
    if (message.type() === "error" && !/Failed to load resource|scripted failure|RSC payload/.test(text)) report(`${label} console.error: ${text.slice(0, 200)}`);
  });
};
let shotNo = 0;
async function shot(page, name) {
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
  const file = `${String(++shotNo).padStart(2, "0")}-${name}.png`;
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`  screenshot ${file}`);
}
const db = async (email = OWNER) => double.control("/__control/db", { email });
const arrivals = async (label) => (await double.control("/__control/log")).filter((entry) => entry.kind === "rest" && `${entry.method} ${entry.table}` === label).length;
const cloudCard = async (wordId, type, email = OWNER) => (await db(email)).user_cards.find((row) => row.word_id === wordId && row.card_type === type);
const localCard = async (page, wordId, type) => (await store(page)).cards.find((card) => card.wordId === wordId && card.type === type);
const minutes = async (page) => Object.values((await store(page)).doneByDate).reduce((sum, day) => sum + (day.minutes ?? 0), 0);
const openApp = async (context, time = DAY1) => {
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(time));
  await page.goto(`${BASE}/`, { waitUntil: "load" });
  await page.waitForURL(/\/(today|onboarding)/, { timeout: 60_000 });
  return page;
};
/** Waits until Me says the account is synced and nothing is pending, i.e. the cloud has everything. */
const waitSynced = async (page) => {
  await accountStatus(page);
  await page.locator('[role="status"][data-phase="ready"]').filter({ hasText: "进度已同步" })
    .waitFor({ timeout: 60_000 });
};

try {
  // A signed-in device with one reading, five reviewed cards and its data already in the cloud.
  await double.control("/__control/user", { email: OWNER, password: PASSWORD, onboarded: true });
  const first = await browser.newContext(PHONE);
  const firstPage = await openApp(first);
  await onboard(firstPage);
  await readSample(firstPage, "咖啡", { beforeFinish: () => firstPage.clock.setFixedTime(new Date(DAY1 + 7 * MINUTE)) });
  await reviewAll(firstPage, "记得", { viaStart: true });
  firstPage.clock.setFixedTime(new Date(DAY1));
  await signIn(firstPage, BASE, OWNER, PASSWORD);
  await firstPage.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(firstPage);
  const signedIn = await first.storageState();
  await first.close();
  const day = dayKey(new Date(2026, 11, 21));
  await double.control("/__control/reset-log", {});

  // ---- Blocker 1: studying while the first pull runs -------------------------------
  console.log("R1. Signed-in device reopens with a slow first pull; a reading is finished meanwhile");
  await double.control("/__control/hold", { labels: ["GET profiles"] });
  let context = await browser.newContext({ ...PHONE, storageState: signedIn });
  let page = await openApp(context);
  watch(page, "R1");
  await page.getByText(/已完成文本 1\/3/).waitFor({ timeout: 60_000 });
  check((await accountStatus(page)).phase === "connecting", "the local copy shows at once and the account says it is still connecting");
  check(await arrivals("GET profiles") === 1, `exactly one profile pull at startup (got ${await arrivals("GET profiles")}; requests so far: ${(await double.control("/__control/log")).filter((entry) => entry.kind === "rest").map((entry) => `${entry.method} ${entry.table}`).join(", ")})`);
  const minutesBefore = await minutes(page);
  await page.getByRole("link", { name: "学习", exact: true }).click();
  await page.waitForURL(/\/learn/);
  await readSample(page, "我的猫", { beforeFinish: () => page.clock.setFixedTime(new Date(DAY1 + 7 * MINUTE)) });
  check(/已完成文本 2\/3/.test(await page.locator("body").innerText()), "Today shows the second reading while the pull still waits");
  await shot(page, "r1-reading-during-pull");
  await double.control("/__control/release", { labels: ["GET profiles"] });
  await until(async () => { const cloud = await db(); return cloud.texts.length === 2 && cloud.user_words.length === 9; }, { label: "the reading written after the pull landed" });
  await waitSynced(page);
  const kept = await store(page);
  check(kept.library.length === 2 && Object.keys(kept.wordStatus).length === 9 && kept.doneByDate[day]?.minutes === minutesBefore + 7, "after the pull lands, the device still has both readings, nine words and the minutes");
  const cloud1 = await db();
  check(cloud1.texts.length === 2 && cloud1.user_words.length === 9 && cloud1.daily_activity[0]?.minutes === kept.doneByDate[day]?.minutes, "the cloud ends up with both readings, nine words and the same minutes");
  check(await arrivals("GET profiles") === 1, `no second profile pull was needed (got ${await arrivals("GET profiles")})`);
  await shot(page, "r1-after-pull");
  await context.close();

  // ---- Blocker 2a: signing out while a pull waits ----------------------------------
  console.log("R2a. Signing out while the first pull is held");
  await double.control("/__control/hold", { labels: ["GET profiles"] });
  context = await browser.newContext({ ...PHONE, storageState: signedIn });
  page = await openApp(context);
  watch(page, "R2a");
  await page.getByText(/已完成文本 1\/3/).waitFor({ timeout: 60_000 });
  // An unsynced change on top, so the account has something to keep.
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByRole("switch", { name: "静音模式" }).click();
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL(/\/onboarding/, { timeout: 60_000 });
  await double.control("/__control/release", { labels: ["GET profiles"] });
  await page.waitForTimeout(1500);
  let after = await store(page);
  check(after.ownerId === null && after.library.length === 0 && after.session === null, "after the held pull lands the device is still a guest: no owner, no reading, no session came back");
  const keys = await page.evaluate(() => Object.keys(localStorage));
  check(!keys.some((key) => key.startsWith("sb-")), "no account session is left on the device");
  const snapshots = await page.evaluate(() => JSON.parse(localStorage.getItem("lingloom-owner-snapshots") ?? "{}"));
  check(Object.values(snapshots).some((saved) => saved.outbox?.profile?.upsert?.length > 0), "the unsynced setting was kept for the account");
  await shot(page, "r2a-signed-out-guest");
  // Signing back in brings the kept setting and writes it.
  await signIn(page, BASE, OWNER, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(page);
  await until(async () => (await db()).profiles[0]?.silent_default === true, { label: "kept setting written" });
  check(true, "signing back in restores the kept setting and syncs it");
  await context.close();

  // ---- Blocker 2b: the account cannot be reached after sign-in ---------------------
  console.log("R2b. Guest signs in, the account answers 400, then signs out");
  context = await browser.newContext(PHONE);
  page = await openApp(context);
  watch(page, "R2b");
  await onboard(page);
  await readSample(page, "咖啡");
  await double.control("/__control/hold", { labels: ["GET profiles"], mode: "fail", status: 400 });
  await signIn(page, BASE, OWNER, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  let status = await accountStatus(page);
  check(status.phase === "connecting" && !status.text.includes("进度已同步"), `Me does not claim synced while the account cannot be reached (${status.text})`);
  await shot(page, "r2b-connecting");
  await page.getByRole("link", { name: "学习", exact: true }).click();
  await page.waitForURL(/\/learn/);
  await readSample(page, "我的猫");
  status = await accountStatus(page);
  check(status.phase !== "ready", "still connecting after more studying");
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForTimeout(800);
  status = await accountStatus(page);
  check(status.phase === "guest", `after signing out the device is a guest again (${status.text})`);
  after = await store(page);
  check(after.ownerId === null && after.library.length === 2 && Object.keys(after.wordStatus).length === 9, "the guest's two readings and nine words are untouched");
  await shot(page, "r2b-guest-kept");
  await double.control("/__control/release", { labels: ["GET profiles"] });
  await signIn(page, BASE, OWNER, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(page);
  await until(async () => (await db()).texts.length >= 2, { label: "guest readings merged" });
  check(true, "once the account answers, the guest's readings merge into it");
  await context.close();

  // ---- Blocker 3: guest data joining a set-up account ------------------------------
  console.log("R3. Guest with default settings signs in to an account with its own preferences");
  await double.control("/__control/user", { email: ESTABLISHED, password: PASSWORD, onboarded: true });
  const established = await db(ESTABLISHED);
  await double.control("/__control/rows", { email: ESTABLISHED, table: "profiles", rows: [{ ...established.profiles[0], display_name: "original", anchor_minutes: 15 }] });
  await double.control("/__control/rows", { email: ESTABLISHED, table: "user_languages", rows: [{ user_id: established.profiles[0].user_id, language: "ja", mode: "main", daily_new_limit: 15, theme_no: 12, accent_pref: null, added_at: "2026-12-01T00:00:00.000Z", placement_result: null }, { language: "fr", mode: "light", daily_new_limit: 10, theme_no: 9, accent_pref: null }] });
  context = await browser.newContext(PHONE);
  page = await openApp(context);
  watch(page, "R3");
  await onboard(page);
  await readSample(page, "咖啡");
  await reviewAll(page, "记得", { viaStart: true });
  await signIn(page, BASE, ESTABLISHED, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(page);
  const theirs = await db(ESTABLISHED);
  check(theirs.profiles[0]?.display_name === "original" && theirs.profiles[0]?.anchor_minutes === 15, "the account keeps its name and minutes per session");
  check(theirs.user_languages[0]?.theme_no === 12 && theirs.user_languages[0]?.daily_new_limit === 15, "the account keeps theme 12 and the daily limit of 15");
  check(theirs.texts.length === 1 && theirs.user_words.length === 5 && theirs.user_cards.length === 5, `the guest's reading, words and cards were added (${theirs.texts.length} texts, ${theirs.user_words.length} words, ${theirs.user_cards.length} cards)`);
  status = await accountStatus(page);
  await page.getByText("保留了账号的设置").waitFor({ timeout: 30_000 });
  await shot(page, "r3-settings-choice");
  await page.getByRole("button", { name: "保留账号的设置" }).click();
  await page.waitForTimeout(300);
  check((await page.getByText("保留了账号的设置").count()) === 0, "the choice is offered once and can be dismissed");
  const mine = await store(page);
  check(mine.langs[0]?.theme === 12 && mine.langs[0]?.dailyLimit === 15, "the device now shows the account's theme and limit");
  await context.close();
  // The other way round: the learner prefers this device's settings.
  context = await browser.newContext(PHONE);
  page = await openApp(context);
  watch(page, "R3b");
  await onboard(page);
  await readSample(page, "咖啡");
  await signIn(page, BASE, ESTABLISHED, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(page);
  await page.getByRole("button", { name: "改用这台设备的设置" }).click();
  await until(async () => { const chosen = await db(ESTABLISHED); return chosen.user_languages[0]?.theme_no === 12 && chosen.user_languages[0]?.daily_new_limit === 10 && chosen.profiles[0]?.anchor_minutes === 10; }, { label: "device settings written to the account" });
  const chosen = await db(ESTABLISHED);
  check(chosen.user_languages.find((row) => row.language === "fr")?.theme_no === 9 && chosen.profiles[0].display_name === "original",
    "device preferences keep the account name, advanced theme and French language");
  const idle = await context.storageState();
  await context.close();
  await double.control("/__control/rows", { email: ESTABLISHED, table: "user_languages", rows: chosen.user_languages.map((row) =>
    row.language === "ja" ? { ...row, theme_no: 14, daily_new_limit: 15 } : row) });
  await double.control("/__control/rows", { email: ESTABLISHED, table: "user_words", rows: chosen.user_words.map((row) =>
    ({ ...row, status: "mastered", marked_known: true })) });
  await double.control("/__control/rows", { email: ESTABLISHED, table: "user_cards", rows: chosen.user_cards.slice(1) });
  await double.control("/__control/reset-log", {});
  context = await browser.newContext({ ...PHONE, storageState: idle });
  page = await openApp(context);
  watch(page, "R3c");
  await waitSynced(page);
  const refreshed = await store(page);
  const afterIdle = await db(ESTABLISHED);
  check(refreshed.langs.find((l) => l.code === "ja")?.theme === 14 && afterIdle.user_languages[0].daily_new_limit === 15 &&
    afterIdle.user_words.every((row) => row.status === "mastered") && Object.values(refreshed.wordStatus).every((value) => value === "mastered"),
    "reopening a clean device adopts advanced themes, preferences and mastery");
  check(afterIdle.user_cards.length === 4 && refreshed.cards.length === 4, "a clean device never resurrects a deleted cloud card");
  check(!(await double.control("/__control/log")).some((entry) => entry.kind === "rest" && entry.method !== "GET"),
    "an idle relaunch makes no cloud writes");
  await context.close();

  // ---- Blocker 4: an older pending card against a newer cloud card -----------------
  console.log("R4. A pending rating meets a card another device rated later");
  context = await browser.newContext({ ...PHONE, storageState: signedIn });
  page = await openApp(context, DAY1 + 24 * 3600 * 1000);
  watch(page, "R4");
  await waitSynced(page);
  await page.goto(`${BASE}/today/`, { waitUntil: "load" });
  await double.control("/__control/hold", { labels: ["POST user_cards", "PATCH user_cards", "POST daily_activity", "PATCH daily_activity", "POST review_logs"], mode: "fail", status: 500 });
  await page.getByText(/张卡片到期/).click();
  await page.waitForURL(/\/review/, { timeout: 30_000 });
  await click(page, "开始复习");
  await page.waitForURL(/\/review\/run/, { timeout: 30_000 });
  await page.locator("span.rounded-chip").first().waitFor({ timeout: 30_000 });
  await answerCard(page, "记得");
  await page.waitForTimeout(1200);
  const pendingState = await context.storageState();
  const pending = await store(page);
  const journaled = Object.values(pending.outbox).flatMap((journal) => journal.cards?.upsert ?? []);
  check(journaled.length === 1, `one rating is journaled on the device (${journaled.map((entry) => entry.key).join(", ")})`);
  const [wordId, type] = journaled[0]?.key.replace(/^ja:/, "").split(/:(?=[^:]*$)/) ?? [];
  const beforeDeviceB = await cloudCard(wordId, type);
  // Device B rates the same card later.
  const later = DAY1 + 3 * 24 * 3600 * 1000;
  const due = new Date(later + 5 * 24 * 3600 * 1000).toISOString();
  check(beforeDeviceB?.fsrs_state?.reps === 1 && Date.parse(beforeDeviceB?.fsrs_state?.last_review ?? "") < later, "the cloud still holds the card as it was");
  const cloudRows = await db();
  await double.control("/__control/rows", { email: OWNER, table: "user_cards", rows: cloudRows.user_cards.map((row) => row.word_id === wordId && row.card_type === type
    ? { ...row, fsrs_state: { due, stability: 9, difficulty: 5, elapsed_days: 1, scheduled_days: 5, reps: 2, lapses: 0, state: 2, last_review: new Date(later).toISOString() }, due_at: due, payload: { rev: later, dev: "device-b" } }
    : row) });
  await double.control("/__control/release", { labels: ["POST user_cards", "PATCH user_cards", "POST daily_activity", "PATCH daily_activity", "POST review_logs"] });
  await context.close();
  // The device is killed with the journal intact and reopened once the cloud takes writes again.
  context = await browser.newContext({ ...PHONE, storageState: pendingState });
  page = await openApp(context, DAY1 + 24 * 3600 * 1000);
  watch(page, "R4b");
  await waitSynced(page);
  const cloudAfter = await cloudCard(wordId, type);
  check(cloudAfter.fsrs_state.reps === 2 && Date.parse(cloudAfter.fsrs_state.last_review) === later && cloudAfter.payload?.dev === "device-b", "the cloud keeps the newer rating from the other device");
  const local = await localCard(page, wordId, type);
  check(local.card.reps === 2 && Date.parse(local.card.last_review) === later, "the device adopts the newer card instead of overwriting it");
  check(Object.values((await store(page)).outbox).every((journal) => !journal.cards?.upsert?.length), "nothing stale is left to write");
  await shot(page, "r4-newer-card-kept");
  await context.close();

  // ---- Should fix: work paused across sign-out --------------------------------------
  console.log("R5. A reading paused on a generated text survives signing out and back in");
  await double.control("/__control/generate", { mode: "ok", delayMs: 500, calls: 0, topics: [] });
  context = await browser.newContext({ ...PHONE, storageState: signedIn });
  page = await openApp(context);
  watch(page, "R5");
  await waitSynced(page);
  await page.getByRole("link", { name: "学习", exact: true }).click();
  await page.waitForURL(/\/learn/);
  await page.getByPlaceholder(/比如/).fill("公園");
  await click(page, "生成文本");
  await page.waitForURL(/\/session/, { timeout: 30_000 });
  await until(async () => page.getByRole("button", { name: "开始阅读" }).isEnabled(), { label: "generated text ready", timeout: 30_000 });
  await click(page, "开始阅读");
  await page.getByRole("button", { name: "下一步：语法" }).waitFor();
  await pauseReading(page);
  await page.getByText("继续上次的学习段").waitFor({ timeout: 30_000 }).catch(async (error) => {
    const state = await store(page);
    console.log(`  debug  session=${JSON.stringify(state.session)} generated=${Object.keys(state.generatedTexts ?? {}).length} owner=${state.ownerId} body=${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 300)}`);
    throw error;
  });
  await shot(page, "r5-paused");
  await page.getByRole("link", { name: "我的", exact: true }).click();
  await page.waitForURL(/\/me/);
  await page.getByRole("button", { name: "退出登录" }).click();
  await page.waitForURL(/\/onboarding/, { timeout: 60_000 });
  await signIn(page, BASE, OWNER, PASSWORD);
  await page.waitForURL(/\/today/, { timeout: 60_000 });
  await waitSynced(page);
  await page.getByRole("link", { name: "今日", exact: true }).click();
  await page.waitForURL(/\/today/, { timeout: 30_000 });
  await page.getByText("继续上次的学习段").waitFor({ timeout: 30_000 });
  check(true, "after signing out and back in, Today offers to resume the paused reading");
  await page.getByText("继续上次的学习段").click();
  await page.waitForURL(/\/session/, { timeout: 30_000 });
  await page.getByRole("button", { name: "下一步：语法" }).waitFor({ timeout: 30_000 });
  check((await page.locator("body").innerText()).includes("公園"), "the generated text is still there to continue");
  await shot(page, "r5-resumed");
  await pauseReading(page);

  // ---- Should fix: a signed-in review, its logs, and a reload ------------------------
  console.log("R6. Signed-in review with review logs, then a reload");
  page.clock.setFixedTime(new Date(DAY1 + 3 * 24 * 3600 * 1000));
  await page.goto(`${BASE}/today/`, { waitUntil: "load" });
  await waitSynced(page);
  await page.goto(`${BASE}/today/`, { waitUntil: "load" });
  await page.getByText(/张卡片到期/).click();
  await page.waitForURL(/\/review/, { timeout: 30_000 });
  await click(page, "开始复习");
  await page.waitForURL(/\/review\/run/, { timeout: 30_000 });
  await page.locator("span.rounded-chip").first().waitFor({ timeout: 30_000 });
  // The card rated 忘了 is appended once at the end of the queue: it is the last card, and there is one more card than at the start.
  const progress = async () => (await page.locator("header").first().innerText()).match(/(\d+)\/(\d+)/).slice(1).map(Number);
  const initialTotal = (await progress())[1];
  const logsBefore = (await db()).review_logs.length;
  let answers = 0;
  let sawRepeat = false;
  for (let index = 0; index < 60 && !(await page.getByText("复习完成").count()); index += 1) {
    const [current, total] = await progress();
    const repeat = index > 0 && current === total && total === initialTotal + 1;
    await answerCard(page, index === 0 ? "忘了" : "记得", {
      beforeGrade: async () => {
        if (!repeat) return;
        sawRepeat = true;
        const label = (await page.getByRole("button", { name: /^忘了/ }).innerText()).replace(/\s+/g, " ");
        check(/明天/.test(label) && !/本轮稍后/.test(label), `on the repeated card, 忘了 says tomorrow (${label})`);
      },
    });
    answers += 1;
  }
  check(sawRepeat, "the card rated 忘了 came back once in the same run");
  await page.getByText("复习完成").waitFor();
  await click(page, "回到今日");
  await page.waitForURL(/\/today/, { timeout: 30_000 });
  await until(async () => (await db()).review_logs.length === logsBefore + answers, { label: "review logs written", timeout: 60_000 });
  // Logs and schedules are independent writes. The log response can arrive
  // first, before the last card is updated or even inserted.
  await until(async () => {
    const current = await store(page);
    return current.ownerId && !current.outbox[current.ownerId];
  }, { label: "all review writes confirmed", timeout: 60_000 });
  const logged = await db();
  const rated = await store(page);
  check(rated.cards.length === logged.user_cards.length && logged.user_cards.every((row) =>
    rated.cards.some((card) => card.lang === row.language && card.wordId === row.word_id && card.type === row.card_type && card.card.reps === row.fsrs_state.reps)),
  "every final schedule matches before reload");
  check(logged.review_logs.length === logsBefore + answers && logged.review_logs.slice(logsBefore).every((row) => row.target_id && row.rating >= 1 && row.reviewed_at), `${answers} review log rows reached the cloud`);
  check(logged.user_cards.every((row) => row.payload?.rev > 0 && row.fsrs_state?.last_review), "every cloud card carries its version");
  await shot(page, "r6-review-done");
  const before = Object.fromEntries(logged.user_cards.map((row) => [`${row.word_id}:${row.card_type}`, row.fsrs_state.reps]));
  await page.reload();
  await waitSynced(page);
  const reloaded = await store(page);
  check(Object.entries(before).every(([key, reps]) => reloaded.cards.find((card) => `${card.wordId}:${card.type}` === key)?.card.reps === reps), "after a reload the device shows the same ratings");
  check((await db()).review_logs.length === logsBefore + answers, "the reload did not write the logs again");
  // Recreate the storage shape of main, already signed in but without a
  // journal. Its last session finished offline and never reached the server.
  console.log("S1. Upgrading a signed-in main device with unsynced progress");
  const seed = await context.storageState();
  await context.close();
  const blob = seed.origins.flatMap((origin) => origin.localStorage).find((item) => item.name === "lingloom-v1");
  const legacy = JSON.parse(blob.value).state;
  delete legacy.outbox;
  delete legacy.deviceId;
  delete legacy.legacyUnjournaled;
  for (const record of [...legacy.cards, ...legacy.library]) {
    delete record.rev;
    delete record.dev;
  }
  legacy.cards.push({ ...legacy.cards[0], id: "ja:R1:upgrade-neko", wordId: "upgrade-neko", type: "R1" });
  legacy.wordStatus["ja:upgrade-neko"] = "learning";
  const activity = legacy.doneByDate[day];
  activity.minutes += 15;
  activity.minutesByLang.ja += 15;
  blob.value = JSON.stringify({ state: legacy, version: 0 });
  context = await browser.newContext({ ...PHONE, storageState: seed });
  page = await openApp(context, DAY1 + 3 * 24 * 3600 * 1000);
  watch(page, "S1");
  await waitSynced(page);
  const upgraded = await store(page);
  const imported = await db();
  check(upgraded.cards.some((card) => card.wordId === "upgrade-neko") && imported.user_cards.some((row) => row.word_id === "upgrade-neko"), "the local-only card reached the account");
  check(upgraded.wordStatus["ja:upgrade-neko"] === "learning" && imported.user_words.some((row) => row.word_id === "upgrade-neko" && row.status === "learning"), "the local-only word reached the account");
  check(upgraded.doneByDate[day].minutes === activity.minutes && imported.daily_activity.find((row) => row.date === day && row.language === "ja")?.minutes === activity.minutes, "the account kept the extra 15 minutes");
  await page.reload();
  await waitSynced(page);
  check((await store(page)).legacyUnjournaled === false && (await db()).user_cards.length === logged.user_cards.length + 1, "the next launch has one extra card and no pending upgrade");
  await context.close();
} catch (error) {
  report(`script stopped: ${String(error.message).split("\n").slice(0, 14).join(" | ").slice(0, 900)}`);
}
await browser.close();
await double.close();
fs.writeFileSync(path.join(OUT, "summary.txt"), `browser: ${BROWSER}\nproblems: ${problems.length}\n${problems.map((p) => `- ${p}`).join("\n")}\n`);
console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join("\n")}` : "\nAll checks passed.");
process.exit(problems.length ? 1 : 0);
